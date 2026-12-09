<script lang="ts">
  import { untrack } from 'svelte';
  import type { Race, Sex } from '../lib/race';
  import { dur, clock, pct, km, multiDay, delta, SEX_LABEL } from '../lib/format';
  import { plan, quantile, countBelow } from '../lib/stats';
  import { router, href, planSlug, parsePlanSlug } from '../lib/router.svelte';
  import { me, shortName } from '../lib/me.svelte';
  import { drawPaceBand, toBlob } from '../lib/card';

  let { race, slug }: { race: Race; slug: string | null } = $props();

  let sex = $state<Sex | ''>('');
  let target = $state(0);

  const finTimes = $derived(
    race.finishers.filter((r) => !sex || r.sex === sex).map((r) => r.t[race.fin] as number),
  );
  const lo = $derived(Math.ceil(finTimes[0] / 300) * 300);
  const hi = $derived(Math.floor(finTimes[finTimes.length - 1] / 300) * 300);

  // The runner to compare with: one named in the URL, else the visitor's saved BIB.
  const parsed = $derived(parsePlanSlug(slug));
  const cmp = $derived(race.byBib.get(parsed.bib ?? me.bibIn(race.cat) ?? '') ?? null);
  const cmpIsMe = $derived(!!cmp && me.is(race.cat, cmp.bib));
  const cmpTime = $derived(cmp?.status === 'F' ? (cmp.t[race.fin] as number) : null);
  const cmpName = $derived(cmp ? (cmpIsMe ? 'Kamu' : shortName(cmp.name)) : '');

  // Target from the URL, else the compared runner's own time, else the median finisher.
  $effect(() => {
    const fromUrl = parsed.target;
    const own = cmpTime;
    void race.cat;
    untrack(() => {
      const median = quantile(race.finishers.map((r) => r.t[race.fin] as number), 0.5);
      target = Math.round((fromUrl ?? own ?? median) / 300) * 300;
    });
  });

  /** Write the target into the address, so the plan can be shared or bookmarked. */
  function commit() {
    router.go('rencana', race.cat, planSlug(t, parsed.bib), true);
  }

  const t = $derived(Math.min(hi, Math.max(lo, target)));
  const p = $derived(plan(race, t, sex || null));
  const multi = $derived(multiDay(race.gun, race.gateTimes[race.fin].at(-1) ?? 0));
  const clk = (s: number) => clock(race.gun, s, multi);

  const share = $derived(countBelow(finTimes, t) / finTimes.length);
  const cot = $derived(race.cot ? race.cot[sex || 'm'] : null);

  // Timeline scale for the pace band chart (the compared runner's scans included).
  const x1 = $derived(
    Math.max(...p.rows.map((r) => Math.max(r.q75, (cmp?.t[r.gate] as number | null) ?? 0))),
  );
  const sx = (v: number) => `${(v / x1) * 100}%`;

  let copied = $state(false);
  async function copyLink() {
    commit();
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  // ---- pace band as a phone lock-screen image
  let imgBusy = $state(false);
  async function saveImage() {
    imgBusy = true;
    try {
      // The band keeps the peers' rhythm but is stretched to finish exactly on the target.
      const k = t / (p.rows.at(-1)?.q50 || t);
      let prev = 0;
      const cv = await drawPaceBand({
        cat: race.cat,
        target: dur(t, false),
        start: clk(0),
        finish: clk(t),
        rows: p.rows.map((r) => {
          const at = r.q50 * k;
          const row = {
            name: race.gates[r.gate].name,
            km: race.gates[r.gate].km,
            clock: clk(at),
            elapsed: dur(at, false),
            seg: dur(at - prev, false),
          };
          prev = at;
          return row;
        }),
        basis: `Ritme ${p.n} finisher ${race.cat} 2026 (${dur(p.from, false)}–${dur(p.to, false)}), disesuaikan ke target.`,
        url: `${location.host}${location.pathname.replace(/\/$/, '')}`,
      });
      const blob = await toBlob(cv);
      const file = new File([blob], `pace-band-${race.cat}-${planSlug(t)}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        try {
          await navigator.share({ files: [file], title: `Pace band ${race.cat} · target ${dur(t, false)}` });
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
          /* sharing failed: fall back to a download */
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally {
      imgBusy = false;
    }
  }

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
    <input type="range" min={lo} max={hi} step="300" bind:value={target} onchange={commit} />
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
  <div class="cacts">
    <button class="btn" type="button" onclick={saveImage} disabled={imgBusy}>{imgBusy ? 'Membuat…' : 'Simpan gambar'}</button>
    <button class="btn ghost" type="button" onclick={() => window.print()}>Cetak</button>
    <button class="btn ghost" type="button" onclick={copyLink}>{copied ? 'Tautan disalin' : 'Salin tautan'}</button>
  </div>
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
  {#if cmp}
    <p class="cmpline no-print">
      <i class="cmpdot"></i>
      Dibandingkan dengan <a href={href('rapor', race.cat, cmp.bib)}>{cmpIsMe ? 'split-mu' : cmp.name}</a> di 2026:
      {#if cmpTime !== null}
        finish <b>{dur(cmpTime, false)}</b> ({SEX_LABEL[cmp.sex].toLowerCase()}).
        {#if Math.abs(cmpTime - t) >= 60}
          Target ini {cmpTime > t ? `${dur(cmpTime - t, false)} lebih cepat` : `${dur(t - cmpTime, false)} lebih lambat`}.
        {/if}
        {#if Math.round(cmpTime / 300) * 300 !== t}
          <button class="linkish" type="button" onclick={() => ((target = Math.round(cmpTime / 300) * 300), commit())}
            >{cmpIsMe ? 'Pakai waktumu' : 'Pakai waktu ini'}</button>
        {/if}
      {:else}
        tidak finish resmi; split yang tercatat tetap ditampilkan.
      {/if}
    </p>
  {/if}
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
      {#if cmp}<span><i class="cmpdot"></i>{cmpName} 2026</span>{/if}
    </div>
  </header>

  <div class="band" role="img" aria-label="Rentang jam tiba per checkpoint untuk target {dur(t, false)}">
    {#each p.rows as r (r.gate)}
      {@const mine = cmp?.t[r.gate] ?? null}
      <div class="brow">
        <span class="bname">{race.gates[r.gate].name}</span>
        <span class="btrack">
          <span class="bfill" style:left={sx(r.q25)} style:width="calc({sx(r.q75 - r.q25)} + 2px)"></span>
          <span class="bmed" style:left={sx(r.q50)}></span>
          {#if mine !== null}<span class="bme" style:left={sx(mine)}></span>{/if}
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
          {#if cmp}<th class="r wraphead">{cmpName} 2026</th>{/if}
          <th class="r wraphead" title="Dari semua pelari yang tiba di checkpoint ini sekitar jam target, berapa yang finish resmi">Finish bila tiba di jam ini</th>
        </tr>
      </thead>
      <tbody>
        {#each p.rows as r, k (r.gate)}
          {@const prev = k === 0 ? 0 : p.rows[k - 1].q50}
          {@const mine = cmp?.t[r.gate] ?? null}
          <tr>
            <td><span class="cp">{race.gates[r.gate].name}</span> <span class="cp-km">{km(race.gates[r.gate].km)}</span></td>
            <td class="r"><b>{clk(r.q50)}</b></td>
            <td class="r muted">{clk(r.q25)}–{clk(r.q75)}</td>
            <td class="r">{dur(r.q50, false)}</td>
            <td class="r">{dur(r.q50 - prev, false)}</td>
            {#if cmp}
              <td class="r nowrap">
                {#if mine === null}<span class="faint">–</span>{:else}
                  {clk(mine)}
                  <span class="dd" class:ahead={mine < r.q50 - 30} class:behind={mine > r.q50 + 30}>{delta(mine - r.q50)}</span>
                {/if}
              </td>
            {/if}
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
    jalan masih panjang; yang perlu diwaspadai adalah angka rendah di paruh akhir rute.
    {#if cmp}Kolom {cmpName} 2026 adalah jam tiba yang benar-benar tercatat; tanda minus berarti lebih awal dari jam target.{/if} Segmen dihitung antar-median, jadi jumlahnya tidak selalu tepat sama dengan target.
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

  .cacts {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cmpline {
    color: var(--ink-2);
  }

  .cmpdot,
  .bme {
    display: inline-block;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--ink);
  }

  .cmpline .cmpdot {
    margin-right: 4px;
  }

  .bme {
    position: absolute;
    top: 50%;
    margin: -5.5px 0 0 -5.5px;
  }

  .nowrap {
    white-space: nowrap;
  }

  .dd {
    display: inline-block;
    min-width: 7ch;
    margin-left: 6px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .dd.ahead {
    color: var(--ink);
    font-weight: 600;
  }

  .dd.behind {
    color: var(--neg);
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
