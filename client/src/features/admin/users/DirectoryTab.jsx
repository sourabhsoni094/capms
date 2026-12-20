import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { Can } from '@/components/auth/Can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/utils';
import { useDebounced } from '@/lib/useDebounced';
import { directoryApi } from './api';
import { Pager, SearchInput, StatusOptions, UserStatusBadge } from '@/components/ui/list-controls';

const roleText = (u) => (u.isOwner ? 'Owner' : u.roleName || (u.role === 'company' ? 'Firm admin' : 'Employee'));

/** Read-only: people at CA firms are managed by their own firm. */
export function DirectoryTab() {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search);
  useEffect(() => setPage(1), [debounced, role, status]);

  const filters = { search: debounced || undefined, role: role || undefined, status: status || undefined, page, limit: 20 };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-directory', filters],
    queryFn: () => directoryApi.list(filters),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,24rem)_auto_auto] sm:justify-start">
        <SearchInput value={search} onChange={setSearch} label="Search all users" placeholder="Search name, email or firm" />
        <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by type" className="sm:w-52">
          <option value="">Owners & employees</option>
          <option value="company">Firm accounts</option>
          <option value="employee">Employees</option>
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="sm:w-40">
          <StatusOptions />
        </Select>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <EmptyState title="Could not load users" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={Users} title="No users match these filters" />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Firm</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Last sign-in</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{u.name}</p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Can permission="companies.view" fallback={u.company.name}>
                        <Link to={`/admin/companies/${u.company.id}`} className="hover:text-primary hover:underline">
                          {u.company.name}
                        </Link>
                      </Can>
                    </td>
                    <td className="px-4 py-3">{roleText(u)}</td>
                    <td className="px-4 py-3">
                      <UserStatusBadge status={u.status} />
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground md:table-cell">
                      {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager meta={data.meta} onPage={setPage} noun="users" />
        </Card>
      )}
    </>
  );
}
