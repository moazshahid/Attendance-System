import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AttendanceChart, Trends } from '../components/Charts';
import { Icon } from '../components/Icon';
import { useUI } from '../components/Overlay';
import { Av, Empty, PageHead, StatCard, StatusBadge, Tabs } from '../components/ui';
import { db, useDb } from '../data/store';
import { useRefresh, vs } from '../data/viewState';
import { can, canPhoto, scope, visibleOffices } from '../lib/access';
import { months, today } from '../lib/clock';
import { DOWL, addDays, dow, fmtDate, fmtShort, fmtT, monthName, pad } from '../lib/format';
import { bucket, calcDay } from '../lib/rules';
import type { Employee, Profile } from '../lib/types';

function monthPct(e: Employee) {
  const T = today(), ym = T.slice(0, 7);
  let att = 0, abs = 0;
  for (let k = 1; ; k++) { const dt = ym + '-' + pad(k); if (dt > T) break; const b = bucket(calcDay(e, dt)); if (b === 'present' || b === 'late') att++; else if (b === 'absent') abs++; }
  return att + abs ? Math.round((att / (att + abs)) * 100) : null;
}

export default function Dashboard() {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  const { toast } = useUI();
  const nav = useNavigate();
  const loc = useLocation();
  const qRef = useRef<HTMLInputElement>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  const st = loc.state as { focusSearch?: number; office?: string } | null;

  useEffect(() => {
    if (st?.focusSearch) { qRef.current?.scrollIntoView({ block: 'center' }); qRef.current?.focus(); }
    if (st?.office) peopleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [st]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); qRef.current?.scrollIntoView({ block: 'center' }); qRef.current?.focus(); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  if (!me) return null;
  const d = vs.dash, T = today(), M = months();
  if (!d.date) d.date = T;
  const sc = scope(me), valid = M.includes(d.date.slice(0, 7)), range = d.range || '14';
  const rows = sc.map((e) => ({ e, r: calcDay(e, d.date) }));
  const cnt = { present: 0, late: 0, absent: 0, leave: 0, notin: 0, none: 0 };
  if (valid) rows.forEach((x) => cnt[bucket(x.r)]++);
  const total = sc.length, pct = (n: number) => (total ? Math.round((n / total) * 100) : 0), offs = visibleOffices(me);
  const halves = valid ? rows.filter((x) => x.r.status === 'half').length : 0, miss = valid ? rows.filter((x) => x.r.status === 'missing').length : 0;
  const dayNote = !valid ? `No attendance data for this month in the demo. Choose a date in ${M.map(monthName).join(' or ')}.`
    : rows.length && cnt.none === rows.length ? (rows[0].r.dt.t === 'holiday' ? `${rows[0].r.dt.h?.name}: paid holiday. No attendance required.` : `${DOWL[dow(d.date)]} is a weekly day off.`) : '';
  const scopeTxt = me.role === 'supervisor' ? 'Your team' : me.role === 'owner' || me.role === 'hr' ? 'All offices' : offs.map((o) => o.name).join(', ');
  const open = (id: number, hl?: string) => { vs.from = 'dashboard'; vs.prof.hl = hl ?? null; vs.prof.ym = hl ? hl.slice(0, 7) : M[M.length - 1]; nav(`/people/${id}`); };

  return (
    <>
      <PageHead eyebrow={fmtDate(T)} title={<>Welcome back, <b>{me.name}</b></>} sub={`${scopeTxt} · ${total} employees`}>
        <div className="toolbar">
          <label className="datepick">Showing
            <input type="date" id="dashdate" min="2026-05-01" max={T} value={d.date} aria-label="Day to show"
              onChange={(e) => { const v = e.target.value; if (!v || v > T || !M.includes(v.slice(0, 7))) { toast('The demo has data for ' + M.map(monthName).join(' and ') + ' only.', { bad: true }); return; } d.date = v; refresh(); }} />
          </label>
          {d.date !== T && <button className="btn alt sm" onClick={() => { d.date = T; refresh(); }}>Back to today</button>}
        </div>
      </PageHead>
      {dayNote && <div className="note" style={{ marginBottom: 14 }}>{dayNote}</div>}
      <div className="sgrid">
        <StatCard label="Total employees" n={total} sub={valid ? cnt.leave + ' on leave' : 'in your scope'} icon="users" />
        <StatCard label="Present" n={valid ? cnt.present : '–'} sub={<>{valid ? pct(cnt.present) + '% of everyone' : ''}{halves ? ` · ${halves} half day${halves > 1 ? 's' : ''}` : ''}</>} icon="check" tone="ok" pct={valid ? pct(cnt.present) : null} />
        <StatCard label="Absent" n={valid ? cnt.absent : '–'} sub={<>{valid ? pct(cnt.absent) + '%' : ''}{valid && cnt.notin ? ` · ${cnt.notin} not in yet` : ''}</>} icon="cross" tone="bad" pct={valid ? pct(cnt.absent) : null} />
        <StatCard label="Late arrivals" n={valid ? cnt.late : '–'} sub={`${valid ? pct(cnt.late) + '%' : ''} · after ${fmtT(db.S.lateAfter)}`} icon="clock" tone="warn" pct={valid ? pct(cnt.late) : null} />
      </div>
      {miss > 0 && <div className="note warn" style={{ marginTop: 14 }}>{miss} record{miss > 1 ? 's have' : ' has'} no check-out for this day.</div>}
      <div className="dg2">
        <div className="card">
          <div className="card-h">
            <div><h2>Attendance over time</h2><div className="small muted">Working days only</div></div>
            <Tabs label="Time range" value={range} onChange={(v) => { d.range = v; refresh(); }} options={[['7', 'Last 7 days'], ['14', 'Last 14 days'], ['month', 'This month'], ['last', monthName(M[0])]]} />
          </div>
          <AttendanceChart u={me} range={range} />
        </div>
        <Recent me={me} open={open} onAll={() => peopleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
      </div>
      <div className="card" ref={peopleRef} style={{ marginTop: 14, scrollMarginTop: 80 }}>
        <People me={me} qRef={qRef} open={open} />
      </div>
      <button className="btn ghost morebtn" aria-expanded={d.more} onClick={() => { d.more = !d.more; refresh(); }}>{d.more ? 'Hide trends and flagged records' : 'Show trends and flagged records'}</button>
      {d.more && <><Trends u={me} /><div className="sec"><h2>Flagged records</h2><span className="muted">Last 30 days</span></div><Flagged me={me} open={open} /></>}
    </>
  );
}

function Recent({ me, open, onAll }: { me: Profile; open: (id: number) => void; onAll: () => void }) {
  const refresh = useRefresh();
  const d = vs.dash, q = d.rq.trim().toLowerCase(), T = today();
  let rows = scope(me).map((e) => ({ e, r: calcDay(e, d.date) })).filter((x) => months().includes(d.date.slice(0, 7)) && ['present', 'late', 'absent', 'leave', 'notin'].includes(bucket(x.r)));
  rows = rows.filter((x) => !q || x.e.name.toLowerCase().includes(q) || x.e.code.toLowerCase().includes(q));
  rows.sort((a, b) => Number(b.r.inMin != null) - Number(a.r.inMin != null) || (b.r.inMin || 0) - (a.r.inMin || 0));
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="card-h">
        <div><h2>Recent check-ins</h2><div className="small muted">{d.date === T ? 'Today' : fmtShort(d.date)}, latest first</div></div>
        <label className="srch"><Icon name="search" /><input type="search" placeholder="Search" value={d.rq} onChange={(e) => { d.rq = e.target.value; refresh(); }} aria-label="Search recent attendance" /></label>
      </div>
      <div className="rhead"><span>Name</span><span>Check-in</span><span>Status</span></div>
      <div className="rlist" style={{ flex: 1 }}>
        {rows.length ? rows.slice(0, 6).map(({ e, r }) => (
          <button key={e.id} className="rrow" onClick={() => open(e.id)}><Av e={e} /><span className="rn">{e.name}</span><span className="rt num">{r.inMin != null ? fmtT(r.inMin) : '–'}</span><StatusBadge st={r.status} /></button>
        )) : <Empty title="Nobody to show">No attendance for this day or search.</Empty>}
      </div>
      <div style={{ marginTop: 12 }}><button className="btn ghost sm" onClick={onAll} style={{ width: '100%' }}>View everyone ↓</button></div>
    </div>
  );
}

function People({ me, qRef, open }: { me: Profile; qRef: React.RefObject<HTMLInputElement | null>; open: (id: number) => void }) {
  const refresh = useRefresh();
  const d = vs.dash, valid = months().includes(d.date.slice(0, 7)), q = d.q.trim().toLowerCase(), offs = visibleOffices(me);
  let rows = scope(me).filter((e) => (d.office === 'all' || e.officeId === d.office) && (!q || (e.name + ' ' + e.code + ' ' + e.title).toLowerCase().includes(q))).map((e) => ({ e, r: calcDay(e, d.date) }));
  if (d.status !== 'all') rows = rows.filter((x) => valid && bucket(x.r) === d.status);
  const grid = d.pgrid, lim = grid ? d.pshown : 12, shown = rows.slice(0, lim);
  return (
    <>
      <div className="card-h">
        <div><h2>People</h2><div className="small muted">{rows.length} {rows.length === 1 ? 'person' : 'people'}</div></div>
        <div className="people-tools">
          <label className="srch"><Icon name="search" /><input ref={qRef} type="search" id="q" placeholder="Name, ID or job title" value={d.q} onChange={(e) => { d.q = e.target.value; refresh(); }} aria-label="Search people" /></label>
          <select aria-label="Office" value={d.office} onChange={(e) => { d.office = e.target.value; refresh(); }}>
            <option value="all">All offices</option>{offs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <select aria-label="Status" value={d.status} onChange={(e) => { d.status = e.target.value; refresh(); }}>
            {[['all', 'All statuses'], ['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['leave', 'On leave'], ['notin', 'Not in yet'], ['none', 'Day off or holiday']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      {!rows.length ? <Empty title="No employees match">Try a different name or clear the filters.</Empty> : (
        <>
          <div className={`prow ${grid ? 'grid' : ''}`}>
            {shown.map(({ e, r }) => {
              const p = monthPct(e);
              return (
                <div key={e.id} className="pcard">
                  <div className="pc-top"><Av e={e} big /><span className="pc-pct num" title="Attendance this month">{p == null ? '–' : p + '%'}{p != null && <span className="meter"><span style={{ width: p + '%' }} /></span>}</span></div>
                  <div className="pc-name">{e.name}</div>
                  <div className="small muted">{e.code}</div>
                  <div className="small muted">{e.title} · {db.OFFMAP[e.officeId]?.name}</div>
                  <div className="pc-st">{valid && <StatusBadge st={r.status} />}</div>
                  <button className="btn ghost sm" onClick={() => open(e.id)} style={{ width: '100%' }}>View profile</button>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            {rows.length > 12 && <button className="btn ghost sm" onClick={() => { d.pgrid = !d.pgrid; d.pshown = 24; refresh(); }}>{grid ? 'Back to row' : 'View all ' + rows.length}</button>}
            {grid && rows.length > lim && <button className="btn ghost sm" onClick={() => { d.pshown += 24; refresh(); }}>Show more ({rows.length - lim} left)</button>}
          </div>
        </>
      )}
    </>
  );
}

function Flagged({ me, open }: { me: Profile; open: (id: number, hl?: string) => void }) {
  const refresh = useRefresh();
  const T = today(), M = months(), out: { e: Employee; date: string; f: string[] }[] = [];
  for (const e of scope(me)) for (let i = 0; i < 30; i++) {
    const date = addDays(T, -i);
    if (!M.includes(date.slice(0, 7))) continue;
    const r = calcDay(e, date);
    if (!r.rec || r.rec.type !== 'work') continue;
    const f: string[] = [];
    if (r.missing) f.push('bad|No check-out');
    if (r.rec.photoFlag && canPhoto(me, e.id)) f.push('bad|Photo to review');
    if (r.outside && can(me, 'loc', e.id)) f.push('bad|Outside office');
    if (r.otPend > 0 && can(me, 'ot', e.id)) f.push('warn|OT needs approval');
    if (f.length) out.push({ e, date, f });
  }
  out.sort((a, b) => b.date.localeCompare(a.date) || a.e.id - b.e.id);
  if (!out.length) return <Empty card title="Nothing flagged">No missing check-outs or other issues in the last 30 days.</Empty>;
  const n = vs.dash.flagShown;
  return (
    <>
      <div className="list">
        {out.slice(0, n).map((x) => (
          <button key={x.e.id + x.date} className="item" onClick={() => open(x.e.id, x.date)}>
            <div className="avatar">{x.e.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</div>
            <div className="grow"><b>{x.e.name}</b> <span className="muted small">{x.e.code} · {db.OFFMAP[x.e.officeId]?.name}</span><div className="small muted">{fmtDate(x.date)}</div></div>
            <div className="right">{x.f.map((c) => { const [t, l] = c.split('|'); return <span key={l} className={`chip ${t}`}>{l}</span>; })}</div>
          </button>
        ))}
      </div>
      {out.length > n && <div style={{ marginTop: 10 }}><button className="btn alt sm" onClick={() => { vs.dash.flagShown += 15; refresh(); }}>Show more ({out.length - n} left)</button></div>}
      <div className="small muted" style={{ marginTop: 6 }}>{out.length} flagged in total.</div>
    </>
  );
}
