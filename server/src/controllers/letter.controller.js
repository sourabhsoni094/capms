import { listTemplates, resetTemplate, updateTemplate } from '../services/letter.service.js';
import { ok } from '../utils/response.js';

export const list = async (req, res) => ok(res, await listTemplates(req.user.companyId || null));
export const update = async (req, res) => ok(res, await updateTemplate(req, req.params.type, req.body), { message: 'Letter saved' });
export const reset = async (req, res) => ok(res, await resetTemplate(req, req.params.type), { message: 'Letter reset to the default' });
