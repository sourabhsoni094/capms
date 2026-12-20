import { FIRM_LISTS } from '@capms/shared';
import { Branch, Department, Designation, EmployeeProfile, Holiday, LeaveRequest, LeaveType, PayComponent, Shift } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { audit, changesBetween } from './audit.service.js';
import { applyTypeChange } from './leave.service.js';

/** `usedBy` is the employee field that points at an entry, which then cannot be deleted. */
const LISTS = {
  department: { Model: Department, usedBy: 'departmentId' },
  designation: { Model: Designation, usedBy: 'designationId' },
  branch: { Model: Branch, usedBy: 'branchId' },
  shift: { Model: Shift, usedBy: 'shiftId' },
  holiday: { Model: Holiday, sort: { date: 1 } },
  leave_type: { Model: LeaveType, inUse: async (id) => (await LeaveRequest.exists({ leaveTypeId: id })) && 'This leave type has been used, so it has to stay. Set its days to 0 instead.' },
  pay_component: { Model: PayComponent, sort: { type: -1, name: 1 } },
};

/** The object schema inside any .refine() wrappers. */
const innerOf = (schema) => (schema._def.schema ? innerOf(schema._def.schema) : schema);
const fieldsOf = (kind) => Object.keys(innerOf(FIRM_LISTS[kind].schema).shape);

const toItem = (kind, doc, employees) => ({
  id: String(doc._id),
  ...Object.fromEntries(fieldsOf(kind).map((f) => [f, doc[f]])),
  ...(employees !== undefined && { employees }),
});

export async function listItems(kind) {
  const { Model, sort = { name: 1 }, usedBy } = LISTS[kind];
  const docs = await Model.find({}).sort(sort).lean();
  if (!usedBy) return docs.map((d) => toItem(kind, d));
  const rows = await EmployeeProfile.aggregate([{ $group: { _id: `$${usedBy}`, n: { $sum: 1 } } }]);
  const counts = new Map(rows.map((r) => [String(r._id), r.n]));
  return docs.map((d) => toItem(kind, d, counts.get(String(d._id)) || 0));
}

async function load(kind, id) {
  const doc = await LISTS[kind].Model.findById(id);
  if (!doc) throw ApiError.notFound(`${FIRM_LISTS[kind].label} not found`);
  return doc;
}

async function save(kind, doc) {
  try {
    await doc.save();
  } catch (err) {
    if (err.code !== 11000) throw err;
    const field = ['name', 'code', 'date'].find((f) => f in (err.keyPattern || {})) || 'name';
    const message = field === 'date' ? 'There is already a holiday on this date' : `Another ${FIRM_LISTS[kind].label.toLowerCase()} has this ${field}`;
    throw ApiError.conflict(message, { code: 'DUPLICATE', details: [{ path: field, message }] });
  }
  // Exactly one shift is the default.
  if (kind === 'shift' && doc.isDefault) await Shift.updateMany({ _id: { $ne: doc._id }, isDefault: true }, { isDefault: false });
}

export async function createItem(req, kind, data) {
  const { Model } = LISTS[kind];
  const doc = new Model({ ...data, createdBy: req.user._id });
  if (kind === 'shift' && !(await Shift.countDocuments({ isDefault: true }))) doc.isDefault = true;
  await save(kind, doc);
  await audit(req, 'firm.item_created', { entity: Model.modelName, entityId: doc._id, meta: { list: kind, name: doc.name } });
  return listItems(kind);
}

export async function updateItem(req, kind, id, data) {
  const doc = await load(kind, id);
  if (kind === 'shift' && doc.isDefault && !data.isDefault) {
    throw ApiError.badRequest('Make another shift the default instead', { code: 'DEFAULT_SHIFT' });
  }
  const before = doc.toObject();
  doc.set({ ...data, updatedBy: req.user._id });
  await save(kind, doc);
  if (kind === 'leave_type') await applyTypeChange(req, doc);
  await audit(req, 'firm.item_updated', { entity: LISTS[kind].Model.modelName, entityId: doc._id, meta: { list: kind, name: doc.name, changes: changesBetween(before, doc.toObject(), fieldsOf(kind)) } });
  return listItems(kind);
}

export async function removeItem(req, kind, id) {
  const { Model, usedBy, inUse } = LISTS[kind];
  const doc = await load(kind, id);
  const reason = await inUse?.(doc._id);
  if (reason) throw ApiError.conflict(reason, { code: 'IN_USE' });
  if (kind === 'shift' && doc.isDefault) throw ApiError.conflict('The default shift cannot be deleted', { code: 'DEFAULT_SHIFT' });
  const used = usedBy ? await EmployeeProfile.countDocuments({ [usedBy]: doc._id }) : 0;
  if (used) throw ApiError.conflict(`${used} employee${used === 1 ? ' uses' : 's use'} this ${FIRM_LISTS[kind].label.toLowerCase()}. Change them first.`, { code: 'IN_USE' });
  await doc.deleteOne();
  await audit(req, 'firm.item_deleted', { entity: Model.modelName, entityId: doc._id, meta: { list: kind, name: doc.name } });
  return listItems(kind);
}
