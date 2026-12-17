import { useState } from 'react';
import { Link } from 'react-router-dom';
import { forgotPasswordSchema } from '@capms/shared';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/api';
import { authApi } from '../api';
import { fieldProps, useZodForm } from '../useZodForm';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const form = useZodForm(forgotPasswordSchema, { defaultValues: { email: '' } });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await authApi.forgotPassword(values);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <div className="space-y-6">
      <Link to="/login" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
        <p className="mt-1 text-sm text-muted-foreground">Enter your email and we will send you a reset link. It is valid for 15 minutes.</p>
      </div>
      {sent ? (
        <Alert variant="success" title="Check your email">
          If an account exists for {form.getValues('email')}, a reset link is on its way.
        </Alert>
      ) : (
        <>
          {error && <Alert variant="destructive">{error}</Alert>}
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <FormField id="email" label="Email" error={form.formState.errors.email?.message}>
              <Input {...fieldProps(form, 'email')} type="email" autoComplete="email" autoFocus />
            </FormField>
            <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
              Send reset link
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
