import { Router } from 'express';
import { firmProfileSchema, quoteSchema, ROLES, trialSchema, verifyPaymentSchema } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/billing.controller.js';
import { authenticate, authorize, forbidWhileImpersonating as notImpersonating } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };

/** Plan & billing belongs to the firm owner. Reachable on billing-only access (expired plan). */
const ownerOnly = (req, _res, next) =>
  req.user.isOwner ? next() : next(ApiError.forbidden('Only the firm owner can manage the plan', { code: 'OWNER_ONLY' }));

r.use(authenticate, authorize(ROLES.COMPANY), ownerOnly);

r.get('/', h(c.state));
// Same as in Settings, but reachable before the first payment: the state decides CGST/SGST or IGST.
r.put('/details', validate({ body: firmProfileSchema }), h(c.updateDetails));
r.get('/payments', h(c.myPayments));
r.get('/payments/:id/receipt', validate(id), h(c.receipt));
r.post('/quote', validate({ body: quoteSchema }), h(c.quote));

// Money-moving actions: never on behalf of the firm while an admin is viewing as it.
r.post('/checkout', notImpersonating, validate({ body: quoteSchema }), h(c.checkout));
r.post('/verify', notImpersonating, validate({ body: verifyPaymentSchema }), h(c.verify));
r.post('/trial', notImpersonating, validate({ body: trialSchema }), h(c.trial));
r.post('/schedule-change', notImpersonating, validate({ body: quoteSchema.omit({ couponCode: true }) }), h(c.scheduleChange));
r.delete('/schedule-change', notImpersonating, h(c.clearChange));
r.post('/cancel', notImpersonating, h(c.cancel));
r.post('/resume', notImpersonating, h(c.resume));
r.post('/mock/pay', notImpersonating, validate({ body: z.object({ paymentId: z.string().regex(/^[a-f\d]{24}$/i), fail: z.boolean().optional() }) }), h(c.mockPay));

export default r;
