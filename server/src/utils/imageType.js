const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon' };

/** What an image really is, judged by its bytes rather than its name. Null if not supported. */
export function imageType(buffer) {
  const hex = buffer.toString('hex', 0, 12);
  let ext = null;
  if (hex.startsWith('89504e470d0a1a0a')) ext = 'png';
  else if (hex.startsWith('ffd8ff')) ext = 'jpg';
  else if (hex.startsWith('52494646') && hex.endsWith('57454250')) ext = 'webp';
  else if (hex.startsWith('00000100')) ext = 'ico';
  return ext && { ext, mime: MIME[ext] };
}

const OFFICE = 'application/vnd.openxmlformats-officedocument';
const ZIPPED = { docx: `${OFFICE}.wordprocessingml.document`, xlsx: `${OFFICE}.spreadsheetml.sheet` };

const OLE = 'd0cf11e0a1b11ae1'; // Word, Excel and PowerPoint before 2007
const MORE = {
  pptx: ['504b0304', `${OFFICE}.presentationml.presentation`], zip: ['504b0304', 'application/zip'],
  doc: [OLE, 'application/msword'], xls: [OLE, 'application/vnd.ms-excel'], ppt: [OLE, 'application/vnd.ms-powerpoint'],
  // Plain text has no marker of its own. None of these can run anything, and only txt is shown in the browser.
  csv: ['', 'text/csv'], txt: ['', 'text/plain'], json: ['', 'application/json'], xml: ['', 'application/xml'],
};

/** Like documentType, with the other formats the drive takes. */
export function driveType(buffer, filename = '') {
  const known = documentType(buffer, filename);
  if (known) return known;
  const ext = filename.split('.').pop().toLowerCase();
  const found = Object.hasOwn(MORE, ext) && MORE[ext];
  return found && buffer.toString('hex', 0, found[0].length / 2) === found[0] ? { ext, mime: found[1] } : null;
}

/** Like imageType, for documents people upload: images, PDF, Word and Excel. */
export function documentType(buffer, filename = '') {
  const image = imageType(buffer);
  if (image) return image.ext === 'ico' ? null : image;
  if (buffer.toString('latin1', 0, 5) === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  // Office files are zip files, so the first bytes alone cannot tell them apart from other zips.
  const ext = filename.match(/\.(docx|xlsx)$/i)?.[1].toLowerCase();
  return ext && buffer.toString('hex', 0, 4) === '504b0304' ? { ext, mime: ZIPPED[ext] } : null;
}
