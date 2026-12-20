import { PAYROLL_TEAM_PERMISSIONS } from '@capms/shared';
import { hasFullAccess } from '../services/access.js';
import * as payroll from '../services/payroll.service.js';
import { sendCsv } from '../utils/csv.js';
import { created, ok } from '../utils/response.js';
import { sendXlsx } from '../utils/workbook.js';

export const mine = async (req, res) => ok(res, await payroll.myPayslips(req.user._id));
export const slipPdf = async (req, res) => {
  const team = hasFullAccess(req.user) || PAYROLL_TEAM_PERMISSIONS.some((p) => req.permissions.has(p));
  const { name, buffer } = await payroll.getSlipPdf(req, req.params.id, team);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send(buffer);
};
export const list = async (_req, res) => ok(res, await payroll.listRuns());
export const get = async (req, res) => ok(res, await payroll.getRun(req.params.id));
export const create = async (req, res) => created(res, await payroll.createRun(req, req.body), 'Payroll worked out. Check it before you finalise it');
export const refresh = async (req, res) => ok(res, await payroll.refreshRun(req.params.id), { message: 'Worked out again' });
export const remove = async (req, res) => {
  await payroll.deleteRun(req, req.params.id);
  ok(res, null, { message: 'Draft deleted' });
};
export const updateSlip = async (req, res) => ok(res, await payroll.updateSlip(req, req.params.id, req.body), { message: 'Payslip saved' });
export const finalise = async (req, res) => ok(res, await payroll.finaliseRun(req, req.params.id), { message: 'Payroll is final' });
export const reopen = async (req, res) => ok(res, await payroll.reopenRun(req, req.params.id), { message: 'Payroll reopened' });
export const email = async (req, res) => {
  const { run, people } = await payroll.emailSlips(req, req.params.id);
  ok(res, run, { message: `${people} payslip${people === 1 ? '' : 's'} sent` });
};
export const bankFile = async (req, res) => {
  const { month, csv } = await payroll.bankFile(req, req.params.id);
  sendCsv(res, `salary-transfer-${month}`, csv);
};
export const summary = async (req, res) => {
  const { month, buffer } = await payroll.payrollSummary(req, req.params.id);
  sendXlsx(res, `payroll-${month}`, buffer);
};
