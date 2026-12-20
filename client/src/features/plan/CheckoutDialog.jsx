import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firmProfileSchema } from '@capms/shared';
import { toast } from 'sonner';
import { showFormError } from '@/components/forms/FormCard';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useZodForm } from '@/features/auth/useZodForm';
import { DetailsFields, detailValues } from '@/features/firm/DetailsFields';
import { errorCode, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/utils';
import { useSettingsStore } from '@/stores/settings';
import { payWithRazorpay, planApi } from './api';

/** Name, address and GSTIN for the receipt. Asked once, before the first payment. */
export function DetailsDialog({ billTo, onSaved, onClose }) {
  const form = useZodForm(firmProfileSchema, { defaultValues: detailValues(billTo) });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      onSaved(await planApi.saveDetails(values));
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Billing details"
      description="Printed on your receipts."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="billing-details" loading={form.formState.isSubmitting}>
            Save
          </Button>
        </>
      }
    >
      <form id="billing-details" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <DetailsFields form={form} />
      </form>
    </Dialog>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'border-t pt-2 text-base font-semibold' : ''}`}>
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Breakdown({ q }) {
  const money = (n) => formatMoney(n, q.currency);
  return (
    <dl className="space-y-2 text-sm">
      <Row label={`${q.plan.name}, ${q.billingCycle}`} value={money(q.amount)} />
      {q.credit > 0 && <Row label="Unused time on your current plan" value={`-${money(q.credit)}`} />}
      {q.discount > 0 && <Row label={`Coupon ${q.couponCode}`} value={`-${money(q.discount)}`} />}
      {q.tax.igst > 0 && <Row label={`IGST ${q.tax.rate}%`} value={money(q.tax.igst)} />}
      {q.tax.cgst > 0 && <Row label={`CGST ${q.tax.rate / 2}%`} value={money(q.tax.cgst)} />}
      {q.tax.sgst > 0 && <Row label={`SGST ${q.tax.rate / 2}%`} value={money(q.tax.sgst)} />}
      <Row strong label="To pay now" value={money(q.total)} />
      <p className="text-xs text-muted-foreground">
        Covers {formatDate(q.periodStart)} to {formatDate(q.periodEnd)}.
      </p>
    </dl>
  );
}

/** Price, coupon and payment for one plan. A cheaper plan is scheduled instead of paid for. */
export function CheckoutDialog({ plan, cycle, onDone, onClose }) {
  const appName = useSettingsStore((s) => s.appName);
  const [code, setCode] = useState('');
  const [coupon, setCoupon] = useState('');
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState(null); // set while the test gateway waits for a choice
  const choice = { planId: plan.id, billingCycle: cycle, ...(coupon && { couponCode: coupon }) };
  const { data, error, isFetching, refetch } = useQuery({ queryKey: ['quote', choice], queryFn: () => planApi.quote(choice), retry: false, gcTime: 0 });
  const quote = data?.data;
  const couponProblem = errorCode(error) === 'COUPON_INVALID';

  const attempt = (action) => async () => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      toast.error(err.response ? errorMessage(err) : err.message);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (body) => {
    const res = await planApi.verify(body);
    toast.success(res.message);
    onDone(res);
  };

  const pay = attempt(async () => {
    const { data: created } = await planApi.checkout(choice);
    if (created.status === 'paid') {
      toast.success('Your plan is active');
      return onDone({ data: created.state });
    }
    if (created.gateway.provider === 'mock') return setOrder(created);
    const signed = await payWithRazorpay(created, appName);
    if (signed) return finish({ paymentId: created.paymentId, ...signed });
    return toast.info('Payment not completed. You have not been charged.');
  });

  const payTest = (fail) =>
    attempt(async () => {
      try {
        const { data: paid } = await planApi.mockPay({ paymentId: order.paymentId, fail });
        await finish(paid);
      } catch (err) {
        setOrder(null); // a declined order cannot be reused
        throw err;
      }
    })();

  const schedule = attempt(async () => {
    const res = await planApi.schedule(choice);
    toast.success(res.message);
    onDone(res);
  });

  let footer = (
    <Button variant="outline" onClick={onClose}>
      Cancel
    </Button>
  );
  if (order) {
    footer = (
      <>
        <Button variant="outline" onClick={() => payTest(true)} disabled={busy}>
          Simulate a failed payment
        </Button>
        <Button onClick={() => payTest(false)} loading={busy}>
          Pay {formatMoney(order.amount, order.currency)} (test)
        </Button>
      </>
    );
  } else if (quote && !error) {
    footer = (
      <>
        {footer}
        {quote.kind === 'downgrade' ? (
          <Button onClick={schedule} loading={busy}>
            Schedule change
          </Button>
        ) : (
          <Button onClick={pay} loading={busy} disabled={isFetching}>
            {quote.total > 0 ? `Pay ${formatMoney(quote.total, quote.currency)}` : 'Activate'}
          </Button>
        )}
      </>
    );
  }

  const titles = { renewal: 'Renew', upgrade: 'Upgrade to', downgrade: 'Change to' };
  return (
    <Dialog open onClose={onClose} title={`${titles[quote?.kind] || 'Choose'} ${plan.name}`} footer={footer}>
      {order ? (
        <Alert title="Test gateway">No real money moves. Choose how this payment should end.</Alert>
      ) : error && !couponProblem ? (
        <Alert variant="destructive" title="This plan cannot be chosen">
          {errorMessage(error)}
        </Alert>
      ) : quote?.kind === 'downgrade' ? (
        <p className="text-sm">
          {plan.name} ({cycle}) costs less than your current plan, so it starts on <strong>{formatDate(quote.effectiveAt)}</strong>, when the time you have paid for ends. You keep your current plan until then and pay nothing now.
        </p>
      ) : (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim().toUpperCase() === coupon) refetch();
              else setCoupon(code.trim().toUpperCase());
            }}
          >
            <FormField id="coupon" label="Coupon code (optional)" error={couponProblem ? errorMessage(error) : undefined}>
              <div className="flex gap-2">
                <Input id="coupon" value={code} onChange={(e) => setCode(e.target.value)} className="uppercase" aria-invalid={couponProblem} />
                {coupon ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setCoupon('');
                      setCode('');
                    }}
                  >
                    Remove
                  </Button>
                ) : (
                  <Button type="submit" variant="outline" disabled={!code.trim()}>
                    Apply
                  </Button>
                )}
              </div>
            </FormField>
          </form>
          {quote && !couponProblem ? <Breakdown q={quote} /> : !couponProblem && <Skeleton className="h-32" />}
        </div>
      )}
    </Dialog>
  );
}
