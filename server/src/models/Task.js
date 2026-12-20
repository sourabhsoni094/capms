import { TASK_PRIORITIES, TASK_REPEATS } from '@capms/shared';
import mongoose from 'mongoose';
import { auditFieldsPlugin, softDeletePlugin } from './plugins/softDelete.js';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;
const people = [{ type: ObjectId, ref: 'User' }];
const client = { type: ObjectId, ref: 'Client', default: null };
const priority = { type: String, enum: Object.keys(TASK_PRIORITIES), default: 'normal' };
const day = { type: String, default: '' };

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: { type: String, default: '' },
    clientId: client,
    assigneeIds: people,
    priority,
    /** The id of one of the firm's columns (firm settings, "tasks"). */
    status: { type: String, required: true },
    startDate: day,
    dueDate: day,
    checklist: [{ text: String, done: { type: Boolean, default: false } }],
    /** Place in its column, smallest first. */
    order: { type: Number, default: 0 },
    completedAt: { type: Date, default: null },
    seriesId: { type: ObjectId, ref: 'TaskSeries', default: null },
    /** Set on compliance tasks, so the same return is never added twice for a client. */
    templateKey: { type: String, default: '' },
    period: { type: String, default: '' },
    commentCount: { type: Number, default: 0 },
    fileCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
taskSchema.plugin(tenantPlugin);
taskSchema.plugin(softDeletePlugin);
taskSchema.plugin(auditFieldsPlugin);
taskSchema.index({ companyId: 1, status: 1, order: 1 });
taskSchema.index({ companyId: 1, dueDate: 1 });
taskSchema.index({ companyId: 1, assigneeIds: 1, dueDate: 1 });
taskSchema.index({ companyId: 1, clientId: 1 });
taskSchema.index({ seriesId: 1, dueDate: 1 }, { unique: true, partialFilterExpression: { seriesId: { $type: 'objectId' } } });
taskSchema.index({ clientId: 1, templateKey: 1, period: 1 }, { unique: true, partialFilterExpression: { templateKey: { $gt: '' }, isDeleted: false } });

/** A repeating task: what each new one is made from. */
const seriesSchema = new mongoose.Schema(
  {
    title: String,
    description: { type: String, default: '' },
    clientId: client,
    assigneeIds: people,
    priority,
    checklist: [{ _id: false, text: String }],
    cycle: { type: String, enum: Object.keys(TASK_REPEATS), required: true },
    /** Due date number 0. The rest are counted from it. */
    firstDue: { type: String, required: true },
    /** Days between the start and the due date. */
    span: { type: Number, default: 0 },
    /** Number of the next due date to make a task for. */
    next: { type: Number, default: 1 },
    until: day,
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
seriesSchema.plugin(tenantPlugin);
seriesSchema.plugin(auditFieldsPlugin);
seriesSchema.index({ active: 1, companyId: 1 });

/** Comments and the history of a task, in one timeline. */
const noteSchema = new mongoose.Schema(
  {
    taskId: { type: ObjectId, ref: 'Task', required: true },
    kind: { type: String, enum: ['comment', 'activity'], required: true },
    text: { type: String, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
noteSchema.plugin(tenantPlugin);
noteSchema.index({ taskId: 1, createdAt: 1 });

export const Task = mongoose.model('Task', taskSchema);
export const TaskSeries = mongoose.model('TaskSeries', seriesSchema);
export const TaskNote = mongoose.model('TaskNote', noteSchema);
