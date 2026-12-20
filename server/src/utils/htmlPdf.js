import { Parser } from 'htmlparser2';
import { INK, LEFT, RIGHT, room } from './pdf.js';

const SIZE = { h1: 16, h2: 13, h3: 11.5 };
const MARKS = { strong: 'bold', em: 'italic', u: 'underline', s: 'strike' };
const FONTS = { '': 'Helvetica', b: 'Helvetica-Bold', i: 'Helvetica-Oblique', bi: 'Helvetica-BoldOblique' };
const INDENT = 18;

/** Cleaned letter HTML (utils/letterHtml.js) as paragraphs: { size, bold, align, indent, marker, quote, runs }. */
function paragraphs(html) {
  const out = [];
  const lists = []; // open lists: { ordered, n }
  const marks = { bold: 0, italic: 0, underline: 0, strike: 0 };
  let quote = 0;
  let marker = '';
  let open = null;
  const start = (name, align) => {
    open = { size: SIZE[name] || 10.5, bold: Boolean(SIZE[name]), align, indent: (lists.length + quote) * INDENT, marker, quote: quote > 0, runs: [] };
    marker = '';
    out.push(open);
  };
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (MARKS[name]) marks[MARKS[name]] += 1;
        else if (name === 'p' || SIZE[name]) start(name, attrs.style?.match(/center|right/)?.[0]);
        else if (name === 'ul' || name === 'ol') lists.push({ ordered: name === 'ol', n: 0 });
        else if (name === 'li') {
          const list = lists.at(-1);
          if (list) list.n += 1;
          marker = list?.ordered ? `${list.n}.` : '•';
          open = null;
        } else if (name === 'blockquote') quote += 1;
        else if (name === 'hr') out.push({ rule: true });
        else if (name === 'br') open?.runs.push({ text: '\n' });
      },
      ontext(text) {
        if (!open && !text.trim()) return;
        if (!open) start('p');
        // The built-in fonts have no rupee sign.
        open.runs.push({ text: text.replace(/₹\s?/g, 'Rs. ').replace(/\s*\n\s*/g, ' '), bold: marks.bold > 0, italic: marks.italic > 0, underline: marks.underline > 0, strike: marks.strike > 0 });
      },
      onclosetag(name) {
        if (MARKS[name]) marks[MARKS[name]] -= 1;
        else if (name === 'p' || SIZE[name] || name === 'li') open = null;
        else if (name === 'ul' || name === 'ol') lists.pop();
        else if (name === 'blockquote') quote -= 1;
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return out;
}

/** Split a paragraph into lines that fit. A line is a list of { text, width, ...style }. */
function linesOf(doc, { runs, size, bold, quote }, width) {
  const lines = [[]];
  let used = 0;
  const next = () => {
    lines.push([]);
    used = 0;
  };
  const add = (text, style) => {
    const w = doc.widthOfString(text);
    const line = lines.at(-1);
    const last = line.at(-1);
    if (last?.style === style) {
      last.text += text;
      last.width += w;
    } else line.push({ text, width: w, style });
    used += w;
  };
  for (const run of runs) {
    const style = { font: FONTS[`${run.bold || bold ? 'b' : ''}${run.italic || quote ? 'i' : ''}`], underline: run.underline, strike: run.strike };
    doc.font(style.font).fontSize(size);
    for (const word of run.text.split(/(\n|[ \t]+)/).filter(Boolean)) {
      if (word === '\n') next();
      else if (/^\s+$/.test(word)) used && add(' ', style);
      else {
        if (used && used + doc.widthOfString(word) > width) next();
        // A word longer than the line is cut where it has to be.
        let rest = word;
        while (doc.widthOfString(rest) > width) {
          let n = rest.length - 1;
          while (n > 1 && doc.widthOfString(rest.slice(0, n)) > width) n -= 1;
          add(rest.slice(0, n), style);
          next();
          rest = rest.slice(n);
        }
        add(rest, style);
      }
    }
  }
  return lines;
}

/** Draw cleaned letter HTML from `y` down, over as many pages as it needs. Returns the y below. */
export function drawHtml(doc, html, y) {
  let at = y;
  for (const p of paragraphs(html)) {
    if (p.rule) {
      at = room(doc, at, 16) + 6;
      doc.moveTo(LEFT, at).lineTo(RIGHT, at).strokeColor('#d1d5db').stroke();
      at += 10;
      continue;
    }
    const x = LEFT + p.indent;
    const height = p.size * 1.45;
    const lines = linesOf(doc, p, RIGHT - x);
    doc.fillColor(INK);
    // A heading stays with the line after it.
    if (p.size > 10.5) at = room(doc, at, height * 3);
    lines.forEach((line, i) => {
      at = room(doc, at, height);
      if (!i && p.marker) doc.font('Helvetica').fontSize(p.size).text(p.marker, x - 14, at, { lineBreak: false });
      const width = line.reduce((sum, s) => sum + s.width, 0) - (line.at(-1)?.text.endsWith(' ') ? doc.widthOfString(' ') : 0);
      let left = x + (p.align === 'center' ? (RIGHT - x - width) / 2 : p.align === 'right' ? RIGHT - x - width : 0);
      for (const s of line) {
        doc.font(s.style.font).fontSize(p.size).text(s.text, left, at, { lineBreak: false });
        // PDFKit can only place these lines itself in text that it wraps.
        for (const [on, part] of [[s.style.underline, 1.08], [s.style.strike, 0.55]]) if (on) doc.moveTo(left, at + p.size * part).lineTo(left + s.width, at + p.size * part).lineWidth(0.6).strokeColor(INK).stroke().lineWidth(1);
        left += s.width;
      }
      at += height;
    });
    at += p.marker || p.indent ? 4 : 8;
  }
  return at;
}
