import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DRIVE_ACCESS, driveFolderSchema, driveMoveSchema, driveRenameSchema } from '@capms/shared';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { FormDialog } from '@/components/forms/FormDialog';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, SelectField } from '@/components/ui/fields';
import { Select } from '@/components/ui/form-controls';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { driveApi, useDriveRefresh } from './api';

export function FolderDialog({ parentId, onClose }) {
  const refresh = useDriveRefresh();
  const { can, hasModule } = usePermission();
  const [client, setClient] = useState(null);
  return (
    <FormDialog
      title="New folder"
      schema={driveFolderSchema}
      values={{ name: '', parentId: parentId || '', clientId: '' }}
      save={(body) => driveApi.createFolder({ ...body, clientId: client?.id })}
      onSaved={refresh}
      onClose={onClose}
      submitLabel="Create"
      size="sm"
    >
      {(form) => (
        <>
          <Field form={form} name="name" label="Name" wide autoFocus maxLength={150} />
          {hasModule('clients') && can('clients.view') && (
            <Field form={form} name="clientId" label="Client (optional)" wide>
              <ClientPicker id="clientId" value={client} onChange={setClient} />
            </Field>
          )}
        </>
      )}
    </FormDialog>
  );
}

export function RenameDialog({ item, onClose }) {
  const refresh = useDriveRefresh();
  return (
    <FormDialog title={`Rename ${item.kind}`} schema={driveRenameSchema} values={{ name: item.name }} save={(body) => driveApi.rename(item.id, body)} onSaved={refresh} onClose={onClose} submitLabel="Rename" size="sm">
      {(form) => <Field form={form} name="name" label="Name" wide autoFocus maxLength={150} />}
    </FormDialog>
  );
}

/** Folders as "Clients / Mehta Textiles", without the moved folder and what is in it. */
export function folderOptions(folders, item) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  return folders
    .filter((f) => f.id !== item.id && !f.path.includes(item.id))
    .map((f) => [f.id, [...f.path.map((id) => byId.get(id)?.name).filter(Boolean), f.name].join(' / ')])
    .sort((a, b) => a[1].localeCompare(b[1]));
}

export function MoveDialog({ item, parentId, onClose }) {
  const refresh = useDriveRefresh();
  const { can } = usePermission();
  const { data } = useQuery({ queryKey: ['drive', 'targets'], queryFn: driveApi.targets });
  return (
    <FormDialog title={`Move "${item.name}"`} description="It is shared with whoever can open the new folder." schema={driveMoveSchema} values={{ parentId: parentId || '' }} save={(body) => driveApi.move(item.id, body)} onSaved={refresh} onClose={onClose} submitLabel="Move" size="sm">
      {(form) => (
        // The key puts the chosen folder back once its option has loaded.
        <div key={data ? 'ready' : 'loading'} className="sm:col-span-2">
          <SelectField form={form} name="parentId" label="Folder" options={[['', can('drive.create') ? 'Top of the drive' : 'Choose a folder'], ...folderOptions(data?.data || [], item)]} />
        </div>
      )}
    </FormDialog>
  );
}

const KEY = (s) => `${s.to}:${s.refId || ''}`;

export function ShareDialog({ item, onClose }) {
  const refresh = useDriveRefresh();
  const query = useQuery({ queryKey: ['drive', 'share-options'], queryFn: driveApi.shareOptions });
  const [shares, setShares] = useState(item.shares);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      toast.success((await driveApi.setShares(item.id, shares)).message);
      refresh();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Share "${item.name}"`}
      description={item.kind === 'folder' ? 'Everything in the folder is shared too.' : 'People who can open its folder can already open this file.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={query.isPending}>
            Save
          </Button>
        </>
      }
    >
      <QueryState query={query} what="people" className="h-32">
        {({ data }) => {
          const options = [{ to: 'everyone', refId: null, name: 'Everyone in the firm' }, ...data.roles.map((r) => ({ to: 'role', refId: r.id, name: `${r.name} (role)` })), ...data.people.map((p) => ({ to: 'user', refId: p.id, name: p.name }))];
          const named = new Map(options.map((o) => [KEY(o), o.name]));
          const left = options.filter((o) => !shares.some((s) => KEY(s) === KEY(o)));
          const change = (i, access) => setShares(shares.map((s, n) => (n === i ? { ...s, access } : s)));
          return (
            <div className="space-y-4">
              {shares.length === 0 && <p className="text-sm text-muted-foreground">Not shared yet. Only the person who added it and people with full drive access can open it.</p>}
              {shares.length > 0 && (
                <ul className="divide-y rounded-md border">
                  {shares.map((s, i) => {
                    const name = named.get(KEY(s)) || 'Someone who has left';
                    return (
                      <li key={KEY(s)} className="flex items-center gap-2 p-2 pl-3 text-sm">
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <div className="w-32">
                          <Select aria-label={`Access for ${name}`} value={s.access} onChange={(e) => change(i, e.target.value)}>
                            {Object.entries(DRIVE_ACCESS).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <Button variant="ghost" size="icon" aria-label={`Remove ${name}`} onClick={() => setShares(shares.filter((_, n) => n !== i))}>
                          <X />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Select
                aria-label="Share with"
                value=""
                disabled={!left.length}
                onChange={(e) => {
                  const o = left.find((x) => KEY(x) === e.target.value);
                  if (o) setShares([...shares, { to: o.to, refId: o.refId, access: 'view' }]);
                }}
              >
                <option value="">Add a person or role</option>
                {left.map((o) => (
                  <option key={KEY(o)} value={KEY(o)}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </div>
          );
        }}
      </QueryState>
    </Dialog>
  );
}
