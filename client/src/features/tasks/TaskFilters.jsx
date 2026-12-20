import { useState } from 'react';
import { TASK_PRIORITIES } from '@capms/shared';
import { usePermission } from '@/components/auth/usePermission';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { FilterSelect, SearchInput } from '@/components/ui/list-controls';
import { useDebounced } from '@/lib/useDebounced';
import { useAuthStore } from '@/stores/auth';

const priorities = Object.entries(TASK_PRIORITIES).map(([id, name]) => ({ id, name }));

/** State for the filters shared by the board, the list and the calendar. */
export function useTaskFilters() {
  const [filters, setFilters] = useState({ search: '', assigneeId: '', client: null, priority: '' });
  const search = useDebounced(filters.search.trim());
  const params = Object.fromEntries(Object.entries({ search, assigneeId: filters.assigneeId, clientId: filters.client?.id, priority: filters.priority }).filter(([, v]) => v));
  return { filters, params, set: (key) => (value) => setFilters((f) => ({ ...f, [key]: value })) };
}

export function TaskFilters({ state, options, children }) {
  const { filters, set } = state;
  const { hasModule } = usePermission();
  const me = useAuthStore((s) => s.user);
  const people = options.people.filter((p) => p.id !== me.id);
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap">
      <div className="lg:w-56">
        <SearchInput value={filters.search} onChange={set('search')} label="Search tasks" placeholder="Search title" />
      </div>
      {options.team && <FilterSelect label="Assigned to" all="Everyone" items={[{ id: me.id, name: 'Me' }, ...people]} value={filters.assigneeId} onChange={set('assigneeId')} />}
      {hasModule('clients') && (
        <div className="lg:w-56">
          <ClientPicker id="filter-client" label="Client" placeholder="All clients" value={filters.client} onChange={set('client')} />
        </div>
      )}
      <FilterSelect label="Priority" all="All priorities" items={priorities} value={filters.priority} onChange={set('priority')} />
      {children}
    </div>
  );
}
