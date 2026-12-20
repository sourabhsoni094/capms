const DAY = 86_400_000;

/** How far `timeZone` is ahead of UTC at this moment, in ms. */
function offsetAt(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms);
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The moment "yyyy-mm-dd" (plus `addDays`) begins in the time zone, or null if it is not a date. */
function startOfDay(day, timeZone, addDays = 0) {
  const utc = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (Number.isNaN(utc)) return null;
  const local = utc + addDays * DAY;
  const guess = local - offsetAt(local, timeZone);
  return new Date(local - offsetAt(guess, timeZone)); // second pass settles daylight-saving changes
}

/** Mongo range covering whole days from `from` to `to` in the time zone, or null when neither is given. */
export function dayRange(from, to, timeZone) {
  const start = startOfDay(from, timeZone);
  const end = startOfDay(to, timeZone, 1);
  return start || end ? { ...(start && { $gte: start }), ...(end && { $lt: end }) } : null;
}

/** The month a moment falls in, as "yyyy-mm" in the time zone. */
export const monthKey = (date, timeZone) => new Date(date.getTime() + offsetAt(date.getTime(), timeZone)).toISOString().slice(0, 7);

/** The calendar day a moment falls on, as "yyyy-mm-dd" in the time zone. */
export const dayKey = (date, timeZone) => new Date(date.getTime() + offsetAt(date.getTime(), timeZone)).toISOString().slice(0, 10);

/** Minutes since midnight in the time zone. */
export function minutesInDay(date, timeZone) {
  const local = new Date(date.getTime() + offsetAt(date.getTime(), timeZone));
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** The moment the clock shows `minutes` since midnight on that day in the time zone. */
export function momentAt(day, minutes, timeZone) {
  const local = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  const guess = local - offsetAt(local, timeZone);
  return new Date(local - offsetAt(guess, timeZone));
}
