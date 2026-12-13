import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { useUI } from '../components/Overlay';
import { Empty, Pill, StatusBadge, Tile } from '../components/ui';
import { CorrectionForm } from '../components/CorrectionForm';
import { LocationPicker, type LocChoice, resolveLoc } from '../components/LocationPicker';
import { selfMark } from '../data/api';
import { db, useDb } from '../data/store';
import { vs } from '../data/viewState';
import { fmtClock, greeting, today } from '../lib/clock';
import { DOWL, dow, fmtDate, fmtDist, fmtH, fmtHM, fmtT, monthName } from '../lib/format';
import { calcDay, sheet } from '../lib/rules';
import type { Employee, Loc } from '../lib/types';

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const id = window.setInterval(() => set((x) => x + 1), ms); return () => window.clearInterval(id); }, [ms]);
}

export default function MyDay() {
  useDb();
  useTick(1000);
  const { me } = useAuth();
  const nav = useNavigate();
  const { openModal, toast } = useUI();
  const [busy, setBusy] = useState(false);
  const emp = me?.empId ? db.EMPMAP[me.empId] : null;
  if (!me || !emp) return <Empty card title="No employee record">This account is not linked to an employee.</Empty>;
  const S = db.S, TODAY = today(), o = db.OFFMAP[emp.officeId];
  const r = calcDay(emp, TODAY), rec = r.rec;
  const t = sheet(emp, TODAY.slice(0, 7)).t;
  const mine = db.APPROVALS.filter((a) => a.type === 'corr' && a.emp === emp.id).sort((a, b) => (b.created ?? '').localeCompare(a.created ?? '')).slice(0, 5);
  const working = rec?.type === 'work';
  const canB = working && rec!.out == null, onBreak = canB && rec!.bs != null && rec!.be == null, usedBreak = canB && rec!.bs != null && rec!.be != null;

  const mark = (kind: 'in' | 'out') => openModal(<MarkDialog kind={kind} emp={emp} />);
  const brk = async (kind: 'break_start' | 'break_end') => {
    setBusy(true);
    try {
      const x = await selfMark(kind, null);
      toast(kind === 'break_start' ? `Break started at ${fmtT(x.bs)}. Tap End break when you are back.` : `Break ended. Break time: ${fmtHM((x.be ?? 0) - (x.bs ?? 0))}.`);
    } catch (e) { toast((e as Error).message, { bad: true }); }
    setBusy(false);
  };

  let main;
  if (rec?.type === 'leave' && !r.dt.h) main = <button className="btn bigbtn" disabled>On approved leave today</button>;
  else if (!working) main = <button className="btn bigbtn" onClick={() => mark('in')}>Check in</button>;
  else if (rec!.out == null) main = <button className="btn bigbtn bad" onClick={() => mark('out')}>Check out</button>;
  else main = <button className="btn bigbtn" disabled>Done for today · out at {fmtT(rec!.out)}</button>;

  return (
    <div className="stack">
      <div className="card hero">
        <div>
          <div className="greet">{greeting()}, {me.name}</div>
          <div className="clock num" aria-label="Current time">{fmtClock()}</div>
          <div>{fmtDate(TODAY)} · {o?.name}, {o?.city}</div>
          <div className="meta"><span>Shift {fmtT(S.shiftStart)} – {fmtT(S.shiftEnd)}</span><span>Break {fmtT(S.breakStart)} – {fmtT(S.breakEnd)}</span><span>Late after {fmtT(S.lateAfter)}</span></div>
        </div>
        <div className="actions">
          {r.live && <span className="live">You are checked in</span>}
          {main}
          <div className="row">
            <button className="btn ghost sm" style={{ flex: 1 }} disabled={!(canB && rec!.bs == null) || busy} onClick={() => brk('break_start')}>Start break</button>
            <button className="btn ghost sm" style={{ flex: 1 }} disabled={!onBreak || busy} onClick={() => brk('break_end')}>End break</button>
          </div>
          <div className="small muted">
            {onBreak ? 'You are on break. Tap End break when you are back.'
              : usedBreak ? `Break recorded: ${fmtT(rec!.bs)} to ${fmtT(rec!.be)}.`
                : `Break buttons are optional. If you do not use them, 1 hour is taken off automatically when you work more than ${fmtH(S.autoBreakAfter)} hours.`}
          </div>
        </div>
      </div>
      {r.dt.t === 'off' && <div className="note">Today is {DOWL[dow(TODAY)]}, a weekly day off. All work today counts as overtime at {S.rateOff}x.</div>}
      {r.dt.t === 'holiday' && <div className="note">Today is a paid holiday: {r.dt.h?.name}. No attendance is required. Any work counts as overtime at {S.rateOff}x.</div>}
      <div className="grid g2">
        <div className="card"><TodayCard emp={emp} /></div>
        <div className="card">
          <div className="head"><h2>My correction requests</h2><button className="btn ghost sm" onClick={() => openModal(<CorrectionForm emp={emp} />)}>Ask for a correction</button></div>
          {mine.length ? (
            <div className="list">
              {mine.map((a) => (
                <div key={a.id} className="item" style={{ cursor: 'default' }}>
                  <div className="grow">
                    <b>{fmtDate(a.date)}</b>
                    <div className="small muted">In {fmtT(a.old?.in)} → {fmtT(a.nw?.in)} · Out {fmtT(a.old?.out)} → {fmtT(a.nw?.out)}</div>
                    {a.dec?.reason && <div className="small">Manager note: {a.dec.reason}</div>}
                  </div>
                  {a.status === 'pending' ? <Pill tone="warn" icon="…">Waiting</Pill> : a.status === 'approved' ? <Pill tone="ok" icon="✓">Approved</Pill> : <Pill tone="bad" icon="✕">Rejected</Pill>}
                </div>
              ))}
            </div>
          ) : <Empty title="No requests yet">If a time is wrong or you forgot to check out, tap "Ask for a correction".</Empty>}
        </div>
      </div>
      <div className="card">
        <div className="head">
          <div><div className="eyebrow">This month</div><h2>{monthName(TODAY.slice(0, 7))}</h2></div>
          <button className="btn alt sm" onClick={() => { vs.from = 'myday'; vs.prof.hl = null; vs.prof.ym = TODAY.slice(0, 7); nav(`/people/${emp.id}`); }}>Open my full sheet</button>
        </div>
        <div className="grid g4">
          <Tile tone="ok" label="Paid days" n={+t.paid.toFixed(1)} sub="so far this month" />
          <Tile tone="warn" label="Late" n={t.late} sub="days" />
          <Tile tone="bad" label="Absent" n={t.absent} sub="days" />
          <Tile tone="info" label="On leave" n={t.leave} sub="days" />
        </div>
        <div className="grid g3" style={{ marginTop: 14 }}>
          <Tile tone="neu" label="Normal hours" n={fmtH(t.normal)} />
          <Tile tone="neu" label="Overtime hours" n={fmtH(t.ot)} sub="counted" />
          <Tile tone="neu" label="Weighted overtime" n={fmtH(t.wOT)} sub={`${S.rateWork}x work days, ${S.rateOff}x days off`} />
        </div>
      </div>
    </div>
  );
}

