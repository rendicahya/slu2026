// Replay video for sharing: the race replay of one runner or a group, drawn frame by frame on a
// 1080×1920 canvas in the report card's look and recorded in the browser with MediaRecorder.
import type { Race, Runner } from './race';
import { trackOf, trackAt, standings, pointAtEffort, type Route, type Track, type TrackState } from './route';
import { clock, dur, num, multiDay } from './format';
import { CARD_COLORS as C, loadCardFonts, fit, drawLabel, drawMark, DISPLAY, SANS } from './card';
import { shortName } from './me.svelte';

export const VW = 1080;
export const VH = 1920;
export const FPS = 30;
const PAD = 72;
/** The dark-theme group palette (app.css --g1…--g8): the video is always dark. */
export const GROUP_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

const INTRO = 1 * FPS;
const ANIM = 18 * FPS;
const HOLD = 3 * FPS;

// Layout, top to bottom.
const MAST = 150;
const CLOCK_Y = 540;
const MAP = { x: PAD, y: 600, w: VW - PAD * 2, h: 700 };
const PROF = { x: PAD + 70, y: 1330, w: VW - PAD * 2 - 70, h: 160 };
const INFO_Y = 1610;

export interface Scene {
  frames: number;
  /** Seconds of video. */
  seconds: number;
  draw(ctx: CanvasRenderingContext2D, frame: number): void;
}

