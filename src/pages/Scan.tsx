import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { LocationPicker, resolveLoc, SIMS, type LocChoice } from '../components/LocationPicker';
import { useUI } from '../components/Overlay';
import { Photo, PhotoModal, Placeholder } from '../components/ScanPhotos';
import { Av, Denied, Empty, Field, PageHead, Pill, StatusBadge, Tabs } from '../components/ui';
import { addScan, clearToday, newId, saveRecord, setPhotoFlag, syncOt } from '../data/api';
import { db, useDb } from '../data/store';
import { useRefresh } from '../data/viewState';
import { badgeToken, parseBadge } from '../lib/badges';
import { canApprove, canScan, inScope, scope, visibleOffices } from '../lib/access';
import { curMin, today } from '../lib/clock';
import { addDays, fmtDist, fmtH, fmtHM, fmtShort, fmtT } from '../lib/format';
import { calcDay } from '../lib/rules';
import type { AttRecord, Employee, Loc, Profile, Scan as ScanT } from '../lib/types';

type Tone = 'ok' | 'warn' | 'bad';
interface Result { tone: Tone; title: string; msg: string; time?: string; at: string; emp: Employee | null; entry?: ScanT; photo: string | null }

// Scanner state survives moving between pages, like the rest of the screen state.
const SC = {
  tab: 'scan' as 'scan' | 'log', mode: 'auto' as 'auto' | 'in' | 'out', office: null as string | null,
  loc: { src: 'sim', sim: 'in', gps: { state: 'idle' } } as LocChoice,
  last: null as Result | null, recent: [] as { tone: Tone; title: string; emp: string; at: string }[],
  q: '', shown: 12, log: { range: 'today', office: 'all', filter: 'all', shown: 30 },
};

const scanOffices = (u: Profile) => { const sc = scope(u); return visibleOffices(u).filter((o) => sc.some((e) => e.officeId === o.id)); };
const locLabel = () => (SC.loc.src === 'gps' && SC.loc.gps.state === 'ok' ? 'Using real GPS' : 'Simulated: ' + SIMS[SC.loc.sim][0].toLowerCase());
const visibleScans = (u: Profile) => db.SCANS.filter((s) => (s.emp == null ? u.role === 'owner' || u.role === 'hr' || s.by === u.id : inScope(u, s.emp)));

