// Workers dashboard and Employee dashboard (Owner and admins): who is in today, the month's
// hours and overtime, pay from each person's hourly rates, export to Excel/CSV, and
// QR cards (workers) or reception PINs (employees).
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { DayChart, dayCounts } from '../components/DayChart';
import { Icon } from '../components/Icon';
import { TimeText } from '../components/Punch';
import { useUI } from '../components/Overlay';
import { PinDialog } from '../components/PinDialog';
import { WorkerForm } from '../components/WorkerForm';
import { Empty, Loading, MonthPicker, PageHead, Pill, SiteSelect, StatCard, StatusBadge, WorkerPhoto, companyName, errText, siteName } from '../components/ui';
import { loadMonth, loadRecent, saveRate } from '../data/api';
import { db, getAtt, useDb } from '../data/store';
import { getLang, t, useLang } from '../i18n';
import { sitesListFor } from '../lib/access';
import { thisMonth, today } from '../lib/clock';
import { downloadCSV, downloadWorkbook, fileSafe, type Cell } from '../lib/exports';
import { daysIn, fmtH, fmtT, monthName, num, pad } from '../lib/format';
import { money, payFor, rateOf, suggestOt, type Pay } from '../lib/pay';
import { calcDay, sheet } from '../lib/rules';
import { dayHeader, dayRow, hrs } from '../lib/sheetRows';
import type { DayCalc, Sheet, Worker } from '../lib/types';

type Kind = 'worker' | 'employee';
type SortKey = 'name' | 'days' | 'normal' | 'ot' | 'pay';
interface Row { w: Worker; s: Sheet; c: DayCalc | null; pay: Pay }

const OFF = ['off', 'holiday', 'leave', 'notyet', 'future'];

