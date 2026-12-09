// Shareable report card: a 1080×1920 PNG (story size) drawn on a canvas, in the site's
// black-and-yellow look. It is always dark, whatever the page theme.

export interface CardStat {
  label: string;
  value: string;
  sub?: string;
}

export interface CardData {
  cat: string;
  name: string;
  /** "BIB 5001 · Pria" */
  meta: string;
  /** Kicker above the big value: "Waktu resmi" or "Status". */
  heroLabel: string;
  hero: string;
  heroSub: string;
  stats: CardStat[];
  /** Position at each gate, null when not scanned. */
  ranks: (number | null)[];
  field: number[];
  gates: string[];
  /** Plain-text highlights, at most three are drawn. */
  facts: string[];
  /** Badge titles, drawn as chips under the stats. */
  badges?: string[];
  url: string;
}

const W = 1080;
const H = 1920;
const PAD = 84;
const C = {
  bg: '#111110',
  panel: '#1d1c1a',
  line: '#34322d',
  ink: '#f3f1ea',
  ink2: '#a9a59a',
  ink3: '#77736a',
  y: '#f5cd47',
  onY: '#161512',
};
const DISPLAY = '"Barlow Condensed", "IBM Plex Sans Condensed", sans-serif';
const SANS = '"IBM Plex Sans", system-ui, sans-serif';
const COND = '"IBM Plex Sans Condensed", "IBM Plex Sans", sans-serif';

async function fonts(): Promise<void> {
  if (!document.fonts) return;
  await Promise.all(
    [
      `700 100px ${DISPLAY}`,
      `600 100px ${DISPLAY}`,
      `400 30px ${SANS}`,
      `500 30px ${SANS}`,
      `600 30px ${SANS}`,
      `600 24px ${COND}`,
    ].map((f) => document.fonts.load(f).catch(() => [])),
  );
}

/** Largest font size (down to min) at which text fits maxWidth on at most `lines` lines. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, maxWidth: number, start: number, min: number, lines: number) {
  for (let px = start; px >= min; px -= 4) {
    ctx.font = font(px);
    const out = wrap(ctx, text, maxWidth);
    if (out.length <= lines) return { px, lines: out };
  }
  ctx.font = font(min);
  const out = wrap(ctx, text, maxWidth).slice(0, lines);
  const last = out.length - 1;
  while (ctx.measureText(out[last] + '…').width > maxWidth && out[last].length > 1) out[last] = out[last].slice(0, -1);
  out[last] += '…';
  return { px: min, lines: out };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !cur) cur = next;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = C.ink2) {
  ctx.font = `600 24px ${COND}`;
  ctx.fillStyle = color;
  ctx.letterSpacing = '3px';
  ctx.fillText(text.toUpperCase(), x, y);
  ctx.letterSpacing = '0px';
}

function mark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const k = s / 32;
  ctx.fillStyle = C.y;
  ctx.beginPath();
  ctx.roundRect(x, y, s, s, 7 * k);
  ctx.fill();
  ctx.fillStyle = C.onY;
  ctx.beginPath();
  ctx.moveTo(x + 4 * k, y + 25 * k);
  ctx.lineTo(x + 13 * k, y + 10 * k);
  ctx.lineTo(x + 17.5 * k, y + 17 * k);
  ctx.lineTo(x + 20.5 * k, y + 13 * k);
  ctx.lineTo(x + 28 * k, y + 25 * k);
  ctx.closePath();
  ctx.fill();
}

function rankChart(ctx: CanvasRenderingContext2D, d: CardData, x: number, y: number, w: number, h: number) {
  const pts = d.ranks.map((r, i) => ({ r, i })).filter((p): p is { r: number; i: number } => p.r !== null);
  if (pts.length < 2) return;
  const maxRank = Math.max(...d.field);
  const n = d.gates.length;
  const sx = (i: number) => x + (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const sy = (r: number) => y + ((r - 1) / Math.max(1, maxRank - 1)) * h;

  // Grid: top (1st), bottom (last) and a column per checkpoint.
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  for (const yy of [y, y + h]) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
  }
  ctx.setLineDash([4, 8]);
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.moveTo(sx(i), y);
    ctx.lineTo(sx(i), y + h);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = `500 22px ${SANS}`;
  ctx.fillStyle = C.ink3;
  ctx.textAlign = 'left';
  ctx.fillText('posisi 1', x, y - 14);
  ctx.fillText(`posisi ${maxRank.toLocaleString('id-ID')}`, x, y + h + 34);
  ctx.textAlign = 'right';
  ctx.fillText(d.gates[n - 1], x + w, y + h + 34);
  ctx.textAlign = 'left';

  ctx.strokeStyle = C.y;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach((p, k) => (k ? ctx.lineTo(sx(p.i), sy(p.r)) : ctx.moveTo(sx(p.i), sy(p.r))));
  ctx.stroke();
  for (const p of pts) {
    ctx.beginPath();
    ctx.arc(sx(p.i), sy(p.r), 9, 0, Math.PI * 2);
    ctx.fillStyle = C.y;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.bg;
    ctx.stroke();
  }
}

/** "Posisi 724 di Start → 901 di Finish" */
function rankCaption(d: CardData): string {
  const pts = d.ranks.map((r, i) => ({ r, i })).filter((p): p is { r: number; i: number } => p.r !== null);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const n = (x: number) => x.toLocaleString('id-ID');
  return `Posisi ${n(a.r)} di ${d.gates[a.i]}  →  ${n(b.r)} di ${d.gates[b.i]}`;
}

