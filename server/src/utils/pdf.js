import PDFDocument from 'pdfkit';

/* Shared parts of the PDFs a firm sends out: invoices, receipts, payslips, letters. A4, 50 pt margins. */

export const LEFT = 50;
export const RIGHT = 545;
const BOTTOM = 770;
export const INK = '#111827';
export const GREY = '#6b7280';

// The built-in fonts have no rupee sign, so amounts are printed as plain numbers with "INR" where needed.
export const amountText = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Resolves to the finished file as a Buffer. */
export function renderPdf({ title, author }, draw) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: title, Author: author } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/** Starts a new page when `height` more does not fit, and returns where to go on. */
export function room(doc, y, height) {
  if (y + height <= BOTTOM) return y;
  doc.addPage();
  return 50;
}

/** The firm on the left, what the paper is on the right. Returns the y below it. */
export function letterhead(doc, { logo, from, title, facts }) {
  let y = 50;
  if (logo) {
    try {
      doc.image(logo, LEFT, y, { fit: [140, 46] });
      y += 54;
    } catch {
      // A picture the PDF format cannot hold (WEBP): the name alone will do.
    }
  }
  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text(from.name, LEFT, y, { width: 280 });
  doc.font('Helvetica').fontSize(9).fillColor(GREY);
  for (const part of [from.address, from.gstin ? `GSTIN: ${from.gstin}` : from.pan && `PAN: ${from.pan}`, [from.phone, from.email].filter(Boolean).join(', ')]) if (part) doc.text(part, { width: 280 });
  const leftEnd = doc.y;
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(title, 340, 50, { width: RIGHT - 340, align: 'right' });
  doc.fontSize(9).fillColor(GREY).font('Helvetica').moveDown(0.3);
  for (const [label, value] of facts) doc.text(`${label}: ${value}`, { width: RIGHT - 340, align: 'right' });
  const end = Math.max(leftEnd, doc.y) + 12;
  doc.moveTo(LEFT, end).lineTo(RIGHT, end).strokeColor('#e5e7eb').stroke();
  return end + 12;
}

/** columns: [{ label, width, right, value(row) }]. The first column wraps. Returns the y below the table. */
export function table(doc, y, columns, rows) {
  const cells = (texts, top, height) => {
    let x = LEFT;
    columns.forEach((c, i) => {
      doc.text(texts[i], x + 6, top, { width: c.width - 12, align: c.right ? 'right' : 'left', height });
      x += c.width;
    });
  };
  const head = (top) => {
    doc.rect(LEFT, top, RIGHT - LEFT, 20).fill('#f3f4f6');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    cells(columns.map((c) => c.label), top + 6);
    return top + 26;
  };
  let at = head(room(doc, y, 60));
  for (const row of rows) {
    const texts = columns.map((c) => String(c.value(row) ?? ''));
    doc.font('Helvetica').fontSize(9);
    const height = Math.max(...texts.map((t, i) => doc.heightOfString(t || ' ', { width: columns[i].width - 12 })));
    const next = room(doc, at, height + 8);
    at = next === at ? at : head(next);
    doc.font('Helvetica').fontSize(9).fillColor(INK);
    cells(texts, at);
    at += height + 8;
    doc.moveTo(LEFT, at - 4).lineTo(RIGHT, at - 4).strokeColor('#f3f4f6').stroke();
  }
  return at;
}

/** Label and amount rows on the right half. Each row is [label, text, bold]. */
export function sumRows(doc, y, rows) {
  let at = y;
  for (const [label, value, bold] of rows) {
    at = room(doc, at, 18);
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9).fillColor(INK);
    doc.text(label, 320, at, { width: 125 }).text(value, 445, at, { width: 94, align: 'right' });
    at += bold ? 20 : 15;
  }
  return at;
}

/** A small heading with text under it. Returns the y below. */
export function note(doc, y, heading, body, width = RIGHT - LEFT) {
  if (!body) return y;
  doc.font('Helvetica').fontSize(9);
  const at = room(doc, y, doc.heightOfString(body, { width }) + 16);
  doc.fillColor(GREY).fontSize(8).text(heading, LEFT, at, { width });
  doc.fillColor(INK).fontSize(9).text(body, LEFT, at + 11, { width });
  return doc.y + 10;
}

/** Centred line at the foot of every page, with page numbers when there are several. */
export function footers(doc, text) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // or writing this low would start a new page
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(count > 1 ? `${text}  Page ${i - start + 1} of ${count}` : text, LEFT, 800, { width: RIGHT - LEFT, align: 'center', lineBreak: false });
  }
}
