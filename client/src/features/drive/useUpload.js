import { useState } from 'react';
import { DRIVE_MAX_MB } from '@capms/shared';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';
import { driveApi, useDriveRefresh } from './api';

/** Uploads files one after another into a folder. `now` is { name, at, of, percent } while busy. */
export function useUpload(folder) {
  const refresh = useDriveRefresh();
  const [now, setNow] = useState(null);
  async function upload(list) {
    const files = [...list];
    if (now || !files.length) return;
    let done = 0;
    for (const [i, file] of files.entries()) {
      const state = { name: file.name, at: i + 1, of: files.length };
      setNow({ ...state, percent: 0 });
      try {
        if (file.size > DRIVE_MAX_MB * 1024 * 1024) toast.error(`${file.name} is over ${DRIVE_MAX_MB} MB`);
        else {
          await driveApi.upload(file, folder, (percent) => setNow({ ...state, percent }));
          done += 1;
        }
      } catch (err) {
        toast.error(`${file.name}: ${errorMessage(err)}`);
      }
    }
    setNow(null);
    if (done) {
      toast.success(done === 1 ? 'File uploaded' : `${done} files uploaded`);
      refresh();
    }
  }
  return { now, upload };
}
