export type Theme = 'light' | 'dark';

const KEY = 'theme';
const media = matchMedia('(prefers-color-scheme: dark)');

function stored(): Theme | null {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute(
    'content',
    t === 'dark' ? '#1b1d21' : '#ffffff',
  );
}

class ThemeState {
  current = $state<Theme>((document.documentElement.dataset.theme as Theme | undefined) ?? 'light');

  constructor() {
    // Follow the system setting until the user picks a theme themselves.
    media.addEventListener('change', (e) => {
      if (stored() === null) this.set(e.matches ? 'dark' : 'light', false);
    });
    // Pace bands and reports print on white paper whatever the screen theme.
    let before: Theme | null = null;
    addEventListener('beforeprint', () => {
      before = this.current;
      apply('light');
    });
    addEventListener('afterprint', () => {
      if (before) apply(before);
      before = null;
    });
  }

  set(t: Theme, remember = true) {
    this.current = t;
    apply(t);
    if (remember) {
      try {
        localStorage.setItem(KEY, t);
      } catch {
        /* private mode: the choice lasts for this visit only */
      }
    }
  }

  toggle() {
    this.set(this.current === 'dark' ? 'light' : 'dark');
  }
}

export const theme = new ThemeState();
