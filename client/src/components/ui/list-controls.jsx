import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';

const STATUS = { active: ['Active', 'success'], invited: ['Invited', 'warning'], inactive: ['Inactive', 'secondary'] };

export function UserStatusBadge({ status }) {
  const [label, variant] = STATUS[status] || [status, 'secondary'];
  return <Badge variant={variant}>{label}</Badge>;
}

export function StatusOptions() {
  return (
    <>
      <option value="">All statuses</option>
      <option value="active">Active</option>
      <option value="invited">Invited</option>
      <option value="inactive">Inactive</option>
    </>
  );
}

/** A filter over [{ id, name }]. Hidden while there is nothing to choose from. */
export function FilterSelect({ label, all, items, value, onChange }) {
  if (!items?.length) return null;
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all}</option>
      {items.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Select>
  );
}

export function SearchInput({ value, onChange, label, placeholder }) {
  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={label} />
    </div>
  );
}

export function Pager({ meta, onPage, noun }) {
  return (
    <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
      <span className="text-muted-foreground">
        {meta.totalPages > 1 && `Page ${meta.page} of ${meta.totalPages} · `}
        {meta.total} {noun}
      </span>
      {meta.totalPages > 1 && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <Button size="sm" variant="outline" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
