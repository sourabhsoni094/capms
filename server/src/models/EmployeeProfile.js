import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';
import { auditFieldsPlugin } from './plugins/softDelete.js';

const ref = (model) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, default: null });
const str = { type: String, default: '' };

/** HR details of one user. Days are "yyyy-mm-dd" strings, so no time zone can shift them. */
const employeeProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    employeeCode: { type: String, required: true },
    departmentId: ref('Department'),
    designationId: ref('Designation'),
    branchId: ref('Branch'),
    shiftId: ref('Shift'),
    managerId: ref('User'),
    employmentType: { type: String, default: 'full_time' },
    joiningDate: str,
    leavingDate: str,
    dob: str,
    gender: str,
    personalEmail: str,
    address: str,
    emergencyName: str,
    emergencyPhone: str,
    pan: str,
    pay: {
      annualCtc: { type: Number, default: null },
      /** Own values for pay components, by code. */
      overrides: { type: Object, default: {} },
      accountName: str,
      /** Encrypted (utils/secretBox.js). */
      accountNumber: str,
      ifsc: str,
      bankName: str,
    },
  },
  { timestamps: true },
);

employeeProfileSchema.plugin(tenantPlugin);
employeeProfileSchema.plugin(auditFieldsPlugin);
employeeProfileSchema.index({ companyId: 1, employeeCode: 1 }, { unique: true });

export const EmployeeProfile = mongoose.model('EmployeeProfile', employeeProfileSchema);
