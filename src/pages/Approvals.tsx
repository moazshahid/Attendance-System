import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { useUI } from '../components/Overlay';
import { Denied, Empty, Field, PageHead, Pill, Tabs } from '../components/ui';
import { saveApproval, saveRecord, stamp, syncOt } from '../data/api';
import { db, useDb } from '../data/store';
import { useRefresh, vs } from '../data/viewState';
import { can, canApprove, canDecide, visibleItems, visibleOffices } from '../lib/access';
import { fmtDate, fmtH, fmtShort, fmtT } from '../lib/format';
import { calcDay } from '../lib/rules';
import type { Approval, AttRecord, Profile } from '../lib/types';

async function decide(me: Profile, it: Approval, ok: boolean, reason = '') {
  if (!canDecide(me, it) || it.status !== 'pending') return;
  const prev = { status: it.status, dec: it.dec };
  it.status = ok ? 'approved' : 'rejected';
  it.dec = { by: me.name, at: stamp(), reason };
  try {
    await saveApproval(it);
    if (ok && it.type === 'corr') {
      const k = it.emp + '|' + it.date;
      const cur = db.REC.get(k);
      const rec: AttRecord = cur && cur.type === 'work' ? { ...cur } : { e: it.emp, d: it.date, type: 'work', in: null, out: null, bs: null, be: null, li: { dist: null, src: 'correction' }, lo: { dist: null, src: 'correction' } };
      if (it.nw?.in != null) rec.in = it.nw.in;
      if (it.nw?.out != null) rec.out = it.nw.out;
      if (rec.in == null) rec.in = db.S.shiftStart;
      rec.corrected = true;
      await saveRecord(rec);
      await syncOt(it.emp).catch(() => undefined);
    }
  } catch (e) {
    Object.assign(it, prev);
    throw e;
  }
}

export default function Approvals() {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  const { openModal, toast } = useUI();
  if (!me || !canApprove(me)) return <Denied />;
  const a = vs.appr, all = visibleItems(me);
  const pend = all.filter((i) => i.status === 'pending'), hist = all.filter((i) => i.status === 'approved' || i.status === 'rejected');
  const f = (l: Approval[]) => (a.type === 'all' ? l : l.filter((i) => i.type === a.type));
  const list = f(a.tab === 'pending' ? pend : hist).sort((x, y) => (a.tab === 'pending' ? y.date.localeCompare(x.date) : (y.dec?.at ?? '').localeCompare(x.dec?.at ?? '')));
  const cOT = can(me, 'ot', null);

  const approve = async (it: Approval) => {
    try {
      await decide(me, it, true);
      toast(`Approved: ${db.EMPMAP[it.emp]?.name}, ${fmtShort(it.date)}${it.type === 'ot' ? ' overtime.' : ' correction.'} Totals updated.`);
    } catch (e) { toast((e as Error).message, { bad: true }); }
  };

  return (
    <>
      <PageHead title="Approvals" sub={`Corrections and extra overtime for ${me.role === 'manager' ? visibleOffices(me).map((o) => o.name).join(', ') : 'all offices'}`} />
      <div className="row" style={{ marginBottom: 12 }}>
        <Tabs value={a.tab} onChange={(v) => { a.tab = v; refresh(); }} options={[['pending', `Waiting (${pend.length})`], ['history', `History (${hist.length})`]]} />
        <Tabs value={a.type} onChange={(v) => { a.type = v; refresh(); }} options={cOT ? [['all', 'All'], ['corr', 'Corrections'], ['ot', 'Extra overtime']] : [['all', 'All'], ['corr', 'Corrections']]} />
      </div>
      {list.length ? (
        <>
          <div className="grid g2">
            {list.slice(0, a.tab === 'history' ? a.hist : 100).map((it) => (
              <ApprovalCard key={it.id} it={it} me={me} onApprove={() => approve(it)} onReject={() => openModal(<RejectDialog it={it} me={me} />)} />
            ))}
          </div>
          {a.tab === 'history' && list.length > a.hist && <div style={{ marginTop: 12 }}><button className="btn alt sm" onClick={() => { a.hist += 30; refresh(); }}>Show more ({list.length - a.hist} left)</button></div>}
        </>
      ) : (
        <Empty card title={a.tab === 'pending' ? 'All caught up' : 'No history yet'}>{a.tab === 'pending' ? 'Nothing is waiting for your decision.' : 'Decisions will appear here with old and new values.'}</Empty>
      )}
    </>
  );
}

