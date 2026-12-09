<script lang="ts">
  import { CATEGORIES, loadRace, findRunners, type Category, type Race, type Runner } from '../lib/race';
  import { router, href, planSlug } from '../lib/router.svelte';
  import { dur, clock, delta, pct, num, km, STATUS_LABEL, SEX_LABEL, multiDay } from '../lib/format';
  import {
    officialRank,
    chipTime,
    gateRank,
    segments,
    companions,
    predict,
    lastGate,
    finishBins,
    TOGETHER_TOL,
    type Segment,
  } from '../lib/stats';
  import RankChart from '../components/RankChart.svelte';
  import Histogram from '../components/Histogram.svelte';
  import RouteMap from '../components/RouteMap.svelte';
  import PassChart from '../components/PassChart.svelte';
  import ElevationChart from '../components/ElevationChart.svelte';
  import { passes, segmentBoards, segmentPlaces, pacing, rivals, twin, climber, PACE_LABEL } from '../lib/insights';
  import { loadRoute, segmentShape, type Route } from '../lib/route';
  import { drawCard, toBlob, type CardData, type CardFormat } from '../lib/card';
  import { me } from '../lib/me.svelte';
  import { install } from '../lib/install.svelte';
  import VideoDialog from '../components/VideoDialog.svelte';
  import { badges, BADGE_RULES } from '../lib/badges';

  let { race, bib }: { race: Race; bib: string | null } = $props();

  let query = $state('');
  let compareQuery = $state('');
  let compareBib = $state<string | null>(null);
  let elsewhere = $state<Category[] | null>(null);
  let copied = $state(false);

  $effect(() => {
    query = bib ?? '';
    compareBib = null;
    compareQuery = '';
  });

  const runner = $derived(bib ? (race.byBib.get(bib) ?? null) : null);
  const other = $derived(compareBib ? (race.byBib.get(compareBib) ?? null) : null);

  // When a BIB is not in this category, look for it in the others.
  $effect(() => {
    elsewhere = null;
    const b = bib;
    if (!b || runner) return;
    Promise.all(CATEGORIES.filter((c) => c !== race.cat).map((c) => loadRace(c).catch(() => null))).then((rs) => {
      if (b === bib) elsewhere = rs.filter((r): r is Race => !!r && r.byBib.has(b)).map((r) => r.cat);
    });
  });

  // Name search runs over every category; the other files load on the first keystroke.
  let others = $state.raw<Race[] | null>(null);
  let open = $state(false);
  let active = $state(0);
  const isBib = (q: string) => /^\d+$/.test(q);

  $effect(() => {
    if (open && query.trim().length >= 2 && others === null) {
      others = [];
      Promise.all(CATEGORIES.map((c) => loadRace(c).catch(() => null))).then(
        (rs) => (others = rs.filter((r): r is Race => !!r)),
      );
    }
  });

  const suggestions = $derived.by(() => {
    const q = query.trim();
    if (q.length < 2 || q === bib) return [];
    const races = [race, ...(others ?? []).filter((r) => r.cat !== race.cat)];
    const out: { cat: Category; r: Runner }[] = [];
    for (const rc of races) {
      for (const r of findRunners(rc, q, rc === race ? 8 : 4)) out.push({ cat: rc.cat, r });
    }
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
    open = false;
    if (isBib(q)) router.go('rapor', race.cat, q.replace(/^0+(?=\d)/, ''));
    else if (suggestions[active]) pick(suggestions[active]);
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
    } else if (e.key === 'Enter' && open && !isBib(query.trim())) {
      e.preventDefault();
      pick(suggestions[active]);
    }
  }

  function random() {
    const pool = race.finishers;
    const r = pool[Math.floor(Math.random() * pool.length)];
    router.go('rapor', race.cat, r.bib);
  }

  function submitCompare(e: SubmitEvent) {
    e.preventDefault();
    compareBib = compareQuery.trim() || null;
  }

  async function copyLink() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  const multi = $derived(multiDay(race.gun, race.gateTimes[race.fin].at(-1) ?? 0));
  const clk = (s: number | null) => clock(race.gun, s, multi);

  function ranksOf(r: Runner): (number | null)[] {
    return r.t.map((x, i) => (x === null ? null : gateRank(race, i, x).rank));
  }

  const segs = $derived(runner ? segments(race, runner) : []);
  const segByEnd = $derived(new Map(segs.map((s) => [s.to, s])));
  const ranks = $derived(runner ? ranksOf(runner) : []);
  const rank = $derived(runner ? officialRank(race, runner) : null);
  const chip = $derived(runner ? chipTime(race, runner) : null);
  const mates = $derived(runner ? companions(race, runner) : []);
  const pass = $derived(runner ? passes(race, runner) : []);
  const boards = $derived(segmentBoards(race));
  const places = $derived(runner ? segmentPlaces(boards, runner) : []);
  const pace = $derived(pacing(race));
  const myPace = $derived(runner ? (pace.byBib.get(runner.bib) ?? null) : null);
  const rivalList = $derived(runner ? rivals(race, runner) : []);
  const twinOf = $derived(runner ? twin(race, runner) : null);

  // The course profile, for the climbing/descending comparison.
  let route = $state.raw<Route | null>(null);
  $effect(() => {
    const cat = race.cat;
    route = null;
    loadRoute(cat)
      .then((r) => {
        if (race.cat === cat) route = r;
      })
      .catch(() => {});
  });
  const shape = (a: number, b: number) => segmentShape(route as Route, a, b);
  const climb = $derived(route ? climber(segs, shape) : null);
  const myBadges = $derived(runner ? badges({ race, runner, segs, places, ranks, climb, pace: myPace }) : []);
  const CLIMB_LABEL = { climber: 'Pendaki', descender: 'Penurun', balanced: 'Seimbang' } as const;
  const CLIMB_DESC = {
    climber: 'lebih kuat di tanjakan daripada di turunan',
    descender: 'lebih kuat di turunan daripada di tanjakan',
    balanced: 'sama kuatnya di tanjakan dan turunan',
  } as const;

  /** "4 mnt", "1 j 05 mnt" */
  const gapText = (s: number) => delta(Math.abs(s)).slice(1);

  function rivalText(x: (typeof rivalList)[number], html: boolean): string {
    const b = (s: string) => (html ? `<b>${s}</b>` : s);
    const where = x.last === race.fin ? 'di finish' : `di ${race.gates[x.last].name}`;
    const end =
      Math.abs(x.gap) < 30
        ? `${where} kalian hampir bersamaan`
        : x.gap > 0
          ? `${where} kamu ${gapText(x.gap)} di depannya`
          : `${where} dia ${gapText(x.gap)} di depanmu`;
    return `Rival: ${b(x.runner.name)}. Kalian bertukar posisi ${x.swaps} kali; ${end}.`;
  }

  function climbText(html: boolean): string | null {
    if (!climb?.type || climb.up === null || climb.down === null) return null;
    const b = (s: string) => (html ? `<b>${s}</b>` : s);
    return `Karakter: ${b(CLIMB_LABEL[climb.type].toLowerCase())}, ${CLIMB_DESC[climb.type]}. Di tanjakan lebih cepat dari ${pct(climb.up)} pelari setara, di turunan ${pct(climb.down)}.`;
  }

  const finishPct = $derived.by(() => {
    if (!runner || runner.status !== 'F') return null;
    const same = race.finishers.filter((r) => r.sex === runner.sex);
    const slower = same.length - same.indexOf(runner) - 1;
    return { all: (race.finishers.length - race.finishers.indexOf(runner) - 1) / Math.max(1, race.finishers.length - 1), sex: slower / Math.max(1, same.length - 1) };
  });

  const stop = $derived.by(() => {
    if (!runner || runner.status === 'F') return null;
    const g = lastGate(runner);
    if (g <= 0 || g >= race.fin) return { gate: g, outlook: null };
    return { gate: g, outlook: predict(race, g, runner.t[g] as number, runner.sex) };
  });

  // Plain-language highlights from the segment comparison.
  const highlights = $derived.by(() => {
    if (segs.length < 2) return [];
    const sorted = [...segs].sort((a, b) => b.beat - a.beat);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const out: string[] = [];
    out.push(
      `Segmen terkuat: <b>${segName(best)}</b>. Kamu lebih cepat dari ${pct(best.beat)} pelari yang tiba di ${race.gates[best.from].name} pada jam yang sama.`,
    );
    if (worst.beat < 0.5)
      out.push(
        `Segmen terberat: <b>${segName(worst)}</b>. Hanya lebih cepat dari ${pct(worst.beat)} pelari setara; mereka rata-rata ${delta(worst.time - worst.peerMedian).replace('+', '')} lebih cepat.`,
      );
    let gain = { d: 0, i: -1 };
    for (let i = 1; i < ranks.length; i++) {
      let j = i - 1;
      while (j >= 0 && ranks[j] === null) j--;
      if (j < 0 || ranks[i] === null) continue;
      const d = (ranks[j] as number) - (ranks[i] as number);
      if (d > gain.d) gain = { d, i };
    }
    if (gain.i > 0 && gain.d >= 3)
      out.push(`Lonjakan posisi terbesar menjelang <b>${race.gates[gain.i].name}</b>: naik ${num(gain.d)} posisi.`);
    const s0 = runner?.t[0];
    if (s0 != null && s0 > 45)
      out.push(
        `Kamu melewati garis start <b>${dur(s0)}</b> setelah gun start. Di klasemen resmi (gun time), waktu ini ikut terhitung.`,
      );
    for (const f of extras) if (!f.cardOnly) out.push(f.html);
    return out;
  });

  // Overtaking, segment places and pacing type, as HTML for the page and plain text for the card.
  const extras = $derived.by(() => {
    if (!runner) return [];
    // cardOnly: shown in its own section on the page, so only the card repeats it.
    const out: { html: string; card?: string; rank: number; cardOnly?: boolean }[] = [];
    const sexWord = SEX_LABEL[runner.sex].toLowerCase();
    const seg = (a: number, b: number) => `${race.gates[a].name} → ${race.gates[b].name}`;
    const wins = places.filter((p) => p.place === 1);
    if (wins.length > 1)
      out.push({
        html: `<b>${runner.sex === 'm' ? 'Raja' : 'Ratu'} segmen</b> di ${wins.length} ruas: tercepat di antara ${sexWord} di ${wins.map((w) => seg(w.from, w.from + 1)).join(', ')}.`,
        card: `${runner.sex === 'm' ? 'Raja' : 'Ratu'} segmen: tercepat di antara ${sexWord} di ${wins.length} dari ${race.fin} ruas.`,
        rank: 0,
      });
    else {
      const best = [...places].sort((a, b) => a.place - b.place)[0];
      if (best && best.place <= 10)
        out.push({
          html:
            best.place === 1
              ? `<b>${runner.sex === 'm' ? 'Raja' : 'Ratu'} segmen</b> ${seg(best.from, best.from + 1)}: tercepat di antara ${num(best.of)} ${sexWord}.`
              : `Tercepat ke-${best.place} dari ${num(best.of)} ${sexWord} di segmen <b>${seg(best.from, best.from + 1)}</b>.`,
          rank: 1,
        });
    }
    const most = [...pass].sort((a, b) => b.passed - a.passed)[0];
    if (most && most.passed >= 5)
      out.push({
        html: `Paling banyak menyalip di <b>${seg(most.from, most.to)}</b>: ${num(most.passed)} pelari, sementara ${num(most.passedBy)} menyalipmu.`,
        rank: 2,
      });
    if (rivalList[0]) out.push({ html: rivalText(rivalList[0], true), card: rivalText(rivalList[0], false), rank: 2.5, cardOnly: true });
    if (myPace)
      out.push({
        html: `Tipe pacing: <b>${PACE_LABEL[myPace.type].toLowerCase()}</b>. Paruh kedua (mulai ${race.gates[pace.mid].name}) butuh ${num(myPace.ratio, 2)}× waktu paruh pertama; finisher tipikal ${num(pace.ref, 2)}×.`,
        rank: 3,
      });
    const ct = climbText(true);
    if (ct) out.push({ html: ct, card: climbText(false) ?? undefined, rank: 4, cardOnly: true });
    return out.sort((a, b) => a.rank - b.rank);
  });

  // ---- Shareable card
  let cardOpen = $state(false);
  let cardUrl = $state<string | null>(null);
  let cardFile = $state.raw<File | null>(null);
  let cardBusy = $state(false);
  let dialog = $state<HTMLDialogElement>();
  const canShare = $derived(
    !!cardFile && typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [cardFile] }),
  );

  function plain(html: string): string {
    return html.replace(/<[^>]+>/g, '');
  }

  function cardData(r: Runner): CardData {
    const fin = r.status === 'F';
    const last = lastGate(r);
    const stats: CardData['stats'] = [];
    if (fin && rank && finishPct) {
      stats.push({ label: 'Posisi', value: `${num(rank.overall)}/${num(rank.ofOverall)}`, sub: 'semua finisher' });
      stats.push({ label: SEX_LABEL[r.sex], value: `${num(rank.sex)}/${num(rank.ofSex)}`, sub: `sesama ${SEX_LABEL[r.sex].toLowerCase()}` });
      stats.push({ label: 'Lebih cepat dari', value: pct(finishPct.all), sub: 'finisher' });
    } else if (last >= 0) {
      stats.push({ label: 'Terakhir tercatat', value: race.gates[last].name, sub: km(race.gates[last].km) || undefined });
      stats.push({ label: 'Jam', value: `${clk(r.t[last])}`, sub: `${dur(r.t[last], false)} sejak gun start` });
    }
    const segFact = highlights[0] ? plain(highlights[0]) : null;
    const facts = [...extras.map((e) => e.card ?? plain(e.html)), ...(segFact ? [segFact] : [])];
    return {
      cat: race.cat,
      name: r.name,
      meta: `BIB ${r.bib} · ${SEX_LABEL[r.sex]}`,
      heroLabel: fin ? 'Waktu resmi' : 'Status',
      hero: fin ? dur(r.t[race.fin]) : STATUS_LABEL[r.status],
      heroSub: fin
        ? `Finish ${clk(r.t[race.fin])} WIB${chip !== null ? ` · chip time ${dur(chip)}` : ''}`
        : r.status === 'O'
          ? `Tiba di finish ${clk(r.t[race.fin])} WIB, setelah batas waktu`
          : race.gates[Math.max(0, last)].km != null
            ? `Menempuh ${km(race.gates[Math.max(0, last)].km).replace('KM ', '')} dari ${race.distance} km`
            : `Berhenti setelah ${race.gates[Math.max(0, last)].name}`,
      stats,
      ranks,
      field: race.gateTimes.map((t) => t.length),
      gates: race.gates.map((g) => g.name),
      facts,
      badges: myBadges.map((b) => b.title),
      url: `${location.host}${location.pathname.replace(/\/$/, '')}`,
    };
  }

  let cardFormat = $state<CardFormat>('story');

  async function makeCard() {
    if (!runner) return;
    const r = runner;
    const fmt = cardFormat;
    cardBusy = true;
    try {
      const blob = await toBlob(await drawCard(cardData(r), fmt));
      if (r !== runner || fmt !== cardFormat) return;
      if (cardUrl) URL.revokeObjectURL(cardUrl);
      cardFile = new File([blob], `lawu-splits-${race.cat}-${r.bib}${fmt === 'square' ? '-feed' : ''}.png`, { type: 'image/png' });
      cardUrl = URL.createObjectURL(blob);
    } finally {
      cardBusy = false;
    }
  }

  async function openCard() {
    if (!runner) return;
    cardOpen = true;
    dialog?.showModal();
    if (!cardUrl) await makeCard();
  }

  function setFormat(f: CardFormat) {
    if (f === cardFormat) return;
    cardFormat = f;
    if (cardUrl) URL.revokeObjectURL(cardUrl);
    cardUrl = null;
    cardFile = null;
    makeCard();
  }

  function closeCard() {
    dialog?.close();
    cardOpen = false;
  }

  // A new runner needs a new card.
  $effect(() => {
    void runner;
    return () => {
      if (cardUrl) URL.revokeObjectURL(cardUrl);
      cardUrl = null;
      cardFile = null;
    };
  });

  async function shareCard() {
    if (!cardFile || !runner) return;
    try {
      await navigator.share({ files: [cardFile], title: `Rapor ${runner.name} · ${race.cat}`, text: location.href });
    } catch {
      /* cancelled */
    }
  }

  function segName(s: Segment): string {
    return `${race.gates[s.from].name} → ${race.gates[s.to].name}`;
  }

  // ---- "Ini saya" and the replay video
  const isMe = $derived(!!runner && me.is(race.cat, runner.bib));
  let justSaved = $state(false);
  let videoOpen = $state(false);
  $effect(() => {
    void runner;
    justSaved = false;
    videoOpen = false;
  });
  function toggleMe() {
    if (!runner) return;
    if (isMe) me.clear();
    else {
      me.set({ cat: race.cat, bib: runner.bib, name: runner.name });
      justSaved = true;
    }
  }
  const mine = $derived(me.current);

  const hist = $derived(finishBins(race));
  const tol = $derived(TOGETHER_TOL[race.cat]);
