/**
 * Every action the audit log can hold, grouped for the filter. `alert` marks ones worth a second
 * look. A server test fails when code records an action that is missing here.
 */
export const AUDIT_GROUPS = Object.freeze({
  security: {
    label: 'Sign-in & security',
    actions: {
      'auth.login': { label: 'Signed in' },
      'auth.login_failed': { label: 'Failed sign-in', alert: true },
      'auth.logout_all': { label: 'Signed out everywhere' },
      'auth.password_changed': { label: 'Changed password' },
      'auth.password_reset': { label: 'Reset password by email' },
      'auth.2fa_enabled': { label: 'Turned on two-step sign-in' },
      'auth.2fa_disabled': { label: 'Turned off two-step sign-in', alert: true },
      'auth.email_verified': { label: 'Verified email' },
    },
  },
  companies: {
    label: 'Companies',
    actions: {
      'company.registered': { label: 'Registered firm' },
      'company.activated': { label: 'Activated firm' },
      'company.suspended': { label: 'Suspended firm', alert: true },
      'company.plan_assigned': { label: 'Changed firm plan' },
      'company.overrides_updated': { label: 'Changed firm extras' },
      'company.impersonation_started': { label: 'Started view-as' },
      'company.impersonation_ended': { label: 'Ended view-as' },
      'companies.exported': { label: 'Exported companies' },
    },
  },
  firm_users: {
    label: 'Firm users',
    actions: {
      'user.invited': { label: 'Invited user' },
      'user.invite_accepted': { label: 'Accepted invite' },
      'user.invite_resent': { label: 'Resent invite' },
      'user.updated': { label: 'Edited employee' },
      'user.pay_updated': { label: 'Changed salary or bank details', alert: true },
      'user.activated': { label: 'Activated user' },
      'user.deactivated': { label: 'Deactivated user', alert: true },
      'user.document_added': { label: 'Added employee document' },
      'user.document_opened': { label: 'Opened employee document' },
      'user.document_removed': { label: 'Removed employee document' },
      'role.created': { label: 'Created firm role' },
      'role.updated': { label: 'Edited firm role' },
      'role.deleted': { label: 'Deleted firm role', alert: true },
    },
  },
  firm_setup: {
    label: 'Firm setup',
    actions: {
      'firm.profile_updated': { label: 'Changed firm details' },
      'firm.logo_updated': { label: 'Changed firm logo' },
      'firm.settings_updated': { label: 'Changed firm settings' },
      'firm.item_created': { label: 'Added to a firm list' },
      'firm.item_updated': { label: 'Edited a firm list' },
      'firm.item_deleted': { label: 'Deleted from a firm list' },
    },
  },
  attendance: {
    label: 'Attendance',
    actions: {
      'attendance.day_edited': { label: 'Edited attendance' },
      'attendance.day_cleared': { label: 'Cleared attendance edit' },
      'attendance.request_approved': { label: 'Approved attendance correction' },
      'attendance.request_rejected': { label: 'Rejected attendance correction' },
      'attendance.exported': { label: 'Exported attendance' },
      'employee.exported': { label: 'Exported employees' },
    },
  },
  leave: {
    label: 'Leave',
    actions: {
      'leave.approved': { label: 'Approved leave' },
      'leave.rejected': { label: 'Rejected leave' },
      'leave.cancelled': { label: 'Cancelled leave' },
      'leave.balance_updated': { label: 'Changed leave balance' },
      'leave.exported': { label: 'Exported leave balances' },
    },
  },
  clients: {
    label: 'Clients',
    actions: {
      'client.created': { label: 'Added client' },
      'client.updated': { label: 'Edited client' },
      'client.activated': { label: 'Activated client' },
      'client.deactivated': { label: 'Deactivated client' },
      'client.deleted': { label: 'Deleted client', alert: true },
      'client.document_added': { label: 'Added client document' },
      'client.document_opened': { label: 'Opened client document' },
      'client.document_removed': { label: 'Removed client document' },
      'clients.imported': { label: 'Imported clients' },
      'clients.exported': { label: 'Exported clients' },
    },
  },
  tasks: {
    label: 'Tasks',
    actions: {
      'task.created': { label: 'Added task' },
      'task.updated': { label: 'Edited task' },
      'task.deleted': { label: 'Deleted task' },
      'task.compliance_created': { label: 'Added compliance tasks' },
      'task.exported': { label: 'Exported tasks' },
    },
  },
  timesheet: {
    label: 'Timesheets',
    actions: {
      'timesheet.approved': { label: 'Approved timesheet' },
      'timesheet.rejected': { label: 'Sent back timesheet' },
      'timesheet.reopened': { label: 'Reopened timesheet' },
      'timesheet.exported': { label: 'Exported hours report' },
    },
  },
  letters: {
    label: 'Letters',
    actions: {
      'letter.created': { label: 'Made letter' },
      'letter.sent': { label: 'Sent letter' },
      'letter.deleted': { label: 'Deleted letter', alert: true },
    },
  },
  drive: {
    label: 'Drive',
    actions: {
      'drive.shared': { label: 'Changed file sharing' },
      'drive.trashed': { label: 'Moved file to trash' },
      'drive.deleted': { label: 'Deleted file for good', alert: true },
    },
  },
  payroll: {
    label: 'Payroll',
    actions: {
      'payroll.created': { label: 'Ran payroll' },
      'payroll.slip_updated': { label: 'Changed a payslip' },
      'payroll.finalised': { label: 'Finalised payroll' },
      'payroll.reopened': { label: 'Reopened payroll', alert: true },
      'payroll.deleted': { label: 'Deleted payroll draft' },
      'payroll.emailed': { label: 'Sent payslips' },
      'payroll.bank_file': { label: 'Downloaded salary bank file', alert: true },
      'payroll.exported': { label: 'Exported payroll' },
    },
  },
  invoices: {
    label: 'Invoices',
    actions: {
      'invoice.issued': { label: 'Issued invoice' },
      'invoice.emailed': { label: 'Emailed invoice' },
      'invoice.cancelled': { label: 'Cancelled invoice', alert: true },
      'invoice.paid': { label: 'Recorded payment' },
      'invoice.refunded': { label: 'Recorded refund' },
      'invoice.payment_cancelled': { label: 'Cancelled payment', alert: true },
      'invoice.credited': { label: 'Made credit note' },
      'invoices.exported': { label: 'Exported invoices' },
    },
  },
  billing: {
    label: 'Subscriptions & payments',
    actions: {
      'billing.checkout_started': { label: 'Started checkout' },
      'billing.payment_paid': { label: 'Payment received' },
      'billing.payment_signature_invalid': { label: 'Rejected forged payment', alert: true },
      'billing.refunded': { label: 'Refunded payment' },
      'billing.trial_started': { label: 'Started trial' },
      'billing.change_scheduled': { label: 'Scheduled plan change' },
      'billing.change_cancelled': { label: 'Cancelled plan change' },
      'billing.change_applied': { label: 'Applied plan change' },
      'billing.cancel_requested': { label: 'Cancelled renewal' },
      'billing.cancel_reverted': { label: 'Resumed renewal' },
      'billing.subscription_expired': { label: 'Subscription expired' },
      'billing.subscription_cancelled': { label: 'Subscription ended' },
      'billing.jobs_run_manually': { label: 'Ran billing jobs' },
      'payments.exported': { label: 'Exported payments' },
    },
  },
  plans: {
    label: 'Plans & coupons',
    actions: {
      'plan.created': { label: 'Created plan' },
      'plan.updated': { label: 'Edited plan' },
      'plan.activated': { label: 'Activated plan' },
      'plan.deactivated': { label: 'Deactivated plan' },
      'plan.deleted': { label: 'Deleted plan', alert: true },
      'coupon.created': { label: 'Created coupon' },
      'coupon.updated': { label: 'Edited coupon' },
      'coupon.deleted': { label: 'Deleted coupon', alert: true },
    },
  },
  staff: {
    label: 'Platform staff & roles',
    actions: {
      'platform_user.invited': { label: 'Invited staff' },
      'platform_user.invite_resent': { label: 'Resent staff invite' },
      'platform_user.updated': { label: 'Edited staff' },
      'platform_user.activated': { label: 'Activated staff' },
      'platform_user.deactivated': { label: 'Deactivated staff', alert: true },
      'platform_role.created': { label: 'Created role' },
      'platform_role.updated': { label: 'Edited role' },
      'platform_role.deleted': { label: 'Deleted role', alert: true },
    },
  },
  settings: {
    label: 'Settings & letters',
    actions: {
      'settings.updated': { label: 'Changed settings' },
      'settings.test_email_sent': { label: 'Sent test email' },
      'settings.storage_tested': { label: 'Tested file storage' },
      'letter_template.updated': { label: 'Edited letter template' },
      'letter_template.reset': { label: 'Reset letter template' },
      'audit_log.exported': { label: 'Exported audit log' },
    },
  },
});

export const AUDIT_ACTIONS = Object.freeze(Object.assign({}, ...Object.values(AUDIT_GROUPS).map((g) => g.actions)));

/** "some_new.thing" -> "Some new thing", for anything without a label. */
export const humanise = (key) => {
  const words = String(key)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[._]+/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const auditLabel = (action) => AUDIT_ACTIONS[action]?.label || humanise(action);

/** Most rows one export can hold. */
export const AUDIT_EXPORT_LIMIT = 20_000;
