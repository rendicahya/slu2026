<script lang="ts">
  import { fold, type Race, type Sex } from '../lib/race';
  import { href } from '../lib/router.svelte';
  import { dur, pct, num, km, SEX_LABEL, STATUS_LABEL } from '../lib/format';
  import { summary, finishBins, chipTime } from '../lib/stats';
  import Histogram from '../components/Histogram.svelte';

  let { race }: { race: Race } = $props();

  const s = $derived(summary(race));
  const hist = $derived(finishBins(race));
  const starters = $derived(s.starters.m + s.starters.f);
  const finishers = $derived(s.finishers.m + s.finishers.f);

  let sex = $state<Sex | ''>('');
  let page = $state(0);
  const PER = 50;
  let q = $state('');
  $effect(() => {
    void race;
    void sex;
    void q;
    page = 0;
  });
  // Position stays the overall (or per-sex) rank when the list is narrowed by name.
  const list = $derived.by(() => {
    const ranked = race.finishers.filter((r) => !sex || r.sex === sex).map((r, i) => ({ r, pos: i + 1 }));
    const words = fold(q).split(' ').filter(Boolean);
    if (!words.length) return ranked;
    return ranked.filter(({ r }) => words.every((w) => r.key.includes(w) || r.bib.startsWith(w)));
  });
  const pages = $derived(Math.ceil(list.length / PER));
  const shown = $derived(list.slice(page * PER, page * PER + PER));
  const dnf = $derived(race.runners.filter((r) => r.status !== 'F'));
</script>

<section class="intro">
  <h1>Ringkasan {race.cat}</h1>
  <p class="lede">Gambaran seluruh peserta yang start: siapa finish, kapan, dan di mana yang lain berhenti.</p>
</section>

<div class="grid-stats">
  <div>
    <span class="label">Start</span>
    <div class="v num">{num(starters)}</div>
    <div class="s">{num(s.starters.m)} pria · {num(s.starters.f)} wanita</div>
  </div>
  <div>
    <span class="label">Finish resmi</span>
    <div class="v num">{pct(finishers / starters, 1)}</div>
    <div class="s">
      pria {pct(s.finishers.m / s.starters.m)} · wanita {s.starters.f ? pct(s.finishers.f / s.starters.f) : '–'}
    </div>
  </div>
  <div>
    <span class="label">Tercepat</span>
    <div class="v num">{dur(s.fastest.m)}</div>
    <div class="s">wanita {dur(Number.isNaN(s.fastest.f) ? null : s.fastest.f)}</div>
  </div>
  <div>
    <span class="label">Median finisher</span>
    <div class="v num">{dur(s.median.m, false)}</div>
    <div class="s">pria · wanita {Number.isNaN(s.median.f) ? '–' : dur(s.median.f, false)}</div>
  </div>
</div>

<section class="section">
  <header>
    <div>
      <h2>Sebaran waktu finish</h2>
      <p class="lede">Setiap batang mewakili {hist.step < 3600 ? `${hist.step / 60} menit` : `${hist.step / 3600} jam`}. Arahkan kursor untuk melihat jumlahnya.</p>
    </div>
  </header>
  <Histogram
    bins={hist.bins.map((b) => ({ x0: b.x0, x1: b.x1, values: [b.m, b.f] }))}
    series={[
      { name: 'Pria', color: 'var(--s1)' },
      { name: 'Wanita', color: 'var(--s2)' },
    ]}
    markers={race.cot
      ? race.cot.m === race.cot.f
        ? [{ x: race.cot.m, label: 'COT', dashed: true }]
        : [
            { x: race.cot.m, label: 'COT pria', dashed: true },
            { x: race.cot.f, label: 'COT wanita', dashed: true },
          ]
      : []}
    fmt={(x) => dur(x, false)}
    tip={(b) => `${dur(b.x0, false)}–${dur(b.x1, false)} · ${b.values[0]} pria, ${b.values[1]} wanita`}
    caption="Histogram waktu finish {race.cat} per jenis kelamin" />
</section>

