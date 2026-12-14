// Monthly report for any month: totals per worker, and the Excel file HR sends to payroll.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Empty, Loading, MonthPicker, PageHead, SiteSelect, StatCard, WorkerPhoto, errText, siteName, companyName } from '../components/ui';
import { loadMonth } from '../data/api';
import { db, useDb } from '../data/store';
import { getLang, t, useLang } from '../i18n';
import { has, sitesFor, sitesListFor } from '../lib/access';
import { thisMonth } from '../lib/clock';
import { downloadCSV, downloadWorkbook, fileSafe, type Cell } from '../lib/exports';
import { dayName, daysIn, dow, fmtH, fmtHM, monthName, num, pad } from '../lib/format';
import { sheet } from '../lib/rules';
import { dayCode, dayHeader, dayRow, hrs, legendRows, totalsHeader, totalsRow } from '../lib/sheetRows';
import type { Sheet, Worker } from '../lib/types';

type SortKey = 'name' | 'present' | 'absent' | 'late' | 'ot' | 'total';
const SITE_KEY = 'att-reports-site';

export default function Reports() {
  useDb(); useLang();
  const { me } = useAuth();
  const nav = useNavigate();
  const sites = sitesListFor(me, 'view');
  const [ym, setYm] = useState(thisMonth());
  const [site, setSiteState] = useState(() => {
    const s = sessionStorage.getItem(SITE_KEY);
    return s && (s === 'all' || sites.some((x) => x.id === s)) ? s : sites.length === 1 ? sites[0].id : 'all';
  });
  const setSite = (s: string) => { setSiteState(s); sessionStorage.setItem(SITE_KEY, s); };
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'name', desc: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [exporting, setExporting] = useState(false);
  const canExport = has(me, 'export');

  useEffect(() => {
    let live = true;
    setBusy(true);
    loadMonth(ym).then(() => { if (live) setErr(''); }).catch((e) => { if (live) setErr(errText(e)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [ym]);

  const viewIds = useMemo(() => new Set(sitesFor(me, 'view')), [me, db.sites]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthData = db.months.get(ym);
  const first = `${ym}-01`, last = `${ym}-${pad(daysIn(ym))}`;

  const rows = useMemo(() => {
    if (!monthData) return [] as { w: Worker; s: Sheet }[];
    const withRecords = new Set([...monthData.values()].map((a) => a.w));
    const out: { w: Worker; s: Sheet }[] = [];
    for (const w of db.workers) {
      if (!viewIds.has(w.siteId) || (site !== 'all' && w.siteId !== site)) continue;
      // Workers employed during the month, or with any attendance in it.
      const employed = (!w.joinedOn || w.joinedOn <= last) && (w.status === 'active' || !w.leftOn || w.leftOn >= first);
      if (!employed && !withRecords.has(w.id)) continue;
      out.push({ w, s: sheet(w, ym) });
    }
    return out;
  }, [monthData, db.workers, site, viewIds, ym]); // eslint-disable-line react-hooks/exhaustive-deps

  const ql = q.trim().toLowerCase();
  const list = rows.filter(({ w }) => !ql || w.name.toLowerCase().includes(ql) || w.code.toLowerCase().includes(ql) || w.trade.toLowerCase().includes(ql));
  const val = (r: { w: Worker; s: Sheet }): number | string => {
    switch (sort.k) {
      case 'present': return r.s.t.present; case 'absent': return r.s.t.absent; case 'late': return r.s.t.late;
      case 'ot': return r.s.t.ot; case 'total': return r.s.t.total; default: return r.w.name.toLowerCase();
    }
  };
  list.sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return (sort.desc ? -c : c) || a.w.name.localeCompare(b.w.name); });

  const sum = list.reduce((a, { s }) => {
    a.present += s.t.present; a.absent += s.t.absent; a.late += s.t.late; a.leave += s.t.leave; a.missing += s.t.missing;
    a.paid += s.t.paid; a.normal += s.t.normal; a.ot += s.t.ot; a.total += s.t.total; return a;
  }, { present: 0, absent: 0, late: 0, leave: 0, missing: 0, paid: 0, normal: 0, ot: 0, total: 0 });

  const th = (k: SortKey, label: string, cls = 'r') => (
    <th className={`sortable ${cls}`} onClick={() => setSort({ k, desc: sort.k === k ? !sort.desc : k !== 'name' })} aria-sort={sort.k === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      {label}{sort.k === k ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </th>
  );

  const siteLabel = site === 'all' ? t('all_sites') : siteName(site, db.siteMap);
  const fileBase = `attendance-${ym}-${fileSafe(site === 'all' ? 'all-sites' : siteLabel)}`;

  async function exportExcel() {
    setExporting(true);
    try {
      const title: Cell[][] = [[`${companyName()} — ${t('monthly_attendance')}`], [`${t('month')}: ${monthName(ym)}`, `${t('site')}: ${siteLabel}`, `${t('workers_n', { n: list.length })}`], []];
      const summary: Cell[][] = [...title, totalsHeader(), ...list.map(({ w, s }) => totalsRow(w, s.t))];
      const n = daysIn(ym);
      const gridHead: Cell[] = [t('employee_no'), t('full_name'), t('site')];
      for (let d = 1; d <= n; d++) gridHead.push(`${d} ${dayName(dow(`${ym}-${pad(d)}`)).slice(0, getLang() === 'ar' ? 3 : 2)}`);
      gridHead.push(t('days_present'), t('days_absent'), t('overtime_h'));
      const grid: Cell[][] = [...title, gridHead, ...list.map(({ w, s }) => [
        w.code, w.name, siteName(w.siteId, db.siteMap), ...s.days.map(dayCode), s.t.present, s.t.absent, hrs(s.t.ot),
      ]), ...legendRows()];
      const details: Cell[][] = [[t('employee_no'), t('full_name'), ...dayHeader()]];
      for (const { w, s } of list) {
        for (const c of s.days) {
          if (c.status === 'future' || c.status === 'notyet' || (c.status === 'off' && !c.rec)) continue;
          details.push([w.code, w.name, ...dayRow(c)]);
        }
      }
      await downloadWorkbook(`${fileBase}.xlsx`, [
        { name: t('sheet_summary'), rows: summary, rtl: getLang() === 'ar' },
        { name: t('sheet_grid'), rows: grid },
        { name: t('sheet_details'), rows: details },
      ]);
    } finally { setExporting(false); }
  }
  const exportCsv = () => downloadCSV(`${fileBase}.csv`, [totalsHeader(), ...list.map(({ w, s }) => totalsRow(w, s.t))]);

  return (
    <>
      <PageHead title={t('nav_reports')} sub={`${monthName(ym)} · ${siteLabel}`}>
        {canExport && rows.length > 0 && <>
          <button className="btn sm" onClick={() => void exportExcel()} disabled={exporting || busy}><Icon name="download" />{exporting ? t('working') : t('download_excel')}</button>
          <button className="btn ghost sm" onClick={exportCsv} disabled={busy}>CSV</button>
          <button className="btn ghost sm hide-s" onClick={() => window.print()} disabled={busy}><Icon name="print" />{t('print')}</button>
        </>}
      </PageHead>

      <div className="card noprint" style={{ marginBottom: 14 }}>
        <div className="row between">
          <div className="toolbar">
            <MonthPicker value={ym} onChange={setYm} />
            {sites.length > 1 && <SiteSelect value={site} onChange={setSite} sites={sites} all />}
          </div>
          <label className="srch"><Icon name="search" /><input type="search" placeholder={t('search_workers')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search_workers')} /></label>
        </div>
        {canExport && <p className="small muted" style={{ marginTop: 10 }}>{t('excel_contents')}</p>}
      </div>

      {err && <div className="note bad" role="alert" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="sgrid noprint" style={{ marginBottom: 14 }}>
        <StatCard label={t('workers')} n={num(list.length)} icon="users" sub={siteLabel} />
        <StatCard label={t('days_present')} n={num(sum.present)} icon="check" tone="ok" sub={t('days_late_n', { n: sum.late })} />
        <StatCard label={t('days_absent')} n={num(sum.absent)} icon="cross" tone="bad" sub={sum.missing ? t('n_missing_out', { n: sum.missing }) : t('days_leave_n', { n: sum.leave })} />
        <StatCard label={t('overtime')} n={fmtHM(sum.ot)} icon="clock" tone="warn" sub={t('total_hours_n', { n: fmtH(sum.total) })} />
      </div>

      <div className="print-title" aria-hidden="true">{companyName()} — {t('monthly_attendance')} — {monthName(ym)} — {siteLabel}</div>
      {busy && !monthData ? <Loading /> : list.length === 0 ? (
        <Empty card title={rows.length ? t('nothing_matches') : t('no_report_title')}>{rows.length ? '' : t('no_report_body')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="rtable">
            <thead>
              <tr>
                {th('name', t('worker'), '')}
                {site === 'all' && <th className="hide-m">{t('site')}</th>}
                {th('present', t('col_present'))}{th('late', t('col_late'))}{th('absent', t('col_absent'))}
                <th className="r hide-m">{t('col_leave')}</th><th className="r hide-m">{t('col_missing')}</th><th className="r hide-m">{t('paid_days')}</th>
                <th className="r hide-m">{t('normal_hours')}</th>{th('ot', t('overtime'))}{th('total', t('total_hours'))}
              </tr>
            </thead>
            <tbody>
              {list.map(({ w, s }) => (
                <tr key={w.id} className="clickable" onClick={() => nav(`/workers/${w.id}`, { state: { ym } })}>
                  <td><div className="wcell"><WorkerPhoto w={w} size={30} /><div style={{ minWidth: 0 }}><b>{w.name}</b><small dir="ltr" className="num">{w.code}</small></div></div></td>
                  {site === 'all' && <td className="hide-m nowrap">{siteName(w.siteId, db.siteMap)}</td>}
                  <td className="r num">{s.t.present}</td>
                  <td className="r num">{s.t.late || '–'}</td>
                  <td className={`r num ${s.t.absent ? 'bad-t' : ''}`}>{s.t.absent || '–'}</td>
                  <td className="r num hide-m">{s.t.leave || '–'}</td>
                  <td className={`r num hide-m ${s.t.missing ? 'warn-t' : ''}`}>{s.t.missing || '–'}</td>
                  <td className="r num hide-m">{s.t.paid}</td>
                  <td className="r num hide-m">{fmtH(s.t.normal, true)}</td>
                  <td className="r num">{fmtH(s.t.ot, true)}</td>
                  <td className="r num"><b>{fmtH(s.t.total, true)}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t('totals')} · {num(list.length)}</td>
                {site === 'all' && <td className="hide-m" />}
                <td className="r num">{num(sum.present)}</td><td className="r num">{num(sum.late)}</td><td className="r num">{num(sum.absent)}</td>
                <td className="r num hide-m">{num(sum.leave)}</td><td className="r num hide-m">{num(sum.missing)}</td><td className="r num hide-m">{num(sum.paid)}</td>
                <td className="r num hide-m">{fmtH(sum.normal)}</td><td className="r num">{fmtH(sum.ot)}</td><td className="r num">{fmtH(sum.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="small muted" style={{ marginTop: 10 }}>{t('hours_note', { normal: fmtH(db.settings.rules.normalMin), brk: db.settings.rules.breakMin })}</p>
    </>
  );
}
