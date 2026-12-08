<script lang="ts">
  import type { Race, Sex } from '../lib/race';
  import { dur, clock, pct, km, multiDay } from '../lib/format';
  import { plan, quantile, countBelow } from '../lib/stats';

  let { race }: { race: Race } = $props();

  let sex = $state<Sex | ''>('');
  let target = $state(0);

  const finTimes = $derived(
    race.finishers.filter((r) => !sex || r.sex === sex).map((r) => r.t[race.fin] as number),
  );
  const lo = $derived(Math.ceil(finTimes[0] / 300) * 300);
  const hi = $derived(Math.floor(finTimes[finTimes.length - 1] / 300) * 300);

  $effect(() => {
    target = Math.round(quantile(race.finishers.map((r) => r.t[race.fin] as number), 0.5) / 300) * 300;
  });

  const t = $derived(Math.min(hi, Math.max(lo, target)));
  const p = $derived(plan(race, t, sex || null));
  const multi = $derived(multiDay(race.gun, race.gateTimes[race.fin].at(-1) ?? 0));
  const clk = (s: number) => clock(race.gun, s, multi);

  const share = $derived(countBelow(finTimes, t) / finTimes.length);
  const cot = $derived(race.cot ? race.cot[sex || 'm'] : null);

  // Timeline scale for the pace band chart.
  const x1 = $derived(Math.max(...p.rows.map((r) => r.q75)));
  const sx = (v: number) => `${(v / x1) * 100}%`;

  function chanceClass(c: number): string {
    return c >= 0.9 ? 'ok' : c >= 0.6 ? 'mid' : 'low';
  }
</script>

<section class="intro">
  <h1>Rencana split</h1>
  <p class="lede">
    Tentukan target finish. Jam target di setiap checkpoint diambil dari finisher {race.cat} 2026 yang benar-benar
    finish di sekitar waktu itu, jadi ritme tanjakan, turunan, dan malam hari sudah ikut terhitung. Cocok untuk
    persiapan lomba berikutnya.
  </p>
</section>

<section class="controls panel no-print">
  <label class="field grow">
    <span class="label">Target finish · <b class="v">{dur(t, false)}</b> <span class="faint">(tiba {clk(t)} WIB)</span></span>
    <input type="range" min={lo} max={hi} step="300" bind:value={target} />
    <span class="range faint"><span>{dur(lo, false)}</span><span>{dur(hi, false)}</span></span>
  </label>
  <label class="field">
    <span class="label">Pelari</span>
    <select class="select" bind:value={sex}>
      <option value="">Semua</option>
      <option value="m">Pria</option>
      <option value="f">Wanita</option>
    </select>
  </label>
  <button class="btn ghost print" type="button" onclick={() => window.print()}>Cetak pace band</button>
</section>

