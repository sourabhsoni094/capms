import cron from 'node-cron';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { requestContext } from '../config/context.js';
import { OneTimeToken } from '../models/index.js';
import { runBillingJobs } from '../services/billing/billing.service.js';

/** Scheduled jobs. Phase 2+ adds plan expiry, reminders, attendance auto clock-out. */
export function startJobs() {
  if (env.isTest) return;

  // Billing: scheduled downgrades, expiry after grace, 7/3/1-day reminders. Hourly so a missed
  // run (restart) is caught soon; every step is idempotent.
  cron.schedule('5 * * * *', () =>
    runBillingJobs()
      .then((stats) => logger.info(stats, 'job: billing'))
      .catch((err) => logger.error({ err }, 'job failed: billing')),
  );

  // Housekeeping: drop used one-time tokens older than a day (TTL index handles expired ones).
  cron.schedule('15 3 * * *', () =>
    requestContext.runUnscoped(async () => {
      const res = await OneTimeToken.deleteMany({ usedAt: { $lt: new Date(Date.now() - 86_400_000) } });
      logger.info({ deleted: res.deletedCount }, 'job: one-time token cleanup');
    }).catch((err) => logger.error({ err }, 'job failed: token cleanup')),
  );
}
