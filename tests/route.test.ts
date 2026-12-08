import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRace, CATEGORIES } from '../src/lib/race.ts';
import {
  parseRoute,
  positionAt,
  pointAtKm,
  pointAtEffort,
  timeAtKm,
  trackOf,
  trackAt,
  standings,
  segmentShape,
  density,
  hotspots,
  type Route,
} from '../src/lib/route.ts';

const json = (p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), 'utf8'));
const route = (cat: string): Route => parseRoute(json(`routes/${cat}.json`));

test('every category has a route with one ordered point per gate', () => {
  for (const cat of CATEGORIES) {
    const race = parseRace(json(`${cat}.json`));
    const r = route(cat);
    assert.equal(r.gates.length, race.gates.length, cat);
    assert.equal(r.gates[0], 0, cat);
    assert.equal(r.gates.at(-1), r.km.length - 1, cat);
    for (let i = 1; i < r.gates.length; i++) assert.ok(r.gates[i] > r.gates[i - 1], `${cat} gate ${i}`);
    for (let i = 1; i < r.km.length; i++) assert.ok(r.km[i] >= r.km[i - 1], `${cat} km ${i}`);
    // the track ends where it starts (loop course) and is near the official distance
    assert.ok(Math.abs(r.lat[0] - r.lat.at(-1)!) < 0.003 && Math.abs(r.lon[0] - r.lon.at(-1)!) < 0.003, cat);
    // (the "7K" course itself measures 7.8 km)
    assert.ok(Math.abs(r.km.at(-1)! / race.distance - 1) < 0.12, `${cat} ${r.km.at(-1)} vs ${race.distance}`);
  }
});

test('the 50K summit checkpoint is the highest point and sits on Lawu', () => {
  const r = route('50K');
  const race = parseRace(json('50K.json'));
  const top = r.gates[race.gates.findIndex((g) => g.name === 'Puncak Lawu')];
  assert.equal(r.ele[top], Math.max(...r.ele));
  assert.ok(r.ele[top] > 3200);
});

test('a runner is at each scanned gate at its scan time and moves forward in between', () => {
  const race = parseRace(json('50K.json'));
  const r = route('50K');
  const runner = race.byBib.get('5001')!;
  runner.t.forEach((t, g) => {
    if (t === null) return;
    const p = positionAt(r, runner, t, true);
    assert.ok(Math.abs(p.km - r.km[r.gates[g]]) < 1e-6, `gate ${g}`);
  });
  let prev = -1;
  for (let t = 0; t <= (runner.t[race.fin] as number); t += 300) {
    const p = positionAt(r, runner, t, true);
    assert.ok(p.km >= prev - 1e-9);
    prev = p.km;
  }
  assert.equal(positionAt(r, runner, 1e9, true).phase, 'finished');
  assert.equal(positionAt(r, runner, -100, true).phase, 'before');
});

test('climbs are slower than flats at the same effort pace', () => {
  // 0-5 km flat, then 5-10 km climbing 1000 m: effort 5 + (5 + 10) = 20 "km"
  const r = parseRoute({
    cat: '7K',
    source: 'test',
    lat: [0, 0, 0],
    lon: [0, 0.045, 0.09],
    ele: [1000, 1000, 2000],
    km: [0, 5, 10],
    gates: [0, 2],
  });
  const runner = { bib: '1', name: 'x', key: 'x', sex: 'm' as const, status: 'F' as const, t: [0, 4000] };
  // the flat quarter of the effort takes a quarter of the time
  assert.ok(Math.abs(positionAt(r, runner, 1000, true).km - 5) < 1e-9);
  // half the time is only a third of the way up the climb
  assert.ok(Math.abs(positionAt(r, runner, 2000, true).km - 6.666666) < 1e-3);
});

