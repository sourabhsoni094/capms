# CAPMS Roadmap

Build order: **Foundation → Admin (module by module) → Company → Employee → Cross-cutting.**
`[x]` done · `[ ]` to do. Each step ends with working code, seed data, tests and a README update.

---

## Step 0: Foundation ✅

- [x] Monorepo: `client/`, `server/`, `packages/shared/`, ESLint, Prettier, `.env.example`
- [x] Docker Compose (mongo, redis, minio, mailpit, server, client) + Dockerfiles
- [x] In-memory MongoDB dev mode (`npm run dev:memory`) + seed script
- [x] API standards: `/api/v1`, `{ success, data, message, meta }`, central errors, pagination
- [x] Security middleware: helmet, CORS, rate limits, mongo-sanitize, hpp, pino logging
- [x] Tenant isolation plugin (auto `companyId` scoping, fails closed) + soft-delete plugin
- [x] Login, 15-min access token, rotating refresh cookie (hashed, reuse detection)
- [x] Logout, logout all devices
- [x] Forgot / reset password (15-min single-use link), change password
- [x] Lockout after 5 failures, password policy, login history
- [x] Optional 2FA by email OTP
- [x] Company signup → verify email → billing-only until a plan is bought
- [x] Employee invite → set password
- [x] Block inactive users, suspended companies, expired plans
- [x] Role guards, `requireModule`, `requirePermission`, `<Can>`, silent refresh
- [x] Admin / Company / Employee layouts, permission-filtered sidebar, dark mode
- [x] Profile page: change password, 2FA toggle, login history
- [x] Tests: auth, tenant isolation, permissions

---

## Admin panel

### A1: Plans & Coupons ✅
- [x] Plan CRUD: name, description, monthly/yearly price, currency, trial days
- [x] Plan limits: max employees, max clients, storage GB
- [x] Modules per plan (checklist of 13 modules), feature bullets, display order, popular flag
- [x] Activate / deactivate; delete blocked while companies are subscribed
- [x] Plan edits update every subscribed company immediately (overrides kept)
- [x] Public active-plan list (`GET /plans`)
- [x] Coupons: percent/flat, validity dates, max redemptions, plans, billing cycles
- [x] Platform permission keys (`plans.view`, `coupons.edit`, ...) for staff roles
- [x] Seed: Starter / Professional / Enterprise + `WELCOME20`
- [x] Tests (API + UI)

### A2: Companies ✅
- [x] Company list: search, filter by status / plan / subscription, pagination
- [x] Company detail: profile, owner, plan, expiry, modules, usage (employees, clients, storage)
- [x] Activate / suspend company (suspension signs everyone out)
- [x] Assign or change plan manually, set expiry, billing cycle
- [x] Overrides: extra modules, extra employees/clients/storage, extended expiry, note
- [x] "View as company" (impersonation): audited, banner, exit back to Admin
- [x] Company login history and users list (read-only)
- [x] CSV export
- [x] Tests

### A3: Subscriptions & Payments ✅
- [x] `subscriptions`, `planPayments` collections
- [x] Payment provider interface: Razorpay + mock provider (Stripe-ready)
- [x] Checkout: create order → pay → verify signature
- [x] Webhook: confirm payment → activate subscription → unlock modules (idempotent)
- [x] Trial start (no payment), coupon apply at checkout
- [x] Upgrade (immediate, prorated) / downgrade (next renewal) / renew / cancel
- [x] Receipt / invoice PDF for plan purchases (platform GST details)
- [x] Daily job: expire subscriptions after grace period
- [x] Expiry reminder emails at 7, 3, 1 days
- [x] Admin Payments page: list, filters, status, refund, CSV export
- [x] Tests (webhook idempotency, proration, expiry)

### A4: Platform Users & Roles ✅
- [x] Platform staff users: invite, edit, activate/deactivate
- [x] Platform roles with admin permission checklist
- [x] Super admin protected (cannot be removed / demoted)
- [x] Cross-company user directory (read-only, search)
- [x] Tests

