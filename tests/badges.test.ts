import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRace, type Race } from '../src/lib/race.ts';
import { segments, gateRank, gateLimits } from '../src/lib/stats.ts';
import { segmentBoards, segmentPlaces, pacing } from '../src/lib/insights.ts';
import { badges } from '../src/lib/badges.ts';

function load(cat: string): Race {
  return parseRace(JSON.parse(readFileSync(new URL(`../public/data/${cat}.json`, import.meta.url), 'utf8')));
}

const k30 = load('30K');

test('gate limits: latest finisher per checkpoint, the cut-off at the finish', () => {
  const lim = gateLimits(k30, null);
  assert.equal(lim[0], null);
  assert.equal(lim[k30.fin], k30.cot?.m);
  for (let g = 1; g < k30.fin; g++) {
    const max = Math.max(...k30.finishers.map((r) => r.t[g]).filter((x): x is number => x !== null));
    assert.equal(lim[g], max);
  }
});

test('badges: the winner gets podium and segment, a minority of runners get any', () => {
  const boards = segmentBoards(k30);
  const pace = pacing(k30);
  const of = (bib: string) => {
    const r = k30.byBib.get(bib)!;
    const segs = segments(k30, r);
    const ranks = r.t.map((x, i) => (x === null ? null : gateRank(k30, i, x).rank));
    return badges({ race: k30, runner: r, segs, places: segmentPlaces(boards, r), ranks, climb: null, pace: pace.byBib.get(bib) ?? null });
  };
  const win = of(k30.finishers[0].bib).map((b) => b.id);
  assert.ok(win.includes('podium'));
  assert.ok(win.includes('segment'));
  const sample = k30.runners.filter((_, i) => i % 10 === 0);
  const withAny = sample.filter((r) => of(r.bib).length > 0).length;
  assert.ok(withAny / sample.length < 0.5, `${withAny} of ${sample.length}`);
});
