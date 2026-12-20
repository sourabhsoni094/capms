import { isWorkingDay } from './attendance.js';

/* Leave rules as pure functions. A leave year is named by the calendar year it starts in. */

export const LEAVE_STATUS = Object.freeze({ pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' });
export const HALF_DAYS = Object.freeze({ first: 'First half', second: 'Second half' });

export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Every day from `from` to `to`, both included. */
export function daysBetween(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

export const leaveYearOf = (day, startMonth) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < startMonth ? 1 : 0);

export function leaveYearRange(year, startMonth) {
  const from = `${year}-${String(startMonth).padStart(2, '0')}-01`;
  return { from, to: addDays(`${year + 1}${from.slice(4)}`, -1) };
}

/** "2026", or "2026-27" when the year does not start in January. */
export const leaveYearLabel = (year, startMonth) => (startMonth === 1 ? String(year) : `${year}-${String((year + 1) % 100).padStart(2, '0')}`);

/** The days that really use up leave: not weekly offs or holidays. `holidays` is a Set or Map of days. */
export const leaveDates = ({ from, to }, shift, holidays) => daysBetween(from, to).filter((d) => isWorkingDay(shift, d) && !holidays.has(d));

const roundHalf = (n) => Math.round(n * 2) / 2;

/** Someone who joins during the year gets the months that are left, the joining month included. */
export function quotaFor(yearlyQuota, year, startMonth, joiningDate) {
  if (!joiningDate) return yearlyQuota;
  const { from, to } = leaveYearRange(year, startMonth);
  if (joiningDate <= from) return yearlyQuota;
  if (joiningDate > to) return 0;
  const gone = (Number(joiningDate.slice(0, 4)) - year) * 12 + Number(joiningDate.slice(5, 7)) - startMonth;
  return roundHalf((yearlyQuota * (12 - gone)) / 12);
}

/**
 * One leave type over consecutive years. `years` is [{ year, quota, carryForwardMax, adjustment, encashed, used, pending }]
 * in order; each year starts with what the year before left over, up to that year's carry-forward limit.
 */
export function leaveBalances(years) {
  let previous = null;
  return years.map((y) => {
    const opening = previous?.year === y.year - 1 ? Math.min(previous.carryForwardMax, Math.max(0, previous.closing)) : 0;
    const closing = opening + y.quota + y.adjustment - y.encashed - y.used;
    previous = { year: y.year, closing, carryForwardMax: y.carryForwardMax };
    return { ...y, opening, balance: closing, available: closing - y.pending };
  });
}
