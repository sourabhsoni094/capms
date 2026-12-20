import { cn } from '@/lib/utils';
import { Card } from './card';

/** A row of headline figures. tiles: [{ label, value, hint, tone, onClick }]. */
export const StatTiles = ({ tiles, className }) => (
  <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>
    {tiles.map(({ label, value, hint, tone, onClick }) => (
      <Card key={label} className="p-4">
        <p className="text-sm text-muted-foreground">
          {onClick ? (
            <button type="button" onClick={onClick} className="underline-offset-4 hover:text-foreground hover:underline">
              {label}
            </button>
          ) : (
            label
          )}
        </p>
        <p className={cn('mt-1 text-xl font-semibold tabular-nums', tone)}>{value ?? '-'}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </Card>
    ))}
  </div>
);
