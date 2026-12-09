<script lang="ts">
  import type { Race } from '../lib/race';
  import { trackOf, trackAt, pointAtEffort, density, hotspots, type Route, type Density, type Hotspot } from '../lib/route';
  import { me, shortName } from '../lib/me.svelte';
  import { clock, num, multiDay } from '../lib/format';
  import { theme } from '../lib/theme.svelte';

  let { race, route }: { race: Race; route: Route } = $props();

  const total = $derived(route.km[route.km.length - 1]);
  const bin = $derived(total <= 20 ? 0.25 : total <= 60 ? 0.5 : 1);
  const step = $derived(total <= 60 ? 300 : 600);
  const d: Density = $derived(density(route, race.runners.map((r) => trackOf(route, r)), step, bin));
  /** The first kilometres are the start crush, which every race has. */
  const SKIP_KM = 2;
  const spots: Hotspot[] = $derived(hotspots(d, 3, Math.max(2, total / 8), SKIP_KM));
  const multi = $derived(multiDay(race.gun, d.rows * d.step));
  const clk = (s: number) => clock(race.gun, s, multi);

  // The visitor's own path ("Ini saya") through the crowd.
  const mine = $derived(race.byBib.get(me.bibIn(race.cat) ?? '') ?? null);
  const minePath = $derived.by(() => {
    if (!mine) return '';
    const tr = trackOf(route, mine);
    const a = Math.max(0, tr.ts[0]);
    const b = tr.ts[tr.ts.length - 1];
    const pts: string[] = [];
    for (let t = a; ; t = Math.min(b, t + d.step / 4)) {
      const k = pointAtEffort(route, trackAt(tr, t).e).km;
      pts.push(`${sx(t).toFixed(1)},${sy(k).toFixed(1)}`);
      if (t >= b) break;
    }
    return pts.join(' ');
  });

  const gateKm = $derived(route.gates.map((p) => route.km[p]));
  /** "Pos 2 → Pos 3" for a km along the course. */
  function stretch(k: number): string {
    let g = 0;
    while (g + 1 < gateKm.length - 1 && gateKm[g + 1] <= k) g++;
    return `${race.gates[g].name} → ${race.gates[g + 1].name}`;
  }
  const kmText = (k: number) => num(k, bin < 1 ? (bin < 0.5 ? 2 : 1) : 0);

  // ---- layout
  let width = $state(720);
  const M = { t: 10, r: 12, b: 28, l: 112 };
  const height = $derived(Math.max(260, Math.min(520, race.gates.length * 26)));
  const iw = $derived(Math.max(10, width - M.l - M.r));
  const ih = $derived(height - M.t - M.b);
  const cw = $derived(iw / d.rows);
  const ch = $derived(ih / d.cols);
  const sx = (t: number) => M.l + (t / (d.rows * d.step)) * iw;
  const sy = (k: number) => M.t + (k / (d.cols * d.bin)) * ih;

  const xTicks = $derived.by(() => {
    const span = d.rows * d.step;
    const every = [1, 2, 3, 4, 6, 12].find((h) => span / (h * 3600) <= Math.max(3, iw / 80)) ?? 12;
    const out: number[] = [];
    for (let t = 0; t <= span; t += every * 3600) out.push(t);
    return out;
  });

  // Gate labels down the side, skipping ones that would overlap the previous label.
  const yLabels = $derived.by(() => {
    const out: { g: number; y: number }[] = [];
    let last = -Infinity;
    gateKm.forEach((k, g) => {
      const y = sy(k);
      if (y - last >= 13 || g === gateKm.length - 1) {
        if (g === gateKm.length - 1 && y - last < 13) out.pop();
        out.push({ g, y });
        last = y;
      }
    });
    return out;
  });

  // ---- colour: one hue, light to dark (dark theme: dark to light), on a square-root scale.
  const RAMP = {
    light: ['#fbf1cc', '#f5cd47', '#d49a00', '#8f5600', '#3f2400'],
    dark: ['#2e2812', '#6f5714', '#b48b10', '#f5cd47', '#fff3c4'],
  };
  function hex(h: string): number[] {
    return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  function ramp(v: number, stops: string[]): string {
    const x = Math.min(1, Math.max(0, v)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x));
    const f = x - i;
    const a = hex(stops[i]);
    const b = hex(stops[i + 1]);
    return `rgb(${a.map((c, k) => Math.round(c + (b[k] - c) * f)).join(',')})`;
  }
  const scale = (n: number) => Math.sqrt(n / Math.max(1, d.max));
  const stops = $derived(theme.current === 'dark' ? RAMP.dark : RAMP.light);
  const legendStops = $derived(stops.map((s, i) => `${s} ${(i / (stops.length - 1)) * 100}%`).join(', '));
  const legendTicks = $derived.by(() => {
    const m = d.max;
    return [1, Math.round(m / 16), Math.round(m / 4), m].filter((v, i, a) => v >= 1 && a.indexOf(v) === i);
  });

  let cv = $state<HTMLCanvasElement | null>(null);

  $effect(() => {
    const c = cv;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(iw * dpr);
    c.height = Math.round(ih * dpr);
    c.style.width = `${iw}px`;
    c.style.height = `${ih}px`;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, iw, ih);
    for (let row = 0; row < d.rows; row++)
      for (let col = 0; col < d.cols; col++) {
        const n = d.counts[row * d.cols + col];
        if (!n) continue;
        ctx.fillStyle = ramp(scale(n), stops);
        // a hair of overlap so cells don't leave seams
        ctx.fillRect(row * cw, col * ch, cw + 0.5, ch + 0.5);
      }
  });

  // ---- hover
  let hover = $state<{ row: number; col: number } | null>(null);
  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const row = Math.floor((e.clientX - rect.left) / cw);
    const col = Math.floor((e.clientY - rect.top) / ch);
    hover = row >= 0 && row < d.rows && col >= 0 && col < d.cols ? { row, col } : null;
  }
  const tip = $derived.by(() => {
    if (!hover) return null;
    const n = d.counts[hover.row * d.cols + hover.col];
    const k0 = hover.col * d.bin;
    return {
      x: M.l + (hover.row + 0.5) * cw,
      y: M.t + hover.col * ch,
      when: `${clk(hover.row * d.step)}–${clk((hover.row + 1) * d.step)} WIB`,
      where: `KM ${kmText(k0)}–${kmText(Math.min(total, k0 + d.bin))} · ${stretch(k0 + d.bin / 2)}`,
      n,
    };
  });
