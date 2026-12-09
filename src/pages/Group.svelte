<script lang="ts">
  import { findRunners, type Race, type Runner } from '../lib/race';
  import { router, href, bibList } from '../lib/router.svelte';
  import { dur, clock, delta, num, multiDay, STATUS_LABEL, SEX_LABEL } from '../lib/format';
  import { officialRank, gateRank, lastGate, companions } from '../lib/stats';
  import RankChart from '../components/RankChart.svelte';
  import { me } from '../lib/me.svelte';

  let { race, bib }: { race: Race; bib: string | null } = $props();

  /** One colour per member, in the fixed categorical order. */
  const MAX = 8;
  const color = (i: number) => `var(--g${i + 1})`;

  const bibs = $derived(bibList(bib));
  const members = $derived(bibs.map((b) => race.byBib.get(b)).filter((r): r is Runner => !!r).slice(0, MAX));
  const missing = $derived(bibs.filter((b) => !race.byBib.has(b)));
  const full = $derived(members.length >= MAX);

  function setGroup(list: string[]) {
    router.go('grup', race.cat, list.length ? list.join(',') : null, true);
  }

  function add(r: Runner) {
    if (members.includes(r) || full) return;
    setGroup([...members.map((m) => m.bib), r.bib]);
    query = '';
  }

  function remove(r: Runner) {
    setGroup(members.filter((m) => m !== r).map((m) => m.bib));
  }

  const mine = $derived(race.byBib.get(me.bibIn(race.cat) ?? '') ?? null);

  /** The visitor's group: themselves and the runners they spent the race with. */
  function fromMe() {
    if (!mine) return;
    setGroup([mine.bib, ...companions(race, mine, MAX - 1).map((c) => c.runner.bib)]);
  }

  function example() {
    const f = race.finishers;
    const r = f[Math.floor(f.length * (0.3 + Math.random() * 0.4))];
    setGroup([r.bib, ...companions(race, r, MAX - 1).map((c) => c.runner.bib)]);
  }

  // ---- search
  let query = $state('');
  let open = $state(false);
  let active = $state(0);
  const suggestions = $derived(query.trim() ? findRunners(race, query, 8).filter((r) => !members.includes(r)) : []);
  $effect(() => {
    void suggestions;
    active = 0;
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const q = query.trim();
    // Several BIBs at once: "101, 202 303"
    if (/^[\d\s,]+$/.test(q)) {
      const extra = q.split(/[\s,]+/).filter(Boolean).map((b) => b.replace(/^0+(?=\d)/, ''));
      setGroup([...members.map((m) => m.bib), ...extra.filter((b) => !members.some((m) => m.bib === b))]);
      query = '';
      open = false;
      return;
    }
    if (suggestions[active]) add(suggestions[active]);
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') return void (open = false);
    if (!suggestions.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open) active = (active + 1) % suggestions.length;
      open = true;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active - 1 + suggestions.length) % suggestions.length;
    } else if (e.key === 'Enter' && open && !/^[\d\s,]+$/.test(query.trim())) {
      e.preventDefault();
      add(suggestions[active]);
    }
  }

  let copied = $state(false);
  async function copyLink() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  // ---- standings within the group
  const multi = $derived(multiDay(race.gun, race.gateTimes[race.fin].at(-1) ?? 0));
  const clk = (s: number | null) => clock(race.gun, s, multi);

  interface Row {
    r: Runner;
    i: number;
    last: number;
  }

  const rows = $derived.by((): Row[] => {
    const out = members.map((r, i) => ({ r, i, last: lastGate(r) }));
    // Finishers by time, then the others by how far they got and when.
    return out.sort((a, b) => {
      const fa = a.r.status === 'F';
      const fb = b.r.status === 'F';
      if (fa !== fb) return fa ? -1 : 1;
      if (fa) return (a.r.t[race.fin] as number) - (b.r.t[race.fin] as number);
      if (a.last !== b.last) return b.last - a.last;
      return ((a.r.t[a.last] as number) ?? 0) - ((b.r.t[b.last] as number) ?? 0);
    });
  });
  const leader = $derived(rows[0]?.r.status === 'F' ? (rows[0].r.t[race.fin] as number) : null);

  const ranksOf = (r: Runner) => r.t.map((x, i) => (x === null ? null : gateRank(race, i, x).rank));

  /** Per gate: each member's segment time from their previous scan, and which member was fastest. */
  const table = $derived(
    race.gates.map((_, g) => {
      const cells = members.map((r) => {
        const t = r.t[g];
        if (t === null || g === 0) return { t, seg: null as number | null };
        let p = g - 1;
        while (p >= 0 && r.t[p] === null) p--;
        // A segment that skips an unscanned gate is not comparable with a single one.
        const seg = p === g - 1 ? t - (p === 0 ? Math.max(0, r.t[0] as number) : (r.t[p] as number)) : null;
        return { t, seg };
      });
      const segs = cells.map((c) => c.seg).filter((x): x is number => x !== null && x > 0);
      const best = segs.length > 1 ? Math.min(...segs) : null;
      return { cells, best };
    }),
  );
