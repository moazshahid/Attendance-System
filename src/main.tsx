// Read the sign-in link details before anything else touches the address bar.
import './lib/initialUrl';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyLang } from './i18n';
import { initTheme } from './lib/theme';
import './styles/index.css';

initTheme();
applyLang();

// After an update, a page still open on the old version may ask for files that no longer
// exist: load the new version instead of showing a broken screen.
window.addEventListener('vite:preloadError', () => {
  const k = 'att-reloaded';
  if (sessionStorage.getItem(k)) return;
  sessionStorage.setItem(k, '1');
  window.location.reload();
});

// Offline support: the service worker keeps the app's files on the device (production only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
