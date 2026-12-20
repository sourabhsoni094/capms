import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/** One message in someone's bell. `path` is a page inside their own panel, e.g. "leave". */
const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    path: { type: String, default: '' },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationSchema.plugin(tenantPlugin, { required: false });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 });

export const Notification = mongoose.model('Notification', notificationSchema);
