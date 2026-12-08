<script lang="ts">
  import type { Race, Sex } from '../lib/race';
  import { dur, clock, pct, km, multiDay } from '../lib/format';
  import { predict, quantile, finishBins } from '../lib/stats';
  import Histogram from '../components/Histogram.svelte';

  let { race }: { race: Race } = $props();

  // Checkpoints worth predicting from: everything between start and finish with enough scans.
  const gates = $derived(
    race.gates
      .map((g, i) => ({ ...g, i, n: race.gateTimes[i].length }))
      .filter((g) => g.i > 0 && g.i < race.fin && g.n >= 30),
  );

  let gate = $state(1);
  let arrival = $state(0);
  let sex = $state<Sex | ''>('');

  // Reset to the middle checkpoint at its median arrival whenever the category changes.
  $effect(() => {
    const g = gates[Math.floor(gates.length / 2)]?.i ?? 1;
    gate = g;
    arrival = Math.round(quantile(race.gateTimes[g], 0.5) / 60) * 60;
  });

  const times = $derived(race.gateTimes[gate]);
  const lo = $derived(Math.floor(times[0] / 300) * 300);
  const hi = $derived(Math.ceil(times[times.length - 1] / 300) * 300);

  function pickGate(i: number) {
    // Keep the same relative position (percentile) when switching checkpoint.
    const old = race.gateTimes[gate];
    const below = old.filter((t) => t < arrival).length / old.length;
    gate = i;
    arrival = Math.round(quantile(race.gateTimes[i], Math.min(0.99, Math.max(0.01, below))) / 60) * 60;
  }

  const p = $derived(predict(race, gate, arrival, sex || null));
  const multi = $derived(multiDay(race.gun, race.gateTimes[race.fin].at(-1) ?? 0));
  const clk = (s: number) => clock(race.gun, s, multi);

  const hist = $derived.by(() => {
    const { bins, step } = finishBins(race);
    const mine = bins.map(() => 0);
    for (const t of p.finishTimes) {
      const k = Math.floor((t - bins[0].x0) / step);
      if (mine[k] !== undefined) mine[k]++;
    }
    return bins.map((b, k) => ({ x0: b.x0, x1: b.x1, values: [mine[k], b.m + b.f - mine[k]] }));
  });

  const cot = $derived(race.cot ? race.cot[sex || 'm'] : null);
  const verdict = $derived.by(() => {
    if (p.finishRate >= 0.9) return 'Posisi aman. Hampir semua pelari di situasi ini finish resmi.';
    if (p.finishRate >= 0.7) return 'Masih di jalur, tetapi sebagian pelari di situasi ini tidak sampai finish.';
    if (p.finishRate >= 0.4) return 'Mepet. Kurang lebih separuh pelari di situasi ini gagal finish resmi.';
    if (p.finishRate > 0) return 'Sangat berat. Sebagian besar pelari di situasi ini tidak finish resmi.';
    return 'Tidak ada pelari 2026 di situasi ini yang finish resmi.';
  });
</script>

<section class="intro">
  <h1>Prediksi finish</h1>
  <p class="lede">
    Pilih checkpoint dan jam tiba. Hasilnya diambil dari pelari {race.cat} 2026 yang benar-benar tiba di checkpoint
    itu pada jam yang paling dekat: berapa yang akhirnya finish, kapan, dan kapan mereka melewati checkpoint
    berikutnya. Berguna saat lomba (untuk pendamping di finish) maupun untuk membaca peluang di tahun depan.
  </p>
</section>

