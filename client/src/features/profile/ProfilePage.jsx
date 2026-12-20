import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { changePasswordSchema } from '@capms/shared';
import { z } from 'zod';
import { CheckCircle2, LogOut, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { PasswordInput } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar } from '@/components/ui/avatar';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { authApi } from '@/features/auth/api';
import { PasswordRules } from '@/features/auth/components/PasswordRules';
import { useLogout } from '@/features/auth/useLogout';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';

function ChangePasswordCard() {
  const qc = useQueryClient();
  const form = useZodForm(changePasswordSchema, { defaultValues: { currentPassword: '', newPassword: '' } });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = await authApi.changePassword(values);
      toast.success(res.message);
      form.reset();
      qc.invalidateQueries({ queryKey: ['login-history'] });
    } catch (err) {
      form.setError('currentPassword', { message: errorMessage(err) });
    }
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Change password</CardTitle>
        <CardDescription>Other devices are signed out when you change your password.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormField id="currentPassword" label="Current password" error={form.formState.errors.currentPassword?.message}>
            <PasswordInput {...fieldProps(form, 'currentPassword')} autoComplete="current-password" />
          </FormField>
          <FormField id="newPassword" label="New password" error={form.formState.errors.newPassword?.message}>
            <PasswordInput {...fieldProps(form, 'newPassword')} autoComplete="new-password" />
          </FormField>
          <PasswordRules value={form.watch('newPassword')} />
          <Button type="submit" loading={form.formState.isSubmitting}>
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

const twoFaSchema = z.object({ password: z.string().min(1, 'Password is required') });

function TwoFactorCard() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [confirming, setConfirming] = useState(false);
  const form = useZodForm(twoFaSchema, { defaultValues: { password: '' } });
  const enabled = user.twoFactorEnabled;

  const onSubmit = form.handleSubmit(async ({ password }) => {
    try {
      const res = await authApi.setTwoFactor({ enabled: !enabled, password });
      setUser({ ...user, ...res.data });
      toast.success(res.message);
      setConfirming(false);
      form.reset();
    } catch (err) {
      form.setError('password', { message: errorMessage(err) });
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="size-4" /> Two-factor authentication
          <Badge variant={enabled ? 'success' : 'secondary'}>{enabled ? 'On' : 'Off'}</Badge>
        </CardTitle>
        <CardDescription>When on, we email you a 6-digit code each time you sign in.</CardDescription>
      </CardHeader>
      <CardContent>
        {confirming ? (
          <form onSubmit={onSubmit} className="space-y-3" noValidate>
            <FormField id="password" label="Confirm with your password" error={form.formState.errors.password?.message}>
              <PasswordInput {...fieldProps(form, 'password')} autoComplete="current-password" autoFocus />
            </FormField>
            <div className="flex gap-2">
              <Button type="submit" variant={enabled ? 'destructive' : 'default'} loading={form.formState.isSubmitting}>
                {enabled ? 'Turn off' : 'Turn on'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)}>
            {enabled ? 'Turn off two-factor' : 'Turn on two-factor'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function EmailCard() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [busy, setBusy] = useState(false);
  const save = async (email) => {
    setBusy(true);
    try {
      const res = await authApi.setEmailNotifications(email);
      setUser({ ...user, emailNotifications: res.data.emailNotifications });
      toast.success(res.message);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Notifications</CardTitle>
        <CardDescription>Messages always appear under the bell. Emails about your account and security are always sent.</CardDescription>
      </CardHeader>
      <CardContent>
        <Switch id="emailNotifications" checked={user.emailNotifications !== false} onChange={save} disabled={busy} label="Also send me emails" />
      </CardContent>
    </Card>
  );
}

function LoginHistoryCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['login-history'],
    queryFn: () => authApi.loginHistory({ limit: 10 }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Recent sign-ins</CardTitle>
        <CardDescription>The last 10 sign-in attempts on your account.</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : isError ? (
          <p className="text-sm text-destructive">Could not load sign-in history.</p>
        ) : data.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sign-ins yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">Result</th>
                  <th className="pb-2 font-medium">When</th>
                  <th className="pb-2 font-medium">IP</th>
                  <th className="hidden pb-2 font-medium md:table-cell">Device</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((h) => (
                  <tr key={h._id}>
                    <td className="py-2">
                      {h.success ? (
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="size-4" /> Success
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-destructive">
                          <XCircle className="size-4" /> Failed
                        </span>
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">{formatDateTime(h.createdAt)}</td>
                    <td className="py-2 font-mono text-xs">{h.ip}</td>
                    <td className="hidden max-w-xs truncate py-2 text-xs text-muted-foreground md:table-cell" title={h.userAgent}>
                      {h.userAgent}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function ProfilePage() {
  const user = useAuthStore((s) => s.user);
  const impersonator = useAuthStore((s) => s.impersonator);
  const logout = useLogout();
  return (
    <>
      <PageHeader
        title="Profile & security"
        actions={
          !impersonator && (
            <Button variant="outline" onClick={() => logout({ allDevices: true })}>
              <LogOut /> Sign out of all devices
            </Button>
          )
        }
      />
      <Card className="mb-6">
        <CardContent className="flex items-center gap-4 p-6">
          <Avatar name={user.name} src={user.avatarUrl} className="size-14 text-base" />
          <div>
            <p className="text-lg font-semibold">{user.name}</p>
            <p className="text-sm text-muted-foreground">{user.email}</p>
          </div>
        </CardContent>
      </Card>
      {impersonator ? (
        <Alert variant="info" title="Security settings are hidden while viewing as this company">
          Only the account owner can change their password, two-factor setting or sign out other devices.
        </Alert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <ChangePasswordCard />
          <TwoFactorCard />
          <EmailCard />
        </div>
      )}
      <div className="mt-6">
        <LoginHistoryCard />
      </div>
    </>
  );
}