<section class="section summary">
  <p>
    Target <b>{dur(t, false)}</b> akan menempatkanmu kira-kira di urutan
    <b>{pct(share)}</b> teratas finisher{sex === 'f' ? ' wanita' : sex === 'm' ? ' pria' : ''} {race.cat} 2026.
    {#if cot}
      {#if t > cot}
        <b>Target ini melewati perkiraan COT ({dur(cot, false)}).</b>
      {:else}
        Sisa waktu terhadap perkiraan COT: {dur(cot - t, false)}.
      {/if}
    {/if}
  </p>
  <p class="note">
    Dasar: {p.n} finisher{p.pooled ? '' : sex === 'f' ? ' wanita' : sex === 'm' ? ' pria' : ''} dengan waktu
    {dur(p.from, false)}–{dur(p.to, false)}.
    {#if p.pooled}Finisher wanita terlalu sedikit, jadi pria dan wanita digabung.{/if}
  </p>
</section>

<section class="section">
  <header>
    <div>
      <h2>Pace band</h2>
      <p class="lede">
        Garis tebal: jam target (median). Batang: rentang tengah, separuh finisher setara tiba di dalamnya.
      </p>
    </div>
    <div class="legend">
      <span><i class="lb"></i>rentang tengah</span>
      <span><i class="lm"></i>target</span>
    </div>
  </header>

  <div class="band" role="img" aria-label="Rentang jam tiba per checkpoint untuk target {dur(t, false)}">
    {#each p.rows as r (r.gate)}
      <div class="brow">
        <span class="bname">{race.gates[r.gate].name}</span>
        <span class="btrack">
          <span class="bfill" style:left={sx(r.q25)} style:width="calc({sx(r.q75 - r.q25)} + 2px)"></span>
          <span class="bmed" style:left={sx(r.q50)}></span>
        </span>
        <span class="bclock num">{clk(r.q50)}</span>
      </div>
    {/each}
  </div>

  <div class="scroll-x">
    <table class="data">
      <thead>
        <tr>
          <th>Checkpoint</th>
          <th class="r">Target tiba</th>
          <th class="r">Rentang tengah</th>
          <th class="r">Waktu tempuh</th>
          <th class="r">Segmen</th>
          <th class="r wraphead" title="Dari semua pelari yang tiba di checkpoint ini sekitar jam target, berapa yang finish resmi">Finish bila tiba di jam ini</th>
        </tr>
      </thead>
      <tbody>
        {#each p.rows as r, k (r.gate)}
          {@const prev = k === 0 ? 0 : p.rows[k - 1].q50}
          <tr>
            <td><span class="cp">{race.gates[r.gate].name}</span> <span class="cp-km">{km(race.gates[r.gate].km)}</span></td>
            <td class="r"><b>{clk(r.q50)}</b></td>
            <td class="r muted">{clk(r.q25)}–{clk(r.q75)}</td>
            <td class="r">{dur(r.q50, false)}</td>
            <td class="r">{dur(r.q50 - prev, false)}</td>
            <td class="r">
              {#if r.gate === race.fin}
                <span class="faint">–</span>
              {:else}
                <span class="chance {chanceClass(r.chance)}">{pct(r.chance)}</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    Kolom terakhir membaca risiko: dari pelari yang tiba di checkpoint itu sekitar jam target (termasuk yang
    kemudian berhenti), berapa persen yang finish resmi. Di checkpoint awal angka ini wajar lebih rendah karena
    jalan masih panjang; yang perlu diwaspadai adalah angka rendah di paruh akhir rute. Segmen dihitung antar-median, jadi jumlahnya tidak selalu tepat sama dengan target.
  </p>
</section>

<style>
  .intro {
    padding: 18px 0 24px;
  }

  .controls {
    display: grid;
    grid-template-columns: 1fr 140px auto;
    gap: 24px;
    padding: 18px 20px;
    align-items: end;
  }

  @media (max-width: 760px) {
    .controls {
      grid-template-columns: 1fr;
      gap: 16px;
    }
  }

  .v {
    color: var(--ink);
    font-size: 13px;
  }

  input[type='range'] {
    width: 100%;
    accent-color: var(--accent-strong);
    height: 40px;
    margin: 0;
  }

  .range {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    margin-top: -8px;
  }

  .summary {
    border-top: 0;
    display: grid;
    gap: 8px;
  }

  .summary p:first-child {
    font-size: 17px;
    max-width: 70ch;
  }

  .legend {
    display: flex;
    gap: 16px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .lb {
    width: 16px;
    height: 10px;
    background: var(--s1);
    opacity: 0.35;
    border-radius: 2px;
  }

  .lm {
    width: 3px;
    height: 14px;
    background: var(--s1);
  }

  .band {
    display: grid;
    gap: 6px;
    margin-bottom: 24px;
  }

  .brow {
    display: grid;
    grid-template-columns: 150px 1fr 82px;
    align-items: center;
    gap: 12px;
    font-size: 13.5px;
  }

  .bname {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--ink-2);
  }

  .btrack {
    position: relative;
    height: 16px;
    border-left: 1px solid var(--line-2);
    background: var(--field-2);
    border-radius: 0 2px 2px 0;
  }

  .bfill {
    position: absolute;
    top: 2px;
    bottom: 2px;
    background: color-mix(in srgb, var(--s1) 35%, transparent);
    border-radius: 2px;
  }

  .bmed {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 3px;
    margin-left: -1px;
    background: var(--s1);
    border-radius: 1px;
  }

  .bclock {
    text-align: right;
    font-weight: 600;
  }

  @media (max-width: 560px) {
    .brow {
      grid-template-columns: 104px 1fr 48px;
      gap: 10px;
    }
  }

  .wraphead {
    white-space: normal;
    min-width: 96px;
  }

  .chance {
    font-weight: 500;
    white-space: nowrap;
  }

  .chance::before {
    content: '';
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 6px;
    background: var(--s1);
  }

  .chance.mid::before {
    background: var(--s2);
  }

  .chance.low::before {
    background: var(--neg);
  }

  .note {
    margin-top: 12px;
  }

  @media print {
    .intro .lede,
    .note {
      display: none;
    }
  }
</style>
