# CAPMS: CA Practice Management (multi-tenant SaaS, MERN)

Practice management for Chartered Accountant firms. The platform **Admin** sells plans; **Company** accounts (CA firms) run their staff, clients, work and billing; **Employees** do their daily work.

The task list is in [ROADMAP.md](ROADMAP.md). To put it on a server, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md); for Vercel, see [docs/VERCEL.md](docs/VERCEL.md).

Build order (changed at the owner's request): **Admin panel first, module by module, then Company, then Employee.**

| Step | Scope | Status |
|---|---|---|
| Foundation | Monorepo, Docker, auth (login, refresh, logout, forgot/reset, invite, 2FA), role guards, layouts | **Done** |
| Admin 1 | Plans (CRUD, modules per plan, limits, activate/deactivate, delete guard) + Coupons | **Done** |
| Admin 2 | Companies: list, view, activate/suspend, assign/override plan, view-as, usage | **Done** |
| Admin 3 | Payments & subscriptions (Razorpay interface + mock provider, webhook, expiry job, receipts) | **Done** |
| Admin 4 | Platform users & roles: staff invites, roles with a permission checklist, user directory | **Done** |
| Admin 5 | System settings: general, branding, letters, email, payments, file storage, maintenance | **Done** |
| Admin 6 | Audit log: filters, before/after detail, CSV export, activity tab per company | **Done** |
| Admin 7 | Admin dashboard: totals, monthly revenue, firms by plan, expiring plans, recent payments | **Done** |
| Company 1 | Plan & billing page: checkout, coupons, trial, upgrade, scheduled downgrade, receipts, limits | **Done** |
| Company 2 | Employees & organisation: profiles, pay, documents, departments, designations, branches | **Done** |
| Company 3 | Custom roles with a permission checklist limited to the plan's modules | **Done** |
| Company 4 | Firm settings: details, logo, shifts, holidays, leave types, pay components, invoices, letters, emails | **Done** |
| Company 5 | Attendance: clock in/out, network and location rules, register, Excel export, corrections | **Done** |
| Company 6 | Leave: balances, carry-forward, one or two approval steps, team calendar | **Done** |
| Company 7 | Clients: contacts, services and fees, documents, CSV import and export | **Done** |
| Company 8 | Workboard: board and list, checklists, comments, files, repeating and compliance tasks | **Done** |
| Company 9 | Task calendar with leave and holidays | **Done** |
| Company 10 | Timesheets: weekly entry, approval, hours reports | **Done** |
| Company 11 | GST invoices, receipts, credit notes, ageing, reminders | **Done** |
| Company 12 | Payroll: monthly run, PF/ESI/PT/TDS, payslips, bank file | **Done** |
| Company 13 | Drive: folders, sharing, search, trash | **Done** |
| Company 14 | Letters for employees: fill in, edit, PDF, email | **Done** |
| Company 15 | Dashboards for the firm and for each employee | **Done** |
| Employee | The same pages, limited to one's own records unless a role allows more | **Done** |
| Deployment | Docker setup with HTTPS, daily backups and health checks | **Written, images not built yet** |

## Repository layout

```
client/            React 18 + Vite + Tailwind (shadcn-style components), TanStack Query, Zustand, RHF + Zod
server/            Node 20 + Express + Mongoose, JWT auth, pino logging
  src/config/      env validation, db, logger, async request context (tenant scope)
  src/models/      Mongoose models + plugins (tenant isolation, soft delete, audit fields)
  src/middlewares/ auth, role/module/permission guards, validation, rate limits, errors
  src/services/    business logic (auth, tokens, permissions, email, audit)
  src/routes/      REST routes under /api/v1
  src/jobs/        node-cron scheduled jobs
  src/seed/        demo data
  tests/           Jest + Supertest (in-memory MongoDB)
packages/shared/   Roles, module + permission keys, Zod schemas shared by client and server
```

## Quick start

Requires Node 20.19+ (tested on 22).

```bash
npm install
```

### Option A: no Docker, no MongoDB (fastest)

Starts an in-memory MongoDB, seeds it and runs the API. Data resets on restart.

```bash
npm run dev:memory            # API on http://localhost:5000 + app on http://localhost:5173
```

The first run downloads a MongoDB binary (around 600 MB on Windows) into `~/.cache/mongodb-binaries`. In-memory mode doesn't auto-restart on file changes, because a restart would wipe the data. Use Option B for a watch-mode server.

### Option B: local MongoDB

```bash
cp server/.env.example server/.env   # set MONGO_URI
npm run seed
npm run dev                   # server (watch mode) + client
```

### Option C: Docker Compose

Runs MongoDB, Redis, MinIO, Mailpit (catches dev email at http://localhost:8025), the API and the client.

```bash
cp server/.env.example server/.env
docker compose up --build
docker compose exec server node src/seed/seed.js
```

### Demo logins (after seeding)

| Role | Email | Password |
|---|---|---|
| Admin | admin@capms.local | Admin@12345 |
| Company (owner) | owner@sharma-ca.test | Demo@12345 |
| Company (owner) | owner@iyerpatel.test | Demo@12345 |
| Employee (Manager) | priya@sharma-ca.test | Demo@12345 |
| Employee (Accountant) | neha@sharma-ca.test | Demo@12345 |
| Employee (Article Assistant) | arjun@sharma-ca.test | Demo@12345 |
| Company, expired plan | owner@expired.test | Demo@12345 |

When SMTP isn't configured, emails (reset links, invites, 2FA codes) are written to the server log instead of being sent.

## Tests

```bash
npm test                 # server (Jest + Supertest) and client (Vitest + RTL)
npm test -w server
npm test -w client
```

Server tests cover login, lockout, refresh rotation and reuse detection, logout and logout-all, reset and change password, signup and email verification, invites, 2FA, tenant isolation (at the plugin and API level) and permission/plan-module checks.

## Environment variables

### `server/.env`

| Var | Default | Notes |
|---|---|---|
| `NODE_ENV` | development | |
| `PORT` | 5000 | |
| `CLIENT_URL` | http://localhost:5173 | Used in emailed links and CORS |
| `CORS_ORIGINS` | | Extra comma-separated origins |
| `MONGO_URI` | mongodb://localhost:27017/capms | |
| `JWT_ACCESS_SECRET` | *required* | At least 32 characters |
| `JWT_ACCESS_EXPIRES_IN` | 15m | |
| `SETTINGS_ENCRYPTION_KEY` | falls back to `JWT_ACCESS_SECRET` in development | Encrypts saved SMTP and Razorpay secrets. **Required in production.** If it changes, saved secrets can't be read and must be entered again |
| `REFRESH_TOKEN_TTL_DAYS` | 7 | |
| `COOKIE_SECURE` | false | Set `true` behind HTTPS |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_SECURE` | | Empty host = log emails instead of sending |
| `MAIL_FROM` | CAPMS &lt;no-reply@capms.local&gt; | |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | admin@capms.local / Admin@12345 | |
| `PAYMENT_PROVIDER` | mock | `mock` or `razorpay`. Mock is refused in production |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | | Needed when the provider is `razorpay` |
| `MOCK_PAYMENT_SECRET` | mock-payment-secret-dev-only | HMAC key for the mock gateway |
| `PLAN_GST_RATE` | 18 | GST on plan purchases (prices exclude GST) |
| `BILLING_GRACE_DAYS` | 3 | Access continues this long after expiry |
| `PLATFORM_NAME` / `PLATFORM_LEGAL_NAME` / `PLATFORM_ADDRESS` / `PLATFORM_STATE` / `PLATFORM_GSTIN` | PLATFORM_STATE=Maharashtra | Seller details on receipts; state decides CGST+SGST vs IGST |
| `RECEIPT_PREFIX` | RCPT | Receipts are numbered `RCPT/<FY>/00001` |

The email, payment, storage, GST, grace period, platform and receipt values above are only defaults: anything saved under **Admin > System Settings** overrides them.

### File storage in `server/.env`

| Var | Default | Notes |
|---|---|---|
| `STORAGE_DRIVER` | local | `local` (a folder on the server) or `s3` (AWS S3, Cloudflare R2, MinIO...) |
| `UPLOAD_DIR` | uploads | Folder for `local`. Relative to `server/`; back it up with the database |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_FORCE_PATH_STYLE` | S3_REGION=ap-south-1 | Leave the endpoint empty for AWS. Path style is needed for MinIO |

### `client/.env`

| Var | Default | Notes |
|---|---|---|
| `VITE_API_URL` | /api/v1 | Vite proxies `/api` to the server in dev, so the refresh cookie stays same-origin |
| `VITE_APP_NAME` | CAPMS | |

## How auth works

- **Access token**: JWT, 15 minutes, held only in memory and sent as `Authorization: Bearer`.
- **Refresh token**: opaque random value in an `httpOnly; SameSite=Strict` cookie scoped to `/api/v1/auth`. Only its SHA-256 hash is stored. It **rotates on every refresh**. Presenting an already-rotated token revokes the whole token family (theft detection). The client serialises refreshes across browser tabs with the Web Locks API so tabs don't trip that detection.
- **Every request** reloads the user and company, so deactivating a user, suspending a company or removing a plan module takes effect immediately, without waiting for the token to expire.
- **Lockout**: 5 failed passwords lock the account for 15 minutes. Auth routes are rate-limited per IP.
- **Password policy**: at least 8 characters, with upper, lower, number and symbol (shared Zod schema, enforced on both sides).
- **Reset links** expire in 15 minutes and work once. A reset signs out every device. Changing your password signs out every *other* device.
- **2FA**: optional emailed 6-digit code, 10-minute expiry, 5 attempts. TOTP is a stretch goal.
- **Signup**: register firm -> verify email -> sign in. With no plan yet, the firm has *billing-only* access: it can only open the Plan page, where it picks a plan or starts a trial.
- **Invites**: the Company invites an employee -> email link (72 hours) -> employee sets a password.
- **Expired plan**: Company users can reach only the Plan page. Employees can't sign in.
- **Login history** (IP, user agent, result) is recorded for every attempt and shown on the Profile page.

## Tenant isolation

Every tenant-owned model uses `tenantPlugin` ([server/src/models/plugins/tenant.js](server/src/models/plugins/tenant.js)). After authentication, the request's `companyId` is placed in an `AsyncLocalStorage` context. The plugin then:

- adds `companyId` to every find/count/update/delete/distinct filter and prepends `$match` to aggregates;
- **overwrites** any `companyId` a client puts in a filter;
- stamps `companyId` on new documents and rejects writes to another tenant;
- **fails closed**: a tenant-owned model queried with no tenant context throws.

Admin requests run unscoped (cross-company reporting). Jobs and the seed use `requestContext.runUnscoped()` / `runAsTenant(id)`.

## Permissions

Module and permission keys live in [`packages/shared/src/permissions.js`](packages/shared/src/permissions.js) (`payroll.generate`, `leave.approve`, ...).
**Effective permission = module is in the company's plan AND the user's role grants it.**

- Backend: `authorize(role...)`, `requireFullAccess`, `requireModule('payroll')`, `requirePermission('payroll.generate')`.
- Frontend: `<Can permission="tasks.create">`, `usePermission()`, route guards, and a sidebar built from the same rules.
- Company owners get every permission in their plan. Employees get their custom role's permissions plus self-service defaults.

## API response shape

```json
{ "success": true, "data": {}, "message": "OK", "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 } }
```

Errors: `{ "success": false, "data": null, "message": "...", "code": "PERMISSION_DENIED", "details": [...] }`.

## Plans & entitlements

- A plan defines prices, trial days, limits (employees, clients, storage) and the modules it unlocks.
- A company's **effective modules and limits = its plan + Admin overrides** (extra modules, users, clients, storage), computed in [entitlement.service.js](server/src/services/entitlement.service.js) and stored on the company.
- Editing a plan's modules or limits immediately updates every company on that plan (overrides kept); the change is audited with the modules added/removed.
- A plan with active or trial subscribers can't be deleted, only deactivated. Inactive plans disappear from the public `GET /api/v1/plans` list.
- Admin API: `/api/v1/admin/plans` and `/api/v1/admin/coupons`, guarded by platform permissions (`plans.view`, `coupons.create`, ...) so platform staff roles can be limited later.
- Billing decisions (defaults, open for review): **upgrades apply immediately with proration; downgrades at the next renewal.** Payments go through a provider interface with a mock provider until Razorpay keys are configured.

## Subscriptions & payments

- One **subscription** per firm (`trial | active | expired | cancelled`); every purchase is a **plan payment** with a GST breakdown and a snapshot of who was billed.
- **Checkout:** `POST /billing/quote` → `POST /billing/checkout` (creates a gateway order) → customer pays → `POST /billing/verify` (signature check). The gateway **webhook** (`/api/v1/webhooks/razorpay`, raw body, signed) activates the same payment; whichever arrives first wins and the other is a no-op, so coupons are redeemed and receipts numbered exactly once. A coupon that makes the total zero activates without the gateway.
- **Rules:** upgrades apply now, minus credit for unused time; downgrades are scheduled for period end; renewing a live plan extends from its end date; cancel = stop at period end (resume undoes it); one free trial per firm, never after a paid purchase; a plan must fit the firm's current user count.
- **GST:** prices exclude GST. CGST+SGST when the firm is in `PLATFORM_STATE`, otherwise IGST. Receipts are PDFs (SAC 998315), numbered per financial year.
- **Hourly job** ([billing.service.js](server/src/services/billing/billing.service.js) `runBillingJobs`): applies due downgrades, expires/cancels plans `BILLING_GRACE_DAYS` after their end, sends 7/3/1-day reminders once each. Admins can also run it from the Payments page.
- **Plan & billing is owner-only** and stays open on billing-only access. While an admin is viewing as a firm, money-moving actions are blocked.
- **Admin Payments** (`/admin/payments`): totals, filters (status, type, plan, dates, receipt/order search), detail with breakdown, receipt download, partial/full refunds (optionally ending the subscription), CSV export. Also shown as a tab on each company.
- **Dev mock gateway:** with `PAYMENT_PROVIDER=mock`, `POST /billing/mock/pay` returns a validly signed payment for a pending order. The company-side plan screens arrive in C1.

## Companies & view-as

- Admin API under `/api/v1/admin/companies`: list (search name/email/GSTIN/PAN; filter status, plan, subscription incl. "expiring in 14 days"), detail with usage, CSV export, users, sign-in history.
- **Suspend** revokes every refresh token of the firm's users; access checks reload the company, so open sessions stop on their next request.
- **Assign plan** (manual/offline payment, extend expiry) and **extras** (modules, users, clients, storage) recompute the firm's entitlements.
- **View as company**: returns a 30-minute access token for the firm owner carrying the admin's id. No refresh cookie is issued, so the admin's session is untouched; *Exit view-as*, a reload or expiry returns to the admin. The token is rejected if the admin is deactivated or loses `companies.impersonate`. While viewing as a firm, password, 2FA and sign-out-everywhere are blocked, and every audited action records `impersonatedBy`.

## Platform users & roles

- **Platform staff** are admin users with a platform role (`/api/v1/admin/staff`, `/admin/roles`). An admin **without** a role is the super admin: it has full access and cannot be edited, demoted or deactivated through the API. Never clear a staff member's `roleId` by hand, because that would make them a super admin.
- **Escalation guard** ([platform.service.js](server/src/services/platform.service.js)): staff can only grant permissions they hold, cannot change their own role or status, and cannot manage people or roles with more access than they have.
- Any action permission includes the module's `view`. Role changes apply to open sessions on the next request; deactivating someone also revokes their refresh tokens.
- Deactivating a pending invite kills its link; activating that person again sends a new one. A role can be deleted only when nobody has it.
- **User directory** (`GET /admin/directory`): read-only search across every firm's users by name, email or firm.
- Demo staff login after seeding: `meera@capms.local` (Support Executive), same password as the other demo users.

## System settings

- **Admin > System Settings** (`GET /admin/settings`, `PUT /admin/settings/:section`): General, Company details, Branding, Letters, Email, Payments, File storage, Maintenance. Each section is one document in `settings`; until it is saved, the `.env` values apply. `npm run seed` wipes saved settings along with everything else.
- Server code reads `settings()` from [settings.service.js](server/src/services/settings.service.js), not `env`, for anything on that page. It is cached for 10 seconds, so other API instances pick up a change within that time.
- **Secrets** (SMTP password, Razorpay key and webhook secrets, storage secret key) are encrypted with AES-256-GCM and never returned; the API only says whether one is saved. In an update, blank keeps a secret and `null` removes it. Changing the SMTP server or username, or the Razorpay key ID, requires entering the secret again.
- **Email, Payments and File storage are super-admin only**, whatever the staff role allows: whoever controls them could read password-reset emails, redirect payments or reach every file.
- **Receipts** keep the seller details they were issued with, so later changes to the company details don't rewrite them.
- **Maintenance mode** returns `503 MAINTENANCE` to everyone except platform admins. Firm sessions are kept and resume afterwards.
- `GET /settings/public` (no login) gives the client the app name, support contacts, date format, timezone, currency and maintenance notice.

## Admin dashboard

- `GET /admin/dashboard` returns company counts, firms by plan and expiring plans to people with `companies.view`, and revenue and recent payments to people with `payments.view`. Parts a person may not see are `null`.
- Revenue is what was collected minus refunds, GST included, for the last 12 months in the platform time zone. A refund counts in the month it was made. Only the platform currency is charted; other currencies are totalled in a note.
- "Expiring soon" means live plans ending within 14 days, plus those in their grace period. The Companies filter uses the same rule.

## Audit log

- `GET /admin/audit-logs` (filters: `action` as one action or a group key, `person`, `firm`, `companyId`, `from`, `to`) and `/admin/audit-logs/export` (newest 20,000 rows). There is no route that edits or deletes entries.
- To record something, call `audit(req, 'area.action', { entity, entityId, meta })` and add the action with its label to [audit.js](packages/shared/src/audit.js); a test fails if the label is missing. Put old and new values in `meta.changes` with `changesBetween()`. Never put secrets in `meta`.
- Covers sign-ins (including failures), firms, plans, coupons, payments, staff and roles, settings, view-as and CSV exports. During view-as the admin is shown as the actor.
- Date filters here and on Payments mean whole days in the platform time zone. Entries are kept forever.

## Files, branding and letters

- **Files** go through `storage` in [storage.service.js](server/src/services/storage.service.js): `put`, `get`, `remove` and `signedUrl` (short-lived links that work without signing in, so check permissions before creating one). Keys are built by the server and are the same on every driver. Switching location does not copy files: copy them with the same keys first, then confirm in the form.
- **Branding:** main colour (must reach 4.5:1 contrast on white; dark mode derives a lighter shade), footer text, logo, logo for dark backgrounds, tab icon and sign-in picture. Images are checked by content, not name; SVG is refused because it can carry scripts. They are served publicly from `GET /settings/branding/:slot`.
- **Letter templates** (`/admin/letter-templates`): offer, joining, experience and NOC, each with a built-in default that "Reset to default" restores. Saved HTML is rebuilt by [letterHtml.js](server/src/utils/letterHtml.js) from a short list of tags. Placeholders are listed in [letters.js](packages/shared/src/letters.js); unknown or half-formatted ones are refused. Letters for employees are made under **Letters**.
- If `npm install <package> -w server` crashes with `Cannot read properties of null (reading 'location')`, that is an npm bug: add the package to `server/package.json` by hand and run a plain `npm install`.

## Company panel

**Plan & billing** (`/company/plan`, owner only, open even after the plan ends)
- Billing details (state, GSTIN) are asked for before the first payment, because the state decides between CGST + SGST and IGST.
- An upgrade starts at once, with credit for unused time. A cheaper plan is scheduled for the end of the paid period.
- The user and storage limits are enforced by the API. A limit of 0 means none. Only active clients count towards the client limit.
- With the mock gateway, checkout offers a test payment and a simulated failure. Payments are blocked during view-as.

**Employees** (`/company/employees`)
- Pay and bank details are visible to the owner and to roles with `payroll.edit` or `payroll.generate`. Account numbers are encrypted, and the audit log records only which pay fields changed.
- Personal details and documents need `users.edit`. Documents open through links that expire after five minutes.
- The sign-in email is fixed once the invite is accepted. Nobody can manage a person who has more access than they do.

**Roles** (`/company/roles`): nobody can grant a permission they do not hold. Every employee always has the self-service permissions, shown ticked and locked.

**Settings** (`/company/settings`): tabs follow the plan's modules. Letters start from the platform's text until the firm edits them.

## Attendance

- Days are judged by the employee's shift, or the firm's default: late after the grace period, then half day or absent by hours worked. The rules are pure functions in `packages/shared/src/attendance.js`.
- One clock-in and one clock-out per day, in the platform time zone. Shifts cannot cross midnight. The owner is not tracked.
- Optional rules: allowed network addresses, recorded location, and clocking only near a branch. Browsers share a location only over HTTPS or on localhost, and behind a proxy the API must see the real client address.
- People who forget to clock out are closed at the firm's cut-off with their shift's end time (a job runs every 10 minutes).
- Seeing the register needs `attendance.approve`, `attendance.edit` or `attendance.export`. Nobody except a firm login can change or approve their own attendance.

## Leave, work and hours

- **Leave:** each leave year fixes everyone's quota when it starts, so a later change to a leave type does not rewrite the past. Nobody approves their own leave.
- **Tasks:** `tasks.assign`, `tasks.edit` or `tasks.delete` shows everyone's tasks; others see those they were given or made. Compliance due dates are templates in `packages/shared`: **check them against current law before relying on them.** DIR-3 KYC is left out.
- **Timesheets:** weeks run from Monday. Approved hours are locked and can be billed once.

## Billing

- Drafts have no number. Issuing one gives the next number in the financial year (`INV/26-27/00001`), and it cannot be edited afterwards: use a credit note, or cancel it while nothing is paid.
- CGST + SGST or IGST follows the place of supply. The sums are pure functions in [invoice.js](packages/shared/src/invoice.js).
- Reminders to clients are off until the firm sets the number of days in Settings.

## Payroll

- Pay is worked out from the salary, pay components, attendance and unpaid leave ([payroll.js](packages/shared/src/payroll.js)). A run is a draft until it is made final.
- **Have an accountant check the components before the first real run.** PF, ESI and their limits are editable values. Professional tax is one flat amount, though states use slabs. TDS is entered for each employee, not computed. One-off amounts do not attract PF or ESI.

## Drive

- People see what they made and what is shared with them, directly, by role or with everyone. Sharing a folder shares all that is in it, and the strongest access counts. `drive.edit` sees and changes everything.
- Files are up to 25 MB and checked by content. Deleted items stay in the trash for 30 days and use storage until then.

## Letters

- A letter is filled in from the employee's record. It cannot be saved while a `{placeholder}` is left. The salary is only filled in for people who may see pay.
- The employee sees a letter once it has been emailed to them, and from then on its words are fixed.
- PDFs use the built-in fonts, which have no rupee sign (printed as "Rs." or "INR") and no Indian scripts. Names in Devanagari, for example, will not print.

## Reports and exports

Employees, attendance, leave balances, tasks, hours, clients, invoices, payments, ageing, payroll and the bank file can be exported. Admins have **Firm Usage**, which shows counts per firm and never a firm's clients or money.

## Phase 1 decisions (open for review)

- **UI kit**: Tailwind + shadcn-style components (hand-written in `client/src/components/ui`), not MUI.
- **Language**: JavaScript (ESM) across client, server and shared, so shared Zod schemas need no build step.
- **bcryptjs** instead of native `bcrypt`: same algorithm, no native build on Windows or Alpine.
- **One login per email** across the platform.
- **Admin modules** (section 6.6 of the build plan): cross-company read-only reports only. The admin panel has no clients, tasks, attendance or payroll of its own, by decision of 21 December 2026.
