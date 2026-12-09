<script lang="ts">
  import { CATEGORIES, loadRace, type Category, type Race } from './lib/race';
  import { router, href, type Page } from './lib/router.svelte';
  import { gunLabel } from './lib/format';
  import { theme } from './lib/theme.svelte';
  import { me, shortName } from './lib/me.svelte';
  import { install } from './lib/install.svelte';
  import Report from './pages/Report.svelte';
  import Replay from './pages/Replay.svelte';
  import Group from './pages/Group.svelte';
  import Predict from './pages/Predict.svelte';
  import Planner from './pages/Planner.svelte';
  import Overview from './pages/Overview.svelte';
  import Analysis from './pages/Analysis.svelte';
  import About from './pages/About.svelte';
  import Home from './pages/Home.svelte';

  // Five sections; the ones holding several pages show them as sub-tabs under the header.
  const NAV: { label: string; pages: { page: Page; label: string }[] }[] = [
    { label: 'Beranda', pages: [{ page: 'beranda', label: 'Beranda' }] },
    {
      label: 'Rapor',
      pages: [
        { page: 'rapor', label: 'Rapor pelari' },
        { page: 'grup', label: 'Bandingkan grup' },
      ],
    },
    { label: 'Replay', pages: [{ page: 'replay', label: 'Replay lomba' }] },
    {
      label: 'Rencana',
      pages: [
        { page: 'rencana', label: 'Rencana split' },
        { page: 'prediksi', label: 'Prediksi finish' },
      ],
    },
    {
      label: 'Statistik',
      pages: [
        { page: 'lomba', label: 'Ringkasan' },
        { page: 'analisis', label: 'Analisis' },
        { page: 'data', label: 'Tentang data' },
      ],
    },
  ];

  const route = $derived(router.route);
  const section = $derived(NAV.find((n) => n.pages.some((p) => p.page === route.page)) ?? NAV[0]);
  const home = $derived(route.page === 'beranda');

  // The last runner opened in a report, per category, so leaving the report and coming back
  // (or switching category and back) shows the same runner instead of an empty search.
  let seen = $state<Partial<Record<Category, string>>>({});
  let seenCat = $state<Category | null>(null);
  $effect(() => {
    const { page, cat, bib } = route;
    if (page === 'rapor' && bib) {
      seen[cat] = bib;
      seenCat = cat;
    }
  });
  const runnerIn = (cat: Category): string | null => seen[cat] ?? me.bibIn(cat);

  // Moving between a report and the group view keeps the runner(s) in view.
  function subHref(p: Page): string {
    const bibs = route.bib?.split(',').filter(Boolean) ?? [];
    if (p === 'grup' && route.page === 'rapor') return href(p, route.cat, bibs[0] ?? runnerIn(route.cat));
    if (p === 'rapor' && route.page === 'grup') return href(p, route.cat, bibs[0] ?? runnerIn(route.cat));
    if (p === 'rapor') return href(p, route.cat, runnerIn(route.cat));
    return href(p, route.cat);
  }

  function topHref(n: (typeof NAV)[number]): string {
    const p = n.pages[0].page;
    // From home (no category chosen) the tabs open the category last looked at, else the visitor's own.
    const cat = home ? (seenCat ?? me.current?.cat ?? route.cat) : route.cat;
    // Report and replay open the runner last shown in this category (else the visitor's own).
    return href(p, cat, p === 'rapor' || p === 'replay' ? runnerIn(cat) : null);
  }

  // Switching category on the report page reopens the runner last shown there.
  function pickCat(c: Category) {
    router.go(route.page, c, route.page === 'rapor' ? runnerIn(c) : null);
  }
  // Raw: the race is immutable and identity comparisons between runners must hold.
  let race = $state.raw<Race | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    const cat = route.cat;
    error = null;
    loadRace(cat)
      .then((r) => {
        if (router.route.cat === cat) race = r;
      })
      .catch((e: Error) => (error = e.message));
  });

  // On phones the header has no room for the install button: a bar under it, until dismissed.
  const INST_KEY = 'lawu-splits-install-bar';
  let instHidden = $state(false);
  try {
    instHidden = localStorage.getItem(INST_KEY) === 'hidden';
  } catch {
    /* storage blocked: show the bar */
  }
  function hideInst() {
    instHidden = true;
    try {
      localStorage.setItem(INST_KEY, 'hidden');
    } catch {
      /* this visit only */
    }
  }

  const ready = $derived(race !== null && race.cat === route.cat);

  // Keep the current tab in view when the tab row scrolls (phones).
  let tabs = $state<HTMLElement>();
  $effect(() => {
    void route.page;
    const a = tabs?.querySelector<HTMLElement>('[aria-current="page"]');
    if (a && tabs && tabs.scrollWidth > tabs.clientWidth) {
      const x = a.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft;
      tabs.scrollTo({ left: Math.max(0, x - tabs.clientWidth / 2 + a.offsetWidth / 2) });
    }
  });
