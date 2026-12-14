// Attendance rules: turns a worker's stored day into a status, working hours and overtime.
// Every number on every screen and export comes from here.
import { db, getAtt } from '../data/store';
import { curMin, today } from './clock';
import { addDays, daysIn, dow, pad } from './format';
import type { Att, DayCalc, DayKind, Holiday, MonthTotals, Sheet, Worker } from './types';

/** A check-in older than this with no check-out is "missing check-out", not "on site". */
export const OPEN_SHIFT_MIN = 20 * 60;

export function holidayOn(date: string, siteId: string): Holiday | null {
  for (const h of db.holidays) {
    if (h.sites && !h.sites.includes(siteId)) continue;
    if (h.yearly) {
      const md = date.slice(5), a = h.from.slice(5), b = h.to.slice(5);
      if (a <= b ? md >= a && md <= b : md >= a || md <= b) return h;
    } else if (date >= h.from && date <= h.to) return h;
  }
  return null;
}
export const isWorkDay = (date: string) => !!db.settings.rules.workDays[dow(date)];
export function dayKind(date: string, siteId: string): { kind: DayKind; holiday: Holiday | null } {
  const h = holidayOn(date, siteId);
  if (h) return { kind: 'holiday', holiday: h };
  return { kind: isWorkDay(date) ? 'work' : 'off', holiday: null };
}

/** Is this record a shift still open now (checked in, not out, started under 20 hours ago)? */
export function isOpenNow(rec: Att | undefined): boolean {
  if (!rec || rec.kind !== 'work' || rec.in == null || rec.out != null) return false;
  const T = today();
  if (rec.d !== T && rec.d !== addDays(T, -1)) return false;
  const nowRel = curMin() + (rec.d === T ? 0 : 1440);
  return nowRel - rec.in < OPEN_SHIFT_MIN && nowRel >= rec.in;
}

export function calcDay(w: Worker, date: string, rec: Att | undefined = getAtt(w.id, date)): DayCalc {
  const R = db.settings.rules, T = today();
  const { kind, holiday } = dayKind(date, w.siteId);
  const off = kind !== 'work';
  const workday = isWorkDay(date);
  const r: DayCalc = {
    w, date, kind, holiday, rec, status: 'absent', paid: 0, inMin: null, outMin: null,
    breakMin: 0, netMin: 0, normalMin: 0, otMin: 0, late: false, onsite: false, missing: false,
  };
  const employed = (!w.joinedOn || date >= w.joinedOn) && (!w.leftOn || date <= w.leftOn);

  if (rec && rec.kind === 'work' && rec.in != null) {
    r.inMin = rec.in;
    let out = rec.out;
    if (out == null) {
      if (isOpenNow(rec)) { r.onsite = true; out = curMin() + (rec.d === T ? 0 : 1440); }
      else r.missing = true;
    }
    if (!r.missing && out != null) {
      r.outMin = out;
      const gross = Math.max(0, out - rec.in);
      r.breakMin = gross > R.autoBreakAfter ? Math.min(R.breakMin, gross) : 0;
      r.netMin = Math.max(0, gross - r.breakMin);
      if (off) { r.normalMin = 0; r.otMin = Math.floor(r.netMin / R.otBlock) * R.otBlock; }
      else { r.normalMin = Math.min(r.netMin, R.normalMin); r.otMin = Math.floor(Math.max(0, r.netMin - R.normalMin) / R.otBlock) * R.otBlock; }
    }
    r.late = !off && rec.in > R.lateAfter;
    if (r.missing) r.status = 'missing';
    else if (r.onsite) r.status = 'onsite';
    else if (off) r.status = 'workedoff';
    else if (r.netMin < R.halfBelow) r.status = 'half';
    else r.status = r.late ? 'late' : 'present';
    if (kind === 'holiday') r.paid = workday ? 1 : 0;
    else if (kind === 'off') r.paid = 0;
    else r.paid = r.status === 'half' ? 0.5 : 1;
    return r;
  }
  if (date > T) { r.status = 'future'; return r; }
  if (!employed) { r.status = 'notyet'; return r; }
  if (rec && rec.kind === 'leave') {
    r.status = kind === 'holiday' ? 'holiday' : off ? 'off' : 'leave';
    r.paid = workday && (kind === 'holiday' || rec.leave !== 'unpaid') ? 1 : 0;
    return r;
  }
  if (kind === 'holiday') { r.status = 'holiday'; r.paid = workday ? 1 : 0; return r; }
  if (kind === 'off') { r.status = 'off'; return r; }
  r.status = date === T && !(rec && rec.kind === 'absent') ? 'notin' : 'absent';
  return r;
}

export function emptyTotals(): MonthTotals {
  return { present: 0, late: 0, half: 0, absent: 0, leave: 0, holiday: 0, missing: 0, worked: 0, workDays: 0, paid: 0, normal: 0, otWork: 0, otOff: 0, ot: 0, total: 0 };
}

export function addDay(t: MonthTotals, r: DayCalc) {
  if (r.status === 'future' || r.status === 'notyet') return;
  if (r.kind === 'work') t.workDays++;
  if (r.inMin != null) t.worked++;
  t.paid += r.paid;
  t.normal += r.normalMin;
  if (r.kind === 'work') t.otWork += r.otMin; else t.otOff += r.otMin;
  switch (r.status) {
    case 'present': case 'onsite': t.present++; break;
    case 'late': t.present++; t.late++; break;
    case 'half': t.half++; break;
    case 'absent': t.absent++; break;
    case 'leave': t.leave++; break;
    case 'holiday': t.holiday++; break;
    case 'missing': t.missing++; break;
    default: break;
  }
  if (r.status === 'onsite' && r.late) t.late++;
}
export function finish(t: MonthTotals) { t.ot = t.otWork + t.otOff; t.total = t.normal + t.ot; return t; }

/** One worker's month. */
export function sheet(w: Worker, ym: string): Sheet {
  const n = daysIn(ym), days: DayCalc[] = [], t = emptyTotals();
  for (let d = 1; d <= n; d++) {
    const r = calcDay(w, `${ym}-${pad(d)}`);
    days.push(r);
    addDay(t, r);
  }
  return { days, t: finish(t) };
}

/** Overtime value in "normal hours", using the pay rates in Settings. */
export const otValue = (t: MonthTotals) => t.otWork * db.settings.rules.rateWork + t.otOff * db.settings.rules.rateOff;

export const LEAVE_TYPES = ['sick', 'annual', 'unpaid', 'other'] as const;
