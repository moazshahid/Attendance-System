import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { useUI } from '../components/Overlay';
import { Empty, Field, MonthTabs, PageHead, Tabs } from '../components/ui';
import { db, useDb } from '../data/store';
import { useRefresh, vs } from '../data/viewState';
import { canExport, canSeeOT, scope, visibleOffices } from '../lib/access';
import { lastMonth, months } from '../lib/clock';
import { downloadCSV, downloadXLSX, type Cell } from '../lib/exports';
import { fmtH, monthName } from '../lib/format';
import { sheet } from '../lib/rules';
import type { Employee, MonthTotals, Profile } from '../lib/types';

type Row = { e: Employee; t: MonthTotals };
type Sum = Partial<Record<'normal' | 'ot' | 'wOT' | 'paid' | 'late' | 'absent' | 'leave' | 'present' | 'total', number>>;
const sumT = (rs: Row[]) => rs.reduce((a: Sum, x) => { for (const k of ['normal', 'ot', 'wOT', 'paid', 'late', 'absent', 'leave', 'present', 'total'] as const) a[k] = (a[k] || 0) + x.t[k]; return a; }, {});
const att = (t: Sum | MonthTotals) => (t.present || 0) + (t.late || 0);

function repData(u: Profile) {
  const r = vs.rep, offs = visibleOffices(u).filter((o) => r.office === 'all' || o.id === r.office);
  const rows: Row[] = scope(u).filter((e) => offs.some((o) => o.id === e.officeId)).map((e) => ({ e, t: sheet(e, r.ym).t }));
  return { offs, rows };
}

function exportRows(u: Profile): Cell[][] {
  const { offs, rows } = repData(u), r = vs.rep, cOT = canSeeOT(u);
  const title: Cell[] = ['Month ' + monthName(r.ym)];
  if (r.by === 'office') {
    const hd: Cell[] = ['Office', 'Staff', 'Days attended', 'Late days', 'Absent days', 'Leave days', 'Paid days', 'Normal hours'];
    if (cOT) hd.push('Overtime hours', 'Weighted OT hours');
    return [title, hd, ...offs.map((o) => {
      const rs = rows.filter((x) => x.e.officeId === o.id), t = sumT(rs);
      const a: Cell[] = [o.name, rs.length, att(t), t.late || 0, t.absent || 0, t.leave || 0, +(t.paid || 0).toFixed(1), +fmtH(t.normal || 0)];
      if (cOT) a.push(+fmtH(t.ot || 0), +fmtH(t.wOT || 0));
      return a;
    })];
  }
  const hd: Cell[] = ['Code', 'Employee', 'Office', 'Days attended', 'Late days', 'Absent days', 'Leave days', 'Paid days', 'Normal hours'];
  if (cOT) hd.push('Overtime hours', 'Weighted OT hours');
  return [title, hd, ...rows.map((x) => {
    const t = x.t, a: Cell[] = [x.e.code, x.e.name, db.OFFMAP[x.e.officeId]?.name, att(t), t.late, t.absent, t.leave, +t.paid.toFixed(1), +fmtH(t.normal)];
    if (cOT) a.push(+fmtH(t.ot), +fmtH(t.wOT));
    return a;
  })];
}