</script>

<section class="intro">
  <div>
    <h1>Bandingkan grup</h1>
    <p class="lede">
      Kumpulkan teman satu komunitas atau rombongan, sampai {MAX} pelari {race.cat}: klasemen grup, posisi semua anggota
      dalam satu grafik, siapa tercepat di tiap segmen, dan replay dengan seluruh grup disorot. Tautannya bisa dibagikan.
    </p>
  </div>
  <form class="search no-print" onsubmit={submit}>
    <div class="field combo">
      <label class="label" for="group-q">Tambah anggota</label>
      <input
        id="group-q"
        class="input"
        autocomplete="off"
        spellcheck="false"
        placeholder={full ? `Maksimal ${MAX} pelari` : 'Nama atau BIB (boleh beberapa BIB)'}
        disabled={full}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && suggestions.length > 0}
        aria-controls="group-list"
        aria-activedescendant={open && suggestions.length ? `gopt-${active}` : undefined}
        bind:value={query}
        oninput={() => (open = true)}
        onfocus={() => (open = true)}
        onblur={() => (open = false)}
        onkeydown={keys} />
      {#if open && suggestions.length}
        <ul class="suggest" id="group-list" role="listbox">
          {#each suggestions as r, i (r.bib)}
            <li
              id="gopt-{i}"
              role="option"
              aria-selected={i === active}
              class:active={i === active}
              onmousedown={(e) => (e.preventDefault(), add(r))}
              onmouseenter={() => (active = i)}>
              <span class="sname">{r.name}</span>
              <span class="smeta">BIB {r.bib}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
    <button class="btn" type="submit" disabled={full}>Tambah</button>
  </form>
</section>

{#if missing.length}
  <p class="note miss">
    BIB {missing.join(', ')} tidak ada di daftar pelari {race.cat}. Satu grup hanya bisa berisi pelari dari satu
    kategori.
  </p>
{/if}

{#if members.length}
  <div class="chips">
    {#each members as r, i (r.bib)}
      <span class="chip">
        <i style:background={color(i)}></i>
        <a href={href('rapor', race.cat, r.bib)}>{r.name}</a>
        <button type="button" class="x no-print" aria-label="Keluarkan {r.name} dari grup" onclick={() => remove(r)}>×</button>
      </span>
    {/each}
  </div>
  <div class="acts no-print">
    <a class="btn linkbtn" href={href('replay', race.cat, members.map((m) => m.bib).join(','))}>Replay & video grup</a>
    {#if mine && !members.includes(mine) && !full}
      <button class="btn ghost" type="button" onclick={() => add(mine)}>Tambahkan saya</button>
    {/if}
    <button class="btn ghost" type="button" onclick={copyLink}>{copied ? 'Tautan disalin' : 'Salin tautan grup'}</button>
    <button class="btn ghost" type="button" onclick={() => setGroup([])}>Kosongkan</button>
  </div>

  <section class="section">
    <header>
      <div>
        <h2>Klasemen grup</h2>
        <p class="lede">Finisher diurutkan menurut waktu resmi; yang tidak finish menurut checkpoint terakhir.</p>
      </div>
    </header>
    <div class="scroll-x">
      <table class="data board">
        <thead>
          <tr>
            <th>Pelari</th>
            <th class="r">#</th>
            <th>Hasil</th>
            <th class="r">Selisih</th>
            <th class="r">Posisi resmi</th>
            <th class="r">Sesama jenis kelamin</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row, k (row.r.bib)}
            {@const r = row.r}
            {@const rk = officialRank(race, r)}
            <tr>
              <td>
                <i class="sw" style:background={color(row.i)}></i>
                <a href={href('rapor', race.cat, r.bib)}>{r.name}</a>
                <span class="faint bibno">{r.bib}</span>
              </td>
              <td class="r num">{k + 1}</td>
              <td>
                {#if r.status === 'F'}
                  <b class="num">{dur(r.t[race.fin])}</b>
                {:else}
                  <span class="neg">{STATUS_LABEL[r.status]}</span>
                  {#if row.last >= 0}<span class="muted"> · terakhir di {race.gates[row.last].name}</span>{/if}
                {/if}
              </td>
              <td class="r num muted">
                {#if r.status === 'F' && leader !== null}{k === 0 ? '–' : delta((r.t[race.fin] as number) - leader)}{/if}
              </td>
              <td class="r num">{rk ? `${num(rk.overall)} / ${num(rk.ofOverall)}` : '–'}</td>
              <td class="r num muted">{rk ? `${SEX_LABEL[r.sex].toLowerCase()} ${num(rk.sex)}` : SEX_LABEL[r.sex].toLowerCase()}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <section class="section">
    <header>
      <div>
        <h2>Posisi sepanjang rute</h2>
        <p class="lede">Posisi tiap anggota di antara semua pelari {race.cat} yang tercatat di checkpoint itu.</p>
      </div>
    </header>
    <RankChart
      gates={race.gates.map((g) => g.name)}
      field={race.gateTimes.map((t) => t.length)}
      lines={members.map((r, i) => ({ name: r.name, color: color(i), ranks: ranksOf(r) }))}
      caption="Posisi anggota grup di setiap checkpoint" />
  </section>

  <section class="section">
    <header>
      <div>
        <h2>Split grup</h2>
        <p class="lede">
          Waktu sejak gun start di tiap checkpoint, dengan waktu segmen di bawahnya. Segmen tercepat di dalam grup
          ditandai.
        </p>
      </div>
    </header>
    <div class="scroll-x">
      <table class="data splits">
        <thead>
          <tr>
            <th>Checkpoint</th>
            {#each members as r, i (r.bib)}
              <th class="r"><i class="sw" style:background={color(i)}></i>{r.name.split(' ')[0]}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each race.gates as g, gi (gi)}
            {@const row = table[gi]}
            <tr>
              <td><span class="cp">{g.name}</span><span class="cp-km">{g.km != null ? `KM ${String(g.km).replace('.', ',')}` : ''}</span></td>
              {#each row.cells as c, i (i)}
                <td class="r" class:best={row.best !== null && c.seg === row.best}>
                  {#if c.t === null}
                    <span class="faint">–</span>
                  {:else}
                    <span class="num">{gi === 0 ? clk(c.t) : dur(c.t)}</span>
                    {#if c.seg !== null}<span class="segt num">{dur(c.seg)}</span>{/if}
                  {/if}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note">
      Baris garis start menampilkan jam melewati garis start (WIB). Segmen yang melompati checkpoint tanpa catatan waktu
      tidak dibandingkan.
    </p>
  </section>
{:else}
  <section class="section empty">
    {#if mine}
      <p class="startme">
        <button class="btn" type="button" onclick={fromMe}>Mulai dari saya</button>
        <span class="muted">{mine.name} bersama teman seperjalanannya, lalu tambah atau keluarkan anggota.</span>
      </p>
    {/if}
    <p class="muted">
      Belum ada anggota. Cari nama atau ketik beberapa BIB sekaligus (mis. <b>1201, 1305, 1422</b>), lalu bagikan
      tautannya ke grup. Atau
      <button class="linkish" type="button" onclick={example}>coba contoh grup</button>: satu pelari acak bersama teman
      seperjalanannya.
    </p>
  </section>
{/if}

<style>
  .intro {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 24px;
    align-items: end;
    padding: 18px 0 24px;
  }

  .search {
    display: flex;
    gap: 8px;
    align-items: flex-end;
  }

  .search .input {
    width: 280px;
  }

  .combo {
    position: relative;
  }

  .suggest {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 20;
    min-width: 100%;
    width: max-content;
    max-width: min(420px, calc(100vw - 32px));
    margin: 4px 0 0;
    padding: 4px 0;
    list-style: none;
    background: var(--surface);
    border: 1px solid var(--line-2);
    border-radius: 4px;
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.12);
  }

  .suggest li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 16px;
    padding: 9px 12px;
    cursor: pointer;
  }

  .suggest li.active {
    background: var(--field-2);
  }

  .sname {
    font-weight: 500;
  }

  .smeta {
    font-size: 12.5px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .miss {
    padding-bottom: 12px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 4px 4px 10px;
    background: var(--surface);
    border: 1px solid var(--line-2);
    border-radius: 4px;
    font-weight: 500;
    max-width: 100%;
  }

  .chip a {
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip a:hover {
    text-decoration: underline;
    text-decoration-color: var(--accent-strong);
  }

  .chip i,
  .sw {
    display: inline-block;
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  .sw {
    margin-right: 8px;
  }

  .x {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--ink-2);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }

  .x:hover {
    background: var(--field-2);
    color: var(--ink);
  }

  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 14px 0 24px;
  }

  .linkbtn {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }

  .board td:first-child {
    white-space: nowrap;
  }

  .bibno {
    font-size: 12.5px;
    margin-left: 6px;
  }

  .neg {
    color: var(--neg);
    font-weight: 500;
  }

  .splits th {
    white-space: nowrap;
  }

  .splits td.r {
    vertical-align: top;
  }

  .segt {
    display: block;
    font-size: 12px;
    color: var(--ink-3);
  }

  .splits td.best {
    background: var(--hi);
  }

  .splits td.best .segt {
    color: var(--ink);
    font-weight: 600;
  }

  .linkish {
    background: none;
    border: 0;
    padding: 0;
    color: var(--ink);
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: var(--accent-strong);
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .empty {
    padding: 40px 0;
  }

  .startme {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 16px;
  }

  .note {
    margin-top: 12px;
  }

  @media (max-width: 760px) {
    .intro {
      grid-template-columns: 1fr;
    }
    .search {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 640px) {
    .search .combo {
      flex: 1 1 100%;
    }
    .search .input {
      width: 100%;
    }
  }
</style>
