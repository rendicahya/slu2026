<script lang="ts">
  import { CATEGORIES, loadRace, type Race } from './lib/race';
  import { router, href, type Page } from './lib/router.svelte';
  import { gunLabel } from './lib/format';
  import Report from './pages/Report.svelte';
  import Predict from './pages/Predict.svelte';
  import Planner from './pages/Planner.svelte';
  import Overview from './pages/Overview.svelte';
  import About from './pages/About.svelte';

  const NAV: { page: Page; label: string }[] = [
    { page: 'rapor', label: 'Rapor pelari' },
    { page: 'prediksi', label: 'Prediksi' },
    { page: 'rencana', label: 'Rencana split' },
    { page: 'lomba', label: 'Ringkasan lomba' },
    { page: 'data', label: 'Tentang data' },
  ];

  const route = $derived(router.route);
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

  const ready = $derived(race !== null && race.cat === route.cat);
</script>

<header class="top">
  <div class="wrap bar">
    <a class="brand" href={href('rapor', route.cat)}>
      <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
        <path d="M2 26 L12 9 L17 17 L21 12 L30 26 Z" fill="currentColor" />
      </svg>
      <span><b>Lawu Splits</b>&nbsp;<span class="faint">· SLU 2026</span></span>
    </a>
    <div class="cats" role="group" aria-label="Kategori">
      <span class="label">Kategori</span>
      <div class="seg">
        {#each CATEGORIES as c (c)}
          <button
            type="button"
            aria-pressed={route.cat === c}
            onclick={() => router.go(route.page, c, null)}>{c}</button>
        {/each}
      </div>
    </div>
  </div>
  <nav class="wrap tabs" aria-label="Halaman">
    {#each NAV as n (n.page)}
      <a href={href(n.page, route.cat)} aria-current={route.page === n.page ? 'page' : undefined}>{n.label}</a>
    {/each}
  </nav>
</header>

<main class="wrap">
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
    {:else if route.page === 'prediksi'}
      <Predict {race} />
    {:else if route.page === 'rencana'}
      <Planner {race} />
    {:else if route.page === 'lomba'}
      <Overview {race} />
    {:else}
      <About {race} />
    {/if}
  {/if}
</main>

<footer class="wrap foot">
  <p>
    Proyek independen, tidak berafiliasi dengan penyelenggara Siksorogo Lawu Ultra. Data diambil dari hasil
    live timing publik; hasil resmi tetap mengacu pada penyelenggara.
  </p>
</footer>

<style>
  .top {
    background: var(--surface);
    border-bottom: 1px solid var(--line);
    position: sticky;
    top: 0;
    z-index: 10;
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

  .brand b {
    font-weight: 600;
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
    color: var(--ink);
    border-bottom-color: var(--ink);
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
    border-top: 1px solid var(--line);
    font-size: 13px;
    color: var(--ink-3);
  }

  @media (max-width: 640px) {
    .cats .label {
      display: none;
    }
    .cats .seg button {
      padding: 6px 9px;
    }
  }

  @media print {
    .top,
    .foot,
    .meta {
      display: none;
    }
  }
</style>