async function handleScan(u: Profile, raw: string, photo: string | null, method: 'qr' | 'manual'): Promise<Result | null> {
  if (!canScan(u) || !SC.office) return null;
  const T = today(), off = db.OFFMAP[SC.office], loc = resolveLoc(SC.loc, off), now = curMin();
  const log = (o: Partial<ScanT>) => {
    const s: ScanT = {
      id: newId(), emp: null, date: T, t: now, kind: 'in', by: u.id, byName: u.name + ' · ' + off.name, office: SC.office, photo,
      sim: !photo, method, result: 'ok', flag: false, dist: loc.dist, ts: Date.now(), ...o,
    };
    void addScan(s).catch(() => undefined);
    return s;
  };
  let emp: Employee | null = null;
  let res: Omit<Result, 'at' | 'photo' | 'emp'> & { emp?: Employee | null } | null = null;

  if (method === 'manual') {
    const n = parseInt(raw.replace(/\D/g, ''), 10);
    emp = Number.isNaN(n) ? null : db.EMPS.find((e) => e.code === 'NEC-' + String(n).padStart(4, '0')) ?? null;
    if (!emp || !inScope(u, emp.id)) { emp = null; res = { tone: 'bad', title: 'Number not found', msg: 'Check the badge number and try again.' }; }
  } else {
    const p = parseBadge(raw);
    if (p.ok) {
      emp = p.emp;
      if (!inScope(u, emp.id)) { res = { tone: 'bad', title: 'Not on your list', msg: `${emp.name} does not work at a site you scan for. Nothing was recorded.` }; }
    } else if (p.reason === 'revoked') {
      if (p.emp && inScope(u, p.emp.id)) log({ emp: p.emp.id, result: 'revoked', flag: true });
      res = { tone: 'bad', title: 'Badge was replaced', msg: 'This badge is no longer valid. Ask the worker for the new badge. The attempt was logged with a photo.', emp: p.emp };
    } else {
      log({ emp: null, result: 'invalid', flag: true });
      res = { tone: 'bad', title: 'Badge not recognised', msg: 'This code was not issued by the company. The attempt was logged with a photo.' };
    }
  }

  let entry: ScanT | undefined;
  if (!res && emp) {
    const key = emp.id + '|' + T, rec = db.REC.get(key), r0 = calcDay(emp, T);
    const working = rec?.type === 'work', open = working && rec!.out == null, done = working && rec!.out != null;
    const last = db.SCANS.filter((s) => s.emp === emp!.id && s.date === T && s.result === 'ok').pop();
    const reopen = SC.mode === 'auto' && done;
    const kind: 'in' | 'out' = SC.mode === 'in' ? 'in' : SC.mode === 'out' ? 'out' : open ? 'out' : 'in';
    if (rec?.type === 'leave' && !r0.dt.h) res = { tone: 'warn', title: 'On approved leave', msg: `${emp.name} is on leave today. Nothing was recorded. Ask the office manager if this is wrong.` };
    else if (last?.ts && Date.now() - last.ts < 4000) res = { tone: 'warn', title: 'Already scanned', msg: 'This badge was scanned a moment ago. Nothing was changed.' };
    else if (kind === 'in' && working && !reopen) res = { tone: 'warn', title: 'Already checked in', msg: `${emp.name} checked in at ${fmtT(rec!.in)}. Nothing was changed.` };
    else if (kind === 'out' && !working) res = { tone: 'bad', title: 'No check-in today', msg: `${emp.name} has not checked in today. Scan Check in first.` };
    else if (kind === 'out' && done) res = { tone: 'warn', title: 'Already checked out', msg: `${emp.name} checked out at ${fmtT(rec!.out)}. Nothing was changed.` };
    if (!res) {
      const L: Loc = { dist: loc.dist, src: 'scan', lat: loc.lat, lng: loc.lng, by: u.id };
      let next: AttRecord;
      if (kind === 'in' && reopen) next = { ...rec!, out: null, lo: null, src: 'scan' };
      else if (kind === 'in') next = { e: emp.id, d: T, type: 'work', src: 'scan', in: now, out: null, bs: null, be: null, li: L, lo: null };
      else next = { ...rec!, out: Math.max(now, (rec!.in ?? now) + 1), lo: L, src: 'scan' };
      try { await saveRecord(next); }
      catch (e) { return { tone: 'bad', title: 'Not saved', msg: (e as Error).message, at: fmtT(now), emp, photo }; }
      const r = calcDay(emp, T), outside = (loc.dist ?? 0) > off.radius;
      entry = log({ emp: emp.id, kind, late: kind === 'in' ? r.late : null, outside });
      if (kind === 'out') await syncOt(emp.id).catch(() => undefined);
      const r2 = calcDay(emp, T);
      const parts: string[] = [];
      if (kind === 'in') parts.push(r2.off ? 'Work today counts as overtime.' : r2.late ? `Late by ${fmtHM(now - db.S.lateAfter)}.` : 'On time.');
      else parts.push(`Worked ${fmtHM(r2.netMin)}${r2.otMin ? ', overtime ' + fmtH(r2.otMin) + ' h' : ''}.` + (r2.otPend ? ' Extra overtime sent for approval.' : ''));
      if (outside) parts.push(`The scanner is ${fmtDist(loc.dist ?? 0)} from ${off.name}, outside the ${off.radius} m radius. Recorded and flagged.`);
      if (method === 'manual') parts.push('Entered by number, no badge scanned.');
      res = { tone: (r2.late && kind === 'in') || outside ? 'warn' : 'ok', title: kind === 'in' ? 'Checked in' : 'Checked out', time: fmtT(now), msg: parts.join(' ') };
    }
  }
  const out: Result = { ...res!, emp: res?.emp ?? emp, entry, at: fmtT(now), photo };
  SC.last = out;
  SC.recent = [{ tone: out.tone, title: out.title, emp: out.emp ? out.emp.name : 'Unknown badge', at: out.at }, ...SC.recent].slice(0, 8);
  try { navigator.vibrate?.(out.tone === 'ok' ? 60 : [80, 60, 80]); } catch { /* not supported */ }
  return out;
}

