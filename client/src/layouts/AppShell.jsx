import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import { Topbar } from '@/components/layout/Topbar';
import { Banners } from '@/components/layout/Banners';
import { usePermission } from '@/components/auth/usePermission';
import { buildNav } from '@/config/navigation';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

/** Shared chrome for Admin/Company/Employee layouts: permission-filtered sidebar + topbar. */
export function AppShell({ role, brand, profilePath }) {
  const perms = usePermission();
  const isOwner = useAuthStore((s) => s.user?.isOwner);
  const items = buildNav(role, { ...perms, isOwner });
  const footerText = useSettingsStore((s) => s.branding.footerText);
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r lg:block">
        <Sidebar items={items} brand={brand} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 border-r shadow-xl animate-in slide-in-from-left">
            <button className="absolute right-3 top-5 z-10 text-muted-foreground" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar items={items} brand={brand} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <div className="lg:pl-64">
        <Banners />
        <Topbar onMenu={() => setOpen(true)} profilePath={profilePath} />
        <main className="mx-auto max-w-7xl p-4 lg:p-8">
          <Outlet />
        </main>
        {footerText && <footer className="mx-auto max-w-7xl px-4 pb-6 text-xs text-muted-foreground lg:px-8">{footerText}</footer>}
      </div>
    </div>
  );
}
