import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { passwordSchema } from '@capms/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PasswordInput } from '@/components/ui/input';
import { errorMessage } from '@/lib/api';
import { authApi } from '../api';
import { PasswordRules } from '../components/PasswordRules';
import { fieldProps, useZodForm } from '../useZodForm';

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { message: 'Passwords do not match', path: ['confirm'] });

const COPY = {
  reset: {
    title: 'Set a new password',
    subtitle: 'Choose a strong password you have not used before.',
    submit: 'Update password',
    done: 'Password updated. Sign in with your new password.',
    call: (token, password) => authApi.resetPassword({ token, password }),
  },
  invite: {
    title: 'Accept your invitation',
    subtitle: 'Set a password to activate your account.',
    submit: 'Set password and continue',
    done: 'Your account is ready. Sign in to continue.',
    call: (token, password) => authApi.acceptInvite({ token, password }),
  },
};

/** Shared page for reset-password and accept-invite links (?token=...). */
export default function TokenPasswordPage({ mode }) {
  const copy = COPY[mode];
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const form = useZodForm(schema, { defaultValues: { password: '', confirm: '' } });
  const password = form.watch('password');

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    try {
      await copy.call(token, password);
      navigate('/login', { replace: true, state: { message: copy.done } });
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  if (!token) {
    return (
      <div className="space-y-4">
        <Alert variant="destructive" title="Invalid link">This link is missing its token. Use the link from your email.</Alert>
        <Button asChild variant="outline" className="w-full">
          <Link to={mode === 'reset' ? '/forgot-password' : '/login'}>{mode === 'reset' ? 'Request a new link' : 'Back to sign in'}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{copy.subtitle}</p>
      </div>
      {error && (
        <Alert variant="destructive">
          {error}
          {mode === 'reset' && (
            <div className="mt-1">
              <Link to="/forgot-password" className="font-medium text-primary hover:underline">
                Request a new link
              </Link>
            </div>
          )}
        </Alert>
      )}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormField id="password" label="New password" error={form.formState.errors.password?.message}>
          <PasswordInput {...fieldProps(form, 'password')} autoComplete="new-password" autoFocus />
        </FormField>
        <PasswordRules value={password} />
        <FormField id="confirm" label="Confirm password" error={form.formState.errors.confirm?.message}>
          <PasswordInput {...fieldProps(form, 'confirm')} autoComplete="new-password" />
        </FormField>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          {copy.submit}
        </Button>
      </form>
    </div>
  );
}
