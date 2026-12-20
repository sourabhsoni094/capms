import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { Button } from './button';

/** Downloads a report from the API. `name` is used when the server gives none. */
export function ExportButton({ path, params, name, disabled }) {
  const [busy, setBusy] = useState(false);
  const onClick = async () => {
    setBusy(true);
    await downloadFile(path, params, name).catch((err) => toast.error(errorMessage(err)));
    setBusy(false);
  };
  return (
    <Button variant="outline" onClick={onClick} loading={busy} disabled={disabled}>
      <Download /> Export
    </Button>
  );
}
