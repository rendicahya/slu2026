import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRace, findRunners, fold, type Race } from '../src/lib/race.ts';
import { predict, plan, segments, companions, summary, officialRank, finishBins } from '../src/lib/stats.ts';
import { dur, clock, parseHM, delta } from '../src/lib/format.ts';

function load(cat: string): Race {
  return parseRace(JSON.parse(readFileSync(new URL(`../public/data/${cat}.json`, import.meta.url), 'utf8')));
}

const k7 = load('7K');
const k50 = load('50K');

test('snapshot counts match the written analyses', () => {
  assert.equal(k7.runners.length, 1093);
  assert.equal(k7.finishers.length, 1086);
  assert.equal(k50.runners.length, 1035);
  assert.equal(k50.finishers.length, 759);
  const s = summary(k50);
  assert.equal(s.reached[0], 1035);
  assert.equal(s.reached[k50.fin], 759);
  assert.equal(s.stopped.reduce((a, b) => a + b, 0), 1035 - 759);
});

test('finishers are sorted and ranked', () => {
  for (let i = 1; i < k50.finishers.length; i++) {
    assert.ok((k50.finishers[i].t[k50.fin] as number) >= (k50.finishers[i - 1].t[k50.fin] as number));
  }
  const r = officialRank(k50, k50.finishers[0]);
  assert.deepEqual([r?.overall, r?.sex], [1, 1]);
});

test('formatting', () => {
  assert.equal(dur(3723), '1:02:03');
  assert.equal(dur(3723, false), '1:02');
  assert.equal(dur(null), '–');
  assert.equal(delta(-125), '−2 mnt');
  assert.equal(delta(3900), '+1 j 05 mnt');
  assert.equal(parseHM('4:05'), 4 * 3600 + 300);
  assert.equal(parseHM('4:75'), null);
  assert.equal(clock(k7.gun, 0), '08:00');
  assert.equal(clock(k50.gun, 16 * 3600, true), 'Sab 16:00');
});

test('7K prediction from Nglurah 08:40 lands near 10:00 (written analysis)', () => {
  const p = predict(k7, 1, 40 * 60, null);
  assert.ok(p.n >= 20 && p.n <= 60);
  assert.ok(p.finishRate > 0.95);
  const median = clock(k7.gun, p.q50);
  assert.ok(median >= '09:50' && median <= '10:10', median);
  assert.ok(!p.outside);
});

test('50K late arrival at Candi Cetho has a low finish rate', () => {
  const early = predict(k50, 6, 8 * 3600, 'm');
  const late = predict(k50, 6, 12 * 3600, 'm');
  assert.ok(early.finishRate > late.finishRate);
  assert.ok(late.finishRate < 0.5);
});

test('plan medians increase along the route and end near the target', () => {
  for (const race of [k7, k50]) {
    const target = race.finishers[Math.floor(race.finishers.length / 2)].t[race.fin] as number;
    const p = plan(race, target, null);
    for (let i = 1; i < p.rows.length; i++) assert.ok(p.rows[i].q50 > p.rows[i - 1].q50);
    assert.ok(Math.abs(p.rows[p.rows.length - 1].q50 - target) < 600);
    for (const r of p.rows) assert.ok(r.chance >= 0 && r.chance <= 1);
  }
});

test('segments and companions are well-formed', () => {
  const r = k50.finishers[100];
  const segs = segments(k50, r);
  assert.ok(segs.length > 3);
  for (const s of segs) {
    assert.ok(s.beat >= 0 && s.beat <= 1);
    assert.ok(s.to > s.from);
  }
  const m = companions(k7, k7.finishers[500]);
  for (const c of m) assert.ok(c.gates >= 2 && c.maxGap <= 10);
});

test('histogram bins hold every finisher', () => {
  const { bins } = finishBins(k50);
  assert.equal(bins.reduce((a, b) => a + b.m + b.f, 0), 759);
});

test('names are present and searchable', () => {
  assert.ok(k50.runners.every((r) => r.name.trim().length > 0));
  assert.equal(fold('  Ánna   BUDI '), 'anna budi');
  const w = k50.byBib.get('5001')!;
  assert.equal(w.name, 'Putra Julio Ekdo Badayu');
  assert.equal(findRunners(k50, 'badayu JULIO')[0].bib, '5001');
  assert.equal(findRunners(k50, '5001')[0].bib, '5001');
  assert.equal(findRunners(k50, 'zzzzqx').length, 0);
  // A whole-word match ranks above a name where it is only part of a word.
  const budi = findRunners(k50, 'budi', 50).map((r) => r.key);
  assert.ok(budi[0].startsWith('budi '));
  assert.ok(budi.indexOf('budi santoso') < budi.indexOf('arip budianto'));
});