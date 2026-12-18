import { create } from 'zustand';
import { DEFAULT_PRIMARY_COLOR } from '@capms/shared';
import { applyBrand } from '@/lib/brand';

/** Full address of an image path the API returned, e.g. "/settings/branding/logoLight?v=..." */
export const assetUrl = (path) => `${import.meta.env.VITE_API_URL || '/api/v1'}${path}`;

/** Public platform settings. Defaults match the server's, for the moment before they load. */
export const useSettingsStore = create((set) => ({
  appName: import.meta.env.VITE_APP_NAME || 'CAPMS',
  supportEmail: '',
  supportPhone: '',
  timezone: 'Asia/Kolkata',
  dateFormat: 'dd MMM yyyy',
  currency: 'INR',
  branding: { primaryColor: DEFAULT_PRIMARY_COLOR, footerText: '', logoLight: null, logoDark: null, favicon: null, loginImage: null },
  maintenance: { enabled: false, message: '' },
  apply: (settings) => {
    document.title = settings.appName;
    if (settings.branding) applyBrand(settings.branding, assetUrl);
    set(settings);
  },
}));
