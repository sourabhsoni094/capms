/** Date display shared by the UI, emails and PDFs, driven by the platform's General settings. */
export const DATE_FORMATS = Object.freeze(['dd MMM yyyy', 'dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd']);

export const TIMEZONES = Object.freeze(['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC']);

const formatters = new Map();
function partsOf(value, timeZone) {
  if (!formatters.has(timeZone)) {
    const base = { timeZone, year: 'numeric', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true };
    formatters.set(timeZone, [
      new Intl.DateTimeFormat('en-US', { ...base, month: '2-digit' }),
      new Intl.DateTimeFormat('en-US', { timeZone, month: 'short' }),
    ]);
  }
  const [full, month] = formatters.get(timeZone);
  const date = new Date(value);
  const p = Object.fromEntries(full.formatToParts(date).map((x) => [x.type, x.value]));
  return { ...p, monthShort: month.format(date) };
}

export function formatDateIn(value, { timezone = 'Asia/Kolkata', dateFormat = DATE_FORMATS[0], time = false } = {}) {
  if (!value) return '-';
  const p = partsOf(value, timezone);
  const date = dateFormat.replace(/MMM|MM|dd|yyyy/g, (t) => ({ MMM: p.monthShort, MM: p.month, dd: p.day, yyyy: p.year })[t]);
  return time ? `${date}, ${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()}` : date;
}
