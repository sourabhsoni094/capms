import { Router } from 'express';
import mongoose from 'mongoose';
import authRoutes from './auth.routes.js';
import userRoutes from './user.routes.js';
import adminRoutes from './admin.routes.js';
import billingRoutes from './billing.routes.js';
import { publicList as publicPlans } from '../controllers/plan.controller.js';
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

export default r;
