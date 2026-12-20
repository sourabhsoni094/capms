import * as drive from '../services/drive.service.js';
import { created, ok } from '../utils/response.js';

const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');

export const list = async (req, res) => ok(res, await drive.listFolder(req, isId(req.query.folder) ? req.query.folder : null));
export const search = async (req, res) => ok(res, await drive.search(req, String(req.query.q || '')));
export const targets = async (req, res) => ok(res, await drive.listTargets(req));
export const shareOptions = async (_req, res) => ok(res, await drive.shareOptions());
export const trashed = async (req, res) => ok(res, await drive.listTrash(req));
export const createFolder = async (req, res) => created(res, await drive.createFolder(req, req.body), 'Folder made');
export const upload = async (req, res) => created(res, await drive.upload(req, req.file, req.body), 'File uploaded');
export const link = async (req, res) => ok(res, await drive.link(req, req.params.id, req.query.download === '1'));
export const rename = async (req, res) => ok(res, await drive.rename(req, req.params.id, req.body), { message: 'Renamed' });
export const move = async (req, res) => ok(res, await drive.move(req, req.params.id, req.body), { message: 'Moved' });
export const setShares = async (req, res) => ok(res, await drive.setShares(req, req.params.id, req.body), { message: 'Sharing saved' });
export const trash = async (req, res) => {
  await drive.trash(req, req.params.id);
  ok(res, null, { message: 'Moved to the trash' });
};
export const restore = async (req, res) => ok(res, await drive.restore(req, req.params.id), { message: 'Restored' });
export const deleteForever = async (req, res) => {
  await drive.deleteForever(req, req.params.id);
  ok(res, null, { message: 'Deleted' });
};
