import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { CorrectionForm } from '../components/CorrectionForm';
import { useUI } from '../components/Overlay';
import { ScanPhotos } from '../components/ScanPhotos';
import { Chips, MonthTabs, ST, StatusBadge, Tabs, Tile } from '../components/ui';
import { signOff } from '../data/api';
import { db, useDb } from '../data/store';
import { useRefresh, vs } from '../data/viewState';
import { can, canApprove, canPhoto, homeFor, inScope, pathFor } from '../lib/access';
import { lastMonth, months, today } from '../lib/clock';
import { DOW, DOWL, addDays, dParse, dow, fmtDate, fmtDist, fmtH, fmtT, initials, monthName } from '../lib/format';
import { downloadCSV, downloadXLSX, type Cell } from '../lib/exports';
import { managerOf, sheet, sigOf } from '../lib/rules';
import type { DayCalc, Employee, Profile as P } from '../lib/types';

function Remarks({ r, u, own }: { r: DayCalc; u: P; own: boolean }) {
  const { openModal } = useUI();
  const id = r.emp.id, T = today();
  const hasPhotos = r.rec?.src === 'scan' && canPhoto(u, id) && db.SCANS.some((s) => s.emp === id && s.date === r.date && s.result === 'ok');
  return (
    <>
      <StatusBadge st={r.status} />{' '}
      {r.status === 'holiday' && <span className="small">{r.dt.h?.name} (paid) </span>}
      {r.status === 'leave' && <span className="small">{r.leave} (paid) </span>}
      {r.status === 'workedoff' && <span className="small">{r.dt.t === 'holiday' ? 'Holiday' : DOWL[dow(r.date)]}: all overtime </span>}
      <Chips r={r} u={u} />
      {can(u, 'loc', id) && r.rec?.type === 'work' && r.outside && (
        <span className="small muted">In {r.rec.li?.dist != null ? fmtDist(r.rec.li.dist) : '–'}, out {r.rec.lo?.dist != null ? fmtDist(r.rec.lo.dist) : '–'} </span>
      )}
      {hasPhotos && <button className="btn ghost sm" style={{ minHeight: 36 }} onClick={() => openModal(<ScanPhotos empId={id} date={r.date} />)}>Photos</button>}{' '}
      {own && r.date <= T && !r.off && r.date >= addDays(T, -14) && <button className="btn ghost sm" style={{ minHeight: 36 }} onClick={() => openModal(<CorrectionForm emp={r.emp} date={r.date} />)}>Fix</button>}
    </>
  );
}

