import { useId, useRef } from 'react';
import { cn } from '@/lib/utils';

/**
 * Controlled tabs with roving arrow-key focus (WAI-ARIA tabs pattern).
 * <Tabs value={tab} onChange={setTab} tabs={[{ value, label }]} />  then render the panel yourself
 * inside <TabPanel value=... current=...>.
 */
export function Tabs({ value, onChange, tabs, className, idBase }) {
  const autoId = useId();
  const base = idBase || autoId;
  const refs = useRef({});

  const onKeyDown = (e, i) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = tabs[(i + dir + tabs.length) % tabs.length];
    onChange(next.value);
    refs.current[next.value]?.focus();
  };

  return (
    <div role="tablist" className={cn('flex gap-1 overflow-x-auto [scrollbar-width:none] overflow-y-hidden border-b', className)}>
      {tabs.map((t, i) => {
        const selected = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => (refs.current[t.value] = el)}
            role="tab"
            id={`${base}-tab-${t.value}`}
            aria-selected={selected}
            aria-controls={`${base}-panel-${t.value}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
            {t.count != null && <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs text-muted-foreground">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ value, current, idBase, children, className }) {
  if (value !== current) return null;
  return (
    <div role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`} className={className}>
      {children}
    </div>
  );
}
