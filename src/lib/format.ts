// Date, time and number display, in English or Arabic.
// Dates are 'YYYY-MM-DD' strings; times are minutes after a day's midnight.
import { getLang } from '../i18n';

export const pad = (n: number) => String(n).padStart(2, '0');
export const dParse = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const dKey = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const dow = (k: string) => dParse(k).getUTCDay();
export const addDays = (k: string, n: number) => { const d = dParse(k); d.setUTCDate(d.getUTCDate() + n); return dKey(d); };
export const daysBetween = (a: string, b: string) => Math.round((dParse(b).getTime() - dParse(a).getTime()) / 86400000);
export const daysIn = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DOW_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DOW_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const ar = () => getLang() === 'ar';
export const monthNames = () => (ar() ? MON_AR : MON_EN);
export const dayName = (i: number, long = false) => (ar() ? DOW_AR[i] : long ? DOWL_EN[i] : DOW_EN[i]);

export const monthName = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${monthNames()[m - 1]} ${y}`; };
export const fmtDate = (k: string) => { const d = dParse(k); return `${dayName(d.getUTCDay())} ${d.getUTCDate()} ${monthNames()[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const fmtDateLong = (k: string) => {
  const d = dParse(k);
  return `${dayName(d.getUTCDay(), true)}${ar() ? '،' : ','} ${d.getUTCDate()} ${monthNames()[d.getUTCMonth()]}`;
};
/** 30 Apr 2025 (for tables). */
export const fmtDayMonthYear = (k: string) => {
  const d = dParse(k), m = monthNames()[d.getUTCMonth()];
  return `${d.getUTCDate()} ${ar() ? m : m.slice(0, 3)} ${d.getUTCFullYear()}`;
};
export const fmtShort = (k: string) => {
  const d = dParse(k), m = monthNames()[d.getUTCMonth()];
  return `${d.getUTCDate()} ${ar() ? m : m.slice(0, 3)}`;
};

/** 7:05 AM, or 7:05 ص in Arabic. Minutes past 24 h wrap to the next morning. */
export const fmtT = (m: number | null | undefined) => {
  if (m == null) return '—';
  const h = Math.floor(m / 60) % 24, mm = ((m % 60) + 60) % 60;
  const am = h < 12;
  return `${h % 12 || 12}:${pad(mm)} ${ar() ? (am ? 'ص' : 'م') : am ? 'AM' : 'PM'}`;
};
/** Hours with up to 2 decimals: 8, 7.5, 0.25. */
export const fmtH = (m: number, dash?: boolean) => { if (!m) return dash ? '–' : '0'; return String(+(m / 60).toFixed(2)); };
/** 8h 05m / 8س 05د */
export const fmtHM = (m: number) => { m = Math.max(0, Math.round(m)); return ar() ? `${Math.floor(m / 60)}س ${pad(m % 60)}د` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
export const toMin = (s: string) => { if (!s) return null; const [h, m] = s.split(':').map(Number); if (isNaN(h) || isNaN(m)) return null; return h * 60 + m; };
export const fromMin = (m: number | null | undefined) => (m == null ? '' : `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`);
export const initials = (n: string) => n.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const num = (n: number) => n.toLocaleString('en-US');

/** A short "x minutes ago" for last-seen times. */
export function ago(iso: string | null, nowMs: number): string {
  if (!iso) return '';
  const s = Math.max(0, (nowMs - new Date(iso).getTime()) / 1000);
  const a = ar();
  if (s < 90) return a ? 'الآن' : 'just now';
  if (s < 3600) return a ? `قبل ${Math.round(s / 60)} دقيقة` : `${Math.round(s / 60)} min ago`;
  if (s < 86400) return a ? `قبل ${Math.round(s / 3600)} ساعة` : `${Math.round(s / 3600)} h ago`;
  return a ? `قبل ${Math.round(s / 86400)} يوم` : `${Math.round(s / 86400)} days ago`;
}