export default function Profile({ emp }: { emp: Employee }) {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  const { toast } = useUI();
  const nav = useNavigate();
  const hlRef = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { hlRef.current?.scrollIntoView({ block: 'center' }); }, []);
  if (!me || !inScope(me, emp.id)) return null;

  const P = vs.prof;
  if (!months().includes(P.ym)) P.ym = lastMonth();
  const ym = P.ym, sh = sheet(emp, ym), t = sh.t, S = db.S;
  const cOT = can(me, 'ot', emp.id), own = emp.id === me.empId, o = db.OFFMAP[emp.officeId];
  const sup = emp.supId ? db.EMPMAP[emp.supId] : null, mg = managerOf(emp.officeId), hl = P.hl, mode = P.mode;
  const sg = db.SIGN[emp.id + '|' + ym], sigNow = sigOf(t);
  const canSign = canApprove(me) && inScope(me, emp.id) && (emp.id !== me.empId || me.role === 'owner');
  const wk = sh.days.filter((r) => r.inMin != null && r.outMin != null && !r.missing && !r.live && !r.off);
  const av = (a: number[]) => (a.length ? fmtT(Math.round(a.reduce((x, y) => x + y, 0) / a.length)) : '—');

  const back = () => { P.hl = null; nav(vs.from && vs.from !== 'profile' ? pathFor(vs.from as never) : pathFor(homeFor(me))); };
  const doSign = async () => {
    setBusy(true);
    try { await signOff(emp.id, ym, me.name); toast(`${monthName(ym)} signed off for ${emp.name}.`); }
    catch (e) { toast((e as Error).message, { bad: true }); }
    setBusy(false);
  };
  const exportRows = (): Cell[][] => {
    const hd: Cell[] = ['Date', 'AM in', 'AM out', 'PM in', 'PM out', 'Normal hours'];
    if (cOT) hd.push('Overtime hours', 'Total hours');
    hd.push('Status');
    return [[emp.name, emp.code, monthName(ym)], hd, ...sh.days.filter((r) => r.status !== 'future').map((r) => {
      const a: Cell[] = [r.date, fmtT(r.am.in), fmtT(r.am.out), fmtT(r.pm.in), fmtT(r.pm.out), +fmtH(r.normalMin)];
      if (cOT) a.push(+fmtH(r.otMin), +fmtH(r.normalMin + r.otMin));
      a.push(ST[r.status][2]);
      return a;
    })];
  };

  let signBox;
  if (sg && (sg.sig === sigNow || sg.sig === 'seed')) signBox = <div className="note ok"><b>Signed off</b> by {sg.by} on {sg.at}.</div>;
  else if (sg) signBox = <><div className="note warn"><b>Records changed after sign-off.</b> Signed by {sg.by} on {sg.at}, but totals are different now. {canSign ? 'Please sign again.' : 'A manager must sign again.'}</div>{canSign && <div style={{ marginTop: 8 }}><button className="btn" disabled={busy} onClick={doSign}>Sign off again</button></div>}</>;
  else signBox = <><div className="note">Waiting for manager sign-off.</div>{canSign && <div style={{ marginTop: 8 }}><button className="btn" disabled={busy} onClick={doSign}>Sign off {monthName(ym)}</button></div>}</>;

  const hlProps = (date: string) => (date === hl ? { ref: (el: HTMLElement | null) => { hlRef.current = el; }, style: { outline: '3px solid var(--primary)', outlineOffset: -3 } } : {});

  return (
    <>
      <div className="head">
        <button className="btn ghost sm" onClick={back}>← Back</button>
        {can(me, 'exp', emp.id) && (
          <div className="row">
            <button className="btn alt sm" onClick={() => downloadCSV(`sheet-${emp.code}-${ym}.csv`, exportRows())}>Export CSV</button>
            <button className="btn alt sm" onClick={() => downloadXLSX(`sheet-${emp.code}-${ym}.xlsx`, `${emp.code} ${ym}`, exportRows()).catch(() => toast('Excel export failed. Use CSV instead.', { bad: true }))}>Export Excel</button>
          </div>
        )}
      </div>
      <div className="card pfh">
        <div className="avatar">{initials(emp.name)}</div>
        <div className="grow" style={{ flex: 1, minWidth: 200 }}>
          <h1>{emp.name}</h1>
          <div className="muted">{emp.code} · {emp.title} · {o?.name}, {o?.city}{emp.badgeOnly ? ' · Uses badge scan' : ''}</div>
          <div className="small muted">Supervisor: {sup ? sup.name : 'None'} · Office manager: {mg.name}</div>
        </div>
        <MonthTabs cur={ym} onPick={(m) => { P.ym = m; P.hl = null; refresh(); }} />
      </div>
      <div className="grid g4" style={{ marginBottom: 12 }}>
        <Tile tone="ok" label="Paid days" n={+t.paid.toFixed(1)} sub={`of ${t.workDays} working days${t.holiday ? ` + ${t.holiday} holiday${t.holiday > 1 ? 's' : ''}` : ''}`} />
        <Tile tone="neu" label="Days attended" n={t.worked} sub="this month" />
        <Tile tone="neu" label="Avg check-in" n={av(wk.map((r) => r.inMin!))} sub="working days" />
        <Tile tone="neu" label="Avg check-out" n={av(wk.map((r) => r.outMin!))} sub="working days" />
      </div>
      <div className="grid g3" style={{ marginBottom: 12 }}>
        <Tile tone="warn" label="Late" n={t.late} sub="days" icon="!" />
        <Tile tone="bad" label="Absent" n={t.absent} sub="days" icon="✕" />
        <Tile tone="info" label="On leave" n={t.leave} sub="days" icon="–" />
      </div>
      <div className="card">
        <div className="head" style={{ marginBottom: 12 }}>
          <div>
            <h2>{mode === 'cards' ? 'Attendance history' : 'Monthly sheet'}: {monthName(ym)}</h2>
            <div className="small muted">{mode === 'cards' ? 'One card per day, newest first.' : 'Same layout as the paper sheet. Green rows are Sundays. Amber rows are holidays. Every number is calculated from the records.'}</div>
          </div>
          <Tabs label="View" value={mode} onChange={(v) => { P.mode = v; refresh(); }} options={[['sheet', 'Sheet'], ['cards', 'Cards']]} />
        </div>
        {mode === 'cards' ? (
          <div className="hgrid">
            {sh.days.filter((r) => r.status !== 'future' && r.status !== 'off').slice().reverse().map((r) => (
              <div key={r.date} className="hcard" {...hlProps(r.date)}>
                <div className="t"><span>{fmtDate(r.date)}</span><StatusBadge st={r.status} /></div>
                {r.inMin != null ? (
                  <>
                    <div className="tm"><div><small>Check in</small><b className="num">{fmtT(r.inMin)}</b></div><div><small>Check out</small><b className="num">{fmtT(r.missing || r.live ? null : r.outMin)}</b></div></div>
                    <div className="small muted">Normal {fmtH(r.normalMin)} h{cOT ? ' · Overtime ' + fmtH(r.otMin) + ' h' : ''}</div>
                  </>
                ) : <div className="small muted">{r.status === 'holiday' ? r.dt.h?.name + ' (paid)' : r.status === 'leave' ? r.leave + ' (paid)' : 'No check-in recorded'}</div>}
                <div><Chips r={r} u={me} /></div>
              </div>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="sheet">
              <thead>
                <tr><th rowSpan={2}>Date</th><th colSpan={2}>AM</th><th colSpan={2}>PM</th><th rowSpan={2}>Normal hrs</th>{cOT && <><th rowSpan={2}>Over time hrs</th><th rowSpan={2}>Total hrs</th></>}<th rowSpan={2}>Remarks</th></tr>
                <tr><th>Time in</th><th>Time out</th><th>Time in</th><th>Time out</th></tr>
              </thead>
              <tbody>
                {sh.days.map((r) => {
                  const dd = dParse(r.date), cls = r.dt.t === 'holiday' ? 'hol' : r.off && r.dt.t === 'off' ? 'sun' : '', show = r.status !== 'future';
                  return (
                    <tr key={r.date} className={cls} {...hlProps(r.date)}>
                      <td>{dd.getDate()} <span className="muted small">{DOW[dd.getDay()]}</span></td>
                      <td className="num">{show ? fmtT(r.am.in) : ''}</td><td className="num">{show ? fmtT(r.am.out) : ''}</td>
                      <td className="num">{show ? fmtT(r.pm.in) : ''}</td><td className="num">{show ? fmtT(r.pm.out) : ''}</td>
                      <td className="num">{show ? fmtH(r.normalMin, true) : ''}</td>
                      {cOT && <><td className="num">{show ? fmtH(r.otMin, true) : ''}</td><td className="num">{show ? fmtH(r.normalMin + r.otMin, true) : ''}</td></>}
                      <td className="rem">{show ? <Remarks r={r} u={me} own={own} /> : r.dt.t === 'holiday' ? <span className="small">{r.dt.h?.name} (paid holiday)</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={5} style={{ textAlign: 'left' }}>TOTAL WORKING HOURS</td><td className="num">{fmtH(t.normal)}</td>{cOT && <><td className="num">{fmtH(t.ot)}</td><td className="num">{fmtH(t.total)}</td></>}<td /></tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      <div className="grid g2" style={{ marginTop: 12 }}>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Summary</h3>
          <dl className="kv">
            <dt>Normal W. hours</dt><dd className="num">{fmtH(t.normal)}</dd>
            {cOT && <>
              <dt>Daily over time</dt><dd className="num">{fmtH(t.otWork)}</dd>
              <dt>Additional OT (Sunday or holiday)</dt><dd className="num">{fmtH(t.otOff)}</dd>
              <dt>Total W. hours</dt><dd className="num">{fmtH(t.total)}</dd>
              <dt>Weighted overtime ({S.rateWork}x / {S.rateOff}x)</dt><dd className="num">{fmtH(t.wOT)}</dd>
              {t.otPend > 0 && <><dt>Overtime waiting for approval</dt><dd className="num">{fmtH(t.otPend)}</dd></>}
            </>}
            <dt>Paid days</dt><dd className="num">{+t.paid.toFixed(1)}</dd>
            {t.missing > 0 && <><dt>Days with no check-out</dt><dd className="num">{t.missing}</dd></>}
          </dl>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Sign-off</h3>
          {signBox}
          <div className="sig"><div>Site in-charge<br /><b>{sup ? sup.name : ''}</b></div><div>Project manager<br /><b>{mg.name}</b></div></div>
        </div>
      </div>
    </>
  );
}
