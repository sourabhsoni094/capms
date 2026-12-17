import { AppShell } from './AppShell';
import { useAuthStore } from '@/stores/auth';

const APP_NAME = import.meta.env.VITE_APP_NAME || 'CAPMS';

export function AdminLayout() {
  return <AppShell role="admin" brand={{ title: APP_NAME, subtitle: 'Platform admin' }} profilePath="/admin/profile" />;
}

export function CompanyLayout() {
  const company = useAuthStore((s) => s.company);
  return <AppShell role="company" brand={{ title: company?.name || APP_NAME, subtitle: APP_NAME }} profilePath="/company/profile" />;
}

export function EmployeeLayout() {
  const company = useAuthStore((s) => s.company);
  return <AppShell role="employee" brand={{ title: company?.name || APP_NAME, subtitle: APP_NAME }} profilePath="/employee/profile" />;
}

export function AuthLayout({ children }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <div className="flex size-9 items-center justify-center rounded-md bg-primary-foreground/15 text-sm font-bold">CA</div>
          {APP_NAME}
        </div>
        <div className="max-w-md space-y-4">
          <h2 className="text-3xl font-semibold leading-tight">Run your CA practice from one place.</h2>
          <p className="text-primary-foreground/80">
            Clients, compliance deadlines, timesheets, billing with GST, payroll and documents, built for chartered accountancy firms.
          </p>
        </div>
        <p className="text-sm text-primary-foreground/60">&copy; {new Date().getFullYear()} {APP_NAME}</p>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
