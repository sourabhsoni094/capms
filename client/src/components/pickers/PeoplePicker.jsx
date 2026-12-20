import { X } from 'lucide-react';
import { Select } from '@/components/ui/form-controls';

/** Choose several people. `people` is [{ id, name }], `value` a list of ids. */
export function PeoplePicker({ id = 'people', people, value, onChange, disabled, addLabel = 'Add a person' }) {
  const chosen = value.map((v) => people.find((p) => p.id === v) || { id: v, name: 'Someone who has left' });
  const left = people.filter((p) => !value.includes(p.id));
  return (
    <div className="space-y-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {chosen.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1 text-sm">
              {p.name}
              <button type="button" disabled={disabled} onClick={() => onChange(value.filter((v) => v !== p.id))} className="rounded-full p-0.5 hover:bg-accent" aria-label={`Remove ${p.name}`}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select id={id} value="" disabled={disabled || !left.length} onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
        <option value="">{left.length ? addLabel : 'Everyone is added'}</option>
        {left.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
