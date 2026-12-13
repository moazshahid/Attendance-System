// Attendance rules: turns raw check-in/out records into daily status, normal
// hours, overtime and paid days. Everything shown in the app comes from here.
import { CACHE, MCACHE, db } from '../data/store';
import { curMin, today } from './clock';
import { daysIn, dow, pad } from './format';
import type { DayCalc, DayType, Employee, Holiday, MonthTotals, Sheet } from './types';

export function holidayOn(date: string, oid: string): Holiday | null {
  for (const h of db.HOLIDAYS) {
    if (h.offices !== 'all' && !h.offices.includes(oid)) continue;
    if (h.yearly) { const md = date.slice(5); if (md >= h.from.slice(5) && md <= h.to.slice(5)) return h; }
    else if (date >= h.from && date <= h.to) return h;
  }
  return null;
}
export const isWorkDay = (date: string) => !!db.S.workDays[dow(date)];
export function dayType(date: string, oid: string): DayType {
  const h = holidayOn(date, oid);
  if (h) return { t: 'holiday', h };
  if (!isWorkDay(date)) return { t: 'off' };
  return { t: 'work' };
}

export function calcDay(emp: Employee, date: string): DayCalc {
  const S = db.S, TODAY = today();
  const ck = emp.id + '|' + date, isToday = date === TODAY;
  if (!isToday) { const c = CACHE.get(ck); if (c) return c; }
  const rec = db.REC.get(ck), dt = dayType(date, emp.officeId), off = dt.t !== 'work', nowM = curMin();
  const r: DayCalc = {
    emp, date, dt, off, rec, status: 'absent', paid: 0, inMin: null, outMin: null, breakMin: 0, netMin: 0, normalMin: 0,
    otFull: 0, otMin: 0, otPend: 0, late: false, outside: false, live: false, missing: false, flags: [], am: {}, pm: {}, workday: isWorkDay(date),
  };
  if (date > TODAY) r.status = 'future';
  else if (rec && rec.type === 'leave' && !dt.h) { r.status = 'leave'; r.paid = r.workday ? 1 : 0; r.leave = rec.leave; }
  else if (rec && rec.type === 'absent' && !off) r.status = 'absent';
  else if (rec && rec.type === 'work' && rec.in != null) {
    r.inMin = rec.in;
    let out = rec.out;
    if (out == null) { if (isToday) { out = Math.max(nowM, rec.in); r.live = true; } else r.missing = true; }
    if (!r.missing && out != null) {
      r.outMin = out;
      const gross = Math.max(0, out - rec.in);
      let br = 0;
      if (rec.bs != null) { const be = rec.be != null ? rec.be : r.live ? Math.max(nowM, rec.bs) : rec.bs; br = Math.max(0, Math.min(be - rec.bs, gross)); }
      else br = gross > S.autoBreakAfter ? S.breakEnd - S.breakStart : 0;
      r.breakMin = br; r.netMin = Math.max(0, gross - br);
      if (off) { r.normalMin = 0; r.otFull = Math.floor(r.netMin / S.otBlock) * S.otBlock; }
      else { r.normalMin = Math.min(r.netMin, S.normalMin); r.otFull = Math.floor(Math.max(0, r.netMin - S.normalMin) / S.otBlock) * S.otBlock; }
      if (r.otFull > S.otApproveAbove) {
        const it = db.OTMAP.get(ck);
        if (it && it.status === 'approved') r.otMin = r.otFull;
        else { r.otMin = S.otApproveAbove; r.otPend = r.otFull - S.otApproveAbove; r.otItem = it; }
      } else r.otMin = r.otFull;
    }
    r.late = !off && rec.in > S.lateAfter;
    const o = db.OFFMAP[emp.officeId];
    r.outside = !!(o && ((rec.li && rec.li.dist != null && rec.li.dist > o.radius) || (rec.lo && rec.lo.dist != null && rec.lo.dist > o.radius)));
    if (r.missing) r.status = 'missing';
    else if (off) r.status = 'workedoff';
    else if (r.live) r.status = 'live';
    else if (r.netMin < S.halfBelow) r.status = 'half';
    else r.status = r.late ? 'late' : 'present';
    if (dt.t === 'holiday') r.paid = r.workday ? 1 : 0;
    else if (dt.t === 'off') r.paid = 0;
    else r.paid = r.status === 'half' ? 0.5 : 1;
    if (r.late) r.flags.push('late');
    if (r.missing) r.flags.push('missing');
    if (r.outside) r.flags.push('outside');
    if (r.otMin > 0) r.flags.push('ot');
    if (r.otPend > 0) r.flags.push('otpend');
    if (rec.corrected) r.flags.push('corrected');
    if (rec.bs != null) { r.am = { in: rec.in, out: rec.bs }; r.pm = { in: rec.be, out: r.missing ? null : rec.out }; }
    else if (!r.missing && r.breakMin > 0 && rec.out != null && rec.out > S.breakEnd && rec.in < S.breakStart) { r.am = { in: rec.in, out: S.breakStart }; r.pm = { in: S.breakEnd, out: rec.out }; }
    else { r.am = { in: rec.in, out: r.missing || r.live ? null : rec.out }; r.pm = {}; }
  }
  else if (dt.t === 'holiday') { r.status = 'holiday'; r.paid = r.workday ? 1 : 0; }
  else if (dt.t === 'off') r.status = 'off';
  else if (isToday) r.status = 'notin';
  else r.status = 'absent';
  if (!isToday) CACHE.set(ck, r);
  return r;
}

