<script lang="ts">
  import type { Route, SegmentShape } from '../lib/route';
  import type { Segment } from '../lib/stats';
  import { dur, num, pct } from '../lib/format';
  import { BEAT_BINS, beatClass } from './RouteMap.svelte';

  interface Props {
    route: Route;
    gates: string[];
    /** The runner's segments, compared with comparable runners. */
    segs: Segment[];
    shape: (from: number, to: number) => SegmentShape;
    caption: string;
  }

  let { route, gates, segs, shape, caption }: Props = $props();

  const KIND: Record<SegmentShape['kind'], string> = { up: 'tanjakan', down: 'turunan', mixed: 'naik-turun' };

  let width = $state(640);
  const H = 230;
  const M = { t: 12, r: 12, b: 30, l: 52 };
  const iw = $derived(Math.max(10, width - M.l - M.r));
  const ih = H - M.t - M.b;
  const total = $derived(route.km[route.km.length - 1]);
  const lo = $derived(Math.floor(Math.min(...route.ele) / 250) * 250);
  const hi = $derived(Math.max(Math.ceil(Math.max(...route.ele) / 250) * 250, lo + 250));
  const sx = (k: number) => M.l + (k / total) * iw;
  const sy = (e: number) => M.t + ih - ((e - lo) / (hi - lo)) * ih;

  const yTicks = $derived.by(() => {
    const step = hi - lo > 1500 ? 1000 : hi - lo > 600 ? 500 : 250;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
    return out;
  });
  const xTicks = $derived.by(() => {
    const step = [1, 2, 5, 10, 20, 25, 50].find((s) => total / s <= Math.max(3, iw / 70)) ?? 50;
    const out: number[] = [];
    for (let v = 0; sx(total) - sx(v) > 40; v += step) out.push(v);
    return out;
  });

  /** Route points between two point indices, thinned to about one per pixel. */
  function line(a: number, b: number): string {
    let d = '';
    let lastX = -Infinity;
    for (let i = a; i <= b; i++) {
      const x = sx(route.km[i]);
      if (i !== a && i !== b && x - lastX < 1) continue;
      d += `${d ? 'L' : 'M'}${x.toFixed(1)},${sy(route.ele[i]).toFixed(1)}`;
      lastX = x;
    }
    return d;
  }

  function area(a: number, b: number): string {
    return `${line(a, b)}L${sx(route.km[b]).toFixed(1)},${M.t + ih}L${sx(route.km[a]).toFixed(1)},${M.t + ih}Z`;
  }

  // One band per stretch between the runner's scans; unscanned stretches stay neutral.
  const bands = $derived.by(() => {
    const out: { from: number; to: number; seg: Segment | null; a: number; b: number }[] = [];
    const byFrom = new Map(segs.map((s) => [s.from, s]));
    let g = 0;
    while (g < gates.length - 1) {
      const s = byFrom.get(g);
      const to = s ? s.to : g + 1;
      out.push({ from: g, to, seg: s ?? null, a: route.gates[g], b: route.gates[to] });
      g = to;
    }
    return out;
  });

  let hover = $state<number | null>(null);

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const k = ((e.clientX - rect.left - M.l) / iw) * total;
    const i = bands.findIndex((b) => k >= route.km[b.a] && k <= route.km[b.b]);
    hover = i >= 0 ? i : null;
  }

  const tip = $derived.by(() => {
    if (hover === null) return null;
    const b = bands[hover];
    const sh = shape(b.from, b.to);
    const x = (sx(route.km[b.a]) + sx(route.km[b.b])) / 2;
    let top = Infinity;
    for (let i = b.a; i <= b.b; i++) top = Math.min(top, sy(route.ele[i]));
    return { b, sh, x, y: top };
  });
</script>

<figure class="elev" bind:clientWidth={width}>
  <div class="legend">
    {#each BEAT_BINS as b (b.cls)}
      <span><i style:background="var(--{b.cls})"></i>{b.label}</span>
    {/each}
    <span><i style:background="var(--field)"></i>tanpa pembanding</span>
  </div>
  <svg {width} height={H} role="img" aria-label={caption} onpointermove={onMove} onpointerleave={() => (hover = null)}>
    {#each yTicks as v (v)}
      <line x1={M.l} x2={M.l + iw} y1={sy(v)} y2={sy(v)} class="grid" />
      <text x={M.l - 8} y={sy(v)} dy="0.32em" text-anchor="end" class="tick">{num(v)} m</text>
    {/each}
    {#each xTicks as v (v)}
      <text x={sx(v)} y={H - 8} text-anchor="middle" class="tick">{v}</text>
    {/each}
    <text x={M.l + iw} y={H - 8} text-anchor="end" class="tick">{num(total, 1)} km</text>
    {#each bands as b, i (b.from)}
      <path
        d={area(b.a, b.b)}
        style:fill={b.seg ? `var(--${beatClass(b.seg.beat)})` : 'var(--field)'}
        class="band"
        class:dim={hover !== null && hover !== i} />
    {/each}
    {#each bands as b (b.from)}
      <line x1={sx(route.km[b.a])} x2={sx(route.km[b.a])} y1={M.t + ih} y2={M.t + ih + 5} class="gtick" />
    {/each}
    <path d={line(0, route.km.length - 1)} class="profile" />
  </svg>
  {#if tip}
    <div class="tip" style:left="{Math.min(Math.max(tip.x, 120), width - 120)}px" style:top="{tip.y}px">
      <b>{gates[tip.b.from]} → {gates[tip.b.to]}</b><br />
      {num(tip.sh.km, 1)} km {KIND[tip.sh.kind]} · +{num(tip.sh.gain)} m / −{num(tip.sh.loss)} m<br />
      {#if tip.b.seg}
        {dur(tip.b.seg.time)} · lebih cepat dari {pct(tip.b.seg.beat)} pelari setara
      {:else}
        tidak ada pembanding untuk ruas ini
      {/if}
    </div>
  {/if}
  <figcaption class="sr-only">{caption}</figcaption>
</figure>

<style>
  .elev {
    position: relative;
    margin: 0;
  }

  svg {
    display: block;
    overflow: visible;
    touch-action: pan-y;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    font-size: 13px;
    color: var(--ink-2);
    margin-bottom: 8px;
  }

  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .legend i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  .grid {
    stroke: var(--line);
  }

  .tick {
    font-size: 11.5px;
    fill: var(--ink-3);
  }

  .band {
    stroke: var(--surface);
    stroke-width: 1;
    transition: opacity 0.12s;
  }

  .band.dim {
    opacity: 0.35;
  }

  .gtick {
    stroke: var(--ink-2);
  }

  .profile {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
</style>
