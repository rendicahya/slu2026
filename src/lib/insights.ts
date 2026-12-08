// Race-wide analyses: overtaking, segment leaders, pacing types, and where runners stopped.
// Like stats.ts, everything is counted from the 2026 splits; nothing is modelled.

import type { Race, Runner, Sex } from './race';
import { lastGate, median, quantile } from './stats.ts';

/** Gates the runner was scanned at, in order. */
function scanned(r: Runner): number[] {
  return r.t.flatMap((x, i) => (x === null ? [] : [i]));
}

/** Seconds since the gun at a gate; the start line counts from the gun at the earliest. */
function at(r: Runner, g: number): number | null {
  const x = r.t[g];
  return x === null ? null : g === 0 ? Math.max(0, x) : x;
}

// ---------------------------------------------------------------------------
// Overtaking

export interface Pass {
  from: number;
  to: number;
  /** Runners ahead at `from` and behind at `to`. */
  passed: number;
  /** Runners behind at `from` and ahead at `to`. */
  passedBy: number;
}

/**
 * Overtakes on each stretch between two consecutive scans of the runner, counted among the
 * runners scanned at both ends (someone who stopped in between was not overtaken).
 */
export function passes(race: Race, r: Runner): Pass[] {
  const idx = scanned(r);
  const out: Pass[] = [];
  for (let n = 0; n + 1 < idx.length; n++) {
    const a = idx[n];
    const b = idx[n + 1];
    const ra = r.t[a] as number;
    const rb = r.t[b] as number;
    let passed = 0;
    let passedBy = 0;
    for (const p of race.runners) {
      if (p === r) continue;
      const pa = p.t[a];
      const pb = p.t[b];
      if (pa === null || pb === null) continue;
      if (pa < ra && pb > rb) passed++;
      else if (pa > ra && pb < rb) passedBy++;
    }
    out.push({ from: a, to: b, passed, passedBy });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Segment leaders

export interface SegTime {
  runner: Runner;
  time: number;
}

export interface SegmentBoard {
  from: number;
  to: number;
  /** Valid times on the segment, both sexes. */
  n: number;
  median: number;
  /** Every valid time per sex, fastest first. */
  bySex: Record<Sex, SegTime[]>;
  /** Times left out as likely timing errors. */
  dropped: SegTime[];
}

/** A segment this much faster than the runner's own usual pace (vs the field) is a timing error. */
const IMPLAUSIBLE = 0.65;

/**
 * Times on every segment between two consecutive checkpoints, from everyone scanned at both
 * (finishers or not). The start segment runs from the runner's own start-line crossing. A
 * time that is far faster than the runner managed anywhere else is dropped as a scan error.
 */
export function segmentBoards(race: Race): SegmentBoard[] {
  const raw: SegTime[][] = [];
  const medians: number[] = [];
  for (let a = 0; a < race.fin; a++) {
    const list: SegTime[] = [];
    for (const r of race.runners) {
      const ta = at(r, a);
      const tb = at(r, a + 1);
      if (ta !== null && tb !== null) list.push({ runner: r, time: tb - ta });
    }
    raw.push(list);
    medians.push(median(list.filter((s) => s.time > 0).map((s) => s.time)));
  }
  // Each runner's usual speed relative to the field: median of time / segment median.
  const usual = new Map<Runner, number>();
  const rel = new Map<Runner, number[]>();
  raw.forEach((list, a) => {
    for (const s of list) {
      if (s.time <= 0) continue;
      const xs = rel.get(s.runner) ?? [];
      xs.push(s.time / medians[a]);
      rel.set(s.runner, xs);
    }
  });
  for (const [r, xs] of rel) usual.set(r, median(xs));

  return raw.map((list, a) => {
    const ok: SegTime[] = [];
    const dropped: SegTime[] = [];
    // Only times that would rank near the top are worth questioning.
    const p10 = quantile(
      list.map((s) => s.time).filter((x) => x > 0).sort((x, y) => x - y),
      0.1,
    );
    for (const s of list) {
      const u = usual.get(s.runner);
      const bad = s.time <= 0 || (u !== undefined && s.time <= p10 && s.time / medians[a] < IMPLAUSIBLE * u);
      (bad ? dropped : ok).push(s);
    }
    ok.sort((x, y) => x.time - y.time);
    return {
      from: a,
      to: a + 1,
      n: ok.length,
      median: medians[a],
      bySex: { m: ok.filter((s) => s.runner.sex === 'm'), f: ok.filter((s) => s.runner.sex === 'f') },
      dropped,
    };
  });
}

export interface SegmentWin {
  runner: Runner;
  /** Segments won (fastest of their sex). */
  wins: number[];
  /** Segments finished in the top 3 of their sex. */
  podiums: number;
}

/** Runners who were fastest of their sex on at least one segment, most wins first. */
export function segmentKings(boards: SegmentBoard[], sex: Sex): SegmentWin[] {
  const map = new Map<Runner, SegmentWin>();
  const get = (r: Runner) => {
    let w = map.get(r);
    if (!w) map.set(r, (w = { runner: r, wins: [], podiums: 0 }));
    return w;
  };
  for (const b of boards) {
    b.bySex[sex].slice(0, 3).forEach((s, i) => {
      const w = get(s.runner);
      w.podiums++;
      if (i === 0) w.wins.push(b.from);
    });
  }
  return [...map.values()]
    .filter((w) => w.wins.length)
    .sort((x, y) => y.wins.length - x.wins.length || y.podiums - x.podiums);
}

/** The runner's place among their sex on each segment they have a valid time for. */
export function segmentPlaces(boards: SegmentBoard[], r: Runner): { from: number; place: number; of: number }[] {
  const out: { from: number; place: number; of: number }[] = [];
  for (const b of boards) {
    const list = b.bySex[r.sex];
    const i = list.findIndex((s) => s.runner === r);
    if (i >= 0) out.push({ from: b.from, place: i + 1, of: list.length });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pacing

export type PaceType = 'strong' | 'even' | 'fade';

export const PACE_LABEL: Record<PaceType, string> = {
  strong: 'Menguat',
  even: 'Stabil',
  fade: 'Melambat',
};

/** Within ±5% of the typical finisher's split counts as even. */
export const PACE_BAND = 0.05;

export interface PaceRow {
  runner: Runner;
  /** Second-half time divided by first-half time. */
  ratio: number;
  /** ratio divided by the median finisher's ratio. */
  rel: number;
  type: PaceType;
  /** Position among the classified finishers, 0 = fastest, 1 = slowest. */
  pctl: number;
}

export interface Pacing {
  /** Gate splitting the race in two halves of time for the typical finisher. */
  mid: number;
  /** The median finisher's second-half / first-half ratio. */
  ref: number;
  rows: PaceRow[];
  byBib: Map<string, PaceRow>;
}

/**
 * Splits each finisher's race at the checkpoint where the median finisher had used half of
 * their time, and compares the two halves. The halves are not equally hard, so a runner's
 * ratio is judged against the median finisher's ratio, not against 1.
 */
export function pacing(race: Race): Pacing {
  const fin = race.fin;
  let mid = 1;
  let best = Infinity;
  for (let g = 1; g < fin; g++) {
    const fr = race.finishers.filter((r) => r.t[g] !== null).map((r) => (r.t[g] as number) / (r.t[fin] as number));
    if (fr.length < race.finishers.length * 0.6) continue;
    const d = Math.abs(median(fr) - 0.5);
    if (d < best) {
      best = d;
      mid = g;
    }
  }
  const base = race.finishers
    .filter((r) => r.t[mid] !== null)
    .map((r) => {
      const first = (r.t[mid] as number) - (at(r, 0) ?? 0);
      return { runner: r, ratio: ((r.t[fin] as number) - (r.t[mid] as number)) / first };
    })
    .filter((x) => Number.isFinite(x.ratio) && x.ratio > 0);
  const ref = median(base.map((x) => x.ratio));
  const n = base.length;
  const rows: PaceRow[] = base.map((x, i) => {
    const rel = x.ratio / ref;
    const type: PaceType = rel < 1 - PACE_BAND ? 'strong' : rel > 1 + PACE_BAND ? 'fade' : 'even';
    return { ...x, rel, type, pctl: n > 1 ? i / (n - 1) : 0 };
  });
  return { mid, ref, rows, byBib: new Map(rows.map((r) => [r.runner.bib, r])) };
}

export interface PaceGroup {
  type: PaceType;
  n: number;
  /** Median finish position (0 = fastest). */
  medianPctl: number;
  /** Share of the group in the fastest fifth. */
  top: number;
}

export function paceGroups(p: Pacing): PaceGroup[] {
  return (['strong', 'even', 'fade'] as const).map((type) => {
    const g = p.rows.filter((r) => r.type === type);
    return {
      type,
      n: g.length,
      medianPctl: median(g.map((r) => r.pctl)),
      top: g.length ? g.filter((r) => r.pctl < 0.2).length / g.length : 0,
    };
  });
}

/** Share of each pacing type within each fifth of the finish order (fastest fifth first). */
export function paceByFifth(p: Pacing): Record<PaceType, number>[] {
  return [0, 1, 2, 3, 4].map((k) => {
    const g = p.rows.filter((r) => Math.min(4, Math.floor(r.pctl * 5)) === k);
    const share = (t: PaceType) => (g.length ? g.filter((r) => r.type === t).length / g.length : 0);
    return { strong: share('strong'), even: share('even'), fade: share('fade') };
  });
}

// ---------------------------------------------------------------------------
// Rivals and twins

export interface Rival {
  runner: Runner;
  /** Times the order between the two changed from one checkpoint to the next. */
  swaps: number;
  /** Checkpoints (start excluded) where both were scanned. */
  shared: number;
  /** Last checkpoint both were scanned at. */
  last: number;
  /** Their time minus yours at that checkpoint: positive = you were ahead. */
  gap: number;
}

/**
 * Runners the runner kept trading places with: the order between the two flips at least twice
 * across the checkpoints both were scanned at. The start line is left out: the order there is
 * where people stood in the corral, not racing.
 */
export function rivals(race: Race, r: Runner, limit = 3): Rival[] {
  const idx = scanned(r).filter((g) => g > 0);
  const out: (Rival & { mean: number })[] = [];
  for (const p of race.runners) {
    if (p === r) continue;
    let swaps = 0;
    let sign = 0;
    let shared = 0;
    let last = -1;
    let sum = 0;
    for (const g of idx) {
      const pt = p.t[g];
      if (pt === null) continue;
      const d = pt - (r.t[g] as number);
      shared++;
      last = g;
      sum += Math.abs(d);
      const s = Math.sign(d);
      if (s === 0) continue;
      if (sign !== 0 && s !== sign) swaps++;
      sign = s;
    }
    if (swaps >= 2 && shared >= 3) {
      out.push({ runner: p, swaps, shared, last, gap: (p.t[last] as number) - (r.t[last] as number), mean: sum / shared });
    }
  }
  return out
    .sort((a, b) => b.swaps - a.swaps || a.mean - b.mean)
    .slice(0, limit)
    .map(({ mean: _m, ...x }) => x);
}

export interface Twin {
  runner: Runner;
  /** Mean absolute difference of the two runners' shares of time per segment (0..1). */
  diff: number;
  /** The segments compared, with each runner's share of their own time. */
  segs: { from: number; to: number; mine: number; theirs: number }[];
}

/**
 * The runner whose time was split over the segments in the most similar proportions: same
 * pattern, whatever the speed. Segments run between the runner's own scans, from the start
 * line to the last checkpoint they reached; only runners scanned at every one of those count.
 */
export function twin(race: Race, r: Runner): Twin | null {
  const idx = scanned(r);
  if (idx[0] !== 0) idx.unshift(0);
  if (idx.length < 4) return null;
  const shares = (x: Runner): number[] | null => {
    const ts = idx.map((g) => (g === 0 ? (at(x, 0) ?? 0) : x.t[g]));
    if (ts.some((t) => t === null)) return null;
    const total = (ts[ts.length - 1] as number) - (ts[0] as number);
    if (!(total > 0)) return null;
    const out: number[] = [];
    for (let k = 0; k + 1 < ts.length; k++) {
      const s = (ts[k + 1] as number) - (ts[k] as number);
      if (s <= 0) return null;
      out.push(s / total);
    }
    return out;
  };
  const mine = shares(r);
  if (!mine) return null;
  let best: { runner: Runner; diff: number; theirs: number[] } | null = null;
  for (const p of race.runners) {
    if (p === r) continue;
    const theirs = shares(p);
    if (!theirs) continue;
    let d = 0;
    for (let k = 0; k < mine.length; k++) d += Math.abs(mine[k] - theirs[k]);
    d /= mine.length;
    if (!best || d < best.diff) best = { runner: p, diff: d, theirs };
  }
  if (!best) return null;
  const b = best;
  return {
    runner: b.runner,
    diff: b.diff,
    segs: mine.map((m, k) => ({ from: idx[k], to: idx[k + 1], mine: m, theirs: b.theirs[k] })),
  };
}

// ---------------------------------------------------------------------------
// Climbing and descending

export type Terrain = 'up' | 'down' | 'mixed';

export interface Climber {
  /** Mean share of comparable runners beaten on mostly-uphill segments, null without any. */
  up: number | null;
  down: number | null;
  /** Kilometres of each kind among the segments compared. */
  upKm: number;
  downKm: number;
  type: 'climber' | 'descender' | 'balanced' | null;
}

/** Up and down strength must differ by this much (share of runners beaten) to call a type. */
export const CLIMB_GAP = 0.12;

/**
 * Whether a runner did better against comparable runners going up or coming down, from their
 * segment comparison (Segment.beat) and each segment's terrain. Means are weighted by length.
 */
export function climber(segs: { from: number; to: number; beat: number }[], terrain: (from: number, to: number) => { kind: Terrain; km: number }): Climber {
  const acc = { up: { w: 0, s: 0 }, down: { w: 0, s: 0 } };
  for (const s of segs) {
    const t = terrain(s.from, s.to);
    if (t.kind === 'mixed' || !(t.km > 0)) continue;
    acc[t.kind].w += t.km;
    acc[t.kind].s += t.km * s.beat;
  }
  const up = acc.up.w ? acc.up.s / acc.up.w : null;
  const down = acc.down.w ? acc.down.s / acc.down.w : null;
  let type: Climber['type'] = null;
  if (up !== null && down !== null) type = up - down >= CLIMB_GAP ? 'climber' : down - up >= CLIMB_GAP ? 'descender' : 'balanced';
  return { up, down, upKm: acc.up.w, downKm: acc.down.w, type };
}

// ---------------------------------------------------------------------------
// Where runners stopped, and how close finishers came to the cut-off

export interface DropRow {
  gate: number;
  /** Runners who reached this gate (a finish-line arrival after the cut-off counts as stopping there). */
  reached: number;
  /** Non-finishers whose last scan was this gate. */
  stopped: number;
  /** Of those, how many arrived later than every eventual official finisher did. */
  behind: number;
  /** Latest arrival here among eventual official finishers. */
  lastFinisher: number | null;
}

export function drops(race: Race): DropRow[] {
  const rows: DropRow[] = race.gates.map((_, gate) => {
    const ts = race.finishers.map((r) => r.t[gate]).filter((x): x is number => x !== null);
    return { gate, reached: 0, stopped: 0, behind: 0, lastFinisher: ts.length ? Math.max(...ts) : null };
  });
  for (const r of race.runners) {
    const last = lastGate(r);
    const reach = r.status === 'F' ? race.fin : Math.min(last, race.fin - 1);
    for (let i = 0; i <= reach; i++) rows[i].reached++;
    if (r.status === 'F' || last < 0) continue;
    const row = rows[last];
    row.stopped++;
    const lf = row.lastFinisher;
    if (lf !== null && (r.t[last] as number) > lf) row.behind++;
  }
  return rows;
}

export interface CotView {
  /** Arrival relative to the runner's own cut-off (negative = before it), every finish-line arrival. */
  offsets: { runner: Runner; x: number }[];
  within15: number;
  within30: number;
  within60: number;
  over: number;
  finishers: number;
}

export function cotView(race: Race): CotView | null {
  if (!race.cot) return null;
  const cot = race.cot;
  const offsets = race.runners
    .filter((r) => r.t[race.fin] !== null && (r.status === 'F' || r.status === 'O'))
    .map((r) => ({ runner: r, x: (r.t[race.fin] as number) - cot[r.sex] }));
  const fins = offsets.filter((o) => o.runner.status === 'F');
  const within = (m: number) => fins.filter((o) => o.x >= -m * 60).length;
  return {
    offsets,
    within15: within(15),
    within30: within(30),
    within60: within(60),
    over: offsets.filter((o) => o.runner.status === 'O').length,
    finishers: fins.length,
  };
}
