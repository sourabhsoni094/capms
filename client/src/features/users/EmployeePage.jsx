import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EMPLOYEE_DOC_KINDS, employeeSchema, EMPLOYMENT_TYPES, GENDERS, LETTER_TEAM_PERMISSIONS } from '@capms/shared';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { DocumentsCard } from '@/components/documents/DocumentsCard';
import { FormCard } from '@/components/forms/FormCard';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, SelectField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { UserStatusBadge } from '@/components/ui/list-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { fieldProps } from '@/features/auth/useZodForm';
import { errorMessage } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/utils';
import { TeamLetters, useLettersPath } from '@/features/letters/LetterList';
import { useAuthStore } from '@/stores/auth';
import { SalaryForm } from './SalaryCard';
import { employeesApi } from './api';
import { JobFields } from './JobFields';

const filled = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ?? '']));
const profileValues = ({ name, email, phone, roleId, job, personal }) => ({ ...filled({ name, email, phone, roleId, ...job, ...personal }), employmentType: job.employmentType || 'full_time' });

function Facts({ items }) {
  return (
    <Card className="max-w-3xl">
      <CardContent className="pt-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {items.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words font-medium">{value || '-'}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

const Heading = ({ children }) => <h3 className="pt-2 text-sm font-semibold sm:col-span-2">{children}</h3>;

function ProfileTab({ employee, save }) {
  const me = useAuthStore((s) => s.user);
  const { data, isError, refetch } = useQuery({ queryKey: ['employee-options'], queryFn: employeesApi.options, enabled: employee.canEdit });
  if (!employee.canEdit) {
    const e = employee;
    return (
      <Facts
        items={[
          ['Email', e.email],
          ['Phone', e.phone],
          ['Role', e.roleName],
          ['Employee code', e.employeeCode],
          ['Department', e.department],
          ['Designation', e.designation],
          ['Branch', e.branch],
          ['Reports to', e.manager],
          ['Employment type', EMPLOYMENT_TYPES[e.job.employmentType]],
          ['Joined', e.joiningDate && formatDay(e.joiningDate)],
        ]}
      />
    );
  }
  if (isError) return <EmptyState title="Could not load the form" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  if (!data) return <Skeleton className="h-96" />;
  return (
    <FormCard title="Profile" schema={employeeSchema} values={profileValues(employee)} save={save} valuesFrom={profileValues}>
      {(form) => (
        <>
          <Field form={form} name="name" label="Full name" />
          <Field form={form} name="phone" label="Phone" type="tel" />
          <Field
            form={form}
            name="email"
            label="Sign-in email"
            type="email"
            readOnly={employee.status !== 'invited'}
            hint={employee.status === 'invited' ? 'Changing it sends a new invite.' : 'Fixed once the invite is accepted.'}
          />
          <div className="hidden sm:block" />
          <Heading>Work</Heading>
          <JobFields form={form} options={data.data} showRole={employee.role === 'employee' && employee.id !== me.id} selfId={employee.id} />
          <Field form={form} name="leavingDate" label="Leaving date" type="date" hint="Deactivate them too, to end their access." />
          <Heading>Personal</Heading>
          <Field form={form} name="dob" label="Date of birth" type="date" />
          <SelectField form={form} name="gender" label="Gender" options={[['', 'Not given'], ...Object.entries(GENDERS)]} />
          <Field form={form} name="personalEmail" label="Personal email" type="email" />
          <Field form={form} name="pan" label="PAN" className="uppercase" />
          <Field form={form} name="address" label="Address" wide>
            <Textarea {...fieldProps(form, 'address')} rows={2} maxLength={300} />
          </Field>
          <Field form={form} name="emergencyName" label="Emergency contact" />
          <Field form={form} name="emergencyPhone" label="Emergency phone" type="tel" />
        </>
      )}
    </FormCard>
  );
}

function PayTab({ employee, save }) {
  const { pay } = employee;
  if (!employee.canEditPay) {
    return (
      <Facts
        items={[
          ['Annual CTC', pay.annualCtc != null && formatMoney(pay.annualCtc)],
          ['Account holder', pay.accountName],
          ['Account number', pay.accountNumber],
          ['IFSC', pay.ifsc],
          ['Bank', pay.bankName],
        ]}
      />
    );
  }
  return <SalaryForm employee={employee} save={save} />;
}

export default function EmployeePage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const me = useAuthStore((s) => s.user);
  const lettersPath = useLettersPath();
  const { canAny, hasModule } = usePermission();
  const letters = hasModule('letters') && canAny(LETTER_TEAM_PERMISSIONS);
  const [tab, setTab] = useState('profile');
  const [sending, setSending] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['employee', id], queryFn: () => employeesApi.get(id), retry: false });

  const back = (
    <Link to=".." relative="path" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> Employees
    </Link>
  );
  if (isLoading) return <Skeleton className="h-96" />;
  if (isError) {
    return (
      <>
        {back}
        <EmptyState title="Could not open this employee" description="They may have been removed." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      </>
    );
  }
  const employee = data.data;

  const stored = (res) => {
    qc.setQueryData(['employee', id], res);
    qc.invalidateQueries({ queryKey: ['employees'] });
    qc.invalidateQueries({ queryKey: ['employee-options'] });
    return res;
  };
  const changed = (res) => {
    stored(res);
    toast.success(res.message);
  };
  const setStatus = async (status) => {
    try {
      changed(await employeesApi.setStatus(id, status));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const onDeactivate = () =>
    confirm({
      title: `Deactivate ${employee.name}?`,
      description: 'They are signed out at once and cannot sign in. Their records are kept and their seat is freed.',
      confirmLabel: 'Deactivate',
      destructive: true,
      onConfirm: () => setStatus('inactive'),
    });
  const onResend = async () => {
    setSending(true);
    try {
      await employeesApi.resendInvite(id);
      toast.success(`Invitation sent to ${employee.email}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const manageable = employee.canEdit && employee.id !== me.id;
  return (
    <>
      {back}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={employee.name} src={employee.avatarUrl} />
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
              {employee.name} <UserStatusBadge status={employee.status} />
            </h1>
            <p className="text-sm text-muted-foreground">{[employee.employeeCode, employee.designation, employee.department, employee.roleName].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {employee.status === 'invited' && (
            <Can permission="users.invite">
              <Button variant="outline" onClick={onResend} loading={sending}>
                Resend invite
              </Button>
            </Can>
          )}
          {manageable &&
            (employee.status === 'inactive' ? (
              <Button onClick={() => setStatus('active')}>Activate</Button>
            ) : (
              <Button variant="outline" onClick={onDeactivate}>
                Deactivate
              </Button>
            ))}
        </div>
      </div>
      <Tabs
        idBase="employee"
        value={tab}
        onChange={setTab}
        className="mb-6"
        tabs={[{ value: 'profile', label: 'Profile' }, ...(employee.pay ? [{ value: 'pay', label: 'Pay' }] : []), ...(employee.documents ? [{ value: 'documents', label: 'Documents', count: employee.documents.length || undefined }] : []), ...(letters ? [{ value: 'letters', label: 'Letters' }] : [])]}
      />
      <TabPanel idBase="employee" value="profile" current={tab}>
        <ProfileTab employee={employee} save={(body) => employeesApi.update(id, body).then(stored)} />
      </TabPanel>
      {employee.pay && (
        <TabPanel idBase="employee" value="pay" current={tab}>
          <PayTab employee={employee} save={(body) => employeesApi.updatePay(id, body).then(stored)} />
        </TabPanel>
      )}
      {employee.documents && (
        <TabPanel idBase="employee" value="documents" current={tab}>
          <DocumentsCard
            documents={employee.documents}
            kinds={EMPLOYEE_DOC_KINDS}
            description="Seen only by people who can edit employees."
            canEdit={employee.canEdit}
            onChange={changed}
            api={{ add: (body) => employeesApi.addDocument(id, body), open: (doc) => employeesApi.openDocument(id, doc), remove: (doc) => employeesApi.removeDocument(id, doc) }}
          />
        </TabPanel>
      )}
      {letters && (
        <TabPanel idBase="employee" value="letters" current={tab} className="space-y-4">
          {!employee.isOwner && (
            <Can permission="letters.generate">
              <Button asChild variant="outline">
                <Link to={`${lettersPath}/new?employee=${id}`}>New letter</Link>
              </Button>
            </Can>
          )}
          <TeamLetters userId={id} />
        </TabPanel>
      )}
      {confirm.dialog}
    </>
  );
}
