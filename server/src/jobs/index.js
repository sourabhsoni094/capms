import cron from 'node-cron';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { requestContext } from '../config/context.js';
import { OneTimeToken } from '../models/index.js';
import { autoClockOut } from '../services/attendance.service.js';
import { emptyTrash } from '../services/drive.service.js';
import { openLeaveYears } from '../services/leave.service.js';
import { remindClients } from '../services/invoice.service.js';
import { remindTasks, repeatTasks } from '../services/task.service.js';
import { ensureSettings, settings } from '../services/settings.service.js';
import { runBillingJobs } from '../services/billing/billing.service.js';

/** Scheduled jobs. */
export function startJobs() {
  if (env.isTest) return;

  // Billing: scheduled downgrades, expiry after grace, 7/3/1-day reminders. Hourly so a missed
  // run (restart) is caught soon; every step is idempotent.
  cron.schedule('5 * * * *', () =>
    runBillingJobs()
      .then((stats) => logger.info(stats, 'job: billing'))
      .catch((err) => logger.error({ err }, 'job failed: billing')),
  );

  // Attendance: close forgotten days soon after each firm's cut-off time.
  cron.schedule('*/10 * * * *', () =>
    autoClockOut()
      .then((stats) => stats.closed && logger.info(stats, 'job: auto clock-out'))
      .catch((err) => logger.error({ err }, 'job failed: auto clock-out')),
  );

  // Leave: fix each firm's quotas once its leave year starts. Daily, so a missed day is caught.
  cron.schedule('20 1 * * *', () =>
    openLeaveYears()
      .then((stats) => stats.opened && logger.info(stats, 'job: leave year'))
      .catch((err) => logger.error({ err }, 'job failed: leave year')),
  );

  // Drive: delete what has been in the trash long enough.
  cron.schedule('40 2 * * *', () =>
    emptyTrash()
      .then((stats) => stats.deleted && logger.info(stats, 'job: drive trash'))
      .catch((err) => logger.error({ err }, 'job failed: drive trash')),
  );

  // Tasks: make the next one of everything that repeats. Hourly, so a missed run is caught soon.
  cron.schedule('25 * * * *', () =>
    repeatTasks()
      .then((stats) => stats.made && logger.info(stats, 'job: repeating tasks'))
      .catch((err) => logger.error({ err }, 'job failed: repeating tasks')),
  );

  // In the morning where the firms are: tasks that are due, and overdue invoices.
  const morning = (time, name, job) =>
    cron.schedule(
      time,
      () =>
        job()
          .then((stats) => logger.info(stats, `job: ${name}`))
          .catch((err) => logger.error({ err }, `job failed: ${name}`)),
      { timezone: settings().general.timezone },
    );
  ensureSettings()
    .then(() => {
      morning('0 8 * * *', 'task reminders', remindTasks);
      morning('0 10 * * *', 'invoice reminders', remindClients);
    })
    .catch((err) => logger.error({ err }, 'jobs not scheduled: reminders'));

  // Housekeeping: drop used one-time tokens older than a day (TTL index handles expired ones).
  cron.schedule('15 3 * * *', () =>
    cleanupTokens()
      .then((stats) => logger.info(stats, 'job: one-time token cleanup'))
      .catch((err) => logger.error({ err }, 'job failed: token cleanup')),
  );
}

async function cleanupTokens() {
  const res = await requestContext.runUnscoped(() => OneTimeToken.deleteMany({ usedAt: { $lt: new Date(Date.now() - 86_400_000) } }));
  return { deleted: res.deletedCount };
}

/** Every job, in the order a day needs them. Each is safe to run late or more than once. */
const ALL_JOBS = {
  billing: runBillingJobs,
  autoClockOut,
  leaveYears: openLeaveYears,
  driveTrash: emptyTrash,
  repeatTasks,
  taskReminders: remindTasks,
  invoiceReminders: remindClients,
  tokenCleanup: cleanupTokens,
};

/**
 * Runs every job once, one after another, for hosts with no long-running server (Vercel Cron
 * calls it daily). One failing job does not stop the rest.
 */
export async function runAllJobs() {
  await ensureSettings();
  const results = {};
  for (const [name, job] of Object.entries(ALL_JOBS)) {
    try {
      results[name] = await job();
    } catch (err) {
      logger.error({ err }, `job failed: ${name}`);
      results[name] = { failed: true };
    }
  }
  logger.info(results, 'jobs: daily run');
  return results;
}
