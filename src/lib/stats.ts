// Analysis helpers. Everything here is empirical: answers come from 2026 runners who were
// in a similar situation (nearest neighbours by time), never from a fitted model.

import type { Race, Runner, Sex } from './race';

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function median(xs: number[]): number {
  return quantile([...xs].sort((a, b) => a - b), 0.5);
}

/** Number of values strictly below x in a sorted array. */
export function countBelow(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

export function lastGate(r: Runner): number {
  for (let i = r.t.length - 1; i >= 0; i--) if (r.t[i] !== null) return i;
  return -1;
}

export function finishTime(race: Race, r: Runner): number | null {
  return r.status === 'F' ? r.t[race.fin] : null;
}

/** Time from crossing the start line to the finish line. */
export function chipTime(race: Race, r: Runner): number | null {
  const f = finishTime(race, r);
  const s = r.t[0];
  return f === null || s === null ? null : f - Math.max(0, s);
}

export interface Rank {
  overall: number;
  ofOverall: number;
  sex: number;
  ofSex: number;
}

export function officialRank(race: Race, r: Runner): Rank | null {
  if (r.status !== 'F') return null;
  const overall = race.finishers.indexOf(r) + 1;
  const same = race.finishers.filter((x) => x.sex === r.sex);
  return { overall, ofOverall: race.finishers.length, sex: same.indexOf(r) + 1, ofSex: same.length };
}

/** Position at a gate among everyone scanned there (including runners who later stopped). */
export function gateRank(race: Race, gi: number, time: number): { rank: number; of: number } {
  const ts = race.gateTimes[gi];
  return { rank: countBelow(ts, time) + 1, of: ts.length };
}

function nearest<T>(items: T[], key: (x: T) => number, target: number, k: number): T[] {
  return items
    .map((x) => ({ x, d: Math.abs(key(x) - target) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, k)
    .map((e) => e.x);
}

// ---------------------------------------------------------------------------
// Runner report

export interface Segment {
  from: number;
  to: number;
  time: number;
  peerMedian: number;
  /** Share of comparable runners who were slower on this segment (0..1). */
  beat: number;
  peers: number;
}

/**
 * Each segment between two consecutive scans of the runner, compared with the 50 runners who
 * reached the segment's first gate closest in time (so a back-of-pack runner is judged against
 * the back of the pack, not against the winners).
 */
export function segments(race: Race, r: Runner, k = 50): Segment[] {
  const idx = r.t.flatMap((x, i) => (x === null ? [] : [i]));
  const out: Segment[] = [];
  for (let n = 0; n + 1 < idx.length; n++) {
    const a = idx[n];
    const b = idx[n + 1];
    const ta = r.t[a] as number;
    const time = (r.t[b] as number) - ta;
    const pool = race.runners.filter((p) => p !== r && p.t[a] !== null && p.t[b] !== null);
    const peers = nearest(pool, (p) => p.t[a] as number, ta, k);
    if (peers.length < 5) continue;
    const segs = peers.map((p) => (p.t[b] as number) - (p.t[a] as number));
    const slower = segs.filter((s) => s > time).length;
    const equal = segs.filter((s) => s === time).length;
    out.push({
      from: a,
      to: b,
      time,
      peerMedian: median(segs),
      beat: (slower + equal / 2) / segs.length,
      peers: segs.length,
    });
  }
  return out;
}

/** Tolerance for "running together", wider on longer races where scans are sparser. */
export const TOGETHER_TOL: Record<string, number> = {
  '7K': 10,
  '15K': 15,
  '30K': 30,
  '50K': 60,
  '80K': 120,
  '120K': 180,
};

export interface Companion {
  runner: Runner;
  from: number;
  to: number;
  gates: number;
  maxGap: number;
}

/** Runners within the tolerance at two or more consecutive checkpoints (the start excluded). */
export function companions(race: Race, r: Runner, limit = 8): Companion[] {
  const tol = TOGETHER_TOL[race.cat] ?? 60;
  const idx = r.t.flatMap((x, i) => (x === null || i === 0 ? [] : [i]));
  const out: Companion[] = [];
  for (const p of race.runners) {
    if (p === r) continue;
    let best: Companion | null = null;
    let run: number[] = [];
    let gap = 0;
    const flush = () => {
      if (run.length >= 2 && (!best || run.length > best.gates)) {
        best = { runner: p, from: run[0], to: run[run.length - 1], gates: run.length, maxGap: gap };
      }
      run = [];
      gap = 0;
    };
    for (const i of idx) {
      const a = r.t[i] as number;
      const b = p.t[i];
      if (b !== null && Math.abs(a - b) <= tol) {
        run.push(i);
        gap = Math.max(gap, Math.abs(a - b));
      } else flush();
    }
    flush();
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.gates - a.gates || a.maxGap - b.maxGap).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Prediction: "I'm at gate X at time T — how does this end?"

export interface GateOutlook {
  gate: number;
  reached: number;
  q25: number;
  q50: number;
  q75: number;
}

export interface Prediction {
  gate: number;
  arrival: number;
  n: number;
  /** Arrival window of the comparable runners. */
  from: number;
  to: number;
  finishRate: number;
  finishTimes: number[];
  q10: number;
  q50: number;
  q90: number;
  ahead: GateOutlook[];
  /** True when the sex filter left too few runners and both sexes were used. */
  pooled: boolean;
  /** True when the arrival lies outside the range seen in 2026. */
  outside: boolean;
}

export function predict(race: Race, gate: number, arrival: number, sex: Sex | null): Prediction {
  let pool = race.runners.filter((r) => r.t[gate] !== null && (!sex || r.sex === sex));
  let pooled = false;
  if (sex && pool.length < 30) {
    pool = race.runners.filter((r) => r.t[gate] !== null);
    pooled = true;
  }
  const k = clamp(Math.round(pool.length * 0.06), Math.min(20, pool.length), 60);
  const near = nearest(pool, (r) => r.t[gate] as number, arrival, k);
  const arr = near.map((r) => r.t[gate] as number);
  const fins = near.filter((r) => r.status === 'F').map((r) => r.t[race.fin] as number).sort((a, b) => a - b);
  const ahead: GateOutlook[] = [];
  for (let j = gate + 1; j <= race.fin; j++) {
    const reached = near.filter((r) => lastGate(r) >= j && (j === race.fin ? r.status === 'F' : true));
    const ts = reached.map((r) => r.t[j]).filter((x): x is number => x !== null).sort((a, b) => a - b);
    ahead.push({
      gate: j,
      reached: reached.length / near.length,
      q25: quantile(ts, 0.25),
      q50: quantile(ts, 0.5),
      q75: quantile(ts, 0.75),
    });
  }
  const all = race.gateTimes[gate];
  return {
    gate,
    arrival,
    n: near.length,
    from: Math.min(...arr),
    to: Math.max(...arr),
    finishRate: fins.length / near.length,
    finishTimes: fins,
    q10: quantile(fins, 0.1),
    q50: quantile(fins, 0.5),
    q90: quantile(fins, 0.9),
    ahead,
    pooled,
    outside: arrival < all[0] - 600 || arrival > all[all.length - 1] + 600,
  };
}

// ---------------------------------------------------------------------------
// Planning: "I want to finish in T — when must I be where?"

export interface PlanRow {
  gate: number;
  q25: number;
  q50: number;
  q75: number;
  /** Of everyone who reached this gate around q50, the share who finished officially. */
  chance: number;
}

export interface Plan {
  target: number;
  n: number;
  from: number;
  to: number;
  rows: PlanRow[];
  pooled: boolean;
}

export function plan(race: Race, target: number, sex: Sex | null): Plan {
  let pool = race.finishers.filter((r) => !sex || r.sex === sex);
  let pooled = false;
  if (sex && pool.length < 20) {
    pool = race.finishers;
    pooled = true;
  }
  const k = clamp(Math.round(pool.length * 0.05), Math.min(12, pool.length), 50);
  const near = nearest(pool, (r) => r.t[race.fin] as number, target, k);
  const fin = near.map((r) => r.t[race.fin] as number);
  const rows: PlanRow[] = [];
  for (let g = 1; g <= race.fin; g++) {
    const ts = near.map((r) => r.t[g]).filter((x): x is number => x !== null).sort((a, b) => a - b);
    if (ts.length < 3) continue;
    const q50 = quantile(ts, 0.5);
    rows.push({
      gate: g,
      q25: quantile(ts, 0.25),
      q50,
      q75: quantile(ts, 0.75),
      chance: g === race.fin ? 1 : predict(race, g, q50, pooled ? null : sex).finishRate,
    });
  }
  return { target, n: near.length, from: Math.min(...fin), to: Math.max(...fin), rows, pooled };
}

/**
 * A practical cut-off per gate. Intermediate cut-offs are not published, so each checkpoint
 * uses the latest arrival there of anyone who still finished officially; the finish uses the
 * inferred cut-off. Null for the start, or when no finisher was scanned at a gate.
 */
export function gateLimits(race: Race, sex: Sex | null): (number | null)[] {
  return race.gates.map((_, g) => {
    if (g === 0) return null;
    if (g === race.fin) return race.cot ? race.cot[sex ?? 'm'] : null;
    let max: number | null = null;
    for (const r of race.finishers) {
      const x = r.t[g];
      if (x !== null && (max === null || x > max)) max = x;
    }
    return max;
  });
}

// ---------------------------------------------------------------------------
// Overview

export interface Bin {
  x0: number;
  x1: number;
  m: number;
  f: number;
}

export function niceStep(range: number, target = 28): number {
  const steps = [60, 120, 300, 600, 900, 1800, 3600, 7200];
  return steps.find((s) => range / s <= target) ?? 7200;
}

export function finishBins(race: Race, step?: number): { bins: Bin[]; step: number } {
  const ts = race.finishers.map((r) => r.t[race.fin] as number);
  const lo = Math.min(...ts);
  const hi = Math.max(...ts);
  const s = step ?? niceStep(hi - lo);
  const start = Math.floor(lo / s) * s;
  const n = Math.floor((hi - start) / s) + 1;
  const bins: Bin[] = Array.from({ length: n }, (_, i) => ({ x0: start + i * s, x1: start + (i + 1) * s, m: 0, f: 0 }));
  for (const r of race.finishers) {
    const i = Math.floor(((r.t[race.fin] as number) - start) / s);
    bins[i][r.sex]++;
  }
  return { bins, step: s };
}

export interface Summary {
  starters: Record<Sex, number>;
  finishers: Record<Sex, number>;
  median: Record<Sex, number>;
  fastest: Record<Sex, number>;
  /** For each gate, number of starters scanned there or later. */
  reached: number[];
  /** Non-finishers grouped by the last gate they were scanned at. */
  stopped: number[];
}

export function summary(race: Race): Summary {
  const s: Summary = {
    starters: { m: 0, f: 0 },
    finishers: { m: 0, f: 0 },
    median: { m: NaN, f: NaN },
    fastest: { m: NaN, f: NaN },
    reached: race.gates.map(() => 0),
    stopped: race.gates.map(() => 0),
  };
  for (const r of race.runners) {
    s.starters[r.sex]++;
    // The finish row counts official finishers only; a late arrival "stops" at the finish line.
    const last = lastGate(r);
    const reach = r.status === 'F' ? race.fin : Math.min(last, race.fin - 1);
    for (let i = 0; i <= reach; i++) s.reached[i]++;
    if (r.status === 'F') s.finishers[r.sex]++;
    else s.stopped[last]++;
  }
  for (const sex of ['m', 'f'] as const) {
    const ts = race.finishers.filter((r) => r.sex === sex).map((r) => r.t[race.fin] as number);
    s.median[sex] = quantile(ts, 0.5);
    s.fastest[sex] = ts[0] ?? NaN;
  }
  return s;
}
