// Installing the site as an app, and whether it works offline. The service worker itself is
// built by vite.config.ts (dist/sw.js) and only registered in production builds.

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

class InstallState {
  /** Chrome/Edge/Android: the browser's own install prompt, once it offers one. */
  prompt = $state.raw<InstallPrompt | null>(null);
  /** Running as an installed app. */
  installed = $state(standalone());
  online = $state(navigator.onLine);
  /** The service worker is active: everything needed is cached. */
  offlineReady = $state(false);
  /** iPhone/iPad Safari has no prompt: installing goes through the share sheet. */
  readonly ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  constructor() {
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.prompt = e as InstallPrompt;
    });
    addEventListener('appinstalled', () => {
      this.installed = true;
      this.prompt = null;
    });
    addEventListener('online', () => (this.online = true));
    addEventListener('offline', () => (this.online = false));
    matchMedia('(display-mode: standalone)').addEventListener('change', () => (this.installed = standalone()));

    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`)
        .catch(() => {});
      navigator.serviceWorker.ready.then(() => (this.offlineReady = true));
    }
  }

  get canPrompt(): boolean {
    return !this.installed && this.prompt !== null;
  }

  async install(): Promise<void> {
    const p = this.prompt;
    if (!p) return;
    await p.prompt();
    const { outcome } = await p.userChoice;
    this.prompt = null;
    if (outcome === 'accepted') this.installed = true;
  }
}

export const install = new InstallState();