function ApprovalCard({ it, me, onApprove, onReject }: { it: Approval; me: Profile; onApprove: () => void; onReject: () => void }) {
  const [busy, setBusy] = useState(false);
  const e = db.EMPMAP[it.emp];
  if (!e) return null;
  const r = calcDay(e, it.date), dec = canDecide(me, it), S = db.S;
  let body;
  if (it.type === 'corr') {
    body = (
      <>
        <div className="grid g2" style={{ gap: 6, marginTop: 8 }}>
          <div className="small"><span className="muted">Check-in</span><br /><s className="muted">{fmtT(it.old?.in)}</s> → <b>{fmtT(it.nw?.in)}</b></div>
          <div className="small"><span className="muted">Check-out</span><br /><s className="muted">{fmtT(it.old?.out)}</s> → <b>{fmtT(it.nw?.out)}</b></div>
        </div>
        <div className="small" style={{ marginTop: 6 }}>Reason: “{it.reason}”</div>
      </>
    );
  } else {
    const full = r.otFull, capd = Math.min(full, S.otApproveAbove);
    body = (
      <>
        <div className="small" style={{ marginTop: 8 }}>Worked {fmtT(r.inMin)} to {fmtT(r.outMin)}. Overtime {fmtH(full)} h, which is above the {fmtH(S.otApproveAbove)} h limit.</div>
        <div className="grid g2" style={{ gap: 6, marginTop: 6 }}>
          <div className="small"><span className="muted">Counted now</span><br /><b>{fmtH(it.status === 'approved' ? full : capd)} h</b></div>
          <div className="small"><span className="muted">{it.status === 'approved' ? 'Was counted before approval' : 'Needs approval'}</span><br /><b>{it.status === 'approved' ? fmtH(capd) + ' h' : fmtH(full - capd) + ' h extra'}</b></div>
        </div>
      </>
    );
  }
  return (
    <div className="card">
      <div className="row between">
        <div><b>{e.name}</b> <span className="muted small">{e.code} · {db.OFFMAP[e.officeId]?.name}</span><div className="small muted">{fmtDate(it.date)}</div></div>
        <span className={`chip ${it.type === 'ot' ? 'warn' : ''}`}>{it.type === 'ot' ? 'Extra overtime' : 'Correction'}</span>
      </div>
      {body}
      {it.status === 'pending' ? (
        dec ? (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={async () => { setBusy(true); await onApprove(); setBusy(false); }}>Approve</button>
            <button className="btn soft-bad" style={{ flex: 1 }} disabled={busy} onClick={onReject}>Reject</button>
          </div>
        ) : <div className="note" style={{ marginTop: 10 }}>Waiting for another approver. You cannot approve your own request.</div>
      ) : (
        <div className="hist">
          <span>{it.status === 'approved' ? <Pill tone="ok" icon="✓">Approved</Pill> : <Pill tone="bad" icon="✕">Rejected</Pill>} by {it.dec?.by} · {it.dec?.at}</span>
          {it.dec?.reason && <div>Reason: {it.dec.reason}</div>}
          {it.type === 'corr' && <div className="muted">Old value kept: in {fmtT(it.old?.in)}, out {fmtT(it.old?.out)}. {it.status === 'approved' ? `Record now: in ${fmtT(it.nw?.in)}, out ${fmtT(it.nw?.out)}.` : 'Record unchanged.'}</div>}
        </div>
      )}
    </div>
  );
}

function RejectDialog({ it, me }: { it: Approval; me: Profile }) {
  const { closeModal, toast } = useUI();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (reason.trim().length < 3) { setErr(true); return; }
    setBusy(true);
    try {
      await decide(me, it, false, reason.trim());
      closeModal();
      toast(`Rejected: ${db.EMPMAP[it.emp]?.name}, ${fmtShort(it.date)}${it.type === 'ot' ? ' overtime.' : ' correction.'} The record was not changed.`);
    } catch (e) { setBusy(false); toast((e as Error).message, { bad: true }); }
  };
  return (
    <>
      <h2>Reject this {it.type === 'ot' ? 'overtime' : 'correction'}?</h2>
      <div className="small muted">{db.EMPMAP[it.emp]?.name} · {fmtDate(it.date)}. The record stays as it is.</div>
      <Field label="Reason" hint="Required. The employee will see it.">
        <textarea id="rj-reason" placeholder="Example: The gate register shows a different time." value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {err && <div className="note bad">Please write a reason.</div>}
      <div className="row">
        <button className="btn bad" style={{ flex: 1 }} disabled={busy} onClick={go}>Reject</button>
        <button className="btn ghost" onClick={closeModal}>Cancel</button>
      </div>
    </>
  );
}
