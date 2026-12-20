import mongoose from 'mongoose';
import { LETTER_TYPES } from '@capms/shared';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;

/** A letter made for one employee. They see it once it has been sent to them. */
const letterSchema = new mongoose.Schema(
  {
    type: { type: String, enum: Object.keys(LETTER_TYPES), required: true },
    title: { type: String, required: true },
    /** Filled in, and cleaned by utils/letterHtml.js before saving. */
    body: { type: String, required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    sentAt: { type: Date, default: null },
    sentTo: { type: String, default: '' },
  },
  { timestamps: true },
);
letterSchema.plugin(tenantPlugin);
letterSchema.index({ companyId: 1, createdAt: -1 });
letterSchema.index({ companyId: 1, userId: 1 });

export const Letter = mongoose.model('Letter', letterSchema);
