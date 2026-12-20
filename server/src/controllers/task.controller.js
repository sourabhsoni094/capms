import * as tasks from '../services/task.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { sendCsv } from '../utils/csv.js';
import { created, ok } from '../utils/response.js';

export const list = async (req, res) => {
  const q = parseListQuery(req.query, { allowedSort: ['dueDate', 'createdAt', 'title'], defaultSort: 'dueDate' });
  const { items, total } = await tasks.listTasks(req, req.query, q);
  ok(res, items, { meta: pageMeta(q, total) });
};
export const exportCsv = async (req, res) => sendCsv(res, 'tasks', await tasks.exportTasks(req, req.query));
export const board = async (req, res) => ok(res, await tasks.board(req, req.query));
export const calendar = async (req, res) => ok(res, await tasks.calendar(req, req.query));
export const options = async (req, res) => ok(res, await tasks.taskOptions(req));
export const get = async (req, res) => ok(res, await tasks.getTask(req, req.params.id));
export const create = async (req, res) => created(res, await tasks.createTask(req, req.body), 'Task added');
export const update = async (req, res) => ok(res, await tasks.updateTask(req, req.params.id, req.body), { message: 'Task saved' });
export const move = async (req, res) => ok(res, await tasks.moveTask(req, req.params.id, req.body), { message: 'Task moved' });
export const reschedule = async (req, res) => ok(res, await tasks.rescheduleTask(req, req.params.id, req.body), { message: 'Dates changed' });
export const check = async (req, res) => ok(res, await tasks.checkStep(req, req.params.id, req.params.stepId, req.body.done));
export const comment = async (req, res) => created(res, await tasks.addComment(req, req.params.id, req.body.text), 'Comment added');
export const addFile = async (req, res) => created(res, await tasks.addFile(req, req.params.id, req.file, req.body), 'File added');
export const openFile = async (req, res) => ok(res, await tasks.openFile(req, req.params.id, req.params.fileId));
export const removeFile = async (req, res) => ok(res, await tasks.removeFile(req, req.params.id, req.params.fileId), { message: 'File deleted' });
export const remove = async (req, res) => {
  await tasks.deleteTask(req, req.params.id);
  ok(res, null, { message: 'Task deleted' });
};
export const compliance = async (req, res) => {
  const data = await tasks.createCompliance(req, req.body);
  created(res, data, `${data.created} task${data.created === 1 ? '' : 's'} added${data.skipped ? `, ${data.skipped} already there` : ''}`);
};
