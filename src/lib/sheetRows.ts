// Rows for the timesheet exports (one worker's month, and the whole company's month).
// Hours are decimal numbers so they can be added up in Excel.
import { db } from '../data/store';
import { t, type TKey } from '../i18n';
import { dayName, dow, fmtT } from './format';
import type { Cell } from './exports';
import type { DayCalc, MonthTotals, Status, Worker } from './types';

export const hrs = (m: number) => Math.round((m / 60) * 100) / 100;
export const statusText = (st: Status) => t(('st_' + st) as TKey);
export const leaveText = (k: string | null | undefined) => (k ? t(('leave_' + k) as TKey) : '');

/** Short code for the month grid: P present, L late, H half day, A absent, LV leave, PH holiday, OFF, M missing check-out. */
export function dayCode(c: DayCalc): string {
  const m: Partial<Record<Status, TKey>> = {
    present: 'code_present', late: 'code_late', half: 'code_half', absent: 'code_absent', leave: 'code_leave', holiday: 'code_holiday',
    off: 'code_off', missing: 'code_missing', onsite: 'code_present', workedoff: 'code_workedoff', notin: 'code_absent',
  };
  const k = m[c.status];
  return k ? t(k) : '';
}

export const dayHeader = (): Cell[] => [
  t('date'), t('day'), t('status'), t('check_in'), t('check_out'), t('break_h'), t('worked_h'), t('normal_h'), t('overtime_h'), t('in_site_col'), t('note'),
];
export function dayRow(c: DayCalc): Cell[] {
  const r = c.rec;
  const notes = [r?.kind === 'leave' ? leaveText(r.leave) : '', c.holiday?.name ?? '', r?.note ?? '', r?.edited ? t('edited') : ''].filter(Boolean).join(' · ');
  return [
    c.date, dayName(dow(c.date)), statusText(c.status), c.inMin != null ? fmtT(c.inMin) : '', c.outMin != null && !c.onsite ? fmtT(c.outMin) : '',
    c.breakMin ? hrs(c.breakMin) : '', c.netMin ? hrs(c.netMin) : '', c.normalMin ? hrs(c.normalMin) : '', c.otMin ? hrs(c.otMin) : '',
    r?.inSite ? db.siteMap[r.inSite]?.name ?? '' : '', notes,
  ];
}

export const totalsHeader = (): Cell[] => [
  t('employee_no'), t('full_name'), t('trade'), t('site'), t('days_present'), t('days_late'), t('days_half'), t('days_absent'),
  t('days_leave'), t('days_holiday'), t('days_missing'), t('paid_days'), t('normal_h'), t('ot_workday_h'), t('ot_offday_h'), t('overtime_h'), t('total_h'),
];
export function totalsRow(w: Worker, x: MonthTotals): Cell[] {
  return [
    w.code, w.name, w.trade, db.siteMap[w.siteId]?.name ?? '', x.present, x.late, x.half, x.absent, x.leave, x.holiday, x.missing,
    x.paid, hrs(x.normal), hrs(x.otWork), hrs(x.otOff), hrs(x.ot), hrs(x.total),
  ];
}

/** Explains the letters used in the month grid. */
export const legendRows = (): Cell[][] => [
  [], [t('legend')],
  ...(['present', 'late', 'half', 'absent', 'leave', 'holiday', 'off', 'missing', 'workedoff'] as Status[])
    .map((s) => [dayCode({ status: s } as DayCalc), statusText(s)]),
];

