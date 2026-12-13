// The company clock. All offices share one time zone (app_settings.timezone),
// so "today" and "now" are the same for everyone, wherever their browser is.
import { db } from '../data/store';
import { pad } from './format';

function parts(tz: string) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') };
}

function safeParts() {
  try { return parts(db.tz); } catch { return parts('UTC'); }
}

/** Today in company time, 'YYYY-MM-DD'. */
export function today() { const p = safeParts(); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; }
/** Seconds since midnight, company time. */
export function nowSec() { const p = safeParts(); return p.h * 3600 + p.mi * 60 + p.s; }
export const curMin = () => Math.floor(nowSec() / 60);

/** Months with attendance data: the May 2026 paper sample, and the current month. */
export function months() {
  const cur = today().slice(0, 7);
  return cur > '2026-05' ? ['2026-05', cur] : ['2026-05'];
}
export const lastMonth = () => { const m = months(); return m[m.length - 1]; };

export function fmtClock() {
  const s = nowSec(), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return `${pad(h % 12 || 12)}:${pad(m)}:${pad(ss)} ${h >= 12 ? 'PM' : 'AM'}`;
}
export function greeting() { const h = Math.floor(nowSec() / 3600); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
