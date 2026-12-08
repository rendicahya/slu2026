// Minimal hash router: #/<page>/<category>[/<bib>], where <bib> may be a comma-separated list (groups)

import { CATEGORIES, type Category } from './race';

export type Page = 'rapor' | 'replay' | 'grup' | 'prediksi' | 'rencana' | 'lomba' | 'analisis' | 'data';
const PAGES: Page[] = ['rapor', 'replay', 'grup', 'prediksi', 'rencana', 'lomba', 'analisis', 'data'];

export interface Route {
  page: Page;
  cat: Category;
  bib: string | null;
}

function parse(hash: string): Route {
  const [page, cat, bib] = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return {
    page: PAGES.includes(page as Page) ? (page as Page) : 'rapor',
    cat: CATEGORIES.includes(cat as Category) ? (cat as Category) : '50K',
    bib: bib || null,
  };
}

/** BIBs in a route's bib part (one, or a comma-separated group). */
export function bibList(bib: string | null): string[] {
  return bib ? [...new Set(bib.split(',').map((b) => b.trim().replace(/^0+(?=\d)/, '')).filter(Boolean))] : [];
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