export default function ScanPage() {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  if (!me || !canScan(me)) return <Denied />;
  const offs = scanOffices(me);
  if (!offs.some((o) => o.id === SC.office)) SC.office = offs[0]?.id ?? null;
  const full = ['owner', 'hr', 'manager'].includes(me.role);
  if (!full) SC.tab = 'scan';
  if (!offs.length || !SC.office) return <><PageHead title="Scan badges" /><Empty card title="No workers assigned">Ask the Owner or HR Admin to give you an office.</Empty></>;
  const o = db.OFFMAP[SC.office];
  return (
    <>
      <PageHead title={SC.tab === 'log' ? 'Scan log' : 'Scan badges'} sub={SC.tab === 'log' ? 'Every scan with its photo.' : offs.length > 1 ? '' : `${o.name} · ${o.city}`}>
        {full && <Tabs label="Scanner view" value={SC.tab} onChange={(v) => { SC.tab = v; refresh(); }} options={[['scan', 'Scanner'], ['log', 'Scan log']]} />}
      </PageHead>
      {SC.tab === 'log' ? <ScanLog me={me} /> : <Scanner me={me} key={SC.office} onOffice={(id) => { SC.office = id; refresh(); }} />}
    </>
  );
}

function Scanner({ me, onOffice }: { me: Profile; onOffice: (id: string) => void }) {
  const refresh = useRefresh();
  const { openModal, toast } = useUI();
  const [cam, setCam] = useState({ on: false, msg: 'Camera is off.' });
  const [manual, setManual] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const camState = useRef({ stream: null as MediaStream | null, timer: 0, cv: null as HTMLCanvasElement | null, last: '', lastAt: 0, busy: false });
  const offs = scanOffices(me), o = db.OFFMAP[SC.office!], T = today();
  const loc = resolveLoc(SC.loc, o), out = (loc.dist ?? 0) > o.radius;
  const mine = db.SCANS.filter((s) => s.date === T && s.by === me.id && s.result === 'ok');

  const run = async (raw: string, photo: string | null, method: 'qr' | 'manual') => {
    const c = camState.current;
    if (c.busy) return;
    c.busy = true;
    try { await handleScan(me, raw, photo, method); } finally { c.busy = false; refresh(); }
  };
  const runRef = useRef(run);
  runRef.current = run;

  const stop = () => {
    const c = camState.current;
    window.clearInterval(c.timer);
    c.stream?.getTracks().forEach((t) => t.stop());
    c.stream = null;
  };
  useEffect(() => stop, []);

  const tick = () => {
    const v = video.current, c = camState.current;
    if (!v || !v.videoWidth || c.busy) return;
    const cv = c.cv ?? (c.cv = document.createElement('canvas'));
    const w = Math.min(480, v.videoWidth), h = Math.round((v.videoHeight * w) / v.videoWidth);
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(v, 0, 0, w, h);
    let code: ReturnType<typeof jsQR> = null;
    try { code = jsQR(x.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' }); } catch { /* ignore frame */ }
    if (code?.data) {
      const now = Date.now();
      if (code.data === c.last && now - c.lastAt < 3000) return;
      c.last = code.data; c.lastAt = now;
      const p = document.createElement('canvas');
      p.width = 240; p.height = Math.round((240 * h) / w);
      p.getContext('2d')!.drawImage(cv, 0, 0, p.width, p.height);
      void runRef.current(code.data, p.toDataURL('image/jpeg', 0.6), 'qr');
    }
  };
  const start = async () => {
    const v = video.current;
    if (!v) return;
    if (!navigator.mediaDevices?.getUserMedia) { setCam({ on: false, msg: 'This page cannot use the camera here. Use the demo tools below. The camera needs https.' }); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      camState.current.stream = s;
      v.srcObject = s;
      await v.play();
      setCam({ on: true, msg: 'Point the camera at a badge.' });
      window.clearInterval(camState.current.timer);
      camState.current.timer = window.setInterval(tick, 220);
    } catch (e) {
      setCam({ on: false, msg: ((e as Error)?.name === 'NotAllowedError' ? 'Camera permission is blocked.' : 'No camera could be opened.') + ' Use the demo tools below, or allow the camera.' });
    }
  };

  const clear = async () => {
    const ids = scope(me).filter((e) => e.officeId === SC.office).map((e) => e.id);
    try {
      await clearToday(ids);
      SC.last = null; SC.recent = [];
      toast(`Cleared today's attendance for ${ids.length} workers at ${o.name}. You can scan them again.`);
    } catch (e) { toast((e as Error).message, { bad: true }); }
  };

  const q = SC.q.trim().toLowerCase();
  const roster = scope(me).filter((e) => e.officeId === SC.office && (!q || (e.name + ' ' + e.code + ' ' + e.title).toLowerCase().includes(q)));

  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      {offs.length > 1 && (
        <Field label="Scanning at">
          <select value={SC.office!} onChange={(e) => { stop(); onOffice(e.target.value); }}>{offs.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.city}</option>)}</select>
        </Field>
      )}
      {out && <div className="note warn">This device is {fmtDist(loc.dist ?? 0)} from {o.name}. Scans will be flagged.</div>}
      <div className={`camwrap ${cam.on ? 'on' : ''}`}>
        <video ref={video} playsInline muted />
        <div className="reticle" aria-hidden="true" />
        <div className="camsg">{cam.msg}</div>
      </div>
      <div className="row between">
        {cam.on
          ? <button className="btn ghost" style={{ flex: 1 }} onClick={() => { stop(); setCam({ on: false, msg: 'Camera is off.' }); }}>Stop camera</button>
          : <button className="btn" style={{ flex: 1, minHeight: 56, fontSize: '1.05rem' }} onClick={start}>Start camera</button>}
        <span className="chip" style={{ margin: 0 }}>{mine.filter((s) => s.kind === 'in').length} in · {mine.filter((s) => s.kind === 'out').length} out</span>
      </div>
      <ResultCard r={SC.last} />
      <details className="card more">
        <summary>More options</summary>
        <div className="stack" style={{ marginTop: 12 }}>
          <div>
            <div style={{ fontWeight: 700, marginBottom: 6, fontSize: '.88rem' }}>What does a scan do?</div>
            <Tabs label="Scan mode" value={SC.mode} onChange={(v) => { SC.mode = v; refresh(); }} options={[['auto', 'Auto'], ['in', 'Check in'], ['out', 'Check out']]} />
            <div className="small muted" style={{ marginTop: 6 }}>Auto: first scan checks in, the next one checks out.</div>
          </div>
          <div className="fl" style={{ alignItems: 'flex-end' }}>
            <Field label="Badge damaged? Type the number"><input type="text" inputMode="numeric" placeholder="Example: 0042" autoComplete="off" value={manual} onChange={(e) => setManual(e.target.value)} /></Field>
            <button className="btn alt" style={{ flex: '0 0 auto' }} onClick={() => { if (!manual.trim()) { toast('Type the badge number first.', { bad: true }); return; } void run(manual, null, 'manual'); setManual(''); }}>Record</button>
          </div>
          <div className="row">
            <span className={`chip ${out ? 'bad' : ''}`} style={{ margin: 0 }}>{locLabel()} · {fmtDist(loc.dist ?? 0)}</span>
            <button className="btn ghost sm" onClick={() => openModal(<ScanLocDialog onSaved={refresh} />)}>Change location</button>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Recent scans</h3>
            {SC.recent.length ? (
              <div className="list">
                {SC.recent.map((x, i) => (
                  <div key={i} className="item" style={{ cursor: 'default', padding: '8px 12px' }}>
                    <Pill tone={x.tone} icon={x.tone === 'ok' ? '✓' : x.tone === 'warn' ? '!' : '✕'}>{x.title}</Pill>
                    <div className="grow small">{x.emp}</div><span className="small muted num">{x.at}</span>
                  </div>
                ))}
              </div>
            ) : <div className="small muted">No scans yet on this device.</div>}
          </div>
        </div>
      </details>
      <details className="card more">
        <summary>Demo tools (no camera needed)</summary>
        <div className="stack" style={{ marginTop: 12 }}>
          <div className="small muted">Tap Scan badge to act as the scanner for a worker.</div>
          <Field label="Find a worker"><input type="search" placeholder="Name, number or job title" value={SC.q} onChange={(e) => { SC.q = e.target.value; SC.shown = 12; refresh(); }} /></Field>
          <div className="row">
            <button className="btn ghost sm" onClick={() => run('NECB:NEC-0042:1:zzzzzz', null, 'qr')}>Scan a fake badge</button>
            <button className="btn ghost sm" onClick={() => { const e = roster[0] ?? scope(me).find((x) => x.officeId === SC.office); if (e) void run(badgeToken(e, 0), null, 'qr'); }}>Scan a replaced badge</button>
            <button className="btn ghost sm" onClick={clear}>Clear today's attendance</button>
          </div>
          {roster.length ? (
            <>
              <div className="list">
                {roster.slice(0, SC.shown).map((e) => {
                  const r = calcDay(e, T);
                  return (
                    <div key={e.id} className="item" style={{ cursor: 'default' }}>
                      <Av e={e} />
                      <div className="grow"><b>{e.name}</b> <span className="muted small">{e.code}</span><div className="small muted">{e.title} · <StatusBadge st={r.status} />{r.inMin != null && <> <span className="num">In {fmtT(r.inMin)}</span></>}</div></div>
                      <button className="btn alt sm" onClick={() => run(badgeToken(e), null, 'qr')}>Scan badge</button>
                    </div>
                  );
                })}
              </div>
              {roster.length > SC.shown && <div style={{ marginTop: 10 }}><button className="btn alt sm" onClick={() => { SC.shown += 15; refresh(); }}>Show more ({roster.length - SC.shown} left)</button></div>}
            </>
          ) : <Empty title="No workers match">Try a different name or number.</Empty>}
        </div>
      </details>
    </div>
  );
}

