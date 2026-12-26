// The monthly salary sheet, calculated the way NEC's own sheet does (November 2026 file).
//
// Each person has a monthly package (Basic, Transport, Housing, Mess). It is paid for the days
// worked out of 26 (Rules.payDays). Basic covers 26 days of 8 normal hours plus 2 overtime hours
// at 1.25, which is 273 "hours", so the part of Basic for normal hours is Basic x 208 / 273.
//
// For each site the person worked at in the month (one line each, like the sheet's split rows):
//   N  normal hours   = days x 8
//   O  overtime hours = days x 2 x 1.25 (built in) + extra hours x 1.25
//   P  holiday hours  = hours worked on Fridays and public holidays
//   R  basic earned   = ROUND(normal basic / 26 x days)
//   S  overtime pay   = ROUND(normal basic / 208 x O) + (Basic + Transport + Housing) / 260 x P
//   T  allowances     = ROUND((Transport + Housing) / 26 x days) + ROUND(Mess / days in month x mess days)
//   U  earned gross   = ROUND(R + S + T)
// For the person:
//   Net     = sum of U - training - insurance - advance - mess deduction + adjustment(+) - adjustment(-)
//   Payable = Net - already paid
// Rounding happens at the same steps as in the sheet, so the totals match it to the dirham.
import { db } from '../data/store';
import { calcDay } from './rules';
import { daysIn, pad } from './format';
import type { LineOverride, Package, PayEntry, PaySection, Rules, Worker } from './types';

/** Excel's ROUND to whole dirhams (halves away from zero), safe against 0.49999999 from floating point. */
export const xround = (n: number) => Math.sign(n) * Math.round(Math.abs(n) + 1e-9);
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PayLine {
  siteId: string;
  days: number; messDays: number; extraOt: number; holidayOt: number;
  normalH: number; otH: number; totalH: number;
  earnedBasic: number; otPay: number; allowances: number; gross: number;
  /** Which inputs were typed in place of attendance. */
  typed: { days: boolean; messDays: boolean; extraOt: boolean; holidayOt: boolean };
  /** First day worked at this site (orders the lines like the sheet). */
  first: string;
}

/** One person's row of the sheet. Plain data, so a final month can be saved as it stands. */
export interface PayRow {
  w: number; code: string; name: string; designation: string; company: string; homeSite: string; section: PaySection;
  hasPackage: boolean;
  basic: number; normalBasic: number; transport: number; housing: number; mess: number; packageGross: number; otInBasic: boolean;
  lines: PayLine[];
  days: number; normalH: number; otH: number; holidayOt: number; totalH: number;
  earnedBasic: number; otPay: number; allowances: number; gross: number;
  training: number; insurance: number; advance: number; messDed: number; adjPlus: number; adjMinus: number;
  net: number; paid: number; payable: number;
  contractSalary: number; wps: number | null; cash: number | null; difference: number | null; remark: string;
}

export const EMPTY_ENTRY = (w: number): PayEntry => ({
  w, training: 0, insurance: 0, advance: 0, messDed: 0, adjPlus: 0, adjMinus: 0, paid: 0, wps: null, cash: null, difference: null, remark: '',
});

/** The package that applies to a month: the latest one that started on or before it. */
export function packageFor(workerId: number, ym: string): Package | null {
  const list = db.packages[workerId];
  if (!list?.length) return null;
  let found: Package | null = null;
  for (const p of list) if (p.starts <= ym) found = p;
  return found;
}

/** What attendance says for one site in the month, before anything typed in. */
interface SiteCount { days: number; extraOtMin: number; holidayMin: number; first: string }

/** Days, extra overtime and holiday hours per site, and the days that count for mess. */
export function countMonth(w: Worker, ym: string, R: Rules, otInBasic: boolean) {
  const n = daysIn(ym);
  const sites = new Map<string, SiteCount>();
  const site = (id: string, date: string) => {
    let s = sites.get(id);
    if (!s) { s = { days: 0, extraOtMin: 0, holidayMin: 0, first: date }; sites.set(id, s); }
    return s;
  };
  let missed = 0, notEmployed = 0;
  for (let d = 1; d <= n; d++) {
    const date = `${ym}-${pad(d)}`;
    const c = calcDay(w, date);
    if (c.status === 'notyet' || c.status === 'future') {
      if (c.status === 'notyet') notEmployed++;
      continue;
    }
    const worked = c.inMin != null;
    if (worked) {
      const s = site(c.rec?.inSite ?? w.siteId, date);
      if (c.kind === 'work') {
        s.days += c.status === 'half' ? 0.5 : 1;
        s.extraOtMin += Math.max(0, c.otMin - (otInBasic ? R.dailyOtMin : 0));
      } else {
        // Friday or public holiday: every hour is holiday overtime. A public holiday on a
        // working day is also a paid day.
        s.holidayMin += c.otMin;
        if (c.kind === 'holiday' && c.paid) s.days += 1;
      }
    } else if (c.kind === 'holiday' && c.paid) {
      site(w.siteId, date).days += 1;
    } else if (c.kind === 'work') {
      missed++;
    }
  }
  return { sites, messDays: Math.max(0, n - missed - notEmployed) };
}

