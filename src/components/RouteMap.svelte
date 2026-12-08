<script lang="ts" module>
  /** Diverging bins on "share of comparable runners who were slower" (Segment.beat). */
  export const BEAT_BINS = [
    { max: 0.2, cls: 'b0', label: 'jauh lebih lambat' },
    { max: 0.4, cls: 'b1', label: 'lebih lambat' },
    { max: 0.6, cls: 'b2', label: 'setara' },
    { max: 0.8, cls: 'b3', label: 'lebih cepat' },
    { max: 1.01, cls: 'b4', label: 'jauh lebih cepat' },
  ];

  export function beatClass(beat: number): string {
    return (BEAT_BINS.find((b) => beat < b.max) ?? BEAT_BINS[4]).cls;
  }
</script>

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import type { Race, Runner } from '../lib/race';
  import type { Segment } from '../lib/stats';
  import { loadRoute, positionAt, timeAtKm, pointAtKm, type Route, type Position } from '../lib/route';
  import { dur, num, pct, km as kmLabel } from '../lib/format';

  interface Props {
    race: Race;
    runner: Runner;
    other: Runner | null;
    segs: Segment[];
    /** WIB clock for a time since the gun. */
    clk: (s: number | null) => string;
  }

  let { race, runner, other, segs, clk }: Props = $props();

  // ---- data -------------------------------------------------------------------------
  let route = $state.raw<Route | null>(null);
  let failed = $state<string | null>(null);

  $effect(() => {
    const cat = race.cat;
    route = null;
    failed = null;
    loadRoute(cat)
      .then((r) => {
        if (race.cat === cat) route = r;
      })
      .catch((e: Error) => (failed = e.message));
  });

  const lastT = (r: Runner) => r.t.findLast((x) => x !== null) ?? 0;
  const tEnd = $derived(Math.max(1, lastT(runner), other ? lastT(other) : 0));
  const done = (r: Runner) => r.status === 'F';

  // ---- replay -----------------------------------------------------------------------
  let t = $state(0);
  let playing = $state(false);
  let speed = $state(1);
  /** Seconds of screen time for the whole replay at 1×. */
  const REPLAY_SECONDS = 40;
  let raf = 0;

  $effect(() => {
    void runner.bib;
    void other?.bib;
    stop();
    t = tEnd;
  });

  function frame(prev: number) {
    raf = requestAnimationFrame((now) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      t = Math.min(tEnd, t + (dt * speed * tEnd) / REPLAY_SECONDS);
      if (t >= tEnd) playing = false;
      else frame(now);
    });
  }

  function play() {
    if (playing) return stop();
    if (t >= tEnd) t = 0;
    playing = true;
    frame(performance.now());
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
  }

  onDestroy(stop);

  const pos = $derived(route ? positionAt(route, runner, t, done(runner)) : null);
  const opos = $derived(route && other ? positionAt(route, other, t, done(other)) : null);

  function where(p: Position, r: Runner): string {
    const g = race.gates;
    if (p.phase === 'before') return 'belum melewati garis start';
    if (p.phase === 'finished') return 'sudah finish';
    if (p.phase === 'stopped') return `scan terakhir di ${g[p.gate].name}${r.status === 'F' ? '' : '; tidak tercatat lagi'}`;
    return `antara ${g[p.gate].name} dan ${g[p.next as number].name}`;
  }

  // ---- map --------------------------------------------------------------------------
  let mapEl = $state<HTMLDivElement | null>(null);
  let L = $state.raw<typeof Leaflet | null>(null);
  let map = $state.raw<Leaflet.Map | null>(null);
  let staticLayer: Leaflet.LayerGroup | null = null;
  let runnerLayer: Leaflet.LayerGroup | null = null;
  interface Drawn {
    pieces: { line: Leaflet.Polyline; from: number; to: number }[];
    me: Leaflet.CircleMarker;
    them: Leaflet.CircleMarker | null;
  }
  let drawn = $state.raw<Drawn | null>(null);

  $effect(() => {
    if (!mapEl || L) return;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      L = ((mod as unknown as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet;
    });
  });

  onDestroy(() => map?.remove());

  const ll = (r: Route, i: number): [number, number] => [r.lat[i], r.lon[i]];

  // Map, tiles and the plain route: once per route.
  $effect(() => {
    if (!L || !mapEl || !route) return;
    const r = route;
    let m = untrack(() => map);
    if (!m) {
      m = L.map(mapEl, { scrollWheelZoom: false, zoomSnap: 0.25 });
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
    }
    staticLayer?.remove();
    const all = r.lat.map((_, i) => ll(r, i));
    staticLayer = L.layerGroup([
      L.polyline(all, { className: 'rt-case', interactive: false }),
      L.polyline(all, { className: 'rt-base', interactive: false }),
    ]).addTo(m);
    m.fitBounds(L.latLngBounds(all), { padding: [16, 16] });
    map = m;
  });

  // Coloured pieces between scans, checkpoints and the runner dots: once per runner.
  $effect(() => {
    if (!L || !map || !route) return;
    const r = route;
    const gates = race.gates;
    runnerLayer?.remove();
    const group = L.layerGroup();

    const scanned = runner.t.flatMap((x, i) => (x === null ? [] : [i]));
    if (scanned[0] !== 0) scanned.unshift(0);
    const segBy = new Map(segs.map((s) => [`${s.from}-${s.to}`, s]));
    const out: Drawn['pieces'] = [];
    for (let k = 0; k + 1 < scanned.length; k++) {
      const a = scanned[k];
      const b = scanned[k + 1];
      const s = segBy.get(`${a}-${b}`);
      const line = L.polyline([], { className: `rt-seg ${s ? beatClass(s.beat) : 'bn'}` });
      line.bindTooltip(
        s
          ? `<b>${gates[a].name} → ${gates[b].name}</b><br>${dur(s.time)} · lebih cepat dari ${pct(s.beat)} pelari setara`
          : `<b>${gates[a].name} → ${gates[b].name}</b><br>tidak ada pembanding`,
        { sticky: true, className: 'rt-tip' },
      );
      group.addLayer(line);
      out.push({ line, from: r.gates[a], to: r.gates[b] });
    }

    // Checkpoints; gates at the same spot (start/finish, Pos 5 twice) share one marker.
    const spots = new Map<string, number[]>();
    r.gates.forEach((p, g) => {
      const key = `${r.lat[p].toFixed(4)},${r.lon[p].toFixed(4)}`;
      spots.set(key, [...(spots.get(key) ?? []), g]);
    });
    for (const gs of spots.values()) {
      const p = r.gates[gs[0]];
      const rows = gs
        .map((g) => {
          const x = runner.t[g];
          const k = gates[g].km;
          return `<b>${gates[g].name}</b>${k != null ? ` · ${kmLabel(k)}` : ''}<br>${x === null ? 'tidak tercatat' : `tiba ${clk(x)} WIB · ${dur(x)}`}`;
        })
        .join('<br>');
      group.addLayer(
        L.circleMarker(ll(r, p), { radius: 5, className: 'rt-gate' }).bindTooltip(rows, { className: 'rt-tip', direction: 'top', offset: [0, -4] }),
      );
    }

    const them = other ? L.circleMarker([0, 0], { radius: 7, className: 'rt-them' }).bindTooltip(other.name, { className: 'rt-tip' }) : null;
    const me = L.circleMarker([0, 0], { radius: 8, className: 'rt-me' }).bindTooltip(runner.name, { className: 'rt-tip' });
    if (them) group.addLayer(them);
    group.addLayer(me);
    runnerLayer = group.addTo(map);
    drawn = { pieces: out, me, them };
  });

  // Progress: grow the coloured pieces up to the runner and move the dots.
  $effect(() => {
    const d = drawn;
    if (!d || !route || !pos) return;
    const r = route;
    const at = pos.at;
    for (const pc of d.pieces) {
      if (at <= pc.from) pc.line.setLatLngs([]);
      else if (at >= pc.to) pc.line.setLatLngs(range(r, pc.from, pc.to));
      else pc.line.setLatLngs([...range(r, pc.from, Math.floor(at)), [pos.lat, pos.lon]]);
    }
    d.me.setLatLng([pos.lat, pos.lon]);
    if (d.them && opos) d.them.setLatLng([opos.lat, opos.lon]);
  });

  function range(r: Route, a: number, b: number): [number, number][] {
    const out: [number, number][] = [];
    for (let i = a; i <= b; i++) out.push(ll(r, i));
    return out;
  }

  // ---- elevation profile ------------------------------------------------------------
  let width = $state(640);
  const H = 150;
  const M = { t: 12, r: 12, b: 24, l: 46 };
  const iw = $derived(Math.max(10, width - M.l - M.r));
  const ih = H - M.t - M.b;

  const eRange = $derived.by(() => {
    if (!route) return { lo: 0, hi: 1 };
    const lo = Math.floor(Math.min(...route.ele) / 250) * 250;
    const hi = Math.ceil(Math.max(...route.ele) / 250) * 250;
    return { lo, hi: Math.max(hi, lo + 250) };
  });
  const total = $derived(route ? route.km[route.km.length - 1] : 1);
  const px = (k: number) => M.l + (k / total) * iw;
  const py = (e: number) => M.t + ih - ((e - eRange.lo) / (eRange.hi - eRange.lo)) * ih;

  const profile = $derived.by(() => {
    if (!route) return { line: '', area: '' };
    const r = route;
    // one vertex per horizontal pixel is plenty
    let d = '';
    let lastX = -1;
    r.km.forEach((k, i) => {
      const x = px(k);
      if (i && i < r.km.length - 1 && x - lastX < 1) return;
      d += `${d ? 'L' : 'M'}${x.toFixed(1)},${py(r.ele[i]).toFixed(1)}`;
      lastX = x;
    });
    return { line: d, area: `${d}L${px(total)},${M.t + ih}L${px(0)},${M.t + ih}Z` };
  });

  const yTicks = $derived.by(() => {
    const { lo, hi } = eRange;
    const step = hi - lo > 1500 ? 1000 : hi - lo > 600 ? 500 : 250;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
    return out;
  });

  const xTicks = $derived.by(() => {
    const step = [1, 2, 5, 10, 20, 25].find((s) => total / s <= Math.max(3, iw / 70)) ?? 50;
    const out: number[] = [];
    // keep clear of the total-distance label at the right end
    for (let v = 0; px(total) - px(v) > 44; v += step) out.push(v);
    return out;
  });

  let hoverKm = $state<number | null>(null);
  let scrubbing = false;

  function kmFromEvent(e: MouseEvent): number {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    return Math.min(total, Math.max(0, ((e.clientX - rect.left - M.l) / iw) * total));
  }

  function seek(e: MouseEvent) {
    if (!route) return;
    const x = timeAtKm(route, runner, kmFromEvent(e));
    if (x !== null) {
      stop();
      t = Math.min(tEnd, Math.max(0, x));
    }
  }

  const hover = $derived.by(() => {
    if (hoverKm === null || !route) return null;
    const p = pointAtKm(route, hoverKm);
    let g = 0;
    route.gates.forEach((gi, i) => {
      if (Math.abs(route!.km[gi] - hoverKm!) < Math.abs(route!.km[route!.gates[g]] - hoverKm!)) g = i;
    });
    const near = Math.abs(route.km[route.gates[g]] - hoverKm) < total / 60 ? race.gates[g].name : null;
    const when = timeAtKm(route, runner, hoverKm);
    return { p, near, when };
  });
