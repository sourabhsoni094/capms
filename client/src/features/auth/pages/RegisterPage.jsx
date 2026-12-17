import { useState } from 'react';
import { Link } from 'react-router-dom';
import { registerCompanySchema } from '@capms/shared';
import { MailCheck } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input, PasswordInput } from '@/components/ui/input';
import { errorMessage } from '@/lib/api';
import { authApi } from '../api';
import { PasswordRules } from '../components/PasswordRules';
import { fieldProps, useZodForm } from '../useZodForm';

export default function RegisterPage() {
  const [doneEmail, setDoneEmail] = useState(null);
  const [error, setError] = useState(null);
  const form = useZodForm(registerCompanySchema, {
    defaultValues: { companyName: '', name: '', email: '', phone: '', password: '' },
  });
  const password = form.watch('password');
  const e = form.formState.errors;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await authApi.register(values);
      setDoneEmail(values.email);
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  if (doneEmail) {
    return (
      <div className="space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10">
          <MailCheck className="size-6 text-primary" />
        </div>
        <h1 className="text-2xl font-semibold">Verify your email</h1>
        <p className="text-sm text-muted-foreground">
          We sent a verification link to <span className="font-medium text-foreground">{doneEmail}</span>. Open it to activate your firm, then sign in
          to choose a plan.
        </p>
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Create your firm account</h1>
        <p className="mt-1 text-sm text-muted-foreground">Register your CA firm. You will choose a plan after verifying your email.</p>
      </div>
      {error && <Alert variant="destructive">{error}</Alert>}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormField id="companyName" label="Firm name" error={e.companyName?.message}>
          <Input {...fieldProps(form, 'companyName')} autoComplete="organization" placeholder="Sharma & Associates" />
        </FormField>
        <FormField id="name" label="Your name" error={e.name?.message}>
          <Input {...fieldProps(form, 'name')} autoComplete="name" />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="email" label="Work email" error={e.email?.message}>
            <Input {...fieldProps(form, 'email')} type="email" autoComplete="email" />
          </FormField>
          <FormField id="phone" label="Phone (optional)" error={e.phone?.message}>
            <Input {...fieldProps(form, 'phone')} type="tel" autoComplete="tel" />
          </FormField>
        </div>
        <FormField id="password" label="Password" error={e.password?.message}>
          <PasswordInput {...fieldProps(form, 'password')} autoComplete="new-password" />
        </FormField>
        <PasswordRules value={password} />
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Create account
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Already registered?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
