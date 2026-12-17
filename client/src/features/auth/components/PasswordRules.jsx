import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const RULES = [
  ['8+ characters', (v) => v.length >= 8],
  ['Uppercase letter', (v) => /[A-Z]/.test(v)],
  ['Lowercase letter', (v) => /[a-z]/.test(v)],
  ['Number', (v) => /[0-9]/.test(v)],
  ['Symbol', (v) => /[^A-Za-z0-9]/.test(v)],
];

export function PasswordRules({ value = '' }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs" aria-label="Password requirements">
      {RULES.map(([label, test]) => {
        const ok = test(value);
        return (
          <li key={label} className={cn('flex items-center gap-1.5', ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
            {ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
            {label}
          </li>
        );
      })}
    </ul>
  );
}
