export const ROLES = Object.freeze({
  ADMIN: 'admin',
  COMPANY: 'company',
  EMPLOYEE: 'employee',
});

export const ROLE_LIST = Object.values(ROLES);

export const USER_STATUS = Object.freeze({
  INVITED: 'invited',
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});

export const COMPANY_STATUS = Object.freeze({
  PENDING_VERIFICATION: 'pending_verification',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
});

/** Access level a company user/employee gets based on subscription state. */
export const ACCESS_LEVEL = Object.freeze({
  FULL: 'full',
  BILLING_ONLY: 'billing_only',
});
