import mongoose from 'mongoose';
import { LETTER_TYPES } from '@capms/shared';
import { tenantPlugin } from './plugins/tenant.js';

/** An edited letter. companyId null = platform default; a firm's own version carries its id. */
const letterTemplateSchema = new mongoose.Schema(
  {
    type: { type: String, enum: Object.keys(LETTER_TYPES), required: true },
    title: { type: String, required: true, trim: true },
    /** Cleaned by utils/letterHtml.js before saving. */
    body: { type: String, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

letterTemplateSchema.plugin(tenantPlugin, { required: false });
letterTemplateSchema.path('companyId').index(false);
letterTemplateSchema.index({ companyId: 1, type: 1 }, { unique: true });

export const LetterTemplate = mongoose.model('LetterTemplate', letterTemplateSchema);