/** Badge chips in rows from (x, y = top); returns the height used, 0 without badges. */
function chips(ctx: CanvasRenderingContext2D, items: string[], x: number, y: number, maxW: number, px: number, rows: number): number {
  if (!items.length) return 0;
  const h = Math.round(px * 1.9);
  const gap = Math.round(px * 0.5);
  const padX = Math.round(px * 0.75);
  ctx.font = `600 ${px}px ${COND}`;
  ctx.letterSpacing = '1px';
  let cx = x;
  let row = 0;
  for (const raw of items) {
    const text = raw.toUpperCase();
    const w = ctx.measureText(text).width + padX * 2 + px * 0.9;
    if (cx > x && cx + w > x + maxW) {
      if (++row >= rows) break;
      cx = x;
    }
    const top = y + row * (h + gap);
    ctx.fillStyle = C.panel;
    ctx.strokeStyle = C.y;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx + 1.5, top + 1.5, w - 3, h - 3, h / 2);
    ctx.fill();
    ctx.stroke();
    // A small star before the title.
    const sx = cx + padX + px * 0.3;
    const sy = top + h / 2;
    const r = px * 0.3;
    ctx.fillStyle = C.y;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.fillText(text, cx + padX + px * 0.9, top + h / 2 + px * 0.36);
    cx += w + gap;
  }
  ctx.letterSpacing = '0px';
  return (row + 1) * h + row * gap;
}

export type CardFormat = 'story' | 'square';

