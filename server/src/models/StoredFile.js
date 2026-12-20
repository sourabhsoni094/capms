import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/** One file a firm has uploaded. Their sizes add up to the storage the firm has used. */
const storedFileSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, required: true },
    size: { type: Number, required: true },
    /** What the file belongs to, e.g. area "employee_document" with the user's id. */
    area: { type: String, required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    kind: { type: String, default: '' },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

storedFileSchema.plugin(tenantPlugin);
storedFileSchema.index({ companyId: 1, area: 1, ownerId: 1 });

export const StoredFile = mongoose.model('StoredFile', storedFileSchema);
