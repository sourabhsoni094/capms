# CAPMS: CA Practice Management (multi-tenant SaaS, MERN)

Practice management for Chartered Accountant firms. The platform **Admin** sells plans; **Company** accounts (CA firms) run their staff, clients, work and billing; **Employees** do their daily work.

The build plan is in [`ca-practice-build-prompt.md`](ca-practice-build-prompt.md) (10 phases). This README tracks what is built.

Build order (changed at the owner's request): **Admin panel first, module by module, then Company, then Employee.**

| Step | Scope | Status |
|---|---|---|
| Foundation | Monorepo, Docker, auth (login, refresh, logout, forgot/reset, invite, 2FA), role guards, layouts | **Done** |
| Admin 1 | Plans (CRUD, modules per plan, limits, activate/deactivate, delete guard) + Coupons | **Done** |
| Admin 2 | Companies: list, view, activate/suspend, assign/override plan, view-as, usage | **Done** |
| Admin 3 | Payments & subscriptions (Razorpay interface + mock provider, webhook, expiry job, receipts) | **Done** |
| Admin 4 | Platform users & roles: staff invites, roles with a permission checklist, user directory | **Done** |
| Admin 5 | System settings: general, branding, letters, email, payments, file storage, maintenance | **Done** |
| Admin 6-7 | Audit log, Admin dashboard | Planned |
| Company, then Employee | Employees/roles, attendance/leave, clients/tasks/calendar, timesheet/billing, payroll, drive, letters | Planned |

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

Requires Node 20+ (tested on 22).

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
- **Signup**: register firm -> verify email -> sign in. With no plan yet, the firm has *billing-only* access, and Phase 2 adds plan checkout there.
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

## Files, branding and letters

- **Files** go through `storage` in [storage.service.js](server/src/services/storage.service.js): `put`, `get`, `remove` and `signedUrl` (short-lived links that work without signing in, so check permissions before creating one). Keys are built by the server and are the same on every driver. Switching location does not copy files: copy them with the same keys first, then confirm in the form.
- **Branding:** main colour (must reach 4.5:1 contrast on white; dark mode derives a lighter shade), footer text, logo, logo for dark backgrounds, tab icon and sign-in picture. Images are checked by content, not name; SVG is refused because it can carry scripts. They are served publicly from `GET /settings/branding/:slot`.
- **Letter templates** (`/admin/letter-templates`): offer, joining, experience and NOC, each with a built-in default that "Reset to default" restores. Saved HTML is rebuilt by [letterHtml.js](server/src/utils/letterHtml.js) from a short list of tags. Placeholders are listed in [letters.js](packages/shared/src/letters.js); unknown or half-formatted ones are refused. Generating letters for employees comes with the Company Letters module (C14).
- If `npm install <package> -w server` crashes with `Cannot read properties of null (reading 'location')`, that is an npm bug: add the package to `server/package.json` by hand and run a plain `npm install`.

## Phase 1 decisions (open for review)

- **UI kit**: Tailwind + shadcn-style components (hand-written in `client/src/components/ui`), not MUI.
- **Language**: JavaScript (ESM) across client, server and shared, so shared Zod schemas need no build step.
- **bcryptjs** instead of native `bcrypt`: same algorithm, no native build on Windows or Alpine.
- **One login per email** across the platform.
- **Admin modules** (section 6.6 of the build plan): read as the platform's own internal team plus cross-company read-only reports, as the plan suggests. Confirm this against the existing system.
