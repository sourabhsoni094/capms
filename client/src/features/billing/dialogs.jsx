import { useState } from 'react';
import { creditNoteSchema, invoiceEmailSchema, invoicePaymentSchema, invoiceTotals, PAYMENT_MODES, roundMoney } from '@capms/shared';
import { toast } from 'sonner';
import { FormDialog } from '@/components/forms/FormDialog';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { fieldProps } from '@/features/auth/useZodForm';
import { formatMoney } from '@/lib/utils';
import { invoicesApi } from './api';
import { money } from './parts';

export function PaymentDialog({ invoice, ...props }) {
  const refund = invoice.balance < 0;
  const owed = Math.abs(invoice.balance);
  return (
    <FormDialog
      title={refund ? 'Record refund' : 'Record payment'}
      description={refund ? `${formatMoney(owed)} is owed back to the client.` : `${formatMoney(owed)} is still to be paid.`}
      schema={invoicePaymentSchema}
      values={{ kind: refund ? 'refund' : 'payment', date: invoice.today, amount: owed, tds: '', mode: 'bank', reference: '', notes: '' }}
      save={(body) => invoicesApi.addPayment(invoice.id, body)}
      submitLabel="Save"
      {...props}
    >
      {(form) => (
        <>
          <Field form={form} name="amount" label={refund ? 'Amount paid back (₹)' : 'Amount received (₹)'} type="number" min={0} step="any" autoFocus />
          {!refund && <Field form={form} name="tds" label="TDS deducted (₹)" type="number" min={0} step="any" hint="Tax the client kept back. It counts towards the invoice." />}
          <Field form={form} name="date" label="Date" type="date" min={invoice.date} max={invoice.today} />
          <SelectField form={form} name="mode" label="Paid by" options={Object.entries(PAYMENT_MODES)} />
          <Field form={form} name="reference" label="Reference" placeholder="UTR or cheque number" />
          <Field form={form} name="notes" label="Notes" />
        </>
      )}
    </FormDialog>
  );
}

export function CreditNoteDialog({ invoice, ...props }) {
  const credited = (i) => invoice.creditNotes.flatMap((n) => n.lines).filter((l) => l.index === i).reduce((n, l) => n + l.amount, 0);
  const left = invoice.lines.map((l, i) => roundMoney(l.amount - credited(i)));
  const hasHours = invoice.lines.some((l) => l.timeEntryIds.length);
  return (
    <FormDialog
      title="Credit note"
      description="Takes back some or all of the invoice. Enter the amount to take off each line, before GST."
      schema={creditNoteSchema}
      values={{ date: invoice.today, reason: '', amounts: left, releaseHours: false }}
      save={(body) => invoicesApi.addCreditNote(invoice.id, body)}
      submitLabel="Make credit note"
      size="lg"
      {...props}
    >
      {(form) => {
        const amounts = form.watch('amounts');
        const { total } = invoiceTotals(invoice.lines.map((l, i) => ({ gstRate: l.gstRate, amount: Number(amounts[i]) || 0 })), { sameState: invoice.billFrom.state === invoice.placeOfSupply, taxed: Boolean(invoice.billFrom.gstin) });
        return (
          <>
            {invoice.lines.map((l, i) => (
              <Field key={i} form={form} name={`amounts.${i}`} label={l.description} type="number" min={0} max={left[i]} step="any" hint={`Up to ${money(left[i])}, GST ${l.gstRate}%`} wide />
            ))}
            <Field form={form} name="date" label="Date" type="date" min={invoice.date} max={invoice.today} />
            <Field form={form} name="reason" label="Reason" placeholder="Discount agreed" />
            {hasHours && <SwitchField form={form} name="releaseHours" label="If all of it is credited, let the hours be billed again" />}
            <p className="text-sm font-medium sm:col-span-2">Credit with GST: {money(total)}</p>
          </>
        );
      }}
    </FormDialog>
  );
}

export function EmailDialog({ invoice, ...props }) {
  const reminder = invoice.state === 'overdue';
  return (
    <FormDialog
      title={reminder ? 'Send a reminder' : 'Email invoice'}
      description={`Invoice ${invoice.number} is attached as a PDF. Replies go to ${invoice.billFrom.email}.`}
      schema={invoiceEmailSchema}
      values={{ to: invoice.emailedTo || invoice.client.email, message: '' }}
      save={(body) => invoicesApi.email(invoice.id, body)}
      submitLabel="Send"
      {...props}
    >
      {(form) => (
        <>
          <Field form={form} name="to" label="To" type="email" wide />
          <Field form={form} name="message" label="Message" hint="Added above the usual text. Can be left empty." wide>
            <Textarea {...fieldProps(form, 'message')} rows={3} maxLength={1000} />
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function IssueDialog({ invoice, onSaved, onClose }) {
  const [busy, setBusy] = useState('');
  const run = async (email) => {
    setBusy(email ? 'email' : 'only');
    try {
      const res = await invoicesApi.issue(invoice.id, { email });
      toast.success(res.message);
      onSaved(res);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Something went wrong');
      setBusy('');
    }
  };
  const to = invoice.client.email;
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={`Issue an invoice for ${money(invoice.total)}?`}
      description={`It gets the next number and can no longer be changed. ${to ? `The client's address is ${to}.` : 'This client has no email address, so it cannot be sent from here.'}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={to ? 'outline' : 'default'} onClick={() => run(false)} loading={busy === 'only'} disabled={Boolean(busy)}>
            Issue only
          </Button>
          {to && (
            <Button onClick={() => run(true)} loading={busy === 'email'} disabled={Boolean(busy)}>
              Issue and email
            </Button>
          )}
        </>
      }
    />
  );
}
