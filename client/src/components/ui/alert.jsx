import { cva } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

const alertVariants = cva('flex gap-3 rounded-md border p-3 text-sm [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0', {
  variants: {
    variant: {
      info: 'border-primary/30 bg-primary/5 text-foreground [&_svg]:text-primary',
      success: 'border-emerald-500/30 bg-emerald-500/10 text-foreground [&_svg]:text-emerald-600',
      warning: 'border-warning/40 bg-warning/10 text-foreground [&_svg]:text-warning',
      destructive: 'border-destructive/40 bg-destructive/10 text-foreground [&_svg]:text-destructive',
    },
  },
  defaultVariants: { variant: 'info' },
});

const icons = { info: Info, success: CheckCircle2, warning: TriangleAlert, destructive: AlertCircle };

export function Alert({ variant = 'info', title, children, className }) {
  const Icon = icons[variant];
  return (
    <div role={variant === 'destructive' ? 'alert' : 'status'} className={cn(alertVariants({ variant }), className)}>
      <Icon aria-hidden />
      <div className="space-y-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
