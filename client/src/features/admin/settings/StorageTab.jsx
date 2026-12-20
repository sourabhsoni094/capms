import { useState } from 'react';
import { PlugZap } from 'lucide-react';
import { toast } from 'sonner';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api';
import { settingsApi } from './api';
import { SecretField, SectionForm } from './SectionForm';

function TestStorage({ disabled }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      toast.success((await settingsApi.testStorage()).message);
    } catch (err) {
      toast.error(errorMessage(err), { duration: 10_000 });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-4">
      <Button type="button" variant="outline" onClick={run} loading={busy} disabled={disabled}>
        <PlugZap /> Test storage
      </Button>
      <p className="text-xs text-muted-foreground">{disabled ? 'Save your changes first.' : 'Saves, reads and deletes a small file using the saved settings.'}</p>
    </div>
  );
}

function StorageFields({ form, values, storedFiles }) {
  const [driver, endpoint, bucket] = form.watch(['driver', 'endpoint', 'bucket']);
  const s3 = driver === 's3';
  const moved = driver !== values.driver || (s3 && (endpoint !== values.endpoint || bucket !== values.bucket));
  return (
    <>
      <SelectField form={form} name="driver" label="Keep files on" options={[['local', 'This server'], ['s3', 'S3-compatible storage']]} />
      <div className="hidden sm:block" />
      {s3 ? (
        <>
          <Field form={form} name="endpoint" label="Address" placeholder="https://..." hint="Leave blank for AWS S3. Cloudflare R2 and MinIO give you one." />
          <Field form={form} name="region" label="Region" hint="For R2, use auto." />
          <Field form={form} name="bucket" label="Bucket" hint="Keep it private. The app makes short-lived download links." />
          <div className="hidden sm:block" />
          <Field form={form} name="accessKeyId" label="Access key ID" autoComplete="off" />
          <SecretField form={form} name="secretAccessKey" label="Secret access key" isSet={values.secretAccessKeySet} />
          <SwitchField form={form} name="forcePathStyle" label="Put the bucket name in the path (needed for MinIO)" />
        </>
      ) : (
        <p className="text-sm text-muted-foreground sm:col-span-2">
          Files go in the upload folder on the server. Back it up with your database. If you run more than one server, or your host wipes the disk on each deploy, use S3-compatible storage instead.
        </p>
      )}
      {moved && storedFiles > 0 && (
        <div className="space-y-3 sm:col-span-2">
          <Alert variant="warning" title="Files already uploaded are not moved for you">
            Copy everything to the new location with the same folder names first, or logos and other files will stop showing.
          </Alert>
          <SwitchField form={form} name="filesMoved" label="I have copied the files" />
          {form.formState.errors.filesMoved && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {form.formState.errors.filesMoved.message}
            </p>
          )}
        </div>
      )}
    </>
  );
}

export function StorageTab({ data, storedFiles }) {
  return (
    <SectionForm section="storage" title="File storage" description="Where logos and uploaded documents are kept." data={data} footer={(form) => <TestStorage disabled={form.formState.isDirty} />}>
      {(form, values) => <StorageFields form={form} values={values} storedFiles={storedFiles} />}
    </SectionForm>
  );
}
