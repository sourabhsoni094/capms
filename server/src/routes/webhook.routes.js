import express, { Router } from 'express';
import * as c from '../controllers/billing.controller.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

/** Mounted before the JSON parser: signatures are computed over the raw body. */
const r = Router();
r.use(express.raw({ type: '*/*', limit: '1mb' }));
r.post('/razorpay', h(c.webhook('razorpay', 'x-razorpay-signature')));
r.post('/mock', h(c.webhook('mock', 'x-mock-signature')));
export default r;
