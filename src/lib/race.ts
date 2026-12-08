// Race snapshot model and loading. One JSON file per category, built by scripts/build_data.py.

export type Status = 'F' | 'D' | 'O' | 'R';
export type Sex = 'm' | 'f';

export interface Gate {
  name: string;
  km: number | null;
}

export interface Runner {
  bib: string;
  name: string;
  /** Lowercased, accent-free name for searching. */
  key: string;
  sex: Sex;
  status: Status;
  /** Seconds since the gun at each gate, null when not scanned. */
  t: (number | null)[];
}

export interface Race {
  cat: Category;
  distance: number;
  /** Gun time, epoch ms. */
  gun: number;
  updated: string;
  gates: Gate[];
  /** Inferred cut-off (seconds after gun) per sex, or null when there is none. */
  cot: Record<Sex, number> | null;
  dns: Record<Sex, number>;
  runners: Runner[];
  byBib: Map<string, Runner>;
  /** Official finishers, fastest first (gun time). */
  finishers: Runner[];
  /** Sorted arrival times of every runner scanned at each gate. */
  gateTimes: number[][];
  /** Index of the finish gate. */
  fin: number;
}

export const CATEGORIES = ['7K', '15K', '30K', '50K', '80K', '120K'] as const;
export type Category = (typeof CATEGORIES)[number];

interface RawRace {
  cat: string;
  distance: number;
  gun: string;
  updated: string;
  gates: Gate[];
  cot: Record<Sex, number> | null;
  dns: Record<Sex, number>;
  runners: [string, 0 | 1, Status, (number | null)[], string][];
}

export function parseRace(raw: RawRace): Race {
  const runners: Runner[] = raw.runners.map(([bib, f, status, t, name]) => ({
    bib,
    name: name || `BIB ${bib}`,
    key: fold(name ?? ''),
    sex: f ? 'f' : 'm',
    status,
    t,
  }));
  const fin = raw.gates.length - 1;
  const finishers = runners
    .filter((r) => r.status === 'F')
    .sort((a, b) => (a.t[fin] as number) - (b.t[fin] as number));
  const gateTimes = raw.gates.map((_, i) =>
    runners
      .map((r) => r.t[i])
      .filter((x): x is number => x !== null)
      .sort((a, b) => a - b),
  );
  return {
    cat: raw.cat as Category,
    distance: raw.distance,
    gun: Date.parse(raw.gun),
    updated: raw.updated,
    gates: raw.gates,
    cot: raw.cot,
    dns: raw.dns,
    runners,
    byBib: new Map(runners.map((r) => [r.bib, r])),
    finishers,
    gateTimes,
    fin,
  };
}

export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Runners whose name contains every word of the query (any order), or whose BIB starts
 * with it. Whole-word matches rank above word starts, which rank above partial matches.
 */
export function findRunners(race: Race, query: string, limit = 8): Runner[] {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(' ');
  const hits: { r: Runner; score: number }[] = [];
  for (const r of race.runners) {
    if (r.bib.startsWith(q)) {
      hits.push({ r, score: r.bib === q ? 0 : 1 });
      continue;
    }
    if (!words.every((w) => r.key.includes(w))) continue;
    // Per query word: whole name word 0, start of a name word 1, inside a word 2.
    const tokens = r.key.split(' ');
    let score = 2;
    for (const w of words) score += tokens.includes(w) ? 0 : tokens.some((t) => t.startsWith(w)) ? 1 : 2;
    if (!r.key.startsWith(words[0])) score += 0.5;
    hits.push({ r, score });
  }
  return hits
    .sort((a, b) => a.score - b.score || a.r.name.localeCompare(b.r.name))
    .slice(0, limit)
    .map((h) => h.r);
}

const cache = new Map<string, Promise<Race>>();

export function loadRace(cat: Category): Promise<Race> {
  let p = cache.get(cat);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/${cat}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Gagal memuat data ${cat} (${r.status})`);
        return r.json();
      })
      .then(parseRace);
    p.catch(() => cache.delete(cat));
    cache.set(cat, p);
  }
  return p;
}
