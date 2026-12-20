import { LETTER_TYPES, placeholderProblem } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { LetterTemplate } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { cleanLetterHtml, isBlankHtml } from '../utils/letterHtml.js';
import { audit } from './audit.service.js';
import { DEFAULT_LETTERS } from './letterDefaults.js';

const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });

// Unscoped because the platform's own letters have no company. The company is always given here.
const savedLetters = async (companyId) =>
  new Map((await requestContext.runUnscoped(() => LetterTemplate.find({ companyId }).populate('updatedBy', 'name').lean())).map((t) => [t.type, t]));

/**
 * Every letter type with the text that applies: the firm's own version, then the platform's
 * edited version, then the built-in default. Without a company it is the platform's list.
 */
export async function listTemplates(companyId = null) {
  const own = await savedLetters(companyId);
  const platform = companyId ? await savedLetters(null) : new Map();
  return Object.keys(LETTER_TYPES).map((type) => {
    const t = own.get(type);
    const { title, body } = t || platform.get(type) || DEFAULT_LETTERS[type];
    return { type, title, body, isDefault: !t, updatedAt: t?.updatedAt || null, updatedBy: t?.updatedBy?.name || null };
  });
}

export async function updateTemplate(req, type, input) {
  const companyId = req.user.companyId || null;
  const body = cleanLetterHtml(input.body);
  if (isBlankHtml(body)) throw invalid('body', 'The letter is empty');
  for (const [path, text] of Object.entries({ title: input.title, body })) {
    const problem = placeholderProblem(text);
    if (problem) throw invalid(path, problem);
  }
  await LetterTemplate.updateOne(
    { companyId, type },
    { $set: { title: input.title, body, updatedBy: req.user._id }, $setOnInsert: { companyId, type } },
    { upsert: true },
  );
  await audit(req, 'letter_template.updated', { entity: 'LetterTemplate', meta: { type, title: input.title } });
  return listTemplates(companyId);
}

export async function resetTemplate(req, type) {
  const companyId = req.user.companyId || null;
  const { deletedCount } = await LetterTemplate.deleteOne({ companyId, type });
  if (deletedCount) await audit(req, 'letter_template.reset', { entity: 'LetterTemplate', meta: { type } });
  return listTemplates(companyId);
}
