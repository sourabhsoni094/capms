import { EMPLOYMENT_TYPES } from '@capms/shared';
import { Field, SelectField } from '@/components/ui/fields';

const choose = (list, none) => [['', none], ...list.map((o) => [o.id, o.name])];

/** Role, department and the rest of someone's place in the firm. `options` is /users/options. */
export function JobFields({ form, options, showRole = true, selfId }) {
  const role = form.watch('roleId');
  return (
    <>
      {showRole && (
        <SelectField
          form={form}
          name="roleId"
          label="Role"
          hint="Without a role they can only see their own work."
          // A role above one's own can be kept but not given.
          options={[['', 'No role'], ...options.roles.filter((r) => r.allowed || r.id === role).map((r) => [r.id, r.name])]}
        />
      )}
      <Field form={form} name="employeeCode" label="Employee code" className="uppercase" hint="Leave empty to number it automatically." />
      <SelectField form={form} name="departmentId" label="Department" options={choose(options.departments, 'None')} />
      <SelectField form={form} name="designationId" label="Designation" options={choose(options.designations, 'None')} />
      <SelectField form={form} name="branchId" label="Branch" options={choose(options.branches, 'None')} />
      <SelectField form={form} name="shiftId" label="Shift" options={choose(options.shifts, "The firm's default shift")} />
      <SelectField form={form} name="managerId" label="Reports to" options={choose(options.managers.filter((m) => m.id !== selfId), 'The firm owner')} />
      <SelectField form={form} name="employmentType" label="Employment type" options={Object.entries(EMPLOYMENT_TYPES)} />
      <Field form={form} name="joiningDate" label="Joining date" type="date" />
    </>
  );
}
