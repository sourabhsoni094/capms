import * as firm from '../services/firm.service.js';
import * as lists from '../services/firmList.service.js';
import { firmRoles } from '../services/role.service.js';
import { clientIp } from '../utils/request.js';
import { created, ok } from '../utils/response.js';

export const getSettings = async (req, res) =>
  ok(res, { details: firm.firmDetails(req.company), settings: await firm.firmSettings(req.user.companyId), yourIp: clientIp(req).replace(/^::ffff:/i, '') });
export const updateDetails = async (req, res) => ok(res, await firm.updateFirmDetails(req, req.body), { message: 'Firm details saved' });
export const updateSettings = (section) => async (req, res) => ok(res, await firm.updateFirmSettings(req, section, req.body), { message: 'Settings saved' });
export const setLogo = async (req, res) => ok(res, await firm.setFirmLogo(req, req.file.buffer), { message: 'Logo saved' });
export const removeLogo = async (req, res) => ok(res, await firm.setFirmLogo(req, null), { message: 'Logo removed' });

export const listItems = (kind) => async (_req, res) => ok(res, await lists.listItems(kind));
export const createItem = (kind) => async (req, res) => created(res, await lists.createItem(req, kind, req.body), 'Added');
export const updateItem = (kind) => async (req, res) => ok(res, await lists.updateItem(req, kind, req.params.id, req.body), { message: 'Saved' });
export const removeItem = (kind) => async (req, res) => ok(res, await lists.removeItem(req, kind, req.params.id), { message: 'Deleted' });

export const listRoles = async (_req, res) => ok(res, await firmRoles.list());
export const createRole = async (req, res) => created(res, await firmRoles.create(req, req.body), 'Role created');
export const updateRole = async (req, res) => ok(res, await firmRoles.update(req, req.params.id, req.body), { message: 'Role saved' });
export const removeRole = async (req, res) => {
  await firmRoles.remove(req, req.params.id);
  ok(res, null, { message: 'Role deleted' });
};
