import { useRef, useState } from 'react';
import { DOC_MAX_MB } from '@capms/shared';
import { FileText, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/api';
import { openLink } from '@/lib/openLink';
import { formatDate, formatSize } from '@/lib/utils';

/**
 * Files attached to a record. `api` is { add({ file, kind, name }), open(id), remove(id) }; add and
 * remove return the changed record, which goes to `onChange`.
 */
export function DocumentsCard({ documents, kinds, description, canEdit, canOpen = canEdit, api, onChange }) {
  const input = useRef(null);
  const confirm = useConfirm();
  const [kind, setKind] = useState(Object.keys(kinds)[0]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function onPick(e) {
    const file = e.target.files[0];
    e.target.value = ''; // so picking the same file again still fires
    if (!file) return;
    if (file.size > DOC_MAX_MB * 1024 * 1024) {
      toast.error(`The file is too big. The limit is ${DOC_MAX_MB} MB`);
      return;
    }
    setBusy(true);
    try {
      onChange(await api.add({ file, kind, name }));
      setName('');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const onDelete = (doc) =>
    confirm({
      title: `Delete ${doc.name}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          onChange(await api.remove(doc.id));
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">Documents</CardTitle>
        <CardDescription>
          {description} PDF, Word, Excel or image, up to {DOC_MAX_MB} MB each.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {canEdit && (
          <div className="grid items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
            <FormField id="doc-kind" label="Type">
              <Select id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                {Object.entries(kinds).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="doc-name" label="Name (optional)">
              <Input id="doc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} placeholder="Uses the file's name" />
            </FormField>
            <input ref={input} type="file" hidden aria-label="Document file" accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp" onChange={onPick} />
            <Button type="button" onClick={() => input.current.click()} loading={busy}>
              <Upload /> Upload
            </Button>
          </div>
        )}
        {documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No documents yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 p-3 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  {canOpen ? (
                    <button type="button" onClick={() => openLink(async () => (await api.open(d.id)).data.url)} className="block max-w-full truncate font-medium text-primary hover:underline">
                      {d.name}
                    </button>
                  ) : (
                    <p className="truncate font-medium">{d.name}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {kinds[d.kind]} · {formatSize(d.size)} · {formatDate(d.createdAt)}
                    {d.uploadedBy && ` by ${d.uploadedBy}`}
                  </p>
                </div>
                {canEdit && (
                  <Button variant="ghost" size="icon" onClick={() => onDelete(d)} aria-label={`Delete ${d.name}`}>
                    <Trash2 className="text-destructive" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {confirm.dialog}
    </Card>
  );
}