export default function Reports() {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  const { toast } = useUI();
  const nav = useNavigate();
  if (!me) return null;
  const r = vs.rep;
  if (!months().includes(r.ym)) r.ym = lastMonth();
  const { offs, rows } = repData(me), cOT = canSeeOT(me), cExp = canExport(me) && !!me.perms.exp && me.role !== 'employee';
  const S = db.S;
  const fname = `attendance-${r.by === 'office' ? 'by-office' : 'by-employee'}-${r.ym}`;

  let table;
  if (r.by === 'office') {
    const T = sumT(rows);
    table = offs.length ? (
      <div className="table-wrap">
        <table>
          <thead><tr><th>Office</th><th className="r">Staff</th><th className="r">Days attended</th><th className="r">Late days</th><th className="r">Absent days</th><th className="r">Leave days</th><th className="r">Paid days</th><th className="r">Normal hrs</th>{cOT && <><th className="r">Overtime hrs</th><th className="r">Weighted OT hrs</th></>}</tr></thead>
          <tbody>
            {offs.map((o) => {
              const rs = rows.filter((x) => x.e.officeId === o.id), t = sumT(rs);
              return <tr key={o.id}><td><b>{o.name}</b></td><td className="r num">{rs.length}</td><td className="r num">{att(t)}</td><td className="r num">{t.late || 0}</td><td className="r num">{t.absent || 0}</td><td className="r num">{t.leave || 0}</td><td className="r num">{+(t.paid || 0).toFixed(1)}</td><td className="r num">{fmtH(t.normal || 0)}</td>{cOT && <><td className="r num">{fmtH(t.ot || 0)}</td><td className="r num">{fmtH(t.wOT || 0)}</td></>}</tr>;
            })}
          </tbody>
          <tfoot><tr><td>All shown</td><td className="r num">{rows.length}</td><td className="r num">{att(T)}</td><td className="r num">{T.late || 0}</td><td className="r num">{T.absent || 0}</td><td className="r num">{T.leave || 0}</td><td className="r num">{+(T.paid || 0).toFixed(1)}</td><td className="r num">{fmtH(T.normal || 0)}</td>{cOT && <><td className="r num">{fmtH(T.ot || 0)}</td><td className="r num">{fmtH(T.wOT || 0)}</td></>}</tr></tfoot>
        </table>
      </div>
    ) : <Empty card title="No offices to show" />;
  } else {
    const keyFn: Record<string, (x: Row) => string | number> = {
      name: (x) => x.e.name, code: (x) => x.e.id, office: (x) => db.OFFMAP[x.e.officeId]?.name ?? '', att: (x) => att(x.t), late: (x) => x.t.late,
      absent: (x) => x.t.absent, leave: (x) => x.t.leave, paid: (x) => x.t.paid, normal: (x) => x.t.normal, ot: (x) => x.t.ot, w: (x) => x.t.wOT,
    };
    const key = keyFn[r.sort] ?? keyFn.name;
    const sorted = rows.slice().sort((a, b) => { const A = key(a), B = key(b); return (A < B ? -1 : A > B ? 1 : 0) * r.dir; });
    const T = sumT(rows);
    const th = (k: string, l: string, rt?: boolean) => (
      <th className={`sortable ${rt ? 'r' : ''}`} aria-sort={r.sort === k ? (r.dir > 0 ? 'ascending' : 'descending') : 'none'}
        onClick={() => { if (r.sort === k) r.dir = -r.dir; else { r.sort = k; r.dir = 1; } refresh(); }}>
        {l}{r.sort === k ? (r.dir > 0 ? ' ▲' : ' ▼') : ''}
      </th>
    );
    table = rows.length ? (
      <>
        <div className="table-wrap" style={{ maxHeight: '70vh' }}>
          <table>
            <thead><tr>{th('name', 'Employee')}{th('office', 'Office')}{th('att', 'Attended', true)}{th('late', 'Late', true)}{th('absent', 'Absent', true)}{th('leave', 'Leave', true)}{th('paid', 'Paid days', true)}{th('normal', 'Normal hrs', true)}{cOT && <>{th('ot', 'OT hrs', true)}{th('w', 'Weighted OT', true)}</>}</tr></thead>
            <tbody>
              {sorted.slice(0, r.shown).map((x) => (
                <tr key={x.e.id} className="clickable" onClick={() => { vs.from = 'reports'; vs.prof.hl = null; vs.prof.ym = r.ym; nav(`/people/${x.e.id}`); }}>
                  <td><b>{x.e.name}</b><div className="small muted">{x.e.code}</div></td><td>{db.OFFMAP[x.e.officeId]?.name}</td>
                  <td className="r num">{att(x.t)}</td><td className="r num">{x.t.late}</td><td className="r num">{x.t.absent}</td><td className="r num">{x.t.leave}</td>
                  <td className="r num">{+x.t.paid.toFixed(1)}</td><td className="r num">{fmtH(x.t.normal)}</td>
                  {cOT && <><td className="r num">{fmtH(x.t.ot)}</td><td className="r num">{fmtH(x.t.wOT)}</td></>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}>All {rows.length} shown</td><td className="r num">{att(T)}</td><td className="r num">{T.late}</td><td className="r num">{T.absent}</td><td className="r num">{T.leave}</td><td className="r num">{+(T.paid || 0).toFixed(1)}</td><td className="r num">{fmtH(T.normal || 0)}</td>{cOT && <><td className="r num">{fmtH(T.ot || 0)}</td><td className="r num">{fmtH(T.wOT || 0)}</td></>}</tr></tfoot>
          </table>
        </div>
        {sorted.length > r.shown && <div style={{ marginTop: 10 }}><button className="btn alt sm" onClick={() => { r.shown += 40; refresh(); }}>Show more ({sorted.length - r.shown} left)</button></div>}
      </>
    ) : <Empty card title="No employees to show" />;
  }

  return (
    <>
      <PageHead title="Reports" sub="Monthly summary. Totals come straight from the records and the rules in Settings.">
        {cExp && (
          <div className="row">
            <button className="btn" onClick={() => { downloadCSV(fname + '.csv', exportRows(me)); toast('CSV download started.'); }}>Export CSV</button>
            <button className="btn alt" onClick={() => downloadXLSX(fname + '.xlsx', monthName(r.ym), exportRows(me)).then(() => toast('Excel file download started.'), () => toast('Excel export failed. Use CSV instead.', { bad: true }))}>Export Excel</button>
          </div>
        )}
      </PageHead>
      <div className="card stack" style={{ marginBottom: 12 }}>
        <div className="row between">
          <MonthTabs cur={r.ym} onPick={(m) => { r.ym = m; r.shown = 30; refresh(); }} />
          <Tabs value={r.by} onChange={(v) => { r.by = v; refresh(); }} options={[['office', 'By office'], ['emp', 'By employee']]} />
        </div>
        <Field label="Office" style={{ maxWidth: 320 }}>
          <select value={r.office} onChange={(e) => { r.office = e.target.value; r.shown = 30; refresh(); }}>
            <option value="all">All offices</option>{visibleOffices(me).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
      </div>
      {table}
      {cOT && <div className="small muted" style={{ marginTop: 8 }}>Weighted overtime = overtime hours × {S.rateWork} on working days and × {S.rateOff} on Sundays and holidays. Hours only, no salary.</div>}
    </>
  );
}
