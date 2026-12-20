import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarCheck, ClipboardList, Plus } from 'lucide-react';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { ExportButton } from '@/components/ui/export-button';
import { SegmentedControl, Select } from '@/components/ui/form-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { tasksApi, useTaskOptions } from './api';
import { Board } from './Board';
import { ComplianceDialog } from './ComplianceDialog';
import { DueDate, People, PriorityBadge, StatusLabel, TaskCounts } from './parts';
import { TaskDrawer } from './TaskDrawer';
import { TaskFilters, useTaskFilters } from './TaskFilters';
import { TaskFormDialog } from './TaskFormDialog';

function TaskList({ params, statuses, onOpen }) {
  const [page, setPage] = useState(1);
  const [key, setKey] = useState('');
  // New filters start at page one again.
  const now = JSON.stringify(params);
  if (now !== key) {
    setKey(now);
    setPage(1);
  }
  const asked = { ...params, page, limit: 25 };
  const query = useQuery({ queryKey: ['tasks', 'list', asked], queryFn: () => tasksApi.list(asked), placeholderData: keepPreviousData });
  const columns = [
    {
      label: 'Task',
      className: 'max-w-72',
      render: (t) => (
        <>
          <button type="button" onClick={() => onOpen(t.id)} className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline">
            {t.title}
          </button>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {t.client?.name} <TaskCounts task={t} />
          </span>
        </>
      ),
    },
    { label: 'Status', from: 'sm', render: (t) => <StatusLabel status={t.status} statuses={statuses} /> },
    { label: 'Priority', from: 'md', render: (t) => <PriorityBadge priority={t.priority} /> },
    { label: 'Assigned to', from: 'md', render: (t) => <People people={t.assignees} /> },
    { label: 'Due', render: (t) => <DueDate task={t} /> },
  ];
  return (
    <QueryState query={query} what="tasks">
      {({ data, meta }) =>
        data.length ? <DataTable columns={columns} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'task' : 'tasks'} /> : <EmptyState icon={ClipboardList} title="No tasks here" description="Try other filters, or add one." />
      }
    </QueryState>
  );
}

export default function TasksPage() {
  const { can, hasModule } = usePermission();
  const hasBoard = hasModule('workboard') && can('workboard.view');
  const [view, setView] = useState(hasBoard ? 'board' : 'list');
  const [status, setStatus] = useState('open');
  const [adding, setAdding] = useState(false);
  const [compliance, setCompliance] = useState(false);
  const [search, setSearch] = useSearchParams();
  const state = useTaskFilters();
  const query = useTaskOptions();
  // The open task is in the address, so messages can link to it.
  const openId = search.get('open');
  const open = (id) => setSearch(id ? { open: id } : {}, { replace: !id });

  return (
    <QueryState query={query} what="tasks" className="h-96">
      {({ data: options }) => (
        <>
          <PageHeader
            title={options.team ? 'Workboard' : 'My tasks'}
            description={options.team ? "Your firm's work, from to do to done." : 'Work given to you, and tasks you added.'}
            actions={
              <>
                {can('tasks.create') && can('tasks.assign') && hasModule('clients') && (
                  <Button variant="outline" onClick={() => setCompliance(true)}>
                    <CalendarCheck /> Compliance tasks
                  </Button>
                )}
                <Can permission="tasks.create">
                  <Button onClick={() => setAdding(true)}>
                    <Plus /> New task
                  </Button>
                </Can>
              </>
            }
          />
          <TaskFilters state={state} options={options}>
            {view === 'list' && <ExportButton path="/tasks/export" params={{ ...state.params, ...(status && { status }) }} name="tasks.csv" />}
            {view === 'list' && (
              <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="open">All open</option>
                <option value="overdue">Overdue</option>
                {options.statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="">Everything</option>
              </Select>
            )}
            {hasBoard && (
              <SegmentedControl
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { value: 'board', label: 'Board' },
                  { value: 'list', label: 'List' },
                ]}
              />
            )}
          </TaskFilters>
          {view === 'board' ? <Board params={state.params} onOpen={open} /> : <TaskList params={{ ...state.params, ...(status && { status }) }} statuses={options.statuses} onOpen={open} />}
          {openId && <TaskDrawer key={openId} id={openId} options={options} onClose={() => open(null)} />}
          {adding && <TaskFormDialog options={options} onClose={() => setAdding(false)} />}
          {compliance && <ComplianceDialog options={options} onClose={() => setCompliance(false)} />}
        </>
      )}
    </QueryState>
  );
}
