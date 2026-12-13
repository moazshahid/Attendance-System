// Inline SVG charts: attendance over time, two-week trend and overtime by office.
import { db } from '../data/store';
import { canSeeOT, scope, visibleOffices } from '../lib/access';
import { lastMonth, months, today } from '../lib/clock';
import { MON, addDays, dParse, fmtH, fmtShort, monthName, pad } from '../lib/format';
import { bucket, calcDay, holidayOn, isWorkDay, sheet } from '../lib/rules';
import type { Profile } from '../lib/types';
import { Empty } from './ui';

export function niceMax(v: number) { for (const x of [4, 8, 20, 40, 80, 100, 200, 400, 800, 1000, 2000, 4000, 8000, 10000, 20000]) if (v <= x) return x; return Math.ceil(v / 1000) * 1000; }
const usable = (date: string) => months().includes(date.slice(0, 7)) && isWorkDay(date) && !db.OFFICES.every((o) => holidayOn(date, o.id));

function trendSeries(u: Profile, range: string) {
  const sc = scope(u), T = today(), M = months();
  const dates: string[] = [];
  if (range === '7' || range === '14') for (let i = +range - 1; i >= 0; i--) dates.push(addDays(T, -i));
  else if (range === 'month') { const y = T.slice(0, 7); for (let k = 1; ; k++) { const dt = y + '-' + pad(k); if (dt > T) break; dates.push(dt); } }
  else { const y = M[0]; for (let k = 1; k <= 31; k++) { const dt = y + '-' + pad(k); if (dParse(dt).getMonth() !== +y.slice(5, 7) - 1) break; dates.push(dt); } }
  const out: { date: string; pres: number; late: number; abs: number }[] = [];
  for (const date of dates) {
    if (!usable(date)) continue;
    let pres = 0, late = 0, abs = 0, w = false;
    for (const e of sc) { const b = bucket(calcDay(e, date)); if (b === 'none' || b === 'notin') continue; w = true; if (b === 'present') pres++; else if (b === 'late') late++; else if (b === 'absent') abs++; }
    if (w) out.push({ date, pres, late, abs });
  }
  return out;
}

