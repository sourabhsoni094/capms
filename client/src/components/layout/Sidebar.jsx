import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { assetUrl } from '@/stores/settings';
import { BrandLogo } from './BrandLogo';

const Initials = () => <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">CA</div>;

function BrandText({ brand, initials }) {
  return (
    <>
      {initials && <Initials />}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{brand.title}</p>
        {brand.subtitle && <p className="truncate text-xs text-muted-foreground">{brand.subtitle}</p>}
      </div>
    </>
  );
}

/** `brand.platform` means the title is the platform's own name, which an uploaded logo replaces. */
export function Sidebar({ items, brand, onNavigate }) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center gap-2 border-b px-5">
        {brand.platform ? (
          <BrandLogo alt={brand.title} fallback={<BrandText brand={brand} initials />} />
        ) : (
          <>
            {brand.logoUrl ? (
              <img src={assetUrl(brand.logoUrl)} alt="" className="h-8 w-auto max-w-20 rounded object-contain dark:bg-white dark:p-0.5" />
            ) : (
              <BrandLogo className="max-w-20" fallback={<Initials />} />
            )}
            <BrandText brand={brand} />
          </>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main">
        <ul className="space-y-0.5">
          {items.map((item, i) =>
            item.section ? (
              <li key={`s-${i}`} className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {item.section}
              </li>
            ) : (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                    )
                  }
                >
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              </li>
            ),
          )}
        </ul>
      </nav>
    </div>
  );
}