function ResultCard({ r }: { r: Result | null }) {
  if (!r) return <Empty title="Ready to scan">Point the camera at a worker's badge. The worker only has to wear it.</Empty>;
  const emp = r.emp;
  return (
    <div className={`res ${r.tone}`} role="status">
      {r.entry ? <Photo s={r.entry} size={84} /> : r.photo ? <img className="phimg" src={r.photo} alt="Photo captured at the scan" style={{ width: 84, height: 84 }} /> : <Placeholder emp={emp} size={84} label={!!emp} />}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="big">{r.tone === 'ok' ? '✓ ' : r.tone === 'warn' ? '! ' : '✕ '}{r.title}{r.time ? ' · ' + r.time : ''}</div>
        {emp && (r.tone !== 'bad' || r.title === 'No check-in today') && <div><b>{emp.name}</b> <span className="muted small">{emp.code} · {emp.title}</span></div>}
        <div className="small">{r.msg}</div>
        {r.entry && <div className="small muted" style={{ marginTop: 4 }}>{r.entry.photo ? 'Photo captured automatically from the camera.' : 'Photo is simulated in this demo. With the camera on, the frame is saved automatically.'}</div>}
      </div>
    </div>
  );
}

function ScanLocDialog({ onSaved }: { onSaved: () => void }) {
  const { closeModal, toast } = useUI();
  const [c, setC] = useState<LocChoice>({ ...SC.loc });
  const o = db.OFFMAP[SC.office!];
  return (
    <>
      <h2>Scanner location</h2>
      <div className="small muted">Every scan is stamped with where this device is. A scan outside the {o.radius} m office radius is accepted but flagged.</div>
      <LocationPicker office={o} value={c} onChange={setC} />
      <div className="row">
        <button className="btn" style={{ flex: 1 }} onClick={() => {
          SC.loc = { ...c, src: c.src === 'gps' && c.gps.state === 'ok' ? 'gps' : 'sim' };
          closeModal(); onSaved();
          toast('Scanner location saved: ' + locLabel().toLowerCase() + '.');
        }}>Save</button>
        <button className="btn ghost" onClick={closeModal}>Cancel</button>
      </div>
    </>
  );
}

