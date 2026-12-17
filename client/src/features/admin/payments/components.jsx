import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { refundSchema } from '@capms/shared';
import { ChevronLeft, ChevronRight, FileDown, ReceiptIndianRupee, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Checkbox, Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { cn, formatDate, formatDateTime, formatMoney } from '@/lib/utils';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { paymentsApi } from './api';

const STATUS = {
  paid: ['Paid', 'success'],
  created: ['Pending', 'warning'],
  failed: ['Failed', 'destructive'],
  refunded: ['Refunded', 'secondary'],
  partially_refunded: ['Part refunded', 'warning'],
};
const KIND = { new: 'New', renewal: 'Renewal', upgrade: 'Upgrade' };

export function PaymentStatusBadge({ status }) {
  const [label, variant] = STATUS[status] || [status, 'secondary'];
  return <Badge variant={variant}>{label}</Badge>;
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const refundableOf = (p) => round2(p.total - (p.refundedAmount || 0));

export async function downloadReceipt(p) {
  try {
    await downloadFile(`/admin/payments/${p.id}/receipt`, undefined, `${p.receiptNo || 'receipt'}.pdf`);
  } catch (err) {
    toast.error(errorMessage(err, 'Could not download the receipt'));
  }
}

/* --------------------------------- Table --------------------------------- */

/**
 * Paged payments table with a detail dialog. `filters` are passed straight to the API.
 * `hideCompany` for the company-detail tab, where the company column is redundant.
 */
export function PaymentsTable({ filters, hideCompany = false, emptyText = 'No payments yet', onClearFilters }) {
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const key = JSON.stringify(filters);
  useEffect(() => setPage(1), [key]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin-payments', filters, page],
    queryFn: () => paymentsApi.list({ ...filters, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  }
  if (isError) return <EmptyState title="Could not load payments" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  if (!data.data.length) {
    return (
      <EmptyState
        icon={ReceiptIndianRupee}
        title={emptyText}
        action={onClearFilters && <Button variant="outline" onClick={onClearFilters}>Clear filters</Button>}
      />
    );
  }
  const meta = data.meta;

  return (
    <>
      <Card className={isFetching ? 'opacity-80 transition-opacity' : undefined}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                {!hideCompany && <th className="px-4 py-3 font-medium">Company</th>}
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Receipt</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.data.map((p) => (
                <tr key={p.id} className="hover:bg-muted/30">
                  <td className="whitespace-nowrap px-4 py-3">{formatDate(p.paidAt || p.createdAt)}</td>
                  {!hideCompany && (
                    <td className="px-4 py-3">
                      <Link to={`/admin/companies/${p.companyId}`} className="font-medium hover:text-primary hover:underline">
                        {p.companyName}
                      </Link>
                      {p.billTo?.gstin && <p className="text-xs text-muted-foreground">{p.billTo.gstin}</p>}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    {p.planName}
                    <p className="text-xs capitalize text-muted-foreground">
                      {KIND[p.kind]} · {p.billingCycle}
                    </p>
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 font-mono text-xs md:table-cell">{p.receiptNo || '-'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {formatMoney(p.total, p.currency)}
                    {p.refundedAmount > 0 && <p className="text-xs text-muted-foreground">−{formatMoney(p.refundedAmount, p.currency)} refunded</p>}
                  </td>
                  <td className="px-4 py-3">
                    <PaymentStatusBadge status={p.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => setOpenId(p.id)}>
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            {meta.totalPages > 1 ? `Page ${meta.page} of ${meta.totalPages} · ` : ''}
            {meta.total} payment{meta.total === 1 ? '' : 's'}
          </span>
          {meta.totalPages > 1 && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((x) => x - 1)} aria-label="Previous page">
                <ChevronLeft />
              </Button>
              <Button size="sm" variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage((x) => x + 1)} aria-label="Next page">
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      </Card>
      <PaymentDetailDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

/* ------------------------------ Detail dialog ------------------------------ */

function Line({ label, value, strong, muted }) {
  return (
    <div className={cn('flex justify-between gap-4 py-1', strong && 'border-t pt-2 font-semibold', muted && 'text-muted-foreground')}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function PaymentDetailDialog({ id, onClose }) {
  const [refunding, setRefunding] = useState(false);
  const canRefund = usePermission().can('payments.refund');
  const { data, isLoading } = useQuery({ queryKey: ['admin-payment', id], queryFn: () => paymentsApi.get(id), enabled: Boolean(id) });
  useEffect(() => setRefunding(false), [id]);
  const p = data?.data;
  const money = (n) => formatMoney(n, p?.currency);
  const refundable = p ? refundableOf(p) : 0;

  return (
    <Dialog
      open={Boolean(id)}
      onClose={onClose}
      size="lg"
      title={p ? `${p.planName} · ${KIND[p.kind]}` : 'Payment'}
      description={p ? `${p.companyName} · ${formatDateTime(p.paidAt || p.createdAt)}` : undefined}
      footer={
        p && !refunding && (
          <>
            {p.receiptNo && (
              <Button variant="outline" onClick={() => downloadReceipt(p)}>
                <FileDown /> Receipt PDF
              </Button>
            )}
            {canRefund && ['paid', 'partially_refunded'].includes(p.status) && refundable > 0 && (
              <Button variant="destructive" onClick={() => setRefunding(true)}>
                <Undo2 /> Refund
              </Button>
            )}
          </>
        )
      }
    >
      {isLoading || !p ? (
        <Skeleton className="h-64" />
      ) : refunding ? (
        <RefundForm payment={p} onDone={() => setRefunding(false)} />
      ) : (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <PaymentStatusBadge status={p.status} />
            {p.receiptNo && <span className="font-mono text-xs text-muted-foreground">{p.receiptNo}</span>}
          </div>
          {p.status === 'failed' && p.failureReason && <Alert variant="destructive" title="Payment failed">{p.failureReason}</Alert>}

          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Breakdown</h3>
            <Line label={`${p.planName} (${p.billingCycle})`} value={money(p.amount)} />
            {p.credit > 0 && <Line label="Credit for unused time" value={`−${money(p.credit)}`} muted />}
            {p.discount > 0 && <Line label={`Coupon ${p.couponCode || ''}`} value={`−${money(p.discount)}`} muted />}
            <Line label="Taxable value" value={money(p.taxableAmount)} />
            {p.tax?.igst > 0 ? (
              <Line label={`IGST ${p.tax.rate}%`} value={money(p.tax.igst)} muted />
            ) : (
              <>
                <Line label={`CGST ${(p.tax?.rate || 0) / 2}%`} value={money(p.tax?.cgst)} muted />
                <Line label={`SGST ${(p.tax?.rate || 0) / 2}%`} value={money(p.tax?.sgst)} muted />
              </>
            )}
            <Line label="Total" value={money(p.total)} strong />
            {p.refundedAmount > 0 && <Line label="Refunded" value={`−${money(p.refundedAmount)}`} muted />}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Billed to</h3>
              <p className="font-medium">{p.billTo?.name}</p>
              <p className="text-muted-foreground">{p.billTo?.email}</p>
              {p.billTo?.gstin && <p className="text-muted-foreground">GSTIN {p.billTo.gstin}</p>}
              {p.billTo?.address && <p className="text-muted-foreground">{p.billTo.address}</p>}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Payment</h3>
              <p>
                Period {formatDate(p.periodStart)} – {formatDate(p.periodEnd)}
              </p>
              <p className="capitalize text-muted-foreground">Gateway: {p.provider === 'none' ? 'not needed (free)' : p.provider}</p>
              {p.providerOrderId && <p className="break-all font-mono text-xs text-muted-foreground">{p.providerOrderId}</p>}
              {p.providerPaymentId && <p className="break-all font-mono text-xs text-muted-foreground">{p.providerPaymentId}</p>}
            </div>
          </section>

          {p.refunds?.length > 0 && (
            <section>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Refunds</h3>
              <ul className="divide-y rounded-md border">
                {p.refunds.map((r, i) => (
                  <li key={r._id || i} className="flex justify-between gap-4 px-3 py-2">
                    <span>
                      {r.reason}
                      <span className="block text-xs text-muted-foreground">{formatDateTime(r.createdAt || r.at)}</span>
                    </span>
                    <span className="tabular-nums">{money(r.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}

/* ------------------------------- Refund form ------------------------------- */

function RefundForm({ payment, onDone }) {
  const qc = useQueryClient();
  const refundable = refundableOf(payment);
  const form = useZodForm(refundSchema, { defaultValues: { amount: undefined, reason: '', endSubscription: false } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    if (values.amount != null && values.amount > refundable) {
      form.setError('amount', { message: `You can refund up to ${formatMoney(refundable, payment.currency)}` });
      return;
    }
    try {
      const res = await paymentsApi.refund(payment.id, values);
      qc.setQueryData(['admin-payment', payment.id], res);
      qc.invalidateQueries({ queryKey: ['admin-payments'] });
      qc.invalidateQueries({ queryKey: ['admin-company', payment.companyId] });
      qc.invalidateQueries({ queryKey: ['admin-companies'] });
      toast.success(res.message);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Alert title="Refunds go back through the payment gateway">
        Up to {formatMoney(refundable, payment.currency)} can be refunded. This cannot be undone.
      </Alert>
      <FormField id="amount" label="Amount" error={errors.amount?.message} hint="Leave empty to refund the full remaining amount.">
        <Input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          placeholder={String(refundable)}
          id="amount"
          aria-invalid={errors.amount ? 'true' : 'false'}
          aria-describedby={errors.amount ? 'amount-error' : undefined}
          {...form.register('amount', { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) })}
        />
      </FormField>
      <FormField id="reason" label="Reason" error={errors.reason?.message}>
        <Textarea rows={2} maxLength={300} {...fieldProps(form, 'reason')} />
      </FormField>
      <Controller
        control={form.control}
        name="endSubscription"
        render={({ field }) => (
          <Checkbox
            id="endSubscription"
            checked={field.value}
            onChange={field.onChange}
            label="Also end the subscription now"
            description="The firm drops to billing-only access immediately."
          />
        )}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={isSubmitting}>
          Back
        </Button>
        <Button type="submit" variant="destructive" loading={isSubmitting}>
          Refund
        </Button>
      </div>
    </form>
  );
}
