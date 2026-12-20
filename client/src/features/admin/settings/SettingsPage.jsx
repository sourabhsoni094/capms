import { lazy, Suspense, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CURRENCIES, DATE_FORMATS, formatDateIn, INDIAN_STATES, testEmailSchema, TIMEZONES } from '@capms/shared';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { errorMessage } from '@/lib/api';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';
import { settingsApi } from './api';
import { BrandingTab } from './BrandingTab';
import { SecretField, SectionForm } from './SectionForm';
import { StorageTab } from './StorageTab';

// The text editor is large, so it loads only when this tab is opened.
const LettersTab = lazy(() => import('./LettersTab'));

const TABS = [
  { value: 'general', label: 'General' },
  { value: 'company', label: 'Company details' },
  { value: 'branding', label: 'Branding' },
  { value: 'letters', label: 'Letters' },
  { value: 'email', label: 'Email' },
  { value: 'payments', label: 'Payments' },
  { value: 'storage', label: 'File storage' },
  { value: 'maintenance', label: 'Maintenance' },
];

function TestEmail({ disabled }) {
  const email = useAuthStore((s) => s.user?.email);
  const form = useZodForm(testEmailSchema, { defaultValues: { to: email || '' } });
  const onSubmit = form.handleSubmit(async ({ to }) => {
    try {
      toast.success((await settingsApi.testEmail(to)).message);
    } catch (err) {
      toast.error(errorMessage(err), { duration: 10_000 });
    }
  });
  return (
    <form onSubmit={onSubmit} className="mt-6 border-t pt-4" noValidate>
      <FormField id="to" label="Send a test email to" error={form.formState.errors.to?.message} hint={disabled ? 'Save your changes first.' : 'Uses the saved settings.'}>
        <div className="flex gap-2">
          <Input {...fieldProps(form, 'to')} type="email" />
          <Button type="submit" variant="outline" loading={form.formState.isSubmitting} disabled={disabled}>
            <Send /> Send test
          </Button>
        </div>
      </FormField>
    </form>
  );
}

function PaymentFields({ form, values, mockAllowed }) {
  const razorpay = form.watch('provider') === 'razorpay';
  const mode = (form.watch('keyId') || '').match(/^rzp_(test|live)_/)?.[1];
  return (
    <>
      <SelectField
        form={form}
        name="provider"
        label="Payment gateway"
        options={[...(mockAllowed || values.provider === 'mock' ? [['mock', 'Test gateway (no real money)']] : []), ['razorpay', 'Razorpay']]}
      />
      <div className="hidden sm:block" />
      {razorpay && (
        <>
          <Field form={form} name="keyId" label="Key ID" placeholder="rzp_test_..." autoComplete="off" />
          <SecretField form={form} name="keySecret" label="Key secret" isSet={values.keySecretSet} />
          <div className="space-y-2 text-sm sm:col-span-2">
            {mode && <Badge variant={mode === 'live' ? 'warning' : 'secondary'}>{mode === 'live' ? 'Live keys: real money' : 'Test keys'}</Badge>}
            <p className="text-muted-foreground">
              In the Razorpay dashboard, add a webhook for <code>payment.captured</code> to{' '}
              <code className="break-all">{`https://<your API address>/api/v1/webhooks/razorpay`}</code> and paste its secret here.
            </p>
          </div>
          <SecretField
            form={form}
            name="webhookSecret"
            label="Webhook secret"
            isSet={values.webhookSecretSet}
            hint="Without it, a payment is missed if the customer closes the page too early."
          />
          <div className="hidden sm:block" />
        </>
      )}
      <Field form={form} name="gstRate" label="GST on plans (%)" type="number" step="0.01" min={0} hint="Plan prices do not include GST." />
      <Field form={form} name="graceDays" label="Grace period (days)" type="number" min={0} hint="How long firms keep access after their plan ends." />
    </>
  );
}

