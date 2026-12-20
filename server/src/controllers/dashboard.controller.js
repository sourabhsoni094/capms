import { adminDashboard } from '../services/dashboard.service.js';
import { ok } from '../utils/response.js';

export const get = async (req, res) => ok(res, await adminDashboard(req.permissions));
