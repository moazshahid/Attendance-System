// Small pieces shared by every page.
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { AppError } from '../data/api';
import { db } from '../data/store';
import { getLang, t, type TKey } from '../i18n';
import { thisMonth } from '../lib/clock';
import { addMonths, initials, monthName } from '../lib/format';
import { usePhoto } from '../lib/photos';
import type { Site, Status, Worker } from '../lib/types';
import { en } from '../i18n/en';
import { Icon } from './Icon';

/** Text for any error, in the current language. */
export function errText(e: unknown): string {
  if (e instanceof AppError) {
    const k = ('err_' + e.code) as TKey;
    if (k in en) return t(k);
    return e.message && e.message !== e.code ? e.message : t('err_unknown');
  }
  const m = (e as Error)?.message;
  return m ? m : t('err_unknown');
}

const ST: Record<Status, string> = {
  present: 'ok', late: 'warn', half: 'warn', absent: 'bad', leave: 'info', holiday: 'info', off: 'neu', missing: 'bad',
  onsite: 'ok', notin: 'neu', future: 'neu', workedoff: 'info', notyet: 'neu',
};
export const statusLabel = (st: Status) => t(('st_' + st) as TKey);
export function StatusBadge({ st }: { st: Status }) {
  return <span className={`badge ${ST[st]}`}>{statusLabel(st)}</span>;
}
/** A status word in a stamp. `icon` is kept for older callers and no longer drawn: the stamp's ink carries the tone. */
export function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'info' | 'neu'; icon?: string; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatCard({ label, n, sub, icon, tone, pct, onClick, pressed }: { label: string; n: ReactNode; sub?: ReactNode; icon: string; tone?: string; pct?: number | null; onClick?: () => void; pressed?: boolean }) {
  const body = (
    <>
      <div className="sc-top"><div className="sc-h">{label}</div><div className="sc-i" aria-hidden="true"><Icon name={icon} /></div></div>
      <div className="sc-n num">{n}</div>
      {sub != null && <div className="sc-s">{sub}</div>}
      {pct != null && <div className="meter" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>}
    </>
  );
  return onClick
    ? <button type="button" className={`sc ${tone ?? ''} clickable`} aria-pressed={pressed} onClick={onClick}>{body}</button>
    : <div className={`sc ${tone ?? ''}`}>{body}</div>;
}

export function Empty({ title, children, card }: { title: string; children?: ReactNode; card?: boolean }) {
  return <div className={card ? 'card empty' : 'empty'}><b>{title}</b>{children}</div>;
}

/** Round initials avatar for people who sign in. */
export function Av({ name, seed, big }: { name: string; seed: string | number; big?: boolean }) {
  const h = typeof seed === 'number' ? (seed * 47) % 360 : [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return <span className={`av ${big ? 'big' : ''}`} style={{ ['--h' as string]: h }} aria-hidden="true">{initials(name || '?')}</span>;
}

/** A worker's photo, or their initials while there is none. */
export function WorkerPhoto({ w, size = 40, src }: { w: Pick<Worker, 'id' | 'name' | 'photoPath'>; size?: number; src?: string | null }) {
  const url = usePhoto(src ? null : w.photoPath);
  const s = src ?? url;
  const style: CSSProperties = { width: size, height: size, fontSize: Math.max(11, size * 0.32) };
  if (s) return <img className="wphoto" src={s} alt="" style={style} loading="lazy" />;
  return <span className="wphoto ph-i" style={{ ...style, ['--h' as string]: (w.id * 47) % 360 }} aria-hidden="true">{initials(w.name)}</span>;
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const labels = options.map((o) => o[1]).join('|');
  // One slip slides under the chosen option (it snaps into place on first paint, then glides).
  useLayoutEffect(() => {
    const el = bar.current, p = pill.current;
    if (!el || !p) return;
    const place = () => {
      const tabs = [...el.querySelectorAll<HTMLElement>('.tab')];
      const on = tabs.find((x) => x.getAttribute('aria-pressed') === 'true');
      const wrapped = tabs.some((x) => x.offsetTop !== tabs[0].offsetTop);
      el.classList.toggle('wrapped', wrapped);
      if (!on || wrapped) return;
      if (!placed.current) p.style.transition = 'none';
      p.style.width = `${on.offsetWidth}px`;
      p.style.transform = `translateX(${on.offsetLeft}px)`;
      if (!placed.current) { void p.offsetWidth; p.style.transition = ''; placed.current = true; }
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, labels]);
  return (
    <div className="tabs" role="group" aria-label={label} ref={bar}>
      <span className="tabs-pill" ref={pill} aria-hidden="true" />
      {options.map(([v, l]) => <button key={v} type="button" className="tab" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Denied() {
  return <Empty card title={t('denied_title')}>{t('denied_body')}</Empty>;
}

export function PageHead({ title, sub, children, back }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <div className="head">
      <div style={{ minWidth: 0 }}>
        {back}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children && <div className="head-actions">{children}</div>}
    </div>
  );
}

export function Field({ label, hint, children, className, style }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties }) {
  return <label className={`f ${className ?? ''}`} style={style}><span>{label}</span>{hint && <small>{hint}</small>}{children}</label>;
}

export function Switch({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className={`sw ${disabled ? 'locked' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="t" /><span>{label}</span>
    </label>
  );
}

export function OptionChip({ checked, onChange, children, disabled, type = 'checkbox', name }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean; type?: 'checkbox' | 'radio'; name?: string }) {
  return (
    <label className={`oc ${checked ? 'on' : ''} ${disabled ? 'locked' : ''}`}>
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}

/** Pick any month up to this one. */
export function MonthPicker({ value, onChange, min = '2024-01' }: { value: string; onChange: (ym: string) => void; min?: string }) {
  const max = thisMonth();
  const prev = addMonths(value, -1), next = addMonths(value, 1);
  return (
    <div className="mpick" role="group" aria-label={t('month')}>
      <button type="button" className="iconbtn flip" onClick={() => onChange(prev)} disabled={prev < min} aria-label={t('prev_month')}><Icon name="back" /></button>
      <label className="mpick-l">
        <span>{monthName(value)}{value === max ? ` · ${t('so_far')}` : ''}</span>
        <input type="month" value={value} min={min} max={max} onChange={(e) => { if (e.target.value && e.target.value <= max) onChange(e.target.value); }} aria-label={t('month')} />
      </label>
      <button type="button" className="iconbtn flip" onClick={() => onChange(next)} disabled={next > max} aria-label={t('next_month')}><Icon name="fwd" /></button>
    </div>
  );
}

export function SiteSelect({ value, onChange, sites, all }: { value: string; onChange: (v: string) => void; sites: Site[]; all?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('site')}>
      {all && <option value="all">{t('all_sites')}</option>}
      {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? '' : ` (${t('closed')})`}</option>)}
    </select>
  );
}

export function Loading({ text }: { text?: string }) {
  return <div className="loading" role="status"><span className="spin" aria-hidden="true" />{text ?? t('loading')}</div>;
}

export function siteName(id: string | null | undefined, sites: Record<string, Site>) {
  return id ? sites[id]?.name ?? '—' : '—';
}

/** The company name in the current language (Arabic name if one is set). */
export const companyName = () => (getLang() === 'ar' && db.settings.companyNameAr ? db.settings.companyNameAr : db.settings.companyName);