</script>

<header class="top">
  <div class="wrap bar">
    <a class="brand" href={href('beranda', route.cat)} aria-label="Lawu Splits, beranda">
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="var(--accent)" />
        <path d="M4 25 L13 10 L17.5 17 L20.5 13 L28 25 Z" fill="var(--on-accent)" />
      </svg>
      <span class="word"><b>Lawu Splits</b><span class="yr">SLU 2026</span></span>
    </a>
    <div class="cats" class:hidden={home} role="group" aria-label="Kategori">
      <span class="label">Kategori</span>
      <div class="seg">
        {#each CATEGORIES as c (c)}
          <button
            type="button"
            aria-pressed={route.cat === c}
            onclick={() => pickCat(c)}>{c}</button>
        {/each}
      </div>
    </div>
    <div class="tools">
    {#if install.canPrompt}
      <button class="theme instbtn" type="button" onclick={() => install.install()} aria-label="Pasang aplikasi" title="Pasang aplikasi, bisa dibuka tanpa sinyal">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path d="M10 2.5v10M6 8.8l4 4 4-4M3.5 14.5v2h13v-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    {/if}
    {#if me.current}
      <a
        class="mine"
        href={href('rapor', me.current.cat, me.current.bib)}
        title="Rapormu: {me.current.name}, {me.current.cat}"
        aria-current={route.page === 'rapor' && route.cat === me.current.cat && route.bib === me.current.bib ? 'page' : undefined}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"
          ><circle cx="10" cy="6.5" r="3.5" fill="currentColor" /><path d="M3 18c.6-4 3.4-6 7-6s6.4 2 7 6Z" fill="currentColor" /></svg>
        <span class="sr-only">Rapor saya: </span><span class="mn">{shortName(me.current.name)}</span>
      </a>
    {/if}
    <button
      class="theme"
      type="button"
      onclick={() => theme.toggle()}
      aria-label={theme.current === 'dark' ? 'Ganti ke tampilan terang' : 'Ganti ke tampilan gelap'}
      title={theme.current === 'dark' ? 'Tampilan terang' : 'Tampilan gelap'}>
      {#if theme.current === 'dark'}
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path
            d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round" />
        </svg>
      {:else}
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round" />
        </svg>
      {/if}
    </button>
    </div>
  </div>
  <nav class="wrap tabs" aria-label="Halaman" bind:this={tabs}>
    {#each NAV as n (n.label)}
      <a href={topHref(n)} aria-current={section === n ? 'page' : undefined}>{n.label}</a>
    {/each}
  </nav>
</header>

{#if install.canPrompt && !instHidden}
  <div class="instbar no-print">
    <div class="wrap">
      <span>Pasang Lawu Splits di layar utama, bisa dibuka tanpa sinyal.</span>
      <button class="btn" type="button" onclick={() => install.install()}>Pasang</button>
      <button class="x" type="button" aria-label="Tutup" onclick={hideInst}>×</button>
    </div>
  </div>
{/if}

{#if !install.online}
  <div class="offline" role="status">
    <div class="wrap">
      <b>Sedang offline.</b> Rapor, replay, dan rencana split tetap bisa dibuka{install.offlineReady ? '' : ' bila situs sudah pernah dimuat'};
      peta dasar butuh sinyal.
    </div>
  </div>
{/if}

<main class="wrap">
  {#if home}
    <Home />
  {:else}
  {#if section.pages.length > 1}
    <nav class="subnav no-print" aria-label="{section.label}">
      {#each section.pages as p (p.page)}
        <a href={subHref(p.page)} aria-current={route.page === p.page ? 'page' : undefined}>{p.label}</a>
      {/each}
    </nav>
  {/if}
  {#if error}
    <p class="state">{error}. Coba muat ulang halaman.</p>
  {:else if !ready || !race}
    <p class="state muted">Memuat data {route.cat}…</p>
  {:else}
    <p class="meta faint">
      {race.cat} · start {gunLabel(race.gun)}
    </p>
    {#if route.page === 'rapor'}
      <Report {race} bib={route.bib} />
    {:else if route.page === 'replay'}
      <Replay {race} bib={route.bib} />
    {:else if route.page === 'grup'}
      <Group {race} bib={route.bib} />
    {:else if route.page === 'prediksi'}
      <Predict {race} />
    {:else if route.page === 'rencana'}
      <Planner {race} slug={route.bib} />
    {:else if route.page === 'lomba'}
      <Overview {race} />
    {:else if route.page === 'analisis'}
      <Analysis {race} />
    {:else}
      <About {race} />
    {/if}
  {/if}
  {/if}
</main>

<footer class="wrap foot">
  <p>
    Proyek independen, tidak berafiliasi dengan penyelenggara Siksorogo Lawu Ultra. Data diambil dari hasil
    live timing publik; hasil resmi tetap mengacu pada penyelenggara.
  </p>
  {#if install.installed || install.canPrompt || install.ios || install.offlineReady}
  <p class="app no-print">
    {#if install.installed}
      Terpasang sebagai aplikasi di perangkat ini dan bisa dibuka tanpa sinyal.
    {:else if install.canPrompt}
      <button class="btn ghost" type="button" onclick={() => install.install()}>Pasang aplikasi</button>
      Bisa dibuka dari layar utama, juga di gunung tanpa sinyal.
    {:else if install.ios}
      Pasang di iPhone: buka di Safari, tekan <b>Bagikan</b>, lalu <b>Tambah ke Layar Utama</b>. Setelah itu bisa dibuka
      tanpa sinyal.
    {:else if install.offlineReady}
      Situs ini tersimpan di perangkat dan tetap bisa dibuka tanpa sinyal.
    {/if}
  </p>
  {/if}
</footer>

<style>
  .top {
    background: var(--mast);
    color: var(--mast-ink);
    border-bottom: 4px solid var(--accent);
    position: sticky;
    top: 0;
    z-index: 10;
    /* Controls in the masthead read the masthead's inks */
    --ink: var(--mast-ink);
    --ink-2: var(--mast-ink-2);
    --ink-3: #77736a;
    --line: var(--mast-line);
    --line-2: var(--mast-line);
    --surface: var(--mast-2);
    --focus: var(--accent);
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-top: 14px;
    padding-bottom: 10px;
    flex-wrap: wrap;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    font-size: 16px;
  }

  .brand svg {
    flex: none;
  }

  .word {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-family: var(--display);
    text-transform: uppercase;
    line-height: 1;
  }

  .word b {
    font-size: 24px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .yr {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: var(--accent);
  }

  .cats {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .tabs {
    display: flex;
    gap: 22px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs a {
    padding: 8px 0 10px;
    text-decoration: none;
    color: var(--ink-2);
    font-weight: 500;
    white-space: nowrap;
    border-bottom: 2px solid transparent;
  }

  .tabs a:hover {
    color: var(--ink);
  }

  .tabs a[aria-current='page'] {
    color: var(--accent);
    border-bottom-color: var(--accent);
  }

  .tabs a {
    border-bottom-width: 3px;
  }

  .meta {
    font-size: 13px;
    padding: 18px 0 0;
  }

  .state {
    padding: 60px 0;
  }

  .foot {
    padding-top: 28px;
    padding-bottom: 40px;
    margin-top: 32px;
    border-top: 4px solid var(--accent);
    font-size: 13px;
    color: var(--ink-3);
  }

  .cats {
    margin-left: auto;
  }

  .app {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    color: var(--ink-2);
  }


  .instbar {
    display: none;
    background: var(--field-2);
    border-bottom: 1px solid var(--line);
    font-size: 13.5px;
    padding: 8px 0;
  }

  .instbar .wrap {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .instbar span {
    flex: 1;
  }

  .instbar .btn {
    min-height: 36px;
  }

  .x {
    border: 0;
    background: none;
    color: var(--ink-2);
    font-size: 22px;
    width: 36px;
    height: 36px;
    cursor: pointer;
  }

  .offline {
    background: var(--field-2);
    border-bottom: 1px solid var(--line);
    font-size: 13.5px;
    padding: 8px 0;
    color: var(--ink-2);
  }

  .offline b {
    color: var(--ink);
  }

  .theme {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid var(--line-2);
    border-radius: 4px;
    background: var(--surface);
    color: var(--ink-2);
    cursor: pointer;
  }

  .theme:hover {
    color: var(--accent);
    border-color: var(--ink-3);
  }

  .tools {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mine {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px 0 10px;
    border: 1px solid var(--line-2);
    border-radius: 17px;
    background: var(--surface);
    color: var(--ink);
    font-weight: 500;
    font-size: 14px;
    text-decoration: none;
    white-space: nowrap;
  }

  .mine svg {
    color: var(--accent);
    flex: none;
  }

  .mn {
    max-width: 16ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mine:hover,
  .mine[aria-current='page'] {
    border-color: var(--accent);
  }

  .cats.hidden {
    visibility: hidden;
  }

  .subnav {
    display: flex;
    gap: 6px;
    padding-top: 16px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .subnav a {
    padding: 6px 14px;
    border: 1px solid var(--line-2);
    border-radius: 17px;
    color: var(--ink-2);
    font-size: 14px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
  }

  .subnav a:hover {
    color: var(--ink);
    border-color: var(--ink-3);
  }

  .subnav a[aria-current='page'] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--bg);
  }

  .subnav + .meta {
    padding-top: 12px;
  }

  @media (max-width: 640px) {
    /* On phones the header scrolls away: a sticky 140px bar would eat a fifth of the screen. */
    .top {
      position: static;
    }
    .bar {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 10px 12px;
      padding-top: 12px;
    }
    .brand {
      grid-column: 1;
      grid-row: 1;
    }
    .tools {
      grid-column: 2;
      grid-row: 1;
    }
    /* The category picker gets its own full-width row; none on the home page. */
    .cats {
      grid-column: 1 / -1;
      grid-row: 2;
      margin-left: 0;
    }
    .cats.hidden {
      display: none;
    }
    .theme {
      width: 40px;
      height: 40px;
    }
    .mine {
      height: 40px;
      border-radius: 20px;
    }
    .mn {
      max-width: 11ch;
    }
  }

  @media (max-width: 420px) {
    .instbtn {
      display: none;
    }
    .instbar {
      display: block;
    }
    /* Icon only, so the wordmark keeps one line. */
    .mine {
      width: 40px;
      padding: 0;
      justify-content: center;
    }
    .mine svg {
      width: 18px;
      height: 18px;
    }
    .mn {
      display: none;
    }
    .cats .label {
      display: none;
    }
    .cats .seg {
      display: flex;
      width: 100%;
    }
    .cats .seg button {
      flex: 1;
      padding: 0;
      height: 40px;
    }
    /* Five tabs share the phone's width evenly. */
    .tabs {
      gap: 0;
      justify-content: space-between;
    }
    .tabs a {
      padding: 10px 0 11px;
      font-size: 14.5px;
    }
    .subnav a {
      padding: 9px 14px;
    }
  }

  @media print {
    .theme,
    .top,
    .foot,
    .meta {
      display: none;
    }
  }
</style>