### A5: System Settings ✅
**Part 1: settings**
- [x] `settings` collection (platform level; saved values override `.env`)
- [x] General: app name, support contacts, timezone, date format, default currency
- [x] Platform company details: legal name, address, state, GSTIN, PAN, receipt prefix
- [x] SMTP config + "send test email"
- [x] Payment gateway keys (stored encrypted, never sent to client), GST rate, grace period days
- [x] Maintenance mode
- [x] Tests (part 1)

**Part 2: files, branding, letters**
- [x] File storage service (S3 / R2 / MinIO, signed URLs) and its config, used by logos and later Drive
- [x] Brand: logos (light/dark), favicon, primary colour, login image, footer
- [x] Letter templates: Offer, Joining, Experience, NOC (rich text editor, sanitised)
- [x] Placeholders: `{employee_name}`, `{designation}`, `{department}`, `{joining_date}`, `{salary}`, `{company_name}`, `{company_address}`, `{date}`, `{last_working_date}`
- [x] Tests (part 2)

**Moved or waiting**
- [x] Per-company setting overrides (done in C4)
- [ ] Language setting: only once there is a second language to switch to

### A6: Audit Log ✅
- [x] Audit log page: filter by company, user, action, date
- [x] Covers login, plan changes, deletes, impersonation, settings changes
- [x] Detail drawer (before/after meta), CSV export
- [x] Tests

### A7: Admin Dashboard ✅
- [x] Totals: companies, active / expired subscriptions, new signups
- [x] Monthly revenue chart (Recharts)
- [x] Plan breakdown chart, expiring soon list, recent payments
- [x] Tests

---

## Company panel

### C1: Plan & Billing (company side) ✅
- [x] Plan listing with monthly/yearly toggle, coupon field
- [x] Checkout flow (uses A3), trial start
- [x] Current plan, usage vs limits, expiry, upgrade / renew / cancel
- [x] Payment history, download receipts
- [x] Enforce the employee and storage limits
- [x] Enforce the client limit: with C7, when there are clients to count

### C2: Employees & Organisation ✅
- [x] Employee profile: personal, job, bank, salary, documents
- [x] Departments, designations, branches
- [x] Add / invite / edit / activate / deactivate employees
- [x] Employee document uploads (storage service)
- [x] Tests

### C3: Custom Roles & Permissions ✅
- [x] Roles CRUD (Partner, Manager, Article Assistant, Accountant...)
- [x] Permission matrix limited to plan modules
- [x] Assign roles to employees
- [x] Tests

### C4: Company Settings ✅
- [x] Company profile & branding (logo, address, GSTIN, PAN)
- [x] Shifts, working days, holidays
- [x] Leave types, payroll components, invoice settings (prefix, bank, terms)
- [x] Letter template overrides
- [x] Notification preferences (attendance emails so far; each later module adds its own)

### C5: Attendance ✅
- [x] Clock in / out (web), optional IP + geolocation capture
- [x] Allowed IPs / geofence restriction
- [x] Late-mark and half-day rules by shift
- [x] Monthly register grid (employees × days), filters, Excel export
- [x] Correction requests + approval
- [x] Job: auto clock-out at configured time
- [x] Tests

### C6: Leave ✅
- [x] Leave types: CL, SL, EL, LOP; yearly quota, carry-forward, encashment
- [x] Apply → approve/reject (single or multi-level)
- [x] Balance updates, attendance marked on approval
- [x] Leave balance per employee, leave calendar
- [x] Yearly balance reset / carry-forward job
- [x] Tests (balance calculations)

### C7: Clients ✅
- [x] Client master: name, type, PAN, GSTIN, TAN, CIN
- [x] Contact persons, address, assigned partner/manager
- [x] Services taken, fee, documents, notes
- [x] Search, filters, import/export
- [x] Tests

### C8: Tasks & Workboard ✅
- [x] Task: title, description, client, assignees, priority, status, start/due dates
- [x] Checklist, attachments, comments, activity log
- [x] Recurring rules: daily/weekly/monthly/quarterly/yearly (job generates instances)
- [x] Kanban board with drag between configurable statuses
- [x] List view with filters (client, assignee, status, due date)
- [x] Compliance templates: GST, TDS, ROC, ITR due dates in one click
- [x] Tests

