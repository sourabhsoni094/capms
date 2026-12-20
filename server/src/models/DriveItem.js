import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;

/** A folder or file in the firm's drive. The bytes of a file are a StoredFile with area "drive". */
const driveItemSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['folder', 'file'], required: true },
    name: { type: String, required: true },
    parentId: { type: ObjectId, ref: 'DriveItem', default: null },
    /** Every folder above this one, from the top. */
    path: [{ type: ObjectId, ref: 'DriveItem' }],
    clientId: { type: ObjectId, ref: 'Client', default: null },
    fileId: { type: ObjectId, ref: 'StoredFile', default: null },
    type: { type: String, default: '' },
    size: { type: Number, default: 0 },
    /** Sharing a folder shares everything in it. */
    shares: [{ _id: false, to: { type: String, enum: ['everyone', 'role', 'user'] }, refId: { type: ObjectId, default: null }, access: { type: String, enum: ['view', 'edit'] } }],
    createdBy: { type: ObjectId, ref: 'User', required: true },
    /** The item that was put in the trash: this one, or a folder above it. */
    trashId: { type: ObjectId, default: null },
    trashedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
driveItemSchema.plugin(tenantPlugin);
driveItemSchema.index({ companyId: 1, parentId: 1, trashId: 1 });
driveItemSchema.index({ companyId: 1, path: 1 });
driveItemSchema.index({ companyId: 1, createdBy: 1 });
driveItemSchema.index({ trashedAt: 1 });

export const DriveItem = mongoose.model('DriveItem', driveItemSchema);
