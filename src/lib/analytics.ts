// Google Tag Manager. Tags (GA4 etc.) are configured in the GTM container, not here.
// The site uses a hash router; GTM's History Change trigger and GA4's history-based
// page views pick up hash changes, and every change is also pushed as `route_change`.

const GTM_ID = 'GTM-MSVWC2GV';

declare global {
  interface Window {
    dataLayer: unknown[];
  }
}

function routeChange() {
  const path = '/' + location.hash.replace(/^#\/?/, '');
  window.dataLayer.push({ event: 'route_change', page_path: path === '/' ? '/beranda' : path });
}

export function initAnalytics() {
  if (!GTM_ID || !import.meta.env.PROD) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(s);
  addEventListener('hashchange', routeChange);
}
