import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api';
import { authApi } from '../api';

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [state, setState] = useState({ status: token ? 'loading' : 'error', message: token ? '' : 'Verification link is missing its token.' });
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true; // token is single-use; don't double-submit under StrictMode
    authApi
      .verifyEmail({ token })
      .then(() => setState({ status: 'success' }))
      .catch((err) => setState({ status: 'error', message: errorMessage(err) }));
  }, [token]);

  return (
    <div className="space-y-4 text-center">
      {state.status === 'loading' && (
        <>
          <Loader2 className="mx-auto size-10 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Verifying your email...</p>
        </>
      )}
      {state.status === 'success' && (
        <>
          <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
          <h1 className="text-2xl font-semibold">Email verified</h1>
          <p className="text-sm text-muted-foreground">Your firm account is active. Sign in to choose a plan.</p>
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
        </>
      )}
      {state.status === 'error' && (
        <>
          <XCircle className="mx-auto size-12 text-destructive" />
          <h1 className="text-2xl font-semibold">Could not verify</h1>
          <p className="text-sm text-muted-foreground">{state.message} Sign in to request a new verification email.</p>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Back to sign in</Link>
          </Button>
        </>
      )}
    </div>
  );
}
