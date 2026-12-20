import { addDays, DEFAULT_SHIFT, isWorkingDay, weekStartOf } from '@capms/shared';
import { Client, DriveItem, Letter, nextSequence, Task, TimeEntry, Timesheet } from '../models/index.js';
import { fillLetter } from '../services/issuedLetter.service.js';
import { dayKey } from '../utils/dateRange.js';
import { seedInvoices } from './seedInvoices.js';

const MH = { city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const CLIENTS = [
  { name: 'Deccan Foods Private Limited', type: 'private_limited', pan: 'AAFCD4821K', gstin: '27AAFCD4821K1Z5', tan: 'PNED04821F', ...MH, contact: ['Rohan Kulkarni', 'Director', 'rohan@deccanfoods.test', '9822000101'], services: [['Statutory audit', 150000, 'yearly'], ['GST return filing', 6000, 'monthly']] },
  { name: 'Sahyadri Traders', type: 'partnership', pan: 'AAXFS1290M', gstin: '27AAXFS1290M1Z2', ...MH, contact: ['Meena Joshi', 'Partner', 'meena@sahyadri.test', '9822000102'], services: [['Bookkeeping', 12000, 'monthly'], ['Tax audit', 45000, 'yearly']] },
  { name: 'Bengaluru Software LLP', type: 'llp', pan: 'AAKFB7731P', gstin: '29AAKFB7731P1Z8', cin: 'AAB-1234', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', contact: ['Anil Shetty', 'Designated partner', 'anil@blrsoft.test', '9845000103'], services: [['ROC compliance', 18000, 'yearly'], ['GST return filing', 5000, 'monthly']] },
  { name: 'Kavita Deshmukh', type: 'individual', pan: 'ABCPD1234E', ...MH, services: [['Income tax return', 3500, 'yearly']] },
];

/** [title, client, person, status, priority, days until due, steps]. Numbers count in the lists above. */
const TASKS = [
  ['GSTR-3B for last month', 0, 1, 'in_progress', 'high', 2, ['Match input credit with GSTR-2B', 'Pay the tax', 'File the return']],
  ['Vouching for April to September', 0, 1, 'todo', 'normal', 6, []],
  ['Bank reconciliation', 1, 2, 'review', 'normal', 0, []],
  ['Reply to GST notice', 1, 0, 'todo', 'urgent', -2, ['Read the notice', 'Draft the reply', 'Get it signed']],
  ['LLP Form 8', 2, 2, 'todo', 'normal', 12, []],
  ['Collect Form 16 and bank statements', 3, 1, 'done', 'low', -5, []],
];

/** Clients and, in later parts, their work for a demo firm. */
export async function seedWork(company, owner, staff) {
  const own = { companyId: company._id, createdBy: owner._id };
  const clients = [];
  for (const [i, { contact, services, ...c }] of CLIENTS.entries()) {
    clients.push(
      await Client.create({
        ...own, ...c, code: `C${String(await nextSequence(`client:${company._id}`)).padStart(4, '0')}`,
        email: contact?.[2] || '', phone: contact?.[3] || '', partnerId: owner._id, managerId: staff[i % staff.length]._id,
        contacts: contact ? [{ name: contact[0], designation: contact[1], email: contact[2], phone: contact[3] }] : [],
        services: services.map(([name, fee, cycle]) => ({ name, fee, cycle })),
      }),
    );
  }
  const today = dayKey(new Date(), 'Asia/Kolkata');
  await Task.create(
    TASKS.map(([title, client, person, status, priority, due, steps], i) => ({
      ...own, title, clientId: clients[client]._id, assigneeIds: [staff[person % staff.length]._id], status, priority, dueDate: addDays(today, due), startDate: addDays(today, due - 4),
      checklist: steps.map((text) => ({ text })), order: i * 1000, completedAt: status === 'done' ? new Date() : null,
    })),
  );

  // Last week's hours, approved except for one person's, and this week's so far.
  const monday = weekStartOf(today);
  const days = Array.from({ length: 12 }, (_, i) => addDays(monday, i - 7)).filter((d) => d <= today && isWorkingDay(DEFAULT_SHIFT, d));
  const approved = (person, date) => date < monday && person !== 1;
  await TimeEntry.insertMany(
    staff.flatMap((user, u) =>
      days.flatMap((date, d) => {
        const common = { companyId: company._id, userId: user._id, date, approved: approved(u, date) };
        return [
          { ...common, clientId: clients[(u + d) % clients.length]._id, minutes: 300 - ((u + d) % 3) * 30, billable: true, notes: 'Client work' },
          { ...common, minutes: 90 + (d % 2) * 30, notes: 'Review and training' },
        ];
      }),
    ),
  );
  await Timesheet.create(staff.map((user, u) => ({ companyId: company._id, userId: user._id, weekStart: addDays(monday, -7), status: u === 1 ? 'submitted' : 'approved', submittedAt: new Date(), decidedBy: u === 1 ? null : owner._id, decidedAt: u === 1 ? null : new Date() })));
  await seedInvoices(company, owner, clients);
  for (const user of staff) {
    const { title, body } = await fillLetter(user, 'joining', true);
    await Letter.create({ ...own, type: 'joining', title, body, userId: user._id, sentAt: new Date(), sentTo: user.email });
  }
  const everyone = (access) => [{ to: 'everyone', access }];
  await DriveItem.create([
    { ...own, kind: 'folder', name: 'Templates and checklists', shares: everyone('view') },
    { ...own, kind: 'folder', name: clients[0].name, clientId: clients[0]._id, shares: everyone('edit') },
    { ...own, kind: 'folder', name: 'Partners only' },
  ]);
  return clients;
}