export type Bucket = 'present' | 'late' | 'absent' | 'leave' | 'notin' | 'none';
export function bucket(r: DayCalc): Bucket {
  switch (r.status) {
    case 'leave': return 'leave';
    case 'absent': return 'absent';
    case 'notin': return 'notin';
    case 'off': case 'holiday': case 'future': return 'none';
    default: return r.late ? 'late' : 'present';
  }
}

export function sheet(emp: Employee, ym: string): Sheet {
  const S = db.S, cur = ym === today().slice(0, 7), ck = emp.id + '|' + ym;
  if (!cur) { const c = MCACHE.get(ck); if (c) return c; }
  const n = daysIn(ym), days: DayCalc[] = [];
  const t = { normal: 0, otWork: 0, otOff: 0, otPend: 0, paid: 0, present: 0, late: 0, absent: 0, leave: 0, half: 0, holiday: 0, missing: 0, outside: 0, worked: 0, workDays: 0 } as MonthTotals;
  for (let d = 1; d <= n; d++) {
    const date = ym + '-' + pad(d), r = calcDay(emp, date);
    days.push(r);
    if (r.status === 'future') continue;
    t.normal += r.normalMin; if (r.off) t.otOff += r.otMin; else t.otWork += r.otMin; t.otPend += r.otPend; t.paid += r.paid;
    if (r.inMin != null) t.worked++;
    if (r.workday && r.dt.t === 'work') t.workDays++;
    const b = bucket(r); if (b === 'present') t.present++; if (b === 'late') t.late++;
    if (r.status === 'absent') t.absent++; if (r.status === 'leave') t.leave++; if (r.status === 'half') t.half++;
    if (r.status === 'holiday') t.holiday++; if (r.status === 'missing') t.missing++; if (r.outside) t.outside++;
  }
  t.ot = t.otWork + t.otOff; t.total = t.normal + t.ot; t.wOT = t.otWork * S.rateWork + t.otOff * S.rateOff; t.wTotal = t.normal + t.wOT;
  const out = { days, t };
  if (!cur) MCACHE.set(ck, out);
  return out;
}

/** Fingerprint of a month's totals, stored with a sign-off to spot later changes. */
export const sigOf = (t: MonthTotals) => [t.normal, t.ot, t.paid].join('/');

export function managerOf(oid: string) {
  const o = db.OFFMAP[oid];
  return { id: o && o.managerId, name: 'Office Manager, ' + (o ? o.name : '') };
}

export const LEAVES = ['Sick leave', 'Casual leave', 'Annual leave'];