export default function Dashboard({ kind }: { kind: Kind }) {
  useDb(); useLang();
  const { me } = useAuth();
  const nav = useNavigate();
  const { openModal, toast } = useUI();
  const isW = kind === 'worker';
  const base = isW ? '/workers' : '/employees';
  const sites = sitesListFor(me, 'view');
  const [ym, setYm] = useState(thisMonth());
  const [site, setSite] = useState('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'name', desc: false });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [exporting, setExporting] = useState(false);
  const T = today();
  const current = ym === thisMonth();

  useEffect(() => {
    let live = true;
    setBusy(true);
    loadMonth(ym).then(() => { if (live) setErr(''); }).catch((e) => { if (live) setErr(errText(e)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [ym]);
  useEffect(() => {
    void loadRecent().catch(() => undefined);
    const id = window.setInterval(() => { if (!document.hidden) void loadRecent().catch(() => undefined); }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const monthData = db.months.get(ym);
  const first = `${ym}-01`, last = `${ym}-${pad(daysIn(ym))}`;
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (!monthData) return out;
    const withRecords = new Set([...monthData.values()].map((a) => a.w));
    for (const w of db.workers) {
      if (w.kind !== kind || (isW && site !== 'all' && w.siteId !== site)) continue;
      const employed = (!w.joinedOn || w.joinedOn <= last) && (w.status === 'active' || !w.leftOn || w.leftOn >= first);
      if (!employed && !withRecords.has(w.id)) continue;
      const s = sheet(w, ym);
      out.push({ w, s, c: current && w.status === 'active' ? calcDay(w, T, getAtt(w.id, T)) : null, pay: payFor(w, s.t) });
    }
    return out;
  }, [monthData, db.workers, db.rates, db.recent, kind, site, ym, current, T]); // eslint-disable-line react-hooks/exhaustive-deps

  const ql = q.trim().toLowerCase();
  const list = rows.filter(({ w }) => !ql || w.name.toLowerCase().includes(ql) || w.code.toLowerCase().includes(ql) || w.trade.toLowerCase().includes(ql));
  const val = (r: Row): number | string => {
    switch (sort.k) {
      case 'days': return r.s.t.present; case 'normal': return r.s.t.normal; case 'ot': return r.s.t.ot;
      case 'pay': return r.pay.total; default: return r.w.name.toLowerCase();
    }
  };
  list.sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return (sort.desc ? -c : c) || a.w.name.localeCompare(b.w.name); });

  const sum = list.reduce((a, r) => {
    a.days += r.s.t.present; a.normal += r.s.t.normal; a.ot += r.s.t.ot; a.total += r.s.t.total;
    a.payN += r.pay.normal; a.payO += r.pay.ot; a.pay += r.pay.total;
    if (r.s.t.ot > 0) a.withOt++;
    if (!r.pay.rate.hourly) a.noRate++;
    return a;
  }, { days: 0, normal: 0, ot: 0, total: 0, payN: 0, payO: 0, pay: 0, withOt: 0, noRate: 0 });
  const todays = list.filter((r) => r.c);
  const here = todays.filter((r) => r.c!.onsite).length;
  const arrived = todays.filter((r) => r.c!.inMin != null).length;
  const expected = todays.filter((r) => !OFF.includes(r.c!.status)).length;
  const late = todays.filter((r) => r.c!.inMin != null && r.c!.late).length;

  const days = dayCounts(list.map((r) => r.s), ym, T);
  const punches = todays.filter((r) => r.c!.inMin != null)
    .sort((a, b) => Math.max(b.c!.inMin!, b.c!.outMin ?? -1) - Math.max(a.c!.inMin!, a.c!.outMin ?? -1)).slice(0, 8);
  const topOt = list.filter((r) => r.s.t.ot > 0).sort((a, b) => b.s.t.ot - a.s.t.ot).slice(0, 8);

  const selectable = list.filter((r) => r.w.status === 'active').map((r) => r.w.id);
  const allSel = selectable.length > 0 && selectable.every((id) => sel.has(id));
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const printCards = () => {
    const ids = sel.size ? [...sel] : selectable;
    if (!ids.length) { toast(t('nothing_to_print'), { bad: true }); return; }
    nav(`/cards?ids=${ids.join(',')}`);
  };
  const add = () => openModal(<WorkerForm kind={kind} onDone={(w) => {
    toast(isW ? t('worker_added', { name: w.name, code: w.code }) : t('employee_added', { name: w.name }),
      isW ? { action: { label: t('print_card'), fn: () => nav(`/cards?ids=${w.id}`) } } : undefined);
  }} />);

  const th = (k: SortKey, label: string, cls = 'r') => (
    <th className={`sortable ${cls}`} onClick={() => setSort({ k, desc: sort.k === k ? !sort.desc : k !== 'name' })} aria-sort={sort.k === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      {label}{sort.k === k && <Icon name="chev" className={`sort-i ${sort.desc ? '' : 'up'}`} />}
    </th>
  );

  const siteLabel = !isW ? t('all_employees') : site === 'all' ? t('all_sites') : siteName(site, db.siteMap);
  const fileBase = `${isW ? 'workers' : 'employees'}-pay-${ym}${isW && site !== 'all' ? '-' + fileSafe(siteLabel) : ''}`;
  const payHeader = (): Cell[] => [
    t('employee_no'), t('full_name'), t('trade'), t('site'), t('days_present'), t('days_late'), t('days_absent'), t('days_leave'),
    t('normal_h'), t('overtime_h'), t('total_h'), t('rate_hourly'), t('rate_ot'), t('pay_normal'), t('pay_ot'), t('pay_total'),
  ];
  const payRow = ({ w, s, pay }: Row): Cell[] => [
    w.code, w.name, w.trade, siteName(w.siteId, db.siteMap), s.t.present, s.t.late, s.t.absent, s.t.leave,
    hrs(s.t.normal), hrs(s.t.ot), hrs(s.t.total), pay.rate.hourly, pay.rate.ot, pay.normal, pay.ot, pay.total,
  ];
  const totalRow = (): Cell[] => [t('totals'), '', '', '', sum.days, '', '', '', hrs(sum.normal), hrs(sum.ot), hrs(sum.total), '', '', +sum.payN.toFixed(2), +sum.payO.toFixed(2), +sum.pay.toFixed(2)];

  async function exportExcel() {
    setExporting(true);
    try {
      const title: Cell[][] = [[`${companyName()} — ${isW ? t('workers_pay_title') : t('employees_pay_title')}`], [`${t('month')}: ${monthName(ym)}`, siteLabel, `${t('currency')}`], []];
      const details: Cell[][] = [[t('employee_no'), t('full_name'), ...dayHeader()]];
      for (const { w, s } of list) for (const c of s.days) {
        if (c.status === 'future' || c.status === 'notyet' || (c.status === 'off' && !c.rec)) continue;
        details.push([w.code, w.name, ...dayRow(c)]);
      }
      await downloadWorkbook(`${fileBase}.xlsx`, [
        { name: t('sheet_pay'), rows: [...title, payHeader(), ...list.map(payRow), totalRow()], rtl: getLang() === 'ar' },
        { name: t('sheet_details'), rows: details },
      ]);
    } catch (e) { toast(errText(e), { bad: true }); }
    finally { setExporting(false); }
  }
  const exportCsv = () => downloadCSV(`${fileBase}.csv`, [payHeader(), ...list.map(payRow), totalRow()]);

  return (
    <>
      <PageHead title={isW ? t('nav_workers') : t('nav_employees')} sub={`${monthName(ym)} · ${siteLabel}`}>
        {list.length > 0 && <>
          <button className="btn ghost sm" onClick={() => void exportExcel()} disabled={exporting || busy}><Icon name="download" />{exporting ? t('working') : 'Excel'}</button>
          <button className="btn ghost sm hide-s" onClick={exportCsv} disabled={busy}>CSV</button>
        </>}
        {isW && <button className="btn ghost sm" onClick={printCards}><Icon name="print" />{sel.size ? t('print_n_cards', { n: sel.size }) : t('qr_cards')}</button>}
        <button className="btn sm" onClick={add}><Icon name="plus" />{isW ? t('add_worker') : t('add_employee')}</button>
      </PageHead>

      {err && <div className="note bad" role="alert" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="sgrid">
        {current
          ? <StatCard label={isW ? t('on_site_now') : t('in_office_now')} n={here} icon={isW ? 'site' : 'desk'} tone="ok" sub={t('arrived_late', { n: arrived, late })} pct={expected ? (arrived / expected) * 100 : 0} />
          : <StatCard label={t('days_present')} n={num(sum.days)} icon="check" tone="ok" sub={t('people_n', { n: list.length })} />}
        <StatCard label={t('hours_month')} n={fmtH(sum.total)} icon="clock" sub={t('normal_ot_split', { normal: fmtH(sum.normal), ot: fmtH(sum.ot) })} />
        <StatCard label={t('overtime')} n={`${fmtH(sum.ot)} h`} icon="rep" tone="warn" sub={t('people_with_ot', { n: sum.withOt })} />
        <StatCard label={t('pay_month')} n={money(sum.pay)} icon="money" sub={sum.noRate ? t('n_without_rate', { n: sum.noRate }) : `${t('currency')} · ${t('normal_plus_ot')}`} tone={sum.noRate ? 'warn' : undefined} />
      </div>

      <div className="dg2">
        <section className="card">
          <div className="card-h"><div><h2>{t('by_day_title')}</h2><p>{t('by_day_sub', { month: monthName(ym) })}</p></div></div>
          {monthData ? <DayChart days={days} today={T} /> : <Loading />}
        </section>
        <section className="card">
          {current ? <>
            <div className="card-h"><div><h2>{t('punch_log')}</h2><p>{t('punch_log_sub')}</p></div><span className="live">{t('live')}</span></div>
            {punches.length === 0 ? <Empty title={t('no_punches_yet')} /> : (
              <div className="plog" role="list">
                <div className="plog-h" aria-hidden="true"><span /><span>{isW ? t('worker') : t('employee')}</span><span>{t('in')}</span><span>{t('out')}</span></div>
                {punches.map(({ w, c }) => (
                  <button key={w.id} type="button" role="listitem" className="plog-r" onClick={() => nav(`${base}/${w.id}`, { state: { ym } })}>
                    <WorkerPhoto w={w} size={34} />
                    <span className="wl-n"><b>{w.name}</b><small>{[w.code, w.trade].filter(Boolean).join(' · ')}</small></span>
                    <span className={`pt ${c!.late ? 'late' : ''}`}><TimeText min={c!.inMin} /></span>
                    <span className={`pt ${c!.onsite || c!.outMin == null ? 'none' : ''}`}>{c!.onsite || c!.outMin == null ? '—' : <TimeText min={c!.outMin} />}</span>
                  </button>
                ))}
              </div>
            )}
          </> : <>
            <div className="card-h"><div><h2>{t('most_ot')}</h2><p>{t('most_ot_sub', { month: monthName(ym) })}</p></div></div>
            {topOt.length === 0 ? <Empty title={t('no_ot_yet')} /> : (
              <div className="plog" role="list">
                <div className="plog-h" aria-hidden="true"><span /><span>{isW ? t('worker') : t('employee')}</span><span>{t('normal_h')}</span><span>{t('overtime_h')}</span></div>
                {topOt.map(({ w, s: sh }) => (
                  <button key={w.id} type="button" role="listitem" className="plog-r" onClick={() => nav(`${base}/${w.id}`, { state: { ym } })}>
                    <WorkerPhoto w={w} size={34} />
                    <span className="wl-n"><b>{w.name}</b><small>{[w.code, w.trade].filter(Boolean).join(' · ')}</small></span>
                    <span className="pt">{fmtH(sh.t.normal)}</span>
                    <span className="pt late">{fmtH(sh.t.ot)}</span>
                  </button>
                ))}
              </div>
            )}
          </>}
        </section>
      </div>

      <div className="card">
        <div className="card-h">
          <div className="toolbar">
            <MonthPicker value={ym} onChange={(v) => { setYm(v); setSel(new Set()); }} />
            {isW && sites.length > 1 && <SiteSelect value={site} onChange={(v) => { setSite(v); setSel(new Set()); }} sites={sites} all />}
          </div>
          <label className="srch"><Icon name="search" /><input type="search" placeholder={isW ? t('search_workers') : t('search_employees')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} /></label>
        </div>
        <p className="small muted" style={{ margin: '-4px 0 10px' }}>{t('rates_hint')}</p>

        {busy && !monthData ? <Loading /> : list.length === 0 ? (
          <Empty title={rows.length ? t('nothing_matches') : isW ? t('no_workers_title') : t('no_employees_title')}>
            {rows.length ? '' : isW ? t('no_workers_add') : t('no_employees_add')}
          </Empty>
        ) : (
          <div className="table-wrap flat">
            <table className="paytable">
              <thead>
                <tr>
                  {isW && <th className="ck"><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(selectable))} aria-label={t('select_all')} disabled={!selectable.length} /></th>}
                  {th('name', isW ? t('worker') : t('employee'), '')}
                  {current && <th>{t('today')}</th>}
                  {th('days', t('col_days'))}
                  {th('normal', t('normal_h'))}
                  {th('ot', t('overtime_h'))}
                  <th className="r">{t('rate_hourly')}</th>
                  <th className="r">{t('rate_ot')}</th>
                  {th('pay', t('pay_total'))}
                  {!isW && <th className="hide-m">{t('pin')}</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const { w, s, c, pay } = r;
                  const open = () => nav(`${base}/${w.id}`, { state: { ym } });
                  return (
                    <tr key={w.id} className={`clickable ${w.status === 'left' ? 'dim' : ''}`} onClick={open}>
                      {isW && <td className="ck" onClick={(e) => e.stopPropagation()}>{w.status === 'active' && <input type="checkbox" checked={sel.has(w.id)} onChange={() => toggle(w.id)} aria-label={t('select_name', { name: w.name })} />}</td>}
                      <td><div className="wcell"><WorkerPhoto w={w} size={34} /><div style={{ minWidth: 0 }}><b>{w.name}</b><small>{[w.code, w.trade, isW && site === 'all' ? siteName(w.siteId, db.siteMap) : ''].filter(Boolean).join(' · ')}</small></div></div></td>
                      {current && <td className="nowrap">{c ? <><StatusBadge st={c.status} />{c.inMin != null && <small className="muted num"> {fmtT(c.inMin)}</small>}</> : w.status === 'left' ? <Pill tone="neu" icon="–">{t('left')}</Pill> : null}</td>}
                      <td className="r num">{s.t.present}{s.t.absent ? <small className="bad-t">{t('n_absent_short', { n: s.t.absent })}</small> : null}</td>
                      <td className="r num">{fmtH(s.t.normal, true)}</td>
                      <td className="r num">{fmtH(s.t.ot, true)}</td>
                      <td className="r" onClick={(e) => e.stopPropagation()}><RateInput w={w} field="hourly" /></td>
                      <td className="r" onClick={(e) => e.stopPropagation()}><RateInput w={w} field="ot" /></td>
                      <td className="r num"><b>{money(pay.total)}</b>{pay.ot > 0 && <small className="muted">{t('incl_ot', { n: money(pay.ot) })}</small>}</td>
                      {!isW && <td className="hide-m" onClick={(e) => e.stopPropagation()}>
                        <button className={`btn sm ${db.pins.has(w.id) ? 'ghost' : ''}`} onClick={() => openModal(<PinDialog w={w} />)}><Icon name="key" />{db.pins.has(w.id) ? t('change_pin') : t('set_pin')}</button>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  {isW && <td />}
                  <td>{t('totals')} · {num(list.length)}</td>
                  {current && <td />}
                  <td className="r num">{num(sum.days)}</td>
                  <td className="r num">{fmtH(sum.normal)}</td>
                  <td className="r num">{fmtH(sum.ot)}</td>
                  <td /><td />
                  <td className="r num">{t('currency')} {money(sum.pay)}</td>
                  {!isW && <td className="hide-m" />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>{t('pay_note', { normal: fmtH(db.settings.rules.normalMin), brk: db.settings.rules.breakMin })}</p>
    </>
  );
}

/** An hourly rate that saves when you leave the box or press Enter. */
export function RateInput({ w, field, big }: { w: Worker; field: 'hourly' | 'ot'; big?: boolean }) {
  useDb();
  const { toast } = useUI();
  const rate = rateOf(w.id);
  const cur = rate[field];
  const [v, setV] = useState(cur ? String(cur) : '');
  const [focus, setFocus] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!focus) setV(cur ? String(cur) : ''); }, [cur, focus]);

  async function commit() {
    setFocus(false);
    const n = v.trim() === '' ? 0 : Number(v.replace(',', '.'));
    if (!isFinite(n) || n < 0 || n > 100000) { toast(t('rate_bad'), { bad: true }); setV(cur ? String(cur) : ''); return; }
    const val = Math.round(n * 100) / 100;
    if (val === cur) return;
    const next = { ...rate, [field]: val };
    if (field === 'hourly' && !rate.ot && val) next.ot = suggestOt(val);
    setSaving(true);
    try { await saveRate(w.id, next); }
    catch (e) { toast(errText(e), { bad: true }); setV(cur ? String(cur) : ''); }
    finally { setSaving(false); }
  }
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') { setV(cur ? String(cur) : ''); setTimeout(() => (e.target as HTMLInputElement).blur(), 0); }
  };
  return (
    <input className={`rate ${big ? 'big' : ''} ${saving ? 'saving' : ''} ${!cur && field === 'hourly' ? 'empty' : ''}`} type="text" inputMode="decimal" dir="ltr"
      value={v} placeholder="0.00" onFocus={(e) => { setFocus(true); e.target.select(); }} onChange={(e) => setV(e.target.value.replace(/[^\d.,]/g, ''))}
      onBlur={() => void commit()} onKeyDown={key} aria-label={`${field === 'hourly' ? t('rate_hourly') : t('rate_ot')} · ${w.name}`} />
  );
}