</script>

<section class="intro">
  <div>
    <h1>Rapor pelari</h1>
    <p class="lede">
      Cari nama atau nomor BIB untuk melihat split, posisi di setiap checkpoint, dan bagaimana tiap segmen dibandingkan
      dengan pelari yang tiba di titik yang sama pada jam yang sama.
    </p>
  </div>
  <form class="search" onsubmit={submit}>
    <div class="field combo">
      <label class="label" for="runner-q">Nama atau BIB</label>
      <input
        id="runner-q"
        class="input"
        autocomplete="off"
        spellcheck="false"
        placeholder="mis. Budi atau 1234"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && suggestions.length > 0}
        aria-controls="runner-list"
        aria-activedescendant={open && suggestions.length ? `opt-${active}` : undefined}
        bind:value={query}
        oninput={() => (open = true)}
        onfocus={() => (open = true)}
        onblur={() => (open = false)}
        onkeydown={keys} />
      {#if open && suggestions.length}
        <ul class="suggest" id="runner-list" role="listbox">
          {#each suggestions as s, i (s.cat + s.r.bib)}
            <li
              id="opt-{i}"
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
    <button class="btn ghost" type="button" onclick={random}>Pelari acak</button>
  </form>
</section>

{#if !bib && mine}
  <section class="section minebox no-print">
    <p>
      Rapormu: <a href={href('rapor', mine.cat, mine.bib)}><b>{mine.name}</b></a>
      <span class="faint">· {mine.cat} · BIB {mine.bib}</span>
    </p>
  </section>
{/if}

{#if bib && !runner}
  <section class="section">
    <p>
      BIB <b>{bib}</b> tidak ada di daftar pelari {race.cat} yang start.
      {#if elsewhere && elsewhere.length}
        Ditemukan di
        {#each elsewhere as c, i (c)}{i ? ', ' : ''}<a href={href('rapor', c, bib)}>{c}</a>{/each}.
      {:else if elsewhere}
        BIB ini juga tidak ditemukan di kategori lain. Mungkin peserta tidak start, atau terdaftar sebagai sweeper.
      {/if}
    </p>
  </section>
{/if}

{#if runner}
  <section class="section head">
    <div class="who">
      <span class="label">BIB {runner.bib} · {race.cat} · {SEX_LABEL[runner.sex]}</span>
      <h2 class="bibno">{runner.name}</h2>
      <span class="status" class:ok={runner.status === 'F'}>{STATUS_LABEL[runner.status]}</span>
    </div>
    <div class="acts no-print">
      <button class="btn" type="button" onclick={openCard}>Kartu rapor</button>
      <button class="btn ghost" type="button" onclick={() => (videoOpen = true)} disabled={!route}>Video replay</button>
      <a class="btn ghost linkbtn" href={href('replay', race.cat, runner.bib)}>Replay massal</a>
      <button class="btn ghost" type="button" onclick={copyLink}>{copied ? 'Tautan disalin' : 'Salin tautan'}</button>
      <button
        class="btn ghost mebtn"
        type="button"
        aria-pressed={isMe}
        title={isMe ? 'Hapus tanda dari perangkat ini' : 'Simpan di perangkat ini supaya rapormu langsung terbuka dan kamu tersorot di halaman lain'}
        onclick={toggleMe}>{isMe ? '✓ Ini saya' : 'Ini saya'}</button>
    </div>
  </section>
  {#if isMe && justSaved}
    <p class="note saved no-print">
      Tersimpan di perangkat ini saja (tidak dikirim ke mana pun). Mulai sekarang aplikasi langsung membuka rapormu,
      dan kamu tersorot di Replay, Grup, Rencana split, dan Analisis.
      {#if install.canPrompt}
        <button class="linkish" type="button" onclick={() => install.install()}>Pasang sebagai aplikasi</button> supaya
        rapor dan pace band-mu bisa dibuka di gunung tanpa sinyal.
      {/if}
    </p>
  {/if}
  {#if videoOpen && route}
    <VideoDialog {race} {route} runners={[runner]} onclose={() => (videoOpen = false)} />
  {/if}

  <dialog class="cardlg" bind:this={dialog} onclose={() => (cardOpen = false)} aria-label="Kartu rapor">
    {#if cardOpen}
      <div class="cardbox">
        <div class="preview" class:square={cardFormat === 'square'}>
          {#if cardUrl}
            <img src={cardUrl} alt="Kartu rapor {runner.name}, {race.cat}" />
          {:else}
            <p class="muted">{cardBusy ? 'Membuat kartu…' : ''}</p>
          {/if}
        </div>
        <div class="cardside">
          <h2>Kartu rapor</h2>
          <div class="seg fmt" role="group" aria-label="Ukuran kartu">
            <button type="button" aria-pressed={cardFormat === 'story'} onclick={() => setFormat('story')}>Story 9:16</button>
            <button type="button" aria-pressed={cardFormat === 'square'} onclick={() => setFormat('square')}>Feed 1:1</button>
          </div>
          <p class="muted">
            {cardFormat === 'story'
              ? 'Gambar 1080 × 1920, pas untuk story Instagram atau status WhatsApp.'
              : 'Gambar 1080 × 1080, pas untuk unggahan feed Instagram atau Facebook.'}
          </p>
          <div class="cardacts">
            {#if canShare}
              <button class="btn" type="button" onclick={shareCard}>Bagikan</button>
            {/if}
            <a
              class="btn"
              class:ghost={canShare}
              href={cardUrl ?? undefined}
              download={cardFile?.name}
              aria-disabled={!cardUrl}>Unduh PNG</a>
            <button class="btn ghost" type="button" onclick={closeCard}>Tutup</button>
          </div>
        </div>
      </div>
    {/if}
  </dialog>

  {#if runner.status === 'F' && rank && finishPct}
    <div class="grid-stats">
      <div>
        <span class="label">Waktu resmi</span>
        <div class="v num">{dur(runner.t[race.fin])}</div>
        <div class="s">tiba {clk(runner.t[race.fin])} WIB</div>
      </div>
      <div>
        <span class="label">Chip time</span>
        <div class="v num">{dur(chip)}</div>
        <div class="s">dari garis start ke finish</div>
      </div>
      <div>
        <span class="label">Posisi</span>
        <div class="v num">{num(rank.overall)}<small>&nbsp;/ {num(rank.ofOverall)}</small></div>
        <div class="s">{SEX_LABEL[runner.sex].toLowerCase()}: {num(rank.sex)} / {num(rank.ofSex)}</div>
      </div>
      <div>
        <span class="label">Lebih cepat dari</span>
        <div class="v num">{pct(finishPct.all)}</div>
        <div class="s">finisher; {pct(finishPct.sex)} sesama {SEX_LABEL[runner.sex].toLowerCase()}</div>
      </div>
    </div>
    <p class="note planlink no-print">
      Lomba berikutnya: <a href={href('rencana', race.cat, planSlug(runner.t[race.fin] as number, runner.bib))}
        >bandingkan split ini dengan pace band target</a>, lalu geser targetnya.
    </p>
  {:else if stop}
    <div class="grid-stats">
      <div>
        <span class="label">Status</span>
        <div class="v">{STATUS_LABEL[runner.status]}</div>
        <div class="s">
          {runner.status === 'O' ? `tiba ${clk(runner.t[race.fin])} WIB, setelah batas waktu` : 'tidak tercatat di garis finish'}
        </div>
      </div>
      <div>
        <span class="label">Checkpoint terakhir</span>
        <div class="v">{race.gates[stop.gate].name}</div>
        <div class="s">{km(race.gates[stop.gate].km)} · {clk(runner.t[stop.gate])} WIB</div>
      </div>
      {#if stop.outlook}
        <div>
          <span class="label">Pelari setara yang finish</span>
          <div class="v num">{pct(stop.outlook.finishRate)}</div>
          <div class="s">dari {stop.outlook.n} pelari yang tiba di sana pada jam yang hampir sama</div>
        </div>
      {/if}
    </div>
  {/if}

  {#if myBadges.length}
    <ul class="badges" aria-label="Lencana">
      {#each myBadges as b (b.id)}
        <li>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"
            ><path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8Z" fill="currentColor" /></svg>
          <span><b>{b.title}</b><span class="bd">{b.desc}</span></span>
        </li>
      {/each}
    </ul>
  {/if}

  {#if highlights.length}
    <ul class="highlights">
      {#each highlights as h, i (i)}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <li>{@html h}</li>
      {/each}
    </ul>
  {/if}

  <section class="section">
    <header>
      <div>
        <h2>Peta perjalanan</h2>
        <p class="lede">
          Rute {race.cat} dengan jejak larimu. Warna tiap ruas membandingkan waktu tempuhmu dengan pelari yang tiba di
          checkpoint sebelumnya pada jam yang sama. Tekan putar untuk mengulang perjalanan dari gun start.
        </p>
      </div>
    </header>
    <RouteMap {race} {runner} {other} {segs} {clk} />
    <a class="crowd no-print" href={href('replay', race.cat, runner.bib)}>
      <svg class="dots" viewBox="0 0 48 24" width="48" height="24" aria-hidden="true">
        <circle cx="5" cy="15" r="3" /><circle cx="13" cy="8" r="3" /><circle cx="19" cy="17" r="3" />
        <circle cx="35" cy="9" r="3" /><circle cx="42" cy="16" r="3" />
        <circle class="me" cx="27" cy="12" r="5" />
      </svg>
      <span class="cbody">
        <b>Replay bersama semua pelari {race.cat}</b>
        <span>Lihat titikmu bergerak di tengah seluruh peserta, siapa yang menyalip dan kamu salip.</span>
      </span>
      <span class="cgo" aria-hidden="true">Buka replay →</span>
    </a>
    <p class="note">
      Posisi di antara dua checkpoint adalah perkiraan: dihitung dari jam scan dengan anggapan kecepatan merata, dan
      tanjakan dihitung lebih lambat (100 m naik setara 1 km datar). Tidak ada data GPS dari jam pelari. Garis rute
      diambil dari GPX resmi SLU 2025 (15K: SLU 2023), disesuaikan dengan rute 2026 lewat Cemoro Sewu; ruas Pos 5 →
      puncak digambar lurus. Bandingkan dengan pelari lain lewat kolom “Bandingkan BIB” di bagian Posisi.
    </p>
  </section>

  {#if route && segs.length}
    <section class="section">
      <header>
        <div>
          <h2>Tanjakan dan turunan</h2>
          <p class="lede">
            Profil elevasi rute {race.cat}, diwarnai menurut waktu tempuhmu di tiap ruas dibanding pelari setara.
            Arahkan kursor ke grafik untuk melihat detail tiap ruas.
          </p>
        </div>
      </header>
      {#if climb && climb.type && climb.up !== null && climb.down !== null}
        <div class="grid-stats climb">
          <div>
            <span class="label">Karakter</span>
            <div class="v">{CLIMB_LABEL[climb.type]}</div>
            <div class="s">{CLIMB_DESC[climb.type]}</div>
          </div>
          <div>
            <span class="label">Di tanjakan</span>
            <div class="v num">{pct(climb.up)}</div>
            <div class="s">pelari setara lebih lambat darimu, {num(climb.upKm, 1)} km ruas menanjak</div>
          </div>
          <div>
            <span class="label">Di turunan</span>
            <div class="v num">{pct(climb.down)}</div>
            <div class="s">pelari setara lebih lambat darimu, {num(climb.downKm, 1)} km ruas menurun</div>
          </div>
        </div>
      {/if}
      <ElevationChart
        {route}
        gates={race.gates.map((g) => g.name)}
        {segs}
        {shape}
        caption="Profil elevasi {race.cat} dengan waktu tempuh BIB {runner.bib} per ruas" />
      <p class="note">
        Ruas dihitung menanjak bila naik minimal 40 m per km dan naiknya paling tidak dua kali turunnya; menurun
        sebaliknya. Ruas yang naik-turun tidak ikut dihitung untuk karakter. Karakter disebut pendaki atau penurun bila
        selisih kedua angka di atas minimal 12 poin persen. Elevasi dari GPX rute 2025.
      </p>
    </section>
  {/if}

  <section class="section">
    <header>
      <div>
        <h2>Split per checkpoint</h2>
        <p class="lede">
          Kolom terakhir membandingkan waktu segmen dengan ±50 pelari yang tiba di checkpoint sebelumnya paling dekat
          dengan jam tibamu. Batang ke kanan berarti lebih cepat dari mereka.
        </p>
      </div>
    </header>
    <div class="scroll-x">
      <table class="data splits">
        <thead>
          <tr>
            <th>Checkpoint</th>
            <th class="r">Jam tiba</th>
            <th class="r">Waktu tempuh</th>
            <th class="r">Segmen</th>
            <th class="r">Posisi</th>
            {#if other}<th class="r">vs BIB {other.bib}</th>{/if}
            <th>Dibanding pelari setara</th>
          </tr>
        </thead>
        <tbody>
          {#each race.gates as g, i (i)}
            {@const t = runner.t[i]}
            {@const s = segByEnd.get(i)}
            {@const prev = ranks.slice(0, i).findLast((x) => x !== null)}
            <tr class:missing={t === null}>
              <td>
                <span class="cp">{g.name}</span>
                <span class="cp-km">{km(g.km)}</span>
              </td>
              <td class="r">{t === null ? '–' : clk(t)}</td>
              <td class="r">{dur(t)}</td>
              <td class="r">{s ? dur(s.time) : '–'}</td>
              <td class="r">
                {#if ranks[i] != null}
                  {num(ranks[i] as number)}
                  {#if prev != null && prev !== ranks[i]}
                    {@const d = (prev as number) - (ranks[i] as number)}
                    <span class="mv" class:up={d > 0}>{d > 0 ? '▲' : '▼'}{num(Math.abs(d))}</span>
                  {/if}
                {:else}–{/if}
              </td>
              {#if other}
                {@const o = other.t[i]}
                <td class="r">{t !== null && o !== null ? delta(t - o) : '–'}</td>
              {/if}
              <td><div class="cmp">
                {#if s}
                  {@const v = s.beat - 0.5}
                  <div class="div" title="Median pelari setara {dur(s.peerMedian)} untuk segmen ini">
                    <span class="mid"></span>
                    <span
                      class="fill"
                      class:neg={v < 0}
                      style:left={v >= 0 ? '50%' : `${50 + v * 100}%`}
                      style:width="{Math.abs(v) * 100}%"></span>
                  </div>
                  <span class="ctext">lebih cepat dari {pct(s.beat)}</span>
                {:else if t !== null && i > 0}
                  <span class="faint">–</span>
                {/if}
              </div></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <details class="note badgerules">
      <summary>Cara lencana dihitung</summary>
      <ul>
        <li><b>Podium</b>: peringkat 1–3 sesama jenis kelamin.</li>
        <li><b>Raja/Ratu segmen</b>: tercepat sesama jenis kelamin di minimal satu ruas.</li>
        <li><b>Raja/Ratu tanjakan</b> dan <b>Jagoan turunan</b>: di ruas menanjak (atau menurun) sepanjang minimal {BADGE_RULES.terrainKm} km, lebih cepat dari {pct(BADGE_RULES.climb)} (turunan {pct(BADGE_RULES.descent)}) pelari setara.</li>
        <li><b>Finis kuat</b>: ruas terakhir lebih cepat dari {pct(BADGE_RULES.finish)} pelari setara.</li>
        <li><b>Comeback</b>: naik minimal {BADGE_RULES.comebackMin} posisi dan {pct(BADGE_RULES.comeback)} jumlah pelari dari checkpoint pertama sampai finish.</li>
        <li><b>Makin kencang</b>: rasio paruh kedua/paruh pertama minimal {pct(1 - BADGE_RULES.negative)} lebih kecil daripada finisher tipikal.</li>
        <li><b>Konsisten</b>: di minimal {BADGE_RULES.steadySegs} ruas, perbandingan dengan pelari setara hampir tidak berubah (simpangan baku ≤ {pct(BADGE_RULES.steady)}).</li>
        <li><b>Lolos tipis</b>: finish resmi ≤ {BADGE_RULES.cot / 60} menit sebelum perkiraan COT.</li>
      </ul>
      Ambangnya dipilih supaya tiap lencana hanya didapat sekitar satu dari sepuluh pelari atau lebih sedikit.
    </details>
    <p class="note">
      Waktu tempuh dihitung dari gun start, sama dengan dasar klasemen resmi. Checkpoint tanpa catatan
      waktu ditandai “–”; segmennya digabung dengan segmen berikutnya.
    </p>
  </section>

  <section class="section">
    <header>
      <div>
        <h2>Posisi sepanjang rute</h2>
        <p class="lede">Posisi di antara semua pelari yang tercatat di checkpoint itu, termasuk yang kemudian berhenti.</p>
      </div>
      <form class="cmpform no-print" onsubmit={submitCompare}>
        <input class="input" inputmode="numeric" placeholder="Bandingkan BIB" bind:value={compareQuery} />
        <button class="btn ghost" type="submit">Bandingkan</button>
        {#if compareBib}
          <button class="btn ghost" type="button" onclick={() => ((compareBib = null), (compareQuery = ''))}>Hapus</button>
        {/if}
      </form>
    </header>
    {#if compareBib && !other}
      <p class="note">BIB {compareBib} tidak ada di {race.cat}.</p>
    {/if}
    <RankChart
      gates={race.gates.map((g) => g.name)}
      field={race.gateTimes.map((t) => t.length)}
      lines={[
        { name: runner.name, color: 'var(--s1)', ranks },
        ...(other ? [{ name: other.name, color: 'var(--s2)', ranks: ranksOf(other) }] : []),
      ]}
      caption="Posisi BIB {runner.bib} di setiap checkpoint" />

    {#if pass.length}
      <h3 class="sub">Salip-menyalip per segmen</h3>
      <p class="lede sublede">
        Berapa pelari yang kamu salip (di depanmu di awal segmen, di belakangmu di ujungnya) dan berapa yang
        menyalipmu.
      </p>
      <PassChart passes={pass} gates={race.gates.map((g) => g.name)} />
      <p class="note">
        Hanya pelari yang tercatat di kedua ujung segmen yang dihitung. Pelari yang berhenti di tengah segmen tidak
        dihitung sebagai disalip, jadi posisi di grafik atas bisa naik lebih banyak dari selisih ini.
      </p>
    {/if}
  </section>

  <section class="section">
    <header>
      <div>
        <h2>Di antara semua finisher</h2>
        <p class="lede">Sebaran waktu finish resmi {race.cat}, pria dan wanita.</p>
      </div>
    </header>
    <Histogram
      bins={hist.bins.map((b) => ({ x0: b.x0, x1: b.x1, values: [b.m, b.f] }))}
      series={[
        { name: 'Pria', color: 'var(--field)' },
        { name: 'Wanita', color: 'var(--field-2)' },
      ]}
      markers={[
        ...(runner.status === 'F' ? [{ x: runner.t[race.fin] as number, label: `BIB ${runner.bib}`, color: 'var(--s1)' }] : []),
        ...(other && other.status === 'F' ? [{ x: other.t[race.fin] as number, label: `BIB ${other.bib}`, color: 'var(--s2)' }] : []),
        ...(race.cot ? [{ x: race.cot[runner.sex], label: 'COT', dashed: true }] : []),
      ]}
      fmt={(s) => dur(s, false)}
      tip={(b) => `${dur(b.x0, false)}–${dur(b.x1, false)} · ${b.values[0]} pria, ${b.values[1]} wanita`}
      caption="Histogram waktu finish {race.cat}" />
  </section>

  {#if rivalList.length || twinOf}
    <section class="section">
      <header>
        <div>
          <h2>Rival dan kembaran</h2>
          <p class="lede">
            Rival: pelari yang paling sering bertukar posisi denganmu dari checkpoint ke checkpoint. Kembaran: pelari yang
            membagi waktunya di tiap segmen dengan proporsi paling mirip denganmu, berapa pun kecepatannya.
          </p>
        </div>
      </header>
      <div class="duo">
        {#if rivalList.length}
          <div class="duocard">
            <span class="label">Rival</span>
            <ol class="rivals">
              {#each rivalList as x (x.runner.bib)}
                <li>
                  <a href={href('rapor', race.cat, x.runner.bib)}>{x.runner.name}</a>
                  <span class="faint">BIB {x.runner.bib}</span>
                  <span class="rv">
                    bertukar posisi <b>{x.swaps}×</b> ·
                    {#if Math.abs(x.gap) < 30}bersamaan{:else if x.gap > 0}kamu {gapText(x.gap)} di depan{:else}dia {gapText(x.gap)} di depan{/if}
                    {x.last === race.fin ? 'di finish' : `di ${race.gates[x.last].name}`}
                  </span>
                  <button class="linkish" type="button" onclick={() => ((compareBib = x.runner.bib), (compareQuery = x.runner.bib))}>Bandingkan</button>
                </li>
              {/each}
            </ol>
          </div>
        {/if}
        {#if twinOf}
          {@const tw = twinOf}
          {@const fa = tw.segs.at(-1)?.to ?? 0}
          <div class="duocard">
            <span class="label">Kembaran pacing</span>
            <p class="twname">
              <a href={href('rapor', race.cat, tw.runner.bib)}>{tw.runner.name}</a>
              <span class="faint">BIB {tw.runner.bib}</span>
            </p>
            <p class="muted twsub">
              Rata-rata beda porsi waktu hanya {num(tw.diff * 100, 1)} poin persen per segmen.
              {#if runner.t[fa] !== null && tw.runner.t[fa] !== null}
                {@const d = (tw.runner.t[fa] as number) - (runner.t[fa] as number)}
                Di {fa === race.fin ? 'finish' : race.gates[fa].name}
                {Math.abs(d) < 60 ? 'kalian hampir bersamaan' : d > 0 ? `kamu ${gapText(d)} lebih dulu` : `dia ${gapText(d)} lebih dulu`}.
              {/if}
            </p>
            <div class="twrows">
              {#each tw.segs as s (s.from)}
                {@const mx = Math.max(...tw.segs.flatMap((q) => [q.mine, q.theirs]))}
                <div class="twrow" title="{race.gates[s.from].name} → {race.gates[s.to].name}: kamu {pct(s.mine, 1)}, dia {pct(s.theirs, 1)}">
                  <span class="twseg">→ {race.gates[s.to].name}</span>
                  <span class="twbars">
                    <i class="me" style:width="{(s.mine / mx) * 100}%"></i>
                    <i class="tw" style:width="{(s.theirs / mx) * 100}%"></i>
                  </span>
                  <span class="twv">{pct(s.mine)}</span>
                </div>
              {/each}
            </div>
            <div class="legend twlegend">
              <span><i class="me"></i>Kamu</span>
              <span><i class="tw"></i>{tw.runner.name}</span>
            </div>
          </div>
        {/if}
      </div>
      <p class="note">
        Bertukar posisi dihitung setiap kali urutan kalian berdua berbalik antara dua checkpoint (garis start tidak
        dihitung). Porsi waktu: lama tiap segmen dibagi total waktumu dari garis start sampai checkpoint terakhir.
      </p>
    </section>
  {/if}

  <section class="section">
    <header>
      <div>
        <h2>Teman seperjalanan</h2>
        <p class="lede">
          Pelari yang tercatat dalam selisih ≤ {tol} detik darimu di dua checkpoint berturut-turut atau lebih (garis
          start tidak dihitung).
        </p>
      </div>
      {#if mates.length}
        <a class="btn ghost linkbtn no-print" href={href('grup', race.cat, [runner.bib, ...mates.slice(0, 7).map((m) => m.runner.bib)].join(','))}
          >Bandingkan sebagai grup</a>
      {/if}
    </header>
    {#if mates.length}
      <div class="scroll-x"><table class="data">
        <thead>
          <tr><th>Pelari</th><th>BIB</th><th>Bersama dari</th><th class="r">Checkpoint</th><th class="r">Selisih terjauh</th><th></th></tr>
        </thead>
        <tbody>
          {#each mates as m (m.runner.bib)}
            <tr>
              <td><a href={href('rapor', race.cat, m.runner.bib)}>{m.runner.name}</a></td>
              <td class="muted">{m.runner.bib}</td>
              <td>{race.gates[m.from].name} → {race.gates[m.to].name}</td>
              <td class="r">{m.gates}</td>
              <td class="r">{m.maxGap} dtk</td>
              <td class="r">
                <button class="linkish" type="button" onclick={() => ((compareBib = m.runner.bib), (compareQuery = m.runner.bib))}>Bandingkan</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table></div>
    {:else}
      <p class="muted">Tidak ada pelari yang terus berdekatan denganmu sepanjang dua checkpoint atau lebih.</p>
    {/if}
  </section>
{:else if !bib}
  <section class="section empty">
    <p class="muted">
      Belum tahu BIB-nya? Tekan <b>Pelari acak</b> untuk melihat contoh rapor, atau buka
      <a href={href('lomba', race.cat)}>Ringkasan lomba</a>.
    </p>
  </section>
{/if}

<style>
  .intro {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 24px;
    align-items: end;
    padding: 18px 0 28px;
  }

  .search {
    display: flex;
    gap: 8px;
    align-items: flex-end;
  }

  .search .input {
    width: 240px;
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

  @media (max-width: 760px) {
    .intro {
      grid-template-columns: 1fr;
    }
    .search {
      flex-wrap: wrap;
    }
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    padding-bottom: 18px;
  }

  .who {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .bibno {
    font: 700 46px/1 var(--display);
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  @media (max-width: 640px) {
    .bibno {
      font-size: 30px;
    }
    .search .combo {
      flex: 1 1 100%;
    }
    .search .input {
      width: 100%;
    }
    .head {
      flex-wrap: wrap;
    }
  }

  .status {
    font-size: 13px;
    color: var(--neg);
    font-weight: 500;
  }

  .status.ok {
    color: var(--ink-2);
  }

  small {
    font-size: 16px;
    color: var(--ink-3);
    font-weight: 500;
  }

  .badges {
    list-style: none;
    margin: 20px 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .badges li {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 14px 9px 10px;
    border: 1px solid var(--accent);
    border-radius: 6px;
    background: var(--surface);
    max-width: 340px;
    font-size: 14px;
    line-height: 1.35;
  }

  .badges svg {
    flex: none;
    color: var(--accent-strong);
    margin-top: 1px;
  }

  .badges b {
    display: block;
  }

  .bd {
    color: var(--ink-2);
    font-size: 13px;
  }

  .badgerules summary {
    cursor: pointer;
  }

  .badgerules ul {
    margin: 8px 0;
    padding-left: 18px;
  }

  .highlights {
    list-style: none;
    margin: 0;
    padding: 20px 0 24px;
    display: grid;
    gap: 8px;
    max-width: 78ch;
  }

  .highlights li {
    padding-left: 18px;
    position: relative;
  }

  .highlights li::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0.62em;
    width: 9px;
    height: 3px;
    background: var(--accent-strong);
  }

  .splits tr.missing td {
    color: var(--ink-3);
  }

  .mv {
    font-size: 11.5px;
    color: var(--neg);
    margin-left: 4px;
  }

  .mv.up {
    color: var(--s1);
  }

  .cmp {
    min-width: 240px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .div {
    position: relative;
    width: 110px;
    height: 10px;
    background: var(--field-2);
    border-radius: 2px;
    flex: none;
  }

  .div .mid {
    position: absolute;
    left: 50%;
    top: -3px;
    bottom: -3px;
    width: 1px;
    background: var(--ink-3);
  }

  .div .fill {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--s1);
    border-radius: 2px;
  }

  .div .fill.neg {
    background: var(--neg);
  }

  .ctext {
    font-size: 13px;
    color: var(--ink-2);
    white-space: nowrap;
  }

  .note {
    margin-top: 12px;
  }

  .cmpform {
    display: flex;
    gap: 8px;
  }

  .cmpform .input {
    width: 150px;
  }

  .linkish {
    background: none;
    border: 0;
    padding: 0;
    color: var(--ink-2);
    text-decoration: underline;
    cursor: pointer;
    font-size: 13px;
  }

  .empty {
    padding: 40px 0;
  }

  .acts {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .mebtn[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--ink);
  }

  .saved {
    margin: -4px 0 16px;
    padding: 10px 14px;
    border-left: 4px solid var(--accent);
    background: var(--field-2);
  }

  .minebox {
    border-top: 0;
    padding-top: 0;
  }

  .planlink {
    margin-top: 10px;
  }

  .linkbtn {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }

  .crowd {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 12px;
    padding: 14px 16px;
    border: 1px solid var(--line-2);
    border-left: 4px solid var(--accent);
    border-radius: 4px;
    background: var(--surface);
    color: var(--ink);
    text-decoration: none;
  }

  .crowd:hover {
    border-color: var(--accent);
  }

  .crowd:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  .dots {
    flex: none;
    fill: var(--ink-3);
  }

  .dots .me {
    fill: var(--accent);
    stroke: var(--ink);
    stroke-width: 1.5;
  }

  .cbody {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .cbody span {
    color: var(--ink-2);
    font-size: 14px;
  }

  .cgo {
    flex: none;
    padding: 8px 14px;
    border-radius: 4px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    white-space: nowrap;
  }

  @media (max-width: 560px) {
    .crowd {
      flex-wrap: wrap;
    }
    .dots {
      display: none;
    }
    .cbody {
      flex-basis: 100%;
    }
    .cgo {
      width: 100%;
      text-align: center;
    }
  }

  .sub {
    font: 600 20px/1.2 var(--display);
    margin-top: 32px;
  }

  .sublede {
    margin-bottom: 14px;
  }

  .climb {
    margin-bottom: 20px;
  }

  .duo {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }

  .duocard {
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 4px solid var(--accent);
    padding: 14px 16px;
    min-width: 0;
  }

  .rivals {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
  }

  .rivals li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    padding: 9px 0;
    border-top: 1px solid var(--line);
  }

  .rivals li:first-child {
    border-top: 0;
  }

  .rivals li a {
    font-weight: 600;
  }

  .rivals .faint {
    font-size: 12.5px;
  }

  .rv {
    flex-basis: 100%;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .rivals .linkish {
    font-size: 12.5px;
  }

  .twname {
    margin-top: 6px;
    font-weight: 600;
    font-size: 17px;
  }

  .twname .faint {
    font-size: 12.5px;
    font-weight: 400;
    margin-left: 6px;
  }

  .twsub {
    font-size: 13.5px;
    margin: 2px 0 10px;
  }

  .twrow {
    display: grid;
    grid-template-columns: minmax(70px, 34%) 1fr 44px;
    gap: 8px;
    align-items: center;
    padding: 3px 0;
    font-size: 12.5px;
  }

  .twseg {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-2);
  }

  .twbars {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .twbars i {
    display: block;
    height: 5px;
    border-radius: 0 2px 2px 0;
  }

  .twv {
    text-align: right;
    color: var(--ink-2);
  }

  .me {
    background: var(--s1);
  }

  .tw {
    background: var(--s2);
  }

  .twlegend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin-top: 8px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .twlegend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .twlegend i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  @media (max-width: 760px) {
    .duo {
      grid-template-columns: 1fr;
    }
  }

  .fmt {
    align-self: flex-start;
  }

  .preview.square {
    aspect-ratio: 1;
    width: min(320px, calc(100dvh - 64px));
  }

  .cardlg {
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: var(--surface);
    color: var(--ink);
    max-width: min(760px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.35);
  }

  .cardlg::backdrop {
    background: rgb(10 10 9 / 0.7);
  }

  .cardbox {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 24px;
    padding: 20px;
  }

  .preview {
    width: min(320px, calc((100dvh - 64px) * 9 / 16));
    aspect-ratio: 9 / 16;
    background: #111110;
    border-radius: 4px;
    display: grid;
    place-items: center;
    overflow: hidden;
  }

  .preview img {
    width: 100%;
    height: 100%;
    display: block;
  }

  .cardside {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 200px;
  }

  .cardacts {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
  }

  .cardacts .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }

  .cardacts a[aria-disabled='true'] {
    opacity: 0.5;
    pointer-events: none;
  }

  @media (max-width: 640px) {
    .cardbox {
      grid-template-columns: 1fr;
      padding: 14px;
      gap: 14px;
    }
    .preview {
      width: min(100%, calc((100dvh - 280px) * 9 / 16));
      margin: 0 auto;
    }
    .preview.square {
      width: min(100%, calc(100dvh - 280px));
    }
    .fmt {
      align-self: stretch;
    }
    .fmt button {
      flex: 1;
      min-height: 40px;
    }
    .cardside {
      min-width: 0;
    }
    .cardside h2,
    .cardside p {
      display: none;
    }
    .cardacts {
      flex-direction: row;
      margin-top: 0;
    }
    .cardacts .btn {
      flex: 1;
      padding: 0 8px;
    }
  }
</style>
