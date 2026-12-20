/**
 * Attendance rules as pure functions. Days are "yyyy-mm-dd" and times are "HH:mm", both in the
 * platform time zone, so the server and the browser always agree.
 */
export const WEEKDAYS = Object.freeze(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

/** Used when a firm has no shift of its own. */
export const DEFAULT_SHIFT = Object.freeze({
  name: 'General',
  start: '09:30',
  end: '18:30',
  graceMinutes: 10,
  halfDayAfterMinutes: 120,
  fullDayHours: 7,
  halfDayHours: 4,
  workingDays: Object.freeze([1, 2, 3, 4, 5, 6]),
  saturdaysOff: Object.freeze([2, 4]),
});

export const ATTENDANCE_STATUS = Object.freeze({
  present: { label: 'Present', short: 'P' },
  half_day: { label: 'Half day', short: 'HD' },
  absent: { label: 'Absent', short: 'A' },
  leave: { label: 'Leave', short: 'L' },
  holiday: { label: 'Holiday', short: 'H' },
  week_off: { label: 'Week off', short: 'WO' },
});

/** Statuses a person can be given by hand. */
export const MANUAL_STATUSES = Object.freeze(['present', 'half_day', 'absent']);

export const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const timeFrom = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** 135 -> "2h 15m" */
export const formatMinutes = (minutes) => `${Math.floor(minutes / 60)}h ${String(Math.round(minutes % 60)).padStart(2, '0')}m`;

export const weekdayOf = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Every day of "yyyy-mm". */
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** False on the shift's weekly offs, including "2nd and 4th Saturday" style offs. */
export function isWorkingDay(shift, day) {
  const weekday = weekdayOf(day);
  if (!shift.workingDays.includes(weekday)) return false;
  return weekday !== 6 || !shift.saturdaysOff.includes(Math.ceil(Number(day.slice(8)) / 7));
}

/**
 * Judge one day. `inAt` and `outAt` are minutes since midnight; `outAt` is null while the person
 * is still at work, and the status is then provisional.
 */
export function assessDay(shift, inAt, outAt = null) {
  const lateBy = inAt - minutesOf(shift.start);
  const late = lateBy > shift.graceMinutes;
  const arrivedForHalf = shift.halfDayAfterMinutes > 0 && lateBy > shift.halfDayAfterMinutes;
  const workedMinutes = outAt === null ? 0 : Math.max(0, outAt - inAt);
  let status = arrivedForHalf ? 'half_day' : 'present';
  if (outAt !== null) {
    if (workedMinutes < shift.halfDayHours * 60) status = 'absent';
    else if (workedMinutes < shift.fullDayHours * 60) status = 'half_day';
  }
  return { status, late, lateMinutes: late ? lateBy : 0, workedMinutes };
}
