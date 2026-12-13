// "Ask for a correction" dialog: the employee proposes new times, a manager decides.
import { useState } from 'react';
import { addApproval, newId, stamp } from '../data/api';
import { db } from '../data/store';
import { months, today } from '../lib/clock';
import { addDays, fmtDate, fromMin, toMin } from '../lib/format';
import { calcDay, managerOf } from '../lib/rules';
import type { Employee } from '../lib/types';
import { useUI } from './Overlay';
import { Field, ST } from './ui';

function corrDates() {
  const a: string[] = [], T = today(), M = months();
  for (let i = 0; i < 15; i++) { const d = addDays(T, -i); if (M.includes(d.slice(0, 7))) a.push(d); }
  return a;
}

export function CorrectionForm({ emp, date: initial }: { emp: Employee; date?: string }) {
  const { closeModal, toast } = useUI();
  const T = today();
  const dates = corrDates();
  const first = initial || dates.find((d) => { const r = calcDay(emp, d); return r.status !== 'off' && r.status !== 'holiday' && d < T; }) || T;
  const [date, setDate] = useState(first);
  const r0 = calcDay(emp, first);
  const [tin, setIn] = useState(fromMin(r0.rec?.in));
  const [tout, setOut] = useState(fromMin(r0.rec?.out));
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = (d: string) => { setDate(d); const r = calcDay(emp, d); setIn(fromMin(r.rec?.in)); setOut(fromMin(r.rec?.out)); };

  async function send() {
    const i = toMin(tin), o = toMin(tout), why = reason.trim();
    if (i == null && o == null) return setErr('Enter the correct check-in or check-out time.');
    if (i != null && o != null && o <= i) return setErr('Check-out must be after check-in.');
    if (why.length < 5) return setErr('Please write a short reason.');
    if (db.APPROVALS.some((a) => a.type === 'corr' && a.emp === emp.id && a.date === date && a.status === 'pending')) return setErr('You already have a request waiting for this day.');
    const rec = calcDay(emp, date).rec, m = managerOf(emp.officeId);
    setBusy(true);
    try {
      await addApproval({
        id: newId(), type: 'corr', emp: emp.id, date, status: 'pending', reason: why, created: stamp(),
        old: { in: rec?.in ?? null, out: rec?.out ?? null },
        nw: { in: i != null ? i : rec?.in ?? null, out: o != null ? o : rec?.out ?? null },
      });
      closeModal();
      toast(`Request sent to ${m.name}. You will see the answer on this page.`);
    } catch (e) { setBusy(false); setErr((e as Error).message); }
  }

  return (
    <>
      <h2>Ask for a correction</h2>
      <div className="small muted">Your office manager will approve or reject this. The old times are kept for the record.</div>
      <Field label="Day">
        <select id="c-date" value={date} onChange={(e) => pick(e.target.value)}>
          {dates.map((d) => <option key={d} value={d}>{fmtDate(d)} · {ST[calcDay(emp, d).status][2]}</option>)}
        </select>
      </Field>
      <div className="fl">
        <Field label="Correct check-in"><input type="time" id="c-in" value={tin} onChange={(e) => setIn(e.target.value)} /></Field>
        <Field label="Correct check-out"><input type="time" id="c-out" value={tout} onChange={(e) => setOut(e.target.value)} /></Field>
      </div>
      <Field label="Reason" hint="Required. Say what went wrong.">
        <textarea id="c-reason" placeholder="Example: I forgot to check out when I left at 6 PM." value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {err && <div className="note bad">{err}</div>}
      <div className="row">
        <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send request'}</button>
        <button className="btn ghost" onClick={closeModal}>Cancel</button>
      </div>
    </>
  );
}
