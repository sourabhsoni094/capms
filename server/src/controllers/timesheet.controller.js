import { TIME_REPORTS } from '@capms/shared';
import * as sheets from '../services/timesheet.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { created, ok } from '../utils/response.js';
import { sendXlsx } from '../utils/workbook.js';

const reportQuery = ({ by, from, to, approved }) => ({ by: Object.hasOwn(TIME_REPORTS, by || '') ? by : 'employee', from, to, approvedOnly: approved === 'true' });

export const myWeek = async (req, res) => ok(res, await sheets.getWeek(req, req.params.start));
export const userWeek = async (req, res) => ok(res, await sheets.getWeek(req, req.params.start, req.params.userId));
export const addEntry = async (req, res) => created(res, await sheets.addEntry(req, req.body), 'Hours added');
export const updateEntry = async (req, res) => ok(res, await sheets.updateEntry(req, req.params.id, req.body), { message: 'Hours saved' });
export const removeEntry = async (req, res) => ok(res, await sheets.removeEntry(req, req.params.id), { message: 'Hours deleted' });
export const submit = async (req, res) => {
  const week = await sheets.submitWeek(req, req.params.start);
  ok(res, week, { message: week.status === 'approved' ? 'Week approved' : 'Week sent for approval' });
};
export const recall = async (req, res) => ok(res, await sheets.recallWeek(req, req.params.start), { message: 'Week taken back' });
export const listWeeks = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await sheets.listWeeks({ ...q, status: req.query.status });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const decide = async (req, res) => {
  await sheets.decideWeek(req, req.params.id, req.body);
  ok(res, null, { message: req.body.decision === 'approved' ? 'Week approved' : 'Week sent back' });
};
export const reopen = async (req, res) => {
  await sheets.reopenWeek(req, req.params.id);
  ok(res, null, { message: 'Week reopened' });
};
export const report = async (req, res) => ok(res, await sheets.timeReport(reportQuery(req.query)));
export const exportReport = async (req, res) => sendXlsx(res, `hours-${req.query.from}-to-${req.query.to}`, await sheets.exportReport(req, reportQuery(req.query)));
