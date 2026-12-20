import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AGE_BANDS, FEE_CYCLES, feePeriod, INVOICE_STATUS, PAYMENT_MODES } from '@capms/shared';
import { CalendarPlus, Plus, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ExportButton } from '@/components/ui/export-button';
import { Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/list-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { StatTiles } from '@/components/ui/stat-tiles';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { errorMessage } from '@/lib/api';
import { useDebounced } from '@/lib/useDebounced';
import { cn, formatDay, formatMoney, todayKey } from '@/lib/utils';
import { invoicesApi, useInvoiceStore } from './api';
import { InvoiceBadge, money } from './parts';


const Period = ({ from, to, onFrom, onTo }) => (
  <>
    <div className="w-40">
      <Input type="date" aria-label="From" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} />
    </div>
    <div className="w-40">
      <Input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} />
    </div>
  </>
);

function Summary({ onOverdue }) {
  const { data } = useQuery({ queryKey: ['invoices', 'summary'], queryFn: invoicesApi.summary });
  const s = data?.data;
  const money = (key) => s && formatMoney(s[key]);
  return (
    <StatTiles
      className="mb-6"
      tiles={[
        { label: 'Outstanding', value: money('outstanding') },
        { label: 'Overdue', value: money('overdue'), tone: s?.overdue > 0 && 'text-destructive', onClick: onOverdue },
        { label: 'Billed this month', value: money('billedThisMonth'), hint: 'Before GST' },
        { label: 'Received this month', value: money('receivedThisMonth') },
      ]}
    />
  );
}

function FeesDialog({ onClose }) {
  const stored = useInvoiceStore();
  const [cycle, setCycle] = useState('monthly');
  const [date, setDate] = useState(todayKey);
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      toast.success((await invoicesApi.feeDrafts({ cycle, date })).message);
      stored();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Bill regular fees"
      description="Makes a draft for every active client with such a fee, unless the period is billed already. Nothing is sent."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="fees-form" loading={busy} disabled={!date}>
            Make drafts
          </Button>
        </>
      }
    >
      <form id="fees-form" onSubmit={onSubmit} className="space-y-4">
        <FormField id="fee-cycle" label="Fees charged">
          <Select id="fee-cycle" value={cycle} onChange={(e) => setCycle(e.target.value)}>
            {Object.entries(FEE_CYCLES)
              .filter(([k]) => k !== 'one_time')
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </Select>
        </FormField>
        <FormField id="fee-date" label="Invoice date" hint={date ? `Bills ${feePeriod(cycle, date).label}.` : undefined}>
          <Input id="fee-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
      </form>
    </Dialog>
  );
}

const INVOICE_COLUMNS = [
  {
    label: 'Invoice',
    render: (i) => (
      <Link to={i.id} className="font-medium hover:text-primary hover:underline">
        {i.number || 'Draft'}
      </Link>
    ),
  },
  { label: 'Client', className: 'max-w-56 truncate', render: (i) => i.client.name },
  { label: 'Date', from: 'md', render: (i) => formatDay(i.date) },
  { label: 'Due', from: 'md', render: (i) => formatDay(i.dueDate) },
  { label: 'Total', right: true, from: 'sm', render: (i) => money(i.total) },
  { label: 'Balance', right: true, from: 'lg', render: (i) => (['draft', 'cancelled'].includes(i.state) ? '-' : money(i.balance)) },
  { label: 'Status', render: (i) => <InvoiceBadge state={i.state} /> },
];

