// Leaflet, loaded on demand, and the topographic base map shared by the route maps.
import type * as Leaflet from 'leaflet';

let loading: Promise<typeof Leaflet> | null = null;

export function loadLeaflet(): Promise<typeof Leaflet> {
  loading ??= Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(
    ([mod]) => ((mod as unknown as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet,
  );
  return loading;
}

/** A map with topographic and street tiles, a layer switch and a scale bar. */
export function baseMap(L: typeof Leaflet, el: HTMLElement, options: Leaflet.MapOptions = {}): Leaflet.Map {
  const m = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.25, ...options });
  const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    subdomains: 'abc',
    attribution:
      'Peta: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM · Gaya: © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  });
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  topo.addTo(m);
  L.control.layers({ Topografi: topo, Jalan: osm }, undefined, { position: 'topright' }).addTo(m);
  L.control.scale({ imperial: false }).addTo(m);
  return m;
}
