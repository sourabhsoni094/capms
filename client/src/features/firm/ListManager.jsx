import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FIRM_LISTS } from '@capms/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { showFormError } from '@/components/forms/FormCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { useZodForm } from '@/features/auth/useZodForm';
import { listApi } from './api';

function ItemDialog({ kind, item, defaults, fields, onClose }) {
  const { label, schema } = FIRM_LISTS[kind];
  const qc = useQueryClient();
  // Saved nulls (no coordinates) are empty inputs in the form.
  const start = item ? Object.fromEntries(Object.entries(item).map(([k, v]) => [k, v ?? ''])) : defaults;
  const form = useZodForm(schema, { defaultValues: start });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = item ? await listApi(kind).update(item.id, values) : await listApi(kind).create(values);
      qc.setQueryData(['firm-list', kind], res);
      qc.invalidateQueries({ queryKey: ['employee-options'] });
      toast.success(res.message);
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={item ? `Edit ${item.name}` : `Add ${label.toLowerCase()}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="item-form" loading={form.formState.isSubmitting}>
            {item ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <form id="item-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {fields(form)}
      </form>
    </Dialog>
  );
}

/**
 * One of the firm's lists (see FIRM_LISTS): a table with add, edit and delete.
 * `columns` are { label, render(item) }; `fields(form)` renders the form; `defaults` fill a new entry.
 */
export function ListManager({ kind, description, columns, fields, defaults, emptyText }) {
  const { label, plural, module } = FIRM_LISTS[kind];
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null); // null | 'new' | item
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['firm-list', kind], queryFn: listApi(kind).list });

  const onDelete = (item) =>
    confirm({
      title: `Delete ${item.name}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await listApi(kind).remove(item.id);
          qc.setQueryData(['firm-list', kind], res);
          qc.invalidateQueries({ queryKey: ['employee-options'] });
          toast.success(res.message);
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  if (isLoading) return <Skeleton className="h-64" />;
  if (isError) return <EmptyState title={`Could not load ${plural.toLowerCase()}`} action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const items = data.data;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{description}</p>
        <Can permission={`${module}.create`}>
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add {label.toLowerCase()}
          </Button>
        </Can>
      </div>
      {items.length === 0 ? (
        <EmptyState title={`No ${plural.toLowerCase()} yet`} description={emptyText} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                {columns.map((c) => (
                  <th key={c.label} className="px-4 py-3 font-medium">
                    {c.label}
                  </th>
                ))}
                <th className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  {columns.map((c) => (
                    <td key={c.label} className="px-4 py-3">
                      {c.render(item)}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <Can permission={`${module}.edit`}>
                      <Button variant="ghost" size="icon" onClick={() => setEditing(item)} aria-label={`Edit ${item.name}`}>
                        <Pencil />
                      </Button>
                    </Can>
                    <Can permission={`${module}.delete`}>
                      <Button variant="ghost" size="icon" onClick={() => onDelete(item)} aria-label={`Delete ${item.name}`}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </Can>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <ItemDialog kind={kind} item={editing === 'new' ? null : editing} defaults={defaults} fields={fields} onClose={() => setEditing(null)} />}
      {confirm.dialog}
    </>
  );
}
