import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PAYMENT_MODES, stateTaxName, stateText } from '@capms/shared';
import { ArrowLeft, Download, Mail, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { RejectDialog } from '@/components/ui/reject-dialog';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { cn, formatDateTime, formatDay } from '@/lib/utils';
import { invoicesApi, useInvoiceStore } from './api';
import { CreditNoteDialog, EmailDialog, IssueDialog, PaymentDialog } from './dialogs';
import { InvoiceForm } from './InvoiceForm';
import { InvoiceBadge, money, Sums } from './parts';

const Back = () => (
  <Link to=".." relative="path" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
    <ArrowLeft className="size-4" aria-hidden /> Billing
  </Link>
);
const useDefaults = () => useQuery({ queryKey: ['invoices', 'defaults'], queryFn: invoicesApi.defaults });
const download = (path) => downloadFile(path, undefined, 'document.pdf').catch((err) => toast.error(errorMessage(err)));

export function NewInvoicePage() {
  const navigate = useNavigate();
  const stored = useInvoiceStore();
  const defaults = useDefaults();
  const save = async (body) => {
    const res = stored(await invoicesApi.create(body));
    navigate(`../${res.data.id}`, { relative: 'path', replace: true });
    return res;
  };
  return (
    <div className="max-w-4xl">
      <Back />
      <PageHeader title="New invoice" />
      <QueryState query={defaults} what="the form" className="h-96">
        {({ data }) => (
          <InvoiceForm defaults={data} save={save}>
            {(_submit, busy) => (
              <Button type="submit" loading={busy}>
                Save draft
              </Button>
            )}
          </InvoiceForm>
        )}
      </QueryState>
    </div>
  );
}

function Draft({ invoice, stored }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { can } = usePermission();
  const defaults = useDefaults();
  const [issuing, setIssuing] = useState(null);
  const onDelete = () =>
    confirm({
      title: 'Delete this draft?',
      description: 'Hours on it can be billed again.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          toast.success((await invoicesApi.remove(invoice.id)).message);
          navigate('..', { relative: 'path', replace: true });
          stored();
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });
  const editable = can('billing.edit');
  return (
    <div className="max-w-4xl">
      <PageHeader title="Draft invoice" description={`For ${invoice.client.name}. It has no number until it is issued.`} />
      <QueryState query={defaults} what="the form" className="h-96">
        {({ data }) => (
          <InvoiceForm invoice={invoice} defaults={data} readOnly={!editable} save={(body) => invoicesApi.update(invoice.id, body).then(stored)}>
            {(submit, busy) => (
              <div className="flex flex-wrap gap-2">
                {editable && (
                  <Button type="submit" variant="outline" loading={busy}>
                    Save draft
                  </Button>
                )}
                <Can permission="billing.send">
                  {/* Saved first, so what is issued is what is on the screen. */}
                  <Button type="button" disabled={busy} onClick={() => (editable ? submit(setIssuing) : setIssuing(invoice))}>
                    Issue invoice
                  </Button>
                </Can>
                <Button type="button" variant="outline" onClick={() => download(`/invoices/${invoice.id}/pdf`)}>
                  <Download /> Preview PDF
                </Button>
                {editable && (
                  <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
                    Delete draft
                  </Button>
                )}
              </div>
            )}
          </InvoiceForm>
        )}
      </QueryState>
      {issuing && <IssueDialog invoice={issuing} onSaved={stored} onClose={() => setIssuing(null)} />}
      {confirm.dialog}
    </div>
  );
}

const Party = ({ title, party }) => (
  <div className="text-sm">
    <p className="text-xs text-muted-foreground">{title}</p>
    <p className="font-medium">{party.name}</p>
    <p className="text-muted-foreground">{party.address}</p>
    {(party.gstin || party.pan) && <p className="text-muted-foreground">{party.gstin ? `GSTIN ${party.gstin}` : `PAN ${party.pan}`}</p>}
  </div>
);

function Issued({ invoice: inv, stored }) {
  const confirm = useConfirm();
  const { can } = usePermission();
  const [open, setOpen] = useState('');
  const close = () => setOpen('');
  const live = inv.status === 'issued';
  const touched = inv.paid || inv.tds || inv.credited;
  const leftToCredit = inv.total - inv.credited > 0;
  const onCancelPayment = (p) =>
    confirm({
      title: `Cancel ${p.number}?`,
      description: `${money(p.amount + p.tds)} will no longer count towards this invoice. The receipt stays on the list as cancelled.`,
      confirmLabel: 'Cancel it',
      destructive: true,
      onConfirm: () => invoicesApi.cancelPayment(inv.id, p.id).then(stored).then((res) => toast.success(res.message), (err) => toast.error(errorMessage(err))),
    });
  const taxName = stateTaxName(inv.placeOfSupply);
  const props = { invoice: inv, onSaved: stored, onClose: close };
  const history = [
    ...inv.payments.map((p) => ({
      key: p.id, date: p.date, cancelled: p.cancelled, title: `${p.kind === 'refund' ? 'Refund' : 'Payment'} ${p.number}`, amount: p.kind === 'refund' ? -p.amount : p.amount, pdf: `/invoices/${inv.id}/payments/${p.id}/pdf`,
      detail: [PAYMENT_MODES[p.mode], p.reference, p.tds && `TDS ${money(p.tds)}`, p.notes, p.cancelled && 'Cancelled'].filter(Boolean).join(', '),
      onCancel: live && !p.cancelled && can('billing.delete') ? () => onCancelPayment(p) : null,
    })),
    ...inv.creditNotes.map((n) => ({ key: n.id, date: n.date, title: `Credit note ${n.number}`, amount: n.total, detail: n.reason, pdf: `/invoices/${inv.id}/credit-notes/${n.id}/pdf` })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="max-w-4xl">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {inv.number} <InvoiceBadge state={inv.state} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {inv.client.name}, {formatDay(inv.date)}
            {inv.emailedAt && `. Emailed to ${inv.emailedTo} on ${formatDateTime(inv.emailedAt)}`}
          </p>
          {inv.cancelReason && <p className="text-sm text-muted-foreground">Cancelled: {inv.cancelReason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => download(`/invoices/${inv.id}/pdf`)}>
            <Download /> PDF
          </Button>
          {live && (
            <Can permission="billing.send">
              <Button variant="outline" onClick={() => setOpen('email')}>
                <Mail /> {inv.state === 'overdue' ? 'Remind' : 'Email'}
              </Button>
            </Can>
          )}
          {live && inv.balance !== 0 && (
            <Can permission="billing.record_payment">
              <Button onClick={() => setOpen('payment')}>
                <Plus /> {inv.balance < 0 ? 'Record refund' : 'Record payment'}
              </Button>
            </Can>
          )}
        </div>
      </div>
      <div className="space-y-6">
        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Party title="From" party={inv.billFrom} />
              <Party title="Billed to" party={inv.billTo} />
              <dl className="grid grid-cols-2 gap-1 self-start text-sm">
                <dt className="text-muted-foreground">Due</dt>
                <dd>{formatDay(inv.dueDate)}</dd>
                <dt className="text-muted-foreground">Place of supply</dt>
                <dd>{stateText(inv.placeOfSupply)}</dd>
              </dl>
            </div>
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 font-medium">Description</th>
                    <th className="hidden py-2 font-medium sm:table-cell">SAC</th>
                    <th className="py-2 pl-3 text-right font-medium">Qty</th>
                    <th className="hidden py-2 pl-3 text-right font-medium sm:table-cell">Rate</th>
                    <th className="py-2 pl-3 text-right font-medium">GST</th>
                    <th className="py-2 pl-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {inv.lines.map((l, i) => (
                    <tr key={i} className="align-top">
                      <td className="py-2">{l.description}</td>
                      <td className="hidden py-2 sm:table-cell">{l.sac}</td>
                      <td className="py-2 pl-3 text-right tabular-nums">{l.quantity}</td>
                      <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{money(l.rate)}</td>
                      <td className="py-2 pl-3 text-right tabular-nums">{l.gstRate}%</td>
                      <td className="py-2 pl-3 text-right tabular-nums">{money(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Sums
              rows={[
                ['Taxable value', inv.taxable],
                ...(inv.cgst ? [['CGST', inv.cgst], [taxName, inv.sgst]] : []),
                ...(inv.igst ? [['IGST', inv.igst]] : []),
                ...(inv.roundOff ? [['Round off', inv.roundOff]] : []),
                ['Total', inv.total, true],
                ...(inv.credited ? [['Credited', -inv.credited]] : []),
                ...(inv.paid ? [['Paid', -inv.paid]] : []),
                ...(inv.tds ? [['TDS deducted', -inv.tds]] : []),
                ...(touched ? [[inv.balance < 0 ? 'Owed back to the client' : 'Balance due', Math.abs(inv.balance), true]] : []),
              ]}
            />
          </CardContent>
        </Card>
        {history.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Payments and credit notes</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {history.map((h) => (
                  <li key={h.key} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className={cn('font-medium', h.cancelled && 'line-through')}>{h.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDay(h.date)}
                        {h.detail && `, ${h.detail}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="tabular-nums">{money(h.amount)}</span>
                      <Button variant="ghost" size="icon" onClick={() => download(h.pdf)} aria-label={`Download ${h.title}`}>
                        <Download />
                      </Button>
                      {h.onCancel && (
                        <Button variant="ghost" size="sm" onClick={h.onCancel} aria-label={`Cancel ${h.title}`}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
        {live && can('billing.delete') && (
          <div className="flex flex-wrap gap-2">
            {leftToCredit && (
              <Button variant="outline" onClick={() => setOpen('credit')}>
                Make credit note
              </Button>
            )}
            {!touched && (
              <Button variant="ghost" className="text-destructive" onClick={() => setOpen('cancel')}>
                Cancel invoice
              </Button>
            )}
          </div>
        )}
      </div>
      {open === 'payment' && <PaymentDialog {...props} />}
      {open === 'email' && <EmailDialog {...props} />}
      {open === 'credit' && <CreditNoteDialog {...props} />}
      {open === 'cancel' && (
        <RejectDialog
          title={`Cancel ${inv.number}?`}
          description="It keeps its number but nothing is owed on it. If the client has used it for GST, make a credit note instead."
          hint="Kept with the invoice."
          confirmLabel="Cancel invoice"
          onClose={close}
          onReject={async (reason) => {
            try {
              toast.success(stored(await invoicesApi.cancel(inv.id, reason)).message);
              close();
            } catch (err) {
              toast.error(errorMessage(err));
            }
          }}
        />
      )}
      {confirm.dialog}
    </div>
  );
}

export function InvoicePage() {
  const { id } = useParams();
  const stored = useInvoiceStore();
  const query = useQuery({ queryKey: ['invoices', 'one', id], queryFn: () => invoicesApi.get(id), retry: false });
  return (
    <>
      <Back />
      <QueryState query={query} what="this invoice" className="h-96">
        {({ data }) => (data.status === 'draft' ? <Draft key={data.id} invoice={data} stored={stored} /> : <Issued invoice={data} stored={stored} />)}
      </QueryState>
    </>
  );
}