</script>

<figure class="dens" bind:clientWidth={width}>
  <div class="legend">
    <span>Pelari per {d.bin < 1 ? `${num(d.bin * 1000)} m` : `${num(d.bin)} km`}</span>
    <span class="rampbox">
      <span class="ramp" style:background="linear-gradient(to right, {legendStops})"></span>
      {#each legendTicks as v (v)}
        <span class="lt" style:left="{scale(v) * 100}%">{num(v)}</span>
      {/each}
    </span>
    {#if mine && minePath}<span class="minekey"><i></i>lintasanmu ({shortName(mine.name)})</span>{/if}
  </div>
  <div class="plot" style:height="{height}px">
    <svg {width} {height} aria-hidden="true">
      {#each yLabels as l (l.g)}
        <line x1={M.l - 4} x2={M.l + iw} y1={l.y} y2={l.y} class="gate" />
        <text x={M.l - 8} y={l.y} dy="0.32em" text-anchor="end" class="tick">{race.gates[l.g].name}</text>
      {/each}
      {#each xTicks as t (t)}
        <line x1={sx(t)} x2={sx(t)} y1={M.t + ih} y2={M.t + ih + 4} class="axis" />
        <text x={sx(t)} y={height - 8} text-anchor="middle" class="tick">{clk(t)}</text>
      {/each}
    </svg>
    <canvas
      bind:this={cv}
      style:left="{M.l}px"
      style:top="{M.t}px"
      aria-hidden="true"
      onpointermove={onMove}
      onpointerleave={() => (hover = null)}></canvas>
    <svg class="over" {width} {height} aria-hidden="true">
      {#each yLabels as l (l.g)}
        <line x1={M.l} x2={M.l + iw} y1={l.y} y2={l.y} class="gate-over" />
      {/each}
      {#if minePath}
        <polyline points={minePath} class="mine-halo" />
        <polyline points={minePath} class="mine" />
      {/if}
      {#each spots as s, i (i)}
        {@const x = M.l + (s.row + 0.5) * cw}
        {@const y = M.t + (s.col + 0.5) * ch}
        <circle cx={x} cy={y} r="10" class="spot" />
        <text {x} {y} dy="0.35em" text-anchor="middle" class="spotn">{i + 1}</text>
      {/each}
    </svg>
    {#if tip}
      <div class="tip" style:left="{Math.min(Math.max(tip.x, 130), width - 130)}px" style:top="{tip.y}px">
        <b>{tip.when}</b><br />{tip.where}<br />{tip.n ? `${num(tip.n)} pelari` : 'tidak ada pelari'}
      </div>
    {/if}
  </div>
  <figcaption class="sr-only">Peta kepadatan pelari {race.cat}: sumbu datar jam, sumbu tegak posisi di rute.</figcaption>
</figure>

{#if spots.length}
  <ol class="spots">
    {#each spots as s, i (i)}
      {@const k0 = s.col * d.bin}
      <li>
        <span class="n">{i + 1}</span>
        <span>
          <b>KM {kmText(k0)}–{kmText(Math.min(total, k0 + d.bin))}</b>, {stretch(k0 + d.bin / 2)}, sekitar pukul
          {clk((s.row + 0.5) * d.step)}: <b>{num(s.count)} pelari</b> dalam {d.bin < 1 ? `${num(d.bin * 1000)} m` : `${num(d.bin)} km`}.
        </span>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .dens {
    position: relative;
    margin: 0;
  }

  .legend {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    font-size: 13px;
    color: var(--ink-2);
    margin-bottom: 24px;
    position: relative;
  }

  .rampbox {
    position: relative;
    width: 180px;
    height: 10px;
  }

  .ramp {
    display: block;
    height: 10px;
    border-radius: 2px;
  }

  .lt {
    position: absolute;
    top: 13px;
    transform: translateX(-50%);
    font-size: 11.5px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .plot {
    position: relative;
  }

  .plot svg,
  .plot canvas {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
  }

  .plot svg.over {
    pointer-events: none;
  }

  canvas {
    touch-action: pan-y;
  }

  .tick {
    font-size: 11.5px;
    fill: var(--ink-3);
  }

  .gate {
    stroke: var(--line);
  }

  .gate-over {
    stroke: var(--ink-3);
    stroke-opacity: 0.35;
    stroke-dasharray: 2 4;
  }

  .axis {
    stroke: var(--ink-3);
  }

  .mine,
  .mine-halo {
    fill: none;
    stroke-linejoin: round;
    stroke-linecap: round;
  }

  .mine {
    stroke: var(--ink);
    stroke-width: 2.5;
  }

  .mine-halo {
    stroke: var(--surface);
    stroke-width: 6;
  }

  .minekey {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }

  .minekey i {
    width: 20px;
    height: 3px;
    background: var(--ink);
    border-radius: 2px;
    box-shadow: 0 0 0 1.5px var(--surface);
  }

  .spot {
    fill: var(--surface);
    stroke: var(--ink);
    stroke-width: 2;
  }

  .spotn {
    font: 700 12px var(--sans);
    fill: var(--ink);
  }

  .spots {
    list-style: none;
    margin: 14px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
    max-width: 78ch;
  }

  .spots li {
    display: flex;
    gap: 10px;
    align-items: baseline;
  }

  .spots .n {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid var(--ink);
    font: 700 12px/1 var(--sans);
  }
</style>
