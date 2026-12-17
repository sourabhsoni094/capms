import { Link, useNavigate } from 'react-router-dom';
import { endImpersonation } from '@/lib/impersonation';
import { Eye, TriangleAlert } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { formatDate } from '@/lib/utils';

/** Impersonation + plan-state banners shown above every page. */
export function Banners() {
  const { impersonator, company, user } = useAuthStore();
  const navigate = useNavigate();
  const exit = async () => {
    const id = await endImpersonation();
    navigate(id ? `/admin/companies/${id}` : '/admin/companies', { replace: true });
  };
  const daysLeft = company?.planExpiresAt ? Math.ceil((new Date(company.planExpiresAt) - Date.now()) / 86_400_000) : null;

  return (
    <>
      {impersonator && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
          <span className="flex items-center gap-2">
            <Eye className="size-4" aria-hidden />
            Viewing as {company?.name} ({user?.email}). Signed in by {impersonator.name}; actions are audited.
          </span>
          <button onClick={exit} className="rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900">
            Exit view-as
          </button>
        </div>
      )}
      {company?.accessLevel === 'billing_only' && (
        <div className="flex flex-wrap items-center justify-center gap-2 bg-destructive px-4 py-2 text-sm text-destructive-foreground">
          <TriangleAlert className="size-4" aria-hidden />
          {company.subscriptionStatus === 'none' ? 'Choose a plan to start using your workspace.' : 'Your subscription has expired.'}
          {user?.isOwner && (
            <Link to="/company/plan" className="font-semibold underline underline-offset-2">
              Go to Plan
            </Link>
          )}
        </div>
      )}
      {company?.accessLevel === 'full' && daysLeft !== null && daysLeft <= 7 && (
        <div className="flex items-center justify-center gap-2 bg-warning/20 px-4 py-2 text-sm">
          <TriangleAlert className="size-4 text-warning" aria-hidden />
          Your plan expires on {formatDate(company.planExpiresAt)} ({daysLeft} day{daysLeft === 1 ? '' : 's'} left).
        </div>
      )}
    </>
  );
}