/** Everything that does not change between frames is computed (and painted) once. */
export async function makeScene(race: Race, route: Route, members: Runner[]): Promise<Scene> {
  await loadCardFonts();
  const tracks = race.runners.map((r) => trackOf(route, r));
  const idx = members.map((m) => race.runners.indexOf(m));
  const group = members.length > 1;
  const colorOf = (k: number) => (group ? GROUP_DARK[k % GROUP_DARK.length] : C.y);

  // Time span: from just before the members start to a little after the last of them stops.
  const first = Math.min(...idx.map((i) => tracks[i].ts[0]));
  const last = Math.max(...idx.map((i) => tracks[i].ts[tracks[i].ts.length - 1]));
  const t0 = Math.min(0, first) - 120;
  const t1 = last + Math.max(300, (last - t0) * 0.02);
  const multi = multiDay(race.gun, t1);
  const timeAt = (f: number) => t0 + (t1 - t0) * Math.min(1, Math.max(0, (f - INTRO) / ANIM));

  // Map projection: equirectangular, fitted into the map box.
  const n = route.lat.length;
  const latC = (Math.min(...route.lat) + Math.max(...route.lat)) / 2;
  const kx = Math.cos((latC * Math.PI) / 180);
  const gx = route.lon.map((l) => l * kx);
  const gy = route.lat.map((l) => -l);
  const [minX, maxX, minY, maxY] = [Math.min(...gx), Math.max(...gx), Math.min(...gy), Math.max(...gy)];
  const inner = 40;
  const s = Math.min((MAP.w - inner * 2) / (maxX - minX || 1), (MAP.h - inner * 2) / (maxY - minY || 1));
  const ox = MAP.x + (MAP.w - (maxX - minX) * s) / 2;
  const oy = MAP.y + (MAP.h - (maxY - minY) * s) / 2;
  const rx = new Float32Array(n);
  const ry = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rx[i] = ox + (gx[i] - minX) * s;
    ry[i] = oy + (gy[i] - minY) * s;
  }
  const mapAt = (at: number): [number, number] => {
    const i = Math.min(n - 2, Math.floor(at));
    const f = at - i;
    return [rx[i] + (rx[i + 1] - rx[i]) * f, ry[i] + (ry[i + 1] - ry[i]) * f];
  };

  // Profile scales.
  const total = route.km[n - 1];
  const eLo = Math.floor(Math.min(...route.ele) / 250) * 250;
  const eHi = Math.max(Math.ceil(Math.max(...route.ele) / 250) * 250, eLo + 250);
  const px = (k: number) => PROF.x + (k / total) * PROF.w;
  const py = (e: number) => PROF.y + PROF.h - ((e - eLo) / (eHi - eLo)) * PROF.h;

  const bg = document.createElement('canvas');
  bg.width = VW;
  bg.height = VH;
  paintStatic(bg.getContext('2d') as CanvasRenderingContext2D);

  function paintStatic(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, VW, VH);
    // Masthead
    drawMark(ctx, PAD, 46, 56);
    ctx.font = `700 50px ${DISPLAY}`;
    ctx.fillStyle = C.ink;
    ctx.fillText('LAWU SPLITS', PAD + 74, 93);
    const bw = ctx.measureText('LAWU SPLITS').width;
    ctx.font = `600 30px ${DISPLAY}`;
    ctx.fillStyle = C.y;
    ctx.letterSpacing = '2px';
    ctx.fillText('SLU 2026', PAD + 74 + bw + 14, 93);
    ctx.letterSpacing = '0px';
    ctx.font = `700 52px ${DISPLAY}`;
    const cw = ctx.measureText(race.cat).width + 36;
    ctx.fillStyle = C.y;
    ctx.fillRect(VW - PAD - cw, 40, cw, 66);
    ctx.fillStyle = C.onY;
    ctx.fillText(race.cat, VW - PAD - cw + 18, 92);
    ctx.fillStyle = C.y;
    ctx.fillRect(0, MAST, VW, 6);

    // Who
    let y = 214;
    drawLabel(ctx, group ? `Replay grup · ${members.length} pelari` : `Replay · BIB ${members[0].bib}`, PAD, y);
    if (group) {
      // Two columns of coloured names.
      const colW = (VW - PAD * 2) / 2;
      members.forEach((m, k) => {
        const x = PAD + (k % 2) * colW;
        const yy = y + 52 + Math.floor(k / 2) * 46;
        ctx.fillStyle = colorOf(k);
        ctx.beginPath();
        ctx.arc(x + 11, yy - 11, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.ink;
        ctx.fillText(fit(ctx, m.name, (p) => `500 ${p}px ${SANS}`, colW - 50, 30, 22, 1).lines[0], x + 34, yy);
      });
    } else {
      const nm = fit(ctx, members[0].name.toUpperCase(), (p) => `700 ${p}px ${DISPLAY}`, VW - PAD * 2, 96, 60, 2);
      ctx.font = `700 ${nm.px}px ${DISPLAY}`;
      ctx.fillStyle = C.ink;
      y += 12;
      for (const line of nm.lines) {
        y += nm.px * 0.92;
        ctx.fillText(line, PAD, y);
      }
    }

    // Course on the map
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, rx[i], ry[i]);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 7;
    ctx.stroke();
    for (const gi of route.gates) {
      ctx.beginPath();
      ctx.arc(rx[gi], ry[gi], 7, 0, Math.PI * 2);
      ctx.fillStyle = C.bg;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = C.ink3;
      ctx.stroke();
    }

    // Profile
    ctx.font = `400 21px ${SANS}`;
    ctx.fillStyle = C.ink3;
    ctx.textAlign = 'right';
    ctx.fillText(`${num(eHi)} m`, PROF.x - 14, PROF.y + 8);
    ctx.fillText(`${num(eLo)} m`, PROF.x - 14, PROF.y + PROF.h);
    ctx.fillText(`${num(total, 1)} km`, PROF.x + PROF.w, PROF.y + PROF.h + 34);
    ctx.textAlign = 'left';
    ctx.fillText('0', PROF.x, PROF.y + PROF.h + 34);
    ctx.beginPath();
    ctx.moveTo(px(0), py(route.ele[0]));
    let lastX = -1;
    for (let i = 1; i < n; i++) {
      const x = px(route.km[i]);
      if (x - lastX < 1 && i < n - 1) continue;
      ctx.lineTo(x, py(route.ele[i]));
      lastX = x;
    }
    ctx.lineTo(px(total), PROF.y + PROF.h);
    ctx.lineTo(px(0), PROF.y + PROF.h);
    ctx.closePath();
    ctx.fillStyle = C.panel;
    ctx.fill();
    ctx.strokeStyle = C.ink3;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Footer
    ctx.fillStyle = C.y;
    ctx.fillRect(0, VH - 112, VW, 5);
    ctx.font = `600 28px ${SANS}`;
    ctx.fillStyle = C.ink;
    ctx.fillText(`${location.host}${location.pathname.replace(/\/$/, '')}`, PAD, VH - 56);
    ctx.font = `400 20px ${SANS}`;
    ctx.fillStyle = C.ink3;
    ctx.textAlign = 'right';
    ctx.fillText('Posisi antar-checkpoint diperkirakan', VW - PAD, VH - 56);
    ctx.textAlign = 'left';
  }

  const states: TrackState[] = new Array(tracks.length);
  const lastScanOf = (tr: Track) => tr.ts[tr.ts.length - 1];

  function marker(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = C.bg;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function where(tr: Track, st: TrackState, rank: number, of: number): string {
    // With seconds: rounded to the minute, a finish 2 s inside the cut-off reads as on it.
    if (st.phase === 'finished') return `Finish ${dur(tr.ts[tr.ts.length - 1])}`;
    if (st.phase === 'stopped') return `Berhenti di ${race.gates[tr.gates[tr.gates.length - 1]].name}`;
    if (st.phase === 'before') return 'Menunggu start';
    return `Posisi ${num(rank)} dari ${num(of)}`;
  }

  function draw(ctx: CanvasRenderingContext2D, frame: number) {
    const t = timeAt(frame);
    ctx.drawImage(bg, 0, 0);
    for (let i = 0; i < tracks.length; i++) states[i] = trackAt(tracks[i], t);
    const pts = states.map((st) => pointAtEffort(route, st.e));

    // Clock
    ctx.font = `700 132px ${DISPLAY}`;
    ctx.fillStyle = C.y;
    const ck = clock(race.gun, t, multi);
    ctx.fillText(ck, PAD - 3, CLOCK_Y);
    const cw = ctx.measureText(ck).width;
    ctx.font = `500 30px ${SANS}`;
    ctx.fillStyle = C.ink2;
    ctx.fillText('WIB', PAD + cw + 20, CLOCK_Y - 62);
    ctx.fillText(t >= 0 ? `${dur(t, false)} sejak gun start` : 'sebelum gun start', PAD + cw + 20, CLOCK_Y - 18);

    // Field on the map and the profile
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const ph = states[i].phase;
        if ((pass === 0) !== (ph === 'finished') || ph === 'stopped') continue;
        const [x, y] = mapAt(pts[i].at);
        const j = (i * 2.39996) % (Math.PI * 2);
        const d = 4 * (((i * 7919) % 13) / 13);
        ctx.moveTo(x + Math.cos(j) * d + 4.5, y + Math.sin(j) * d);
        ctx.arc(x + Math.cos(j) * d, y + Math.sin(j) * d, 4.5, 0, Math.PI * 2);
        const yp = py(pts[i].ele) - 5 - ((i * 7) % 6) * 3;
        ctx.moveTo(px(pts[i].km) + 3.5, yp);
        ctx.arc(px(pts[i].km), yp, 3.5, 0, Math.PI * 2);
      }
      ctx.globalAlpha = pass === 0 ? 0.25 : 0.85;
      ctx.fillStyle = C.ink2;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The members: a trail for a single runner, then markers back to front.
    if (!group) {
      const at = pts[idx[0]].at;
      ctx.beginPath();
      ctx.moveTo(rx[0], ry[0]);
      for (let i = 1; i <= Math.floor(at); i++) ctx.lineTo(rx[i], ry[i]);
      ctx.lineTo(...mapAt(at));
      ctx.strokeStyle = C.y;
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    for (let k = idx.length - 1; k >= 0; k--) {
      const p = pts[idx[k]];
      const [x, y] = mapAt(p.at);
      marker(ctx, x, y, group ? 13 : 16, colorOf(k));
      marker(ctx, px(p.km), py(p.ele) - 4, 9, colorOf(k));
    }
    // Labels on top of every marker; a label that would cover another moves down a line,
    // with a thin leader back to its marker.
    ctx.font = `600 27px ${SANS}`;
    ctx.lineJoin = 'round';
    const placed: { x0: number; x1: number; y: number }[] = [];
    for (let k = 0; k < idx.length; k++) {
      const [x, y] = mapAt(pts[idx[k]].at);
      const name = shortName(members[k].name);
      const w = ctx.measureText(name).width;
      const right = x < MAP.x + MAP.w - 220;
      const x0 = right ? x + 24 : x - 24 - w;
      const taken = (ly: number) => placed.some((p) => Math.abs(p.y - ly) < 32 && p.x0 < x0 + w && x0 < p.x1);
      let ly = y + 9;
      while (taken(ly)) ly += 32;
      // Near the bottom of the map the stack grows upward instead, clear of the profile.
      if (ly > MAP.y + MAP.h + 20) for (ly = y + 9 - 32; taken(ly); ly -= 32);
      placed.push({ x0, x1: x0 + w, y: ly });
      if (ly !== y + 9) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(right ? x0 - 6 : x0 + w + 6, ly - 9);
        ctx.strokeStyle = colorOf(k);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.lineWidth = 7;
      ctx.strokeStyle = C.bg;
      ctx.strokeText(name, x0, ly);
      ctx.fillStyle = C.ink;
      ctx.fillText(name, x0, ly);
    }

    // Standings of the members at time t
    const order = standings(tracks, states);
    const rankOf = new Map(order.map((o, r) => [o.track, r + 1]));
    if (group) {
      const colW = (VW - PAD * 2) / 2;
      const rows = idx
        .map((i, k) => ({ i, k, rank: rankOf.get(tracks[i]) ?? Infinity }))
        .sort((a, b) => a.rank - b.rank);
      drawLabel(ctx, 'Urutan grup', PAD, INFO_Y - 22);
      rows.forEach((r, j) => {
        const x = PAD + Math.floor(j / 4) * colW;
        const y = INFO_Y + 24 + (j % 4) * 42;
        ctx.fillStyle = colorOf(r.k);
        ctx.beginPath();
        ctx.arc(x + 10, y - 10, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 28px ${SANS}`;
        ctx.fillStyle = C.ink;
        const nm = shortName(members[r.k].name);
        ctx.fillText(nm, x + 32, y);
        const w = ctx.measureText(nm).width;
        ctx.font = `400 24px ${SANS}`;
        ctx.fillStyle = C.ink2;
        const st = states[r.i];
        const tail =
          st.phase === 'finished'
            ? `#${num(r.rank)} · finish ${dur(lastScanOf(tracks[r.i]))}`
            : st.phase === 'moving'
              ? `#${num(r.rank)} · KM ${num(pts[r.i].km, 1)}`
              : st.phase === 'stopped'
                ? 'berhenti'
                : 'belum start';
        ctx.fillText(tail, x + 44 + w, y);
      });
    } else {
      const i = idx[0];
      const st = states[i];
      const rank = rankOf.get(tracks[i]) ?? 0;
      drawLabel(ctx, `KM ${num(pts[i].km, 1)}${st.phase === 'moving' && st.next !== null ? ` · menuju ${race.gates[st.next].name}` : ''}`, PAD, INFO_Y - 22);
      ctx.font = `700 92px ${DISPLAY}`;
      ctx.fillStyle = C.ink;
      ctx.fillText(where(tracks[i], st, rank, order.length).toUpperCase(), PAD, INFO_Y + 84);
    }

    // Progress
    const prog = Math.min(1, Math.max(0, (frame - INTRO) / ANIM));
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD, VH - 140, VW - PAD * 2, 6);
    ctx.fillStyle = C.y;
    ctx.fillRect(PAD, VH - 140, (VW - PAD * 2) * prog, 6);
  }

  const frames = INTRO + ANIM + HOLD;
  return { frames, seconds: frames / FPS, draw };
}

/** The best format this browser can record: MP4 where possible (Safari, recent Chrome), else WebM. */
export function videoFormat(): { mime: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
  const options = [
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mime = options.find((m) => MediaRecorder.isTypeSupported(m));
  return mime ? { mime, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
}

/** Plays the scene into the canvas in real time while recording it. */
export async function record(
  cv: HTMLCanvasElement,
  scene: Scene,
  onProgress: (f: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const fmt = videoFormat();
  if (!fmt) throw new Error('Browser ini belum bisa merekam video.');
  const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
  scene.draw(ctx, 0);
  const stream = cv.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((ok) => (rec.onstop = () => ok()));
  rec.start(1000);
  const start = performance.now();
  try {
    for (let f = 0; f < scene.frames; f++) {
      if (signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
      scene.draw(ctx, f);
      track.requestFrame();
      onProgress((f + 1) / scene.frames);
      const wait = start + ((f + 1) * 1000) / FPS - performance.now();
      await new Promise((ok) => setTimeout(ok, Math.max(0, wait)));
    }
  } finally {
    rec.stop();
    track.stop();
    await stopped;
  }
  return new Blob(chunks, { type: fmt.mime.split(';')[0] });
}