<section class="controls panel">
  <label class="field">
    <span class="label">Checkpoint</span>
    <select class="select" value={gate} onchange={(e) => pickGate(+(e.currentTarget as HTMLSelectElement).value)}>
      {#each gates as g (g.i)}
        <option value={g.i}>{g.name}{g.km != null ? ` (${km(g.km)})` : ''}</option>
      {/each}
    </select>
  </label>
  <label class="field grow">
    <span class="label">Jam tiba · <b class="clockv">{clk(arrival)} WIB</b> <span class="faint">({dur(arrival, false)} sejak start)</span></span>
    <input type="range" min={lo} max={hi} step="60" bind:value={arrival} />
    <span class="range faint"><span>{clk(lo)}</span><span>{clk(hi)}</span></span>
  </label>
  <label class="field">
    <span class="label">Pelari</span>
    <select class="select" bind:value={sex}>
      <option value="">Semua</option>
      <option value="m">Pria</option>
      <option value="f">Wanita</option>
    </select>
  </label>
</section>

<section class="section result">
  <div class="grid-stats">
    <div>
      <span class="label">Peluang finish resmi</span>
      <div class="v num">{pct(p.finishRate)}</div>
      <div class="s">{verdict}</div>
    </div>
    <div>
      <span class="label">Perkiraan finish</span>
      {#if p.finishTimes.length}
        <div class="v num">{clk(p.q50)}</div>
        <div class="s">median, {dur(p.q50, false)} sejak start</div>
      {:else}
        <div class="v">–</div>
      {/if}
    </div>
    <div>
      <span class="label">Rentang 80%</span>
      {#if p.finishTimes.length >= 5}
        <div class="v num">{clk(p.q10)}–{clk(p.q90)}</div>
        <div class="s">8 dari 10 finisher di situasi ini masuk di rentang ini</div>
      {:else}
        <div class="v">–</div>
        <div class="s">terlalu sedikit finisher untuk rentang</div>
      {/if}
    </div>
  </div>
  <p class="note basis">
    Dasar: {p.n} pelari{p.pooled ? '' : sex === 'f' ? ' wanita' : sex === 'm' ? ' pria' : ''} yang tiba di
    {race.gates[gate].name} antara {clk(p.from)} dan {clk(p.to)} WIB.
    {#if p.pooled}Data wanita di checkpoint ini terlalu sedikit, jadi pria dan wanita digabung.{/if}
    {#if p.outside}<b>Jam ini di luar rentang yang terjadi tahun 2026, jadi hasilnya kurang bisa dipegang.</b>{/if}
  </p>
</section>

<section class="section">
  <header>
    <div>
      <h2>Kapan mereka finish</h2>
      <p class="lede">Biru: pelari setara yang finish resmi. Abu-abu: finisher {race.cat} lainnya.</p>
    </div>
  </header>
  <Histogram
    bins={hist}
    series={[
      { name: 'Pelari setara', color: 'var(--s1)' },
      { name: 'Finisher lain', color: 'var(--field-2)' },
    ]}
    markers={[
      ...(p.finishTimes.length ? [{ x: p.q50, label: `median ${clk(p.q50)}`, color: 'var(--ink)' }] : []),
      ...(cot ? [{ x: cot, label: 'COT', dashed: true, color: 'var(--neg)' }] : []),
    ]}
    fmt={(s) => clk(s)}
    tip={(b) => `${clk(b.x0)}–${clk(b.x1)} · ${b.values[0]} setara, ${b.values[1]} lainnya`}
    caption="Waktu finish pelari yang tiba di {race.gates[gate].name} sekitar {clk(arrival)}" />
</section>

<section class="section">
  <header>
    <div>
      <h2>Checkpoint berikutnya</h2>
      <p class="lede">Jam tiba pelari setara di setiap titik setelah {race.gates[gate].name}.</p>
    </div>
  </header>
  <div class="scroll-x">
    <table class="data">
      <thead>
        <tr>
          <th>Checkpoint</th>
          <th class="r">Sampai</th>
          <th class="r">Paling cepat ¼</th>
          <th class="r">Median</th>
          <th class="r">Paling lambat ¼</th>
          <th class="r">Waktu dari sini</th>
        </tr>
      </thead>
      <tbody>
        {#each p.ahead as a (a.gate)}
          <tr>
            <td><span class="cp">{race.gates[a.gate].name}</span>{#if a.gate === race.fin}<span class="cp-km">resmi</span>{/if}</td>
            <td class="r">
              <span class="reach"><i style:width="{a.reached * 100}%"></i></span>
              <span class="pc">{pct(a.reached)}</span>
            </td>
            <td class="r">{Number.isNaN(a.q25) ? '–' : clk(a.q25)}</td>
            <td class="r"><b>{Number.isNaN(a.q50) ? '–' : clk(a.q50)}</b></td>
            <td class="r">{Number.isNaN(a.q75) ? '–' : clk(a.q75)}</td>
            <td class="r muted">{Number.isNaN(a.q50) ? '–' : `+${dur(a.q50 - arrival, false)}`}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    “Sampai” adalah bagian pelari setara yang tercatat di checkpoint itu atau sesudahnya. Batas waktu (COT) diperkirakan
    dari data karena tidak dipublikasikan di API.
  </p>
</section>

<style>
  .intro {
    padding: 18px 0 24px;
  }

  .controls {
    display: grid;
    grid-template-columns: minmax(180px, 260px) 1fr 140px;
    gap: 24px;
    padding: 18px 20px;
    align-items: start;
  }

  @media (max-width: 760px) {
    .controls {
      grid-template-columns: 1fr;
      gap: 16px;
    }
  }

  .clockv {
    color: var(--ink);
    font-size: 13px;
    letter-spacing: 0.02em;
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

  .result {
    border-top: 0;
  }

  .basis {
    margin-top: 12px;
  }

  .pc {
    display: inline-block;
    min-width: 4ch;
  }

  .reach {
    display: inline-block;
    width: 60px;
    height: 6px;
    background: var(--field-2);
    border-radius: 2px;
    margin-right: 8px;
    vertical-align: middle;
    overflow: hidden;
  }

  .reach i {
    display: block;
    height: 100%;
    background: var(--ink-2);
  }
</style>
