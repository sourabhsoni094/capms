import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inviteUserSchema } from '@capms/shared';
import { MailPlus, Search, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';

const STATUS_VARIANT = { active: 'success', invited: 'warning', inactive: 'secondary' };

function InviteForm({ onDone }) {
  const qc = useQueryClient();
  const form = useZodForm(inviteUserSchema.omit({ roleId: true }), { defaultValues: { name: '', email: '' } });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api.post('/users/invite', values);
      toast.success(`Invitation sent to ${values.email}`);
      qc.invalidateQueries({ queryKey: ['users'] });
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-base">Invite an employee</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start" noValidate>
          <FormField id="name" label="Full name" error={form.formState.errors.name?.message}>
            <Input {...fieldProps(form, 'name')} autoFocus />
          </FormField>
          <FormField id="email" label="Email" error={form.formState.errors.email?.message}>
            <Input {...fieldProps(form, 'email')} type="email" />
          </FormField>
          <div className="flex gap-2 sm:pt-6">
            <Button type="submit" loading={form.formState.isSubmitting}>
              Send invite
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">Roles, departments and full employee profiles arrive in Phase 3.</p>
      </CardContent>
    </Card>
  );
}

export default function EmployeesPage() {
  const [search, setSearch] = useState('');
  const [inviting, setInviting] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['users', { search }],
    queryFn: () => api.get('/users', { params: { search: search || undefined, limit: 50 } }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const resend = useMutation({
    mutationFn: (id) => api.post(`/users/${id}/resend-invite`),
    onSuccess: () => toast.success('Invitation re-sent'),
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <>
      <PageHeader
        title="Employees"
        description="People who can sign in to your firm's workspace."
        actions={
          <Can permission="users.invite">
            <Button onClick={() => setInviting(true)}>
              <MailPlus /> Invite employee
            </Button>
          </Can>
        }
      />
      {inviting && <InviteForm onDone={() => setInviting(false)} />}

      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" className="pl-9" aria-label="Search employees" />
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : isError ? (
        <EmptyState title="Could not load employees" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={Users} title={search ? 'No matches' : 'No employees yet'} description={search ? 'Try a different search.' : 'Invite your team to get started.'} />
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
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} src={u.avatarUrl} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{u.name}</p>
                          <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 capitalize">{u.isOwner ? 'Owner' : u.role}</td>
                    <td className="px-4 py-3">
                      <Badge variant={STATUS_VARIANT[u.status]}>{u.status}</Badge>
                    </td>
                    <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{formatDateTime(u.lastLoginAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {u.status === 'invited' && (
                        <Can permission="users.invite">
                          <Button size="sm" variant="ghost" onClick={() => resend.mutate(u.id)} loading={resend.isPending && resend.variables === u.id}>
                            Resend invite
                          </Button>
                        </Can>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CardContent className="border-t py-3 text-xs text-muted-foreground">{data.meta.total} total</CardContent>
        </Card>
      )}
    </>
  );
}