/** Split whole mess days across lines in proportion to days (largest remainder). */
function splitMess(total: number, days: number[]): number[] {
  const sum = days.reduce((a, b) => a + b, 0);
  if (!days.length) return [];
  if (sum <= 0) return days.map((_, i) => (i === 0 ? total : 0));
  const raw = days.map((d) => (total * d) / sum);
  const out = raw.map(Math.floor);
  let left = Math.round(total - out.reduce((a, b) => a + b, 0));
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

/** The sheet's calculation for one line. */
export function lineMoney(pkg: Pick<Package, 'basic' | 'transport' | 'housing' | 'mess' | 'otInBasic'>, R: Rules, dim: number,
  x: { days: number; messDays: number; extraOt: number; holidayOt: number }) {
  const dayH = R.normalMin / 60, otDayH = R.dailyOtMin / 60;
  const monthNormalH = R.payDays * dayH;
  const normalBasic = pkg.otInBasic ? (pkg.basic * monthNormalH) / (R.payDays * (dayH + otDayH * R.otRate)) : pkg.basic;
  const normalH = x.days * dayH;
  const otH = (pkg.otInBasic ? x.days * otDayH * R.otRate : 0) + x.extraOt * R.otRate;
  const earnedBasic = xround((normalBasic / R.payDays) * x.days);
  const otPay = xround((normalBasic / monthNormalH) * otH) + ((pkg.basic + pkg.transport + pkg.housing) / R.holidayDivisor) * x.holidayOt;
  const allowances = xround(((pkg.transport + pkg.housing) / R.payDays) * x.days) + xround((pkg.mess / dim) * x.messDays);
  return { normalBasic, normalH, otH, totalH: normalH + otH + x.holidayOt, earnedBasic, otPay, allowances, gross: xround(earnedBasic + otPay + allowances) };
}

/** Is the person on the payroll for this month? */
export function inMonth(w: Worker, ym: string): boolean {
  const first = `${ym}-01`, last = `${ym}-${pad(daysIn(ym))}`;
  return (!w.joinedOn || w.joinedOn <= last) && (!w.leftOn || w.leftOn >= first);
}

/** One person's sheet row for a month. */
export function payRow(w: Worker, ym: string, entry: PayEntry | undefined, overrides: LineOverride[]): PayRow {
  const R = db.settings.rules, dim = daysIn(ym);
  const pkg = packageFor(w.id, ym);
  const p = pkg ?? { basic: 0, transport: 0, housing: 0, mess: 0, otInBasic: true, contractSalary: 0, wps: 0 };
  const count = countMonth(w, ym, R, p.otInBasic);
  const mine = overrides.filter((o) => o.w === w.id);

  // Lines: every site with attendance, every site with something typed in, else the home site.
  const ids = [...count.sites.keys()];
  for (const o of mine) if (!ids.includes(o.site)) ids.push(o.site);
  if (!ids.length) ids.push(w.siteId);
  const lineDays = ids.map((id) => mine.find((o) => o.site === id)?.days ?? count.sites.get(id)?.days ?? 0);
  const mess = splitMess(count.messDays, lineDays);

  const lines: PayLine[] = ids.map((id, i) => {
    const c = count.sites.get(id), o = mine.find((x) => x.site === id);
    const x = {
      days: lineDays[i],
      messDays: o?.messDays ?? mess[i],
      extraOt: o?.extraOt ?? r2((c?.extraOtMin ?? 0) / 60),
      holidayOt: o?.holidayOt ?? r2((c?.holidayMin ?? 0) / 60),
    };
    const m = lineMoney(p, R, dim, x);
    return {
      siteId: id, ...x, normalH: m.normalH, otH: m.otH, totalH: m.totalH,
      earnedBasic: m.earnedBasic, otPay: m.otPay, allowances: m.allowances, gross: m.gross,
      typed: { days: o?.days != null, messDays: o?.messDays != null, extraOt: o?.extraOt != null, holidayOt: o?.holidayOt != null },
      first: c?.first ?? (id === w.siteId ? '' : '~'),
    };
  }).sort((a, b) => a.first.localeCompare(b.first));

  const e = entry ?? EMPTY_ENTRY(w.id);
  const sum = (k: keyof Pick<PayLine, 'days' | 'normalH' | 'otH' | 'holidayOt' | 'totalH' | 'earnedBasic' | 'otPay' | 'allowances' | 'gross'>) =>
    lines.reduce((a, l) => a + l[k], 0);
  const gross = sum('gross');
  const net = gross - e.training - e.insurance - e.advance - e.messDed + e.adjPlus - e.adjMinus;
  const normalBasic = lineMoney(p, R, dim, { days: 0, messDays: 0, extraOt: 0, holidayOt: 0 }).normalBasic;
  return {
    w: w.id, code: w.code, name: w.name, designation: w.trade, company: w.companyId ? db.companyMap[w.companyId]?.code ?? '' : '',
    homeSite: w.siteId, section: w.paySection, hasPackage: !!pkg,
    basic: p.basic, normalBasic, transport: p.transport, housing: p.housing, mess: p.mess,
    packageGross: p.basic + p.transport + p.housing + p.mess, otInBasic: p.otInBasic,
    lines,
    days: sum('days'), normalH: sum('normalH'), otH: sum('otH'), holidayOt: sum('holidayOt'), totalH: sum('totalH'),
    earnedBasic: sum('earnedBasic'), otPay: sum('otPay'), allowances: sum('allowances'), gross,
    training: e.training, insurance: e.insurance, advance: e.advance, messDed: e.messDed, adjPlus: e.adjPlus, adjMinus: e.adjMinus,
    net, paid: e.paid, payable: net - e.paid,
    contractSalary: p.contractSalary, wps: e.wps ?? (p.wps || null), cash: e.cash, difference: e.difference, remark: e.remark,
  };
}

/** Sheet order: the office block first, then the sites, each by employee number. */
export const sheetOrder = (a: PayRow, b: PayRow) =>
  (a.section === b.section ? 0 : a.section === 'office' ? -1 : 1) || a.code.localeCompare(b.code, 'en', { numeric: true });

/**
 * The whole month. A final month returns the rows saved when it was made final.
 * Needs the month's attendance (loadMonth), the packages and the payroll month loaded.
 */
export function buildPayroll(ym: string): { rows: PayRow[]; final: boolean } {
  const pm = db.payMonths.get(ym);
  if (pm?.status === 'final' && Array.isArray(pm.snapshot)) return { rows: (pm.snapshot as PayRow[]).slice().sort(sheetOrder), final: true };
  const month = db.months.get(ym);
  const withRecords = new Set(month ? [...month.values()].map((a) => a.w) : []);
  const rows: PayRow[] = [];
  for (const w of db.workers) {
    if (!inMonth(w, ym) && !withRecords.has(w.id) && !pm?.entries[w.id]) continue;
    rows.push(payRow(w, ym, pm?.entries[w.id], pm?.overrides ?? []));
  }
  return { rows: rows.sort(sheetOrder), final: false };
}

export interface PayTotals {
  people: number; days: number; normalH: number; otH: number; holidayOt: number; totalH: number;
  basic: number; normalBasic: number; transport: number; housing: number; mess: number; packageGross: number;
  earnedBasic: number; otPay: number; allowances: number; gross: number;
  training: number; insurance: number; advance: number; messDed: number; adjPlus: number; adjMinus: number;
  net: number; paid: number; payable: number; contractSalary: number; wps: number; cash: number; difference: number;
}
export function payTotals(rows: PayRow[]): PayTotals {
  const t: PayTotals = {
    people: 0, days: 0, normalH: 0, otH: 0, holidayOt: 0, totalH: 0, basic: 0, normalBasic: 0, transport: 0, housing: 0, mess: 0, packageGross: 0,
    earnedBasic: 0, otPay: 0, allowances: 0, gross: 0, training: 0, insurance: 0, advance: 0, messDed: 0, adjPlus: 0, adjMinus: 0,
    net: 0, paid: 0, payable: 0, contractSalary: 0, wps: 0, cash: 0, difference: 0,
  };
  for (const r of rows) {
    t.people++;
    for (const k of Object.keys(t) as (keyof PayTotals)[]) {
      if (k === 'people') continue;
      const v = r[k as keyof PayRow];
      if (typeof v === 'number') t[k] += v;
    }
  }
  return t;
}

/** "AED 1,234" — the sheet's amounts are whole dirhams except holiday overtime. */
export const aed = (n: number) => Math.round(n).toLocaleString('en-US');
