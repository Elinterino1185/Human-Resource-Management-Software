import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { BackgroundUploadProvider } from './components/dtr/BackgroundUploadContext';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const host = window.location.hostname.toLowerCase();
  const isLoopbackIp = host === '127.0.0.1' || host === '::1' || host === '[::1]';
  const isDesktop = Boolean(window.desktopApp?.isDesktop);

  if (isLoopbackIp || isDesktop) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      void caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
  } else {
    registerSW({ immediate: true });
  }
}

createRoot(document.getElementById('root')!).render(
  <BackgroundUploadProvider>
    <App />
  </BackgroundUploadProvider>
);
