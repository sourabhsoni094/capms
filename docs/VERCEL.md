# Deploying CAPMS on Vercel

Everything runs on one Vercel project: the React app as static files, and the whole Express API as one
Vercel Function at `/api`. The database is MongoDB Atlas and uploaded files go to S3 or Cloudflare R2,
because Vercel keeps neither a database nor files. For a server you run yourself, see
[DEPLOYMENT.md](DEPLOYMENT.md) instead.

```
https://your-app.vercel.app
 ├── /                    React app (client/dist)
 ├── /api/v1/*            Express API (api/index.js → server/src/vercel-handler.js)
 └── /api/v1/cron/daily   scheduled jobs, called by Vercel Cron once a day
          │
          ├── MongoDB Atlas     (data)
          └── S3 / R2 bucket    (uploads, logos, documents)
```

The app and the API share one address, which the sign-in cookie needs (`SameSite=Strict`). Do not set
`VITE_API_URL`.

## 1. Before the first deploy

1. **MongoDB Atlas**: create a cluster (M0 is fine to start), a database user, and allow `0.0.0.0/0`
   under Network Access, because Vercel has no fixed IP addresses. Copy the connection string, put
   `/capms` before the `?`, and add `&maxPoolSize=10` so many function copies do not run out of
   connections:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/capms?retryWrites=true&w=majority&maxPoolSize=10`
2. **File storage**: create a **private** bucket on Cloudflare R2 or AWS S3 and an access key for it.
3. **Secrets**: make three, and keep a copy of `SETTINGS_ENCRYPTION_KEY` somewhere safe. Without it,
   saved bank accounts and email and payment passwords cannot be read again.
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

## 2. Create the project

In Vercel: **Add New → Project**, import the GitHub repository, and keep **Root Directory** as the
repository root (`./`), not `client`. Everything else comes from `vercel.json`. Add the environment
variables below **before** the first deploy, for Production (and Preview if you use previews).

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGO_URI` | the Atlas string from step 1 |
| `CLIENT_URL` | `https://your-app.vercel.app` (your real domain, no trailing slash). Used in emailed links |
| `JWT_ACCESS_SECRET` | secret 1 |
| `SETTINGS_ENCRYPTION_KEY` | secret 2 |
| `CRON_SECRET` | secret 3. Vercel Cron sends it to `/api/v1/cron/daily`; without it the jobs never run |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from your bucket |
| `S3_REGION` | e.g. `ap-south-1`, or `auto` for R2 |
| `S3_ENDPOINT` | R2 only: `https://<account id>.r2.cloudflarestorage.com` |

Do not set `PORT`, `COOKIE_SECURE` (turned on by itself for an `https://` `CLIENT_URL`) or `VITE_API_URL`.
Email, Razorpay and company details are set later in **System Settings**, not here.

## 3. Make the first admin

There is no shell on Vercel, so run this on your own computer against the Atlas database. It prints a
link to set the password, valid for 15 minutes. The demo seed never runs in production.

```bat
cd /d D:\CAPMS
set "MONGO_URI=<the Atlas string>"
set "CLIENT_URL=https://your-app.vercel.app"
node --env-file=server/.env server/src/createAdmin.js "Your Name" you@example.com
```

Close that window afterwards, so a later `npm run seed` there cannot wipe the live database.

## 4. Check it

1. `https://your-app.vercel.app/api/v1/health` answers `"status":"ok"`.
2. Sign in, open an inner page and reload it: it should load, not show a 404.
3. **System Settings**: fill in company details, email (SMTP) and file storage, and use each test button.
4. Razorpay: add the webhook `https://your-app.vercel.app/api/v1/webhooks/razorpay` and save its secret
   in System Settings.
5. **Project → Settings → Cron Jobs**: run `/api/v1/cron/daily` once by hand. Its log lists every job;
   none should say `failed`.

## How the scheduled jobs run

On a normal server, `node-cron` runs the jobs inside the API. A Vercel Function only runs during a
request, so `vercel.json` has Vercel Cron call `/api/v1/cron/daily` once a day at 02:00 UTC
(07:30 IST). On the Hobby plan Vercel may run it any time within that hour. Each run does every job in
turn: billing (downgrades, expiry, reminders), auto clock-out, leave year, Drive trash, repeating tasks,
task and invoice reminders, and token cleanup. All of them are safe to run late or twice.

The differences from a normal server:

| Job | Normal server | Vercel (daily) |
|---|---|---|
| Billing expiry and reminders | hourly | once a day |
| Auto clock-out | every 10 minutes | once a day. The shift end is still recorded, not the run time, so hours stay correct |
| Repeating tasks | hourly | once a day |
| Task / invoice reminders | 08:00 / 10:00 firm time | about 07:30 IST, together |

On a **Pro** plan you can call it more often, e.g. `"schedule": "5 * * * *"` for hourly. Every job is
safe to repeat.

## Limits on Vercel

- **Uploads over about 4 MB fail.** Vercel refuses request bodies over 4.5 MB before they reach the API.
  Drive allows 25 MB and documents 10 MB on a normal server, so larger files cannot be uploaded here
  until uploads go straight from the browser to the bucket.
- **Sign-in rate limits count per function copy**, not across the whole site, so they are looser than on
  one server.
- **The first request after a quiet spell is slower** (about 1 to 3 seconds) while a function starts and
  connects to Atlas.
- **The Hobby plan is for non-commercial use.** A firm using it for real work needs Pro.

## When something goes wrong

Look in **Deployments → (latest) → Functions / Logs** first.

| What you see | Cause |
|---|---|
| `Invalid environment configuration` in the logs | a required variable is missing or too short (secrets need 32+ characters) |
| `MongooseServerSelectionError` | Atlas Network Access lacks `0.0.0.0/0`, or the password in `MONGO_URI` needs URL-encoding |
| `File storage is not available` | `STORAGE_DRIVER` is still `local`, or the bucket keys are wrong. Use the storage test in System Settings |
| Signed out after every reload | you opened a different address than `CLIENT_URL`, or `VITE_API_URL` is set |
| `413` / `FUNCTION_PAYLOAD_TOO_LARGE` on upload | the file is over Vercel's 4.5 MB limit |
| Cron job shows 401 | `CRON_SECRET` is not set in Vercel, or was added after the last deploy |

## Files that make this work

| File | What it does |
|---|---|
| `vercel.json` | build, `/api` and page rewrites, daily cron, security headers |
| `api/index.js` | the Vercel Function; hands every `/api` request to Express |
| `server/src/vercel-handler.js` | connects to MongoDB once per function copy, then runs the app |
| `.vercelignore` | keeps `.env` files, uploads and tests out of the upload and the function |
