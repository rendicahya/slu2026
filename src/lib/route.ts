// Route geometry (built by scripts/build_routes.py) and a runner's estimated position on it.
import type { Category, Runner } from './race';

export interface Route {
  cat: Category;
  source: string;
  lat: number[];
  lon: number[];
  ele: number[];
  /** Distance along the track, km. */
  km: number[];
  /** Point index of each gate, in gate order. */
  gates: number[];
  /** Effort-distance along the track: km plus 1 km per 100 m of climbing. */
  effort: number[];
}

interface RawRoute {
  cat: string;
  source: string;
  lat: number[];
  lon: number[];
  ele: number[];
  km: number[];
  gates: number[];
}

/** Metres of climbing that cost as much time as one flat kilometre (Naismith-style). */
export const CLIMB_PER_KM = 100;

export function parseRoute(raw: RawRoute): Route {
  const effort = [0];
  for (let i = 1; i < raw.km.length; i++) {
    const up = Math.max(0, raw.ele[i] - raw.ele[i - 1]);
    effort.push(effort[i - 1] + (raw.km[i] - raw.km[i - 1]) + up / CLIMB_PER_KM);
  }
  return { ...(raw as Omit<Route, 'effort'>), cat: raw.cat as Category, effort };
}

const cache = new Map<string, Promise<Route>>();

