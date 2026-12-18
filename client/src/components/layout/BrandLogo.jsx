import { assetUrl, useSettingsStore } from '@/stores/settings';
import { cn } from '@/lib/utils';

const Picture = ({ path, alt, className }) => <img src={assetUrl(path)} alt={alt} className={cn('h-8 w-auto max-w-full object-contain object-left', className)} />;

/**
 * The platform logo, or `fallback` when none is uploaded. `onDark` is for places that are dark in
 * both themes. Without a dark version, the normal logo gets a white plate so it stays visible.
 */
export function BrandLogo({ onDark = false, alt = '', className, fallback = null }) {
  const { logoLight, logoDark } = useSettingsStore((s) => s.branding);
  if (!logoLight && !logoDark) return fallback;
  const dark = logoDark ? { path: logoDark } : { path: logoLight, className: 'rounded bg-white p-1' };
  if (onDark) return <Picture {...dark} alt={alt} className={cn(dark.className, className)} />;
  return (
    <>
      <Picture path={logoLight || logoDark} alt={alt} className={cn('dark:hidden', !logoLight && 'rounded bg-slate-900 p-1', className)} />
      <Picture {...dark} alt={alt} className={cn('hidden dark:block', dark.className, className)} />
    </>
  );
}