export async function drawCard(d: CardData, format: CardFormat = 'story'): Promise<HTMLCanvasElement> {
  await fonts();
  if (format === 'square') return drawSquare(d);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  // Yellow rule under the masthead, as on the site.
  ctx.fillStyle = C.y;
  ctx.fillRect(0, 196, W, 8);

  // Masthead
  mark(ctx, PAD, 78, 72);
  ctx.font = `700 60px ${DISPLAY}`;
  ctx.fillStyle = C.ink;
  ctx.fillText('LAWU SPLITS', PAD + 96, 136);
  const bw = ctx.measureText('LAWU SPLITS').width;
  ctx.font = `600 36px ${DISPLAY}`;
  ctx.fillStyle = C.y;
  ctx.letterSpacing = '2px';
  ctx.fillText('SLU 2026', PAD + 96 + bw + 18, 136);
  ctx.letterSpacing = '0px';

  // Category tag
  let y = 290;
  ctx.font = `700 64px ${DISPLAY}`;
  const cw = ctx.measureText(d.cat).width + 44;
  ctx.fillStyle = C.y;
  ctx.fillRect(PAD, y - 58, cw, 78);
  ctx.fillStyle = C.onY;
  ctx.fillText(d.cat, PAD + 22, y + 2);
  label(ctx, 'Rapor pelari', PAD + cw + 24, y - 8, C.ink2);

  // Name
  y += 70;
  const nm = fit(ctx, d.name.toUpperCase(), (px) => `700 ${px}px ${DISPLAY}`, W - PAD * 2, 132, 76, 2);
  ctx.font = `700 ${nm.px}px ${DISPLAY}`;
  ctx.fillStyle = C.ink;
  for (const line of nm.lines) {
    y += nm.px * 0.92;
    ctx.fillText(line, PAD, y);
  }
  y += 56;
  ctx.font = `500 32px ${SANS}`;
  ctx.fillStyle = C.ink2;
  ctx.fillText(d.meta, PAD, y);

  // Hero value
  y += 96;
  label(ctx, d.heroLabel, PAD, y, C.y);
  y += 176;
  const hero = fit(ctx, d.hero, (px) => `700 ${px}px ${DISPLAY}`, W - PAD * 2, 200, 96, 1);
  ctx.font = `700 ${hero.px}px ${DISPLAY}`;
  ctx.fillStyle = C.y;
  ctx.fillText(hero.lines[0], PAD - 4, y);
  y += 54;
  ctx.font = `400 30px ${SANS}`;
  ctx.fillStyle = C.ink2;
  ctx.fillText(fit(ctx, d.heroSub, (px) => `400 ${px}px ${SANS}`, W - PAD * 2, 30, 24, 1).lines[0], PAD, y);

  // Stat row
  y += 56;
  const stats = d.stats.slice(0, 3);
  if (stats.length) {
    const colW = (W - PAD * 2) / stats.length;
    ctx.fillStyle = C.panel;
    ctx.fillRect(PAD, y, W - PAD * 2, 176);
    stats.forEach((s, i) => {
      const x = PAD + i * colW;
      if (i) {
        ctx.fillStyle = C.line;
        ctx.fillRect(x, y + 24, 2, 128);
      }
      label(ctx, s.label, x + 28, y + 50);
      ctx.font = `700 64px ${DISPLAY}`;
      ctx.fillStyle = C.ink;
      ctx.fillText(fit(ctx, s.value, (px) => `700 ${px}px ${DISPLAY}`, colW - 48, 64, 40, 1).lines[0], x + 28, y + 118);
      if (s.sub) {
        ctx.font = `400 23px ${SANS}`;
        ctx.fillStyle = C.ink2;
        ctx.fillText(fit(ctx, s.sub, (px) => `400 ${px}px ${SANS}`, colW - 48, 23, 18, 1).lines[0], x + 28, y + 154);
      }
    });
    y += 176;
  }
  const bh = chips(ctx, d.badges ?? [], PAD, y + 30, W - PAD * 2, 28, 2);
  if (bh) y += 30 + bh;

  // Facts are laid out first; the chart takes the room that is left.
  const LINE = 42;
  const bottom = H - 200;
  const facts = d.facts.slice(0, 3).map((f) => fit(ctx, f, (px) => `400 ${px}px ${SANS}`, W - PAD * 2 - 34, 31, 26, 2));
  const factH = () => facts.reduce((a, f) => a + f.lines.length * LINE + 22, 0);
  const CHART_MIN = 150;
  const chartExtra = 62 + 48 + 34 + 48 + 40; // kicker, gap, axis labels, caption, gap
  const hasChart = d.ranks.filter((r) => r !== null).length >= 2;
  while (facts.length && y + (hasChart ? chartExtra + CHART_MIN : 0) + 50 + factH() > bottom) facts.pop();

  if (hasChart) {
    const ch = Math.min(290, bottom - y - chartExtra - 50 - factH());
    label(ctx, 'Posisi di tiap checkpoint', PAD, y + 62);
    const top = y + 62 + 48;
    rankChart(ctx, d, PAD + 6, top, W - PAD * 2 - 12, ch);
    ctx.font = `500 28px ${SANS}`;
    ctx.fillStyle = C.ink;
    ctx.fillText(fit(ctx, rankCaption(d), (px) => `500 ${px}px ${SANS}`, W - PAD * 2, 28, 22, 1).lines[0], PAD, top + ch + 34 + 48);
    y = top + ch + 34 + 48;
  }

  y += 70;
  for (const f of facts) {
    ctx.fillStyle = C.y;
    ctx.fillRect(PAD, y - 22, 16, 6);
    ctx.font = `400 ${f.px}px ${SANS}`;
    ctx.fillStyle = C.ink;
    f.lines.forEach((l, i) => ctx.fillText(l, PAD + 34, y + i * LINE));
    y += f.lines.length * LINE + 22;
  }

  // Footer
  ctx.fillStyle = C.y;
  ctx.fillRect(0, H - 150, W, 6);
  ctx.font = `600 32px ${SANS}`;
  ctx.fillStyle = C.ink;
  ctx.fillText(d.url, PAD, H - 84);
  ctx.font = `400 23px ${SANS}`;
  ctx.fillStyle = C.ink3;
  ctx.fillText('Dihitung dari data live timing publik. Bukan hasil resmi penyelenggara.', PAD, H - 44);
  return cv;
}

