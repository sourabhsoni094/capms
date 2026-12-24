import { Router } from 'express';
import mongoose from 'mongoose';
import authRoutes from './auth.routes.js';
import userRoutes from './user.routes.js';
import adminRoutes from './admin.routes.js';
import attendanceRoutes from './attendance.routes.js';
import leaveRoutes from './leave.routes.js';
import notificationRoutes from './notification.routes.js';
import clientRoutes from './client.routes.js';
import taskRoutes from './task.routes.js';
import timesheetRoutes from './timesheet.routes.js';
import invoiceRoutes from './invoice.routes.js';
import payrollRoutes from './payroll.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import driveRoutes from './drive.routes.js';
import issuedLetterRoutes from './issuedLetter.routes.js';
import firmRoutes from './firm.routes.js';
import billingRoutes from './billing.routes.js';
import { publicList as publicPlans } from '../controllers/plan.controller.js';
import * as files from '../controllers/file.controller.js';
import { getPublic as publicSettings } from '../controllers/settings.controller.js';
import { env } from '../config/env.js';
import { runAllJobs } from '../jobs/index.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { safeEqualHex, sha256 } from '../utils/crypto.js';
import { ok } from '../utils/response.js';

const r = Router();

r.get('/health', (_req, res) => {
  const up = mongoose.connection.readyState === 1;
  res.status(up ? 200 : 503).json({ success: up, data: { status: up ? 'ok' : 'down', db: up ? 'up' : 'down' }, message: up ? 'OK' : 'The database cannot be reached' });
});
r.use('/auth', authRoutes);
r.use('/users', userRoutes);
r.use('/admin', adminRoutes);
r.use('/billing', billingRoutes);
r.use('/firm', firmRoutes);
r.use('/attendance', attendanceRoutes);
r.use('/leave', leaveRoutes);
r.use('/clients', clientRoutes);
r.use('/tasks', taskRoutes);
r.use('/timesheet', timesheetRoutes);
r.use('/invoices', invoiceRoutes);
r.use('/payroll', payrollRoutes);
r.use('/dashboard', dashboardRoutes);
r.use('/drive', driveRoutes);
r.use('/letters', issuedLetterRoutes);
r.use('/notifications', notificationRoutes);
// Public: active plans for the pricing page and company plan selection.
r.get('/plans', asyncHandler(publicPlans));

// Public: app name, branding, date format, support contacts, maintenance notice.
r.get('/settings/public', publicSettings);
r.get('/settings/branding/:slot', asyncHandler(files.brandImage));
r.get('/settings/firm-logo/:companyId/:name', asyncHandler(files.firmLogo));
// Links made by storage.signedUrl() for the local driver. The signed token is the permission.
r.get('/files/:token', asyncHandler(files.signedFile));

// Scheduled jobs, for hosts with no long-running server. Vercel Cron sends "Bearer <CRON_SECRET>".
// Without CRON_SECRET the route does not exist.
r.get(
  '/cron/daily',
  asyncHandler(async (req, res) => {
    if (!env.CRON_SECRET) throw ApiError.notFound();
    if (!safeEqualHex(sha256(req.get('authorization') || ''), sha256(`Bearer ${env.CRON_SECRET}`))) throw ApiError.unauthorized();
    ok(res, await runAllJobs(), { message: 'Jobs finished' });
  }),
);

export default r;
