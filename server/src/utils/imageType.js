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