### C9: Task Calendar ✅
- [x] FullCalendar: Month, Week, Day, List views
- [x] Events coloured by status/priority, assignee avatar
- [x] Click slot → create task; click event → side drawer
- [x] Drag / resize to reschedule (permission-checked)
- [x] Filters: mine / all / employee / client / status
- [x] Holidays and approved leaves as background events
- [x] Load visible range only; list view on mobile

### C10: Timesheet ✅
- [x] Log hours per day against client + task, billable flag, notes
- [x] Weekly view, submit, approve/reject
- [x] Reports: by employee / client / task, utilisation %, export
- [x] Tests

### C11: Billing & Invoices (GST) ✅
- [x] Invoice from fixed fees, services, or approved billable hours
- [x] CGST+SGST vs IGST by place of supply, HSN/SAC codes
- [x] Numbering per financial year with prefix
- [x] Payments (full/partial), receipts, credit notes
- [x] Outstanding & ageing report
- [x] Invoice PDF with branding, email to client, payment reminders
- [x] Tests (GST calculations)

### C12: Payroll & Payslips ✅
- [x] Salary structure: basic, HRA, allowances, PF, ESI, PT, TDS (fixed / %)
- [x] Monthly run: attendance + LOP → gross, deductions, net
- [x] Review screen, lock / finalise
- [x] Bonus, arrears, one-time adjustments
- [x] Payslip PDF, bulk email, bank transfer CSV, payroll summary
- [x] Tests (payroll calculations)

### C13: My Drive ✅
- [x] Folders / subfolders, multi-file drag-drop upload
- [x] Rename, move, trash, restore, download, preview (PDF, images), search
- [x] Optional client folders
- [x] Storage usage bar enforced against plan limit
- [x] Share with employees / roles (view / edit), signed URLs only
- [x] Tests

### C14: Letters ✅
- [x] Generate Offer / Joining / Experience / NOC from templates
- [x] Preview, PDF download, email, history per employee
- [x] Tests

### C15: Company Dashboard ✅
- [x] Today's attendance, pending leaves, tasks due this week, overdue tasks
- [x] Unpaid invoices, storage used, plan expiry

---

## Employee panel

### E1: Employee Dashboard ✅
- [x] Today's tasks, clock in/out button, leave balance, upcoming holidays

### E2: Self-service pages ✅
- [x] My Attendance (history, correction request)
- [x] Apply Leave / my leave history & balances
- [x] My Timesheet (log, submit)
- [x] My Tasks (board, list, calendar)
- [x] My Payslips (download)
- [x] My Letters (download)
- [x] Shared Drive files
- [x] Profile & change password (done in Foundation)

### E3: Permission-granted extras ✅
- [x] Employees with role permissions see management screens (approvals, clients, billing...)
- [x] Tests per role

---

## Cross-cutting

### X1: Notifications ✅
- [x] In-app bell (unread count, mark read)
- [x] Email: leave, task assignment, approvals, plan expiry
- [x] Per-user notification preferences

### X2: Reports & Exports ✅
- [x] Excel/CSV export on all report tables
- [x] PDF for documents (invoices, payslips, letters, receipts)

### X3: Cross-company reports ✅
- [x] Read-only cross-company reporting

### X4: Quality & Security ✅
- [x] Full test pass: auth, tenant isolation, permissions, payroll, GST
- [x] Security review: input validation, rich-text sanitising, file type/size checks
- [x] Performance: indexes, query review

### X5: Deployment
- [ ] Production Docker images, environment guide (written; the images still have to be built and started once)
- [x] HTTPS, secure cookies, backups, logging, monitoring
- [x] Deployment guide in README

---

## Open questions
- [ ] Existing reference system (link / screenshots) to match menus, flows, payroll and leave rules
- [ ] Razorpay test keys (mock provider used until then)
- [ ] Confirm proration rule: upgrades immediate + prorated, downgrades at renewal
- [x] Admin "internal team" (section 6.6): not wanted, removed on 21 December 2026
