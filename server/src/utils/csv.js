const BOM = String.fromCharCode(0xfeff); // makes Excel read the file as UTF-8

function cell(v) {
  const s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  // Neutralise spreadsheet formula injection and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const toCsv = (rows) => rows.map((r) => r.map(cell).join(',')).join('\r\n');

/** Read CSV text into rows of trimmed cells. Blank rows are dropped. Undoes the quote toCsv puts before formulas. */
export function parseCsv(text) {
  const rows = [[]];
  let cellText = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  const endCell = () => {
    rows.at(-1).push(cellText.trim().replace(/^'(?=[=+\-@])/, ''));
    cellText = '';
  };
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cellText += c;
      else if (src[i + 1] === '"') {
        cellText += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      endCell();
      rows.push([]);
    } else cellText += c;
  }
  endCell();
  return rows.filter((r) => r.some(Boolean));
}

/** Send rows as "<name>-<today>.csv". */
export function sendCsv(res, name, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`${BOM}${csv}`);
}
