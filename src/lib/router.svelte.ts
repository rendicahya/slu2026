// Minimal hash router: #/<page>/<category>[/<bib>]

import { CATEGORIES, type Category } from './race';

export type Page = 'rapor' | 'replay' | 'prediksi' | 'rencana' | 'lomba' | 'analisis' | 'data';
const PAGES: Page[] = ['rapor', 'replay', 'prediksi', 'rencana', 'lomba', 'analisis', 'data'];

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

export function href(page: Page, cat: Category, bib?: string | null): string {
  return `#/${page}/${cat}${bib ? `/${encodeURIComponent(bib)}` : ''}`;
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
