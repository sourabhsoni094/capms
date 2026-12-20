import { platformRoles } from '../services/role.service.js';
import * as platform from '../services/platform.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { created, ok } from '../utils/response.js';

const str = (v) => (typeof v === 'string' && v ? v : undefined);
const listQuery = (req) => ({
  ...parseListQuery(req.query, { allowedSort: ['name', 'email', 'createdAt', 'lastLoginAt'], defaultSort: 'name' }),
  search: str(req.query.search),
  status: str(req.query.status),
});
const STATUS_MESSAGE = {
  active: 'Staff member activated',
  inactive: 'Staff member deactivated and signed out',
  invited: 'Invitation sent again',
};

export const listStaff = async (req, res) => {
  const q = { ...listQuery(req), roleId: str(req.query.roleId) };
  const { items, total } = await platform.listStaff(q);
  ok(res, items, { meta: pageMeta(q, total) });
};
export const inviteStaff = async (req, res) => created(res, await platform.inviteStaff(req, req.body), 'Invitation sent');
export const updateStaff = async (req, res) => ok(res, await platform.updateStaff(req, req.params.id, req.body), { message: 'Staff member saved' });
export const setStaffStatus = async (req, res) => {
  const user = await platform.setStaffStatus(req, req.params.id, req.body.status);
  ok(res, user, { message: STATUS_MESSAGE[user.status] });
};
export const resendStaffInvite = async (req, res) => {
  await platform.resendStaffInvite(req, req.params.id);
  ok(res, null, { message: 'Invitation re-sent' });
};

export const listRoles = async (_req, res) => ok(res, await platformRoles.list());
export const createRole = async (req, res) => created(res, await platformRoles.create(req, req.body), 'Role created');
export const updateRole = async (req, res) => ok(res, await platformRoles.update(req, req.params.id, req.body), { message: 'Role saved' });
export const removeRole = async (req, res) => {
  await platformRoles.remove(req, req.params.id);
  ok(res, null, { message: 'Role deleted' });
};

export const directory = async (req, res) => {
  const q = { ...listQuery(req), role: str(req.query.role) };
  const { items, total } = await platform.directory(q);
  ok(res, items, { meta: pageMeta(q, total) });
};
