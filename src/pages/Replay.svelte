<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import { findRunners, type Race, type Runner, type Sex } from '../lib/race';
  import { router, href, bibList } from '../lib/router.svelte';
  import {
    loadRoute,
    trackOf,
    trackAt,
    standings,
    pointAtEffort,
    type Route,
    type Track,
    type TrackState,
    type Point,
    type Standing,
  } from '../lib/route';
  import { loadLeaflet, baseMap } from '../lib/basemap';
  import { dur, clock, num, multiDay, SEX_LABEL } from '../lib/format';
  import { theme } from '../lib/theme.svelte';
  import { me } from '../lib/me.svelte';
  import VideoDialog from '../components/VideoDialog.svelte';

  let { race, bib }: { race: Race; bib: string | null } = $props();

  // ---- data -------------------------------------------------------------------------
  let route = $state.raw<Route | null>(null);
  let failed = $state<string | null>(null);

  $effect(() => {
    const cat = race.cat;
    route = null;
    failed = null;
    loadRoute(cat)
      .then((r) => {
        if (race.cat === cat) route = r;
      })
      .catch((e: Error) => (failed = e.message));
  });

  const tracks = $derived.by(() => {
    const r = route;
    return r && r.cat === race.cat ? race.runners.map((x) => trackOf(r, x)) : [];
  });
  const lastScan = (tr: Track) => tr.ts[tr.ts.length - 1];
  const tEnd = $derived(tracks.reduce((m, tr) => Math.max(m, lastScan(tr)), 1));
  const multi = $derived(multiDay(race.gun, tEnd));
  const clk = (s: number | null) => clock(race.gun, s, multi);

  // One highlighted runner, or a group (comma-separated BIBs) whose first member leads.
  // Without a BIB in the address, the visitor's saved BIB ("Ini saya") is highlighted.
  const meBib = $derived(bib ? null : me.bibIn(race.cat));
  const bibs = $derived(bibList(bib ?? meBib));
  let videoOpen = $state(false);
  const group = $derived(bibs.map((b) => race.byBib.get(b)).filter((r): r is Runner => !!r).slice(0, 8));
  const missing = $derived(bibs.filter((b) => !race.byBib.has(b)));
  const isGroup = $derived(group.length > 1);
  const selected = $derived(group[0] ?? null);
  const selIdx = $derived(selected ? race.runners.indexOf(selected) : -1);
  const groupIdx = $derived(group.map((r) => race.runners.indexOf(r)));
  const inGroup = $derived(new Set(group));

  function select(r: Runner | null) {
    router.go('replay', race.cat, r?.bib ?? null, true);
  }

  // ---- replay clock -----------------------------------------------------------------
  let t = $state(0);
  let playing = $state(false);
  let speed = $state(1);
  /** Seconds of screen time for the whole race at 1×. */
  const REPLAY_SECONDS = 60;
  let raf = 0;

  // Open mid-race, when the field is spread along the course.
  $effect(() => {
    void race.cat;
    untrack(() => {
      stop();
      const f = race.finishers;
      const mid = f.length ? (f[f.length >> 1].t[race.fin] as number) / 2 : 0;
      t = Math.round(mid / 600) * 600;
    });
  });

  function frame(prev: number) {
    raf = requestAnimationFrame((now) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      t = Math.min(tEnd, t + (dt * speed * tEnd) / REPLAY_SECONDS);
      if (t >= tEnd) playing = false;
      else frame(now);
    });
  }

  function play() {
    if (playing) return stop();
    if (t >= tEnd) t = 0;
    playing = true;
    frame(performance.now());
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
  }

  // The slider gets its value before the route loads, while its max is still 1, and the
  // browser clamps it; set it again once the real max is in place.
  let sliderEl = $state<HTMLInputElement | null>(null);
  $effect(() => {
    void tEnd;
    if (sliderEl) sliderEl.value = String(untrack(() => t));
  });

  // ---- the field at time t ----------------------------------------------------------
  const states = $derived(tracks.map((tr) => trackAt(tr, t)));
  const pts = $derived.by((): Point[] => {
    const r = route;
    return r && tracks.length ? states.map((s) => pointAtEffort(r, s.e)) : [];
  });
  const order = $derived(standings(tracks, states));

  let sexF = $state<'all' | Sex>('all');
  const board = $derived(sexF === 'all' ? order : order.filter((s) => s.track.runner.sex === sexF));
  const selRank = $derived(selected ? board.findIndex((s) => s.track.runner === selected) : -1);
  const TOP = 10;

  const counts = $derived.by(() => {
    const c = { before: 0, moving: 0, finished: 0, stopped: 0 };
    for (const s of states) c[s.phase]++;
    return c;
  });

  const selState = $derived(selIdx >= 0 && states.length ? states[selIdx] : null);

  function where(tr: Track, s: TrackState): string {
    if (s.phase === 'finished') return `finish ${clk(lastScan(tr))} WIB`;
    if (s.phase === 'before') return 'belum melewati garis start';
    if (s.phase === 'stopped') return `berhenti tercatat di ${race.gates[tr.gates[tr.gates.length - 1]].name}`;
    return `menuju ${race.gates[s.next as number].name}`;
  }

  // ---- search -----------------------------------------------------------------------
  let query = $state('');
  let open = $state(false);
  let active = $state(0);

  $effect(() => {
    query = isGroup ? '' : (selected?.name ?? '');
  });

  const suggestions = $derived(query.trim() && query !== selected?.name ? findRunners(race, query, 8) : []);

  $effect(() => {
    void suggestions;
    active = 0;
  });

  function pick(r: Runner) {
    open = false;
    select(r);
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const q = query.trim();
    const hit = race.byBib.get(q.replace(/^0+(?=\d)/, '')) ?? suggestions[active];
    if (hit) pick(hit);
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
    }
  }

  let copied = $state(false);
  async function copyLink() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  // ---- map --------------------------------------------------------------------------
  let mapEl = $state<HTMLDivElement | null>(null);
  let L = $state.raw<typeof Leaflet | null>(null);
  let map = $state.raw<Leaflet.Map | null>(null);
  let canvas: HTMLCanvasElement | null = null;
  let courseLayer: Leaflet.LayerGroup | null = null;
  let follow = $state(false);

  // ---- full screen: the map with the play controls --------------------------------
  // The Fullscreen API where the browser allows it on an element; otherwise (iPhone Safari)
  // the viewer is pinned over the page with CSS.
  let viewerEl = $state<HTMLDivElement | null>(null);
  let full = $state(false);
  let fsBtn: HTMLAnchorElement | null = null;

  function toggleFull() {
    if (full) {
      if (document.fullscreenElement) void document.exitFullscreen();
      else full = false;
    } else if (viewerEl && document.fullscreenEnabled && viewerEl.requestFullscreen) {
      viewerEl.requestFullscreen().catch(() => (full = true));
    } else full = true;
  }

  $effect(() => {
    const sync = () => (full = !!viewerEl && document.fullscreenElement === viewerEl);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  });

  // The CSS fallback: Escape leaves it, and the page behind does not scroll.
  $effect(() => {
    if (!full || document.fullscreenElement) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (full = false);
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    window.addEventListener('keydown', esc);
    return () => {
      html.style.overflow = prev;
      window.removeEventListener('keydown', esc);
    };
  });

  const FS_ICON = {
    enter: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
    exit: '<path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4"/>',
  };

  $effect(() => {
    const on = full;
    const m = map;
    if (fsBtn) {
      const label = on ? 'Keluar dari layar penuh' : 'Layar penuh';
      fsBtn.title = label;
      fsBtn.setAttribute('aria-label', label);
      fsBtn.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${on ? FS_ICON.exit : FS_ICON.enter}</svg>`;
    }
    if (!m) return;
    // In full screen the wheel may zoom; on the page it scrolls the page.
    if (on) m.scrollWheelZoom.enable();
    else m.scrollWheelZoom.disable();
    requestAnimationFrame(() => m.invalidateSize());
  });

  /** Screen positions of the dots from the last draw, for hit testing. */
  let xs = new Float32Array(0);
  let ys = new Float32Array(0);
  let hoverI = -1;
  let tip = $state<{ i: number; x: number; y: number } | null>(null);

  $effect(() => {
    if (mapEl && !L) loadLeaflet().then((m) => (L = m));
  });

  onDestroy(() => {
    stop();
    map?.remove();
  });

  $effect(() => {
    if (!L || !mapEl || !route) return;
    const r = route;
    let m = untrack(() => map);
    if (!m) {
      // No zoom animation: the dots are redrawn at the new scale, not scaled with the tiles.
      m = baseMap(L, mapEl, { zoomAnimation: false });
      canvas = document.createElement('canvas');
      canvas.className = 'rp-dots';
      m.getContainer().appendChild(canvas);
      m.on('move zoom resize viewreset', drawMap);
      m.on('mousemove', (e: Leaflet.LeafletMouseEvent) => pointer(e.containerPoint.x, e.containerPoint.y));
      m.on('mouseout', () => pointer(-1e9, -1e9));
      m.on('click', (e: Leaflet.LeafletMouseEvent) => {
        const i = nearest(e.containerPoint.x, e.containerPoint.y);
        // A click does not break up a group; the search box replaces it on purpose.
        if (i >= 0 && !isGroup) select(race.runners[i]);
      });
      const Lf = L;
      const fs = new Lf.Control({ position: 'topleft' });
      fs.onAdd = () => {
        const bar = Lf.DomUtil.create('div', 'leaflet-bar leaflet-control');
        const a = Lf.DomUtil.create('a', 'rp-fs', bar) as HTMLAnchorElement;
        a.href = '#';
        a.setAttribute('role', 'button');
        Lf.DomEvent.disableClickPropagation(bar);
        Lf.DomEvent.on(a, 'click', (e) => {
          Lf.DomEvent.preventDefault(e);
          toggleFull();
        });
        fsBtn = a;
        return bar;
      };
      fs.addTo(m);
    }
    courseLayer?.remove();
    const all = r.lat.map((_, i): [number, number] => [r.lat[i], r.lon[i]]);
    const group = L.layerGroup([
      L.polyline(all, { className: 'rt-case', interactive: false }),
      L.polyline(all, { className: 'rp-course', interactive: false }),
    ]);
    // Checkpoints; gates at the same spot share one marker.
    const spots = new Map<string, number[]>();
    r.gates.forEach((p, g) => {
      const key = `${r.lat[p].toFixed(4)},${r.lon[p].toFixed(4)}`;
      spots.set(key, [...(spots.get(key) ?? []), g]);
    });
    for (const gs of spots.values()) {
      const p = r.gates[gs[0]];
      group.addLayer(
        L.circleMarker([r.lat[p], r.lon[p]], { radius: 4, className: 'rt-gate' }).bindTooltip(
          gs.map((g) => race.gates[g].name).join(' · '),
          { className: 'rt-tip', direction: 'top', offset: [0, -4] },
        ),
      );
    }
    courseLayer = group.addTo(m);
    const bounds = L.latLngBounds(all);
    m.fitBounds(bounds, { padding: [16, 16] });
    // Fit again once the page around the map has settled (fonts, full-bleed on phones).
    requestAnimationFrame(() => {
      m.invalidateSize();
      m.fitBounds(bounds, { padding: [16, 16] });
    });
    map = m;
  });

  function nearest(x: number, y: number): number {
    let best = -1;
    let bd = 12 * 12;
    for (let i = 0; i < xs.length; i++) {
      const d = (xs[i] - x) ** 2 + (ys[i] - y) ** 2;
      // the highlighted runner wins ties in a crowd
      if (d < bd || (i === selIdx && d <= bd + 16)) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  function pointer(x: number, y: number) {
    const i = nearest(x, y);
    if (mapEl) mapEl.style.cursor = i >= 0 ? 'pointer' : '';
    if (i === hoverI) return;
    hoverI = i;
    drawMap();
  }

  /** A small fixed offset per runner, so a crowd at one spot reads as a crowd. */
  function jitter(i: number): [number, number] {
    const a = i * 2.39996;
    const d = 2.6 * (((i * 7919) % 13) / 13);
    return [Math.cos(a) * d, Math.sin(a) * d];
  }

  function colors() {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
      m: v('--s1'),
      f: v('--s2'),
      off: v('--ink-3'),
      ink: v('--ink'),
      ink2: v('--ink-2'),
      line: v('--line'),
      surface: v('--surface'),
      area: v('--field-2'),
      accent: v('--accent'),
      g: [1, 2, 3, 4, 5, 6, 7, 8].map((k) => v(`--g${k}`)),
      onAccent: v('--on-accent'),
      sans: v('--sans'),
    };
  }

  function fitCanvas(cv: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
    }
    const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  /** Draw order: stopped (hollow), finished (faded), on course; the highlighted runner goes on top. */
  function dots(
    ctx: CanvasRenderingContext2D,
    c: ReturnType<typeof colors>,
    at: (i: number) => [number, number] | null,
    r: number,
  ) {
    const runners = race.runners;
    const st = states;
    const group = (want: (i: number) => boolean, paint: () => void, rad: number) => {
      ctx.beginPath();
      for (let i = 0; i < st.length; i++) {
        if (!want(i)) continue;
        const p = at(i);
        if (!p) continue;
        ctx.moveTo(p[0] + rad, p[1]);
        ctx.arc(p[0], p[1], rad, 0, Math.PI * 2);
      }
      paint();
    };
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.off;
    group((i) => st[i].phase === 'stopped', () => ctx.stroke(), r - 0.5);
    for (const sex of ['m', 'f'] as const) {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = c[sex];
      group((i) => st[i].phase === 'finished' && runners[i].sex === sex, () => ctx.fill(), r);
    }
    // Runners on course in field order, so neither sex is always painted on top of the other.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c.surface;
    ctx.lineWidth = 1;
    for (let i = 0; i < st.length; i++) {
      if (st[i].phase !== 'moving' && st[i].phase !== 'before') continue;
      const p = at(i);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fillStyle = c[runners[i].sex];
      ctx.stroke();
      ctx.fill();
    }
  }

  function marker(
    ctx: CanvasRenderingContext2D,
    c: ReturnType<typeof colors>,
    x: number,
    y: number,
    label: string | null,
    fill = c.accent,
  ) {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fillStyle = c.surface;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = c.onAccent;
    ctx.stroke();
    if (!label) return;
    ctx.font = `600 13px ${c.sans}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = c.surface;
    ctx.strokeText(label, x + 14, y + 4.5);
    ctx.fillStyle = c.ink;
    ctx.fillText(label, x + 14, y + 4.5);
  }

  function drawMap() {
    const m = map;
    const cv = canvas;
    const P = pts;
    if (!m || !cv) return;
    const size = m.getSize();
    const ctx = fitCanvas(cv, size.x, size.y);
    const c = colors();
    const n = P.length;
    if (xs.length !== n) {
      xs = new Float32Array(n);
      ys = new Float32Array(n);
    }
    for (let i = 0; i < n; i++) {
      const q = m.latLngToContainerPoint([P[i].lat, P[i].lon]);
      const [jx, jy] = jitter(i);
      xs[i] = q.x + jx;
      ys[i] = q.y + jy;
    }
    dots(ctx, c, (i) => [xs[i], ys[i]], 4);
    if (hoverI >= 0 && hoverI < n && hoverI !== selIdx && !groupIdx.includes(hoverI)) {
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(xs[hoverI], ys[hoverI], 7, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = c.ink;
      ctx.stroke();
    }
    if (isGroup) {
      // Back to front, so the first member ends up on top.
      for (let k = groupIdx.length - 1; k >= 0; k--) {
        const i = groupIdx[k];
        if (i >= 0 && i < n) marker(ctx, c, xs[i], ys[i], shortName(race.runners[i].name), c.g[k]);
      }
    } else if (selIdx >= 0 && selIdx < n) marker(ctx, c, xs[selIdx], ys[selIdx], race.runners[selIdx].name);
    tip = hoverI >= 0 && hoverI < n ? { i: hoverI, x: xs[hoverI], y: ys[hoverI] } : null;
  }

  $effect(() => {
    void theme.current;
    void selIdx;
    void groupIdx;
    const m = map;
    const P = pts;
    if (m && follow && selIdx >= 0 && P[selIdx]) m.panTo([P[selIdx].lat, P[selIdx].lon], { animate: false });
    drawMap();
  });

  // Bring a newly highlighted runner into view.
  $effect(() => {
    const i = selIdx;
    const m = map;
    if (i < 0 || !m) return;
    untrack(() => {
      const p = pts[i];
      if (p && !m.getBounds().pad(-0.15).contains([p.lat, p.lon])) m.panTo([p.lat, p.lon]);
    });
  });

  const tipInfo = $derived.by(() => {
    if (!tip || !tracks[tip.i]) return null;
    const tr = tracks[tip.i];
    const r = tr.runner;
    const rank = order.findIndex((s) => s.track === tr);
    return {
      name: r.name,
      meta: `BIB ${r.bib} · ${SEX_LABEL[r.sex]}${rank >= 0 ? ` · posisi ${num(rank + 1)}` : ''}`,
      where: `KM ${num(pts[tip.i]?.km ?? 0, 1)} · ${where(tr, states[tip.i])}`,
    };
  });

  /** "Budi S." for map labels, where a whole group's names must fit. */
  function shortName(name: string): string {
    const w = name.split(' ').filter(Boolean);
    return w.length > 1 ? `${w[0]} ${w[1][0]}.` : name;
  }

  // ---- elevation profile with the field on it ---------------------------------------
  let pw = $state(640);
  let pcv = $state<HTMLCanvasElement | null>(null);
  const PH = 168;
  const M = { t: 22, r: 12, b: 24, l: 58 };

  function drawProfile() {
    const cv = pcv;
    const r = route;
    const P = pts;
    if (!cv || !r) return;
    const ctx = fitCanvas(cv, pw, PH);
    const c = colors();
    const iw = Math.max(10, pw - M.l - M.r);
    const ih = PH - M.t - M.b;
    const total = r.km[r.km.length - 1];
    const lo = Math.floor(Math.min(...r.ele) / 250) * 250;
    const hi = Math.max(Math.ceil(Math.max(...r.ele) / 250) * 250, lo + 250);
    const px = (k: number) => M.l + (k / total) * iw;
    const py = (e: number) => M.t + ih - ((e - lo) / (hi - lo)) * ih;

    ctx.font = `11.5px ${c.sans}`;
    ctx.fillStyle = c.off;
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    const step = hi - lo > 1500 ? 1000 : hi - lo > 600 ? 500 : 250;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      ctx.beginPath();
      ctx.moveTo(M.l, Math.round(py(v)) + 0.5);
      ctx.lineTo(M.l + iw, Math.round(py(v)) + 0.5);
      ctx.stroke();
      ctx.fillText(`${num(v)} m`, M.l - 8, py(v));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const kstep = [1, 2, 5, 10, 20, 25].find((s) => total / s <= Math.max(3, iw / 70)) ?? 50;
    for (let v = 0; px(total) - px(v) > 44; v += kstep) ctx.fillText(String(v), px(v), PH - 6);
    ctx.textAlign = 'right';
    ctx.fillText(`${num(total, 1)} km`, M.l + iw, PH - 6);

    // the course
    ctx.beginPath();
    let lastX = -1;
    r.km.forEach((k, i) => {
      const x = px(k);
      if (i && i < r.km.length - 1 && x - lastX < 1) return;
      if (i) ctx.lineTo(x, py(r.ele[i]));
      else ctx.moveTo(x, py(r.ele[i]));
      lastX = x;
    });
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.ink2;
    ctx.stroke();
    ctx.lineTo(px(total), M.t + ih);
    ctx.lineTo(px(0), M.t + ih);
    ctx.closePath();
    ctx.fillStyle = c.area;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c.ink2;
    for (const gi of r.gates) {
      ctx.beginPath();
      ctx.moveTo(Math.round(px(r.km[gi])) + 0.5, M.t + ih);
      ctx.lineTo(Math.round(px(r.km[gi])) + 0.5, M.t + ih + 5);
      ctx.stroke();
    }

    if (!P.length) return;
    // Runners sit on the line, stacked a little upward so a bunch shows its size.
    const at = (i: number): [number, number] => [px(P[i].km), py(P[i].ele) - 4 - ((i * 7) % 6) * 2.2];
    dots(ctx, c, at, 3);
    if (isGroup) {
      for (let k = groupIdx.length - 1; k >= 0; k--) {
        const i = groupIdx[k];
        if (P[i]) marker(ctx, c, ...at(i), null, c.g[k]);
      }
    } else if (selIdx >= 0 && P[selIdx]) {
      const [x, y] = at(selIdx);
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, M.t - 8);
      ctx.lineTo(Math.round(x) + 0.5, M.t + ih);
      ctx.stroke();
      marker(ctx, c, x, y, null);
    }
  }

  $effect(() => {
    void theme.current;
    void pw;
    void pts;
    void selIdx;
    void groupIdx;
    drawProfile();
  });
</script>

<section class="intro">
  <div>
    <h1>Replay lomba</h1>
    <p class="lede">
      Semua pelari {race.cat} bergerak bersamaan di rute, dari gun start sampai pelari terakhir. Cari nama untuk
      menyorot satu pelari, atau klik titik di peta.
    </p>
  </div>
  <form class="search" onsubmit={submit}>
    <div class="field combo">
      <label class="label" for="replay-q">Sorot pelari</label>
      <input
        id="replay-q"
        class="input"
        autocomplete="off"
        spellcheck="false"
        placeholder="Nama atau BIB"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && suggestions.length > 0}
        aria-controls="replay-list"
        aria-activedescendant={open && suggestions.length ? `ropt-${active}` : undefined}
        bind:value={query}
        oninput={() => (open = true)}
        onfocus={() => (open = true)}
        onblur={() => (open = false)}
        onkeydown={keys} />
      {#if open && suggestions.length}
        <ul class="suggest" id="replay-list" role="listbox">
          {#each suggestions as r, i (r.bib)}
            <li
              id="ropt-{i}"
              role="option"
              aria-selected={i === active}
              class:active={i === active}
              onmousedown={(e) => (e.preventDefault(), pick(r))}
              onmouseenter={() => (active = i)}>
              <span class="sname">{r.name}</span>
              <span class="smeta">BIB {r.bib}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
    <button class="btn" type="submit">Sorot</button>
    {#if selected && !meBib}
      <button class="btn ghost" type="button" onclick={() => select(null)}>Hapus</button>
    {/if}
  </form>
</section>

{#if missing.length}
  <p class="note miss">BIB {missing.join(', ')} tidak ada di daftar pelari {race.cat}.</p>
{/if}
{#if failed}
  <p class="note miss">{failed}</p>
{/if}

<div class="stage">
  <div class="viewer" class:full bind:this={viewerEl}>
  <div class="mapbox">
    <div class="map" bind:this={mapEl} role="region" aria-label="Peta replay semua pelari {race.cat}"></div>
    {#if full}
      <div class="clockchip num" aria-live="off">{clk(t)} WIB · {dur(t)}</div>
    {/if}
    {#if tip && tipInfo}
      <div
        class="tip"
        class:below={tip.y < 80}
        style:left="{Math.min(Math.max(tip.x, 110), (mapEl?.clientWidth ?? 0) - 110)}px"
        style:top="{tip.y}px">
        <b>{tipInfo.name}</b><br />{tipInfo.meta}<br />{tipInfo.where}
      </div>
    {/if}
  </div>

  <div class="controls no-print">
    <button class="btn play" type="button" onclick={play} disabled={!tracks.length}>
      {#if playing}
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
        Jeda
      {:else}
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2l10 6-10 6z" /></svg>
        {t >= tEnd ? 'Putar ulang' : 'Putar'}
      {/if}
    </button>
    <input
      bind:this={sliderEl}
      class="slider"
      type="range"
      min="0"
      max={Math.ceil(tEnd)}
      step="60"
      value={t}
      aria-label="Waktu sejak start"
      aria-valuetext="{clk(t)} WIB, {dur(t)} sejak start"
      oninput={(e) => (stop(), (t = +(e.currentTarget as HTMLInputElement).value))} />
    <div class="seg speed" role="group" aria-label="Kecepatan putar">
      {#each [1, 2, 4, 8] as s (s)}
        <button type="button" aria-pressed={speed === s} onclick={() => (speed = s)}>{s}×</button>
      {/each}
    </div>
  </div>
  </div>

  <div class="grid-stats">
    <div>
      <span class="label">Jam</span>
      <div class="v num">{clk(t)}</div>
      <div class="s">WIB · {dur(t)} sejak gun start</div>
    </div>
    <div>
      <span class="label">Di lintasan</span>
      <div class="v num">{num(counts.moving)}</div>
      <div class="s">{counts.before ? `${num(counts.before)} belum melewati start` : 'pelari'}</div>
    </div>
    <div>
      <span class="label">Sudah finish</span>
      <div class="v num">{num(counts.finished)}</div>
      <div class="s">dari {num(tracks.length)} yang start</div>
    </div>
    <div>
      <span class="label">Berhenti</span>
      <div class="v num">{num(counts.stopped)}</div>
      <div class="s">tidak tercatat lagi setelah scan terakhir</div>
    </div>
  </div>

  {#if isGroup}
    <div class="selcard grp">
      <div class="who">
        <span class="label">Grup · {group.length} pelari</span>
        <ul class="glist">
          {#each group as r, k (r.bib)}
            {@const i = groupIdx[k]}
            {@const rk = board.findIndex((s) => s.track.runner === r)}
            <li>
              <span class="gname"><i class="dot" style:background="var(--g{k + 1})"></i>{r.name}</span>
              <span class="gpos num">{rk >= 0 ? `posisi ${num(rk + 1)}` : '–'} · KM {num(pts[i]?.km ?? 0, 1)}</span>
              <span class="gwhere">{tracks[i] && states[i] ? where(tracks[i], states[i]) : ''}</span>
            </li>
          {/each}
        </ul>
      </div>
      <div class="acts no-print">
        <label class="follow"><input type="checkbox" bind:checked={follow} /> Ikuti {shortName(group[0].name)}</label>
        <a href={href('grup', race.cat, bib)}>Halaman grup</a>
        <button class="btn" type="button" onclick={() => (videoOpen = true)}>Buat video</button>
        <button class="btn ghost" type="button" onclick={copyLink}>{copied ? 'Tautan disalin' : 'Salin tautan'}</button>
      </div>
    </div>
  {:else if selected && selState}
    {@const tr = tracks[selIdx]}
    <div class="selcard">
      <div class="who">
        <span class="label">BIB {selected.bib} · {SEX_LABEL[selected.sex]}{me.is(race.cat, selected.bib) ? ' · kamu' : ''}</span>
        <span class="sname-big">{selected.name}</span>
        <span>
          {#if selRank >= 0}Posisi <b>{num(selRank + 1)}</b> dari {num(board.length)}{sexF === 'all' ? '' : ` ${SEX_LABEL[sexF].toLowerCase()}`}
            ·&nbsp;{/if}KM {num(pts[selIdx]?.km ?? 0, 1)} · {where(tr, selState)}
        </span>
      </div>
      <div class="acts no-print">
        <label class="follow"><input type="checkbox" bind:checked={follow} /> Ikuti di peta</label>
        <a href={href('rapor', race.cat, selected.bib)}>Rapor lengkap</a>
        <button class="btn" type="button" onclick={() => (videoOpen = true)}>Buat video</button>
        <button class="btn ghost" type="button" onclick={copyLink}>{copied ? 'Tautan disalin' : 'Salin tautan'}</button>
      </div>
    </div>
  {/if}
  {#if videoOpen && route && group.length}
    <VideoDialog {race} {route} runners={group} onclose={() => (videoOpen = false)} />
  {/if}

  <div class="legend">
    <span class="key"><i class="dot" style:background="var(--s1)"></i>Pria</span>
    <span class="key"><i class="dot" style:background="var(--s2)"></i>Wanita</span>
    <span class="key"><i class="dot faded"></i>sudah finish</span>
    <span class="key"><i class="dot hollow"></i>berhenti</span>
    <span class="key"><i class="dot sel"></i>{isGroup ? "anggota grup (warna per pelari)" : "pelari disorot"}</span>
  </div>

  <figure class="profile" bind:clientWidth={pw}>
    <canvas bind:this={pcv} aria-hidden="true"></canvas>
    <figcaption class="note">Profil elevasi: setiap titik satu pelari, ditumpuk sedikit ke atas supaya kerumunan terlihat.</figcaption>
  </figure>
</div>

<section class="section">
  <header>
    <div>
      <h2>Klasemen pukul {clk(t)}</h2>
      <p class="lede">
        Urutan sementara pada jam itu: yang sudah finish menurut waktu finish, lalu yang masih di lintasan menurut
        jarak tempuh. Pelari yang sudah berhenti tidak ikut dihitung.
      </p>
    </div>
    <div class="seg" role="group" aria-label="Jenis kelamin">
      <button type="button" aria-pressed={sexF === 'all'} onclick={() => (sexF = 'all')}>Semua</button>
      <button type="button" aria-pressed={sexF === 'm'} onclick={() => (sexF = 'm')}>Pria</button>
      <button type="button" aria-pressed={sexF === 'f'} onclick={() => (sexF = 'f')}>Wanita</button>
    </div>
  </header>
  {#snippet row(rank: number, s: Standing)}
    {@const r = s.track.runner}
    <tr class:me={inGroup.has(r)}>
      <td class="r num">{num(rank)}</td>
      <td>
        <i class="dot" style:background="var(--s{r.sex === 'm' ? 1 : 2})"></i><span class="sr-only">{SEX_LABEL[r.sex]}</span>
        <button class="linkish" type="button" onclick={() => select(r)}>{r.name}</button>
        <span class="faint bibno">{r.bib}</span>
      </td>
      <td class="r num">{num(pts[race.runners.indexOf(r)]?.km ?? 0, 1)}</td>
      <td class="muted">{where(s.track, s.state)}</td>
    </tr>
  {/snippet}
  <div class="scroll-x">
    <table class="data board">
      <thead>
        <tr><th class="r">#</th><th>Pelari</th><th class="r">KM</th><th>Keterangan</th></tr>
      </thead>
      <tbody>
        {#each board.slice(0, TOP) as s, i (s.track.runner.bib)}
          {@render row(i + 1, s)}
        {/each}
        {#if selRank >= TOP}
          <tr class="gap"><td colspan="4">…</td></tr>
          {@render row(selRank + 1, board[selRank])}
        {/if}
      </tbody>
    </table>
  </div>
  <p class="note">
    Posisi di antara dua checkpoint adalah perkiraan dari jam scan dengan kecepatan merata (tanjakan dihitung lebih
    lambat: 100 m naik setara 1 km datar). Pelari yang tidak finish ditampilkan berhenti di checkpoint terakhir tempat
    ia tercatat. Garis rute dari GPX SLU 2025.
  </p>
</section>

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
    width: 240px;
  }

  .combo {
    position: relative;
  }

  .suggest {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 1000;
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

  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    padding-bottom: 28px;
  }

  .viewer {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .mapbox {
    position: relative;
  }

  .viewer.full {
    position: fixed;
    inset: 0;
    z-index: 2000;
    grid-template-rows: minmax(0, 1fr) auto;
    gap: 10px;
    padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right))
      max(10px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
    background: var(--bg);
  }

  .full .mapbox {
    min-height: 0;
  }

  .full .map {
    height: 100%;
    margin: 0;
    border: 1px solid var(--line);
    border-radius: 4px;
  }

  .clockchip {
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 900;
    padding: 5px 10px;
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line-2);
    border-radius: 4px;
    pointer-events: none;
  }

  :global(.leaflet-bar a.rp-fs) {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  :global(.rp-fs svg) {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .map {
    height: min(520px, 66vh);
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--field-2);
    z-index: 0;
  }

  .mapbox .tip {
    z-index: 900;
  }

  .mapbox .tip.below {
    transform: translate(-50%, 14px);
  }

  :global(.rp-dots) {
    position: absolute;
    inset: 0;
    z-index: 450;
    pointer-events: none;
  }

  :global(.rp-course) {
    stroke: var(--ink-2);
    stroke-width: 2.5;
    stroke-opacity: 0.9;
    stroke-linejoin: round;
    fill: none;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .play {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 128px;
    justify-content: center;
  }

  .play svg {
    fill: currentColor;
  }

  .slider {
    flex: 1;
    min-width: 0;
    height: 40px;
  }

  .speed button {
    min-height: 38px;
  }

  .selcard {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 12px 24px;
    padding: 14px 16px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-left: 5px solid var(--accent);
  }

  .selcard .who {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .grp {
    align-items: flex-start;
  }

  .grp .who {
    flex: 1 1 420px;
  }

  .glist {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    font-size: 14px;
  }

  .glist li {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) auto minmax(0, 1.4fr);
    gap: 2px 16px;
    align-items: baseline;
    padding: 6px 0;
    border-top: 1px solid var(--line);
  }

  .glist li:first-child {
    border-top: 0;
  }

  .gname {
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .gname .dot {
    margin-right: 8px;
  }

  .gpos {
    white-space: nowrap;
  }

  .gwhere {
    color: var(--ink-2);
  }

  @media (max-width: 640px) {
    .glist li {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .gwhere {
      grid-column: 1 / -1;
      padding-left: 17px;
      font-size: 13px;
    }
  }

  .sname-big {
    font: 700 28px/1.05 var(--display);
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .acts {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }

  .follow {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    align-items: center;
    font-size: 13px;
    color: var(--ink-2);
  }

  .key {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .dot {
    display: inline-block;
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }

  .dot.faded {
    background: var(--s1);
    opacity: 0.3;
  }

  .dot.hollow {
    border: 1.5px solid var(--ink-3);
  }

  .dot.sel {
    width: 13px;
    height: 13px;
    background: var(--accent);
    border: 2px solid var(--on-accent);
  }

  .profile {
    margin: 0;
  }

  .profile canvas {
    display: block;
  }

  .profile .note {
    margin-top: 4px;
  }

  .board td:nth-child(2) {
    white-space: nowrap;
  }

  .board .dot {
    margin-right: 8px;
  }

  .board .bibno {
    font-size: 12.5px;
    margin-left: 6px;
  }

  .board tr.me td {
    background: var(--hi);
  }

  .board tr.gap td {
    color: var(--ink-3);
    padding-top: 2px;
    padding-bottom: 2px;
  }

  .linkish {
    background: none;
    border: 0;
    padding: 0;
    font-weight: 500;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
  }

  .linkish:hover {
    text-decoration: underline;
    text-decoration-color: var(--accent-strong);
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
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
    .map {
      height: 380px;
      margin: 0 -16px;
      border-radius: 0;
      border-left: 0;
      border-right: 0;
    }
    .controls {
      flex-wrap: wrap;
    }
    .slider {
      flex-basis: 100%;
      order: 3;
    }
    .sname-big {
      font-size: 24px;
    }
  }
</style>
