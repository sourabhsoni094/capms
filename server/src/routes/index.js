import { Router } from 'express';
import mongoose from 'mongoose';
import authRoutes from './auth.routes.js';
import userRoutes from './user.routes.js';
import adminRoutes from './admin.routes.js';
import billingRoutes from './billing.routes.js';
import { publicList as publicPlans } from '../controllers/plan.controller.js';
import * as files from '../controllers/file.controller.js';
import { getPublic as publicSettings } from '../controllers/settings.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const r = Router();

r.get('/health', (_req, res) =>
  res.json({ success: true, data: { status: 'ok', db: mongoose.connection.readyState === 1 ? 'up' : 'down' }, message: 'OK' }),
);
r.use('/auth', authRoutes);
r.use('/users', userRoutes);
r.use('/admin', adminRoutes);
r.use('/billing', billingRoutes);
// Public: active plans for the pricing page and company plan selection.
r.get('/plans', asyncHandler(publicPlans));

// Public: app name, branding, date format, support contacts, maintenance notice.
r.get('/settings/public', publicSettings);
r.get('/settings/branding/:slot', asyncHandler(files.brandImage));
// Links made by storage.signedUrl() for the local driver. The signed token is the permission.
r.get('/files/:token', asyncHandler(files.signedFile));

export default r;
