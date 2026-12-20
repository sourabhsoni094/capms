import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/useDebounced';
import { cn } from '@/lib/utils';

/** Pick a client by typing part of its name. `value` is { id, name } or null. */
export function ClientPicker({ id = 'client', value, onChange, label, placeholder = 'Type a client name', invalid, disabled }) {
  const [text, setText] = useState(value?.name || '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => setText(value?.name || ''), [value?.id, value?.name]);
  // A chosen client's own name is not a search: show everyone when the list opens again.
  const search = useDebounced(text.trim() === value?.name ? '' : text.trim(), 250);
  const { data } = useQuery({
    queryKey: ['client-lookup', search],
    queryFn: () => api.get('/clients/lookup', { params: { search } }).then((r) => r.data.data),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const options = data || [];
  const pick = (c) => {
    onChange(c && { id: c.id, name: c.name });
    setText(c?.name || '');
    setOpen(false);
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.max(0, Math.min(options.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && open && options[active]) {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        aria-invalid={Boolean(invalid)}
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(value && 'pr-9')}
        onFocus={() => setOpen(true)}
        // Typing that did not end in a choice goes back to what was chosen.
        onBlur={() => {
          setOpen(false);
          setText(value?.name || '');
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {value && !disabled && (
        <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0" onClick={() => pick(null)} aria-label="Clear client">
          <X />
        </Button>
      )}
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Clients" className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-card p-1 text-sm shadow-md">
          {options.map((c, i) => (
            <li
              key={c.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn('cursor-pointer rounded px-2 py-1.5', i === active && 'bg-accent text-accent-foreground')}
              onMouseEnter={() => setActive(i)}
              // Mouse down, because a click comes after the blur that closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
            >
              {c.name} <span className="text-xs text-muted-foreground">{c.code}</span>
            </li>
          ))}
          {data && options.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">No active client matches</li>}
        </ul>
      )}
    </div>
  );
}
