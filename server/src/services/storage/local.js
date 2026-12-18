import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';
import { signToken } from '../../utils/secretBox.js';

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)), env.UPLOAD_DIR);

function pathOf(key) {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('Storage key is outside the upload folder');
  return full;
}

/** Files in a folder on this server. For development or a single server with a backed-up disk. */
export const localDriver = {
  async put(key, buffer) {
    const file = pathOf(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Written aside then renamed, so a crash never leaves half a file under the real name.
    const temp = `${file}.${randomUUID()}.tmp`;
    await fs.writeFile(temp, buffer);
    await fs.rename(temp, file);
  },
  /** Readable stream, or null when the file does not exist. */
  async get(key) {
    try {
      return (await fs.open(pathOf(key))).createReadStream();
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  },
  remove: async (key) => fs.rm(pathOf(key), { force: true }),
  signedUrl: async (key, { seconds, ...file }) => `/api/v1/files/${signToken({ key, ...file, exp: Date.now() + seconds * 1000 })}`,
};
