import * as employees from '../services/employee.service.js';
import { sendCsv } from '../utils/csv.js';
import { created, ok } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';

const str = (v) => (typeof v === 'string' && v ? v : undefined);
const filtersOf = (query) => Object.fromEntries(['search', 'status', 'departmentId', 'branchId', 'roleId'].map((k) => [k, str(query[k])]));

export const list = async (req, res) => {
  const q = parseListQuery(req.query, { allowedSort: ['createdAt', 'name', 'email', 'status'], defaultSort: 'name' });
  const { items, total } = await employees.listEmployees({ ...q, ...filtersOf(req.query) });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const exportCsv = async (req, res) => sendCsv(res, 'employees', await employees.exportEmployees(req, filtersOf(req.query)));
export const options = async (req, res) => ok(res, await employees.employeeOptions(req));
export const get = async (req, res) => ok(res, await employees.getEmployee(req, req.params.id));
export const invite = async (req, res) => created(res, await employees.inviteEmployee(req, req.body), 'Invitation sent');
export const resendInvite = async (req, res) => {
  await employees.resendInvite(req, req.params.id);
  ok(res, null, { message: 'Invitation re-sent' });
};
export const update = async (req, res) => ok(res, await employees.updateEmployee(req, req.params.id, req.body), { message: 'Employee saved' });
export const updatePay = async (req, res) => ok(res, await employees.updatePay(req, req.params.id, req.body), { message: 'Pay details saved' });
export const setStatus = async (req, res) =>
  ok(res, await employees.setEmployeeStatus(req, req.params.id, req.body.status), { message: req.body.status === 'active' ? 'Employee activated' : 'Employee deactivated' });
export const addDocument = async (req, res) => created(res, await employees.addDocument(req, req.params.id, req.file, req.body), 'Document added');
export const openDocument = async (req, res) => ok(res, await employees.openDocument(req, req.params.id, req.params.documentId));
export const removeDocument = async (req, res) => ok(res, await employees.removeDocument(req, req.params.id, req.params.documentId), { message: 'Document deleted' });
