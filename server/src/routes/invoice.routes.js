import { Router } from 'express';
import { creditNoteSchema, daySchema, feeDraftsSchema, invoiceCancelSchema, invoiceEmailSchema, invoicePaymentSchema, invoiceSchema, issueSchema, MODULES, periodSchema, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/invoice.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

/** A firm's invoices to its clients. (/billing is the firm's own subscription.) */
const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const child = { params: z.object({ id: objectId, childId: objectId }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.BILLING), can('billing.view'));

r.get('/', h(c.list));
r.get('/summary', h(c.summary));
r.get('/defaults', h(c.defaults));
r.get('/suggest', validate({ query: z.object({ clientId: objectId, date: daySchema }).passthrough() }), h(c.suggest));
r.get('/payments', h(c.payments));
r.get('/payments/export', validate({ query: periodSchema }), h(c.exportPayments));
r.get('/ageing', h(c.ageing));
r.get('/ageing/export', h(c.exportAgeing));
r.get('/export', validate({ query: periodSchema }), h(c.exportRegister));

r.post('/', can('billing.create'), validate({ body: invoiceSchema }), h(c.create));
r.post('/fees', can('billing.create'), validate({ body: feeDraftsSchema }), h(c.feeDrafts));
r.get('/:id', validate(id), h(c.get));
r.put('/:id', can('billing.edit'), validate({ ...id, body: invoiceSchema }), h(c.update));
r.delete('/:id', can('billing.edit'), validate(id), h(c.remove));
r.get('/:id/pdf', validate(id), h(c.pdf));
r.post('/:id/issue', can('billing.send'), validate({ ...id, body: issueSchema }), h(c.issue));
r.post('/:id/email', can('billing.send'), validate({ ...id, body: invoiceEmailSchema }), h(c.email));
r.post('/:id/cancel', can('billing.delete'), validate({ ...id, body: invoiceCancelSchema }), h(c.cancel));
r.post('/:id/payments', can('billing.record_payment'), validate({ ...id, body: invoicePaymentSchema }), h(c.addPayment));
r.post('/:id/payments/:childId/cancel', can('billing.delete'), validate(child), h(c.cancelPayment));
r.get('/:id/payments/:childId/pdf', validate(child), h(c.paymentPdf));
r.post('/:id/credit-notes', can('billing.delete'), validate({ ...id, body: creditNoteSchema }), h(c.addCreditNote));
r.get('/:id/credit-notes/:childId/pdf', validate(child), h(c.creditNotePdf));

export default r;