/** The feed version, 1080×1080: the same content, without the position chart. */
function drawSquare(d: CardData): HTMLCanvasElement {
  const S = 1080;
  const P = 72;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, S, S);

  // Masthead, with the category tag on the right
  mark(ctx, P, 46, 54);
  ctx.font = `700 46px ${DISPLAY}`;
  ctx.fillStyle = C.ink;
  ctx.fillText('LAWU SPLITS', P + 72, 90);
  const bw = ctx.measureText('LAWU SPLITS').width;
  ctx.font = `600 28px ${DISPLAY}`;
  ctx.fillStyle = C.y;
  ctx.letterSpacing = '2px';
  ctx.fillText('SLU 2026', P + 72 + bw + 14, 90);
  ctx.letterSpacing = '0px';
  ctx.font = `700 50px ${DISPLAY}`;
  const cw = ctx.measureText(d.cat).width + 36;
  ctx.fillStyle = C.y;
  ctx.fillRect(S - P - cw, 40, cw, 64);
  ctx.fillStyle = C.onY;
  ctx.fillText(d.cat, S - P - cw + 18, 91);
  ctx.fillStyle = C.y;
  ctx.fillRect(0, 140, S, 6);

  // Name and meta
  let y = 186;
  label(ctx, 'Rapor pelari', P, y + 8);
  const nm = fit(ctx, d.name.toUpperCase(), (px) => `700 ${px}px ${DISPLAY}`, S - P * 2, 104, 60, 2);
  ctx.font = `700 ${nm.px}px ${DISPLAY}`;
  ctx.fillStyle = C.ink;
  y += 14;
  for (const line of nm.lines) {
    y += nm.px * 0.92;
    ctx.fillText(line, P, y);
  }
  y += 44;
  ctx.font = `500 28px ${SANS}`;
  ctx.fillStyle = C.ink2;
  ctx.fillText(d.meta, P, y);

  // Hero value with its label and the line under it
  y += 74;
  label(ctx, d.heroLabel, P, y, C.y);
  const hero = fit(ctx, d.hero, (px) => `700 ${px}px ${DISPLAY}`, S - P * 2, 150, 80, 1);
  y += hero.px * 0.86;
  ctx.font = `700 ${hero.px}px ${DISPLAY}`;
  ctx.fillStyle = C.y;
  ctx.fillText(hero.lines[0], P - 3, y);
  y += 46;
  ctx.fillStyle = C.ink2;
  ctx.fillText(fit(ctx, d.heroSub, (px) => `400 ${px}px ${SANS}`, S - P * 2, 27, 22, 1).lines[0], P, y);

  // Stat row
  y += 36;
  const stats = d.stats.slice(0, 3);
  if (stats.length) {
    const colW = (S - P * 2) / stats.length;
    ctx.fillStyle = C.panel;
    ctx.fillRect(P, y, S - P * 2, 146);
    stats.forEach((s, i) => {
      const x = P + i * colW;
      if (i) {
        ctx.fillStyle = C.line;
        ctx.fillRect(x, y + 22, 2, 102);
      }
      label(ctx, s.label, x + 24, y + 42);
      ctx.fillStyle = C.ink;
      ctx.fillText(fit(ctx, s.value, (px) => `700 ${px}px ${DISPLAY}`, colW - 40, 54, 34, 1).lines[0], x + 24, y + 98);
      if (s.sub) {
        ctx.fillStyle = C.ink2;
        ctx.fillText(fit(ctx, s.sub, (px) => `400 ${px}px ${SANS}`, colW - 40, 21, 17, 1).lines[0], x + 24, y + 128);
      }
    });
    y += 146;
  }
  const bh = chips(ctx, d.badges ?? [], P, y + 24, S - P * 2, 24, 1);
  if (bh) y += 24 + bh - 16;

  // As many facts as fit above the footer
  const LINE = 36;
  const bottom = S - 124;
  y += 56;
  for (const f of d.facts.slice(0, 2)) {
    const t = fit(ctx, f, (px) => `400 ${px}px ${SANS}`, S - P * 2 - 30, 27, 23, 2);
    if (y + (t.lines.length - 1) * LINE > bottom) break;
    ctx.fillStyle = C.y;
    ctx.fillRect(P, y - 19, 14, 5);
    ctx.font = `400 ${t.px}px ${SANS}`;
    ctx.fillStyle = C.ink;
    t.lines.forEach((l, i) => ctx.fillText(l, P + 30, y + i * LINE));
    y += t.lines.length * LINE + 18;
  }

  // Footer
  ctx.fillStyle = C.y;
  ctx.fillRect(0, S - 96, S, 5);
  ctx.font = `600 26px ${SANS}`;
  ctx.fillStyle = C.ink;
  ctx.fillText(d.url, P, S - 46);
  ctx.font = `400 19px ${SANS}`;
  ctx.fillStyle = C.ink3;
  ctx.textAlign = 'right';
  ctx.fillText('Data live timing publik, bukan hasil resmi.', S - P, S - 46);
  ctx.textAlign = 'left';
  return cv;
}

