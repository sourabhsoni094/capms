import { PAYMENT_MODES } from '@capms/shared';
import mongoose from 'mongoose';
import { auditFieldsPlugin } from './plugins/softDelete.js';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;
const str = { type: String, default: '' };
const amount = { type: Number, default: 0 };
const sums = { taxable: amount, cgst: amount, sgst: amount, igst: amount, roundOff: amount, total: amount };
const taxes = [{ _id: false, rate: Number, taxable: Number, cgst: Number, sgst: Number, igst: Number }];
const party = { name: str, address: str, state: str, gstin: str, pan: str, email: str, phone: str };
const numberIndex = [{ companyId: 1, number: 1 }, { unique: true, partialFilterExpression: { number: { $gt: '' } } }];

const invoiceSchema = new mongoose.Schema(
  {
    clientId: { type: ObjectId, ref: 'Client', required: true },
    /** Given when it is issued, so deleted drafts leave no gap in the series. */
    number: str,
    status: { type: String, enum: ['draft', 'issued', 'cancelled'], default: 'draft' },
    date: { type: String, required: true },
    dueDate: { type: String, required: true },
    placeOfSupply: str,
    lines: [{ _id: false, description: String, sac: str, quantity: Number, rate: Number, gstRate: Number, amount: Number, service: str, period: str, timeEntryIds: [{ type: ObjectId, ref: 'TimeEntry' }] }],
    taxes,
    ...sums,
    paid: amount,
    tds: amount,
    credited: amount,
    /** total - paid - tds - credited. Below zero when money is owed back to the client. */
    balance: amount,
    notes: str,
    terms: str,
    /** Both sides and the bank account as they were on the day it was issued. */
    billFrom: party,
    billTo: party,
    bank: { accountName: str, accountNumber: str, ifsc: str, bankName: str, upiId: str },
    issuedAt: { type: Date, default: null },
    emailedAt: { type: Date, default: null },
    emailedTo: str,
    remindedOn: str,
    cancelReason: str,
  },
  { timestamps: true },
);
invoiceSchema.plugin(tenantPlugin);
invoiceSchema.plugin(auditFieldsPlugin);
invoiceSchema.index(...numberIndex);
invoiceSchema.index({ companyId: 1, date: -1 });
invoiceSchema.index({ companyId: 1, clientId: 1, status: 1 });
invoiceSchema.index({ companyId: 1, status: 1, balance: 1, dueDate: 1 });

const base = { clientId: { type: ObjectId, ref: 'Client', required: true }, invoiceId: { type: ObjectId, ref: 'Invoice', required: true }, number: { type: String, required: true }, date: { type: String, required: true }, createdBy: { type: ObjectId, ref: 'User' } };

/** Money received, or paid back. Never deleted: a wrong one is marked as cancelled. */
const paymentSchema = new mongoose.Schema(
  { ...base, kind: { type: String, enum: ['payment', 'refund'], default: 'payment' }, amount, tds: amount, mode: { type: String, enum: Object.keys(PAYMENT_MODES) }, reference: str, notes: str, cancelled: { type: Boolean, default: false } },
  { timestamps: true },
);
paymentSchema.plugin(tenantPlugin);
paymentSchema.index(...numberIndex);
paymentSchema.index({ invoiceId: 1 });
paymentSchema.index({ companyId: 1, date: -1 });

const creditNoteSchema = new mongoose.Schema({ ...base, reason: str, lines: [{ _id: false, index: Number, description: String, sac: str, gstRate: Number, amount: Number }], taxes, ...sums }, { timestamps: true });
creditNoteSchema.plugin(tenantPlugin);
creditNoteSchema.index(...numberIndex);
creditNoteSchema.index({ invoiceId: 1 });
creditNoteSchema.index({ companyId: 1, date: -1 });

export const Invoice = mongoose.model('Invoice', invoiceSchema);
export const InvoicePayment = mongoose.model('InvoicePayment', paymentSchema);
export const CreditNote = mongoose.model('CreditNote', creditNoteSchema);
