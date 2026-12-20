import mongoose from 'mongoose';

/** Atomic sequences (receipt numbers, invoice numbers per FY). Key e.g. "receipt:2026-27". */
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
export const Counter = mongoose.model('Counter', counterSchema);

export async function nextSequence(key) {
  const c = await Counter.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return c.seq;
}

const istMonth = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric' });

/** Indian financial year label for a date, e.g. 2026-27 (April-March), by the date in India. */
export function financialYear(date = new Date()) {
  const p = Object.fromEntries(istMonth.formatToParts(date).map((x) => [x.type, Number(x.value)]));
  const y = p.month >= 4 ? p.year : p.year - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
