// Minimal hash router: #/<page>/<category>[/<bib>], where <bib> may be a comma-separated list (groups)

import { CATEGORIES, type Category } from './race';

export type Page = 'beranda' | 'rapor' | 'replay' | 'grup' | 'prediksi' | 'rencana' | 'lomba' | 'analisis' | 'data';
const PAGES: Page[] = ['beranda', 'rapor', 'replay', 'grup', 'prediksi', 'rencana', 'lomba', 'analisis', 'data'];

export interface Route {
  page: Page;
  cat: Category;
  bib: string | null;
}

function parse(hash: string): Route {
  const [page, cat, bib] = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return {
    page: PAGES.includes(page as Page) ? (page as Page) : 'beranda',
    cat: CATEGORIES.includes(cat as Category) ? (cat as Category) : '50K',
    bib: bib || null,
  };
}

/** BIBs in a route's bib part (one, or a comma-separated group). */
export function bibList(bib: string | null): string[] {
  return bib ? [...new Set(bib.split(',').map((b) => b.trim().replace(/^0+(?=\d)/, '')).filter(Boolean))] : [];
}

/** Planner URL part: a target finish time and optionally a runner to compare, "11j30" or "11j30-5300". */
export function planSlug(target: number, bib?: string | null): string {
  const m = Math.round(target / 60);
  return `${Math.floor(m / 60)}j${String(m % 60).padStart(2, '0')}${bib ? `-${bib}` : ''}`;
}

export function parsePlanSlug(v: string | null): { target: number | null; bib: string | null } {
  const m = /^(\d{1,3})j(\d{2})(?:-(\d+))?$/.exec(v ?? '');
  if (m) return { target: (+m[1] * 60 + +m[2]) * 60, bib: m[3] ?? null };
  const b = /^-?(\d+)$/.exec(v ?? '');
  return { target: null, bib: b ? b[1] : null };
}

export function href(page: Page, cat: Category, bib?: string | null): string {
  return `#/${page}/${cat}${bib ? `/${encodeURIComponent(bib).replace(/%2C/g, ',')}` : ''}`;
}

class Router {
  route = $state<Route>(parse(location.hash));

  constructor() {
    addEventListener('hashchange', () => {
      this.route = parse(location.hash);
      window.scrollTo({ top: 0 });
    });
  }

  go(page: Page, cat: Category, bib?: string | null, replace = false) {
    const h = href(page, cat, bib);
    if (replace) {
      history.replaceState(null, '', h);
      this.route = parse(h);
    } else location.hash = h;
  }
}

export const router = new Router();
