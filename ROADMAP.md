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
- [ ] Per-company setting overrides: with the Company settings step
- [ ] Language setting: only once there is a second language to switch to

### A6: Audit Log
- [ ] Audit log page: filter by company, user, action, date
- [ ] Covers login, plan changes, deletes, impersonation, settings changes
- [ ] Detail drawer (before/after meta), CSV export
- [ ] Tests

### A7: Admin Dashboard
- [ ] Totals: companies, active / expired subscriptions, new signups
- [ ] Monthly revenue chart (Recharts)
- [ ] Plan breakdown chart, expiring soon list, recent payments
- [ ] Tests

---

## Company panel

### C1: Plan & Billing (company side)
- [ ] Plan listing with monthly/yearly toggle, coupon field
- [ ] Checkout flow (uses A3), trial start
- [ ] Current plan, usage vs limits, expiry, upgrade / renew / cancel
- [ ] Payment history, download receipts
- [ ] Enforce limits (max employees, max clients, storage)

### C2: Employees & Organisation
- [ ] Employee profile: personal, job, bank, salary, documents
- [ ] Departments, designations, branches
- [ ] Add / invite / edit / activate / deactivate employees
- [ ] Employee document uploads (storage service)
- [ ] Tests

### C3: Custom Roles & Permissions
- [ ] Roles CRUD (Partner, Manager, Article Assistant, Accountant...)
- [ ] Permission matrix limited to plan modules
- [ ] Assign roles to employees
- [ ] Tests

### C4: Company Settings
- [ ] Company profile & branding (logo, address, GSTIN, PAN)
- [ ] Shifts, working days, holidays
- [ ] Leave types, payroll components, invoice settings (prefix, bank, terms)
- [ ] Letter template overrides
- [ ] Notification preferences

### C5: Attendance
- [ ] Clock in / out (web), optional IP + geolocation capture
- [ ] Allowed IPs / geofence restriction
- [ ] Late-mark and half-day rules by shift
- [ ] Monthly register grid (employees × days), filters, Excel export
- [ ] Correction requests + approval
- [ ] Job: auto clock-out at configured time
- [ ] Tests

### C6: Leave
- [ ] Leave types: CL, SL, EL, LOP; yearly quota, carry-forward, encashment
- [ ] Apply → approve/reject (single or multi-level)
- [ ] Balance updates, attendance marked on approval
- [ ] Leave balance per employee, leave calendar
- [ ] Yearly balance reset / carry-forward job
- [ ] Tests (balance calculations)

### C7: Clients
- [ ] Client master: name, type, PAN, GSTIN, TAN, CIN
- [ ] Contact persons, address, assigned partner/manager
- [ ] Services taken, fee, documents, notes
- [ ] Search, filters, import/export
- [ ] Tests

### C8: Tasks & Workboard
- [ ] Task: title, description, client, assignees, priority, status, start/due dates
- [ ] Checklist, attachments, comments, activity log
- [ ] Recurring rules: daily/weekly/monthly/quarterly/yearly (job generates instances)
- [ ] Kanban board with drag between configurable statuses
- [ ] List view with filters (client, assignee, status, due date)
- [ ] Compliance templates: GST, TDS, ROC, ITR due dates in one click
- [ ] Tests

### C9: Task Calendar
- [ ] FullCalendar: Month, Week, Day, List views
- [ ] Events coloured by status/priority, assignee avatar
- [ ] Click slot → create task; click event → side drawer
- [ ] Drag / resize to reschedule (permission-checked)
- [ ] Filters: mine / all / employee / client / status
- [ ] Holidays and approved leaves as background events
- [ ] Load visible range only; list view on mobile

### C10: Timesheet
- [ ] Log hours per day against client + task, billable flag, notes
- [ ] Weekly view, submit, approve/reject
- [ ] Reports: by employee / client / task, utilisation %, export
- [ ] Tests

### C11: Billing & Invoices (GST)
- [ ] Invoice from fixed fees, services, or approved billable hours
- [ ] CGST+SGST vs IGST by place of supply, HSN/SAC codes
- [ ] Numbering per financial year with prefix
- [ ] Payments (full/partial), receipts, credit notes
- [ ] Outstanding & ageing report
- [ ] Invoice PDF with branding, email to client, payment reminders
- [ ] Tests (GST calculations)

### C12: Payroll & Payslips
- [ ] Salary structure: basic, HRA, allowances, PF, ESI, PT, TDS (fixed / %)
- [ ] Monthly run: attendance + LOP → gross, deductions, net
- [ ] Review screen, lock / finalise
- [ ] Bonus, arrears, one-time adjustments
- [ ] Payslip PDF, bulk email, bank transfer CSV, payroll summary
- [ ] Tests (payroll calculations)

### C13: My Drive
- [ ] Folders / subfolders, multi-file drag-drop upload
- [ ] Rename, move, trash, restore, download, preview (PDF, images), search
- [ ] Optional client folders
- [ ] Storage usage bar enforced against plan limit
- [ ] Share with employees / roles (view / edit), signed URLs only
- [ ] Tests

### C14: Letters
- [ ] Generate Offer / Joining / Experience / NOC from templates
- [ ] Preview, PDF download, email, history per employee
- [ ] Tests

### C15: Company Dashboard
- [ ] Today's attendance, pending leaves, tasks due this week, overdue tasks
- [ ] Unpaid invoices, storage used, plan expiry

---

## Employee panel

### E1: Employee Dashboard
- [ ] Today's tasks, clock in/out button, leave balance, upcoming holidays

### E2: Self-service pages
- [ ] My Attendance (history, correction request)
- [ ] Apply Leave / my leave history & balances
- [ ] My Timesheet (log, submit)
- [ ] My Tasks (board, list, calendar)
- [ ] My Payslips (download)
- [ ] My Letters (download)
- [ ] Shared Drive files
- [ ] Profile & change password (done in Foundation)

### E3: Permission-granted extras
- [ ] Employees with role permissions see management screens (approvals, clients, billing...)
- [ ] Tests per role

---

## Cross-cutting

### X1: Notifications
- [ ] In-app bell (unread count, mark read)
- [ ] Email: leave, task assignment, approvals, plan expiry
- [ ] Per-user notification preferences

### X2: Reports & Exports
- [ ] Excel/CSV export on all report tables
- [ ] PDF for documents (invoices, payslips, letters, receipts)

### X3: Admin internal team + cross-company reports
- [ ] Enable Clients, Tasks, Calendar, Attendance, Leave, Timesheet, Payslips for Admin's own team
- [ ] Read-only cross-company reporting

### X4: Quality & Security
- [ ] Full test pass: auth, tenant isolation, permissions, payroll, GST
- [ ] Security review: input validation, rich-text sanitising, file type/size checks
- [ ] Performance: indexes, query review

### X5: Deployment
- [ ] Production Docker images, environment guide
- [ ] HTTPS, secure cookies, backups, logging, monitoring
- [ ] Deployment guide in README

---

## Open questions
- [ ] Existing reference system (link / screenshots) to match menus, flows, payroll and leave rules
- [ ] Razorpay test keys (mock provider used until then)
- [ ] Confirm proration rule: upgrades immediate + prorated, downgrades at renewal
- [ ] Confirm Admin "internal team" interpretation of section 6.6
