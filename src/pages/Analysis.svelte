<script lang="ts">
  import type { Race, Sex } from '../lib/race';
  import { href } from '../lib/router.svelte';
  import { dur, pct, num, km, SEX_LABEL } from '../lib/format';
  import {
    segmentBoards,
    segmentKings,
    pacing,
    paceGroups,
    paceByFifth,
    drops,
    cotView,
    PACE_LABEL,
    PACE_BAND,
    type PaceType,
  } from '../lib/insights';
  import Histogram from '../components/Histogram.svelte';
  import DensityMap from '../components/DensityMap.svelte';
  import { loadRoute, type Route } from '../lib/route';

  let { race }: { race: Race } = $props();

  // --- Crowding: needs the course
  let route = $state.raw<Route | null>(null);
  let routeFailed = $state(false);
  $effect(() => {
    const cat = race.cat;
    route = null;
    routeFailed = false;
    loadRoute(cat)
      .then((r) => {
        if (race.cat === cat) route = r;
      })
      .catch(() => (routeFailed = true));
  });

  // --- Segment leaders
  const boards = $derived(segmentBoards(race));
  const kings = $derived({ m: segmentKings(boards, 'm'), f: segmentKings(boards, 'f') });
  let openSeg = $state<number | null>(null);
  $effect(() => {
    void race;
    openSeg = null;
  });
  const segLen = (a: number) => {
    const x = race.gates[a].km;
    const y = race.gates[a + 1].km;
    return x !== null && y !== null ? `${String(Math.round((y - x) * 10) / 10).replace('.', ',')} km` : '';
  };
  const place = (r: { runner: { bib: string } }) => {
    const i = race.finishers.findIndex((f) => f.bib === r.runner.bib);
    return i >= 0 ? `finish ke-${i + 1}` : 'tidak finish resmi';
  };

  // --- Pacing
  const pace = $derived(pacing(race));
  const groups = $derived(paceGroups(pace));
  const fifths = $derived(paceByFifth(pace));
  const bestGroup = $derived([...groups].filter((g) => g.n >= 10).sort((a, b) => a.medianPctl - b.medianPctl)[0]);
  const TYPES: PaceType[] = ['strong', 'even', 'fade'];
  const PACE_COLOR: Record<PaceType, string> = { strong: 'var(--s1)', even: 'var(--field)', fade: 'var(--neg)' };
  const PACE_DESC: Record<PaceType, string> = {
    strong: 'paruh kedua relatif lebih cepat dari finisher tipikal',
    even: `rasio paruh kedua dalam ±${PACE_BAND * 100}% finisher tipikal`,
    fade: 'paruh kedua relatif lebih lambat dari finisher tipikal',
  };
  const FIFTH = ['20% tercepat', '20–40%', '40–60%', '60–80%', '20% terakhir'];

  // --- Where runners stopped
  const drop = $derived(drops(race));
  const starters = $derived(race.runners.length);
  const nonFin = $derived(starters - race.finishers.length);
  const stoppedOnCourse = $derived(drop.filter((d) => d.gate < race.fin));
  const worst = $derived([...stoppedOnCourse].sort((a, b) => b.stopped - a.stopped)[0]);
  const behindAll = $derived(stoppedOnCourse.reduce((a, d) => a + d.behind, 0));
  const stoppedAll = $derived(stoppedOnCourse.reduce((a, d) => a + d.stopped, 0));
  const maxStop = $derived(Math.max(1, ...drop.map((d) => d.stopped)));

  // --- Cut-off margins
  const cot = $derived(cotView(race));
  const WINDOW = 3 * 3600;
  const STEP = 600;
  const cotBins = $derived.by(() => {
    if (!cot) return [];
    const xs = cot.offsets.filter((o) => o.x >= -WINDOW);
    const hi = Math.max(STEP, ...xs.map((o) => o.x));
    const n = Math.ceil((hi + WINDOW) / STEP) + (hi % STEP === 0 ? 1 : 0);
    const bins = Array.from({ length: n }, (_, i) => ({ x0: -WINDOW + i * STEP, x1: -WINDOW + (i + 1) * STEP, values: [0, 0] }));
    for (const o of xs) {
      const i = Math.min(n - 1, Math.floor((o.x + WINDOW) / STEP));
      bins[i].values[o.runner.sex === 'm' ? 0 : 1]++;
    }
    return bins;
  });
  const signed = (x: number) => (x === 0 ? '0' : x > 0 ? `+${dur(x, false)}` : dur(x, false));
  const cotText = $derived(
    race.cot ? (race.cot.m === race.cot.f ? dur(race.cot.m, false) : `${dur(race.cot.m, false)} (pria), ${dur(race.cot.f, false)} (wanita)`) : '',
  );
