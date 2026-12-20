import nodemailer from 'nodemailer';
import { formatDateIn } from '@capms/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { settings } from './settings.service.js';

function createTransporter({ host, port, secure, user, pass }) {
  // Dev/test: no SMTP configured -> don't send, log the message instead.
  if (!host) return nodemailer.createTransport({ jsonTransport: true });
  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/** Test hook: last emails sent (only kept outside production). */
export const outbox = [];

export async function sendEmail({ to, subject, html, text, fromName, replyTo, attachments }) {
  const smtp = settings().email;
  const info = await createTransporter(smtp).sendMail({ from: { name: fromName || smtp.fromName, address: smtp.fromEmail }, to, subject, html, text, replyTo, attachments });
  if (!env.isProd) {
    outbox.push({ to, subject, html, text, attachments });
    if (outbox.length > 50) outbox.shift();
    if (!smtp.host) logger.info({ to, subject, text }, 'Email (not sent - SMTP not configured)');
  }
  return info;
}

const layout = (title, body) => `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#f5f6f8;padding:24px">
<div style="max-width:520px;margin:auto;background:#fff;border-radius:8px;padding:28px">
<h2 style="margin-top:0;color:#111">${title}</h2>${body}
<p style="color:#888;font-size:12px;margin-top:28px">Sent by ${escape(settings().general.appName)}. If you did not expect this email you can ignore it.${settings().branding.footerText ? `<br>${escape(settings().branding.footerText)}` : ''}</p>
</div></body></html>`;

const button = (href, label) =>
  `<p><a href="${href}" style="display:inline-block;background:${settings().branding.primaryColor};color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${label}</a></p><p style="font-size:12px;color:#666">Or paste this link into your browser:<br>${href}</p>`;

const escape = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const day = (d) => formatDateIn(d, settings().general);
/** A calendar day ("yyyy-mm-dd") has no time zone, so none may be applied. */
export const plainDay = (d) => formatDateIn(d, { ...settings().general, timezone: 'UTC' });

export const sendTestEmail = (to) =>
  sendEmail({
    to,
    subject: `Test email from ${settings().general.appName}`,
    text: 'Your email settings work.',
    html: layout('It works', '<p>Your email settings work.</p>'),
  });

export const emails = {
  passwordReset: ({ to, name, link }) =>
    sendEmail({
      to,
      subject: 'Reset your password',
      text: `Hi ${name},\n\nReset your password (valid for 15 minutes): ${link}`,
      html: layout('Reset your password', `<p>Hi ${escape(name)},</p><p>This link is valid for 15 minutes.</p>${button(link, 'Reset password')}`),
    }),
  verifyEmail: ({ to, name, link }) =>
    sendEmail({
      to,
      subject: 'Verify your email',
      text: `Hi ${name},\n\nVerify your email to activate your firm account: ${link}`,
      html: layout('Verify your email', `<p>Hi ${escape(name)},</p><p>Confirm your email to activate your firm account.</p>${button(link, 'Verify email')}`),
    }),
  invite: ({ to, name, companyName, link }) =>
    sendEmail({
      to,
      subject: `You're invited to ${companyName}`,
      text: `Hi ${name},\n\n${companyName} has invited you. Set your password (valid for 72 hours): ${link}`,
      html: layout(`Join ${escape(companyName)}`, `<p>Hi ${escape(name)},</p><p>${escape(companyName)} has invited you to their workspace. This link is valid for 72 hours.</p>${button(link, 'Set password')}`),
    }),
  twoFactorCode: ({ to, name, code }) =>
    sendEmail({
      to,
      subject: `Your sign-in code: ${code}`,
      text: `Hi ${name},\n\nYour sign-in code is ${code}. It expires in 10 minutes.`,
      html: layout('Your sign-in code', `<p>Hi ${escape(name)},</p><p style="font-size:28px;letter-spacing:6px;font-weight:bold">${code}</p><p>It expires in 10 minutes.</p>`),
    }),
  passwordChanged: ({ to, name }) =>
    sendEmail({
      to,
      subject: 'Your password was changed',
      text: `Hi ${name},\n\nYour password was just changed. If this wasn't you, reset it immediately.`,
      html: layout('Password changed', `<p>Hi ${escape(name)},</p><p>Your password was just changed. If this wasn't you, reset it immediately.</p>`),
    }),
  attendanceRequested: ({ to, name, employee, date, clockIn, clockOut, reason }) =>
    sendEmail({
      to,
      subject: `${employee} asked for an attendance correction`,
      text: `Hi ${name},\n\n${employee} asks to set ${plainDay(date)} to ${clockIn} - ${clockOut}.\nReason: ${reason}\n\nSign in to approve or reject it: ${env.CLIENT_URL}`,
      html: layout('Attendance correction', `<p>Hi ${escape(name)},</p><p><strong>${escape(employee)}</strong> asks to set <strong>${plainDay(date)}</strong> to ${clockIn} - ${clockOut}.</p><p>Reason: ${escape(reason)}</p>${button(env.CLIENT_URL, 'Review request')}`),
    }),
  attendanceDecided: ({ to, name, date, decision, note, by }) =>
    sendEmail({
      to,
      subject: `Your attendance correction was ${decision}`,
      text: `Hi ${name},\n\n${by} ${decision} your correction for ${plainDay(date)}.${note ? `\nNote: ${note}` : ''}`,
      html: layout('Attendance correction', `<p>Hi ${escape(name)},</p><p>${escape(by)} ${decision} your correction for <strong>${plainDay(date)}</strong>.</p>${note ? `<p>Note: ${escape(note)}</p>` : ''}`),
    }),
  /** Any plain message: `lines` are paragraphs, with a button to the page it is about. */
  notice: ({ to, name, title, lines = [], link, button: label = 'Open' }) =>
    sendEmail({
      to,
      subject: title,
      text: [`Hi ${name},`, title, ...lines, link].filter(Boolean).join('\n\n'),
      html: layout(escape(title), `<p>Hi ${escape(name)},</p>${lines.map((l) => `<p>${escape(l)}</p>`).join('')}${link ? button(link, label) : ''}`),
    }),
  /** From a firm to its client, with the PDF attached. Replies go to the firm. */
  invoice: ({ to, firm, replyTo, client, number, total, balance, dueDate, message, reminder, attachments }) => {
    const title = reminder ? `Payment reminder: invoice ${number}` : `Invoice ${number} from ${firm}`;
    const lines = [
      ...(message ? [message] : []),
      reminder ? `${balance} is still due on invoice ${number}. It was due on ${plainDay(dueDate)}. If you have paid already, please ignore this.` : `Please find attached invoice ${number} for ${total}, due on ${plainDay(dueDate)}.`,
      `Regards,\n${firm}`,
    ];
    return sendEmail({
      to, fromName: firm, replyTo, subject: title, attachments,
      text: [`Dear ${client},`, ...lines].join('\n\n'),
      html: layout(escape(title), `<p>Dear ${escape(client)},</p>${lines.map((l) => `<p>${escape(l).replace(/\n/g, '<br>')}</p>`).join('')}`),
    });
  },
  payslip: ({ to, name, firm, month, attachments }) =>
    sendEmail({
      to, fromName: firm, attachments,
      subject: `Payslip for ${month}`,
      text: `Hi ${name},\n\nYour payslip for ${month} is attached.\n\n${firm}`,
      html: layout(`Payslip for ${escape(month)}`, `<p>Hi ${escape(name)},</p><p>Your payslip for ${escape(month)} is attached.</p><p>${escape(firm)}</p>`),
    }),
  letter: ({ to, name, firm, replyTo, title, attachments }) =>
    sendEmail({
      to, fromName: firm, replyTo, attachments,
      subject: title,
      text: `Hi ${name},\n\nYour letter "${title}" is attached.\n\n${firm}`,
      html: layout(escape(title), `<p>Hi ${escape(name)},</p><p>Your letter "${escape(title)}" is attached.</p><p>${escape(firm)}</p>`),
    }),
  paymentReceived: ({ to, companyName, plan, total, currency, receiptNo, endAt }) =>
    sendEmail({
      to,
      subject: `Payment received - ${receiptNo}`,
      text: `Thank you, ${companyName}. We received ${currency} ${total} for the ${plan} plan. Your subscription runs until ${day(endAt)}. Receipt ${receiptNo} is available under Plan & billing.`,
      html: layout(
        'Payment received',
        `<p>Thank you, ${escape(companyName)}.</p><p>We received <strong>${escape(currency)} ${total}</strong> for the <strong>${escape(plan)}</strong> plan.</p><p>Your subscription runs until <strong>${day(endAt)}</strong>.</p><p>Receipt ${escape(receiptNo)} is available under Plan &amp; billing.</p>`,
      ),
    }),
  planExpiring: ({ to, companyName, plan, daysLeft, endAt, trial }) => {
    const what = trial ? 'trial' : 'plan';
    const title = `Your ${what} ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
    return sendEmail({
      to,
      subject: title,
      text: `Hi ${companyName}, your ${plan} ${trial ? 'trial' : 'subscription'} ends on ${day(endAt)}. Renew from Plan & billing to keep access: ${env.CLIENT_URL}/company/plan`,
      html: layout(
        title,
        `<p>Hi ${escape(companyName)},</p><p>Your <strong>${escape(plan || '')}</strong> ${trial ? 'trial' : 'subscription'} ends on <strong>${day(endAt)}</strong>.</p>${button(`${env.CLIENT_URL}/company/plan`, trial ? 'Choose a plan' : 'Renew now')}`,
      ),
    });
  },
};
