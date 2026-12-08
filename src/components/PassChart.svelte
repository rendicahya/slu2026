<script lang="ts">
  import type { Pass } from '../lib/insights';
  import { num } from '../lib/format';

  let { passes, gates }: { passes: Pass[]; gates: string[] } = $props();

  const max = $derived(Math.max(1, ...passes.flatMap((p) => [p.passed, p.passedBy])));
  // Leave room beside the longest bar for its number.
  const w = (v: number) => `${(v / max) * 78}%`;
  const total = $derived({
    passed: passes.reduce((a, p) => a + p.passed, 0),
    passedBy: passes.reduce((a, p) => a + p.passedBy, 0),
  });
</script>

<figure class="pass" aria-label="Jumlah pelari yang disalip dan menyalip di tiap segmen">
  <div class="legend">
    <span><i class="by"></i>Disalip</span>
    <span><i class="ov"></i>Menyalip</span>
  </div>
  <div class="head" aria-hidden="true">
    <span></span>
    <span class="hl">disalip</span>
    <span class="hr">menyalip</span>
    <span class="hn">+/−</span>
  </div>
  {#each passes as p (p.from)}
    {@const net = p.passed - p.passedBy}
    <div class="row" title="{gates[p.from]} → {gates[p.to]}: menyalip {p.passed}, disalip {p.passedBy}">
      <span class="sg">{gates[p.from]} → {gates[p.to]}</span>
      <span class="left">
        <span class="v">{p.passedBy ? num(p.passedBy) : ''}</span>
        <i class="by" style:width={w(p.passedBy)}></i>
      </span>
      <span class="right">
        <i class="ov" style:width={w(p.passed)}></i>
        <span class="v">{p.passed ? num(p.passed) : ''}</span>
      </span>
      <span class="net" class:up={net > 0} class:down={net < 0}>{net > 0 ? '+' : net < 0 ? '−' : '±'}{num(Math.abs(net))}</span>
    </div>
  {/each}
  <div class="row tot">
    <span class="sg">Total</span>
    <span class="left"><span class="v">{num(total.passedBy)}</span></span>
    <span class="right"><span class="v">{num(total.passed)}</span></span>
    <span class="net">{total.passed - total.passedBy > 0 ? '+' : total.passed < total.passedBy ? '−' : '±'}{num(Math.abs(total.passed - total.passedBy))}</span>
  </div>
</figure>

<style>
  .pass {
    margin: 0;
    font-size: 13.5px;
  }

  .legend {
    display: flex;
    gap: 16px;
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

  .head,
  .row {
    display: grid;
    grid-template-columns: minmax(120px, 1.1fr) 1fr 1fr 56px;
    align-items: center;
    gap: 0;
  }

  .head {
    font: 600 11.5px/1.3 var(--cond);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-3);
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line-2);
  }

  .hl {
    text-align: right;
    padding-right: 10px;
  }

  .hr {
    padding-left: 10px;
  }

  .hn {
    text-align: right;
  }

  .row {
    padding: 5px 0;
    border-bottom: 1px solid var(--line);
  }

  .sg {
    padding-right: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .left,
  .right {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 14px;
  }

  .left {
    justify-content: flex-end;
    border-right: 1px solid var(--ink-3);
    padding-right: 1px;
  }

  .right {
    padding-left: 1px;
  }

  .left i,
  .right i {
    display: block;
    height: 12px;
    flex: none;
  }

  .left i {
    border-radius: 2px 0 0 2px;
  }

  .right i {
    border-radius: 0 2px 2px 0;
  }

  .v {
    font-size: 12.5px;
    color: var(--ink-2);
    flex: none;
  }

  .by {
    background: var(--neg);
  }

  .ov {
    background: var(--s1);
  }

  .net {
    text-align: right;
    font-weight: 600;
    color: var(--ink-2);
  }

  .tot {
    border-bottom: 0;
    font-weight: 600;
  }

  .tot .left,
  .tot .right {
    border: 0;
  }

  .tot .left {
    padding-right: 8px;
  }

  .tot .right {
    padding-left: 8px;
  }

  @media (max-width: 640px) {
    .head,
    .row {
      grid-template-columns: minmax(92px, 1fr) 1fr 1fr 50px;
    }
    .net,
    .hn {
      font-size: 12.5px;
      letter-spacing: 0;
    }
    .sg {
      white-space: normal;
      font-size: 12.5px;
      line-height: 1.25;
    }
  }
</style>
