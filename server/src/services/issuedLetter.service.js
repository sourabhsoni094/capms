import { fillPlaceholders, LETTER_PLACEHOLDERS, LETTER_TEAM_PERMISSIONS, LETTER_TYPES, placeholderProblem, USER_STATUS } from '@capms/shared';
import { logger } from '../config/logger.js';
import { EmployeeProfile, Letter, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dayKey } from '../utils/dateRange.js';
import { drawHtml } from '../utils/htmlPdf.js';
import { cleanLetterHtml, isBlankHtml } from '../utils/letterHtml.js';
import { footers, renderPdf } from '../utils/pdf.js';
import { canSeePay, hasFullAccess } from './access.js';
import { audit } from './audit.service.js';
import { emails, plainDay } from './email.service.js';
import { firmLogo, firmParty } from './firm.service.js';
import { listTemplates } from './letter.service.js';
import { notify } from './notification.service.js';
import { settings } from './settings.service.js';

const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');
export const onLetterTeam = (req) => hasFullAccess(req.user) || LETTER_TEAM_PERMISSIONS.some((p) => req.permissions.has(p));

/* ----------------------------------- making ----------------------------------- */

/** A letter type filled in for one employee. `missing` names the details they do not have. */
export async function fillLetter(user, type, withPay) {
  const [templates, from, profile] = await Promise.all([
    listTemplates(user.companyId),
    firmParty(user.companyId),
    EmployeeProfile.findOne({ userId: user._id }).populate('departmentId designationId', 'name').lean(),
  ]);
  const template = templates.find((t) => t.type === type);
  const ctc = withPay && profile?.pay?.annualCtc;
  const day = (d) => (d ? plainDay(d) : '');
  const values = {
    employee_name: user.name, designation: profile?.designationId?.name, department: profile?.departmentId?.name, joining_date: day(profile?.joiningDate), last_working_date: day(profile?.leavingDate),
    salary: ctc ? `INR ${Math.round(ctc).toLocaleString('en-IN')} per year` : '', company_name: from.name, company_address: from.address, date: day(dayKey(new Date(), settings().general.timezone)),
  };
  const used = `${template.title} ${template.body}`;
  return {
    title: fillPlaceholders(template.title, values, String),
    body: fillPlaceholders(template.body, values),
    missing: LETTER_PLACEHOLDERS.filter((p) => !values[p.key] && used.includes(`{${p.key}}`)).map((p) => ({ key: p.key, label: p.label })),
  };
}

const employee = async (id) => {
  const user = isId(id) && (await User.findById(id));
  if (!user) throw invalid('userId', 'Choose an employee from the list');
  return user;
};

export async function draftLetter(req, { userId, type }) {
  if (!Object.hasOwn(LETTER_TYPES, type || '')) throw invalid('type', 'Choose a letter');
  return fillLetter(await employee(userId), type, canSeePay(req));
}

/** The text as it may be saved. Nothing may be left to fill in. */
function finished({ title, body }) {
  const clean = cleanLetterHtml(body);
  if (isBlankHtml(clean)) throw invalid('body', 'The letter is empty');
  for (const [path, text] of Object.entries({ title, body: clean })) {
    const left = LETTER_PLACEHOLDERS.find((p) => text.replace(/<[^>]*>/g, '').includes(`{${p.key}}`));
    const problem = left ? `Fill in {${left.key}}, or take it out` : placeholderProblem(text);
    if (problem) throw invalid(path, problem);
  }
  return { title, body: clean };
}

export async function createLetter(req, { userId, type, ...text }) {
  const user = await employee(userId);
  const letter = await Letter.create({ ...finished(text), type, companyId: req.user.companyId, userId: user._id, createdBy: req.user._id });
  await audit(req, 'letter.created', { entity: 'Letter', entityId: letter._id, meta: { type, employee: user.name } });
  return getLetter(req, letter._id);
}

/* ----------------------------------- reading ----------------------------------- */

const listItem = (l) => ({
  id: String(l._id), type: l.type, title: l.title, employee: { id: l.userId ? String(l.userId._id) : null, name: l.userId?.name || 'Someone who has left' }, madeBy: l.createdBy?.name || null, createdAt: l.createdAt, sentAt: l.sentAt, sentTo: l.sentTo,
});
const named = (query) => query.populate('userId', 'name email status').populate('createdBy', 'name');