/** Shared with the replay video, which draws in the same look. */
export { C as CARD_COLORS, fonts as loadCardFonts, fit, label as drawLabel, mark as drawMark, DISPLAY, SANS };

export interface PaceBandData {
  cat: string;
  /** "11:30" */
  target: string;
  /** Gun and finish clock, "05:00" / "16:30" */
  start: string;
  finish: string;
  rows: { name: string; km: number | null; clock: string; elapsed: string; seg: string; limit?: string; tight?: boolean }[];
  basis: string;
  url: string;
}

/** A 1080×1920 pace band for the phone's lock screen: big clocks per checkpoint. */
export async function drawPaceBand(d: PaceBandData): Promise<HTMLCanvasElement> {
  await fonts();
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // The top of a lock screen holds the clock, so the content starts lower.
  let y = 330;
  ctx.font = `700 56px ${DISPLAY}`;
  const cw = ctx.measureText(d.cat).width + 40;
  ctx.fillStyle = C.y;
  ctx.fillRect(PAD, y - 52, cw, 70);
  ctx.fillStyle = C.onY;
  ctx.fillText(d.cat, PAD + 20, y + 2);
  label(ctx, 'Pace band · SLU', PAD + cw + 24, y - 8);
  y += 120;
  label(ctx, 'Target finish', PAD, y - 64, C.ink2);
  ctx.font = `700 120px ${DISPLAY}`;
  ctx.fillStyle = C.y;
  ctx.fillText(d.target, PAD - 3, y + 40);
  const tw = ctx.measureText(d.target).width;
  ctx.font = `500 30px ${SANS}`;
  ctx.fillStyle = C.ink2;
  ctx.fillText(`start ${d.start} · finish ${d.finish} WIB`, PAD + tw + 28, y + 36);
  y += 96;

  // Rows share the room left above the footer.
  const bottom = H - 210;
  const n = d.rows.length;
  const rowH = Math.min(118, Math.floor((bottom - y) / Math.max(1, n)));
  const big = Math.min(64, Math.round(rowH * 0.56));
  const small = Math.max(20, Math.min(26, Math.round(rowH * 0.22)));
  const clockX = W - PAD;
  ctx.fillStyle = C.line;
  ctx.fillRect(PAD, y, W - PAD * 2, 2);
  d.rows.forEach((r, i) => {
    const top = y + i * rowH;
    const base = top + rowH / 2 + big * 0.34;
    if (i % 2 === 1) {
      ctx.fillStyle = C.panel;
      ctx.fillRect(PAD - 20, top + 2, W - PAD * 2 + 40, rowH - 2);
    }
    const last = i === n - 1;
    ctx.textAlign = 'right';
    ctx.font = `700 ${big}px ${DISPLAY}`;
    ctx.fillStyle = last ? C.y : C.ink;
    ctx.fillText(r.clock, clockX, base);
    const clockW = ctx.measureText('00:00').width;
    ctx.textAlign = 'left';
    const nameW = W - PAD * 2 - clockW - 40;
    const nm = fit(ctx, r.name.toUpperCase(), (px) => `600 ${px}px ${DISPLAY}`, nameW, Math.round(big * 0.8), 26, 1);
    ctx.font = `600 ${nm.px}px ${DISPLAY}`;
    ctx.fillStyle = last ? C.y : C.ink;
    const sub = `${r.km != null ? `KM ${String(r.km).replace('.', ',')} · ` : ''}${r.elapsed} · +${r.seg}`;
    const twoLine = rowH >= 70;
    ctx.fillText(nm.lines[0], PAD, twoLine ? base - small * 0.9 : base);
    if (twoLine) {
      ctx.font = `400 ${small}px ${SANS}`;
      ctx.fillStyle = C.ink2;
      ctx.fillText(sub, PAD, base + small * 0.55);
      if (r.limit) {
        const sw = ctx.measureText(sub).width;
        if (r.tight) ctx.font = `600 ${small}px ${SANS}`;
        ctx.fillStyle = r.tight ? '#ff8a7a' : C.ink3;
        ctx.fillText(` · batas ${r.limit}`, PAD + sw, base + small * 0.55);
      }
    }
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD, top + rowH, W - PAD * 2, 2);
  });

  // Footer
  ctx.font = `400 24px ${SANS}`;
  ctx.fillStyle = C.ink3;
  ctx.fillText(fit(ctx, d.basis, (px) => `400 ${px}px ${SANS}`, W - PAD * 2, 24, 18, 1).lines[0], PAD, H - 160);
  ctx.fillStyle = C.y;
  ctx.fillRect(0, H - 128, W, 6);
  mark(ctx, PAD, H - 92, 44);
  ctx.font = `600 30px ${SANS}`;
  ctx.fillStyle = C.ink;
  ctx.fillText(d.url, PAD + 62, H - 58);
  return cv;
}

export function toBlob(cv: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('Gagal membuat gambar'))), 'image/png'));
}
