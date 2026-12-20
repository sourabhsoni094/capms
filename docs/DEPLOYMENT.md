# Deploying CAPMS

This puts everything on one Linux machine with Docker: the database, the API, the web app with automatic HTTPS, and daily backups. 2 CPUs and 4 GB of memory are a sensible start.

## 1. First start

1. Point your domain's DNS at the machine, and open ports 80 and 443. Keep every other port closed except SSH.
2. Copy the project to the machine, then:

   ```bash
   cp .env.production.example .env.production   # fill in every value
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
   ```

3. Make the first admin. It prints a link to set the password, good for 15 minutes. Run it again for a new link:

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production exec server node src/createAdmin.js "Your Name" you@example.com
   ```

4. Sign in and fill in **System Settings**: your company details and GSTIN, email (SMTP), Razorpay keys, and file storage if you want S3. Use the test buttons there. Until email is set up, no invites or password links can be sent.
5. In the Razorpay dashboard, add the webhook `https://<your domain>/api/v1/webhooks/razorpay` and save its secret in System Settings.
6. Make your plans under **Plans**. The demo data never loads in production.

## 2. Values you must keep

| Value | If it is lost or changed |
|---|---|
| `SETTINGS_ENCRYPTION_KEY` | Saved SMTP and Razorpay passwords and employees' bank accounts cannot be read, not even from a backup |
| `JWT_ACCESS_SECRET` | Everyone's current access ends; they sign in again |
| `MONGO_PASSWORD` | Set on the first start. Changing it here later does not change it in the database |

## 3. Backups

The `backup` service saves the database and the uploaded files every day to `BACKUP_DIR`, and keeps 14 days. **Copy that folder to another machine or cloud storage every day**: a backup on the same disk is lost with it. Backups hold personal and bank data, so encrypt the copy and limit who can open it. With S3 storage, turn on versioning in the bucket, because the files are not in these backups.

```bash
alias dc='docker compose -f docker-compose.prod.yml --env-file .env.production'
dc run --rm backup now                       # back up at once, before every update
dc logs backup                               # look for "BACKUP FAILED"
```

To restore (this replaces the current data):

```bash
dc stop server
dc run --rm --entrypoint sh backup -c 'mongorestore --uri "$MONGO_URI" --archive=/backups/db-<day>.gz --gzip --drop'
dc run --rm --user root --entrypoint sh -v "$PWD/backups:/backups" server -c 'tar -xzf /backups/files-<day>.tar.gz -C uploads && chown -R node:node uploads'
dc start server
```

Try a restore on a spare machine once before you rely on it.

## 4. Updates

```bash
dc run --rm backup now
git pull
dc up -d --build
```

New database indexes are added when the server starts.

## 5. Watching it

- `https://<your domain>/api/v1/health` answers 200 when the API and the database work, and 503 when the database is down. Point an uptime monitor at it.
- `dc ps` shows each part's health. `dc logs -f server` shows requests and errors as JSON lines. Passwords and tokens are left out. Logs are limited to 200 MB for each part.
- Watch the disk: the database, uploads and backups all grow.

## 6. Good to know

- Run only one `server`. The scheduled jobs (plan expiry, reminders, clock-out, repeating tasks) run inside it, so a second copy would run them twice.
- The API trusts one proxy in front of it. If you add a load balancer or CDN, the allowed-network rule for attendance and the sign-in limits will see the wrong address until `trust proxy` in `server/src/app.js` is raised to match.
- To use MongoDB Atlas, change `MONGO_URI` for `server` and `backup` in `docker-compose.prod.yml` and remove the `mongo` service.
- Clocking in with a location needs HTTPS, which this setup has.
