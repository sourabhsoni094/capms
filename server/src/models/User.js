import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLE_LIST, USER_STATUS } from '@capms/shared';
import { tenantPlugin } from './plugins/tenant.js';
import { softDeletePlugin, auditFieldsPlugin } from './plugins/softDelete.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
// bcrypt cost. Tests lower it via BCRYPT_ROUNDS to keep the suite fast.
const BCRYPT_ROUNDS = Math.max(4, Number(process.env.BCRYPT_ROUNDS) || 12);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    avatarUrl: { type: String, default: '' },
    password: { type: String, select: false },
    role: { type: String, enum: ROLE_LIST, required: true, index: true },
    /** Custom sub-role inside a company (Partner, Manager...) or a platform staff role. */
    roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null },
    /** True for the company account that registered the firm. Has every permission in its plan. */
    isOwner: { type: Boolean, default: false },
    status: { type: String, enum: Object.values(USER_STATUS), default: USER_STATUS.ACTIVE },
    emailVerified: { type: Boolean, default: false },
    twoFactorEnabled: { type: Boolean, default: false },
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null, select: false },
    passwordChangedAt: { type: Date, default: null },
    /** The bell always works; this turns off the emails. */
    emailNotifications: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Users is tenant-optional: platform admins have no companyId and login looks users up
// by email before a tenant is known. Within an authenticated company request it is scoped.
userSchema.plugin(tenantPlugin, { required: false });
userSchema.plugin(softDeletePlugin);
userSchema.plugin(auditFieldsPlugin);

// One login per email across the platform.
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ companyId: 1, role: 1, status: 1 });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password') || !this.password) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
  if (!this.isNew) this.passwordChangedAt = new Date();
});

userSchema.methods.comparePassword = function comparePassword(plain) {
  if (!this.password) return Promise.resolve(false);
  return bcrypt.compare(plain, this.password);
};

userSchema.methods.isLocked = function isLocked() {
  return Boolean(this.lockUntil && this.lockUntil > new Date());
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const { _id, name, email, phone, avatarUrl, role, roleId, isOwner, status, companyId } = this;
  return {
    id: String(_id),
    name,
    email,
    phone,
    avatarUrl,
    role,
    roleId: roleId ? String(roleId) : null,
    isOwner,
    status,
    companyId: companyId ? String(companyId) : null,
    emailVerified: this.emailVerified,
    twoFactorEnabled: this.twoFactorEnabled,
    emailNotifications: this.emailNotifications !== false,
    lastLoginAt: this.lastLoginAt,
  };
};

export const User = mongoose.model('User', userSchema);
