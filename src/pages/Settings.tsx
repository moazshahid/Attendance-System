// Company settings: name, visa companies, designations, holidays, working and payroll rules.
// Only the Owner and admins open this page.
// Sites are added and changed on the Site dashboard (SiteDialog below is shared with it).
import { useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { Field, OptionChip, PageHead, Switch, errText } from '../components/ui';
import { deleteHoliday, saveCompany, saveDesignation, saveHoliday, saveSettings, saveSite } from '../data/api';
import { DEFAULT_RULES, db, useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { dayName, fmtDate, fmtShort, fromMin, toMin } from '../lib/format';
import type { Company, Designation, Holiday, Rules, Settings as S, Site, SiteType } from '../lib/types';

export const SITE_TYPES: SiteType[] = ['project', 'rental', 'office', 'camp', 'yard', 'workshop'];

export default function Settings() {
  useDb(); useLang();
  return (
    <>
      <PageHead title={t('nav_settings')} sub={t('settings_sub')} />
      <div className="stack">
        <CompanyCard />
        <CompaniesCard />
        <DesignationsCard />
        <HolidaysCard />
        <RulesCard />
      </div>
    </>
  );
}

// ---------- company ----------
function CompanyCard() {
  const { toast } = useUI();
  const [s, setS] = useState<S>(() => structuredClone(db.settings));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const zones = (() => { try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { return []; } })();
  const changed = JSON.stringify({ ...s, rules: null }) !== JSON.stringify({ ...db.settings, rules: null });

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const prefix = s.codePrefix.trim().toUpperCase();
    if (!s.companyName.trim()) return setErr(t('company_name_required'));
    if (!/^[A-Z0-9]{1,6}$/.test(prefix)) return setErr(t('prefix_bad'));
    if (!(s.dupMinutes >= 0 && s.dupMinutes <= 60)) return setErr(t('dup_bad'));
    setErr(''); setBusy(true);
    try { await saveSettings({ ...db.settings, companyName: s.companyName.trim(), companyNameAr: s.companyNameAr.trim(), codePrefix: prefix, timezone: s.timezone.trim(), dupMinutes: Math.round(s.dupMinutes) }); toast(t('saved')); }
    catch (e) { setErr(/time zone|timezone/i.test((e as Error).message) ? t('tz_bad') : errText(e)); }
    finally { setBusy(false); }
  }
  return (
    <form className="card stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <div className="card-h" style={{ margin: 0 }}><h2>{t('company')}</h2></div>
      <div className="fl">
        <Field label={t('company_name_en')}><input type="text" value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} maxLength={80} dir="ltr" /></Field>
        <Field label={t('company_name_ar')}><input type="text" value={s.companyNameAr} onChange={(e) => setS({ ...s, companyNameAr: e.target.value })} maxLength={80} dir="rtl" lang="ar" /></Field>
      </div>
      <div className="fl">
        <Field label={t('code_prefix')} hint={t('code_prefix_hint', { example: `${(s.codePrefix || 'NEC').toUpperCase()}-0001` })}><input type="text" value={s.codePrefix} onChange={(e) => setS({ ...s, codePrefix: e.target.value.toUpperCase() })} maxLength={6} dir="ltr" /></Field>
        <Field label={t('timezone')} hint={t('timezone_hint')}>
          <input type="text" list="tz-list" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} dir="ltr" />
          <datalist id="tz-list">{(zones.length ? zones : ['Asia/Dubai', 'Asia/Riyadh', 'Asia/Qatar', 'Asia/Karachi', 'Asia/Kolkata']).map((z) => <option key={z} value={z} />)}</datalist>
        </Field>
        <Field label={t('dup_minutes')} hint={t('dup_minutes_hint')}><input type="number" min={0} max={60} value={s.dupMinutes} onChange={(e) => setS({ ...s, dupMinutes: Number(e.target.value) })} /></Field>
      </div>
      {err && <div className="note bad" role="alert">{err}</div>}
      <div><button className="btn" type="submit" disabled={busy || !changed}>{busy ? t('saving') : t('save')}</button></div>
    </form>
  );
}