export async function listLetters({ userId, type, skip, limit }, only) {
  const filter = { ...(isId(userId) && { userId }), ...(Object.hasOwn(LETTER_TYPES, type || '') && { type }), ...only };
  const [items, total] = await Promise.all([named(Letter.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).select('-body')).lean(), Letter.countDocuments(filter)]);
  return { items: items.map(listItem), total };
}

/** Everyone, also those who have left: they need experience letters. */
export async function letterPeople() {
  const [users, profiles] = await Promise.all([User.find({ isOwner: { $ne: true } }).sort({ name: 1 }).select('name status').lean(), EmployeeProfile.find().select('userId employeeCode').lean()]);
  const codes = new Map(profiles.map((p) => [String(p.userId), p.employeeCode]));
  return users.map((u) => ({ id: String(u._id), name: u.name, code: codes.get(String(u._id)) || '', left: u.status === USER_STATUS.INACTIVE }));
}

async function load(req, id, team = onLetterTeam(req)) {
  const letter = await named(Letter.findOne({ _id: id, ...(!team && { userId: req.user._id, sentAt: { $ne: null } }) })).lean();
  if (!letter) throw ApiError.notFound('Letter not found');
  return letter;
}

export async function getLetter(req, id) {
  const l = await load(req, id);
  const personal = onLetterTeam(req) && l.userId ? (await EmployeeProfile.findOne({ userId: l.userId._id }).select('personalEmail').lean())?.personalEmail : '';
  return { ...listItem(l), body: l.body, ...(onLetterTeam(req) && { emails: { signIn: l.userId?.email || '', personal: personal || '' } }) };
}

async function pdfOf(letter) {
  const [from, logo] = await Promise.all([firmParty(letter.companyId), firmLogo(letter.companyId)]);
  const buffer = await renderPdf({ title: letter.title, author: from.name }, (doc) => {
    let y = 50;
    if (logo) {
      try {
        doc.image(logo, 50, y, { fit: [140, 46] });
        y += 60;
      } catch {
        // A picture the PDF format cannot hold (WEBP): the letter goes without it.
      }
    }
    drawHtml(doc, letter.body, y);
    if (doc.bufferedPageRange().count > 1) footers(doc, letter.title);
  });
  const name = `${LETTER_TYPES[letter.type]} ${letter.userId?.name || ''}`.replace(/[^\w]+/g, '-').replace(/-$/, '');
  return { name: `${name}.pdf`, buffer };
}
export const getLetterPdf = async (req, id) => pdfOf(await load(req, id));

/* ----------------------------------- changing ---------------------------------- */

/** Once it is sent the employee has a copy, so the words stay as they are. */
export async function updateLetter(req, id, text) {
  const { matchedCount } = await Letter.updateOne({ _id: id, sentAt: null }, finished(text));
  if (!matchedCount) {
    await load(req, id);
    throw ApiError.conflict('This letter has been sent. Make a new one instead', { code: 'LETTER_SENT' });
  }
  return getLetter(req, id);
}

/** Email it as a PDF, and let the employee see it under My Letters. `to` is which address of theirs. */
export async function sendLetter(req, id, { to }) {
  const letter = await load(req, id);
  const { emails: addresses } = await getLetter(req, id);
  const address = addresses[to];
  if (!address) throw invalid('to', 'They have no such email address');
  const pdf = await pdfOf(letter);
  const { name: firm, email: replyTo } = await firmParty(letter.companyId);
  try {
    await emails.letter({ to: address, name: letter.userId.name, firm, replyTo, title: letter.title, attachments: [{ filename: pdf.name, content: pdf.buffer, contentType: 'application/pdf' }] });
  } catch (err) {
    logger.error({ err }, 'letter email failed');
    throw new ApiError(502, 'The email could not be sent. Please try again', { code: 'EMAIL_FAILED' });
  }
  await Letter.updateOne({ _id: id }, { sentAt: letter.sentAt || new Date(), sentTo: address });
  // The bell only: the email has gone already.
  if (!letter.sentAt) await notify(await User.findById(letter.userId._id), { kind: 'letterSent', title: `You have a new letter: ${letter.title}`, path: `letters/${id}`, email: async () => {} });
  await audit(req, 'letter.sent', { entity: 'Letter', entityId: id, meta: { type: letter.type, employee: letter.userId.name, to: address } });
  return getLetter(req, id);
}

export async function deleteLetter(req, id) {
  const letter = await load(req, id);
  await Letter.deleteOne({ _id: id });
  await audit(req, 'letter.deleted', { entity: 'Letter', entityId: id, meta: { type: letter.type, employee: letter.userId?.name, sent: Boolean(letter.sentAt) } });
}
