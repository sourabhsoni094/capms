import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { moduleOf } from '@capms/shared';
import { Eye, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';

const actionLabel = (kind, key) => {
  const action = key.split('.')[1].replace(/_/g, ' ');
  return kind.permissionLabels[key] || action[0].toUpperCase() + action.slice(1);
};

/** Ticking an action also ticks the module's View; unticking View clears the module. */
export function togglePermission(selected, key, on) {
  const module = moduleOf(key);
  if (on) return [...new Set([...selected, `${module}.view`, key])];
  return key === `${module}.view` ? selected.filter((p) => moduleOf(p) !== module) : selected.filter((p) => p !== key);
}

function PermissionChecklist({ kind, value, onChange, readOnly }) {
  const { can } = usePermission();
  return (
    <div className="divide-y rounded-md border">
      {kind.modules.map((m) => (
        <fieldset key={m} className="grid gap-2 p-3 sm:grid-cols-[11rem_1fr]">
          <legend className="float-left text-sm font-medium sm:w-44">{kind.moduleLabels[m]}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {kind.moduleActions[m].map((a) => {
              const key = `${m}.${a}`;
              const always = kind.always.includes(key);
              const locked = readOnly || always || !can([key, `${m}.view`]);
              return (
                <label key={key} className={`inline-flex items-center gap-2 text-sm ${locked ? 'opacity-60' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={always || value.includes(key)}
                    disabled={locked}
                    onChange={(e) => onChange(togglePermission(value, key, e.target.checked))}
                    aria-label={`${kind.moduleLabels[m]}: ${actionLabel(kind, key)}`}
                  />
                  {actionLabel(kind, key)}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Create, edit or (readOnly) inspect a role. Mounted only while open. */
function RoleDialog({ kind, role, readOnly, onClose }) {
  const qc = useQueryClient();
  const form = useZodForm(kind.schema, {
    defaultValues: role ? { name: role.name, description: role.description, permissions: role.permissions } : { name: '', description: '', permissions: [] },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = role ? await kind.api.update(role.id, values) : await kind.api.create(values);
      toast.success(res.message);
      kind.refresh.forEach((queryKey) => qc.invalidateQueries({ queryKey }));
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={role ? role.name : 'New role'}
      description={readOnly ? 'You can view this role but not change it.' : 'Changes apply to everyone with this role straight away.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {!readOnly && (
            <Button type="submit" form="role-form" loading={isSubmitting}>
              {role ? 'Save role' : 'Create role'}
            </Button>
          )}
        </>
      }
    >
      <form id="role-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {!readOnly && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="name" label="Role name" error={errors.name?.message}>
              <Input {...fieldProps(form, 'name')} placeholder={kind.example} autoFocus />
            </FormField>
            <FormField id="description" label="Description (optional)" error={errors.description?.message}>
              <Input {...fieldProps(form, 'description')} />
            </FormField>
          </div>
        )}
        <div className="space-y-2">
          <p className="text-sm font-medium">Permissions</p>
          {!readOnly && <p className="text-xs text-muted-foreground">You can only give permissions that you have yourself.{kind.note && ` ${kind.note}`}</p>}
          {errors.permissions && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors.permissions.message}
            </p>
          )}
          <Controller
            control={form.control}
            name="permissions"
            render={({ field }) => <PermissionChecklist kind={kind} value={field.value} onChange={field.onChange} readOnly={readOnly} />}
          />
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Role cards with a permission checklist. `kind` describes whose roles these are: `api`, `schema`,
 * `queryKey`, `refresh` (query keys to reload), `modules` with their labels and actions, `always`
 * (permissions everybody has), `permission` ({ create, edit, remove }), `people` and some wording.
 */
export function RolesManager({ kind }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { can } = usePermission();
  const myRoleId = useAuthStore((s) => s.user?.roleId);
  const [editing, setEditing] = useState(null); // null | 'new' | role
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: kind.queryKey, queryFn: kind.api.list });

  const editable = (r) => can(kind.permission.edit) && can(r.permissions) && r.id !== myRoleId;

  const onDelete = (r) =>
    confirm({
      title: `Delete ${r.name}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await kind.api.remove(r.id);
          toast.success(res.message);
          qc.invalidateQueries({ queryKey: kind.queryKey });
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  if (isLoading) return <Skeleton className="h-64" />;
  if (isError) return <EmptyState title="Could not load roles" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Can permission={kind.permission.create}>
          <Button onClick={() => setEditing('new')}>
            <Plus /> New role
          </Button>
        </Can>
      </div>
      {data.data.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No roles yet" description={kind.emptyText} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.data.map((r) => (
            <Card key={r.id} className="flex flex-col">
              <CardHeader>
                <CardTitle className="text-base">{r.name}</CardTitle>
                <CardDescription>
                  {r.users} {kind.people}{r.description && ` · ${r.description}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <div className="flex flex-wrap gap-1.5">
                  {[...new Set(r.permissions.map(moduleOf))].map((m) => (
                    <Badge key={m} variant="secondary">
                      {kind.moduleLabels[m] || m}
                    </Badge>
                  ))}
                </div>
                <div className="mt-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(r)} aria-label={`${editable(r) ? 'Edit' : 'View'} ${r.name}`}>
                    {editable(r) ? <Pencil /> : <Eye />} {editable(r) ? 'Edit' : 'View'}
                  </Button>
                  {can(kind.permission.remove) && can(r.permissions) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onDelete(r)}
                      disabled={r.users > 0}
                      title={r.users > 0 ? 'Move its people to another role first' : undefined}
                      aria-label={`Delete ${r.name}`}
                    >
                      <Trash2 className="text-destructive" /> Delete
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {editing && <RoleDialog kind={kind} role={editing === 'new' ? null : editing} readOnly={editing !== 'new' && !editable(editing)} onClose={() => setEditing(null)} />}
      {confirm.dialog}
    </>
  );
}
