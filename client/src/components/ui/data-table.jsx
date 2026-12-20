import { cn } from '@/lib/utils';
import { Card } from './card';
import { Pager } from './list-controls';

const HIDE = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' };

/**
 * columns: [{ label, render(row), right, from: 'sm'|'md'|'lg', className, srOnly }]. `from` hides a
 * column on narrower screens. `meta` adds paging, `footer` a last row of cells.
 */
export function DataTable({ columns, rows, rowKey = (r) => r.id, meta, onPage, noun, footer, caption }) {
  const cls = (c) => cn('px-4 py-3', c.right && 'text-right tabular-nums', HIDE[c.from], c.className);
  return (
    <Card>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              {columns.map((c) => (
                <th key={c.label} scope="col" className={cn(cls(c), 'font-medium')}>
                  {c.srOnly ? <span className="sr-only">{c.label}</span> : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c) => (
                  <td key={c.label} className={cls(c)}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && (
            <tfoot className="border-t bg-muted/40 font-medium">
              <tr>
                {columns.map((c, i) => (
                  <td key={c.label} className={cls(c)}>
                    {footer[i]}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {meta && <Pager meta={meta} onPage={onPage} noun={noun} />}
    </Card>
  );
}
