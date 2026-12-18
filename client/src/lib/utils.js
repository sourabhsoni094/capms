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

export function formatMoney(amount, currency = 'INR') {
  if (amount == null) return '-';
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: amount % 1 ? 2 : 0,
  }).format(amount);
}
