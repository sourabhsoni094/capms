import { INDIAN_STATES } from '@capms/shared';
import { Field, SelectField } from '@/components/ui/fields';

/** The firm's name, address and tax numbers (firmProfileSchema). */
export const detailValues = ({ name, phone, line1, line2, city, state, pincode, gstin, pan }) => ({ name, phone, line1, line2, city, state, pincode, gstin, pan });

export function DetailsFields({ form }) {
  return (
    <>
      <Field form={form} name="name" label="Firm name" />
      <Field form={form} name="phone" label="Phone" type="tel" />
      <Field form={form} name="line1" label="Address line 1" />
      <Field form={form} name="line2" label="Address line 2" />
      <Field form={form} name="city" label="City" />
      <SelectField form={form} name="state" label="State" hint="Decides between CGST + SGST and IGST." options={[['', 'Choose a state'], ...INDIAN_STATES.map((s) => [s, s])]} />
      <Field form={form} name="pincode" label="PIN code" inputMode="numeric" />
      <div className="hidden sm:block" />
      <Field form={form} name="gstin" label="GSTIN" className="uppercase" />
      <Field form={form} name="pan" label="PAN" className="uppercase" />
    </>
  );
}