test('non-finishers stop at their last scan; timeAtKm inverts positionAt', () => {
  const race = parseRace(json('50K.json'));
  const r = route('50K');
  const dnf = race.runners.find((x) => x.status === 'D' && x.t.filter((t) => t !== null).length >= 3)!;
  const last = dnf.t.findLastIndex((t) => t !== null);
  const p = positionAt(r, dnf, 1e9, false);
  assert.equal(p.phase, 'stopped');
  assert.equal(p.gate, last);
  const runner = race.byBib.get('5001')!;
  const t = 3 * 3600;
  const km = positionAt(r, runner, t, true).km;
  assert.ok(Math.abs(timeAtKm(r, runner, km)! - t) < 5);
  assert.ok(Math.abs(pointAtKm(r, km).km - km) < 1e-9);
});

test('replay tracks agree with positionAt for every runner', () => {
  for (const cat of ['7K', '50K', '120K']) {
    const race = parseRace(json(`${cat}.json`));
    const r = route(cat);
    for (const runner of race.runners.slice(0, 200)) {
      const tr = trackOf(r, runner);
      for (const t of [-60, 0, 1800, 3 * 3600, 9 * 3600, 30 * 3600, 1e9]) {
        const s = trackAt(tr, t);
        const p = positionAt(r, runner, t, tr.finishes);
        assert.equal(s.phase, p.phase, `${cat} ${runner.bib} t=${t}`);
        assert.ok(Math.abs(pointAtEffort(r, s.e).km - p.km) < 1e-6, `${cat} ${runner.bib} t=${t}`);
      }
    }
  }
});

test('the live order at the end is the official finish order, without non-finishers', () => {
  const race = parseRace(json('50K.json'));
  const r = route('50K');
  const tracks = race.runners.map((x) => trackOf(r, x));
  const end = standings(tracks, tracks.map((tr) => trackAt(tr, 1e9)));
  const done = end.filter((s) => s.state.phase === 'finished').map((s) => s.track.runner.bib);
  const official = race.runners
    .filter((x) => x.t[race.fin] !== null)
    .sort((a, b) => (a.t[race.fin] as number) - (b.t[race.fin] as number))
    .map((x) => x.bib);
  assert.deepEqual(done, official);
  assert.ok(end.every((s) => s.state.phase === 'finished' || s.state.phase === 'before'));
  // mid-race, everyone on course is ordered by progress
  const mid = standings(tracks, tracks.map((tr) => trackAt(tr, 5 * 3600)));
  const moving = mid.filter((s) => s.state.phase === 'moving');
  for (let i = 1; i < moving.length; i++) assert.ok(moving[i - 1].state.e >= moving[i].state.e);
});

test('segment shapes split each course into its climbs and descents', () => {
  const r = route('50K');
  const race = parseRace(json('50K.json'));
  const top = race.gates.findIndex((g) => g.name === 'Puncak Lawu');
  // The leg into the summit climbs; the leg after it descends.
  assert.equal(segmentShape(r, top - 1, top).kind, 'up');
  assert.equal(segmentShape(r, top, top + 1).kind, 'down');
  let km = 0;
  for (let g = 0; g < race.fin; g++) km += segmentShape(r, g, g + 1).km;
  assert.ok(Math.abs(km - r.km.at(-1)!) < 1e-6);
});

test('density counts every runner on course once per time row', () => {
  const race = parseRace(json('15K.json'));
  const r = route('15K');
  const tracks = race.runners.map((x) => trackOf(r, x));
  const d = density(r, tracks, 600, 0.5);
  for (let row = 0; row < d.rows; row++) {
    const t = (row + 0.5) * d.step;
    const moving = tracks.filter((tr) => trackAt(tr, t).phase === 'moving').length;
    let sum = 0;
    for (let c = 0; c < d.cols; c++) sum += d.counts[row * d.cols + c];
    assert.equal(sum, moving, `row ${row}`);
  }
  const hs = hotspots(d, 3, 2, 1);
  assert.ok(hs.length > 0 && hs.every((h, i) => i === 0 || hs[i - 1].count >= h.count));
  assert.ok(hs.every((h) => h.col * d.bin >= 1));
  for (let i = 0; i < hs.length; i++)
    for (let j = 0; j < i; j++) assert.ok(Math.abs(hs[i].col - hs[j].col) * d.bin >= 2);
});
