import * as clients from '../services/client.service.js';
import { sendCsv } from '../utils/csv.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { created, ok } from '../utils/response.js';

const filtersOf = (query) => Object.fromEntries(['search', 'status', 'type', 'personId'].map((k) => [k, typeof query[k] === 'string' ? query[k] : undefined]));

export const list = async (req, res) => {
  const q = parseListQuery(req.query, { allowedSort: ['name', 'code', 'createdAt'], defaultSort: 'name' });
  const { items, total } = await clients.listClients({ ...q, ...filtersOf(req.query) });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const lookup = async (req, res) => ok(res, await clients.lookupClients(filtersOf(req.query).search, req.query.limit));
export const options = async (_req, res) => ok(res, await clients.clientOptions());
export const get = async (req, res) => ok(res, await clients.getClient(req.params.id));
export const create = async (req, res) => created(res, await clients.createClient(req, req.body), 'Client added');
export const update = async (req, res) => ok(res, await clients.updateClient(req, req.params.id, req.body), { message: 'Client saved' });
export const setStatus = async (req, res) =>
  ok(res, await clients.setClientStatus(req, req.params.id, req.body.status), { message: req.body.status === 'active' ? 'Client activated' : 'Client deactivated' });
export const remove = async (req, res) => {
  await clients.deleteClient(req, req.params.id);
  ok(res, null, { message: 'Client deleted' });
};
export const exportCsv = async (req, res) => sendCsv(res, 'clients', await clients.exportClients(req, filtersOf(req.query)));
export const importCsv = async (req, res) => {
  const data = await clients.importClients(req, req.file.buffer);
  created(res, data, `${data.imported} client${data.imported === 1 ? '' : 's'} imported`);
};
export const addDocument = async (req, res) => created(res, await clients.addDocument(req, req.params.id, req.file, req.body), 'Document added');
export const openDocument = async (req, res) => ok(res, await clients.openDocument(req, req.params.id, req.params.documentId));
export const removeDocument = async (req, res) => ok(res, await clients.removeDocument(req, req.params.id, req.params.documentId), { message: 'Document deleted' });
