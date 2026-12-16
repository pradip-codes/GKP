// Polyfill/stub window.TraceIQ for MSG91 SDK optional chaining support
if (typeof window !== 'undefined' && typeof window.TraceIQ === 'undefined') {
  window.TraceIQ = {
    track: function () {},
    page: function () {},
    identify: function () {},
  };
}

// Silence known third-party widget spam/harmless warnings in console
const origLog = console.log;
const origWarn = console.warn;
const origError = console.error;

const SPAM_PATTERNS = [
  'MSG91_SDK_Load',
  'Widget initialized in container',
  'MSG91_Captcha_Init',
  'Slow network is detected',
  'recaptchacompat disabled',
  'hCaptcha was already rendered',
  'Timer \'MSG91_Captcha_Verify\' already exists',
  'TCaptcha verified',
  'TCaptcha verification cleared/expired',
  'MSG91_Captcha_Verify',
  'AxiosError: Request failed with status code 401',
  'status code 401',
  'Unauthorized',
  'TraceIQ is not defined',
  'TraceIQ',
  'Data size is large for RSA encryption',
  'hybrid encryption',
  'cdn.tailwindcss.com'
];

const shouldSuppress = (args) => {
  return args.some(arg => {
    if (typeof arg === 'string') {
      return SPAM_PATTERNS.some(pat => arg.includes(pat));
    }
    if (arg instanceof Error || (arg && typeof arg.message === 'string')) {
      const msg = arg.message;
      return SPAM_PATTERNS.some(pat => msg.includes(pat));
    }
    return false;
  });
};

console.log = function (...args) {
  if (shouldSuppress(args)) return;
  origLog.apply(console, args);
};

console.warn = function (...args) {
  if (shouldSuppress(args)) return;
  origWarn.apply(console, args);
};

console.error = function (...args) {
  if (shouldSuppress(args)) return;
  origError.apply(console, args);
};

const origTime = console.time;
const origTimeEnd = console.timeEnd;

console.time = function (label) {
  if (label && (label.includes('MSG91') || label.includes('Captcha') || label.includes('TCaptcha'))) return;
  if (typeof origTime === 'function') origTime.call(console, label);
};

console.timeEnd = function (label) {
  if (label && (label.includes('MSG91') || label.includes('Captcha') || label.includes('TCaptcha'))) return;
  if (typeof origTimeEnd === 'function') origTimeEnd.call(console, label);
};

// Auto-reload guard: chunk/module load failures after a new deployment may
// require ONE reload to fetch the latest build — but a persistently failing
// asset must NEVER trigger an infinite reload loop. The guard flag lives in
// sessionStorage (survives reloads) and is cleared on each successful window
// 'load', so at most one auto-reload can happen per page load.
const AUTO_RELOAD_GUARD_KEY = 'gkp_auto_reload_guard';
const tryAutoReloadOnce = (reason) => {
  try {
    if (sessionStorage.getItem(AUTO_RELOAD_GUARD_KEY)) {
      console.error(`[AutoReload] Blocked repeated reload (${reason}) — already reloaded once for this page load.`);
      return;
    }
    sessionStorage.setItem(AUTO_RELOAD_GUARD_KEY, String(Date.now()));
    console.warn(`[AutoReload] ${reason}. Reloading once to fetch latest build bundle...`);
    window.location.reload();
  } catch (e) {
    // sessionStorage unavailable — skip reload entirely to guarantee no loop.
    console.error('[AutoReload] sessionStorage unavailable; skipping reload to prevent loop.');
  }
};

window.addEventListener('load', () => {
  try { sessionStorage.removeItem(AUTO_RELOAD_GUARD_KEY); } catch (e) {}
});

// Automatically reload page when a Vite module preload or chunk hash error occurs due to new build deployments
window.addEventListener('vite:preload-error', (event) => {
  event.preventDefault();
  tryAutoReloadOnce('Vite module preload error detected');
});

window.addEventListener('error', (event) => {
  if (event.target && (event.target.tagName === 'SCRIPT' || event.target.tagName === 'LINK')) {
    const src = event.target.src || event.target.href;
    if (src && (src.includes('/assets/') || src.includes('.js'))) {
      tryAutoReloadOnce('Script chunk load error detected');
    }
  }
}, true);

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './app/App.jsx'
import './app/i18n';
import { preloadMsg91SDK } from './app/msg91Init';
import { initGlobalFormPersistence } from './utils/formPersist';

// Load MSG91 SDK script once at app startup
preloadMsg91SDK();

// Initialize automatic page reload form persistence for all input fields across the website
initGlobalFormPersistence();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)