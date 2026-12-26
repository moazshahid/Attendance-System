// The salary sheet as an Excel file, in the layout of NEC's own sheet: the office block and its
// total, the site block ("Total NEC"), and the grand total. A person who worked at two projects
// has a second row with only that project's days, hours and amounts, as in the original.
// A second sheet totals the month by company, project, site type and designation.
import { db } from '../data/store';
import { t } from '../i18n';
import type { Cell } from './exports';
import { monthName } from './format';
import { payTotals, type PayLine, type PayRow, type PayTotals } from './payroll';

const r2 = (n: number) => Math.round(n * 100) / 100;
const blank = (n: number | null | undefined) => (n ? r2(n) : n === 0 ? 0 : '');
const siteLabel = (id: string) => db.siteMap[id]?.name ?? '';

export const sheetHeader = (): Cell[] => [
  t('ps_no'), t('employee_no'), t('ps_co'), t('ps_project'), t('full_name'), t('ps_design'),
  t('pk_basic'), t('ps_basic_normal'), t('pk_transport'), t('pk_housing'), t('pk_mess'), t('ps_package_gross'),
  t('ps_days'), t('ps_normal_h'), t('ps_ot_h'), t('ps_holiday_h'), t('ps_total_h'),
  t('ps_earned_basic'), t('ps_ot_pay'), t('ps_allowances'), t('ps_gross'),
  t('pe_training'), t('pe_insurance'), t('pe_advance'), t('pe_mess_ded'), t('pe_adj_plus'), t('pe_adj_minus'),
  t('ps_net'), t('pe_paid'), t('ps_payable'), t('pk_contract'), t('pe_wps'), t('pe_cash'), t('pe_difference'), t('pe_remark'),
];

function lineCells(l: PayLine): Cell[] {
  return [r2(l.days), r2(l.normalH), r2(l.otH), r2(l.holidayOt), r2(l.totalH), l.earnedBasic, r2(l.otPay), l.allowances, l.gross];
}

function personRows(r: PayRow, no: number): Cell[][] {
  const [first, ...more] = r.lines;
  const out: Cell[][] = [[
    no, r.code, r.company, siteLabel(first?.siteId ?? r.homeSite), r.name, r.designation,
    r.basic, r2(r.normalBasic), r.transport, r.housing, r.mess, r.packageGross,
    ...(first ? lineCells(first) : ['', '', '', '', '', '', '', '', '']),
    blank(r.training), blank(r.insurance), blank(r.advance), blank(r.messDed), blank(r.adjPlus), blank(r.adjMinus),
    r2(r.net), blank(r.paid), r2(r.payable), blank(r.contractSalary), blank(r.wps), blank(r.cash), blank(r.difference), r.remark,
  ]];
  for (const l of more) out.push(['', '', '', siteLabel(l.siteId), '', '', '', '', '', '', '', '', ...lineCells(l)]);
  return out;
}

function totalRow(label: string, x: PayTotals): Cell[] {
  return [
    '', label, '', '', '', '',
    r2(x.basic), r2(x.normalBasic), r2(x.transport), r2(x.housing), r2(x.mess), r2(x.packageGross),
    r2(x.days), r2(x.normalH), r2(x.otH), r2(x.holidayOt), r2(x.totalH), r2(x.earnedBasic), r2(x.otPay), r2(x.allowances), r2(x.gross),
    r2(x.training), r2(x.insurance), r2(x.advance), r2(x.messDed), r2(x.adjPlus), r2(x.adjMinus),
    r2(x.net), r2(x.paid), r2(x.payable), r2(x.contractSalary), r2(x.wps), r2(x.cash), r2(x.difference), '',
  ];
}

/** Rows of the main sheet. */
export function salarySheetRows(ym: string, rows: PayRow[], company: string, final: boolean): Cell[][] {
  const office = rows.filter((r) => r.section === 'office'), site = rows.filter((r) => r.section === 'site');
  const out: Cell[][] = [
    [t('ps_title', { company, month: monthName(ym).toUpperCase() })],
    [final ? t('pay_final') : t('pay_draft'), t('currency')],
    sheetHeader(),
  ];
  let no = 0;
  for (const r of office) out.push(...personRows(r, ++no));
  if (office.length) out.push(totalRow(t('ps_total_office'), payTotals(office)), []);
  for (const r of site) out.push(...personRows(r, ++no));
  if (site.length) out.push(totalRow(t('ps_total_site', { company }), payTotals(site)));
  out.push(totalRow(t('ps_total_all'), payTotals(rows)));
  return out;
}

type GroupBy = 'company' | 'site' | 'type' | 'designation';
/** Totals by company, project, site type and designation. A split person counts in each project for that project's part. */
export function summaryRows(rows: PayRow[]): Cell[][] {
  const out: Cell[][] = [];
  const head: Cell[] = [t('ps_group'), t('ps_people'), t('ps_days'), t('ps_ot_h'), t('ps_holiday_h'), t('ps_gross'), t('ps_payable')];
  const by = (g: GroupBy) => {
    const m = new Map<string, { people: Set<number>; days: number; ot: number; hol: number; gross: number; payable: number }>();
    const add = (k: string, r: PayRow, part: { days: number; otH: number; holidayOt: number; gross: number }, share: number) => {
      const x = m.get(k) ?? { people: new Set<number>(), days: 0, ot: 0, hol: 0, gross: 0, payable: 0 };
      x.people.add(r.w); x.days += part.days; x.ot += part.otH; x.hol += part.holidayOt; x.gross += part.gross; x.payable += r.payable * share;
      m.set(k, x);
    };
    for (const r of rows) {
      if (g === 'company') add(r.company || t('ps_no_company'), r, r, 1);
      else if (g === 'designation') add(r.designation || '—', r, r, 1);
      else {
        // Split the person's payable across their projects in proportion to each project's gross.
        for (const l of r.lines) {
          const s = db.siteMap[l.siteId];
          const k = g === 'site' ? (s?.name ?? '—') + (s?.type === 'rental' && s.client ? ` (${t('site_type_rental')}: ${s.client})` : '') : t(`site_type_${s?.type ?? 'project'}` as 'site_type_project');
          add(k, r, l, r.gross ? l.gross / r.gross : 1 / r.lines.length);
        }
      }
    }
    return [...m.entries()].sort((a, b) => b[1].payable - a[1].payable)
      .map(([k, x]): Cell[] => [k, x.people.size, r2(x.days), r2(x.ot), r2(x.hol), r2(x.gross), r2(x.payable)]);
  };
  for (const [g, label] of [['company', t('ps_by_company')], ['site', t('ps_by_site')], ['type', t('ps_by_type')], ['designation', t('ps_by_designation')]] as [GroupBy, string][]) {
    out.push([label], head, ...by(g), []);
  }
  return out;
}