function TodayCard({ emp }: { emp: Employee }) {
  const S = db.S, r = calcDay(emp, today()), rec = r.rec, w = rec?.type === 'work';
  const loc = (l: Loc | null | undefined) => {
    if (!l || l.dist == null) return null;
    const o = db.OFFMAP[emp.officeId], out = l.dist > o.radius;
    return <span className={`chip ${out ? 'bad' : ''}`}>{out ? 'Outside office' : 'At office'} · {fmtDist(l.dist)}{l.src === 'sim' ? ' · simulated' : ''}</span>;
  };
  return (
    <>
      <div className="head"><h2>Today's hours</h2><StatusBadge st={r.status} /></div>
      <dl className="kv">
        <dt>Check in</dt><dd>{w ? fmtT(rec!.in) : '—'} {w && loc(rec!.li)}</dd>
        <dt>Break</dt><dd>{w && rec!.bs != null ? fmtT(rec!.bs) + ' to ' + (rec!.be != null ? fmtT(rec!.be) : 'now') : w && r.breakMin ? '1 h (automatic)' : '—'}</dd>
        <dt>Check out</dt><dd>{w && rec!.out != null ? fmtT(rec!.out) : '—'} {w && rec!.out != null && loc(rec!.lo)}</dd>
        <dt>Worked{r.live ? ' so far' : ''}</dt><dd className="num">{w && !r.missing ? fmtHM(r.netMin) : '—'}</dd>
        <dt>Normal hours</dt><dd className="num">{w ? fmtH(r.normalMin) : '—'}</dd>
        <dt>Overtime</dt><dd className="num">{w ? fmtH(r.otMin) + ' h' + (r.otPend ? ` (+${fmtH(r.otPend)} h waiting for approval)` : '') : '—'}</dd>
        <dt>Weighted overtime</dt><dd className="num">{w ? fmtH(r.otMin * (r.off ? S.rateOff : S.rateWork)) + ' h' : '—'}</dd>
      </dl>
      {r.late && <div className="note warn" style={{ marginTop: 10 }}>You checked in after {fmtT(S.lateAfter)}, so today counts as late.</div>}
    </>
  );
}

