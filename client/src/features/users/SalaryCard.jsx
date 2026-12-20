import { employeePaySchema, salaryFor } from '@capms/shared';
import { useWatch } from 'react-hook-form';
import { FormCard } from '@/components/forms/FormCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/fields';
import { Breakdown } from '@/features/payroll/parts';
import { formatMoney } from '@/lib/utils';

const own = (c) => (c.calc === 'fixed' ? formatMoney(c.value) : `${c.value}%`);
// The balancing part is worked out, so it has no value of its own.
const settable = (components) => components.filter((c) => c.code !== 'SPL');
const valuesOf = (pay, components) => ({
  annualCtc: pay.annualCtc ?? '', accountName: pay.accountName || '', accountNumber: pay.accountNumber || '', ifsc: pay.ifsc || '', bankName: pay.bankName || '',
  overrides: Object.fromEntries(settable(components).map((c) => [c.code, pay.overrides[c.code] ?? ''])),
});

/** What a full month of this salary comes to. */
export function FullMonth({ annualCtc, overrides, payRules }) {
  if (!(Number(annualCtc) > 0)) return null;
  const slip = salaryFor({ annualCtc: Number(annualCtc), overrides, ...payRules });
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">A full month</CardTitle>
        <CardDescription>{slip.overspent ? 'The allowances are more than the salary. Lower one of them.' : 'From this salary and the rules in Settings.'}</CardDescription>
      </CardHeader>
      <CardContent>
        <Breakdown slip={slip} />
      </CardContent>
    </Card>
  );
}

function LiveMonth({ form, payRules }) {
  const [annualCtc, overrides] = useWatch({ control: form.control, name: ['annualCtc', 'overrides'] });
  return (
    <div className="sm:col-span-2">
      <FullMonth annualCtc={annualCtc} overrides={overrides} payRules={payRules} />
    </div>
  );
}

export function SalaryForm({ employee: { pay, payRules }, save }) {
  const { components } = payRules;
  return (
    <FormCard
      title="Pay"
      description="Seen only by the owner and people who run payroll. The account number is stored encrypted."
      schema={employeePaySchema}
      values={valuesOf(pay, components)}
      valuesFrom={(e) => valuesOf(e.pay, components)}
      save={save}
    >
      {(form) => (
        <>
          <Field form={form} name="annualCtc" label="Annual CTC (₹)" type="number" min={0} step="any" hint={payRules.rules.ctcIncludesEmployer ? "Includes the employer's PF and ESI." : undefined} />
          <div className="hidden sm:block" />
          <div className="sm:col-span-2">
            <h3 className="text-sm font-semibold">Different from the firm</h3>
            <p className="text-xs text-muted-foreground">Leave empty to use the firm’s value. Enter 0 for what does not apply to this person.</p>
          </div>
          {settable(components).map((c) => (
            <Field key={c.code} form={form} name={`overrides.${c.code}`} label={`${c.name} (${c.calc === 'fixed' ? '₹ a month' : '%'})`} type="number" min={0} step="any" placeholder={`${own(c)} for the firm`} />
          ))}
          <LiveMonth form={form} payRules={payRules} />
          <h3 className="text-sm font-semibold sm:col-span-2">Bank account</h3>
          <Field form={form} name="accountName" label="Account holder" autoComplete="off" />
          <Field form={form} name="accountNumber" label="Account number" inputMode="numeric" autoComplete="off" />
          <Field form={form} name="ifsc" label="IFSC" className="uppercase" autoComplete="off" />
          <Field form={form} name="bankName" label="Bank" autoComplete="off" />
        </>
      )}
    </FormCard>
  );
}
