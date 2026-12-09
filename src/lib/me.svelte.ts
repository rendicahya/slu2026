// "Ini saya": the visitor's own BIB, kept on this device only (localStorage), never sent anywhere.
import { CATEGORIES, type Category } from './race';

export interface Me {
  cat: Category;
  bib: string;
  name: string;
}

const KEY = 'lawu-splits-me';

function load(): Me | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && CATEGORIES.includes(v.cat) && typeof v.bib === 'string' && typeof v.name === 'string') return v;
  } catch {
    /* storage blocked or corrupt */
  }
  return null;
}

class MeState {
  current = $state<Me | null>(typeof localStorage === 'undefined' ? null : load());

  constructor() {
    // Keep several open tabs in step.
    if (typeof window !== 'undefined') addEventListener('storage', (e) => e.key === KEY && (this.current = load()));
  }

  set(m: Me) {
    this.current = m;
    try {
      localStorage.setItem(KEY, JSON.stringify(m));
    } catch {
      /* private mode: kept for this visit only */
    }
  }

  clear() {
    this.current = null;
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }

  is(cat: Category, bib: string | null | undefined): boolean {
    return !!bib && this.current?.cat === cat && this.current.bib === bib;
  }

  /** The saved BIB when it belongs to this category. */
  bibIn(cat: Category): string | null {
    return this.current?.cat === cat ? this.current.bib : null;
  }
}

export const me = new MeState();

/** "Budi S." for tight labels. */
export function shortName(name: string): string {
  const w = name.split(' ').filter(Boolean);
  return w.length > 1 ? `${w[0]} ${w[1][0]}.` : name;
}
