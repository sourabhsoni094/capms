import { Router } from 'express';
import { ROLES } from '@capms/shared';
import { authenticate, authorize, requireFullAccess } from '../middlewares/auth.js';
import { firmDashboard } from '../services/firmDashboard.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';

const r = Router();
r.get('/', authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, asyncHandler(async (req, res) => ok(res, await firmDashboard(req))));

export default r;
