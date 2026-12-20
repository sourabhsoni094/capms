import { LEAVE_TEAM_PERMISSIONS } from '@capms/shared';
import * as leave from '../services/leave.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { sendCsv } from '../utils/csv.js';
import { created, ok } from '../utils/response.js';

const isTeam = (req) => LEAVE_TEAM_PERMISSIONS.some((p) => req.permissions.has(p));
const MESSAGES = { approved: 'Leave approved', rejected: 'Leave rejected', pending: 'Approved. It now needs a second approval' };

export const mine = async (req, res) => ok(res, await leave.myLeave(req));
export const preview = async (req, res) => ok(res, await leave.previewLeave(req, req.body));
export const balances = async (req, res) => ok(res, await leave.teamBalances(req, req.query));
export const exportBalances = async (req, res) => sendCsv(res, 'leave-balances', await leave.exportBalances(req, req.query));
export const updateBalance = async (req, res) => {
  await leave.updateBalance(req, req.params.userId, req.body);
  ok(res, null, { message: 'Balance saved' });
};
export const list = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await leave.listRequests(req, { ...q, team: req.query.scope === 'team' && isTeam(req), status: req.query.status });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const apply = async (req, res) => created(res, await leave.requestLeave(req, req.body), 'Request sent');
export const cancel = async (req, res) => {
  await leave.cancelRequest(req, req.params.id);
  ok(res, null, { message: 'Leave cancelled' });
};
export const decide = async (req, res) => {
  const item = await leave.decideRequest(req, req.params.id, req.body);
  ok(res, item, { message: MESSAGES[item.status] });
};
export const calendar = async (req, res) => ok(res, await leave.leaveCalendar({ ...req.query, team: isTeam(req) }));
