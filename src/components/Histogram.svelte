<script lang="ts" module>
  export interface HBin {
    x0: number;
    x1: number;
    values: number[];
  }
  export interface HSeries {
    name: string;
    color: string;
  }
  export interface HMarker {
    x: number;
    label: string;
    color?: string;
    dashed?: boolean;
  }
</script>

<script lang="ts">
  interface Props {
    bins: HBin[];
    series: HSeries[];
    markers?: HMarker[];
    band?: { from: number; to: number; label: string } | null;
    fmt: (s: number) => string;
    tip: (b: HBin) => string;
    height?: number;
    yLabel?: string;
    caption: string;
  }

  let { bins, series, markers = [], band = null, fmt, tip, height = 220, yLabel = 'pelari', caption }: Props =
    $props();

  let width = $state(640);
  let hover = $state<number | null>(null);

  const M = { t: 26, r: 12, b: 28, l: 40 };
  const iw = $derived(Math.max(10, width - M.l - M.r));
  const ih = $derived(height - M.t - M.b);

  const x0 = $derived(Math.min(bins[0]?.x0 ?? 0, ...markers.map((m) => m.x), band?.from ?? Infinity));
  const x1 = $derived(Math.max(bins[bins.length - 1]?.x1 ?? 1, ...markers.map((m) => m.x), band?.to ?? -Infinity));
  const sx = (v: number) => M.l + ((v - x0) / (x1 - x0 || 1)) * iw;

  const ymax = $derived(Math.max(1, ...bins.map((b) => b.values.reduce((a, c) => a + c, 0))));
  const yTicks = $derived(niceTicks(ymax));
  const ytop = $derived(yTicks[yTicks.length - 1]);
  const sy = (v: number) => M.t + ih - (v / ytop) * ih;

  const xTicks = $derived(timeTicks(x0, x1, iw));

  function niceTicks(max: number): number[] {
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10;
    const out = [];
    for (let v = 0; v <= max + step * 0.999; v += step) out.push(Math.round(v));
    return out;
  }

  function timeTicks(a: number, b: number, w: number): number[] {
    const steps = [300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600];
    const maxTicks = Math.max(3, Math.floor(w / 70));
    const s = steps.find((st) => (b - a) / st <= maxTicks) ?? 21600;
    const out = [];
    for (let v = Math.ceil(a / s) * s; v <= b; v += s) out.push(v);
    return out;
  }

  /** Bar with rounded top corners. */
  function bar(x: number, y: number, w: number, h: number, r: number): string {
    if (h <= 0 || w <= 0) return '';
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  // Marker labels: alternate rows when two markers sit close together.
  const placed = $derived(
    [...markers]
      .sort((a, b) => a.x - b.x)
      .map((m, i, arr) => ({
        ...m,
        row: i > 0 && sx(m.x) - sx(arr[i - 1].x) < 90 ? 1 : 0,
        anchor: sx(m.x) > M.l + iw - 60 ? 'end' : sx(m.x) < M.l + 60 ? 'start' : 'middle',
      })),
  );

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const v = x0 + ((e.clientX - rect.left - M.l) / iw) * (x1 - x0);
    const i = bins.findIndex((b) => v >= b.x0 && v < b.x1);
    hover = i >= 0 ? i : null;
  }
</script>

<figure class="hist" bind:clientWidth={width}>
  {#if series.length > 1}
    <div class="legend">
      {#each series as s (s.name)}
        <span><i style:background={s.color}></i>{s.name}</span>
      {/each}
    </div>
  {/if}
  <svg
    {width}
    {height}
    role="img"
    aria-label={caption}
    onpointermove={onMove}
    onpointerleave={() => (hover = null)}>
    {#if band}
      <rect
        x={sx(band.from)}
        y={M.t}
        width={Math.max(2, sx(band.to) - sx(band.from))}
        height={ih}
        class="band" />
    {/if}
    {#each yTicks as t (t)}
      <line x1={M.l} x2={M.l + iw} y1={sy(t)} y2={sy(t)} class="grid" />
      <text x={M.l - 8} y={sy(t)} dy="0.32em" text-anchor="end" class="tick">{t}</text>
    {/each}
    <text x={M.l - 8} y={M.t - 12} text-anchor="end" class="tick">{yLabel}</text>
    {#each bins as b, i (b.x0)}
      {@const bw = Math.max(1, sx(b.x1) - sx(b.x0) - 2)}
      {@const bx = sx(b.x0) + 1}
      {#each b.values as v, s (s)}
        {@const below = b.values.slice(0, s).reduce((a, c) => a + c, 0)}
        {@const isTop = b.values.slice(s + 1).every((x) => x === 0)}
        {#if v > 0}
          {@const y = sy(below + v)}
          {@const h = Math.max(0, sy(below) - y - (s > 0 ? 2 : 0))}
          <path
            d={isTop ? bar(bx, y, bw, h, 2) : `M${bx},${y + h}V${y}H${bx + bw}V${y + h}Z`}
            fill={series[s].color}
            opacity={hover === null || hover === i ? 1 : 0.55} />
        {/if}
      {/each}
    {/each}
    <line x1={M.l} x2={M.l + iw} y1={M.t + ih} y2={M.t + ih} class="axis" />
    {#each xTicks as t (t)}
      <line x1={sx(t)} x2={sx(t)} y1={M.t + ih} y2={M.t + ih + 4} class="axis" />
      <text x={sx(t)} y={M.t + ih + 18} text-anchor="middle" class="tick">{fmt(t)}</text>
    {/each}
    {#each placed as m (m.label)}
      <line
        x1={sx(m.x)}
        x2={sx(m.x)}
        y1={M.t - 4 + m.row * 13}
        y2={M.t + ih}
        stroke={m.color ?? 'var(--ink)'}
        stroke-width="2"
        stroke-dasharray={m.dashed ? '4 3' : undefined} />
      <text x={sx(m.x)} y={M.t - 8 + m.row * 13} text-anchor={m.anchor} class="mlabel">{m.label}</text>
    {/each}
  </svg>
  {#if hover !== null}
    {@const b = bins[hover]}
    <div class="tip" style:left="{sx((b.x0 + b.x1) / 2)}px" style:top="{sy(b.values.reduce((a, c) => a + c, 0))}px">
      {tip(b)}
    </div>
  {/if}
  <figcaption class="sr-only">{caption}</figcaption>
</figure>

<style>
  .hist {
    position: relative;
    margin: 0;
    width: 100%;
  }

  svg {
    display: block;
    overflow: visible;
    touch-action: pan-y;
  }

  .legend {
    display: flex;
    gap: 16px;
    font-size: 13px;
    color: var(--ink-2);
    margin-bottom: 4px;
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

  .axis {
    stroke: var(--line-2);
  }

  .tick {
    font-size: 11.5px;
    fill: var(--ink-3);
  }

  .mlabel {
    font-size: 12px;
    font-weight: 600;
    fill: var(--ink);
  }

  .band {
    fill: var(--hi);
  }
</style>
