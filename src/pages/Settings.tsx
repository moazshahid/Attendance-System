import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Confirm, useUI } from '../components/Overlay';
import { Denied, Empty, Field, OptionChip, PageHead, Pill, Tile } from '../components/ui';
import { deleteHoliday, deleteOffice, saveHoliday, saveOffices, saveRules } from '../data/api';
import { db, DEFAULT_S, useDb } from '../data/store';
import { isAdmin } from '../lib/access';
import { today } from '../lib/clock';
import { DOWL, fmtH, fmtShort, fromMin, monthName, toMin } from '../lib/format';
import { sheet } from '../lib/rules';
import type { Holiday, Office, Rules } from '../lib/types';

const REF_MONTH = '2026-05';
type Totals = { normal: number; ot: number; wOT: number; paid: number };
function companyTotals(): Totals {
  const t = { normal: 0, ot: 0, wOT: 0, paid: 0 };
  for (const e of db.EMPS) { const s = sheet(e, REF_MONTH).t; t.normal += s.normal; t.ot += s.ot; t.wOT += s.wOT; t.paid += s.paid; }
  return t;
}
let PREV: Totals | null = null;

function rulesProblem(D: Rules) {
  if (D.shiftEnd <= D.shiftStart) return 'Shift end must be after shift start.';
  if (D.breakEnd <= D.breakStart) return 'Break end must be after break start.';
  if (D.lateAfter < D.shiftStart) return 'Late time cannot be before the shift start.';
  if (!(D.normalMin > 0 && D.rateWork > 0 && D.rateOff > 0 && D.otApproveAbove >= 0 && D.halfBelow >= 0 && D.autoBreakAfter >= 0)) return 'Hours and rates must be positive numbers.';
  if (!D.workDays.some(Boolean)) return 'Choose at least one working day.';
  return null;
}

