<script lang="ts" module>
  export interface RankLine {
    name: string;
    color: string;
    /** Position at each gate (null = not scanned). */
    ranks: (number | null)[];
  }
</script>

<script lang="ts">
  interface Props {
    gates: string[];
    /** Runners scanned at each gate. */
    field: number[];
    lines: RankLine[];
    caption: string;
  }

  let { gates, field, lines, caption }: Props = $props();

  let width = $state(640);
  let hover = $state<number | null>(null);
  const crowded = $derived(width / gates.length < 90);
  const height = $derived(crowded ? 300 : 240);
  const M = $derived({ t: 14, r: 16, b: crowded ? 104 : 46, l: 52 });
  const iw = $derived(Math.max(10, width - M.l - M.r));
  const ih = $derived(height - M.t - M.b);

  const maxRank = $derived(Math.max(...field));
  const sx = (i: number) => M.l + (gates.length === 1 ? iw / 2 : (i / (gates.length - 1)) * iw);
  const sy = (r: number) => M.t + ((r - 1) / Math.max(1, maxRank - 1)) * ih;

  const yTicks = $derived.by(() => {
    const raw = maxRank / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10;
    const out = [1];
    for (let v = step; v <= maxRank; v += step) out.push(Math.round(v));
    return out;
  });


  function path(r: (number | null)[]): string {
    let d = '';
    let pen = false;
    r.forEach((v, i) => {
      if (v === null) return;
      d += `${pen ? 'L' : 'M'}${sx(i)},${sy(v)}`;
      pen = true;
    });
    return d;
  }

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    let best = 0;
    for (let i = 1; i < gates.length; i++) if (Math.abs(sx(i) - x) < Math.abs(sx(best) - x)) best = i;
    hover = best;
  }
</script>

<figure class="rank" bind:clientWidth={width}>
  {#if lines.length > 1}
    <div class="legend">
      {#each lines as l, li (li)}
        <span><i style:background={l.color}></i>{l.name}</span>
      {/each}
    </div>
  {/if}
  <svg {width} {height} role="img" aria-label={caption} onpointermove={onMove} onpointerleave={() => (hover = null)}>
    {#each yTicks as t (t)}
      <line x1={M.l} x2={M.l + iw} y1={sy(t)} y2={sy(t)} class="grid" />
      <text x={M.l - 8} y={sy(t)} dy="0.32em" text-anchor="end" class="tick">{t}</text>
    {/each}
    <text x={12} y={M.t + ih / 2} transform="rotate(-90 12 {M.t + ih / 2})" text-anchor="middle" class="tick">posisi</text>
    {#each gates as g, i (i)}
      <line x1={sx(i)} x2={sx(i)} y1={M.t} y2={M.t + ih} class={hover === i ? 'cross' : 'vgrid'} />
      {#if crowded}
        <text
          x={sx(i)}
          y={M.t + ih + 12}
          text-anchor="end"
          transform="rotate(-40 {sx(i)} {M.t + ih + 12})"
          class="tick">{g}</text>
      {:else}
        <text x={sx(i)} y={M.t + ih + 16} text-anchor={i === 0 ? 'start' : i === gates.length - 1 ? 'end' : 'middle'} class="tick">{g}</text>
      {/if}
    {/each}
    {#each lines as l, li (li)}
      <path d={path(l.ranks)} fill="none" stroke={l.color} stroke-width="2" stroke-linejoin="round" />
      {#each l.ranks as v, i (i)}
        {#if v !== null}
          <circle cx={sx(i)} cy={sy(v)} r={hover === i ? 5 : 4} fill={l.color} stroke="var(--surface)" stroke-width="2" />
        {/if}
      {/each}
    {/each}
  </svg>
  {#if hover !== null}
    {@const top = Math.min(...lines.map((l) => l.ranks[hover as number] ?? maxRank))}
    <div class="tip" style:left="{sx(hover)}px" style:top="{sy(top)}px">
      <b>{gates[hover]}</b>
      {#each lines as l, li (li)}
        <div>
          {lines.length > 1 ? `${l.name}: ` : ''}{l.ranks[hover] === null ? 'tidak tercatat' : `posisi ${l.ranks[hover]} dari ${field[hover]}`}
        </div>
      {/each}
    </div>
  {/if}
  <figcaption class="sr-only">{caption}</figcaption>
</figure>

<style>
  .rank {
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
    gap: 4px 16px;
    font-size: 13px;
    color: var(--ink-2);
    margin-bottom: 6px;
  }

  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .legend i {
    width: 14px;
    height: 3px;
    border-radius: 2px;
  }

  .grid {
    stroke: var(--line);
  }

  .vgrid {
    stroke: var(--line);
    stroke-dasharray: 2 3;
  }

  .cross {
    stroke: var(--ink-3);
  }

  .tick {
    font-size: 11.5px;
    fill: var(--ink-3);
  }
</style>
