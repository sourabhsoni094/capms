import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LETTER_TYPES } from '@capms/shared';
import { Download, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { FilterSelect } from '@/components/ui/list-controls';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { formatDate } from '@/lib/utils';
import { homePathFor, useAuthStore } from '@/stores/auth';
import { lettersApi } from './api';

export const useLettersPath = () => `${homePathFor(useAuthStore((s) => s.user.role))}/letters`;
export const downloadLetter = (id) => downloadFile(`/letters/${id}/pdf`, undefined, 'letter.pdf').catch((err) => toast.error(errorMessage(err)));
export const SentBadge = ({ letter }) => <Badge variant={letter.sentAt ? 'success' : 'warning'}>{letter.sentAt ? 'Sent' : 'Not sent'}</Badge>;

function useColumns({ who }) {
  const base = useLettersPath();
  return [
    {
      label: 'Letter',
      render: (l) => (
        <>
          <Link to={`${base}/${l.id}`} className="font-medium hover:text-primary hover:underline">
            {l.title}
          </Link>
          <p className="text-xs text-muted-foreground">{[LETTER_TYPES[l.type], who === 'all' && l.employee.name].filter(Boolean).join(' · ')}</p>
        </>
      ),
    },
    { label: 'Date', from: 'sm', render: (l) => formatDate(who === 'me' ? l.sentAt : l.createdAt) },
    ...(who === 'me' ? [] : [{ label: 'Made by', from: 'md', render: (l) => l.madeBy || '-' }, { label: 'Status', render: (l) => <SentBadge letter={l} /> }]),
    {
      label: 'Download',
      srOnly: true,
      right: true,
      render: (l) => (
        <Button variant="ghost" size="icon" onClick={() => downloadLetter(l.id)} aria-label={`Download ${l.title}${who === 'all' ? ` for ${l.employee.name}` : ''}`}>
          <Download />
        </Button>
      ),
    },
  ];
}

export function MyLetters() {
  const columns = useColumns({ who: 'me' });
  const query = useQuery({ queryKey: ['letters', 'mine'], queryFn: lettersApi.mine });
  return (
    <QueryState query={query} what="your letters">
      {({ data }) => (data.length ? <DataTable columns={columns} rows={data} /> : <EmptyState icon={FileText} title="No letters yet" description="Letters your firm sends you show up here." />)}
    </QueryState>
  );
}

/** Everyone's letters, or those of one employee. */
export function TeamLetters({ userId }) {
  const [filters, setFilters] = useState({ type: '', userId: userId || '' });
  const [page, setPage] = useState(1);
  const columns = useColumns({ who: userId ? 'one' : 'all' });
  const people = useQuery({ queryKey: ['letters', 'people'], queryFn: lettersApi.people, enabled: !userId });
  const params = { page, type: filters.type || undefined, userId: filters.userId || undefined };
  const query = useQuery({ queryKey: ['letters', 'list', params], queryFn: () => lettersApi.list(params), placeholderData: keepPreviousData });
  const set = (change) => {
    setFilters((f) => ({ ...f, ...change }));
    setPage(1);
  };
  const filtered = filters.type || (!userId && filters.userId);
  return (
    <div className="space-y-4">
      {!userId && (
        <div className="grid gap-3 sm:grid-cols-[14rem_14rem]">
          <Select aria-label="Type" value={filters.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">All letters</option>
            {Object.entries(LETTER_TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <FilterSelect label="Employee" all="Everyone" items={people.data?.data} value={filters.userId} onChange={(v) => set({ userId: v })} />
        </div>
      )}
      <QueryState query={query} what="letters">
        {({ data, meta }) =>
          data.length ? (
            <DataTable columns={columns} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'letter' : 'letters'} />
          ) : (
            <EmptyState icon={FileText} title={filtered ? 'No letters match' : 'No letters yet'} description={filtered ? undefined : 'Letters you make are kept here, sent or not.'} />
          )
        }
      </QueryState>
    </div>
  );
}
