import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/** One document per section. companyId null = platform; a firm's own overrides carry its id. */
const settingSchema = new mongoose.Schema(
  {
    section: { type: String, required: true },
    /** Secret fields are stored encrypted (utils/secretBox.js). */
    values: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, minimize: false },
);

settingSchema.plugin(tenantPlugin, { required: false });
settingSchema.path('companyId').index(false);
settingSchema.index({ companyId: 1, section: 1 }, { unique: true });

export const Setting = mongoose.model('Setting', settingSchema);