// ---------- visa companies and designations ----------
function CompaniesCard() {
  const { openModal } = useUI();
  return (
    <div className="card">
      <div className="card-h">
        <div><h2>{t('companies')}</h2><p className="small muted">{t('companies_sub')}</p></div>
        <button className="btn sm" onClick={() => openModal(<CompanyDialog />)}><Icon name="plus" />{t('add_company')}</button>
      </div>
      {db.companies.length === 0 ? <p className="small muted">{t('no_companies')}</p> : (
        <div className="chips-list">
          {db.companies.map((c) => {
            const n = db.workers.filter((w) => w.companyId === c.id && w.status === 'active').length;
            return <button key={c.id} className={`chip-b ${c.active ? '' : 'off'}`} onClick={() => openModal(<CompanyDialog c={c} />)}><b dir="ltr">{c.code}</b>{c.name && <span>{c.name}</span>}<small>{t('people_n', { n })}</small></button>;
          })}
        </div>
      )}
    </div>
  );
}

function CompanyDialog({ c }: { c?: Company }) {
  const { closeModal, toast } = useUI();
  const [code, setCode] = useState(c?.code ?? '');
  const [name, setName] = useState(c?.name ?? '');
  const [active, setActive] = useState(c?.active ?? true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(code.trim().toUpperCase())) return setErr(t('company_code_bad'));
    setErr(''); setBusy(true);
    try {
      await saveCompany({ id: c?.id, code, name, active, sort: c?.sort ?? db.companies.length + 1 });
      closeModal(); toast(t('saved'));
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <h2>{c ? t('edit_company') : t('add_company')}</h2>
      <div className="fl">
        <Field label={t('company_code')} hint={t('company_code_hint')}><input type="text" dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={16} placeholder="DXB" /></Field>
        <Field label={t('company_full_name')}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
      </div>
      {c && <Switch checked={active} onChange={setActive} label={t('in_use')} />}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        <button className="btn ghost" type="button" onClick={closeModal}>{t('cancel')}</button>
      </div>
    </form>
  );
}

function DesignationsCard() {
  const { openModal } = useUI();
  return (
    <details className="card more">
      <summary><span><b>{t('designations')}</b><span className="small muted" style={{ display: 'block', fontWeight: 400 }}>{t('designations_sub', { n: db.designations.length })}</span></span></summary>
      <div className="stack" style={{ gap: 12, marginTop: 16 }}>
        <div><button className="btn sm" onClick={() => openModal(<DesignationDialog />)}><Icon name="plus" />{t('add_designation')}</button></div>
        <div className="chips-list">
          {db.designations.map((d) => {
            const n = db.workers.filter((w) => w.designationId === d.id && w.status === 'active').length;
            return <button key={d.id} className={`chip-b ${d.active ? '' : 'off'}`} onClick={() => openModal(<DesignationDialog d={d} />)}><b>{d.name}</b><small>{n}</small></button>;
          })}
        </div>
      </div>
    </details>
  );
}

function DesignationDialog({ d }: { d?: Designation }) {
  const { closeModal, toast } = useUI();
  const [name, setName] = useState(d?.name ?? '');
  const [nameAr, setNameAr] = useState(d?.nameAr ?? '');
  const [active, setActive] = useState(d?.active ?? true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) return setErr(t('designation_required'));
    setErr(''); setBusy(true);
    try {
      await saveDesignation({ id: d?.id, name, nameAr, active, sort: d?.sort ?? 0 });
      closeModal(); toast(t('saved'));
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <h2>{d ? t('edit_designation') : t('add_designation')}</h2>
      <Field label={t('designation')} hint={d ? t('designation_rename_hint') : undefined}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Steel Fixer" /></Field>
      <Field label={t('designation_ar')}><input type="text" dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} maxLength={80} /></Field>
      {d && <Switch checked={active} onChange={setActive} label={t('in_use')} />}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        <button className="btn ghost" type="button" onClick={closeModal}>{t('cancel')}</button>
      </div>
    </form>
  );
}

