import { Parser } from 'htmlparser2';
import { escapeHtml } from '@capms/shared';

const TAGS = new Set(['p', 'h1', 'h2', 'h3', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'br', 'hr']);
const ALIAS = { b: 'strong', i: 'em', del: 's', strike: 's' };
const VOID = new Set(['br', 'hr']);
const ALIGNABLE = new Set(['p', 'h1', 'h2', 'h3']);
/** Dropped together with everything inside them. */
const DROPPED = new Set(['script', 'style', 'noscript', 'iframe', 'object', 'template', 'textarea', 'title', 'svg', 'math', 'select']);

/**
 * Clean letter HTML by rebuilding it: only the tags above are written back, the only attribute is
 * text-align, and all text is re-escaped. Nothing from the input is ever copied through as markup.
 */
export function cleanLetterHtml(html) {
  let out = '';
  let dropped = 0;
  const parser = new Parser(
    {
      onopentag(raw, attrs) {
        if (DROPPED.has(raw)) dropped += 1;
        const name = ALIAS[raw] || raw;
        if (dropped || !TAGS.has(name)) return;
        const align = ALIGNABLE.has(name) && attrs.style?.match(/text-align:\s*(center|right|justify)\b/i)?.[1].toLowerCase();
        out += align ? `<${name} style="text-align: ${align}">` : `<${name}>`;
      },
      ontext(text) {
        if (!dropped) out += escapeHtml(text);
      },
      onclosetag(raw) {
        const name = ALIAS[raw] || raw;
        if (!dropped && TAGS.has(name) && !VOID.has(name)) out += `</${name}>`;
        if (DROPPED.has(raw)) dropped -= 1;
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return out;
}

/** True when there is nothing but tags and spaces. */
export const isBlankHtml = (html) => !html.replace(/<[^>]*>/g, '').trim();
