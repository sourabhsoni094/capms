import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CLIENT_DOC_KINDS, CLIENT_TYPES, clientSchema, FEE_CYCLES, INDIAN_STATES, SERVICE_SUGGESTIONS } from '@capms/shared';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { DocumentsCard } from '@/components/documents/DocumentsCard';
import { FormCard } from '@/components/forms/FormCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Field, SelectField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { fieldProps } from '@/features/auth/useZodForm';
import { errorMessage } from '@/lib/api';
import { clientsApi } from './api';

const NEW_CLIENT = {
  name: '', code: '', type: 'private_limited', pan: '', gstin: '', tan: '', cin: '', email: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '',
  partnerId: '', managerId: '', contacts: [], services: [], notes: '',
};
const valuesOf = (c) => Object.fromEntries(Object.entries(NEW_CLIENT).map(([k, empty]) => [k, c[k] ?? empty]));
const Heading = ({ children }) => <h3 className="pt-2 text-sm font-semibold sm:col-span-2">{children}</h3>;

/** Rows of a list inside the form. `fields(name)` renders one row, where name('x') is the field's path. */
function Rows({ form, name, title, blank, addLabel, itemLabel, fields }) {
  const list = useFieldArray({ control: form.control, name });
  return (
    <div className="space-y-3 sm:col-span-2">
      <Heading>{title}</Heading>
      {list.fields.map((row, i) => (
        <div key={row.id} className="flex items-start gap-2 rounded-md border p-3">
          <div className="grid flex-1 gap-3 sm:grid-cols-2">{fields((f) => `${name}.${i}.${f}`)}</div>
          <Button type="button" variant="ghost" size="icon" onClick={() => list.remove(i)} aria-label={`Remove ${itemLabel} ${i + 1}`}>
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => list.append(blank)}>
        <Plus /> {addLabel}
      </Button>
    </div>
  );
}

function ClientForm({ client, options, save, readOnly }) {
  const people = [['', 'Nobody'], ...options.people.map((p) => [p.id, p.name])];
  return (
    <FormCard title="Details" schema={clientSchema} values={client ? valuesOf(client) : NEW_CLIENT} valuesFrom={valuesOf} save={save} readOnly={readOnly}>
      {(form) => (
        <>
          <Field form={form} name="name" label="Client name" autoFocus={!client} />
          <SelectField form={form} name="type" label="Type" options={Object.entries(CLIENT_TYPES)} />
          <Field form={form} name="code" label="Code" hint="Leave empty to number it automatically." className="uppercase" />
          <Field form={form} name="pan" label="PAN" className="uppercase" />
          <Field form={form} name="gstin" label="GSTIN" className="uppercase" />
          <Field form={form} name="tan" label="TAN" className="uppercase" />
          <Field form={form} name="cin" label="CIN / LLPIN" className="uppercase" />
          <div className="hidden sm:block" />
          <Field form={form} name="email" label="Email" type="email" hint="Invoices are sent here." />
          <Field form={form} name="phone" label="Phone" type="tel" />
          <Heading>Address</Heading>
          <Field form={form} name="line1" label="Address line 1" />
          <Field form={form} name="line2" label="Address line 2" />
          <Field form={form} name="city" label="City" />
          <SelectField form={form} name="state" label="State" hint="Decides between CGST + SGST and IGST." options={[['', 'Choose a state'], ...INDIAN_STATES.map((s) => [s, s])]} />
          <Field form={form} name="pincode" label="PIN code" inputMode="numeric" />
          <Heading>Who looks after them</Heading>
          <SelectField form={form} name="partnerId" label="Partner" options={people} />
          <SelectField form={form} name="managerId" label="Manager" options={people} />
          <Rows
            form={form}
            name="contacts"
            title="Contact people"
            addLabel="Add contact"
            itemLabel="contact"
            blank={{ name: '', designation: '', email: '', phone: '' }}
            fields={(name) => (
              <>
                <Field form={form} name={name('name')} label="Contact name" />
                <Field form={form} name={name('designation')} label="Designation" />
                <Field form={form} name={name('email')} label="Contact email" type="email" />
                <Field form={form} name={name('phone')} label="Contact phone" type="tel" />
              </>
            )}
          />
          <Rows
            form={form}
            name="services"
            title="Services and fees"
            addLabel="Add service"
            itemLabel="service"
            blank={{ name: '', fee: '', cycle: 'monthly' }}
            fields={(name) => (
              <>
                <Field form={form} name={name('name')} label="Service" list="service-names" wide />
                <Field form={form} name={name('fee')} label="Fee before GST (₹)" type="number" min={0} step="any" />
                <SelectField form={form} name={name('cycle')} label="Charged" options={Object.entries(FEE_CYCLES)} />
              </>
            )}
          />
          <datalist id="service-names">
            {SERVICE_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <Field form={form} name="notes" label="Notes" wide>
            <Textarea {...fieldProps(form, 'notes')} rows={4} maxLength={3000} />
          </Field>
        </>
      )}
    </FormCard>
  );
}

const Back = () => (
  <Link to=".." relative="path" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
    <ArrowLeft className="size-4" aria-hidden /> Clients
  </Link>
);

export function NewClientPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const options = useQuery({ queryKey: ['client-options'], queryFn: clientsApi.options });
  const save = async (body) => {
    const res = await clientsApi.create(body);
    qc.invalidateQueries({ queryKey: ['clients'] });
    navigate(`../${res.data.id}`, { relative: 'path', replace: true });
    return res;
  };
  return (
    <>
      <Back />
      <PageHeader title="New client" />
      <QueryState query={options} what="the form">
        {({ data }) => <ClientForm options={data} save={save} />}
      </QueryState>
    </>
  );
}

export function ClientPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { can } = usePermission();
  const [tab, setTab] = useState('details');
  const client = useQuery({ queryKey: ['client', id], queryFn: () => clientsApi.get(id), retry: false });
  const options = useQuery({ queryKey: ['client-options'], queryFn: clientsApi.options });
  const stored = (res) => {
    qc.setQueryData(['client', id], res);
    qc.invalidateQueries({ queryKey: ['clients'] });
    return res;
  };
  const changed = (res) => {
    stored(res);
    toast.success(res.message);
  };
  const setStatus = (status) => clientsApi.setStatus(id, status).then(changed, (err) => toast.error(errorMessage(err)));
  const onDelete = (c) =>
    confirm({
      title: `Delete ${c.name}?`,
      description: 'Their details and documents are removed for good. To keep the records, deactivate them instead.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          toast.success((await clientsApi.remove(id)).message);
          qc.invalidateQueries({ queryKey: ['clients'] });
          navigate('..', { relative: 'path', replace: true });
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <>
      <Back />
      <QueryState query={client} what="this client" className="h-96">
        {({ data: c }) => (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                  {c.name} {c.status === 'inactive' && <Badge variant="secondary">Inactive</Badge>}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {c.code}, {CLIENT_TYPES[c.type]}
                </p>
              </div>
              <div className="flex gap-2">
                <Can permission="clients.edit">
                  <Button variant="outline" onClick={() => setStatus(c.status === 'active' ? 'inactive' : 'active')}>
                    {c.status === 'active' ? 'Deactivate' : 'Activate'}
                  </Button>
                </Can>
                <Can permission="clients.delete">
                  <Button variant="outline" onClick={() => onDelete(c)}>
                    Delete
                  </Button>
                </Can>
              </div>
            </div>
            <Tabs idBase="client" value={tab} onChange={setTab} className="mb-6" tabs={[{ value: 'details', label: 'Details' }, { value: 'documents', label: 'Documents', count: c.documents.length || undefined }]} />
            <TabPanel idBase="client" value="details" current={tab}>
              <QueryState query={options} what="the form" className="h-96">
                {({ data }) => <ClientForm key={c.id} client={c} options={data} readOnly={!can('clients.edit')} save={(body) => clientsApi.update(id, body).then(stored)} />}
              </QueryState>
            </TabPanel>
            <TabPanel idBase="client" value="documents" current={tab}>
              <DocumentsCard
                documents={c.documents}
                kinds={CLIENT_DOC_KINDS}
                description="Seen by people who can see clients."
                canEdit={can('clients.edit')}
                canOpen
                onChange={changed}
                api={{ add: (body) => clientsApi.addDocument(id, body), open: (doc) => clientsApi.openDocument(id, doc), remove: (doc) => clientsApi.removeDocument(id, doc) }}
              />
            </TabPanel>
          </>
        )}
      </QueryState>
      {confirm.dialog}
    </>
  );
}
