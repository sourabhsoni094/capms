import * as attendance from '../services/attendance.service.js';
import { registerWorkbook } from '../services/attendanceExport.service.js';
import { audit } from '../services/audit.service.js';
import { created, ok } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';

export const today = async (req, res) => ok(res, await attendance.todayState(req));
export const clockIn = async (req, res) => ok(res, await attendance.clockIn(req, req.body), { message: 'Clocked in' });
export const clockOut = async (req, res) => ok(res, await attendance.clockOut(req, req.body), { message: 'Clocked out' });
export const mine = async (req, res) => ok(res, await attendance.myMonth(req, req.query.month));
export const register = async (req, res) => ok(res, await attendance.register(req.query));

export const exportRegister = async (req, res) => {
  const file = await registerWorkbook(await attendance.register(req.query), req.company.name);
  await audit(req, 'attendance.exported', { meta: { month: req.query.month } });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${req.query.month}.xlsx"`);
  res.send(file);
};

export const editDay = async (req, res) => {
  await attendance.editDay(req, req.params.userId, req.params.date, req.body);
  ok(res, null, { message: 'Attendance saved' });
};
export const clearDay = async (req, res) => {
  await attendance.clearDay(req, req.params.userId, req.params.date);
  ok(res, null, { message: 'Attendance cleared' });
};

export const listRequests = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await attendance.listRequests(req, { ...q, team: req.query.scope === 'team', status: req.query.status });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const requestCorrection = async (req, res) => created(res, await attendance.requestCorrection(req, req.body), 'Request sent');
export const withdrawRequest = async (req, res) => {
  await attendance.withdrawRequest(req, req.params.id);
  ok(res, null, { message: 'Request withdrawn' });
};
export const decideRequest = async (req, res) =>
  ok(res, await attendance.decideRequest(req, req.params.id, req.body), { message: req.body.decision === 'approved' ? 'Request approved' : 'Request rejected' });
