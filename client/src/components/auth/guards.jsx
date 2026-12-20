import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { homePathFor, useAuthStore } from '@/stores/auth';
import { usePermission } from './usePermission';

export function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading">
      <Loader2 className="size-8 animate-spin text-primary" />
    </div>
  );
}

/** Signed-in users only. */
export function RequireAuth() {
  const status = useAuthStore((s) => s.status);
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** Restrict to top-level roles; others go to their own home. */
export function RequireRole({ roles }) {
  const role = useAuthStore((s) => s.user?.role);
  if (!roles.includes(role)) return <Navigate to={homePathFor(role)} replace />;
  return <Outlet />;
}

/** Company on an expired/missing plan may only use the Plan page. */
export function RequireFullAccess() {
  const accessLevel = useAuthStore((s) => s.company?.accessLevel);
  if (accessLevel && accessLevel !== 'full') return <Navigate to="/company/plan" replace />;
  return <Outlet />;
}

/** Route-level permission/module gate. */
export function RequirePermission({ permission, module }) {
  const { can, hasModule } = usePermission();
  if (!hasModule(module) || !can(permission)) return <Navigate to="/forbidden" replace />;
  return <Outlet />;
}

/** Login/register pages: bounce signed-in users to their dashboard. */
export function GuestOnly() {
  const { status, user } = useAuthStore();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'authenticated') {
    // The router keeps this screen up until the dashboard's code has loaded, so show that it is.
    return (
      <>
        <Navigate to={homePathFor(user.role)} replace />
        <FullScreenLoader />
      </>
    );
  }
  return <Outlet />;
}
