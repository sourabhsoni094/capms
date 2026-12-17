import mongoose from 'mongoose';
import { ADMIN_PERMISSION_LIST, PERMISSION_LIST } from '@capms/shared';

const ALL_KEYS = new Set([...PERMISSION_LIST, ...ADMIN_PERMISSION_LIST]);
import { tenantPlugin } from './plugins/tenant.js';
import { softDeletePlugin, auditFieldsPlugin } from './plugins/softDelete.js';

const roleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    /** 'company' roles belong to a tenant; 'platform' roles are for Admin's internal staff. */
    scope: { type: String, enum: ['company', 'platform'], default: 'company' },
    permissions: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.every((p) => ALL_KEYS.has(p)),
        message: 'Unknown permission key',
      },
    },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
);

roleSchema.plugin(tenantPlugin, { required: false });
roleSchema.plugin(softDeletePlugin);
roleSchema.plugin(auditFieldsPlugin);
roleSchema.index({ companyId: 1, name: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

export const Role = mongoose.model('Role', roleSchema);
