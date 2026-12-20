import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LETTER_TYPES, letterSendSchema } from '@capms/shared';
import { ArrowLeft, Download, Mail, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { FormDialog } from '@/components/forms/FormDialog';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { SelectField } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { lettersApi, useLetterStore } from './api';
import { downloadLetter, useLettersPath } from './LetterList';
import { LetterText, Paper } from './LetterText';

function Letter({ letter }) {
  const navigate = useNavigate();
  const base = useLettersPath();
  const stored = useLetterStore();
  const confirm = useConfirm();
  const { canAny } = usePermission();
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const { emails } = letter; // only for people who handle letters
  const onDelete = () =>
    confirm({
      title: 'Delete this letter?',
      description: letter.sentAt ? `${letter.employee.name} will no longer see it here. The copy in their email stays.` : 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          toast.success(stored(await lettersApi.remove(letter.id)).message);
          navigate(base, { replace: true });
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });
  const status = letter.sentAt ? `sent on ${formatDate(letter.sentAt)} to ${letter.sentTo}` : 'not sent yet';
  return (
    <>
      <PageHeader
        title={letter.title}
        description={emails ? `${LETTER_TYPES[letter.type]} for ${letter.employee.name}, ${status}` : `Sent on ${formatDate(letter.sentAt)}`}
        actions={
          !editing && (
            <>
              <Button variant="outline" onClick={() => downloadLetter(letter.id)}>
                <Download /> PDF
              </Button>
              {!letter.sentAt && canAny(['letters.edit', 'letters.generate']) && (
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
              )}
              <Can permission="letters.delete">
                <Button variant="outline" onClick={onDelete}>
                  <Trash2 /> Delete
                </Button>
              </Can>
              {letter.employee.id && (
                <Can permission="letters.send">
                  <Button onClick={() => setSending(true)}>
                    <Mail /> {letter.sentAt ? 'Email again' : 'Email'}
                  </Button>
                </Can>
              )}
            </>
          )
        }
      />
      <div className="max-w-4xl">
        {editing ? (
          <LetterText
            initial={letter}
            submitLabel="Save"
            save={async (text) => {
              toast.success(stored(await lettersApi.update(letter.id, text)).message);
              setEditing(false);
            }}
            extra={
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            }
          />
        ) : (
          <Paper html={letter.body} />
        )}
      </div>
      {sending && (
        <FormDialog
          title="Email letter"
          description={letter.sentAt ? 'Sends the PDF once more.' : `${letter.employee.name} gets the PDF by email and sees it under My Letters. It cannot be changed after that.`}
          schema={letterSendSchema}
          values={{ to: 'signIn' }}
          save={(body) => lettersApi.send(letter.id, body)}
          onSaved={stored}
          onClose={() => setSending(false)}
          submitLabel="Send"
          size="sm"
        >
          {(form) => (
            <div className="sm:col-span-2">
              <SelectField form={form} name="to" label="To" options={[['signIn', emails.signIn], ...(emails.personal ? [['personal', `${emails.personal} (personal)`]] : [])]} />
            </div>
          )}
        </FormDialog>
      )}
      {confirm.dialog}
    </>
  );
}

export default function LetterPage() {
  const { id } = useParams();
  const base = useLettersPath();
  const query = useQuery({ queryKey: ['letters', 'one', id], queryFn: () => lettersApi.get(id), retry: false });
  return (
    <>
      <Link to={base} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Letters
      </Link>
      <QueryState query={query} what="the letter" className="h-96">
        {({ data }) => <Letter letter={data} />}
      </QueryState>
    </>
  );
}