export function AttendanceChart({ u, range }: { u: Profile; range: string }) {
  const data = trendSeries(u, range), n = data.length;
  if (n < 2) return <Empty title="Not enough days yet">Choose a longer range.</Empty>;
  const W = 720, H = 320, pl = 38, pr = 26, pt = 14, pb = 28;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.pres, d.late, d.abs)))), iw = W - pl - pr, ih = H - pt - pb;
  const X = (i: number) => pl + (iw * i) / (n - 1), Y = (v: number) => pt + ih - (ih * v) / max;
  const P = (k: 'pres' | 'late' | 'abs') => data.map((d, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(d[k]).toFixed(1)).join(' ');
  const step = Math.ceil(n / 7), L = data[n - 1];
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Attendance over time. Latest working day: ${L.pres} present, ${L.late} late, ${L.abs} absent.`}>
        <defs><linearGradient id="pgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--primary)', stopOpacity: 0.28 }} /><stop offset="1" style={{ stopColor: 'var(--primary)', stopOpacity: 0 }} /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((i) => { const v = (max * i) / 4; return <g key={i}><line className="gl" x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} /><text x={pl - 8} y={Y(v) + 4} textAnchor="end">{+v.toFixed(1)}</text></g>; })}
        {data.map((d, i) => ((i % step === 0 && n - 1 - i >= step * 0.6) || i === n - 1) ? <text key={d.date} x={X(i)} y={H - 8} textAnchor="middle">{dParse(d.date).getDate()} {MON[dParse(d.date).getMonth()].slice(0, 3)}</text> : null)}
        <path d={`${P('pres')} L${X(n - 1).toFixed(1)} ${Y(0)} L${X(0).toFixed(1)} ${Y(0)}Z`} style={{ fill: 'url(#pgrad)' }} />
        <path d={P('abs')} style={{ fill: 'none', stroke: 'var(--bad)', strokeWidth: 1.8, strokeDasharray: '6 5' }} />
        <path d={P('late')} style={{ fill: 'none', stroke: 'var(--warn)', strokeWidth: 2, strokeDasharray: '1.5 5', strokeLinecap: 'round' }} />
        <path d={P('pres')} style={{ fill: 'none', stroke: 'var(--primary)', strokeWidth: 2.6, strokeLinejoin: 'round', strokeLinecap: 'round' }} />
        {data.map((d, i) => <circle key={d.date} cx={X(i)} cy={Y(d.pres)} r={n > 16 ? 2.4 : 3.6} style={{ fill: 'var(--card)', stroke: 'var(--primary)', strokeWidth: 2 }}><title>{fmtShort(d.date)}: {d.pres} present, {d.late} late, {d.abs} absent</title></circle>)}
      </svg>
      <div className="lg">
        <span><i className="ln" style={{ color: 'var(--primary)' }} />Present</span>
        <span><i className="ln dash" style={{ color: 'var(--bad)' }} />Absent</span>
        <span><i className="ln dot" style={{ color: 'var(--warn)' }} />Late</span>
      </div>
    </>
  );
}

export function Trends({ u }: { u: Profile }) {
  const sc = scope(u), T = today(), data: { date: string; inn: number; abs: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const date = addDays(T, -i);
    if (!usable(date)) continue;
    let inn = 0, abs = 0, w = false;
    for (const e of sc) { const b = bucket(calcDay(e, date)); if (b === 'none' || b === 'notin') continue; w = true; if (b === 'present' || b === 'late') inn++; else if (b === 'absent') abs++; }
    if (w) data.push({ date, inn, abs });
  }
  const n = data.length, cOT = canSeeOT(u);
  let left;
  if (n < 2) left = <Empty title="Not enough days yet">The trend appears after a few working days.</Empty>;
  else {
    const W = 640, H = 240, pl = 36, pr = 14, pt = 16, pb = 30, max = niceMax(Math.max(...data.map((d) => Math.max(d.inn, d.abs)))), iw = W - pl - pr, ih = H - pt - pb;
    const X = (i: number) => pl + (iw * i) / (n - 1), Y = (v: number) => pt + ih - (ih * v) / max;
    const path = (k: 'inn' | 'abs') => data.map((d, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(d[k]).toFixed(1)).join(' ');
    const L = data[n - 1];
    left = (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Attendance trend for the last two weeks. Latest day: ${L.inn} in, ${L.abs} absent.`}>
        {[0, 1, 2, 3, 4].map((i) => { const v = (max * i) / 4; return <g key={i}><line className="gl" x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} /><text x={pl - 8} y={Y(v) + 4} textAnchor="end">{+v.toFixed(1)}</text></g>; })}
        {data.map((d, i) => (i === n - 1 || (i % 3 === 0 && n - 1 - i >= 2)) ? <text key={d.date} x={X(i)} y={H - 8} textAnchor="middle">{fmtShort(d.date)}</text> : null)}
        <path d={`${path('inn')} L${X(n - 1).toFixed(1)} ${Y(0)} L${X(0).toFixed(1)} ${Y(0)}Z`} style={{ fill: 'var(--primary)', opacity: 0.13 }} />
        <path d={path('abs')} style={{ fill: 'none', stroke: 'var(--bad)', strokeWidth: 2, strokeDasharray: '6 5' }} />
        <path d={path('inn')} style={{ fill: 'none', stroke: 'var(--primary)', strokeWidth: 2.6, strokeLinejoin: 'round' }} />
        {data.map((d, i) => <circle key={'a' + d.date} cx={X(i)} cy={Y(d.abs)} r={i === n - 1 ? 5 : 3} style={{ fill: 'var(--bad)' }}><title>{fmtShort(d.date)}: {d.abs} absent</title></circle>)}
        {data.map((d, i) => <circle key={'i' + d.date} cx={X(i)} cy={Y(d.inn)} r={i === n - 1 ? 5 : 3} style={{ fill: 'var(--primary)' }}><title>{fmtShort(d.date)}: {d.inn} in (present or late)</title></circle>)}
        <text className="val" x={X(n - 1) - 8} y={Y(L.inn) - 10} textAnchor="end">{L.inn}</text>
      </svg>
    );
  }
  let right = null;
  if (cOT) {
    const ym = lastMonth(), offs = visibleOffices(u), bars = offs.map((o) => ({ o, v: sc.filter((e) => e.officeId === o.id).reduce((a, e) => a + sheet(e, ym).t.ot, 0) / 60 }));
    let body;
    if (!bars.length) body = <Empty title="No offices to show" />;
    else {
      const W = 640, H = 240, pl = 40, pr = 10, pt = 24, pb = 34, max = niceMax(Math.max(1, ...bars.map((b) => b.v))), iw = W - pl - pr, ih = H - pt - pb;
      const bw = Math.min(70, (iw / bars.length) * 0.56), top = bars.reduce((a, b) => (b.v > a.v ? b : a), bars[0]);
      const Y = (v: number) => pt + ih - (ih * v) / max;
      body = (
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Overtime hours by office for ${monthName(ym)}`}>
          {[0, 1, 2, 3, 4].map((i) => { const v = (max * i) / 4; return <g key={i}><line className="gl" x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} /><text x={pl - 8} y={Y(v) + 4} textAnchor="end">{+v.toFixed(0)}</text></g>; })}
          {bars.map((b, i) => {
            const cx = pl + (iw * (i + 0.5)) / bars.length, h = (ih * b.v) / max, x = cx - bw / 2, y = pt + ih - h, isTop = b === top && b.v > 0;
            return (
              <g key={b.o.id}>
                <rect x={x} y={y} width={bw} height={Math.max(h, 0)} rx={6} style={{ fill: isTop ? 'var(--primary)' : 'var(--neu-bg)', stroke: isTop ? 'none' : 'var(--line)' }}><title>{b.o.name}: {fmtH(b.v * 60)} h overtime</title></rect>
                <text className="val" x={cx} y={y - 7} textAnchor="middle">{fmtH(b.v * 60)}</text>
                <text x={cx} y={H - 12} textAnchor="middle">{b.o.name.length > 12 ? b.o.name.slice(0, 11) + '…' : b.o.name}</text>
              </g>
            );
          })}
        </svg>
      );
    }
    right = (
      <div className="card">
        <div className="head" style={{ marginBottom: 8 }}><div><h2>Overtime by office</h2><div className="small muted">{monthName(ym)}{ym === T.slice(0, 7) ? ' so far' : ''}, hours counted</div></div></div>
        {body}
      </div>
    );
  }
  return (
    <>
      <div className="sec"><h2>Trends</h2><span className="muted">Longer view of attendance and overtime</span></div>
      <div className={`grid ${right ? 'g2' : ''}`}>
        <div className="card">
          <div className="head" style={{ marginBottom: 8 }}>
            <div><h2>Attendance, last two weeks</h2><div className="small muted">Working days only</div></div>
            <div className="lg"><span><i className="dot" style={{ background: 'var(--primary)' }} />In (present or late)</span><span><i className="dot bgbad" />Absent</span></div>
          </div>
          {left}
        </div>
        {right}
      </div>
    </>
  );
}
