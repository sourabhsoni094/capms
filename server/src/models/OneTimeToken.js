import mongoose from 'mongoose';

export const OTT_TYPES = Object.freeze({
  PASSWORD_RESET: 'password_reset',
  EMAIL_VERIFY: 'email_verify',
  INVITE: 'invite',
  TWO_FACTOR: 'two_factor',
});

/** Single-use tokens (reset links, verification links, invites, 2FA codes). Hash only. */
const oneTimeTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: Object.values(OTT_TYPES), required: true },
    tokenHash: { type: String, required: true, index: true },
    /** For 2FA: hash of the emailed 6-digit code; tokenHash holds the challenge token. */
    codeHash: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

oneTimeTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

export const OneTimeToken = mongoose.model('OneTimeToken', oneTimeTokenSchema);
