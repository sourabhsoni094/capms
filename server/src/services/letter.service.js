import { LETTER_TYPES, placeholderProblem } from '@capms/shared';
import { LetterTemplate } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { cleanLetterHtml, isBlankHtml } from '../utils/letterHtml.js';
import { audit } from './audit.service.js';
import { DEFAULT_LETTERS } from './letterDefaults.js';

const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });

/** Every letter type with the platform's text: the edited version, or the built-in default. */
export async function listTemplates() {
  const saved = await LetterTemplate.find({ companyId: null }).populate('updatedBy', 'name').lean();
  const byType = new Map(saved.map((t) => [t.type, t]));
  return Object.keys(LETTER_TYPES).map((type) => {
    const t = byType.get(type);
    const { title, body } = t || DEFAULT_LETTERS[type];
    return { type, title, body, isDefault: !t, updatedAt: t?.updatedAt || null, updatedBy: t?.updatedBy?.name || null };
  });
}

export async function updateTemplate(req, type, input) {
  const body = cleanLetterHtml(input.body);
  if (isBlankHtml(body)) throw invalid('body', 'The letter is empty');
  for (const [path, text] of Object.entries({ title: input.title, body })) {
    const problem = placeholderProblem(text);
    if (problem) throw invalid(path, problem);
  }
  await LetterTemplate.updateOne(
    { companyId: null, type },
    { $set: { title: input.title, body, updatedBy: req.user._id }, $setOnInsert: { companyId: null, type } },
    { upsert: true },
  );
  await audit(req, 'letter_template.updated', { entity: 'LetterTemplate', meta: { type, title: input.title } });
  return listTemplates();
}

export async function resetTemplate(req, type) {
  const { deletedCount } = await LetterTemplate.deleteOne({ companyId: null, type });
  if (deletedCount) await audit(req, 'letter_template.reset', { entity: 'LetterTemplate', meta: { type } });
  return listTemplates();
}
