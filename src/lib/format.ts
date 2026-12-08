const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const WIB = 7 * 3600 * 1000;

/** 4:05:12 */
export function dur(s: number | null | undefined, withSeconds = true): string {
  if (s == null) return '–';
  const neg = s < 0;
  let x = Math.round(Math.abs(s));
  if (!withSeconds) x = Math.round(x / 60) * 60;
  const h = Math.floor(x / 3600);
  const m = Math.floor((x % 3600) / 60);
  const sec = x % 60;
  const body = withSeconds ? `${h}:${pad(m)}:${pad(sec)}` : `${h}:${pad(m)}`;
  return (neg ? '−' : '') + body;
}

/** Compact minutes for deltas: "+12 mnt", "−1 j 05 mnt" */
export function delta(s: number): string {
  const sign = s > 0 ? '+' : s < 0 ? '−' : '±';
  const m = Math.round(Math.abs(s) / 60);
  if (m < 60) return `${sign}${m} mnt`;
  return `${sign}${Math.floor(m / 60)} j ${pad(m % 60)} mnt`;
}

/** WIB clock for a time measured from the gun: "05:20", or "Sab 05:20" when days differ. */
export function clock(gun: number, s: number | null | undefined, withDay = false): string {
  if (s == null) return '–';
  const d = new Date(toMinute(gun + s * 1000) + WIB);
  const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return withDay ? `${DAYS[d.getUTCDay()]} ${hm}` : hm;
}

/** Whether a race spans more than one calendar day (WIB). */
export function multiDay(gun: number, last: number): boolean {
  const a = new Date(gun + WIB);
  const b = new Date(gun + last * 1000 + WIB);
  return a.getUTCDate() !== b.getUTCDate();
}

export function gunLabel(gun: number): string {
  const d = new Date(toMinute(gun) + WIB);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const long = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return `${long[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
}

export function pct(x: number, digits = 0): string {
  return `${(x * 100).toFixed(digits).replace('.', ',')}%`;
}

export function num(x: number, digits = 0): string {
  return x.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function km(x: number | null): string {
  return x == null ? '' : `KM ${String(x).replace('.', ',')}`;
}

/** Parse "h:mm" or "hh:mm" (or "h.mm") into seconds. */
export function parseHM(v: string): number | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(v);
  if (!m) return null;
  const h = +m[1];
  const min = +m[2];
  if (min > 59) return null;
  return h * 3600 + min * 60;
}

/** Round epoch ms to the nearest minute (the 80K/120K guns fired at hh:59:59). */
function toMinute(ms: number): number {
  return Math.round(ms / 60000) * 60000;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export const STATUS_LABEL: Record<string, string> = {
  F: 'Finish',
  D: 'DNF',
  O: 'Lewat COT',
  R: 'Tidak tercatat finish',
};

export const SEX_LABEL = { m: 'Pria', f: 'Wanita' } as const;
