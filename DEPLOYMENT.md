# CAPMS: Vercel monorepo deployment patch

This patch adds Vercel Node.js Function entrypoints for the existing Express app
and builds the Vite frontend from the repository root.

## Apply

Copy these files into the matching locations in the CAPMS repository:

- `api/index.js`
- `api/[...path].js`
- `server/src/vercel-handler.js`
- `vercel.json`

Do not replace the existing Express app or server startup file.

## Vercel project settings

- Connect the `sourabhsoni094/capms` GitHub repository.
- Set **Root Directory** to the repository root (`.`), not `client`.
- Framework preset: Vite (or leave detected).
- Install command: `npm ci`.
- Build command: `npm run build --workspace @capms/client`.
- Output directory: `client/dist`.
- Use Node.js 20 or newer.

The API entrypoints route `/api` and `/api/*` requests to the existing Express
application. Request body parsing is disabled at the Vercel function boundary
so the app's own middleware can parse JSON and raw webhook bodies in the
correct order.

## Required Vercel environment variables

Set these for Production (and Preview if you test preview deployments):

- `NODE_ENV=production`
- `MONGO_URI=<MongoDB Atlas connection string>`
- `JWT_ACCESS_SECRET=<random secret, at least 32 characters>`
- `SETTINGS_ENCRYPTION_KEY=<random secret, at least 32 characters>`
- `CLIENT_URL=https://<your-production-domain>`
- `CORS_ORIGINS=https://<your-production-domain>`
- `COOKIE_SECURE=true`

The application currently expects `MONGO_URI`; if the MongoDB Marketplace
integration creates a differently named variable, map its connection string
to `MONGO_URI` in Vercel.

Do not commit secrets to GitHub. Use Vercel's Environment Variables UI.

## Important production gaps to resolve before real users

1. The app's `node-cron` jobs are started by the traditional server process.
   They do not run automatically inside Vercel Functions. The hourly billing
   jobs and daily one-time-token cleanup need a scheduled invocation or a
   separate worker. Do not assume they are running after this deployment.
2. The app defaults to local file storage (`STORAGE_DRIVER=local`). Vercel's
   function filesystem is not persistent. Configure the app's S3-compatible
   storage driver with Cloudflare R2 or AWS S3 before relying on uploads.
3. Configure SMTP for production email and Razorpay credentials/webhooks before
   enabling live subscriptions/payments. The default payment provider is mock.
4. Test authentication cookies, CORS, webhook signature verification, uploads,
   billing renewals, and tenant isolation in a Preview deployment before
   switching production traffic.

## Database note

Vercel does not itself host MongoDB. You can provision MongoDB Atlas through
the Vercel Marketplace integration; Atlas remains the database provider.
