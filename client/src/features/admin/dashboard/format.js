const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12" -> "Dec", or "Dec 2026" with the year. January always shows its year. */
export function monthLabel(key, withYear = false) {
  const [year, month] = key.split('-');
  const name = NAMES[Number(month) - 1];
  if (withYear) return `${name} ${year}`;
  return month === '01' ? `${name} ${year.slice(2)}` : name;
}

/** Axis labels: ₹50K, ₹1.2L, ₹3Cr in rupees; $50K, $1.2M elsewhere. */
export function compactMoney(amount, currency) {
  const trim = (n) => String(Math.round(n * 100) / 100);
  const size = Math.abs(amount);
  const units = currency === 'INR' ? [[1e7, 'Cr'], [1e5, 'L'], [1e3, 'K']] : [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  const [divisor, suffix] = units.find(([d]) => size >= d) || [1, ''];
  const symbol = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency').value;
  return `${amount < 0 ? '-' : ''}${symbol}${trim(size / divisor)}${suffix}`;
}