export function loadRoute(cat: Category): Promise<Route> {
  let p = cache.get(cat);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/routes/${cat}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Gagal memuat rute ${cat} (${r.status})`);
        return r.json();
      })
      .then(parseRoute);
    p.catch(() => cache.delete(cat));
    cache.set(cat, p);
  }
  return p;
}

/** Index i with xs[i] <= x < xs[i + 1] (clamped), for ascending xs. */
function bracket(xs: number[], x: number): number {
  let lo = 0;
  let hi = xs.length - 1;
  if (x <= xs[0]) return 0;
  if (x >= xs[hi]) return hi - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface Point {
  lat: number;
  lon: number;
  ele: number;
  km: number;
  /** Fractional point index (i + f): where on the polyline this point lies. */
  at: number;
}

function pointOn(route: Route, xs: number[], x: number): Point {
  const i = bracket(xs, x);
  const span = xs[i + 1] - xs[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (x - xs[i]) / span)) : 0;
  const mix = (a: number[]) => a[i] + (a[i + 1] - a[i]) * f;
  return { lat: mix(route.lat), lon: mix(route.lon), ele: mix(route.ele), km: mix(route.km), at: i + f };
}

/** The point at a distance along the track (km). */
export function pointAtKm(route: Route, km: number): Point {
  return pointOn(route, route.km, km);
}

/** Scanned gates in order; a missing start scan is taken as crossing the line with the gun. */
function scans(r: Runner): { gate: number; t: number }[] {
  const known: { gate: number; t: number }[] = [];
  r.t.forEach((x, i) => {
    if (x !== null) known.push({ gate: i, t: x });
  });
  if (!known.length || known[0].gate !== 0) known.unshift({ gate: 0, t: Math.min(0, known[0]?.t ?? 0) });
  return known;
}

export type Phase = 'before' | 'moving' | 'stopped' | 'finished';

export interface Position extends Point {
  phase: Phase;
  /** Last gate reached (scanned or passed by interpolation), -1 before the start. */
  gate: number;
  /** Next gate with a scan, or null after the last scan. */
  next: number | null;
}

/**
 * A runner's estimated position at time t (seconds since the gun). Between two scanned
 * gates the runner moves at a steady effort pace: climbs take longer than flats. Without a
 * start scan the runner is assumed to cross the line with the gun. After the last scan the
 * runner stays there (finished, or stopped for a non-finisher).
 */
export function positionAt(route: Route, r: Runner, t: number, finished: boolean): Position {
  const known = scans(r);
  const at = (gate: number) => route.effort[route.gates[gate]];

  if (t <= known[0].t) {
    return { ...pointOn(route, route.effort, at(0)), phase: 'before', gate: -1, next: known[0].gate };
  }
  const last = known[known.length - 1];
  if (t >= last.t) {
    const phase: Phase = finished && last.gate === r.t.length - 1 ? 'finished' : 'stopped';
    return { ...pointOn(route, route.effort, at(last.gate)), phase, gate: last.gate, next: null };
  }
  let k = 0;
  while (known[k + 1].t <= t) k++;
  const a = known[k];
  const b = known[k + 1];
  const f = (t - a.t) / (b.t - a.t);
  const p = pointOn(route, route.effort, at(a.gate) + f * (at(b.gate) - at(a.gate)));
  // Gates between a and b that were not scanned count as passed once the point is beyond them.
  let gate = a.gate;
  for (let g = a.gate + 1; g < b.gate; g++) if (route.gates[g] <= p.at) gate = g;
  return { ...p, phase: 'moving', gate, next: b.gate };
}

/** The point at an effort-distance along the track. */
export function pointAtEffort(route: Route, effort: number): Point {
  return pointOn(route, route.effort, effort);
}

/**
 * A runner's scans prepared for replaying the whole field: the same model as positionAt,
 * without re-reading the splits on every frame.
 */
export interface Track {
  runner: Runner;
  /** Scanned gates, in order (a missing start scan is the gun). */
  gates: number[];
  /** Seconds since the gun at each of those gates. */
  ts: number[];
  /** Effort-distance at each of those gates. */
  es: number[];
  /** Whether the last scan is the finish line. */
  finishes: boolean;
}

export function trackOf(route: Route, r: Runner): Track {
  const known = scans(r);
  return {
    runner: r,
    gates: known.map((k) => k.gate),
    ts: known.map((k) => k.t),
    es: known.map((k) => route.effort[route.gates[k.gate]]),
    finishes: known[known.length - 1].gate === route.gates.length - 1,
  };
}

export interface TrackState {
  phase: Phase;
  /** Effort-distance along the track. */
  e: number;
  /** Next scanned gate while moving, else null. */
  next: number | null;
}

/** Where a track is at time t; agrees with positionAt (finished = reached the finish line). */
export function trackAt(tr: Track, t: number): TrackState {
  const { ts, es } = tr;
  const n = ts.length - 1;
  if (t <= ts[0]) return { phase: 'before', e: es[0], next: tr.gates[0] };
  if (t >= ts[n]) return { phase: tr.finishes ? 'finished' : 'stopped', e: es[n], next: null };
  let k = 0;
  while (ts[k + 1] <= t) k++;
  const f = (t - ts[k]) / (ts[k + 1] - ts[k]);
  return { phase: 'moving', e: es[k] + f * (es[k + 1] - es[k]), next: tr.gates[k + 1] };
}

export interface Standing {
  track: Track;
  state: TrackState;
}

/**
 * The live order at time t: finishers by finish time, then everyone still on course by how
 * far along they are. Runners past their last scan without finishing have left the race.
 */
export function standings(tracks: Track[], states: TrackState[]): Standing[] {
  const out: Standing[] = [];
  tracks.forEach((track, i) => {
    if (states[i].phase !== 'stopped') out.push({ track, state: states[i] });
  });
  const fin = (s: Standing) => s.track.ts[s.track.ts.length - 1];
  return out.sort((a, b) => {
    const fa = a.state.phase === 'finished';
    const fb = b.state.phase === 'finished';
    if (fa !== fb) return fa ? -1 : 1;
    if (fa) return fin(a) - fin(b);
    return b.state.e - a.state.e;
  });
}

export interface SegmentShape {
  /** Length along the track, km. */
  km: number;
  /** Metres climbed and descended. */
  gain: number;
  loss: number;
  kind: 'up' | 'down' | 'mixed';
}

/** Metres per km of climbing (or descending) that make a segment count as uphill (downhill). */
export const STEEP = 40;

/**
 * The terrain between two gates. A segment is uphill when it climbs at least STEEP m per km
 * and at least twice as much as it descends; downhill the other way round.
 */
export function segmentShape(route: Route, from: number, to: number): SegmentShape {
  const a = route.gates[from];
  const b = route.gates[to];
  let gain = 0;
  let loss = 0;
  for (let i = a + 1; i <= b; i++) {
    const d = route.ele[i] - route.ele[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  const km = route.km[b] - route.km[a];
  const kind = km > 0 && gain / km >= STEEP && gain >= 2 * loss ? 'up' : km > 0 && loss / km >= STEEP && loss >= 2 * gain ? 'down' : 'mixed';
  return { km, gain, loss, kind };
}

export interface Density {
  /** Seconds between rows. */
  step: number;
  /** Kilometres per column. */
  bin: number;
  rows: number;
  cols: number;
  /** Runners on course in each (time row, km column) cell: counts[row * cols + col]. */
  counts: Uint16Array;
  max: number;
}

/**
 * How many runners were on each stretch of the course over time, from the estimated
 * positions the replay uses. Runners before the start, finished or stopped are not counted.
 */
export function density(route: Route, tracks: Track[], step: number, bin: number): Density {
  const total = route.km[route.km.length - 1];
  const end = tracks.reduce((m, tr) => Math.max(m, tr.ts[tr.ts.length - 1]), 0);
  const rows = Math.max(1, Math.ceil(end / step));
  const cols = Math.max(1, Math.ceil(total / bin));
  const counts = new Uint16Array(rows * cols);
  let max = 0;
  for (let row = 0; row < rows; row++) {
    const t = (row + 0.5) * step;
    for (const tr of tracks) {
      const s = trackAt(tr, t);
      if (s.phase !== 'moving') continue;
      const col = Math.min(cols - 1, Math.floor(pointOn(route, route.effort, s.e).km / bin));
      const v = ++counts[row * cols + col];
      if (v > max) max = v;
    }
  }
  return { step, bin, rows, cols, counts, max };
}

export interface Hotspot {
  row: number;
  col: number;
  count: number;
}

/**
 * The busiest cells, at most one per stretch of course: after picking a cell, its neighbours
 * within `apart` km are skipped. Cells nearer the start than `skipKm` are left out.
 */
export function hotspots(d: Density, n: number, apart: number, skipKm = 0): Hotspot[] {
  const cells: Hotspot[] = [];
  for (let row = 0; row < d.rows; row++)
    for (let col = 0; col < d.cols; col++) {
      const count = d.counts[row * d.cols + col];
      if (count && col * d.bin >= skipKm) cells.push({ row, col, count });
    }
  cells.sort((a, b) => b.count - a.count);
  const out: Hotspot[] = [];
  for (const c of cells) {
    if (out.some((o) => Math.abs(o.col - c.col) * d.bin < apart)) continue;
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

/** Time (seconds since the gun) when the runner was estimated to be at a given km, or null. */
export function timeAtKm(route: Route, r: Runner, km: number): number | null {
  const target = pointOn(route, route.km, km);
  const i = Math.floor(target.at);
  const eff = route.effort[i] + (route.effort[Math.min(i + 1, route.effort.length - 1)] - route.effort[i]) * (target.at - i);
  const known = scans(r);
  for (let k = 0; k + 1 < known.length; k++) {
    const ea = route.effort[route.gates[known[k].gate]];
    const eb = route.effort[route.gates[known[k + 1].gate]];
    if (eff >= ea && eff <= eb) return known[k].t + ((eff - ea) / (eb - ea || 1)) * (known[k + 1].t - known[k].t);
  }
  return null;
}
