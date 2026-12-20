import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LETTER_TYPES } from '@capms/shared';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { lettersApi, useLetterStore } from './api';
import { useLettersPath } from './LetterList';
import { LetterText } from './LetterText';

export default function NewLetterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = useLettersPath();
  const stored = useLetterStore();
  const [userId, setUserId] = useState(params.get('employee') || '');
  const [type, setType] = useState('offer');
  const people = useQuery({ queryKey: ['letters', 'people'], queryFn: lettersApi.people });
  // Always read again: the employee's details may have been filled in since.
  const draft = useQuery({ queryKey: ['letters', 'draft', userId, type], queryFn: () => lettersApi.draft({ userId, type }), enabled: Boolean(userId), gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false });

  async function save(text) {
    const res = stored(await lettersApi.create({ userId, type, ...text }));
    toast.success(res.message);
    navigate(`${base}/${res.data.id}`, { replace: true });
  }
  return (
    <>
      <Link to={base} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Letters
      </Link>
      <PageHeader title="New letter" description="Filled in from the employee's details. Change anything before you save it." />
      <Card className="max-w-4xl">
        <CardContent className="space-y-6 pt-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="employee" label="Employee">
              <Select id="employee" value={userId} onChange={(e) => setUserId(e.target.value)}>
                <option value="">{people.isPending ? 'Loading…' : 'Choose an employee'}</option>
                {people.data?.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {[p.name, p.code && `(${p.code})`, p.left && '- inactive'].filter(Boolean).join(' ')}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="type" label="Letter">
              <Select id="type" value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(LETTER_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          {userId ? (
            <QueryState query={draft} what="the letter" className="h-96">
              {({ data }) => (
                <>
                  {data.missing.length > 0 && (
                    <Alert variant="warning">
                      Not known for this employee: {data.missing.map((m) => m.label.toLowerCase()).join(', ')}. Type over {data.missing.map((m) => `{${m.key}}`).join(', ')} below, or add it to their record first.
                    </Alert>
                  )}
                  <LetterText key={`${userId}-${type}`} initial={data} save={save} submitLabel="Save letter" />
                </>
              )}
            </QueryState>
          ) : (
            <EmptyState title="Choose an employee to start" />
          )}
        </CardContent>
      </Card>
    </>
  );
}
