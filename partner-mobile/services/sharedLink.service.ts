// Customer links shared from the website or the app. When the app is installed the phone opens these
// here instead of the browser. Keep the paths in step with android.intentFilters in app.json.
export const WEBSITE = 'https://gharkapaisa.in';

const LINK = /^https:\/\/gharkapaisa\.in(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i;
const SAFE_PATH = /^\/(apply|share)(\/[A-Za-z0-9_-]{1,128}){1,2}\/?$/;

/** A link to our own website, which expo-router opens through app/+native-intent.tsx. */
export const isWebsiteLink = (url: string): boolean => LINK.test(url || '');

/** Only the customer form pages may load in the in-app form screen. */
export const isFormPath = (path: string): boolean => SAFE_PATH.test((path || '').split('?')[0]);

/** The app screen for a shared website link, or null when the link is not one of ours. */
export const sharedLinkTarget = (url: string): string | null => {
  const m = LINK.exec(url || '');
  if (!m) return null;
  const path = m[1] || '/';
  // This form has its own screen in the app
  const physical = /^\/physical-application\/([A-Za-z0-9_-]{1,128})\/?$/.exec(path);
  if (physical) return `/physical-application?token=${physical[1]}`;
  if (isFormPath(path)) return `/web-form?path=${encodeURIComponent(path + (m[2] || ''))}`;
  return '/';
};
