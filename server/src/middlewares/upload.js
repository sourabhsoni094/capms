import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

/** One file in the form field "file", kept in memory as req.file, plus up to `fields` text fields in req.body. */
export function uploadFile(maxMb, fields = 0) {
  const limit = maxMb < 1 ? `${maxMb * 1024} KB` : `${maxMb} MB`;
  const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields } }).single('file');
  return (req, res, next) =>
    parse(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, `The file is too big. The limit is ${limit}`, { code: 'FILE_TOO_BIG' }));
      if (err) return next(ApiError.badRequest('Upload one file in the "file" field', { code: 'BAD_UPLOAD' }));
      if (!req.file) return next(ApiError.badRequest('Choose a file', { code: 'NO_FILE' }));
      return next();
    });
}
