import mongoose from 'mongoose';

/**
 * Refresh tokens are opaque random strings; only their SHA-256 hash is stored.
 * Each login starts a `family`; every refresh rotates within the family. Presenting an
 * already-rotated token is treated as theft and revokes the whole family.
 */
const refreshTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedBy: { type: String, default: null },
    impersonatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);

// Mongo removes expired tokens automatically.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);
