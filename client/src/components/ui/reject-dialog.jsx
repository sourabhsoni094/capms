import { useState } from 'react';
import { Button } from './button';
import { Dialog } from './dialog';
import { Textarea } from './form-controls';
import { FormField } from './form-field';

/** Asks for the reason a request is turned down. `onReject(reason)` may return a promise. */
export function RejectDialog({ title, description, hint = 'The employee sees this.', confirmLabel = 'Reject', onReject, onClose }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault();
    if (!note.trim()) return setError('Give a reason');
    setBusy(true);
    await onReject(note.trim());
    return setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reject-form" variant="destructive" loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id="reject-form" onSubmit={onSubmit} noValidate>
        <FormField id="note" label="Reason" error={error} hint={hint}>
          <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} aria-invalid={Boolean(error)} />
        </FormField>
      </form>
    </Dialog>
  );
}
