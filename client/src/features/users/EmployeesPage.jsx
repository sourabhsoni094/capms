import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { inviteEmployeeSchema } from '@capms/shared';
import { MailPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { showFormError } from '@/components/forms/FormCard';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ExportButton } from '@/components/ui/export-button';
import { Field } from '@/components/ui/fields';
import { Select } from '@/components/ui/form-controls';
import { FilterSelect, Pager, SearchInput, StatusOptions, UserStatusBadge } from '@/components/ui/list-controls';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { useZodForm } from '@/features/auth/useZodForm';
import { ListManager } from '@/features/firm/ListManager';
import { formatDay } from '@/lib/utils';
import { employeesApi } from './api';
import { JobFields } from './JobFields';

const NEW_EMPLOYEE = { name: '', email: '', roleId: '', employeeCode: '', departmentId: '', designationId: '', branchId: '', shiftId: '', managerId: '', employmentType: 'full_time', joiningDate: '' };

function InviteDialog({ options, onClose }) {
  const qc = useQueryClient();
  const form = useZodForm(inviteEmployeeSchema, { defaultValues: NEW_EMPLOYEE });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await employeesApi.invite(values);
      toast.success(`Invitation sent to ${values.email}`);
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['employee-options'] });
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Invite an employee"
      description="They get an email with a link to set their password."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="invite-form" loading={form.formState.isSubmitting}>
            Send invite
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field form={form} name="name" label="Full name" autoFocus />
        <Field form={form} name="email" label="Email" type="email" />
        <JobFields form={form} options={options} />
      </form>
    </Dialog>
  );
}

const NO_FILTERS = { search: '', status: '', departmentId: '', branchId: '', roleId: '' };


function EmployeeList({ options }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const set = (key) => (value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const params = { page, limit: 25, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const filtered = Object.values(filters).some(Boolean);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['employees', params], queryFn: () => employeesApi.list(params), placeholderData: keepPreviousData });

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap">
        <div className="lg:w-72">
          <SearchInput value={filters.search} onChange={set('search')} label="Search employees" placeholder="Search name, email or code" />
        </div>
        <Select aria-label="Status" value={filters.status} onChange={(e) => set('status')(e.target.value)}>
          <StatusOptions />
        </Select>
        <FilterSelect label="Department" all="All departments" items={options?.departments} value={filters.departmentId} onChange={set('departmentId')} />
        <FilterSelect label="Branch" all="All branches" items={options?.branches} value={filters.branchId} onChange={set('branchId')} />
        <FilterSelect label="Role" all="All roles" items={options?.roles} value={filters.roleId} onChange={set('roleId')} />
        <ExportButton path="/users/export" params={params} name="employees.csv" />
      </div>
      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <EmptyState title="Could not load employees" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={Users} title={filtered ? 'No matches' : 'No employees yet'} description={filtered ? 'Try different filters.' : 'Invite your team to get started.'} />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="hidden px-4 py-3 font-medium sm:table-cell">Code</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Department</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="hidden px-4 py-3 font-medium lg:table-cell">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((u) => (
                  <tr key={u.id}>
                    <td className="max-w-56 px-4 py-3 sm:max-w-xs">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} src={u.avatarUrl} />
                        <div className="min-w-0">
                          <Link to={u.id} className="block truncate font-medium hover:text-primary hover:underline">
                            {u.name}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">{u.employeeCode || '-'}</td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      {u.department || '-'}
                      {u.designation && <span className="block text-xs text-muted-foreground">{u.designation}</span>}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">{u.roleName || '-'}</td>
                    <td className="px-4 py-3">
                      <UserStatusBadge status={u.status} />
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground lg:table-cell">{u.joiningDate ? formatDay(u.joiningDate) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager meta={data.meta} onPage={setPage} noun={data.meta.total === 1 ? 'person' : 'people'} />
        </Card>
      )}
    </>
  );
}

const PEOPLE = { label: 'Employees', render: (i) => i.employees };
const nameOnly = (form) => <Field form={form} name="name" label="Name" wide autoFocus />;

export default function EmployeesPage() {
  const [tab, setTab] = useState('employees');
  const [inviting, setInviting] = useState(false);
  const { data } = useQuery({ queryKey: ['employee-options'], queryFn: employeesApi.options });
  const options = data?.data;

  return (
    <>
      <PageHeader
        title="Employees"
        description="Your team, and how the firm is organised."
        actions={
          <Can permission="users.invite">
            <Button onClick={() => setInviting(true)} disabled={!options}>
              <MailPlus /> Invite employee
            </Button>
          </Can>
        }
      />
      <Tabs
        idBase="people"
        value={tab}
        onChange={setTab}
        className="mb-6"
        tabs={[
          { value: 'employees', label: 'Employees' },
          { value: 'department', label: 'Departments' },
          { value: 'designation', label: 'Designations' },
          { value: 'branch', label: 'Branches' },
        ]}
      />
      <TabPanel idBase="people" value="employees" current={tab}>
        <EmployeeList options={options} />
      </TabPanel>
      <TabPanel idBase="people" value="department" current={tab}>
        <ListManager kind="department" description="The teams in your firm, such as Audit or GST." columns={[PEOPLE]} fields={nameOnly} defaults={{ name: '' }} emptyText="Add one, then choose it on each employee's page." />
      </TabPanel>
      <TabPanel idBase="people" value="designation" current={tab}>
        <ListManager kind="designation" description="Job titles, printed on letters and payslips." columns={[PEOPLE]} fields={nameOnly} defaults={{ name: '' }} emptyText="Add one, then choose it on each employee's page." />
      </TabPanel>
      <TabPanel idBase="people" value="branch" current={tab}>
        <ListManager
          kind="branch"
          description="Your offices. The position is only needed if people must be at the office to clock in."
          columns={[{ label: 'Address', render: (b) => b.address || '-' }, { label: 'Position', render: (b) => (b.latitude == null ? 'Not set' : `Within ${b.radiusM} m`) }, PEOPLE]}
          defaults={{ name: '', address: '', latitude: '', longitude: '', radiusM: 200 }}
          emptyText="Add your offices if you have more than one."
          fields={(form) => (
            <>
              <Field form={form} name="name" label="Name" wide autoFocus />
              <Field form={form} name="address" label="Address" wide />
              <Field form={form} name="latitude" label="Latitude" type="number" step="any" hint="In Google Maps, right-click the office to copy it." />
              <Field form={form} name="longitude" label="Longitude" type="number" step="any" />
              <Field form={form} name="radiusM" label="Allowed distance (metres)" type="number" min={30} />
            </>
          )}
        />
      </TabPanel>
      {inviting && options && <InviteDialog options={options} onClose={() => setInviting(false)} />}
    </>
  );
}