function ScanLog({ me }: { me: Profile }) {
  const refresh = useRefresh();
  const { openModal, toast } = useUI();
  const L = SC.log, T = today(), offs = scanOffices(me);
  const from = L.range === 'today' ? T : L.range === 'yesterday' ? addDays(T, -1) : addDays(T, -6), to = L.range === 'yesterday' ? addDays(T, -1) : T;
  const vis = visibleScans(me);
  let rows = vis.filter((s) => s.date >= from && s.date <= to && (L.office === 'all' || s.office === L.office));
  if (L.filter === 'review') rows = rows.filter((s) => s.flag);
  else if (L.filter === 'problems') rows = rows.filter((s) => s.result !== 'ok');
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.t - a.t || (b.id > a.id ? 1 : -1));
  const cLoc = me.role === 'owner' || me.role === 'hr' || !!me.perms.loc;
  const flagged = vis.filter((s) => s.flag && s.date >= addDays(T, -6)).length;
  const flag = (s: ScanT, on: boolean) => setPhotoFlag(s, on).then(
    () => toast(on ? 'Photo flagged for review. A manager will see it on the dashboard.' : 'Flag cleared. The photo matches the worker.'),
    (e) => toast(e.message, { bad: true }),
  );
  const sel = (label: string, value: string, set: (v: string) => void, opts: [string, string][]) => (
    <Field label={label}><select value={value} onChange={(e) => { set(e.target.value); L.shown = 30; refresh(); }}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
  );
  return (
    <>
      <div className="card stack" style={{ marginBottom: 12 }}>
        <div className="fl">
          {sel('When', L.range, (v) => (L.range = v), [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days']])}
          {sel('Office', L.office, (v) => (L.office = v), [['all', 'All my offices'], ...offs.map((o): [string, string] => [o.id, o.name])])}
          {sel('Show', L.filter, (v) => (L.filter = v), [['all', 'All scans'], ['review', 'Photo to review'], ['problems', 'Problems only']])}
        </div>
        {flagged > 0 && <div className="note warn">{flagged} scan{flagged > 1 ? 's' : ''} in the last 7 days {flagged > 1 ? 'are' : 'is'} flagged for photo review.</div>}
      </div>
      {!rows.length ? <Empty card title="No scans to show">Scans appear here as soon as a badge is scanned.</Empty> : (
        <>
          <div className="list">
            {rows.slice(0, L.shown).map((s) => {
              const e = s.emp != null ? db.EMPMAP[s.emp] : null, o = s.office ? db.OFFMAP[s.office] : null, bad = s.result !== 'ok';
              const outside = s.dist != null && s.dist > (o?.radius ?? 150);
              const open = () => openModal(<PhotoModal scans={[s]} title={e ? e.name : 'Unrecognised badge'} />);
              return (
                <div key={s.id} className="item" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                  <button className="plain" aria-label="Open photo" onClick={open}><Photo s={s} size={56} /></button>
                  <div className="grow">
                    <div><b>{e ? e.name : 'Unrecognised badge'}</b> <span className="muted small">{e?.code ?? ''}</span></div>
                    <div className="small muted">{fmtShort(s.date)} · {fmtT(s.t)} · {s.kind === 'in' ? 'Check in' : 'Check out'} · {s.byName}</div>
                    <div>
                      {bad && <span className="chip bad">{s.result === 'revoked' ? 'Replaced badge' : 'Not recognised'}</span>}
                      {s.method === 'manual' && <span className="chip warn">Entered by number</span>}
                      {s.late && <span className="chip warn">Late</span>}
                      {cLoc && outside && <span className="chip bad">Scanner outside office</span>}
                      {s.flag && !bad && <span className="chip bad">Photo to review</span>}
                      {s.sim && <span className="chip">Simulated photo</span>}
                    </div>
                  </div>
                  <div className="stack" style={{ gap: 6 }}>
                    <button className="btn ghost sm" onClick={open}>Photo</button>
                    {s.flag
                      ? canApprove(me) && <button className="btn alt sm" onClick={() => flag(s, false)}>Clear flag</button>
                      : e && <button className="btn ghost sm" onClick={() => flag(s, true)}>Flag photo</button>}
                  </div>
                </div>
              );
            })}
          </div>
          {rows.length > L.shown && <div style={{ marginTop: 10 }}><button className="btn alt sm" onClick={() => { L.shown += 30; refresh(); }}>Show more ({rows.length - L.shown} left)</button></div>}
          <div className="small muted" style={{ marginTop: 8 }}>{rows.length} scan{rows.length > 1 ? 's' : ''} shown.</div>
        </>
      )}
    </>
  );
}
