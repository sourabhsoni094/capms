import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLIENT_COLUMNS, CLIENT_IMPORT, CLIENT_TYPES } from '@capms/shared';
import { Building2, Download, FileUp, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { FilterSelect, SearchInput } from '@/components/ui/list-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { downloadFile, saveBlob } from '@/lib/download';
import { useDebounced } from '@/lib/useDebounced';
import { clientsApi } from './api';

const typeOptions = Object.entries(CLIENT_TYPES).map(([id, name]) => ({ id, name }));

function ImportDialog({ onClose }) {
  const qc = useQueryClient();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const onPick = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      toast.success((await clientsApi.importCsv(file)).message);
      qc.invalidateQueries({ queryKey: ['clients'] });
      onClose();
    } catch (err) {
      setProblem({ message: errorMessage(err), rows: err.response?.data?.code === 'IMPORT_ERRORS' ? err.response.data.details : [] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Import clients"
      description={`A CSV file with up to ${CLIENT_IMPORT.maxRows} clients. Only Name and Type are needed. In Excel, use Save As and choose CSV.`}
      footer={
        <>
          <Button variant="outline" onClick={() => saveBlob(new Blob([`\uFEFF${Object.values(CLIENT_COLUMNS).join(',')}\r\n`], { type: 'text/csv' }), 'clients-template.csv')}>
            <Download /> Template
          </Button>
          <input ref={input} type="file" accept=".csv,text/csv" hidden aria-label="Clients file" onChange={onPick} />
          <Button onClick={() => input.current.click()} loading={busy}>
            <FileUp /> Choose file
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">Types: {Object.values(CLIENT_TYPES).join(', ')}.</p>
      {problem && (
        <Alert variant="destructive" title={problem.message} className="mt-4">
          {problem.rows.length > 0 && (
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {problem.rows.map((r) => (
                <li key={r.row}>
                  Row {r.row}. {r.message}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}
    </Dialog>
  );
}

const COLUMNS = [
  {
    label: 'Client',
    className: 'max-w-64',
    render: (c) => (
      <>
        <Link to={c.id} className="block truncate font-medium hover:text-primary hover:underline">
          {c.name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {c.code}, {CLIENT_TYPES[c.type]}
        </span>
      </>
    ),
  },
  { label: 'PAN / GSTIN', from: 'md', render: (c) => [c.pan, c.gstin].filter(Boolean).map((n) => <span key={n} className="block">{n}</span>) },
  { label: 'Services', from: 'lg', className: 'max-w-56 truncate', render: (c) => c.services.join(', ') || '-' },
  { label: 'Manager', from: 'sm', render: (c) => c.manager?.name || c.partner?.name || '-' },
  { label: 'Status', render: (c) => <Badge variant={c.status === 'active' ? 'success' : 'secondary'}>{c.status === 'active' ? 'Active' : 'Inactive'}</Badge> },
];

export default function ClientsPage() {
  const [filters, setFilters] = useState({ search: '', type: '', personId: '', status: 'active' });
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const set = (key) => (value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const search = useDebounced(filters.search);
  const asked = Object.fromEntries(Object.entries({ ...filters, search }).filter(([, v]) => v));
  const params = { ...asked, page, limit: 25 };
  const query = useQuery({ queryKey: ['clients', params], queryFn: () => clientsApi.list(params), placeholderData: keepPreviousData });
  const { data: options } = useQuery({ queryKey: ['client-options'], queryFn: clientsApi.options });

  const onExport = async () => {
    setExporting(true);
    await downloadFile('/clients/export', asked, 'clients.csv').catch((err) => toast.error(errorMessage(err)));
    setExporting(false);
  };
  return (
    <>
      <PageHeader
        title="Clients"
        description="Everyone your firm works for."
        actions={
          <>
            <Button variant="outline" onClick={onExport} loading={exporting}>
              <Download /> Export
            </Button>
            <Can permission="clients.create">
              <Button variant="outline" onClick={() => setImporting(true)}>
                <FileUp /> Import
              </Button>
              <Button asChild>
                <Link to="new">
                  <Plus /> Add client
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap">
        <div className="lg:w-72">
          <SearchInput value={filters.search} onChange={set('search')} label="Search clients" placeholder="Name, code, PAN, GSTIN or contact" />
        </div>
        <FilterSelect label="Type" all="All types" items={typeOptions} value={filters.type} onChange={set('type')} />
        <FilterSelect label="Partner or manager" all="All people" items={options?.data.people} value={filters.personId} onChange={set('personId')} />
        <Select aria-label="Status" value={filters.status} onChange={(e) => set('status')(e.target.value)}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="">All statuses</option>
        </Select>
      </div>
      <QueryState query={query} what="clients">
        {({ data, meta }) =>
          data.length ? (
            <DataTable columns={COLUMNS} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'client' : 'clients'} />
          ) : (
            <EmptyState icon={Building2} title={search || filters.type || filters.personId ? 'No matches' : 'No clients yet'} description="Add one, or import your list from a CSV file." />
          )
        }
      </QueryState>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
