import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { COMPLIANCE, COMPLIANCE_LIMIT, complianceDates, complianceSchema, financialYearEnd } from '@capms/shared';
import { toast } from 'sonner';
import { PeoplePicker } from '@/components/pickers/PeoplePicker';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/list-controls';
import { api, errorMessage } from '@/lib/api';
import { useDebounced } from '@/lib/useDebounced';
import { todayKey } from '@/lib/utils';
import { tasksApi, useRefreshTasks } from './api';

const GROUPS = [...new Set(Object.values(COMPLIANCE).map((t) => t.group))].map((name) => [name, Object.entries(COMPLIANCE).filter(([, t]) => t.group === name)]);
const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

const Tick = ({ checked, onChange, children }) => (
  <label className="flex items-start gap-2 text-sm">
    <input type="checkbox" checked={checked} onChange={onChange} className="mt-0.5 size-4 accent-primary" />
    <span>{children}</span>
  </label>
);

/** GST, TDS, ROC and income tax tasks for many clients at once. */
export function ComplianceDialog({ options, onClose }) {
  const refresh = useRefreshTasks();
  const [templates, setTemplates] = useState([]);
  const [clientIds, setClientIds] = useState([]);
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [from, setFrom] = useState(todayKey);
  const [to, setTo] = useState(() => financialYearEnd(todayKey()));
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const asked = useDebounced(search.trim());
  const clients = useQuery({
    queryKey: ['client-lookup', asked, 'many'],
    queryFn: () => api.get('/clients/lookup', { params: { search: asked, limit: 500 } }).then((r) => r.data.data),
    placeholderData: keepPreviousData,
  });
  const shown = clients.data || [];
  const allShown = shown.length > 0 && shown.every((c) => clientIds.includes(c.id));

  const body = { templates, clientIds, assigneeIds, from, to };
  const parsed = complianceSchema.safeParse(body);
  const count = parsed.success ? clientIds.length * templates.reduce((n, t) => n + complianceDates(t, from, to).length, 0) : 0;

  const onCreate = async () => {
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setBusy(true);
    setError('');
    try {
      toast.success((await tasksApi.compliance(body)).message);
      refresh();
      return onClose();
    } catch (err) {
      return setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Add compliance tasks"
      description="One task for every return and client, with its usual due date. Tasks that exist already are not added again."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onCreate} loading={busy} disabled={count > COMPLIANCE_LIMIT}>
            {count ? `Add ${count} task${count === 1 ? '' : 's'}` : 'Add tasks'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Returns</legend>
          {GROUPS.map(([name, items]) => (
            <div key={name} className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{name}</p>
              {items.map(([key, t]) => (
                <Tick key={key} checked={templates.includes(key)} onChange={() => setTemplates((l) => toggle(l, key))}>
                  {t.name}
                </Tick>
              ))}
            </div>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Clients ({clientIds.length} chosen)</legend>
          <SearchInput value={search} onChange={setSearch} label="Search clients" placeholder="Search name or code" />
          <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-md border p-3">
            {shown.length > 0 && (
              <Tick checked={allShown} onChange={() => setClientIds((l) => (allShown ? l.filter((x) => !shown.some((c) => c.id === x)) : [...new Set([...l, ...shown.map((c) => c.id)])]))}>
                <span className="font-medium">All {shown.length} shown</span>
              </Tick>
            )}
            {shown.map((c) => (
              <Tick key={c.id} checked={clientIds.includes(c.id)} onChange={() => setClientIds((l) => toggle(l, c.id))}>
                {c.name}
              </Tick>
            ))}
            {clients.data && !shown.length && <p className="text-sm text-muted-foreground">No active client matches</p>}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="cfrom" label="Due from">
            <Input id="cfrom" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField id="cto" label="Due until">
            <Input id="cto" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </FormField>
        </div>
        <FormField id="cpeople" label="Assign to" hint="Leave empty to give each task to the client's manager.">
          <PeoplePicker id="cpeople" people={options.people} value={assigneeIds} onChange={setAssigneeIds} />
        </FormField>
        <Alert variant="info">These are the usual dates. When the government extends one, change it on the task.</Alert>
        {count > COMPLIANCE_LIMIT && <Alert variant="warning">That is {count} tasks. Choose fewer clients or a shorter period, up to {COMPLIANCE_LIMIT}.</Alert>}
        {error && <Alert variant="destructive">{error}</Alert>}
      </div>
    </Dialog>
  );
}
