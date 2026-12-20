import { addDays, assessDay, daysInMonth, DEFAULT_SHIFT, isWorkingDay, leaveYearOf } from '@capms/shared';
import { Attendance, Branch, Department, Designation, EmployeeProfile, Holiday, LeaveRequest, LeaveType, nextSequence, PayRun, Payslip } from '../models/index.js';
import { requestContext } from '../config/context.js';
import { buildRun } from '../services/payroll.service.js';
import { dayKey, momentAt } from '../utils/dateRange.js';
import { seal } from '../utils/secretBox.js';

const TZ = 'Asia/Kolkata';
const DAY = 86_400_000;
const HOLIDAYS = [['01-26', 'Republic Day'], ['08-15', 'Independence Day'], ['10-02', 'Gandhi Jayanti'], ['12-25', 'Christmas']];

/** Departments, employee details, holidays and recent attendance for a demo firm. */
export async function seedFirm(company, owner, staff) {
  const own = { companyId: company._id, createdBy: owner._id };
  const named = (Model, names) => Model.create(names.map((name) => ({ name, ...own })));
  const [audit, tax] = await named(Department, ['Audit', 'Taxation', 'Accounts']);
  const [manager, article, accountant] = await named(Designation, ['Manager', 'Article Assistant', 'Accountant']);
  const office = await Branch.create({ name: 'Head office', address: company.address.city, ...own });
  const today = dayKey(new Date(), TZ);
  const holidays = HOLIDAYS.map(([day, name]) => ({ name, date: `${today.slice(0, 4)}-${day}`, ...own }));
  await Holiday.create(holidays);

  for (const [i, user] of staff.entries()) {
    await EmployeeProfile.create({
      ...own,
      userId: user._id,
      employeeCode: `EMP${String(await nextSequence(`employee:${company._id}`)).padStart(3, '0')}`,
      departmentId: [audit, audit, tax][i]._id,
      designationId: [manager, article, accountant][i]._id,
      branchId: office._id,
      managerId: i ? staff[0]._id : owner._id,
      employmentType: i === 1 ? 'article' : 'full_time',
      joiningDate: `${Number(today.slice(0, 4)) - 1}-04-01`,
      pay: {
        annualCtc: [960000, 180000, 540000][i], overrides: i ? {} : { TDS: 4500 },
        accountName: user.name, accountNumber: i === 1 ? '' : seal(`50100${200300400 + i}`, `bank:${user._id}`), ifsc: i === 1 ? '' : 'HDFC0000240', bankName: i === 1 ? '' : 'HDFC Bank',
      },
    });
  }

  const lastMonth = dayKey(new Date(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) - DAY), 'UTC').slice(0, 7);
  const days = [...daysInMonth(lastMonth), ...daysInMonth(today.slice(0, 7))].filter((d) => d < today && isWorkingDay(DEFAULT_SHIFT, d) && !holidays.some((h) => h.date === d));
  const rows = staff.flatMap((user, u) =>
    days.flatMap((date, d) => {
      const n = (d * 7 + u * 5) % 23; // fixed pattern, so the demo looks the same every time
      if (n === 11) return []; // absent
      const inAt = 9 * 60 + 15 + (n === 4 ? 55 : n);
      const outAt = n === 9 ? 14 * 60 + 10 : 18 * 60 + 25 + n * 2;
      return {
        companyId: company._id, userId: user._id, date, shift: DEFAULT_SHIFT, source: 'web',
        clockIn: momentAt(date, inAt, TZ), clockOut: momentAt(date, outAt, TZ), ...assessDay(DEFAULT_SHIFT, inAt, outAt),
      };
    }),
  );
  if (rows.length) await Attendance.insertMany(rows);

  // One approved leave and one waiting for an answer, both on coming working days.
  const types = await LeaveType.find({ companyId: company._id });
  const coming = (n) => Array.from({ length: 40 }, (_, i) => addDays(today, n + i)).find((d) => isWorkingDay(DEFAULT_SHIFT, d) && !holidays.some((h) => h.date === d));
  const leave = (user, code, date, more) => {
    const type = types.find((t) => t.code === code);
    return { companyId: company._id, userId: user._id, leaveTypeId: type._id, code, paid: type.paid, from: date, to: date, dates: [date], days: 1, year: leaveYearOf(date, 4), ...more };
  };
  await LeaveRequest.create([
    leave(staff[0], 'CL', coming(5), { reason: 'Family function', status: 'approved', decidedBy: owner._id, decidedAt: new Date(), approvals: [{ by: owner._id, at: new Date() }] }),
    leave(staff[1], 'SL', coming(3), { reason: 'Dentist appointment' }),
  ]);

  // Last month's payroll, finished.
  await requestContext.runAsTenant(company._id, async () => {
    const run = await PayRun.create({ companyId: company._id, month: lastMonth, createdBy: owner._id });
    await buildRun(run);
    await PayRun.updateOne({ _id: run._id }, { status: 'final', finalisedBy: owner._id, finalisedAt: new Date() });
    await Payslip.updateMany({ runId: run._id }, { final: true });
  });
}
