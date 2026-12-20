import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { formatDateIn } from '@capms/shared';
import { useSettingsStore } from '@/stores/settings';

export const cn = (...inputs) => twMerge(clsx(inputs));

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

export const formatDateTime = (value) => formatDateIn(value, { ...useSettingsStore.getState(), time: true });

/** In the platform timezone and date format (System Settings). */
export const formatDate = (value) => formatDateIn(value, useSettingsStore.getState());

/** A calendar day ("yyyy-mm-dd"), which no time zone may shift. */
export const formatDay = (day) => formatDateIn(day, { ...useSettingsStore.getState(), timezone: 'UTC' });

/** Today as "yyyy-mm-dd" in the platform timezone. */
export const todayKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: useSettingsStore.getState().timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const formatSize = (bytes) => (bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`);

export function formatMoney(amount, currency = 'INR') {
  if (amount == null) return '-';
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: amount % 1 ? 2 : 0,
  }).format(amount);
}