export default function SettingsPage() {
  const [tab, setTab] = useState('general');
  const confirm = useConfirm();
  const letterDirty = useRef(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['admin-settings'], queryFn: settingsApi.get });

  if (isLoading) return <Skeleton className="h-[500px]" />;
  if (isError) return <EmptyState title="Could not load settings" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { sections, mockAllowed, storedFiles } = data.data;

  const changeTab = (next) => {
    if (!letterDirty.current) setTab(next);
    else confirm({ title: 'Leave without saving?', description: 'Your changes to this letter will be lost.', confirmLabel: 'Leave', destructive: true, onConfirm: () => setTab(next) });
  };

  /** Turning maintenance on locks every firm out, so ask first. Resolves false if dismissed. */
  const confirmMaintenance = (body) =>
    !body.enabled || sections.maintenance.values.enabled
      ? true
      : new Promise((resolve) => {
          confirm({
            title: 'Turn on maintenance mode?',
            description: 'Everyone at every firm is locked out until you turn it off. Platform staff can still sign in.',
            confirmLabel: 'Turn on',
            destructive: true,
            onConfirm: () => resolve(true),
            onCancel: () => resolve(false),
          });
        });

  return (
    <>
      <PageHeader title="System Settings" description="Platform-wide settings. Changes apply within a few seconds." />
      <Tabs idBase="settings" value={tab} onChange={changeTab} tabs={TABS} className="mb-6" />

      <TabPanel idBase="settings" value="general" current={tab}>
        <SectionForm section="general" title="General" description="The app name shows in the sidebar, sign-in page, emails and receipts." data={sections.general}>
          {(form) => (
            <>
              <Field form={form} name="appName" label="App name" />
              <SelectField form={form} name="currency" label="Default currency" hint="For new plans." options={CURRENCIES.map((c) => [c, c])} />
              <Field form={form} name="supportEmail" label="Support email" type="email" hint="Shown on the sign-in page and receipts." />
              <Field form={form} name="supportPhone" label="Support phone" type="tel" hint="Shown on the sign-in page." />
              <SelectField form={form} name="timezone" label="Timezone" options={TIMEZONES.map((t) => [t, t.replace('_', ' ')])} />
              <SelectField form={form} name="dateFormat" label="Date format" options={DATE_FORMATS.map((f) => [f, formatDateIn(new Date(), { dateFormat: f })])} />
            </>
          )}
        </SectionForm>
      </TabPanel>

      <TabPanel idBase="settings" value="company" current={tab}>
        <SectionForm
          section="company"
          title="Company details"
          description="Printed on the receipts firms get for their plan. Receipts already issued keep their original details."
          data={sections.company}
        >
          {(form) => (
            <>
              <Field form={form} name="legalName" label="Legal name" />
              <SelectField form={form} name="state" label="State" hint="Firms in this state pay CGST + SGST; others pay IGST." options={INDIAN_STATES.map((s) => [s, s])} />
              <Field form={form} name="address" label="Address" wide>
                <Textarea {...fieldProps(form, 'address')} rows={2} />
              </Field>
              <Field form={form} name="gstin" label="GSTIN" className="uppercase" />
              <Field form={form} name="pan" label="PAN" className="uppercase" hint="Printed when there is no GSTIN." />
              <Field form={form} name="receiptPrefix" label="Receipt number prefix" className="uppercase" hint="Applies to new receipts." />
            </>
          )}
        </SectionForm>
      </TabPanel>

      <TabPanel idBase="settings" value="branding" current={tab}>
        <BrandingTab data={sections.branding} />
      </TabPanel>

      <TabPanel idBase="settings" value="letters" current={tab}>
        <Suspense fallback={<Skeleton className="h-[500px]" />}>
          <LettersTab dirtyRef={letterDirty} />
        </Suspense>
      </TabPanel>

      <TabPanel idBase="settings" value="storage" current={tab}>
        <StorageTab data={sections.storage} storedFiles={storedFiles} />
      </TabPanel>

      <TabPanel idBase="settings" value="email" current={tab}>
        <SectionForm
          section="email"
          title="Email (SMTP)"
          description="Used for invites, password resets, sign-in codes and reminders. With no server set, emails are not sent."
          data={sections.email}
          footer={(form) => <TestEmail disabled={form.formState.isDirty} />}
        >
          {(form, values) => (
            <>
              <Field form={form} name="host" label="SMTP server" placeholder="smtp.gmail.com" />
              <Field form={form} name="port" label="Port" type="number" hint="Usually 587, or 465 with SSL." />
              <Field form={form} name="user" label="Username" autoComplete="off" />
              <SecretField form={form} name="pass" label="Password" isSet={values.passSet} />
              <SwitchField form={form} name="secure" label="Connect with SSL (port 465)" />
              <Field form={form} name="fromName" label="Sender name" />
              <Field form={form} name="fromEmail" label="Sender email" type="email" />
            </>
          )}
        </SectionForm>
      </TabPanel>

      <TabPanel idBase="settings" value="payments" current={tab}>
        <SectionForm section="payments" title="Payments" description="How firms pay for their plan." data={sections.payments}>
          {(form, values) => <PaymentFields form={form} values={values} mockAllowed={mockAllowed} />}
        </SectionForm>
      </TabPanel>

      <TabPanel idBase="settings" value="maintenance" current={tab}>
        <SectionForm
          section="maintenance"
          title="Maintenance mode"
          description="Locks firms out while you work on the platform. They stay signed in and carry on when you turn it off."
          data={sections.maintenance}
          beforeSave={confirmMaintenance}
        >
          {(form) => (
            <>
              <SwitchField form={form} name="enabled" label="Maintenance mode is on" />
              <Field form={form} name="message" label="Message to users" wide>
                <Textarea {...fieldProps(form, 'message')} rows={2} maxLength={300} />
              </Field>
            </>
          )}
        </SectionForm>
      </TabPanel>
      {confirm.dialog}
    </>
  );
}
