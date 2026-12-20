import { AppShell } from './AppShell';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { assetUrl, useSettingsStore } from '@/stores/settings';

const useAppName = () => useSettingsStore((s) => s.appName);

export function AdminLayout() {
  const appName = useAppName();
  return <AppShell role="admin" brand={{ title: appName, subtitle: 'Platform admin', platform: true }} profilePath="/admin/profile" />;
}

export function CompanyLayout() {
  const appName = useAppName();
  const company = useAuthStore((s) => s.company);
  return <AppShell role="company" brand={{ title: company?.name || appName, subtitle: appName, logoUrl: company?.logoUrl }} profilePath="/company/profile" />;
}

export function EmployeeLayout() {
  const appName = useAppName();
  const company = useAuthStore((s) => s.company);
  return <AppShell role="employee" brand={{ title: company?.name || appName, subtitle: appName, logoUrl: company?.logoUrl }} profilePath="/employee/profile" />;
}

export function AuthLayout({ children }) {
  const { appName, supportEmail, supportPhone, maintenance, branding } = useSettingsStore();
  const picture = branding.loginImage && assetUrl(branding.loginImage);
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div
        className={cn('relative hidden flex-col justify-between bg-cover bg-center p-10 lg:flex', picture ? 'bg-slate-900 text-white' : 'bg-primary text-primary-foreground')}
        // The dark layer keeps the text readable on any picture.
        style={picture ? { backgroundImage: `linear-gradient(rgb(15 23 42 / 0.65), rgb(15 23 42 / 0.65)), url("${picture}")` } : undefined}
      >
        <BrandLogo
          onDark
          alt={appName}
          className="h-10 self-start"
          fallback={
            <div className="flex items-center gap-2 text-lg font-semibold">
              <div className="flex size-9 items-center justify-center rounded-md bg-white/15 text-sm font-bold">CA</div>
              {appName}
            </div>
          }
        />
        <div className="max-w-md space-y-4">
          <h2 className="text-3xl font-semibold leading-tight">Run your CA practice from one place.</h2>
          <p className="opacity-80">
            Clients, compliance deadlines, timesheets, billing with GST, payroll and documents, built for chartered accountancy firms.
          </p>
        </div>
        <p className="text-sm opacity-60">{branding.footerText || `© ${new Date().getFullYear()} ${appName}`}</p>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <BrandLogo alt={appName} className="mb-8 h-9 lg:hidden dark:lg:hidden" />
          {maintenance.enabled && (
            <Alert variant="warning" title="Under maintenance" className="mb-6">
              {maintenance.message}
            </Alert>
          )}
          {children}
          {(supportEmail || supportPhone) && (
            <p className="mt-8 text-center text-xs text-muted-foreground">Need help? {[supportEmail, supportPhone].filter(Boolean).join(' · ')}</p>
          )}
          {branding.footerText && <p className="mt-4 text-center text-xs text-muted-foreground lg:hidden">{branding.footerText}</p>}
        </div>
      </div>
    </div>
  );
}
