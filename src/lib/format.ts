// Date and time helpers. Dates are 'YYYY-MM-DD' strings, times are minutes after midnight.

export const pad = (n: number) => String(n).padStart(2, '0');
export const dkey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const dParse = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const dow = (k: string) => dParse(k).getDay();
export const addDays = (k: string, n: number) => { const d = dParse(k); d.setDate(d.getDate() + n); return dkey(d.getFullYear(), d.getMonth(), d.getDate()); };
export const daysIn = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthName = (ym: string) => { const [y, m] = ym.split('-').map(Number); return MON[m - 1] + ' ' + y; };
export const fmtDate = (k: string) => { const d = dParse(k); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`; };
export const fmtShort = (k: string) => { const d = dParse(k); return `${d.getDate()} ${MON[d.getMonth()].slice(0, 3)}`; };
export const fmtT = (m: number | null | undefined) => {
  if (m == null) return '—';
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h % 12 || 12}:${pad(mm)} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const fmtH = (m: number, dash?: boolean) => { if (!m) return dash ? '–' : '0'; return String(+(m / 60).toFixed(2)); };
export const fmtHM = (m: number) => { m = Math.max(0, Math.round(m)); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
export const toMin = (s: string) => { if (!s) return null; const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const fromMin = (m: number | null | undefined) => (m == null ? '' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
export const fmtDist = (m: number) => (m < 1000 ? m + ' m' : m < 100000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 1000).toLocaleString() + ' km');
export const initials = (n: string) => n.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export function haversine(a: number, b: number, c: number, d: number) {
  const R = 6371000, rad = (x: number) => (x * Math.PI) / 180, dl = rad(c - a), dn = rad(d - b);
  const x = Math.sin(dl / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dn / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

export function hstr(s: string | number) {
  let h = 2166136261; s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
