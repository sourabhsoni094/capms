import { useState } from 'react';
import { AUDIT_EXPORT_LIMIT, AUDIT_GROUPS } from '@capms/shared';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { useDebounced } from '@/lib/useDebounced';
import { AuditTable } from './AuditTable';

const EMPTY = { action: '', person: '', firm: '', from: '', to: '' };

export default function AuditLogPage() {
  const [f, setF] = useState(EMPTY);
  const [total, setTotal] = useState(0);
  const [exporting, setExporting] = useState(false);
  const person = useDebounced(f.person);
  const firm = useDebounced(f.firm);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  // Drop empty values so the query key and URL stay clean.
  const filters = Object.fromEntries(Object.entries({ ...f, person, firm }).filter(([, v]) => v));
  const hasFilters = Object.keys(filters).length > 0;

  const onExport = async () => {
    setExporting(true);
    try {
      await downloadFile('/admin/audit-logs/export', filters, 'audit-log.csv');
      if (total > AUDIT_EXPORT_LIMIT) toast.warning(`Only the newest ${AUDIT_EXPORT_LIMIT.toLocaleString('en-IN')} entries were exported. Choose a shorter date range for the rest.`, { duration: 10_000 });
    } catch (err) {
      toast.error(errorMessage(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Audit Log"
        description="Who did what, and when. Entries cannot be edited or deleted."
        actions={
          <Can permission="audit_log.export">
            <Button variant="outline" onClick={onExport} loading={exporting}>
              <Download /> Export CSV
            </Button>
          </Can>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Select value={f.action} onChange={set('action')} aria-label="Filter by action">
          <option value="">All actions</option>
          {Object.entries(AUDIT_GROUPS).map(([key, group]) => (
            <optgroup key={key} label={group.label}>
              <option value={key}>All: {group.label}</option>
              {Object.entries(group.actions).map(([action, { label }]) => (
                <option key={action} value={action}>
                  {label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Input value={f.person} onChange={set('person')} placeholder="Person or email" aria-label="Filter by person" />
        <Input value={f.firm} onChange={set('firm')} placeholder="Firm" aria-label="Filter by firm" />
        <Input type="date" value={f.from} max={f.to || undefined} onChange={set('from')} aria-label="From date" />
        <Input type="date" value={f.to} min={f.from || undefined} onChange={set('to')} aria-label="To date" />
      </div>
      <AuditTable
        filters={filters}
        onTotal={setTotal}
        emptyText={hasFilters ? 'Nothing matches these filters' : undefined}
        onClearFilters={hasFilters ? () => setF(EMPTY) : undefined}
      />
    </>
  );
}
