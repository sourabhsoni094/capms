import * as letters from '../services/issuedLetter.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { created, ok } from '../utils/response.js';

const text = (v) => (typeof v === 'string' ? v : undefined);

export const list = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await letters.listLetters({ ...q, userId: text(req.query.userId), type: text(req.query.type) });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const mine = async (req, res) => ok(res, (await letters.listLetters({ skip: 0, limit: 100 }, { userId: req.user._id, sentAt: { $ne: null } })).items);
export const people = async (_req, res) => ok(res, await letters.letterPeople());
export const draft = async (req, res) => ok(res, await letters.draftLetter(req, { userId: text(req.query.userId), type: text(req.query.type) }));
export const get = async (req, res) => ok(res, await letters.getLetter(req, req.params.id));
export const pdf = async (req, res) => {
  const { name, buffer } = await letters.getLetterPdf(req, req.params.id);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send(buffer);
};
export const create = async (req, res) => created(res, await letters.createLetter(req, req.body), 'Letter saved');
export const update = async (req, res) => ok(res, await letters.updateLetter(req, req.params.id, req.body), { message: 'Letter saved' });
export const send = async (req, res) => ok(res, await letters.sendLetter(req, req.params.id, req.body), { message: 'Letter sent' });
export const remove = async (req, res) => {
  await letters.deleteLetter(req, req.params.id);
  ok(res, null, { message: 'Letter deleted' });
};
