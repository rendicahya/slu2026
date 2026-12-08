import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRace, type Race } from '../src/lib/race.ts';
import { summary } from '../src/lib/stats.ts';
import {
  passes,
  segmentBoards,
  segmentKings,
  segmentPlaces,
  pacing,
  paceGroups,
  paceByFifth,
  drops,
  cotView,
} from '../src/lib/insights.ts';

function load(cat: string): Race {
  return parseRace(JSON.parse(readFileSync(new URL(`../public/data/${cat}.json`, import.meta.url), 'utf8')));
}

const k7 = load('7K');
const k50 = load('50K');
const k120 = load('120K');

test('overtakes add up to the change in position among runners seen at both ends', () => {
  for (const [race, r] of [
    [k50, k50.finishers[300]],
    [k50, k50.finishers[700]],
    [k120, k120.finishers[30]],
  ] as const) {
    for (const p of passes(race, r)) {
      const ra = r.t[p.from] as number;
      const rb = r.t[p.to] as number;
      const pool = race.runners.filter((q) => q !== r && q.t[p.from] !== null && q.t[p.to] !== null);
      const aheadA = pool.filter((q) => (q.t[p.from] as number) < ra).length;
      const aheadB = pool.filter((q) => (q.t[p.to] as number) < rb).length;
      const ties = pool.filter((q) => q.t[p.from] === ra || q.t[p.to] === rb).length;
      assert.ok(Math.abs(aheadA - aheadB - (p.passed - p.passedBy)) <= ties, `${race.cat} ${r.bib} ${p.from}`);
    }
  }
});

test('segment boards are sorted, positive, and split by sex', () => {
  const boards = segmentBoards(k50);
  assert.equal(boards.length, k50.fin);
  for (const b of boards) {
    for (const sx of ['m', 'f'] as const) {
      const ts = b.bySex[sx].map((s) => s.time);
      assert.ok(ts.every((x, i) => x > 0 && (i === 0 || x >= ts[i - 1])));
      assert.ok(b.bySex[sx].every((s) => s.runner.sex === sx));
    }
    assert.equal(b.n, b.bySex.m.length + b.bySex.f.length);
  }
  // The 120K Singolangu → Pos 3 split of 0 seconds is a scan error and must not win.
  const k120b = segmentBoards(k120);
  assert.ok(k120b.every((b) => b.bySex.m.every((s) => s.time > 0)));
  // The 50K winner was fastest on most segments.
  const kings = segmentKings(boards, 'm');
  assert.equal(kings[0].runner, k50.finishers[0]);
  const places = segmentPlaces(boards, k50.finishers[0]);
  assert.equal(places.filter((p) => p.place === 1).length, kings[0].wins.length);
});

test('pacing types cover every classified finisher and each fifth sums to one', () => {
  for (const race of [k7, k50, k120]) {
    const p = pacing(race);
    assert.ok(p.mid > 0 && p.mid < race.fin);
    assert.ok(p.rows.length >= race.finishers.length * 0.6);
    const g = paceGroups(p);
    assert.equal(g.reduce((a, x) => a + x.n, 0), p.rows.length);
    for (const f of paceByFifth(p)) assert.ok(Math.abs(f.strong + f.even + f.fade - 1) < 1e-9);
    // The reference ratio is the median, so neither side of "even" holds more than half.
    for (const x of g) if (x.type !== 'even') assert.ok(x.n <= p.rows.length / 2 + 1);
  }
});

test('stops agree with the overview and the cut-off view adds up', () => {
  for (const race of [k7, k50, k120]) {
    const d = drops(race);
    const s = summary(race);
    assert.deepEqual(
      d.map((x) => x.stopped),
      s.stopped,
    );
    assert.ok(d.every((x) => x.behind <= x.stopped));
  }
  assert.equal(cotView(k7), null);
  const c = cotView(k50)!;
  assert.ok(c.within15 <= c.within30 && c.within30 <= c.within60 && c.within60 <= c.finishers);
  assert.equal(c.finishers, k50.finishers.length);
  assert.equal(c.over, k50.runners.filter((r) => r.status === 'O' && r.t[k50.fin] !== null).length);
  assert.ok(c.offsets.filter((o) => o.runner.status === 'F').every((o) => o.x <= 0));
});
