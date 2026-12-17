import mongoose from 'mongoose';

const HOOKS = ['countDocuments', 'find', 'findOne', 'findOneAndUpdate', 'updateOne', 'updateMany'];

/**
 * Soft delete: adds isDeleted/deletedAt/deletedBy and hides deleted docs from queries
 * unless the query is run with `.setOptions({ withDeleted: true })`.
 */
export function softDeletePlugin(schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  });

  schema.pre(HOOKS, function hideDeleted() {
    if (this.getOptions().withDeleted) return;
    if (this.getFilter().isDeleted === undefined) this.where({ isDeleted: { $ne: true } });
  });

  schema.methods.softDelete = function softDelete(userId) {
    this.isDeleted = true;
    this.deletedAt = new Date();
    this.deletedBy = userId || null;
    return this.save();
  };

  schema.methods.restore = function restore() {
    this.isDeleted = false;
    this.deletedAt = null;
    this.deletedBy = null;
    return this.save();
  };
}

/** createdBy / updatedBy audit fields. */
export function auditFieldsPlugin(schema) {
  schema.add({
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  });
}