</script>

<section class="intro">
  <h1>Analisis {race.cat}</h1>
  <p class="lede">
    Siapa tercepat di tiap segmen, cara pelari membagi tenaga, di mana lintasan paling padat, dan di mana serta kenapa pelari berhenti. Semua angka
    dihitung dari catatan waktu checkpoint {race.cat}.
  </p>
</section>

<!-- Buttons, not #anchors: the hash belongs to the router. -->
<nav class="toc no-print" aria-label="Isi halaman">
  {#each [['raja-segmen', 'Raja segmen'], ['pacing', 'Profil pacing'], ['macet', 'Titik macet'], ['dnf', 'DNF dan cut-off']] as [id, label] (id)}
    <button type="button" class="linkish" onclick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })}>{label}</button>
  {/each}
</nav>

<!-- ------------------------------------------------------------------ -->
<section class="section" id="raja-segmen">
  <header>
    <div>
      <h2>Raja segmen</h2>
      <p class="lede">
        Pelari tercepat di setiap ruas antara dua checkpoint, per jenis kelamin, termasuk yang akhirnya tidak finish.
        Ketuk satu baris untuk melihat 10 besarnya.
      </p>
    </div>
  </header>

  <div class="kings">
    {#each ['m', 'f'] as const as sx (sx)}
      <div class="kcol">
        <span class="label">{sx === 'm' ? 'Raja' : 'Ratu'} segmen · {SEX_LABEL[sx].toLowerCase()}</span>
        {#if kings[sx].length}
          <ol>
            {#each kings[sx].slice(0, 3) as k (k.runner.bib)}
              <li>
                <span class="kn"><a href={href('rapor', race.cat, k.runner.bib)}>{k.runner.name}</a></span>
                <span class="kw num">{k.wins.length}<small>&nbsp;segmen</small></span>
                <span class="km2">{place(k)} · masuk 3 besar di {k.podiums} segmen</span>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="muted">Tidak ada data.</p>
        {/if}
      </div>
    {/each}
  </div>

  <div class="scroll-x">
    <table class="data segs">
      <thead>
        <tr>
          <th>Segmen</th>
          <th>Tercepat pria</th>
          <th class="r">Waktu</th>
          <th>Tercepat wanita</th>
          <th class="r">Waktu</th>
          <th class="r">Median</th>
        </tr>
      </thead>
      <tbody>
        {#each boards as b (b.from)}
          {@const m = b.bySex.m[0]}
          {@const f = b.bySex.f[0]}
          <tr class="row" class:open={openSeg === b.from} onclick={() => (openSeg = openSeg === b.from ? null : b.from)}>
            <td>
              <button
                type="button"
                class="segbtn"
                aria-expanded={openSeg === b.from}
                onclick={(e) => (e.stopPropagation(), (openSeg = openSeg === b.from ? null : b.from))}>
                <span class="chev" aria-hidden="true">{openSeg === b.from ? '▾' : '▸'}</span>
                <span class="cp">{race.gates[b.from].name} → {race.gates[b.to].name}</span>
              </button>
              <span class="cp-km">{segLen(b.from)}</span>
            </td>
            <td>{m ? m.runner.name : '–'}</td>
            <td class="r">{m ? dur(m.time) : '–'}</td>
            <td>{f ? f.runner.name : '–'}</td>
            <td class="r">{f ? dur(f.time) : '–'}</td>
            <td class="r muted">{dur(b.median)}</td>
          </tr>
          {#if openSeg === b.from}
            <tr class="detail">
              <td colspan="6">
                <div class="top10">
                  {#each ['m', 'f'] as const as sx (sx)}
                    <div>
                      <span class="label">10 besar {SEX_LABEL[sx].toLowerCase()} · {num(b.bySex[sx].length)} pelari</span>
                      <ol>
                        {#each b.bySex[sx].slice(0, 10) as s (s.runner.bib)}
                          <li>
                            <a href={href('rapor', race.cat, s.runner.bib)}>{s.runner.name}</a>
                            <span class="num">{dur(s.time)}</span>
                          </li>
                        {/each}
                      </ol>
                    </div>
                  {/each}
                </div>
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    Segmen pertama dihitung dari saat pelari melewati garis start. Segmen hanya dihitung bila pelari tercatat di kedua
    ujungnya, jadi checkpoint yang terlewat scan membuat pelari itu absen dari dua segmen.
    {#if boards.some((b) => b.dropped.length)}
      {num(boards.reduce((a, b) => a + b.dropped.length, 0))} catatan dikeluarkan karena jauh lebih cepat dari kecepatan
      pelari itu di segmen lain, kemungkinan besar salah scan.
    {/if}
  </p>
</section>

<!-- ------------------------------------------------------------------ -->
<section class="section" id="pacing">
  <header>
    <div>
      <h2>Profil pacing</h2>
      <p class="lede">
        Lomba dibagi dua di <b>{race.gates[pace.mid].name}</b>, titik saat finisher tipikal sudah memakai separuh
        waktunya. Karena kedua paruh tidak sama berat, rasio waktu paruh kedua terhadap paruh pertama tiap finisher
        dibandingkan dengan rasio finisher tipikal ({num(pace.ref, 2)}×).
      </p>
    </div>
  </header>

  <div class="grid-stats">
    {#each groups as g (g.type)}
      <div>
        <span class="label"><i class="sw" style:background={PACE_COLOR[g.type]}></i>{PACE_LABEL[g.type]}</span>
        <div class="v num">{pct(g.n / pace.rows.length)}</div>
        <div class="s">{num(g.n)} finisher · {PACE_DESC[g.type]}</div>
        <div class="s">posisi finish median: {g.n ? `${pct(g.medianPctl)} dari depan` : '–'}</div>
      </div>
    {/each}
  </div>

  {#if bestGroup}
    {@const spread = Math.max(...groups.filter((g) => g.n >= 10).map((g) => g.medianPctl)) - bestGroup.medianPctl}
    <p class="finding">
      {#if spread < 0.08}
        Di {race.cat}, cara membagi tenaga tidak banyak membedakan hasil: posisi finish median ketiga tipe hanya
        terpaut {pct(spread)}. Yang sedikit paling depan adalah tipe
        <b>{PACE_LABEL[bestGroup.type].toLowerCase()}</b>.
      {:else}
        Di {race.cat}, finisher bertipe <b>{PACE_LABEL[bestGroup.type].toLowerCase()}</b> paling depan: separuh dari
        mereka finish di {pct(bestGroup.medianPctl)} teratas.
        {#if fifths[0][bestGroup.type] > 0}
          Di antara 20% finisher tercepat, {pct(fifths[0][bestGroup.type])} bertipe
          {PACE_LABEL[bestGroup.type].toLowerCase()}.
        {/if}
      {/if}
    </p>
  {/if}

  <figure class="stack" aria-label="Komposisi tipe pacing menurut urutan finish">
    <div class="legend">
      {#each TYPES as t (t)}
        <span><i style:background={PACE_COLOR[t]}></i>{PACE_LABEL[t]}</span>
      {/each}
    </div>
    {#each fifths as f, i (i)}
      <div class="srow">
        <span class="slabel">{FIFTH[i]}</span>
        <div class="sbar">
          {#each TYPES as t (t)}
            {#if f[t] > 0}
              <span
                class="seg-{t}"
                style:width="{f[t] * 100}%"
                style:background={PACE_COLOR[t]}
                title="{FIFTH[i]} finisher: {pct(f[t])} {PACE_LABEL[t].toLowerCase()}">{f[t] >= 0.12 ? pct(f[t]) : ''}</span>
            {/if}
          {/each}
        </div>
      </div>
    {/each}
    <figcaption class="note">
      Tiap baris adalah seperlima finisher, diurutkan dari yang tercepat.
      {#if race.finishers.length > pace.rows.length}
        {num(race.finishers.length - pace.rows.length)} finisher tanpa catatan di {race.gates[pace.mid].name} tidak dihitung.
      {/if}
    </figcaption>
  </figure>
</section>

<!-- ------------------------------------------------------------------ -->
<section class="section" id="macet">
  <header>
    <div>
      <h2>Titik macet</h2>
      <p class="lede">
        Di mana dan jam berapa pelari paling menumpuk. Tiap kotak menghitung pelari yang diperkirakan berada di
        potongan rute itu pada jam itu; makin gelap, makin padat. Angka bulat menandai titik terpadat di luar
        2 km pertama.
      </p>
    </div>
  </header>
  {#if route && route.cat === race.cat}
    <DensityMap {race} {route} />
    <p class="note">
      Posisi pelari di antara dua checkpoint adalah perkiraan dari jam scan dengan kecepatan merata (tanjakan dihitung
      lebih lambat), sama dengan replay. Jadi peta ini menunjukkan di mana pelari berkumpul, bukan antrean yang
      benar-benar terekam: kepadatan di dalam satu ruas tersebar rata. Kerumunan di 2 km pertama selepas gun start
      tidak dihitung sebagai titik macet karena selalu terjadi.
    </p>
  {:else if routeFailed}
    <p class="muted">Data rute {race.cat} gagal dimuat.</p>
  {:else}
    <p class="muted">Memuat rute…</p>
  {/if}
</section>

<!-- ------------------------------------------------------------------ -->
<section class="section" id="dnf">
  <header>
    <div>
      <h2>DNF dan cut-off</h2>
      <p class="lede">
        Di mana pelari berhenti, dan apakah saat itu mereka sudah tertinggal: tiba di checkpoint itu lebih lambat dari
        semua pelari yang akhirnya finish resmi.
      </p>
    </div>
  </header>

  <div class="grid-stats">
    <div>
      <span class="label">Tidak finish resmi</span>
      <div class="v num">{num(nonFin)}</div>
      <div class="s">{pct(nonFin / starters, 1)} dari {num(starters)} pelari yang start</div>
    </div>
    {#if worst && worst.stopped}
      <div>
        <span class="label">Paling banyak berhenti</span>
        <div class="v">{race.gates[worst.gate].name}</div>
        <div class="s">{num(worst.stopped)} pelari, {pct(worst.stopped / worst.reached, 1)} dari yang sampai di sana</div>
      </div>
    {/if}
    {#if stoppedAll}
      <div>
        <span class="label">Sudah tertinggal</span>
        <div class="v num">{pct(behindAll / stoppedAll)}</div>
        <div class="s">
          yang berhenti di lintasan tiba lebih lambat dari finisher mana pun; sisanya {num(stoppedAll - behindAll)} pelari
          berhenti saat masih sempat
        </div>
      </div>
    {/if}
  </div>

  <div class="scroll-x">
    <table class="data drops">
      <thead>
        <tr>
          <th>Berhenti di</th>
          <th class="r">Tiba</th>
          <th class="r">Berhenti</th>
          <th class="r">Laju</th>
          <th class="barh">Sudah tertinggal / masih sempat</th>
          <th class="r">Finisher terakhir tiba*</th>
        </tr>
      </thead>
      <tbody>
        {#each drop as d (d.gate)}
          {@const isFin = d.gate === race.fin}
          {#if d.stopped || !isFin}
            <tr>
              <td>
                <span class="cp">{isFin ? 'Finish, lewat COT' : race.gates[d.gate].name}</span>
                <span class="cp-km">{isFin ? '' : km(race.gates[d.gate].km)}</span>
              </td>
              <td class="r">{num(isFin ? d.reached + d.stopped : d.reached)}</td>
              <td class="r">{d.stopped ? num(d.stopped) : '–'}</td>
              <td class="r muted">{d.stopped ? pct(d.stopped / (isFin ? d.reached + d.stopped : d.reached), 1) : ''}</td>
              <td class="barh">
                {#if d.stopped}
                  <div class="dbar" title="{num(d.behind)} sudah tertinggal, {num(d.stopped - d.behind)} masih sempat">
                    {#if d.behind}<i class="behind" style:width="{(d.behind / maxStop) * 100}%"></i>{/if}
                    {#if d.stopped - d.behind}<i class="ontime" style:width="{((d.stopped - d.behind) / maxStop) * 100}%"></i>{/if}
                  </div>
                {/if}
              </td>
              <td class="r muted">{d.lastFinisher === null ? '–' : dur(d.lastFinisher, false)}</td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </div>
  <div class="legend inline">
    <span><i class="behind"></i>Sudah tertinggal: tiba lebih lambat dari finisher terakhir di checkpoint itu</span>
    <span><i class="ontime"></i>Masih sempat: berhenti karena alasan lain (cedera, kelelahan, memilih mundur)</span>
  </div>
  <p class="note">
    “Berhenti di” adalah checkpoint terakhir yang mencatat pelari; ia bisa saja berhenti di antara checkpoint itu dan
    berikutnya. Pelari yang tidak tercatat di finish tanpa keterangan DNF ikut dihitung berhenti. “Masih sempat” tidak
    berarti pasti bisa finish: pelari yang tiba sedekat itu dengan batas belakang tetap berisiko. *Waktu sejak gun
    start saat pelari paling belakang yang akhirnya finish resmi tiba di checkpoint itu.
  </p>

  {#if cot}
    <h3 class="sub">Seberapa tipis jarak ke COT</h3>
    <p class="lede">
      COT finish {cotText} sejak gun start. Grafik ini menampilkan pelari yang tiba di finish dalam 3 jam terakhir
      sebelum COT dan sesudahnya.
    </p>
    <div class="grid-stats cotstats">
      <div>
        <span class="label">≤ 15 menit sebelum COT</span>
        <div class="v num">{num(cot.within15)}</div>
        <div class="s">{pct(cot.within15 / cot.finishers, 1)} finisher</div>
      </div>
      <div>
        <span class="label">≤ 30 menit</span>
        <div class="v num">{num(cot.within30)}</div>
        <div class="s">{pct(cot.within30 / cot.finishers, 1)} finisher</div>
      </div>
      <div>
        <span class="label">≤ 1 jam</span>
        <div class="v num">{num(cot.within60)}</div>
        <div class="s">{pct(cot.within60 / cot.finishers, 1)} finisher</div>
      </div>
      <div>
        <span class="label">Lewat COT</span>
        <div class="v num">{num(cot.over)}</div>
        <div class="s">tiba di finish, tidak masuk klasemen</div>
      </div>
    </div>
    <div class="chart">
      <Histogram
        bins={cotBins}
        series={[
          { name: 'Pria', color: 'var(--s1)' },
          { name: 'Wanita', color: 'var(--s2)' },
        ]}
        markers={[{ x: 0, label: 'COT', dashed: true }]}
        fmt={signed}
        tip={(b) =>
          `${signed(b.x0)} s.d. ${signed(b.x1)} dari COT · ${b.values[0]} pria, ${b.values[1]} wanita`}
        caption="Waktu tiba di finish relatif terhadap COT, {race.cat}" />
    </div>
    <p class="note">Sumbu datar: selisih jam tiba terhadap COT masing-masing jenis kelamin, per 10 menit.</p>
  {/if}
</section>

<style>
  .intro {
    padding: 18px 0 16px;
  }

  .toc {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    padding-bottom: 20px;
    font-size: 14px;
  }

  .kings {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    margin-bottom: 20px;
  }

  .kcol {
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 4px solid var(--accent);
    padding: 14px 16px 6px;
  }

  .kcol ol {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
  }

  .kcol li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0 12px;
    padding: 8px 0;
    border-top: 1px solid var(--line);
  }

  .kcol li:first-child {
    border-top: 0;
  }

  .kn {
    font-weight: 600;
  }

  .kw {
    font: 700 22px/1 var(--display);
    grid-row: span 2;
    align-self: center;
  }

  .kw small {
    font: 500 13px var(--sans);
    color: var(--ink-3);
  }

  .km2 {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .segs .row {
    cursor: pointer;
  }

  .segbtn {
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    text-align: left;
  }

  .chev {
    display: inline-block;
    width: 1em;
    color: var(--ink-3);
  }

  .linkish {
    background: none;
    border: 0;
    padding: 0;
    color: var(--ink);
    text-decoration: underline;
    text-decoration-color: var(--accent-strong);
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .segs .row:hover td,
  .segs .row.open td {
    background: var(--field-2);
  }

  .detail td {
    background: var(--field-2);
  }

  .top10 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 24px;
    padding: 4px 0 8px;
  }

  .top10 ol {
    margin: 6px 0 0;
    padding-left: 22px;
    font-size: 14px;
  }

  .top10 li {
    padding: 2px 0;
  }

  .top10 li span {
    float: right;
    color: var(--ink-2);
    margin-left: 12px;
  }

  .note {
    margin-top: 12px;
  }

  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
  }

  .finding {
    margin: 18px 0 8px;
    max-width: 72ch;
  }

  .stack {
    margin: 16px 0 0;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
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
    flex: none;
  }

  .legend.inline {
    margin-top: 10px;
  }

  .srow {
    display: grid;
    grid-template-columns: 110px 1fr;
    align-items: center;
    gap: 12px;
    padding: 4px 0;
  }

  .slabel {
    font-size: 13px;
    color: var(--ink-2);
    text-align: right;
  }

  .sbar {
    display: flex;
    gap: 2px;
    height: 26px;
  }

  .sbar span {
    display: grid;
    place-items: center;
    font-size: 12px;
    font-weight: 600;
    color: #fff;
    min-width: 0;
    overflow: hidden;
  }

  .sbar span:first-child {
    border-radius: 3px 0 0 3px;
  }

  .sbar span:last-child {
    border-radius: 0 3px 3px 0;
  }

  .sbar .seg-even {
    color: var(--ink);
  }

  .drops .barh {
    width: 34%;
    min-width: 160px;
  }

  .dbar {
    display: flex;
    gap: 2px;
    height: 12px;
  }

  .dbar i {
    display: block;
    height: 100%;
  }

  .dbar i:last-child {
    border-radius: 0 2px 2px 0;
  }

  .behind {
    background: var(--neg);
  }

  .ontime {
    background: var(--field);
  }

  .sub {
    font: 600 20px/1.2 var(--display);
    margin-top: 32px;
  }

  .cotstats {
    margin-top: 16px;
  }

  .chart {
    margin-top: 20px;
  }

  @media (max-width: 640px) {
    .kings,
    .top10 {
      grid-template-columns: 1fr;
    }
    .srow {
      grid-template-columns: 84px 1fr;
      gap: 8px;
    }
    .slabel {
      font-size: 12px;
    }
  }
</style>
