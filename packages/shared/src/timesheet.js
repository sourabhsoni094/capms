import { addDays } from './leave.js';

export const TIMESHEET_STATUS = Object.freeze({ draft: 'Not sent', submitted: 'Waiting', approved: 'Approved', rejected: 'Sent back' });

/** The Monday of the week `day` is in. */
export const weekStartOf = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

export const hoursText = (minutes) => `${Math.round((minutes / 60) * 100) / 100} h`;
