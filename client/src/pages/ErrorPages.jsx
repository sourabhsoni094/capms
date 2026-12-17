import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { homePathFor, useAuthStore } from '@/stores/auth';

function ErrorScreen({ code, title, message }) {
  const role = useAuthStore((s) => s.user?.role);
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <p className="text-sm font-semibold text-primary">{code}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 max-w-md text-muted-foreground">{message}</p>
      <Button asChild className="mt-6">
        <Link to={role ? homePathFor(role) : '/login'}>{role ? 'Go to dashboard' : 'Go to sign in'}</Link>
      </Button>
    </div>
  );
}

export const NotFoundPage = () => <ErrorScreen code="404" title="Page not found" message="The page you're looking for doesn't exist or has moved." />;
export const ForbiddenPage = () => (
  <ErrorScreen code="403" title="No access" message="You don't have permission to view this page, or it isn't included in your firm's plan." />
);