export default function Settings() {
  useDb();
  const { me } = useAuth();
  const { toast } = useUI();
  const [draft, setDraft] = useState<Rules>(() => structuredClone(db.S));
  const [busy, setBusy] = useState(false);
  if (!isAdmin(me)) return <Denied />;
  const D = draft, ct = companyTotals(), dirty = JSON.stringify(D) !== JSON.stringify(db.S);
  const set = (k: keyof Rules, v: number | null) => { if (v == null || Number.isNaN(v)) return; setDraft({ ...D, [k]: v }); };

  const tf = (k: keyof Rules, l: string, hint?: string) => (
    <Field label={l} hint={hint}><input type="time" value={fromMin(D[k] as number)} onChange={(e) => set(k, toMin(e.target.value))} /></Field>
  );
  const nf = (k: keyof Rules, l: string, hint: string, step: number, unit?: 'h') => (
    <Field label={l} hint={hint || undefined}>
      <input type="number" step={step} min={0} defaultValue={unit === 'h' ? +((D[k] as number) / 60).toFixed(2) : (D[k] as number)} key={String(D[k]) + JSON.stringify(db.S)}
        onBlur={(e) => { const n = parseFloat(e.target.value); set(k, unit === 'h' ? Math.round(n * 60) : n); }} />
    </Field>
  );

  const apply = async (next: Rules, msg: (before: Totals, after: Totals) => string) => {
    const p = rulesProblem(next);
    if (p) { toast(p, { bad: true }); return; }
    setBusy(true);
    const before = companyTotals();
    try {
      await saveRules(next);
      PREV = before;
      setDraft(structuredClone(next));
      toast(msg(before, companyTotals()));
    } catch (e) { toast((e as Error).message, { bad: true }); }
    setBusy(false);
  };

  return (
    <>
      <PageHead title="Settings" sub="Change a rule and save. Every total is recalculated for everyone." />
      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 8 }}>Effect on {monthName(REF_MONTH)} (all {db.EMPS.length} employees)</h3>
        <div className="grid g4">
          <Tile tone="neu" label="Normal hours" n={fmtH(ct.normal)} sub={PREV ? 'was ' + fmtH(PREV.normal) : ''} />
          <Tile tone="neu" label="Overtime hours" n={fmtH(ct.ot)} sub={PREV ? 'was ' + fmtH(PREV.ot) : ''} />
          <Tile tone="neu" label="Weighted OT hours" n={fmtH(ct.wOT)} sub={PREV ? 'was ' + fmtH(PREV.wOT) : ''} />
          <Tile tone="neu" label="Paid days" n={+ct.paid.toFixed(1)} sub={PREV ? 'was ' + +PREV.paid.toFixed(1) : ''} />
        </div>
      </div>

      <div className="card stack">
        <h2>Work and break rules</h2>
        <div className="fl">{tf('shiftStart', 'Shift starts')}{tf('shiftEnd', 'Shift ends')}{tf('lateAfter', 'Late after', 'Check-in after this time is late')}</div>
        <div className="fl">{tf('breakStart', 'Unpaid break starts')}{tf('breakEnd', 'Unpaid break ends')}{nf('autoBreakAfter', 'Take break off automatically after (hours)', 'Used when the break buttons are not used', 0.5, 'h')}</div>
        <h2>Overtime rules</h2>
        <div className="fl">
          {nf('normalMin', 'Normal hours per day', 'After the break', 0.5, 'h')}
          <Field label="Overtime counted in blocks of" hint="Only completed blocks count">
            <select value={D.otBlock} onChange={(e) => set('otBlock', +e.target.value)}>{[15, 30, 60].map((v) => <option key={v} value={v}>{v} minutes</option>)}</select>
          </Field>
          {nf('otApproveAbove', 'Manager approval needed above (hours of OT per day)', '', 0.5, 'h')}
          {nf('halfBelow', 'Half day if worked less than (hours)', '', 0.5, 'h')}
        </div>
        <div className="fl">{nf('rateWork', 'Overtime rate on working days (x)', 'Shown as weighted hours only', 0.25)}{nf('rateOff', 'Overtime rate on Sundays and holidays (x)', 'All work on these days is overtime', 0.25)}</div>
        <div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Working days</div>
          <div className="row">
            {[1, 2, 3, 4, 5, 6, 0].map((i) => (
              <OptionChip key={i} checked={D.workDays[i]} onChange={(v) => { const w = D.workDays.slice(); w[i] = v; setDraft({ ...D, workDays: w }); }}>{DOWL[i]}</OptionChip>
            ))}
          </div>
        </div>
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => apply(D, (b, a) => `Saved. All totals recalculated. May overtime: ${fmtH(b.ot)} h → ${fmtH(a.ot)} h.`)}>Save rules</button>
          <button className="btn ghost" disabled={busy} onClick={() => apply(structuredClone(DEFAULT_S), () => 'Rules reset to the demo defaults. Totals recalculated.')}>Reset to demo defaults</button>
          {dirty && <Pill tone="warn" icon="!">Not saved yet</Pill>}
        </div>
      </div>

      <div className="sec"><h2>Offices and location radius</h2></div>
      <OfficesCard />

      <div className="sec"><h2>Holidays</h2></div>
      <HolidaysCard />
    </>
  );
}

