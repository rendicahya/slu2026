<script lang="ts">
  import { CATEGORIES, loadRace, findRunners, type Category, type Race, type Runner } from '../lib/race';
  import { router, href } from '../lib/router.svelte';
  import { dur, num, pct, km, SEX_LABEL } from '../lib/format';
  import { summary, lastGate, gateRank, type Summary } from '../lib/stats';
  import { cotView, drops } from '../lib/insights';
  import { me } from '../lib/me.svelte';
  import { install } from '../lib/install.svelte';

  // Home reads every category at once (about 460 kB in all, cached for offline use).
  let races = $state.raw<Race[] | null>(null);
  let failed = $state(false);
  Promise.all(CATEGORIES.map((c) => loadRace(c)))
    .then((rs) => (races = rs))
    .catch(() => (failed = true));

  const byCat = $derived(new Map((races ?? []).map((r) => [r.cat, r])));
  const sums = $derived(new Map((races ?? []).map((r) => [r.cat, summary(r)])));

  const totals = $derived.by(() => {
    let starters = 0;
    let finishers = 0;
    let dist = 0;
    for (const r of races ?? []) {
      const s = sums.get(r.cat) as Summary;
      starters += s.starters.m + s.starters.f;
      finishers += s.finishers.m + s.finishers.f;
      for (const x of r.runners) {
        const g = lastGate(x);
        if (g < 0) continue;
        dist += g === r.fin ? r.distance : (r.gates[g].km ?? 0);
      }
    }
    return { starters, finishers, dist };
  });

  // ---- Search over every category

  let query = $state('');
  let open = $state(false);
  let active = $state(0);
  const suggestions = $derived.by(() => {
    const q = query.trim();
    if (q.length < 2 || !races) return [];
    const out: { cat: Category; r: Runner }[] = [];
    for (const rc of races) for (const r of findRunners(rc, q, 4)) out.push({ cat: rc.cat, r });
    return out.slice(0, 10);
  });
  $effect(() => {
    void suggestions;
    active = 0;
  });

  function pick(s: { cat: Category; r: Runner }) {
    open = false;
    router.go('rapor', s.cat, s.r.bib);
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (suggestions[active]) pick(suggestions[active]);
    else if (/^\d+$/.test(q) && races) {
      const b = q.replace(/^0+(?=\d)/, '');
      const rc = races.find((r) => r.byBib.has(b));
      if (rc) router.go('rapor', rc.cat, b);
    }
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      open = false;
      return;
    }
    if (!suggestions.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open) active = (active + 1) % suggestions.length;
      open = true;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active - 1 + suggestions.length) % suggestions.length;
    }
  }

  function random() {
    if (!races) return;
    const pool = races.flatMap((r) => r.finishers.map((x) => ({ cat: r.cat, r: x })));
    pick(pool[Math.floor(Math.random() * pool.length)]);
  }

  // ---- Highlights across categories

  interface Fact {
    k: string;
    big: string;
    text: string;
    link: string;
    linkText: string;
  }

  const facts = $derived.by((): Fact[] => {
    if (!races) return [];
    const out: Fact[] = [];

    // Closest duel for a win.
    let duel: { race: Race; a: Runner; b: Runner; gap: number } | null = null;
    for (const rc of races)
      for (const sex of ['m', 'f'] as const) {
        const fs = rc.finishers.filter((r) => r.sex === sex);
        if (fs.length < 2) continue;
        const gap = (fs[1].t[rc.fin] as number) - (fs[0].t[rc.fin] as number);
        if (!duel || gap < duel.gap) duel = { race: rc, a: fs[0], b: fs[1], gap };
      }
    if (duel)
      out.push({
        k: 'Duel juara terketat',
        big: gapText(duel.gap),
        text: `${duel.a.name} mengalahkan ${duel.b.name} di ${duel.race.cat} ${SEX_LABEL[duel.a.sex].toLowerCase()}.`,
        link: href('grup', duel.race.cat, `${duel.a.bib},${duel.b.bib}`),
        linkText: 'Bandingkan keduanya',
      });

    // Biggest climb through the field, first checkpoint to the finish.
    let up: { race: Race; r: Runner; gain: number; from: number; to: number } | null = null;
    for (const rc of races) {
      // Short races start in a crowd: a late place at the first checkpoint there is the start queue, not the race.
      if (rc.fin < 2 || rc.distance < 30) continue;
      rc.finishers.forEach((r, i) => {
        const t1 = r.t[1];
        if (t1 === null) return;
        const from = gateRank(rc, 1, t1).rank;
        const gain = from - (i + 1);
        if (!up || gain > up.gain) up = { race: rc, r, gain, from, to: i + 1 };
      });
    }
    if (up) {
      const u = up as { race: Race; r: Runner; gain: number; from: number; to: number };
      out.push({
        k: 'Comeback terbesar',
        big: `+${num(u.gain)}`,
        text: `${u.r.name} (${u.race.cat}) naik dari posisi ${num(u.from)} di ${u.race.gates[1].name} ke posisi ${num(u.to)} di finish.`,
        link: href('rapor', u.race.cat, u.r.bib),
        linkText: 'Lihat rapornya',
      });
    }

    // Finish closest to the cut-off.
    let tight: { race: Race; r: Runner; x: number } | null = null;
    for (const rc of races) {
      const v = cotView(rc);
      for (const o of v?.offsets ?? [])
        if (o.runner.status === 'F' && o.x <= 0 && (!tight || o.x > tight.x)) tight = { race: rc, r: o.runner, x: o.x };
    }
    if (tight)
      out.push({
        k: 'Paling tipis ke COT',
        big: gapText(-tight.x),
        text: `${tight.r.name} masuk finish ${tight.race.cat} sesaat sebelum cut-off.`,
        link: href('rapor', tight.race.cat, tight.r.bib),
        linkText: 'Lihat rapornya',
      });

    // The checkpoint where most runners called it a day.
    let stop: { race: Race; gate: number; n: number } | null = null;
    for (const rc of races)
      for (const row of drops(rc))
        if (row.gate > 0 && row.gate < rc.fin && (!stop || row.stopped > stop.n)) stop = { race: rc, gate: row.gate, n: row.stopped };
    if (stop)
      out.push({
        k: 'Checkpoint terberat',
        big: `${num(stop.n)} pelari`,
        text: `berhenti di ${stop.race.gates[stop.gate].name} (${stop.race.cat}, ${km(stop.race.gates[stop.gate].km)}), terbanyak di satu titik.`,
        link: href('analisis', stop.race.cat),
        linkText: 'Lihat DNF dan cut-off',
      });

    return out;
  });

  function gapText(s: number): string {
    s = Math.round(s);
    if (s < 60) return `${s} detik`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} mnt ${String(s % 60).padStart(2, '0')} dtk`;
    return dur(s, false);
  }

  // ---- Feature tour, each with a live example

  const exCat = $derived<Category>(me.current?.cat ?? '50K');
  const exRace = $derived(byCat.get(exCat));
  const exBib = $derived(me.current?.bib ?? exRace?.finishers[0]?.bib ?? null);
  const exGroup = $derived(
    exRace
      ? exRace.finishers
          .slice(0, 3)
          .map((r) => r.bib)
          .join(',')
      : null,
  );

  const FEATURES = $derived([
    {
      icon: 'report',
      title: 'Rapor pelari',
      text: 'Split dan posisi di setiap checkpoint, segmen terkuat, lawan sepadan, lencana, dan kartu siap dibagikan ke Story.',
      link: href('rapor', exCat, exBib),
      cta: me.current ? 'Buka rapormu' : 'Lihat contoh rapor',
    },
    {
      icon: 'replay',
      title: 'Replay lomba',
      text: 'Semua pelari bergerak di peta rute sejak gun start. Sorot dirimu, lalu simpan jadi video.',
      link: href('replay', exCat, exBib),
      cta: 'Putar replay',
    },
    {
      icon: 'group',
      title: 'Bandingkan grup',
      text: 'Kumpulkan teman komunitas: klasemen grup, posisi semua anggota dalam satu grafik, dan tautan untuk dibagikan.',
      link: href('grup', exCat, exGroup),
      cta: 'Contoh: podium ' + exCat,
    },
    {
      icon: 'plan',
      title: 'Rencana split',
      text: 'Tentukan target finish, dapatkan jam tiba di tiap checkpoint, cadangan ke batas cut-off, dan pace band untuk layar kunci.',
      link: href('rencana', exCat),
      cta: 'Buat rencana',
    },
    {
      icon: 'predict',
      title: 'Prediksi finish',
      text: 'Tiba di checkpoint jam sekian? Lihat kapan pelari dengan jam tiba serupa akhirnya finish, atau berhenti.',
      link: href('prediksi', exCat),
      cta: 'Coba prediksi',
    },
    {
      icon: 'stats',
      title: 'Statistik lomba',
      text: 'Sebaran waktu finish, klasemen, raja segmen, profil pacing, titik macet, serta di mana pelari berhenti.',
      link: href('lomba', exCat),
      cta: 'Lihat statistik',
    },
  ]);
</script>

<section class="hero">
  <div class="copy">
    <p class="kicker">Siksorogo Lawu Ultra 2026</p>
    <h1>Setiap langkah di Lawu, dibaca dari split-nya.</h1>
    <p class="lede">
      Hasil live timing keenam kategori, diolah jadi rapor pribadi, replay di peta, dan bekal untuk rencana lomba
      berikutnya.
    </p>

    {#if me.current}
      <a class="btn mine" href={href('rapor', me.current.cat, me.current.bib)}>
        Buka rapormu: {me.current.name} <span class="faint">· {me.current.cat}</span>
      </a>
    {/if}

    <form class="search" onsubmit={submit}>
      <div class="field combo">
        <label class="label" for="home-q">{me.current ? 'Cari pelari lain' : 'Cari namamu'}</label>
        <input
          id="home-q"
          class="input"
          autocomplete="off"
          spellcheck="false"
          placeholder="Nama atau nomor BIB"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && suggestions.length > 0}
          aria-controls="home-list"
          aria-activedescendant={open && suggestions.length ? `home-opt-${active}` : undefined}
          bind:value={query}
          oninput={() => (open = true)}
          onfocus={() => (open = true)}
          onblur={() => (open = false)}
          onkeydown={keys} />
        {#if open && suggestions.length}
          <ul class="suggest" id="home-list" role="listbox">
            {#each suggestions as s, i (s.cat + s.r.bib)}
              <li
                id="home-opt-{i}"
                role="option"
                aria-selected={i === active}
                class:active={i === active}
                onmousedown={(e) => (e.preventDefault(), pick(s))}
                onmouseenter={() => (active = i)}>
                <span class="sname">{s.r.name}</span>
                <span class="smeta">{s.cat} · BIB {s.r.bib}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <button class="btn" type="submit">Lihat rapor</button>
      <button class="btn ghost" type="button" onclick={random} disabled={!races}>Pelari acak</button>
    </form>
  </div>

  <dl class="totals">
    <div>
      <dt>Pelari start</dt>
      <dd class="num">{races ? num(totals.starters) : '…'}</dd>
    </div>
    <div>
      <dt>Finish resmi</dt>
      <dd class="num">{races ? num(totals.finishers) : '…'}</dd>
      {#if races}<span class="sub">{pct(totals.finishers / totals.starters)} dari yang start</span>{/if}
    </div>
    <div>
      <dt>Jarak ditempuh bersama</dt>
      <dd class="num">{races ? num(Math.round(totals.dist)) : '…'}<small> km</small></dd>
      {#if races}<span class="sub">sampai checkpoint terakhir tiap pelari</span>{/if}
    </div>
  </dl>
</section>

{#if failed}
  <p class="state">Sebagian data gagal dimuat. Coba muat ulang halaman.</p>
{/if}

<section class="section">
  <header>
    <div>
      <h2>Enam kategori</h2>
      <p class="lede">Persentase pelari yang finish resmi, dan waktu tercepat tiap kategori. Pilih untuk melihat statistiknya.</p>
    </div>
  </header>
  <div class="cats">
    {#each CATEGORIES as c (c)}
      {@const rc = byCat.get(c)}
      {@const s = sums.get(c)}
      <a class="cat" href={href('lomba', c)}>
        <div class="ch">
          <span class="cn">{c}</span>
          {#if rc}<span class="faint">{num(rc.distance, rc.distance % 1 ? 1 : 0)} km · {rc.gates.length - 2} checkpoint</span>{/if}
        </div>
        {#if rc && s}
          {@const st = s.starters.m + s.starters.f}
          {@const fi = s.finishers.m + s.finishers.f}
          <div class="rate">
            <span class="track" role="img" aria-label="{pct(fi / st)} finish"><i style:width="{(fi / st) * 100}%"></i></span>
            <span class="rv num">{pct(fi / st)}</span>
          </div>
          <p class="cs muted">{num(fi)} dari {num(st)} pelari finish</p>
          <dl class="fast">
            <div><dt>Tercepat pria</dt><dd class="num">{dur(Number.isNaN(s.fastest.m) ? null : s.fastest.m, false)}</dd></div>
            <div><dt>Tercepat wanita</dt><dd class="num">{dur(Number.isNaN(s.fastest.f) ? null : s.fastest.f, false)}</dd></div>
            <div><dt>COT</dt><dd class="num">{rc.cot ? dur(rc.cot.m, false) : '–'}</dd></div>
          </dl>
        {:else}
          <p class="cs faint">Memuat…</p>
        {/if}
      </a>
    {/each}
  </div>
</section>

{#if facts.length}
  <section class="section">
    <header>
      <div>
        <h2>Sorotan lomba</h2>
        <p class="lede">Beberapa cerita yang terbaca dari data, dari semua kategori.</p>
      </div>
    </header>
    <div class="facts">
      {#each facts as f (f.k)}
        <article class="fact">
          <span class="label">{f.k}</span>
          <p class="big num">{f.big}</p>
          <p class="ft">{f.text}</p>
          <a href={f.link}>{f.linkText} →</a>
        </article>
      {/each}
    </div>
  </section>
{/if}

<section class="section">
  <header>
    <div>
      <h2>Yang bisa kamu lakukan di sini</h2>
      <p class="lede">
        {me.current
          ? `Contoh di bawah memakai datamu, ${me.current.name}.`
          : 'Setiap kartu membuka contoh nyata. Simpan rapormu dengan tombol “Ini saya” supaya contohnya memakai datamu.'}
      </p>
    </div>
  </header>
  <div class="features">
    {#each FEATURES as f (f.title)}
      <a class="feat" href={f.link}>
        <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
          <rect width="32" height="32" rx="7" fill="var(--hi)" />
          <g fill="none" stroke="var(--accent-ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            {#if f.icon === 'report'}
              <path d="M10 8h12v16H10zM13 13h6M13 17h6M13 21h3" />
            {:else if f.icon === 'replay'}
              <path d="M7 22l6-9 4 5 3-3 5 7z" /><circle cx="21" cy="10" r="2" />
            {:else if f.icon === 'group'}
              <circle cx="12" cy="12" r="3" /><circle cx="21" cy="13" r="2.5" /><path d="M6 23c.5-4 3-6 6-6s5.5 2 6 6M18 23c.4-3 2-4.5 4-4.5s3.4 1.5 3.8 4.5" />
            {:else if f.icon === 'plan'}
              <path d="M7 24V8M7 24h18M10 20l4-5 4 2 6-7" /><path d="M24 10h-3M24 10v3" />
            {:else if f.icon === 'predict'}
              <circle cx="16" cy="17" r="8" /><path d="M16 12v5l3 2M13 6h6" />
            {:else}
              <path d="M9 24V16M14 24V9M19 24v-6M24 24V12" />
            {/if}
          </g>
        </svg>
        <h3>{f.title}</h3>
        <p>{f.text}</p>
        <span class="cta">{f.cta} →</span>
      </a>
    {/each}
  </div>
  <ul class="extras">
    <li>
      <b>Ini saya.</b> Tandai rapormu sekali; berikutnya rapor, replay, dan rencana langsung memakai datamu. Tersimpan di
      perangkat ini saja.
    </li>
    <li>
      <b>Tanpa sinyal.</b>
      {#if install.installed}
        Sudah terpasang di perangkat ini, jadi tetap bisa dibuka di gunung.
      {:else if install.canPrompt}
        <button class="linkbtn" type="button" onclick={() => install.install()}>Pasang aplikasi</button> supaya bisa dibuka
        di gunung, misalnya untuk mengecek pace band.
      {:else if install.ios}
        Di iPhone, tekan Bagikan lalu Tambah ke Layar Utama; setelah itu bisa dibuka di gunung.
      {:else}
        Setelah sekali dibuka, situs ini tersimpan dan bisa dibuka lagi di gunung, misalnya untuk mengecek pace band.
      {/if}
    </li>
    <li>
      <b>Dari mana datanya?</b> Live timing publik, dibersihkan dan dijelaskan di
      <a href={href('data', exCat)}>Tentang data</a>.
    </li>
  </ul>
</section>

<style>
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 40px;
    align-items: end;
    padding: 36px 0 32px;
  }

  .kicker {
    font-family: var(--display);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-weight: 600;
    color: var(--accent-ink);
    font-size: 15px;
    margin: 0 0 6px;
  }

  h1 {
    font-size: clamp(32px, 5vw, 52px);
    line-height: 1.02;
    max-width: 15ch;
    margin: 0 0 14px;
  }

  .hero .lede {
    max-width: 52ch;
    font-size: 16.5px;
  }

  .mine {
    display: inline-flex;
    align-items: center;
    margin-top: 20px;
    max-width: 100%;
    text-decoration: none;
    background-image: none;
    height: auto;
    min-height: 44px;
    padding: 8px 18px;
  }

  .mine .faint {
    margin-left: 6px;
    color: inherit;
    opacity: 0.7;
    text-decoration: none;
    background-image: none;
  }

  .search {
    display: flex;
    gap: 8px;
    align-items: flex-end;
    flex-wrap: wrap;
    margin-top: 22px;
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
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .smeta {
    font-size: 12.5px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .totals {
    display: grid;
    gap: 18px;
    margin: 0;
    padding: 20px 22px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 4px solid var(--accent);
    border-radius: 6px;
  }

  .totals dt {
    font-size: 13px;
    color: var(--ink-2);
  }

  .totals dd {
    margin: 2px 0 0;
    font-family: var(--display);
    font-size: 40px;
    font-weight: 700;
    line-height: 1;
  }

  .totals small {
    font-size: 20px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .sub {
    display: block;
    font-size: 12.5px;
    color: var(--ink-3);
    margin-top: 3px;
  }

  .state {
    padding: 20px 0;
  }

  .cats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .cat {
    display: block;
    padding: 16px 18px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: inherit;
    text-decoration: none;
  }

  .cat:hover {
    border-color: var(--ink-3);
  }

  .ch {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 13px;
  }

  .cn {
    font-family: var(--display);
    font-size: 30px;
    font-weight: 700;
    line-height: 1;
  }

  .rate {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
  }

  .track {
    flex: 1;
    height: 10px;
    background: var(--field-2);
    border-radius: 0 2px 2px 0;
    overflow: hidden;
  }

  .track i {
    display: block;
    height: 100%;
    background: var(--s1);
    border-radius: 0 4px 4px 0;
  }

  .rv {
    font-weight: 600;
    min-width: 40px;
    text-align: right;
  }

  .cs {
    font-size: 13px;
    margin: 4px 0 0;
  }

  .fast {
    display: grid;
    grid-template-columns: repeat(3, auto);
    justify-content: space-between;
    gap: 8px;
    margin: 14px 0 0;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  .fast dt {
    font-size: 12px;
    color: var(--ink-3);
  }

  .fast dd {
    margin: 2px 0 0;
    font-weight: 600;
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .fact {
    padding: 16px 18px;
    border-left: 4px solid var(--accent);
    background: var(--surface);
    border-radius: 0 6px 6px 0;
    display: flex;
    flex-direction: column;
  }

  .big {
    font-family: var(--display);
    font-size: 32px;
    font-weight: 700;
    line-height: 1.05;
    margin: 6px 0 6px;
  }

  .ft {
    font-size: 14px;
    color: var(--ink-2);
    margin: 0 0 10px;
    flex: 1;
  }

  .fact a {
    font-size: 14px;
  }

  .features {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .feat {
    display: flex;
    flex-direction: column;
    padding: 18px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: inherit;
    text-decoration: none;
  }

  .feat:hover {
    border-color: var(--accent-strong);
  }

  .feat h3 {
    margin: 12px 0 6px;
    font-size: 18px;
  }

  .feat p {
    margin: 0 0 12px;
    font-size: 14px;
    color: var(--ink-2);
    flex: 1;
  }

  .cta {
    font-weight: 600;
    font-size: 14px;
    color: var(--accent-ink);
  }

  .extras {
    margin: 20px 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px 24px;
    font-size: 14px;
    color: var(--ink-2);
  }

  .extras b {
    color: var(--ink);
  }

  .linkbtn {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: var(--accent-ink);
    text-decoration: underline;
    cursor: pointer;
  }

  @media (max-width: 900px) {
    .hero {
      grid-template-columns: 1fr;
      gap: 24px;
      align-items: start;
    }
    .totals {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .cats,
    .features {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .extras {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 640px) {
    .hero {
      padding-top: 22px;
    }
    .totals {
      grid-template-columns: 1fr 1fr;
      padding: 16px;
      gap: 14px 16px;
    }
    .totals div:first-child {
      grid-column: 1 / -1;
    }
    .totals dd {
      font-size: 32px;
    }
    .search .field {
      flex: 1 1 100%;
    }
    .search .input {
      width: 100%;
      height: 44px;
    }
    .search .btn {
      flex: 1;
    }
    .features,
    .facts {
      grid-template-columns: 1fr;
    }
    /* Two compact category cards per row. */
    .cats {
      gap: 8px;
    }
    .cat {
      padding: 12px;
    }
    .ch {
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .cn {
      font-size: 26px;
    }
    .rate {
      margin-top: 10px;
      gap: 6px;
    }
    .cs {
      font-size: 12px;
    }
    .fast {
      grid-template-columns: 1fr;
      gap: 2px;
      margin-top: 10px;
      padding-top: 8px;
    }
    .fast div {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
    .fast dd {
      margin: 0;
    }
    /* Feature cards become rows: icon beside the text, the whole row is the link. */
    .feat {
      display: grid;
      grid-template-columns: 32px 1fr;
      column-gap: 12px;
      padding: 14px;
    }
    .feat svg {
      grid-row: span 2;
    }
    .feat h3 {
      margin: 4px 0 4px;
      font-size: 16px;
    }
    .feat p {
      margin: 0;
      font-size: 13.5px;
    }
    .cta {
      display: none;
    }
    .mine {
      white-space: normal;
      text-align: left;
    }
  }
</style>