// ---------- sites ----------
export function SiteDialog({ s }: { s?: Site }) {
  const { closeModal, openModal, toast } = useUI();
  const [name, setName] = useState(s?.name ?? '');
  const [city, setCity] = useState(s?.city ?? '');
  const [type, setType] = useState<SiteType>(s?.type ?? 'project');
  const [client, setClient] = useState(s?.client ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const workers = s ? db.workers.filter((w) => w.siteId === s.id && w.status === 'active').length : 0;

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) return setErr(t('site_name_required'));
    if (db.sites.some((x) => x.id !== s?.id && x.name.trim().toLowerCase() === name.trim().toLowerCase())) return setErr(t('err_site_taken'));
    setErr(''); setBusy(true);
    try {
      await saveSite({ id: s?.id, name, city, type, client: type === 'rental' ? client : '', active: s?.active ?? true, sort: s?.sort ?? (db.sites.reduce((m, x) => Math.max(m, x.sort), 0) + 1) });
      closeModal(); toast(t('saved'));
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const setOpen = (active: boolean) => openModal(
    <Confirm bad={!active} title={active ? t('reopen_site') : t('close_site')} label={active ? t('reopen_site') : t('close_site')}
      text={active ? t('reopen_site_body', { name: s!.name }) : t('close_site_body', { name: s!.name, n: workers })}
      onYes={async () => { try { await saveSite({ ...s!, active }); openModal(<SiteDialog s={{ ...s!, active }} />); toast(t('saved')); } catch (e) { toast(errText(e), { bad: true }); } }} />,
  );
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <h2>{s ? t('edit_site') : t('add_site')}</h2>
      <Field label={t('site_name')}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t('site_name_ph')} /></Field>
      <div className="fl">
        <Field label={t('site_type')}>
          <select value={type} onChange={(e) => setType(e.target.value as SiteType)}>
            {SITE_TYPES.map((x) => <option key={x} value={x}>{t(`site_type_${x}`)}</option>)}
          </select>
        </Field>
        <Field label={t('city')}><input type="text" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} placeholder="Dubai" /></Field>
      </div>
      {type === 'rental' && <Field label={t('site_client')} hint={t('site_client_hint')}><input type="text" value={client} onChange={(e) => setClient(e.target.value)} maxLength={80} placeholder="L&T" /></Field>}
      {s && <div className="row between"><span className="small muted">{t('workers_n', { n: workers })}</span>
        <button type="button" className={`btn sm ${s.active ? 'soft-bad' : 'ghost'}`} onClick={() => setOpen(!s.active)}>{s.active ? t('close_site') : t('reopen_site')}</button></div>}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        <button className="btn ghost" type="button" onClick={closeModal}>{t('cancel')}</button>
      </div>
    </form>
  );
}

