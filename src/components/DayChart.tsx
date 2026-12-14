// Attendance by day: one column per day of the month. On-time (green) and late (amber)
// stack above the line; absences (red) hang below it, so the two never touch.
import { useState } from 'react';
import { t } from '../i18n';
import { daysIn, fmtDate, num, pad } from '../lib/format';
import type { Sheet } from '../lib/types';

const PRESENT = new Set(['present', 'late', 'half', 'onsite', 'missing', 'workedoff']);
interface Day { date: string; d: number; ok: number; late: number; absent: number; future: boolean }

export function dayCounts(sheets: Sheet[], ym: string, today: string): Day[] {
  const n = daysIn(ym);
  const out: Day[] = Array.from({ length: n }, (_, i) => {
    const date = `${ym}-${pad(i + 1)}`;
    return { date, d: i + 1, ok: 0, late: 0, absent: 0, future: date > today };
  });
  for (const s of sheets) for (const c of s.days) {
    const day = out[Number(c.date.slice(8)) - 1];
    if (!day || day.future) continue;
    if (PRESENT.has(c.status)) { if (c.late || c.status === 'late') day.late++; else day.ok++; }
    else if (c.status === 'absent') day.absent++;
  }
  return out;
}

const W = 720, TOP = 10, LEFT = 30, RIGHT = 6, DAYS = 18;

export function DayChart({ days, today }: { days: Day[]; today: string }) {
  const [hover, setHover] = useState<Day | null>(null);
  const up = Math.max(1, ...days.map((d) => d.ok + d.late));
  const down = Math.max(0, ...days.map((d) => d.absent));
  // One scale for both directions: the line sits where the two ranges meet.
  const plotH = 170;
  const unit = plotH / (up + down || 1);
  const base = TOP + up * unit;
  const step = (W - LEFT - RIGHT) / days.length;
  const bw = Math.max(4, Math.min(16, step * 0.62));
  const ticks = niceTicks(up);
  const H = TOP + plotH + DAYS;
  const label = (d: Day) => t('by_day_tip', { date: fmtDate(d.date), present: num(d.ok + d.late), late: num(d.late), absent: num(d.absent) });
  const showDay = (d: number) => d === 1 || d % 5 === 0 || d === days.length;
  const seg = (x: number, y: number, h: number, cls: string, roundTop: boolean) => {
    if (h <= 0) return null;
    const r = Math.min(3, h / 2, bw / 2);
    // Rounded only on the data end: the top of an upward bar, the bottom of a downward one.
    const d = roundTop
      ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y + h}Z`
      : `M${x},${y}H${x + bw}V${y + h - r}Q${x + bw},${y + h} ${x + bw - r},${y + h}H${x + r}Q${x},${y + h} ${x},${y + h - r}Z`;
    return <path className={cls} d={d} />;
  };

  return (
    <>
      <div className="dchart-wrap">
      <svg className="dchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('by_day_title')}>
        {ticks.map((v) => {
          const y = base - v * unit;
          return <g key={v}><line className="gl" x1={LEFT} x2={W - RIGHT} y1={y} y2={y} /><text x={LEFT - 6} y={y + 3.5} textAnchor="end">{num(v)}</text></g>;
        })}
        {days.map((d, i) => {
          const x = LEFT + i * step + (step - bw) / 2;
          const hOk = d.ok * unit, hLate = d.late * unit, hAbs = d.absent * unit;
          const gap = hOk > 0 && hLate > 0 ? 2 : 0;
          const isToday = d.date === today;
          return (
            <g key={d.date} className={`col ${isToday ? 'today' : ''}`} tabIndex={d.future ? -1 : 0} aria-label={d.future ? undefined : label(d)}
              onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d)} onBlur={() => setHover(null)}>
              <rect className="hit" x={LEFT + i * step} y={TOP} width={step} height={plotH} rx={3} />
              {d.future
                ? <rect className="b-fut" x={x + 0.5} y={base - 14} width={bw - 1} height={13.5} rx={2} />
                : <>
                    {seg(x, base - hOk, hOk, 'b-ok', hLate === 0)}
                    {seg(x, base - hOk - gap - hLate, hLate, 'b-late', true)}
                    {seg(x, base + 2, Math.max(0, hAbs - 2), 'b-abs', false)}
                  </>}
              {showDay(d.d) || isToday ? <text x={x + bw / 2} y={H - 4} textAnchor="middle">{d.d}</text> : null}
              <title>{d.future ? fmtDate(d.date) : label(d)}</title>
            </g>
          );
        })}
        <line className="gl base" x1={LEFT} x2={W - RIGHT} y1={base + 1} y2={base + 1} />
      </svg>
      </div>
      <div className="dkey" aria-hidden="true">
        <span><i className="dot bgok" />{t('st_present')}</span>
        <span><i className="dot bgwarn" />{t('st_late')}</span>
        <span><i className="dot bgbad" />{t('st_absent')}</span>
      </div>
      <p className="dtip" aria-live="polite">{hover ? label(hover) : <span className="muted">{t('by_day_hint')}</span>}</p>
    </>
  );
}

function niceTicks(max: number): number[] {
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const stepV = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10;
  const out: number[] = [];
  for (let v = stepV; v <= max; v += stepV) out.push(v);
  return out;
}
