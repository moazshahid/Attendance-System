// Payroll (Owner and admins): the month's salary sheet made from attendance and each person's
// package, the figures the accounts team types in, the Excel export in NEC's layout, and
// making a month final so it can no longer change.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { PayDialog } from '../components/PayDialog';
import { Empty, Loading, MonthPicker, PageHead, Pill, StatCard, Tabs, companyName, errText } from '../components/ui';
import { loadMonth, loadPayMonth, setPayMonthFinal } from '../data/api';
import { db, useDb } from '../data/store';
import { getLang, t, useLang } from '../i18n';
import { thisMonth } from '../lib/clock';
import { downloadWorkbook, fileSafe } from '../lib/exports';
import { addMonths, fmtDate, monthName, num } from '../lib/format';
import { aed, buildPayroll, payTotals, type PayRow } from '../lib/payroll';
import { salarySheetRows, summaryRows } from '../lib/payrollSheet';

type Group = 'section' | 'company' | 'site' | 'designation';

export default function Payroll() {
  useDb(); useLang();
  const { openModal, toast } = useUI();
  // Payroll is usually done for the month that just ended.
  const [ym, setYm] = useState(() => addMonths(thisMonth(), -1));
  const [group, setGroup] = useState<Group>('section');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let live = true;
    setBusy(true);
    Promise.all([loadMonth(ym), loadPayMonth(ym)])
      .then(() => { if (live) setErr(''); })
      .catch((e) => { if (live) setErr(errText(e)); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [ym]);

  const pm = db.payMonths.get(ym);
  const ready = !!pm && db.months.has(ym);
  const { rows, final } = useMemo(() => (ready ? buildPayroll(ym) : { rows: [] as PayRow[], final: false }),
    [ready, ym, pm, db.months.get(ym), db.packages, db.workers]); // eslint-disable-line react-hooks/exhaustive-deps

  const ql = q.trim().toLowerCase();
  const list = rows.filter((r) => !ql || r.name.toLowerCase().includes(ql) || r.code.toLowerCase().includes(ql) || r.designation.toLowerCase().includes(ql));
  const tot = payTotals(list);
  const noPkg = list.filter((r) => !r.hasPackage).length;
  const deductions = tot.training + tot.insurance + tot.advance + tot.messDed;

  const groups = useMemo(() => {
    const m = new Map<string, PayRow[]>();
    for (const r of list) {
      const k = group === 'section' ? (r.section === 'office' ? t('pay_section_office') : t('pay_section_site'))
        : group === 'company' ? r.company || t('ps_no_company')
        : group === 'site' ? db.siteMap[r.lines[0]?.siteId ?? r.homeSite]?.name ?? '—'
        : r.designation || '—';
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    const out = [...m.entries()];
    if (group !== 'section') out.sort((a, b) => a[0].localeCompare(b[0]));
    return out;
  }, [list, group]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportExcel() {
    setExporting(true);
    try {
      const co = companyName();
      await downloadWorkbook(`salary-${ym}-${fileSafe(co)}.xlsx`, [
        { name: monthName(ym), rows: salarySheetRows(ym, rows, co, final), rtl: getLang() === 'ar' },
        { name: t('ps_summary'), rows: summaryRows(rows), rtl: getLang() === 'ar' },
      ]);
    } catch (e) { toast(errText(e), { bad: true }); }
    finally { setExporting(false); }
  }

  const makeFinal = () => openModal(
    <Confirm title={t('pay_make_final')} label={t('pay_make_final')} text={t('pay_make_final_body', { month: monthName(ym), n: rows.length })}
      onYes={async () => { try { await setPayMonthFinal(ym, rows); toast(t('pay_final_done', { month: monthName(ym) })); } catch (e) { toast(errText(e), { bad: true }); } }} />,
  );
  const reopen = () => openModal(
    <Confirm bad title={t('pay_reopen')} label={t('pay_reopen')} text={t('pay_reopen_body', { month: monthName(ym) })}
      onYes={async () => { try { await setPayMonthFinal(ym, null); toast(t('pay_reopened')); } catch (e) { toast(errText(e), { bad: true }); } }} />,
  );
  const open = (r: PayRow) => openModal(<PayDialog ym={ym} row={r} locked={final} />, { wide: true });

  return (
    <>
      <PageHead title={t('nav_payroll')} sub={<>{monthName(ym)} · {final ? <Pill tone="ok">{t('pay_final')}</Pill> : <Pill tone="warn">{t('pay_draft')}</Pill>}</>}>
        {rows.length > 0 && <button className="btn ghost sm" onClick={() => void exportExcel()} disabled={exporting || busy}><Icon name="download" />{exporting ? t('working') : t('pay_export')}</button>}
        {ready && (final
          ? <button className="btn ghost sm" onClick={reopen}><Icon name="edit" />{t('pay_reopen')}</button>
          : rows.length > 0 && <button className="btn sm" onClick={makeFinal}><Icon name="check" />{t('pay_make_final')}</button>)}
      </PageHead>

      {err && <div className="note bad" role="alert" style={{ marginBottom: 14 }}>{err}</div>}
      {final && pm?.finalAt && <div className="note ok" style={{ marginBottom: 14 }}>{t('pay_final_note', { date: fmtDate(pm.finalAt.slice(0, 10)), name: pm.finalByName ?? '' })}</div>}
      {!final && pm?.note && <p className="small muted" style={{ margin: '0 0 12px' }}>{pm.note}</p>}

      <div className="sgrid">
        <StatCard label={t('pay_people')} n={num(tot.people)} icon="users" sub={noPkg ? t('pay_no_package_n', { n: noPkg }) : t('pay_all_packages')} tone={noPkg ? 'warn' : undefined} />
        <StatCard label={t('ps_gross')} n={aed(tot.gross)} icon="money" sub={t('pay_incl_ot', { n: aed(tot.otPay) })} />
        <StatCard label={t('pay_deductions')} n={aed(deductions)} icon="cross" tone={deductions ? 'bad' : undefined} sub={t('pay_adjustments_n', { n: aed(tot.adjPlus - tot.adjMinus) })} />
        <StatCard label={t('ps_payable')} n={aed(tot.payable)} icon="check" tone="ok" sub={`${t('currency')} · ${t('pay_paid_n', { n: aed(tot.paid) })}`} />
      </div>

      <div className="card">
        <div className="card-h">
          <div className="toolbar">
            <MonthPicker value={ym} onChange={setYm} />
            <Tabs label={t('pay_group_by')} value={group} onChange={setGroup} options={[
              ['section', t('pay_by_section')], ['company', t('pay_by_company')], ['site', t('pay_by_site')], ['designation', t('pay_by_designation')],
            ]} />
          </div>
          <label className="srch"><Icon name="search" /><input type="search" placeholder={t('search_name_no')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} /></label>
        </div>
        <p className="small muted" style={{ margin: '-4px 0 10px' }}>{final ? t('pay_locked_hint') : t('pay_hint')}</p>

        {busy && !ready ? <Loading /> : list.length === 0 ? (
          <Empty title={rows.length ? t('nothing_matches') : t('pay_empty_title')}>{rows.length ? '' : t('pay_empty_body')}</Empty>
        ) : (
          <div className="table-wrap flat">
            <table className="paytable payroll">
              <thead>
                <tr>
                  <th>{t('employee')}</th>
                  <th>{t('ps_project')}</th>
                  <th className="r">{t('ps_days')}</th>
                  <th className="r hide-m">{t('ps_ot_h')}</th>
                  <th className="r hide-m">{t('ps_holiday_h')}</th>
                  <th className="r">{t('ps_gross')}</th>
                  <th className="r hide-m">{t('pay_deductions')}</th>
                  <th className="r hide-m">{t('pay_adjustment')}</th>
                  <th className="r">{t('ps_payable')}</th>
                  <th className="hide-m">{t('pe_remark')}</th>
                </tr>
              </thead>
              {groups.map(([label, g]) => {
                const gt = payTotals(g);
                return (
                  <tbody key={label}>
                    <tr className="grp"><td colSpan={5}><b>{label}</b> <small className="muted">{t('people_n', { n: g.length })}</small></td>
                      <td className="r num">{aed(gt.gross)}</td><td className="hide-m" /><td className="hide-m" /><td className="r num"><b>{aed(gt.payable)}</b></td><td className="hide-m" /></tr>
                    {g.map((r) => {
                      const ded = r.training + r.insurance + r.advance + r.messDed, adj = r.adjPlus - r.adjMinus;
                      return (
                        <tr key={r.w} className="clickable" onClick={() => open(r)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') open(r); }}>
                          <td><div style={{ minWidth: 0 }}><b>{r.name}</b><small className="muted"><span dir="ltr">{r.code}</span>{[r.designation, r.company].filter(Boolean).map((x) => ` · ${x}`).join('')}</small>
                            {!r.hasPackage && <small className="warn-t">{t('pay_no_package')}</small>}</div></td>
                          <td>{r.lines.map((l) => <small key={l.siteId} className="pl-site">{db.siteMap[l.siteId]?.name ?? '—'}{r.lines.length > 1 ? ` · ${num(l.days)}` : ''}</small>)}</td>
                          <td className="r num">{num(r.days)}</td>
                          <td className="r num hide-m">{num(r.otH)}</td>
                          <td className="r num hide-m">{r.holidayOt ? num(r.holidayOt) : '—'}</td>
                          <td className="r num">{aed(r.gross)}</td>
                          <td className="r num hide-m">{ded ? <span className="bad-t" dir="ltr">−{aed(ded)}</span> : '—'}</td>
                          <td className="r num hide-m">{adj ? <span dir="ltr">{(adj > 0 ? '+' : '−') + aed(Math.abs(adj))}</span> : '—'}</td>
                          <td className="r num"><b>{aed(r.payable)}</b>{r.paid ? <small className="muted">{t('pay_paid_n', { n: aed(r.paid) })}</small> : null}</td>
                          <td className="hide-m"><small>{r.remark}</small></td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
              <tfoot>
                <tr>
                  <td colSpan={2}>{t('totals')} · {num(tot.people)}</td>
                  <td className="r num">{num(tot.days)}</td>
                  <td className="r num hide-m">{num(Math.round(tot.otH))}</td>
                  <td className="r num hide-m">{num(tot.holidayOt)}</td>
                  <td className="r num">{aed(tot.gross)}</td>
                  <td className="r num hide-m">{deductions ? <span dir="ltr">−{aed(deductions)}</span> : '—'}</td>
                  <td className="r num hide-m"><span dir="ltr">{aed(tot.adjPlus - tot.adjMinus)}</span></td>
                  <td className="r num">{t('currency')} {aed(tot.payable)}</td>
                  <td className="hide-m" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        {t('pay_formula_note', { days: db.settings.rules.payDays, ot: db.settings.rules.dailyOtMin / 60, rate: db.settings.rules.otRate, div: db.settings.rules.holidayDivisor })}
        {' '}<Link to="/settings">{t('nav_settings')}</Link>
      </p>
    </>
  );
}