function Invoices({ filters, setFilters }) {
  const [page, setPage] = useState(1);
  const set = (key) => (value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const search = useDebounced(filters.search);
  const { client, state, from, to } = filters;
  const asked = Object.fromEntries(Object.entries({ search, state, from, to, clientId: client?.id }).filter(([, v]) => v));
  const params = { ...asked, page, limit: 25 };
  const query = useQuery({ queryKey: ['invoices', 'list', params], queryFn: () => invoicesApi.list(params), placeholderData: keepPreviousData });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-60">
          <SearchInput value={filters.search} onChange={set('search')} label="Search invoices" placeholder="Number or client" />
        </div>
        <div className="w-full sm:w-56">
          <ClientPicker id="filter-client" label="Client" placeholder="All clients" value={client} onChange={set('client')} />
        </div>
        <div className="w-40">
          <Select aria-label="Status" value={state} onChange={(e) => set('state')(e.target.value)}>
            <option value="">All statuses</option>
            <option value="open">Anything owed</option>
            {Object.entries(INVOICE_STATUS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <Period from={from} to={to} onFrom={set('from')} onTo={set('to')} />
        <ExportButton path="/invoices/export" params={{ from, to }} name="invoices.xlsx" disabled={!(from && to)} />
      </div>
      <QueryState query={query} what="invoices">
        {({ data, meta }) =>
          data.length ? (
            <DataTable columns={INVOICE_COLUMNS} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'invoice' : 'invoices'} />
          ) : (
            <EmptyState icon={Receipt} title={Object.keys(asked).length ? 'No matches' : 'No invoices yet'} description="Make one for a client, or bill everyone's regular fees at once." />
          )
        }
      </QueryState>
      <p className="mt-3 text-xs text-muted-foreground">To export the invoices and credit notes for a GST return, choose both dates.</p>
    </>
  );
}

const PAYMENT_COLUMNS = [
  { label: 'Receipt', render: (p) => <span className={cn('font-medium', p.cancelled && 'line-through')}>{p.number}</span> },
  { label: 'Date', render: (p) => formatDay(p.date) },
  { label: 'Client', className: 'max-w-56 truncate', from: 'sm', render: (p) => p.client },
  {
    label: 'Invoice',
    from: 'md',
    render: (p) => (
      <Link to={p.invoice.id} className="hover:text-primary hover:underline">
        {p.invoice.number}
      </Link>
    ),
  },
  { label: 'Paid by', from: 'lg', render: (p) => [PAYMENT_MODES[p.mode], p.reference].filter(Boolean).join(', ') },
  { label: 'TDS', right: true, from: 'md', render: (p) => (p.tds ? money(p.tds) : '-') },
  { label: 'Amount', right: true, render: (p) => money(p.kind === 'refund' ? -p.amount : p.amount) },
  { label: 'Status', from: 'sm', render: (p) => (p.cancelled ? <Badge variant="outline">Cancelled</Badge> : p.kind === 'refund' ? <Badge variant="warning">Refund</Badge> : <Badge variant="success">Received</Badge>) },
];

function Payments() {
  const [from, setFrom] = useState(() => `${todayKey().slice(0, 8)}01`);
  const [to, setTo] = useState(todayKey);
  const [page, setPage] = useState(1);
  const change = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const params = { from, to, page, limit: 25 };
  const query = useQuery({ queryKey: ['invoices', 'payments', params], queryFn: () => invoicesApi.payments(params), placeholderData: keepPreviousData });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Period from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} />
        <ExportButton path="/invoices/payments/export" params={{ from, to }} name="payments.xlsx" disabled={!(from && to)} />
      </div>
      <QueryState query={query} what="payments">
        {({ data, meta }) => (data.length ? <DataTable columns={PAYMENT_COLUMNS} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'payment' : 'payments'} /> : <EmptyState icon={Receipt} title="No payments in this period" description="Record them on the invoice they are for." />)}
      </QueryState>
    </>
  );
}

function Outstanding({ onClient }) {
  const query = useQuery({ queryKey: ['invoices', 'ageing'], queryFn: invoicesApi.ageing });
  const cell = (n) => (n ? money(n) : '-');
  const columns = [
    {
      label: 'Client',
      render: (r) => (
        <button type="button" onClick={() => onClient(r)} className="text-left font-medium hover:text-primary hover:underline">
          {r.name}
        </button>
      ),
    },
    ...Object.entries(AGE_BANDS).map(([k, label]) => ({ label, right: true, from: 'md', render: (r) => cell(r[k]) })),
    { label: 'Total', right: true, render: (r) => <span className="font-medium">{cell(r.total)}</span> },
  ];
  return (
    <QueryState query={query} what="the report">
      {({ data: { rows, total } }) =>
        rows.length ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">What clients owe today, by days past the due date.</p>
              <ExportButton path="/invoices/ageing/export" name="outstanding.xlsx" />
            </div>
            <DataTable columns={columns} rows={rows} footer={['Total', ...Object.keys(AGE_BANDS).map((k) => cell(total[k])), cell(total.total)]} />
          </div>
        ) : (
          <EmptyState icon={Receipt} title="Nobody owes you anything" />
        )
      }
    </QueryState>
  );
}

const NO_FILTERS = { search: '', client: null, state: '', from: '', to: '' };

export default function BillingPage() {
  const [tab, setTab] = useState('invoices');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [feesOpen, setFeesOpen] = useState(false);
  const showInvoices = (over) => {
    setFilters({ ...NO_FILTERS, ...over });
    setTab('invoices');
  };
  return (
    <>
      <PageHeader
        title="Billing"
        description="Invoices to your clients, and what they paid."
        actions={
          <Can permission="billing.create">
            <Button variant="outline" onClick={() => setFeesOpen(true)}>
              <CalendarPlus /> Bill regular fees
            </Button>
            <Button asChild>
              <Link to="new">
                <Plus /> New invoice
              </Link>
            </Button>
          </Can>
        }
      />
      <Summary onOverdue={() => showInvoices({ state: 'overdue' })} />
      <Tabs idBase="billing" value={tab} onChange={setTab} className="mb-6" tabs={[{ value: 'invoices', label: 'Invoices' }, { value: 'payments', label: 'Payments' }, { value: 'outstanding', label: 'Outstanding' }]} />
      <TabPanel idBase="billing" value="invoices" current={tab}>
        <Invoices filters={filters} setFilters={setFilters} />
      </TabPanel>
      <TabPanel idBase="billing" value="payments" current={tab}>
        <Payments />
      </TabPanel>
      <TabPanel idBase="billing" value="outstanding" current={tab}>
        <Outstanding onClient={({ id, name }) => showInvoices({ client: { id, name }, state: 'open' })} />
      </TabPanel>
      {feesOpen && <FeesDialog onClose={() => setFeesOpen(false)} />}
    </>
  );
}