<section class="section">
  <header>
    <div>
      <h2>Bertahan di lomba</h2>
      <p class="lede">
        Jumlah pelari yang mencapai setiap checkpoint, dan berapa yang berhenti di sana (checkpoint terakhir yang
        mencatat mereka).
      </p>
    </div>
  </header>
  <div class="scroll-x">
    <table class="data attr">
      <thead>
        <tr>
          <th>Checkpoint</th>
          <th class="r">Mencapai</th>
          <th class="bar"></th>
          <th class="r">Berhenti di sini</th>
        </tr>
      </thead>
      <tbody>
        {#each race.gates as g, i (i)}
          <tr>
            <td><span class="cp">{g.name}</span> <span class="cp-km">{km(g.km)}</span></td>
            <td class="r">{num(s.reached[i])}</td>
            <td class="bar"><div class="barcell">
              <span class="track"><i style:width="{(s.reached[i] / starters) * 100}%"></i></span>
              <span class="muted">{pct(s.reached[i] / starters)}</span>
            </div></td>
            <td class="r">
              {#if s.stopped[i]}
                {num(s.stopped[i])}{i === race.fin ? ' (lewat COT)' : ''}
              {:else}<span class="faint">–</span>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    {num(dnf.length)} pelari tidak finish resmi:
    {Object.entries(
      dnf.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {}),
    )
      .map(([k, v]) => `${num(v)} ${k === 'D' ? 'DNF' : STATUS_LABEL[k].toLowerCase().replace('cot', 'COT')}`)
      .join(', ')}. Pada baris Finish, “mencapai” hanya menghitung finisher resmi. Siapa yang berhenti karena sudah
    tertinggal dan seberapa tipis jarak finisher ke COT ada di halaman <a href={href('analisis', race.cat)}>Analisis</a>.
  </p>
</section>

<section class="section">
  <header>
    <div>
      <h2>Klasemen finisher</h2>
      <p class="lede">Urut menurut gun time. Klik nama untuk membuka rapornya.</p>
    </div>
    <div class="filters">
      <input class="input" type="search" placeholder="Cari nama atau BIB" aria-label="Cari nama atau BIB" bind:value={q} />
      <div class="seg" role="group" aria-label="Filter jenis kelamin">
        <button type="button" aria-pressed={sex === ''} onclick={() => (sex = '')}>Semua</button>
        <button type="button" aria-pressed={sex === 'm'} onclick={() => (sex = 'm')}>Pria</button>
        <button type="button" aria-pressed={sex === 'f'} onclick={() => (sex = 'f')}>Wanita</button>
      </div>
    </div>
  </header>
  <div class="scroll-x">
    <table class="data">
      <thead>
        <tr>
          <th class="r">#</th>
          <th>Nama</th>
          <th class="r wide">BIB</th>
          <th class="wide"></th>
          <th class="r">Gun time</th>
          <th class="r">Chip time</th>
        </tr>
      </thead>
      <tbody>
        {#each shown as { r, pos } (r.bib)}
          <tr>
            <td class="r faint">{pos}</td>
            <td class="nm">
              <a href={href('rapor', race.cat, r.bib)}>{r.name}</a>
              <span class="narrow">BIB {r.bib} · {SEX_LABEL[r.sex]}</span>
            </td>
            <td class="r muted wide">{r.bib}</td>
            <td class="muted wide">{SEX_LABEL[r.sex]}</td>
            <td class="r">{dur(r.t[race.fin])}</td>
            <td class="r muted">{dur(chipTime(race, r))}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if !list.length}
    <p class="muted empty">Tidak ada finisher yang cocok dengan “{q}”.</p>
  {/if}
  {#if pages > 1}
    <div class="pager">
      <button class="btn ghost" type="button" disabled={page === 0} onclick={() => page--}>Sebelumnya</button>
      <span class="muted">Halaman {page + 1} dari {pages}</span>
      <button class="btn ghost" type="button" disabled={page >= pages - 1} onclick={() => page++}>Berikutnya</button>
    </div>
  {/if}
</section>

<style>
  .intro {
    padding: 18px 0 24px;
  }

  .attr .bar {
    width: 45%;
  }

  .barcell {
    display: flex;
    align-items: center;
    gap: 10px;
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
    border-radius: 0 2px 2px 0;
  }

  .barcell .muted {
    width: 48px;
    text-align: right;
    font-size: 13px;
  }

  .note {
    margin-top: 12px;
  }

  .pager {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 16px;
  }

  .pager span {
    white-space: nowrap;
  }

  .filters {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
  }

  .filters .input {
    width: 220px;
    height: 34px;
  }

  .nm {
    min-width: 180px;
  }

  .narrow {
    display: none;
  }

  .empty {
    padding: 16px 0;
  }

  @media (max-width: 640px) {
    .filters,
    .filters .input {
      width: 100%;
    }
    .filters .input {
      height: 44px;
    }
    .nm {
      min-width: 0;
    }
    .wide {
      display: none;
    }
    .narrow {
      display: block;
      font-size: 12px;
      color: var(--ink-3);
    }
    .barcell {
      min-width: 150px;
    }
    .pager {
      justify-content: space-between;
      gap: 8px;
    }
    .pager .btn {
      padding: 0 12px;
    }
  }
</style>
