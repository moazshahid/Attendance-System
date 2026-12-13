// Small presentational pieces shared by every page.
import type { ReactNode } from 'react';
import { can, canPhoto } from '../lib/access';
import { months, today } from '../lib/clock';
import { fmtH, initials, monthName } from '../lib/format';
import type { DayCalc, Employee, Profile, Status } from '../lib/types';
import { Icon } from './Icon';

export const ST: Record<Status, [string, string, string]> = {
  present: ['ok', '✓', 'Present'], late: ['warn', '!', 'Late'], half: ['warn', '◐', 'Half day'], absent: ['bad', '✕', 'Absent'],
  leave: ['info', '–', 'On leave'], holiday: ['info', '★', 'Holiday'], off: ['neu', '–', 'Day off'], missing: ['bad', '!', 'No check-out'],
  live: ['ok', '●', 'Working now'], notin: ['neu', '…', 'Not in yet'], future: ['neu', '', 'Upcoming'], workedoff: ['info', '+', 'Worked on day off'],
};

export function StatusBadge({ st }: { st: Status }) {
  const [c, i, l] = ST[st];
  return <span className={`badge ${c}`}><i aria-hidden="true">{i}</i>{l}</span>;
}
export function Pill({ tone, icon, children }: { tone: 'ok' | 'warn' | 'bad' | 'info' | 'neu'; icon: string; children: ReactNode }) {
  return <span className={`badge ${tone}`}><i aria-hidden="true">{icon}</i>{children}</span>;
}

export function Tile({ tone, label, n, sub, icon }: { tone: string; label: string; n: ReactNode; sub?: ReactNode; icon?: string }) {
  return (
    <div className={`tile ${tone}`}>
      <div className="l"><span aria-hidden="true">{icon ?? ''}</span>{label}</div>
      <div className="n num">{n}</div>
      <div className="s">{sub ?? ''}</div>
    </div>
  );
}

export function StatCard({ label, n, sub, icon, tone, pct }: { label: string; n: ReactNode; sub: ReactNode; icon: string; tone?: string; pct?: number | null }) {
  return (
    <div className={`sc ${tone ?? ''}`}>
      <div className="sc-top"><div className="sc-h">{label}</div><div className="sc-i" aria-hidden="true"><Icon name={icon} /></div></div>
      <div className="sc-n num">{n}</div>
      <div className="sc-s">{sub}</div>
      {pct != null && <div className="meter" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>}
    </div>
  );
}

export function Empty({ title, children, card }: { title: string; children?: ReactNode; card?: boolean }) {
  return <div className={card ? 'card empty' : 'empty'}><b>{title}</b>{children}</div>;
}

export function Av({ e, big, id, name }: { e?: Employee; big?: boolean; id?: number; name?: string }) {
  const hid = e ? e.id : id ?? 7;
  return <span className={`av ${big ? 'big' : ''}`} style={{ ['--h' as string]: (hid * 47) % 360 }} aria-hidden="true">{initials(e ? e.name : name ?? '?')}</span>;
}

export function MonthTabs({ cur, onPick }: { cur: string; onPick: (ym: string) => void }) {
  const T = today().slice(0, 7);
  return (
    <div className="tabs" role="group" aria-label="Month">
      {months().map((m) => (
        <button key={m} className="tab" aria-pressed={m === cur} onClick={() => onPick(m)}>{monthName(m)}{m === T ? ' (so far)' : ''}</button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} className="tab" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Chips({ r, u }: { r: DayCalc; u: Profile }) {
  const id = r.emp.id;
  return (
    <>
      {r.late && r.status !== 'late' && <span className="chip warn">Late</span>}
      {r.outside && can(u, 'loc', id) && <span className="chip bad">Outside office</span>}
      {r.otMin > 0 && can(u, 'ot', id) && <span className="chip">Overtime {fmtH(r.otMin)} h</span>}
      {r.otPend > 0 && can(u, 'ot', id) && <span className="chip warn">OT needs approval</span>}
      {r.rec?.src === 'scan' && <span className="chip">Badge scan</span>}
      {r.rec?.photoFlag && canPhoto(u, id) && <span className="chip bad">Photo to review</span>}
      {r.flags.includes('corrected') && <span className="chip">Corrected</span>}
    </>
  );
}

export function Denied() {
  return <Empty card title="You do not have access to this page">Ask the Owner or HR Admin if you need it.</Empty>;
}

export function PageHead({ title, sub, eyebrow, children }: { title: ReactNode; sub?: ReactNode; eyebrow?: ReactNode; children?: ReactNode }) {
  return (
    <div className="head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export function Field({ label, hint, children, className, style }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return <label className={`f ${className ?? ''}`} style={style}>{label}{hint && <small>{hint}</small>}{children}</label>;
}

export function Switch({ checked, disabled, onChange, label, ariaLabel }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string; ariaLabel?: string }) {
  return (
    <label className={`sw ${disabled ? 'locked' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={ariaLabel} />
      <span className="t" /><span>{label}</span>
    </label>
  );
}

export function OptionChip({ checked, onChange, children, disabled, type = 'checkbox', name }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean; type?: 'checkbox' | 'radio'; name?: string }) {
  return (
    <label className={`oc ${checked ? 'on' : ''}`} style={disabled ? { opacity: 0.5 } : undefined}>
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}
