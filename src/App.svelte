<script lang="ts">
  import { CATEGORIES, loadRace, type Race } from './lib/race';
  import { router, href, type Page } from './lib/router.svelte';
  import { gunLabel } from './lib/format';
  import { theme } from './lib/theme.svelte';
  import Report from './pages/Report.svelte';
  import Predict from './pages/Predict.svelte';
  import Planner from './pages/Planner.svelte';
  import Overview from './pages/Overview.svelte';
  import About from './pages/About.svelte';

  const NAV: { page: Page; label: string; short: string }[] = [
    { page: 'rapor', label: 'Rapor pelari', short: 'Rapor' },
    { page: 'prediksi', label: 'Prediksi', short: 'Prediksi' },
    { page: 'rencana', label: 'Rencana split', short: 'Rencana' },
    { page: 'lomba', label: 'Ringkasan lomba', short: 'Ringkasan' },
    { page: 'data', label: 'Tentang data', short: 'Data' },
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
  <nav class="wrap tabs" aria-label="Halaman">
    {#each NAV as n (n.page)}
      <a href={href(n.page, route.cat)} aria-current={route.page === n.page ? 'page' : undefined}
        ><span class="long">{n.label}</span><span class="short">{n.short}</span></a>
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

  .cats {
    margin-left: auto;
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
    color: var(--ink);
    border-color: var(--ink-3);
  }

  .short {
    display: none;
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
    .theme {
      grid-column: 2;
      grid-row: 1;
      width: 40px;
      height: 40px;
    }
    .cats {
      grid-column: 1 / -1;
      grid-row: 2;
      margin-left: 0;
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
    .tabs {
      gap: 0;
      justify-content: space-between;
    }
    .tabs a {
      padding: 10px 0 11px;
      font-size: 14.5px;
    }
    .long {
      display: none;
    }
    .short {
      display: inline;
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
