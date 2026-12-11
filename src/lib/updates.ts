// Keep the installed app on the newest version.
//
// The service worker serves the saved version first and fetches a new one in
// the background, so without this a new version only showed after the app had
// been closed completely and opened again (on an iPhone it can stay open in
// the background for days). Here the app checks for a new version whenever it
// comes back on screen, and reloads once it is installed: right away if no
// sheet is open, otherwise as soon as the sheet is closed, so nothing being
// typed is lost.
// Uses vite-plugin-pwa's registerSW: with registerType 'autoUpdate' it calls
// onNeedReload when an updated service worker has taken over.
import { registerSW } from 'virtual:pwa-register';

const HOUR = 60 * 60 * 1000;

function busy(): boolean {
  return !!document.querySelector('[role="dialog"]');
}

function reloadWhenFree(): void {
  if (!busy()) {
    window.location.reload();
    return;
  }
  const t = window.setInterval(() => {
    if (!busy()) {
      window.clearInterval(t);
      window.location.reload();
    }
  }, 1000);
}

export function keepUpdated(): void {
  if (!('serviceWorker' in navigator)) return;
  registerSW({
    immediate: true,
    onNeedReload: reloadWhenFree,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => {
        if (navigator.onLine !== false) void reg.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
      window.setInterval(check, HOUR);
    },
  });
}
