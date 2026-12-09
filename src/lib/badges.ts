// Badges on the runner report: short, earned labels drawn from the same comparisons the report
// already shows. Each one has a fixed threshold so only a minority of runners get it.

import type { Race, Runner } from './race';
import type { Segment } from './stats';
import type { Climber, PaceRow } from './insights';
import { officialRank } from './stats.ts';

export type BadgeId = 'podium' | 'segment' | 'climb' | 'descent' | 'finish' | 'comeback' | 'negative' | 'steady' | 'cot';

export interface Badge {
  id: BadgeId;
  title: string;
  /** One sentence on how it was earned. */
  desc: string;
}

export interface BadgeInput {
  race: Race;
  runner: Runner;
  segs: Segment[];
  /** Place among the runner's sex on each segment (segmentPlaces). */
  places: { from: number; place: number; of: number }[];
  /** Rank among everyone scanned at each gate. */
  ranks: (number | null)[];
  climb: Climber | null;
  pace: PaceRow | null;
}

/** Thresholds, tuned on the 2026 results so each badge goes to roughly one runner in ten or fewer. */
export const BADGE_RULES = {
  /** Share of comparable runners beaten, length-weighted, on uphill / downhill segments. */
  climb: 0.85,
  descent: 0.88,
  /** Kilometres of uphill or downhill needed before the terrain badges count. */
  terrainKm: 2,
  /** Share of comparable runners beaten on the last segment. */
  finish: 0.9,
  /** Places gained from the first checkpoint to the finish, as a share of the field there. */
  comeback: 0.25,
  comebackMin: 10,
  /** Standard deviation of the per-segment "beaten" shares. */
  steady: 0.1,
  steadySegs: 4,
  /** Second-half/first-half ratio, relative to the typical finisher's. */
  negative: 0.88,
  /** Seconds before the cut-off. */
  cot: 15 * 60,
} as const;

const pct = (x: number) => `${Math.round(x * 100)}%`;

function sd(xs: number[]): number {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

export function badges({ race, runner: r, segs, places, ranks, climb, pace }: BadgeInput): Badge[] {
  const out: Badge[] = [];
  const fin = r.status === 'F';
  const sexWord = r.sex === 'm' ? 'pria' : 'wanita';
  const royal = r.sex === 'm' ? 'Raja' : 'Ratu';

  const rank = officialRank(race, r);
  if (rank && rank.sex <= 3) out.push({ id: 'podium', title: `Podium ${sexWord}`, desc: `Peringkat ${rank.sex} dari ${rank.ofSex} finisher ${sexWord}.` });

  const wins = places.filter((p) => p.place === 1).length;
  if (wins) out.push({ id: 'segment', title: `${royal} segmen`, desc: `Tercepat di antara ${sexWord} di ${wins} ruas.` });

  if (climb?.up != null && climb.upKm >= BADGE_RULES.terrainKm && climb.up >= BADGE_RULES.climb)
    out.push({ id: 'climb', title: `${royal} tanjakan`, desc: `Di ruas menanjak lebih cepat dari ${pct(climb.up)} pelari setara.` });
  if (climb?.down != null && climb.downKm >= BADGE_RULES.terrainKm && climb.down >= BADGE_RULES.descent)
    out.push({ id: 'descent', title: 'Jagoan turunan', desc: `Di ruas menurun lebih cepat dari ${pct(climb.down)} pelari setara.` });

  const last = segs.at(-1);
  if (fin && last && last.to === race.fin && segs.length >= 2 && last.beat >= BADGE_RULES.finish)
    out.push({ id: 'finish', title: 'Finis kuat', desc: `Ruas terakhir lebih cepat dari ${pct(last.beat)} pelari setara.` });

  if (fin) {
    const first = ranks.findIndex((x, i) => i > 0 && i < race.fin && x !== null);
    const end = ranks[race.fin];
    if (first > 0 && end != null) {
      const gain = (ranks[first] as number) - end;
      const field = race.gateTimes[first].length;
      if (gain >= BADGE_RULES.comebackMin && gain >= field * BADGE_RULES.comeback)
        out.push({ id: 'comeback', title: 'Comeback', desc: `Naik ${gain} posisi dari ${race.gates[first].name} sampai finish.` });
    }
  }

  if (pace && pace.rel <= BADGE_RULES.negative) out.push({ id: 'negative', title: 'Makin kencang', desc: 'Paruh kedua relatif lebih cepat daripada finisher tipikal.' });

  if (segs.length >= BADGE_RULES.steadySegs && sd(segs.map((s) => s.beat)) <= BADGE_RULES.steady)
    out.push({ id: 'steady', title: 'Konsisten', desc: 'Performa di setiap ruas nyaris sama dibanding pelari setara.' });

  if (fin && race.cot) {
    const left = race.cot[r.sex] - (r.t[race.fin] as number);
    if (left >= 0 && left <= BADGE_RULES.cot)
      out.push({ id: 'cot', title: 'Lolos tipis', desc: `Finish ${Math.max(1, Math.round(left / 60))} menit sebelum perkiraan COT.` });
  }
  return out;
}
