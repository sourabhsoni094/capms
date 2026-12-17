import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginSchema, twoFactorVerifySchema } from '@capms/shared';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input, PasswordInput } from '@/components/ui/input';
import { errorCode, errorMessage } from '@/lib/api';
import { homePathFor, useAuthStore } from '@/stores/auth';
import { authApi } from '../api';
import { fieldProps, useZodForm } from '../useZodForm';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((s) => s.setSession);
  const [challenge, setChallenge] = useState(null);
  const [error, setError] = useState(null);
  const [resent, setResent] = useState(false);

  const form = useZodForm(loginSchema, { defaultValues: { email: '', password: '' } });
  const otpForm = useZodForm(twoFactorVerifySchema.pick({ code: true }), { defaultValues: { code: '' } });

  const finish = (session) => {
    setSession(session);
    const from = location.state?.from?.pathname;
    const home = homePathFor(session.user.role);
    navigate(from && from.startsWith(home) ? from : home, { replace: true });
  };

  const onLogin = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await authApi.login(values);
      if (data.twoFactorRequired) {
        setChallenge({ token: data.challengeToken, email: values.email });
        toast.info('We emailed you a 6-digit code');
      } else finish(data);
    } catch (err) {
      setError({ message: errorMessage(err), code: errorCode(err) });
    }
  });

  const onVerify = otpForm.handleSubmit(async ({ code }) => {
    setError(null);
    try {
      const { data } = await authApi.verifyTwoFactor({ challengeToken: challenge.token, code });
      finish(data);
    } catch (err) {
      const code = errorCode(err);
      setError({ message: errorMessage(err), code });
      if (code === 'TOKEN_INVALID' || /sign in again/i.test(errorMessage(err))) setChallenge(null);
    }
  });

  const resendVerification = async () => {
    try {
      await authApi.resendVerification({ email: form.getValues('email') });
      setResent(true);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (challenge) {
    return (
      <div className="space-y-6">
        <button onClick={() => setChallenge(null)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back
        </button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
          <p className="mt-1 text-sm text-muted-foreground">Enter the 6-digit code we sent to {challenge.email}. It expires in 10 minutes.</p>
        </div>
        {error && <Alert variant="destructive">{error.message}</Alert>}
        <form onSubmit={onVerify} className="space-y-4" noValidate>
          <FormField id="code" label="Verification code" error={otpForm.formState.errors.code?.message}>
            <Input
              {...fieldProps(otpForm, 'code')}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              className="text-center text-lg tracking-[0.5em]"
            />
          </FormField>
          <Button type="submit" className="w-full" loading={otpForm.formState.isSubmitting}>
            Verify and sign in
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-1 text-sm text-muted-foreground">Welcome back. Sign in to your workspace.</p>
      </div>

      {location.state?.message && !error && <Alert variant="success">{location.state.message}</Alert>}
      {error && (
        <Alert variant="destructive">
          {error.message}
          {error.code === 'EMAIL_NOT_VERIFIED' && (
            <div className="mt-2">
              {resent ? (
                <span>A new verification link has been sent.</span>
              ) : (
                <button type="button" onClick={resendVerification} className="font-medium text-primary underline-offset-2 hover:underline">
                  Resend verification email
                </button>
              )}
            </div>
          )}
        </Alert>
      )}

      <form onSubmit={onLogin} className="space-y-4" noValidate>
        <FormField id="email" label="Email" error={form.formState.errors.email?.message}>
          <Input {...fieldProps(form, 'email')} type="email" autoComplete="email" autoFocus placeholder="you@firm.com" />
        </FormField>
        <FormField
          id="password"
          label="Password"
          error={form.formState.errors.password?.message}
          labelExtra={
            <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
              Forgot password?
            </Link>
          }
        >
          <PasswordInput {...fieldProps(form, 'password')} autoComplete="current-password" />
        </FormField>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Sign in
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        New CA firm?{' '}
        <Link to="/register" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
