// Google Analytics 4 via gtag.js. The site uses a hash router, which GA4 does not split
// into pages (it drops the #fragment), so page views are sent by hand on load and on
// every hashchange, with the route as the page path.
// In GA4, turn off Enhanced measurement → "Page changes based on browser history events"
// so hash changes are not counted twice.

const GA_ID = 'G-BHJ9JV09L6';

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
}

function pageView() {
  const route = location.hash.replace(/^#\/?/, '');
  window.gtag('event', 'page_view', {
    page_title: document.title,
    page_location: location.origin + location.pathname + (route ? `#/${route}` : ''),
    page_path: '/' + (route || 'beranda'),
  });
}

export function initAnalytics() {
  if (!GA_ID || !import.meta.env.PROD) return;
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    // gtag.js reads the arguments object itself, not an array copy.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID, { send_page_view: false });
  pageView();
  addEventListener('hashchange', pageView);
}