function MarkDialog({ kind, emp }: { kind: 'in' | 'out'; emp: Employee }) {
  const { closeModal, toast } = useUI();
  const o = db.OFFMAP[emp.officeId];
  const [choice, setChoice] = useState<LocChoice>({ src: 'sim', sim: 'in', gps: { state: 'checking' } });
  const [busy, setBusy] = useState(false);
  const l = resolveLoc(choice, o), out = (l.dist ?? 0) > o.radius;

  async function go() {
    setBusy(true);
    try {
      const rec = await selfMark(kind, l);
      const r = calcDay(emp, today());
      let text = kind === 'in'
        ? `Checked in at ${fmtT(rec.in)}. ${r.off ? 'Work today counts as overtime.' : r.late ? 'You are late (after ' + fmtT(db.S.lateAfter) + ').' : 'On time.'}`
        : `Checked out at ${fmtT(rec.out)}. Worked ${fmtHM(r.netMin)}, overtime ${fmtH(r.otMin)} h.${r.otPend ? ' Extra overtime sent for approval.' : ''}`;
      if (out) text += ' Outside office: flagged.';
      closeModal();
      toast(text);
    } catch (e) {
      setBusy(false);
      toast((e as Error).message, { bad: true });
    }
  }
  return (
    <>
      <h2>{kind === 'in' ? 'Check in' : 'Check out'} at {o.name}</h2>
      <LocationPicker office={o} value={choice} onChange={setChoice} autoGps />
      <div className={`note ${out ? 'bad' : 'ok'}`}>
        {out ? `Outside the ${o.radius} m office radius (${fmtDist(l.dist ?? 0)} away). Your mark is accepted but flagged for your manager.`
          : `Inside the ${o.radius} m office radius (${fmtDist(l.dist ?? 0)} away).`}
        {l.src === 'sim' ? ' Simulated location.' : ''}
      </div>
      <div className="small muted">The time is stamped by the server when you confirm.</div>
      <div className="row">
        <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={go}>{busy ? 'Saving…' : `Confirm ${kind === 'in' ? 'check in' : 'check out'}`}</button>
        <button className="btn ghost" onClick={closeModal}>Cancel</button>
      </div>
    </>
  );
}