</script>

<div class="wrap">
  {#if failed}
    <p class="note">{failed}</p>
  {/if}
  <div class="map" bind:this={mapEl} role="region" aria-label="Peta rute {race.cat} dan posisi {runner.name}"></div>

  {#if pos}
    <div class="controls no-print">
      <button class="btn play" type="button" onclick={play} aria-label={playing ? 'Jeda' : 'Putar ulang perjalanan'}>
        {#if playing}
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
          Jeda
        {:else}
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2l10 6-10 6z" /></svg>
          {t >= tEnd ? 'Putar ulang' : 'Lanjut'}
        {/if}
      </button>
      <input
        class="slider"
        type="range"
        min="0"
        max={Math.ceil(tEnd)}
        step="60"
        value={t}
        aria-label="Waktu sejak start"
        aria-valuetext="{clk(t)} WIB, {dur(t)} sejak start"
        oninput={(e) => (stop(), (t = +(e.currentTarget as HTMLInputElement).value))} />
      <div class="seg speed" role="group" aria-label="Kecepatan putar ulang">
        {#each [1, 2, 4] as s (s)}
          <button type="button" aria-pressed={speed === s} onclick={() => (speed = s)}>{s}×</button>
        {/each}
      </div>
    </div>

    <div class="readout">
      <div class="clock">
        <span class="big num">{clk(t)}</span>
        <span class="muted">WIB · {dur(t)} sejak pistol start</span>
      </div>
      <div class="who">
        <span class="dot me"></span>
        <span>
          <b>{runner.name}</b>: {where(pos, runner)} · KM {num(pos.km, 1)} di jalur · {num(pos.ele)} m
        </span>
      </div>
      {#if other && opos}
        <div class="who">
          <span class="dot them"></span>
          <span>
            <b>{other.name}</b>: {where(opos, other)} · KM {num(opos.km, 1)} · {opos.km > pos.km ? 'di depan' : opos.km < pos.km ? 'di belakang' : 'bersama'}
            ({num(Math.abs(opos.km - pos.km), 1)} km)
          </span>
        </div>
      {/if}
    </div>
  {/if}

  {#if route}
    <figure class="profile" bind:clientWidth={width}>
      <svg
        {width}
        height={H}
        role="img"
        aria-label="Profil elevasi rute {race.cat}"
        onpointerdown={(e) => ((scrubbing = true), (e.currentTarget as SVGElement).setPointerCapture(e.pointerId), seek(e))}
        onpointermove={(e) => ((hoverKm = kmFromEvent(e)), scrubbing && seek(e))}
        onpointerup={() => (scrubbing = false)}
        onpointercancel={() => (scrubbing = false)}
        onpointerleave={() => (hoverKm = null)}>
        {#each yTicks as v (v)}
          <line x1={M.l} x2={M.l + iw} y1={py(v)} y2={py(v)} class="grid" />
          <text x={M.l - 8} y={py(v)} dy="0.32em" text-anchor="end" class="tick">{num(v)} m</text>
        {/each}
        {#each xTicks as v (v)}
          <text x={px(v)} y={H - 6} text-anchor="middle" class="tick">{v}</text>
        {/each}
        <text x={M.l + iw} y={H - 6} text-anchor="end" class="tick">{num(total, 1)} km</text>
        <path d={profile.area} class="area" />
        <clipPath id="passed-{race.cat}">
          <rect x={M.l} y="0" width={Math.max(0, px(pos?.km ?? 0) - M.l)} height={H} />
        </clipPath>
        <path d={profile.area} class="area-done" clip-path="url(#passed-{race.cat})" />
        <path d={profile.line} class="eline" />
        {#each route.gates as gi, g (g)}
          <line x1={px(route.km[gi])} x2={px(route.km[gi])} y1={M.t + ih} y2={M.t + ih + 5} class="gtick" />
        {/each}
        {#if opos}
          <circle cx={px(opos.km)} cy={py(opos.ele)} r="5" class="pt them" />
        {/if}
        {#if pos}
          <line x1={px(pos.km)} x2={px(pos.km)} y1={M.t} y2={M.t + ih} class="now" />
          <circle cx={px(pos.km)} cy={py(pos.ele)} r="6" class="pt me" />
        {/if}
        {#if hover}
          <line x1={px(hover.p.km)} x2={px(hover.p.km)} y1={M.t} y2={M.t + ih} class="cross" />
        {/if}
      </svg>
      {#if hover}
        <div class="tip" style:left="{Math.min(Math.max(px(hover.p.km), 90), width - 90)}px" style:top="{py(hover.p.ele)}px">
          {#if hover.near}<b>{hover.near}</b><br />{/if}
          KM {num(hover.p.km, 1)} · {num(hover.p.ele)} m
          {#if hover.when !== null}<br />lewat ±{clk(hover.when)} WIB · klik atau geser untuk lompat{/if}
        </div>
      {/if}
      <figcaption class="sr-only">Profil elevasi; garis vertikal menandai posisi {runner.name}.</figcaption>
    </figure>
  {/if}

  <div class="legend">
    <span class="label">Segmen dibanding pelari setara</span>
    {#each BEAT_BINS as b (b.cls)}
      <span class="key"><i class="sw {b.cls}"></i>{b.label}</span>
    {/each}
    <span class="key"><i class="sw bn"></i>tanpa pembanding</span>
    <span class="key"><i class="sw todo"></i>belum dilalui</span>
  </div>
</div>

<style>
  .wrap {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .map {
    height: min(460px, 62vh);
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--field-2);
    z-index: 0;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .play {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 128px;
    justify-content: center;
  }

  .play svg {
    fill: currentColor;
  }

  .slider {
    flex: 1;
    min-width: 0;
    accent-color: var(--accent-strong);
    height: 40px;
  }

  .speed button {
    min-height: 38px;
  }

  .readout {
    display: grid;
    gap: 4px;
  }

  .clock {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }

  .clock .big {
    font-size: 30px;
  }

  .who {
    display: flex;
    gap: 8px;
    align-items: baseline;
    min-width: 0;
  }

  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    transform: translateY(1px);
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 3px var(--ink-3);
  }

  .dot.me {
    background: var(--ink);
  }

  .dot.them {
    background: var(--s2);
  }

  .profile {
    position: relative;
    margin: 0;
  }

  .profile svg {
    display: block;
    overflow: visible;
    cursor: pointer;
    touch-action: pan-y;
  }

  .grid {
    stroke: var(--line);
  }

  .tick {
    font-size: 11.5px;
    fill: var(--ink-3);
  }

  .area {
    fill: var(--field-2);
  }

  .area-done {
    fill: var(--field);
  }

  .eline {
    fill: none;
    stroke: var(--ink-2);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }

  .gtick {
    stroke: var(--ink-2);
  }

  .now {
    stroke: var(--ink);
    stroke-width: 1;
  }

  .cross {
    stroke: var(--ink-3);
    stroke-dasharray: 2 3;
  }

  .pt {
    stroke: var(--surface);
    stroke-width: 2;
  }

  .pt.me {
    fill: var(--ink);
  }

  .pt.them {
    fill: var(--s2);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    align-items: center;
    font-size: 13px;
    color: var(--ink-2);
  }

  .key {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .sw {
    width: 18px;
    height: 4px;
    border-radius: 2px;
  }

  @media (max-width: 640px) {
    .map {
      height: 340px;
      margin: 0 -16px;
      border-radius: 0;
      border-left: 0;
      border-right: 0;
    }
    .controls {
      flex-wrap: wrap;
    }
    .slider {
      flex-basis: 100%;
      order: 3;
    }
    .clock .big {
      font-size: 26px;
    }
  }

  /* Leaflet draws outside this component: global, but scoped by class names. */
  :global(:root) {
    --b0: #c42f30;
    --b1: #ea8a8a;
    --b2: #8e949c;
    --b3: #7fb2ea;
    --b4: #1b67c2;
    --bn: #b9a37a;
  }

  :global(:root[data-theme='dark']) {
    --b0: #f06465;
    --b1: #a65a5a;
    --b2: #6d737c;
    --b3: #4b7cb3;
    --b4: #5aa6f6;
    --bn: #8c7b5a;
  }

  .sw.b0, :global(.rt-seg.b0) { background: var(--b0); stroke: var(--b0); }
  .sw.b1, :global(.rt-seg.b1) { background: var(--b1); stroke: var(--b1); }
  .sw.b2, :global(.rt-seg.b2) { background: var(--b2); stroke: var(--b2); }
  .sw.b3, :global(.rt-seg.b3) { background: var(--b3); stroke: var(--b3); }
  .sw.b4, :global(.rt-seg.b4) { background: var(--b4); stroke: var(--b4); }
  .sw.bn, :global(.rt-seg.bn) { background: var(--bn); stroke: var(--bn); }

  .sw.todo {
    background: repeating-linear-gradient(90deg, var(--ink-2) 0 4px, transparent 4px 7px);
  }

  :global(.rt-seg) {
    stroke-width: 5;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-opacity: 1;
    fill: none;
  }

  :global(.rt-case) {
    stroke: var(--surface);
    stroke-width: 9;
    stroke-opacity: 0.85;
    stroke-linejoin: round;
    fill: none;
  }

  :global(.rt-base) {
    stroke: var(--ink-2);
    stroke-width: 2;
    stroke-dasharray: 4 4;
    stroke-opacity: 1;
    fill: none;
  }

  :global(.rt-gate) {
    stroke: var(--ink);
    stroke-width: 2;
    fill: var(--surface);
    fill-opacity: 1;
  }

  :global(.rt-me) {
    stroke: var(--surface);
    stroke-width: 3;
    fill: var(--ink);
    fill-opacity: 1;
  }

  :global(.rt-them) {
    stroke: var(--surface);
    stroke-width: 3;
    fill: var(--s2);
    fill-opacity: 1;
  }

  :global(.leaflet-tooltip.rt-tip) {
    background: var(--ink);
    color: var(--bg);
    border: 0;
    border-radius: 3px;
    font: 400 12.5px/1.4 var(--sans);
    box-shadow: none;
  }

  :global(.leaflet-tooltip-top.rt-tip::before) {
    border-top-color: var(--ink);
  }

  :global(.leaflet-tooltip-bottom.rt-tip::before) {
    border-bottom-color: var(--ink);
  }

  :global(.leaflet-tooltip-left.rt-tip::before) {
    border-left-color: var(--ink);
  }

  :global(.leaflet-tooltip-right.rt-tip::before) {
    border-right-color: var(--ink);
  }

  /* Dark theme: darken the map tiles only; the route keeps its colours. */
  :global(:root[data-theme='dark'] .leaflet-tile-pane) {
    filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.9);
  }

  :global(:root[data-theme='dark'] .leaflet-container) {
    background: #1e2024;
  }

  :global(:root[data-theme='dark'] .leaflet-bar a),
  :global(:root[data-theme='dark'] .leaflet-control-layers),
  :global(:root[data-theme='dark'] .leaflet-control-attribution) {
    background: var(--surface);
    color: var(--ink-2);
    border-color: var(--line-2);
  }

  :global(:root[data-theme='dark'] .leaflet-control-attribution a) {
    color: var(--ink);
  }
</style>
