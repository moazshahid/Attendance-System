// The company clock. All sites share one time zone (app_settings.timezone), and the time
// comes from the server (corrected once on load), so a wrong phone clock does not matter.
import { pad, daysBetween } from './format';

// The last known difference from the server clock is kept on the device, so a gate phone
// that opens the app without internet still stamps offline scans with the corrected time.
const OFFSET_KEY = 'att-clock-offset';
let offsetMs = (() => { try { const v = Number(localStorage.getItem(OFFSET_KEY)); return Number.isFinite(v) ? v : 0; } catch { return 0; } })();
let tz = 'Asia/Dubai';

export const setServerOffset = (ms: number) => {
  if (!Number.isFinite(ms)) return;
  offsetMs = ms;
  try { localStorage.setItem(OFFSET_KEY, String(Math.round(ms))); } catch { /* storage blocked */ }
};
export const getServerOffset = () => offsetMs;
export const setTimezone = (z: string) => { if (z) tz = z; };
export const getTimezone = () => tz;
/** Milliseconds since 1970 by the server's clock. */
export const nowMs = () => Date.now() + offsetMs;

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsAt(ms: number) {
  let f = fmtCache.get(tz);
  if (!f) {
    const opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    try { f = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz }); } catch { f = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }); }
    fmtCache.set(tz, f);
  }
  const p = f.formatToParts(new Date(ms));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour') % 24, mi: g('minute'), s: g('second') };
}

/** Company date for a moment, 'YYYY-MM-DD'. */
export const dateAt = (ms: number) => { const p = partsAt(ms); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };
/** Today in company time. */
export const today = () => dateAt(nowMs());
export const thisMonth = () => today().slice(0, 7);
/** Minutes since company midnight, now. */
export const curMin = () => { const p = partsAt(nowMs()); return p.h * 60 + p.mi; };
/** Minutes since company midnight at a moment (ms or ISO string). */
export const minAt = (at: number | string) => { const p = partsAt(typeof at === 'string' ? new Date(at).getTime() : at); return p.h * 60 + p.mi; };
export const nowSec = () => { const p = partsAt(nowMs()); return p.h * 3600 + p.mi * 60 + p.s; };

/** Minutes from the start of `day` (company time) to the moment `iso`. Passes 1440 for night shifts. */
export function minOfDay(iso: string, day: string): number {
  const p = partsAt(new Date(iso).getTime());
  return daysBetween(day, `${p.y}-${pad(p.mo)}-${pad(p.d)}`) * 1440 + p.h * 60 + p.mi;
}

/** The moment `min` minutes after the start of `day` in company time, as an ISO string. */
export function atDayMin(day: string, min: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, min);
  // Find the UTC moment whose company wall-clock time is `wall` (twice, for daylight saving).
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsAt(guess);
    guess += wall - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  }
  return new Date(guess).toISOString();
}