function OfficesCard() {
  const { toast, openModal, closeModal } = useUI();
  const [rows, setRows] = useState<Office[]>(() => db.OFFICES.map((o) => ({ ...o })));
  const [seen, setSeen] = useState(db.OFFICES);
  if (seen !== db.OFFICES) { setSeen(db.OFFICES); setRows(db.OFFICES.map((o) => ({ ...o }))); }
  const upd = (i: number, k: keyof Office, v: string) => setRows(rows.map((o, j) => (j === i ? { ...o, [k]: k === 'name' || k === 'city' ? v : (v as unknown as number) } : o)));

  const save = async () => {
    const bad: string[] = [];
    const list = rows.map((o) => {
      const lat = parseFloat(String(o.lat)), lng = parseFloat(String(o.lng)), rad = parseFloat(String(o.radius));
      if (!o.name.trim() || Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(rad) || rad < 10) bad.push(o.name || o.id);
      return { ...o, name: o.name.trim(), city: o.city.trim(), lat, lng, radius: Math.round(rad) };
    });
    if (bad.length) { toast('Check these offices: name, coordinates and a radius of at least 10 m. (' + bad.join(', ') + ')', { bad: true }); return; }
    try { await saveOffices(list); toast('Offices saved. Outside-office flags were recalculated.'); } catch (e) { toast((e as Error).message, { bad: true }); }
  };

  return (
    <div className="card stack">
      <div className="table-wrap">
        <table>
          <thead><tr><th>Office</th><th>City</th><th>Latitude</th><th>Longitude</th><th>Radius (m)</th><th>Staff</th><th></th></tr></thead>
          <tbody>
            {rows.map((o, i) => {
              const n = db.EMPS.filter((e) => e.officeId === o.id).length;
              return (
                <tr key={o.id}>
                  <td><input type="text" value={o.name} aria-label="Office name" onChange={(e) => upd(i, 'name', e.target.value)} /></td>
                  <td><input type="text" value={o.city} aria-label="City" onChange={(e) => upd(i, 'city', e.target.value)} /></td>
                  <td><input type="number" step="0.0001" value={o.lat} aria-label="Latitude" onChange={(e) => upd(i, 'lat', e.target.value)} /></td>
                  <td><input type="number" step="0.0001" value={o.lng} aria-label="Longitude" onChange={(e) => upd(i, 'lng', e.target.value)} /></td>
                  <td><input type="number" min="10" step="10" value={o.radius} aria-label="Radius in metres" onChange={(e) => upd(i, 'radius', e.target.value)} /></td>
                  <td className="num">{n}</td>
                  <td>{!n && <button className="btn ghost sm" onClick={() => openModal(<Confirm bad label="Remove office" text={<>Remove <b>{o.name}</b>? People lose access to it.</>} onYes={() => { closeModal(); void deleteOffice(o.id).then(() => toast(o.name + ' removed.'), (e) => toast(e.message, { bad: true })); }} />)}>Remove</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn" onClick={save}>Save offices</button>
        <button className="btn alt" onClick={() => openModal(<OfficeDialog />)}>Add office</button>
      </div>
    </div>
  );
}

function OfficeDialog() {
  const { closeModal, toast } = useUI();
  const [f, setF] = useState({ name: '', city: '', lat: '25.2048', lng: '55.2708', rad: '150' });
  const [err, setErr] = useState('');
  const go = async () => {
    const lat = parseFloat(f.lat), lng = parseFloat(f.lng), rad = parseFloat(f.rad), n = f.name.trim();
    if (!n || Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(rad) || rad < 10) { setErr('Enter a name, valid coordinates and a radius of at least 10 m.'); return; }
    const o: Office = { id: 'O' + Date.now().toString(36).toUpperCase(), name: n, city: f.city.trim(), lat, lng, radius: Math.round(rad), sort: db.OFFICES.length + 1 };
    try { await saveOffices([...db.OFFICES, o]); closeModal(); toast(n + ' added. You can now give people access to it.'); } catch (e) { setErr((e as Error).message); }
  };
  const inp = (k: keyof typeof f, l: string, type = 'text') => <Field label={l}><input type={type} step={type === 'number' ? '0.0001' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <>
      <h2>Add office</h2>
      {inp('name', 'Office name')}{inp('city', 'City')}
      <div className="fl">{inp('lat', 'Latitude', 'number')}{inp('lng', 'Longitude', 'number')}{inp('rad', 'Radius (m)', 'number')}</div>
      {err && <div className="note bad">{err}</div>}
      <div className="row"><button className="btn" style={{ flex: 1 }} onClick={go}>Add office</button><button className="btn ghost" onClick={closeModal}>Cancel</button></div>
    </>
  );
}

function HolidaysCard() {
  const { toast, openModal, closeModal } = useUI();
  const list = db.HOLIDAYS.slice().sort((a, b) => a.from.slice(5).localeCompare(b.from.slice(5)));
  return (
    <div className="card stack">
      {list.length ? (
        <div className="list">
          {list.map((h) => (
            <div key={h.id} className="item" style={{ cursor: 'default' }}>
              <div className="grow">
                <b>{h.name}</b>
                <div className="small muted">
                  {h.from === h.to ? fmtShort(h.from) : fmtShort(h.from) + ' to ' + fmtShort(h.to)}{h.yearly ? ' · every year' : ' · ' + h.from.slice(0, 4)} · {h.offices === 'all' ? 'All offices' : h.offices.map((i) => db.OFFMAP[i]?.name ?? i).join(', ')}
                </div>
              </div>
              <button className="btn alt sm" onClick={() => openModal(<HolidayDialog h={h} />)}>Edit</button>
              <button className="btn ghost sm" onClick={() => openModal(<Confirm bad label="Remove holiday" text={<>Remove <b>{h.name}</b>? Those days become normal working days again and totals are recalculated.</>} onYes={() => { closeModal(); void deleteHoliday(h.id).then(() => toast(h.name + ' removed. Totals recalculated.'), (e) => toast(e.message, { bad: true })); }} />)}>Remove</button>
            </div>
          ))}
        </div>
      ) : <Empty title="No holidays">Add one below.</Empty>}
      <div><button className="btn alt" onClick={() => openModal(<HolidayDialog />)}>Add holiday</button></div>
      <div className="small muted">A holiday is a paid day. Nobody has to check in. Any work done on a holiday counts as overtime.</div>
    </div>
  );
}

function HolidayDialog({ h }: { h?: Holiday }) {
  const { closeModal, toast } = useUI();
  const T = today();
  const [f, setF] = useState({ name: h?.name ?? '', from: h?.from ?? T, to: h?.to ?? T, yearly: h?.yearly ?? false });
  const [all, setAll] = useState(!h || h.offices === 'all');
  const [sel, setSel] = useState<string[]>(h && h.offices !== 'all' ? h.offices : db.OFFICES.map((o) => o.id));
  const [err, setErr] = useState('');
  const go = async () => {
    const n = f.name.trim();
    if (!n) return setErr('Enter a holiday name.');
    if (!f.from || !f.to) return setErr('Choose the first and last day.');
    if (f.to < f.from) return setErr('The last day must not be before the first day.');
    if (!all && !sel.length) return setErr('Choose at least one office, or All offices.');
    const rec: Holiday = { id: h?.id ?? 'h' + Date.now().toString(36), name: n, from: f.from, to: f.to, yearly: f.yearly, offices: all ? 'all' : sel };
    try { await saveHoliday(rec); closeModal(); toast(`${n} saved. Totals recalculated.`); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <h2>{h ? 'Edit' : 'Add'} holiday</h2>
      <Field label="Name"><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="fl">
        <Field label="From"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      </div>
      <div><OptionChip checked={f.yearly} onChange={(v) => setF({ ...f, yearly: v })}>Repeats every year</OptionChip></div>
      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Offices</div>
        <div className="row">
          <OptionChip checked={all} onChange={setAll}>All offices</OptionChip>
          {db.OFFICES.map((o) => (
            <OptionChip key={o.id} disabled={all} checked={all || sel.includes(o.id)} onChange={(v) => setSel(v ? [...sel, o.id] : sel.filter((x) => x !== o.id))}>{o.name}</OptionChip>
          ))}
        </div>
      </div>
      {err && <div className="note bad">{err}</div>}
      <div className="row"><button className="btn" style={{ flex: 1 }} onClick={go}>Save holiday</button><button className="btn ghost" onClick={closeModal}>Cancel</button></div>
    </>
  );
}
