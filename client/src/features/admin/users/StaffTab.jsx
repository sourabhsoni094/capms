import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { invitePlatformUserSchema, updatePlatformUserSchema } from '@capms/shared';
import { MailPlus, Pencil, Send, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { useDebounced } from '@/lib/useDebounced';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';
import { rolesApi, staffApi } from './api';
import { Pager, SearchInput, StatusOptions, UserStatusBadge } from '@/components/ui/list-controls';

/** Invite (no user) or edit. Mounted only while open, so defaults are always fresh. */
function StaffDialog({ user, roles, isSelf, onClose }) {
  const qc = useQueryClient();
  const { can } = usePermission();
  const form = useZodForm(user ? updatePlatformUserSchema : invitePlatformUserSchema, {
    defaultValues: user ? { name: user.name, phone: user.phone || '', roleId: user.roleId || '' } : { name: '', email: '', roleId: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = user ? await staffApi.update(user.id, values) : await staffApi.invite(values);
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ['admin-staff'] });
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={user ? `Edit ${user.name}` : 'Invite staff member'}
      description={user ? user.email : 'They get an email with a link to set their password. The link works for 72 hours.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="staff-form" loading={isSubmitting}>
            {user ? 'Save' : 'Send invite'}
          </Button>
        </>
      }
    >
      <form id="staff-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormField id="name" label="Full name" error={errors.name?.message}>
          <Input {...fieldProps(form, 'name')} autoFocus />
        </FormField>
        {user ? (
          <FormField id="phone" label="Phone" error={errors.phone?.message}>
            <Input {...fieldProps(form, 'phone')} type="tel" />
          </FormField>
        ) : (
          <FormField id="email" label="Work email" error={errors.email?.message}>
            <Input {...fieldProps(form, 'email')} type="email" />
          </FormField>
        )}
        {isSelf ? (
          <p className="text-sm text-muted-foreground">Your role is {user.roleName}. Someone else has to change it.</p>
        ) : (
          <FormField id="roleId" label="Role" error={errors.roleId?.message} hint="Roles with more access than you have are disabled.">
            <Select {...fieldProps(form, 'roleId')}>
              <option value="">Choose a role</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id} disabled={!can(r.permissions)}>
                  {r.name}
                </option>
              ))}
            </Select>
          </FormField>
        )}
      </form>
    </Dialog>
  );
}

export function StaffTab() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { can } = usePermission();
  const myId = useAuthStore((s) => s.user?.id);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null | 'new' | user
  const debounced = useDebounced(search);
  useEffect(() => setPage(1), [debounced, status]);

  const filters = { search: debounced || undefined, status: status || undefined, page, limit: 20 };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-staff', filters],
    queryFn: () => staffApi.list(filters),
    placeholderData: keepPreviousData,
  });
  const { data: rolesRes, isLoading: rolesLoading } = useQuery({ queryKey: ['admin-roles'], queryFn: rolesApi.list });
  const roles = rolesRes?.data || [];

  // Mirrors the server rule: you can manage people only if you hold everything their role grants.
  const canManage = (u) => {
    if (u.isSuperAdmin) return false;
    const role = roles.find((r) => r.id === u.roleId);
    return !role || can(role.permissions);
  };

  const run = async (action) => {
    try {
      const res = await action();
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ['admin-staff'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const onDeactivate = (u) =>
    confirm({
      title: `Deactivate ${u.name}?`,
      description: 'They are signed out immediately and cannot sign in until you activate them again.',
      confirmLabel: 'Deactivate',
      destructive: true,
      onConfirm: () => run(() => staffApi.setStatus(u.id, 'inactive')),
    });

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,24rem)_auto_1fr]">
        <SearchInput value={search} onChange={setSearch} label="Search staff" placeholder="Search name or email" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="sm:w-40">
          <StatusOptions />
        </Select>
        <Can permission="platform_users.create">
          <Button onClick={() => setEditing('new')} disabled={rolesLoading} className="sm:justify-self-end">
            <MailPlus /> Invite staff
          </Button>
        </Can>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <EmptyState title="Could not load staff" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={UserCheck} title="No staff match these filters" />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Last sign-in</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((u) => {
                  const isSelf = u.id === myId;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} src={u.avatarUrl} />
                          <div>
                            <p className="font-medium">
                              {u.name}
                              {isSelf && <span className="font-normal text-muted-foreground"> (you)</span>}
                            </p>
                            <p className="text-xs text-muted-foreground">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          {u.isSuperAdmin && <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />}
                          {u.roleName}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <UserStatusBadge status={u.status} />
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground md:table-cell">
                        {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {canManage(u) && (
                          <>
                            {u.status === 'invited' && (
                              <Can permission="platform_users.create">
                                <Button variant="ghost" size="icon" onClick={() => run(() => staffApi.resendInvite(u.id))} aria-label={`Resend invite to ${u.name}`} title="Resend invite">
                                  <Send />
                                </Button>
                              </Can>
                            )}
                            <Can permission="platform_users.edit">
                              <Button variant="ghost" size="icon" onClick={() => setEditing(u)} disabled={rolesLoading} aria-label={`Edit ${u.name}`} title="Edit">
                                <Pencil />
                              </Button>
                              {!isSelf &&
                                (u.status === 'inactive' ? (
                                  <Button variant="ghost" size="icon" onClick={() => run(() => staffApi.setStatus(u.id, 'active'))} aria-label={`Activate ${u.name}`} title="Activate">
                                    <UserCheck />
                                  </Button>
                                ) : (
                                  <Button variant="ghost" size="icon" onClick={() => onDeactivate(u)} aria-label={`Deactivate ${u.name}`} title="Deactivate">
                                    <UserX className="text-destructive" />
                                  </Button>
                                ))}
                            </Can>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager meta={data.meta} onPage={setPage} noun="staff" />
        </Card>
      )}
      {editing && (
        <StaffDialog user={editing === 'new' ? null : editing} roles={roles} isSelf={editing.id === myId} onClose={() => setEditing(null)} />
      )}
      {confirm.dialog}
    </>
  );
}