// ---------- holidays ----------
function HolidaysCard() {
  const { openModal } = useUI();
  const list = db.holidays.slice().sort((a, b) => (a.yearly === b.yearly ? a.from.localeCompare(b.from) : a.yearly ? 1 : -1));
  return (
    <div className="card">
      <div className="card-h">
        <div><h2>{t('holidays')}</h2><p className="small muted">{t('holidays_sub')}</p></div>
        <button className="btn sm" onClick={() => openModal(<HolidayDialog />)}><Icon name="plus" />{t('add_holiday')}</button>
      </div>
      {list.length === 0 ? <p className="small muted">{t('no_holidays')}</p> : (
        <div className="list">
          {list.map((h) => (
            <button key={h.id} className="item" onClick={() => openModal(<HolidayDialog h={h} />)}>
              <span className="item-ic"><Icon name="clock" /></span>
              <div className="grow">
                <b>{h.name}</b>
                <div className="small muted">
                  {h.yearly ? `${fmtShort(h.from)}${h.to !== h.from ? ` – ${fmtShort(h.to)}` : ''} · ${t('every_year')}` : `${fmtDate(h.from)}${h.to !== h.from ? ` – ${fmtDate(h.to)}` : ''}`}
                  {' · '}{h.sites ? h.sites.map((id) => db.siteMap[id]?.name).filter(Boolean).join(', ') : t('all_sites')}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HolidayDialog({ h }: { h?: Holiday }) {
  const { closeModal, openModal, toast } = useUI();
  const [name, setName] = useState(h?.name ?? '');
  const [from, setFrom] = useState(h?.from ?? '');
  const [to, setTo] = useState(h?.to ?? '');
  const [yearly, setYearly] = useState(h?.yearly ?? false);
  const [allSites, setAll] = useState(!h?.sites);
  const [sites, setSites] = useState<string[]>(h?.sites ?? []);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const end = to || from;
    if (!name.trim()) return setErr(t('holiday_name_required'));
    if (!from) return setErr(t('holiday_date_required'));
    if (end < from && !yearly) return setErr(t('holiday_dates_bad'));
    if (!allSites && !sites.length) return setErr(t('err_no_sites'));
    setErr(''); setBusy(true);
    try { await saveHoliday({ id: h?.id, name, from, to: end, yearly, sites: allSites ? null : sites }); closeModal(); toast(t('saved')); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const remove = () => openModal(
    <Confirm bad label={t('delete')} text={t('delete_holiday_body', { name: h!.name })}
      onYes={async () => { try { await deleteHoliday(h!.id); closeModal(); toast(t('deleted')); } catch (e) { toast(errText(e), { bad: true }); } }} />,
  );
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <h2>{h ? t('edit_holiday') : t('add_holiday')}</h2>
      <Field label={t('holiday_name')}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t('holiday_name_ph')} /></Field>
      <div className="fl">
        <Field label={t('from')}><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label={t('to')} hint={t('to_hint')}><input type="date" value={to} min={yearly ? undefined : from} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Switch checked={yearly} onChange={setYearly} label={t('every_year_same_date')} />
      <Switch checked={allSites} onChange={setAll} label={t('all_sites')} />
      {!allSites && <div className="row" style={{ gap: 6 }}>{db.sites.map((s) => <OptionChip key={s.id} checked={sites.includes(s.id)} onChange={(v) => setSites(v ? [...sites, s.id] : sites.filter((x) => x !== s.id))}>{s.name}</OptionChip>)}</div>}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        {h && <button className="btn soft-bad" type="button" onClick={remove}><Icon name="trash" /></button>}
        <button className="btn ghost" type="button" onClick={closeModal}>{t('cancel')}</button>
      </div>
    </form>
  );
}

// ---------- working rules ----------
function RulesCard() {
  const { toast } = useUI();
  const [r, setR] = useState<Rules>(() => structuredClone(db.settings.rules));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Rules>(k: K, v: Rules[K]) => setR({ ...r, [k]: v });
  const hours = (m: number) => String(+(m / 60).toFixed(2));
  const changed = JSON.stringify(r) !== JSON.stringify(db.settings.rules);

  async function save() {
    if (r.lateAfter < r.shiftStart) return setErr(t('rules_late_bad'));
    if (!(r.normalMin > 0 && r.normalMin <= 16 * 60)) return setErr(t('rules_normal_bad'));
    if (!(r.otBlock >= 1 && r.otBlock <= 120)) return setErr(t('rules_block_bad'));
    if (!r.workDays.some(Boolean)) return setErr(t('rules_days_bad'));
    if (!(r.payDays >= 20 && r.payDays <= 31) || !(r.otRate >= 1 && r.otRate <= 5) || !(r.holidayDivisor >= 100) || !(r.dailyOtMin >= 0 && r.dailyOtMin <= 480)) return setErr(t('rules_pay_bad'));
    setErr(''); setBusy(true);
    try { await saveSettings({ ...db.settings, rules: r }); toast(t('saved')); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  return (
    <details className="card more">
      <summary><span><b>{t('working_rules')}</b><span className="small muted" style={{ display: 'block', fontWeight: 400 }}>{t('working_rules_sub')}</span></span></summary>
      <div className="stack" style={{ gap: 14, marginTop: 16 }}>
        <div className="f"><span>{t('work_days')}</span>
          <div className="row" style={{ gap: 6 }}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <OptionChip key={d} checked={r.workDays[d]} onChange={(v) => { const w = r.workDays.slice(); w[d] = v; set('workDays', w); }}>{dayName(d)}</OptionChip>)}
          </div>
        </div>
        <div className="fl">
          <Field label={t('shift_start')}><input type="time" value={fromMin(r.shiftStart)} onChange={(e) => set('shiftStart', toMin(e.target.value) ?? r.shiftStart)} /></Field>
          <Field label={t('late_after')}><input type="time" value={fromMin(r.lateAfter)} onChange={(e) => set('lateAfter', toMin(e.target.value) ?? r.lateAfter)} /></Field>
          <Field label={t('normal_hours_day')}><input type="number" min={1} max={16} step={0.5} value={hours(r.normalMin)} onChange={(e) => set('normalMin', Math.round(Number(e.target.value) * 60))} /></Field>
        </div>
        <div className="fl">
          <Field label={t('break_minutes')} hint={t('break_hint', { h: hours(r.autoBreakAfter) })}><input type="number" min={0} max={180} value={r.breakMin} onChange={(e) => set('breakMin', Math.max(0, Math.round(Number(e.target.value))))} /></Field>
          <Field label={t('break_after_h')}><input type="number" min={0} max={16} step={0.5} value={hours(r.autoBreakAfter)} onChange={(e) => set('autoBreakAfter', Math.round(Number(e.target.value) * 60))} /></Field>
          <Field label={t('half_day_below_h')}><input type="number" min={0} max={12} step={0.5} value={hours(r.halfBelow)} onChange={(e) => set('halfBelow', Math.round(Number(e.target.value) * 60))} /></Field>
        </div>
        <div className="fl">
          <Field label={t('ot_block')} hint={t('ot_block_hint')}><input type="number" min={1} max={120} value={r.otBlock} onChange={(e) => set('otBlock', Math.round(Number(e.target.value)))} /></Field>
        </div>
        <div className="f"><b>{t('payroll_rules')}</b><span className="small muted">{t('payroll_rules_sub')}</span></div>
        <div className="fl">
          <Field label={t('pay_days')} hint={t('pay_days_hint')}><input type="number" min={20} max={31} value={r.payDays} onChange={(e) => set('payDays', Math.round(Number(e.target.value)))} /></Field>
          <Field label={t('daily_ot_h')} hint={t('daily_ot_hint')}><input type="number" min={0} max={8} step={0.5} value={hours(r.dailyOtMin)} onChange={(e) => set('dailyOtMin', Math.round(Number(e.target.value) * 60))} /></Field>
        </div>
        <div className="fl">
          <Field label={t('ot_rate')} hint={t('ot_rate_hint')}><input type="number" min={1} max={5} step={0.05} value={r.otRate} onChange={(e) => set('otRate', Number(e.target.value))} /></Field>
          <Field label={t('holiday_divisor')} hint={t('holiday_divisor_hint')}><input type="number" min={100} max={400} value={r.holidayDivisor} onChange={(e) => set('holidayDivisor', Math.round(Number(e.target.value)))} /></Field>
        </div>
        {err && <div className="note bad" role="alert">{err}</div>}
        <div className="row">
          <button className="btn" onClick={() => void save()} disabled={busy || !changed}>{busy ? t('saving') : t('save')}</button>
          <button className="btn ghost" onClick={() => setR(structuredClone(DEFAULT_RULES))}>{t('restore_defaults')}</button>
        </div>
      </div>
    </details>
  );
}
