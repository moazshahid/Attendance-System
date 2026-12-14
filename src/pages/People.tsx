// People who can sign in, and what each may do. Only the Owner and HR open this page.
// Access is given by email: an invitation email, an invite link to send on WhatsApp,
// or a password set here.
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { Av, Empty, Field, OptionChip, PageHead, Pill, Switch, Tabs, errText } from '../components/ui';
import { invitePerson, loadPeople, removePerson, resendInvite, saveAccess, setPassword, setPersonActive, type AccessInput } from '../data/api';
import { db, useDb } from '../data/store';
import { getLang, t, useLang, type TKey } from '../i18n';
import { PRESETS, presetOf, type Preset } from '../lib/access';
import { nowMs } from '../lib/clock';
import { ago } from '../lib/format';
import type { Perm, Profile } from '../lib/types';
import { EMAIL_RE, pwProblem } from './auth/AuthLayout';

const PERMS: Perm[] = ['scan', 'view', 'edit', 'workers', 'export'];
const LEVELS: Preset[] = ['hr', 'manager', 'supervisor', 'guard', 'viewer', 'custom'];

function newPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz', digits = '23456789';
  const r = crypto.getRandomValues(new Uint32Array(8));
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[r[i] % letters.length];
  for (let i = 4; i < 8; i++) s += digits[r[i] % digits.length];
  return s[0].toUpperCase() + s.slice(1);
}

const levelLabel = (p: Preset) => t(('level_' + p) as TKey);
function accessSummary(p: Profile): string {
  if (p.role === 'owner') return t('level_owner');
  return levelLabel(presetOf(p));
}
function sitesSummary(p: Profile): string {
  if (p.role !== 'staff' || p.allSites) return t('all_sites');
  const names = p.sites.map((id) => db.siteMap[id]?.name).filter(Boolean);
  return names.length ? names.join(', ') : '—';
}

// ---------- choosing what someone may do ----------
interface AccessState { level: Preset; allSites: boolean; sites: string[]; perms: Record<Perm, boolean> }
const stateFrom = (p?: Profile): AccessState => {
  if (!p) return { level: 'guard', allSites: false, sites: db.sites.length === 1 ? [db.sites[0].id] : [], perms: { ...PRESETS.guard } };
  const level = presetOf(p);
  return { level, allSites: p.allSites, sites: p.sites, perms: { scan: p.scan, view: p.view, edit: p.edit, workers: p.workers, export: p.export } };
};
const toInput = (a: AccessState): AccessInput => ({
  role: a.level === 'hr' ? 'hr' : 'staff', allSites: a.level === 'hr' || a.allSites, sites: a.allSites ? [] : a.sites,
  perms: a.level === 'hr' ? { scan: true, view: true, edit: true, workers: true, export: true } : a.perms,
});
function accessProblem(a: AccessState): string {
  if (a.level === 'hr') return '';
  if (!a.perms.scan && !a.perms.view && !a.perms.edit && !a.perms.workers && !a.perms.export) return t('err_no_permissions');
  if (!a.allSites && a.sites.length === 0) return t('err_no_sites');
  return '';
}

function AccessEditor({ a, set }: { a: AccessState; set: (a: AccessState) => void }) {
  const pickLevel = (level: Preset) => set({ ...a, level, perms: level === 'hr' || level === 'custom' ? a.perms : { ...PRESETS[level] } });
  const setPerm = (k: Perm, v: boolean) => {
    const perms = { ...a.perms, [k]: v };
    if (v && (k === 'edit' || k === 'workers' || k === 'export')) perms.view = true;
    if (!v && k === 'view') { perms.edit = false; perms.workers = false; perms.export = false; }
    set({ ...a, level: 'custom', perms });
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="f"><span>{t('access_level')}</span>
        <div className="levels" role="radiogroup" aria-label={t('access_level')}>
          {LEVELS.map((l) => (
            <label key={l} className={`level ${a.level === l ? 'on' : ''}`}>
              <input type="radio" name="level" checked={a.level === l} onChange={() => pickLevel(l)} />
              <b>{levelLabel(l)}</b><small>{t(('level_' + l + '_d') as TKey)}</small>
            </label>
          ))}
        </div>
      </div>
      {a.level === 'custom' && (
        <div className="f"><span>{t('what_can_they_do')}</span>
          <div className="perm-list">
            {PERMS.map((k) => <Switch key={k} checked={a.perms[k]} onChange={(v) => setPerm(k, v)} label={<><b>{t(('perm_' + k) as TKey)}</b> <small className="muted">{t(('perm_' + k + '_d') as TKey)}</small></>} />)}
          </div>
        </div>
      )}
      {a.level !== 'hr' && (
        <div className="f"><span>{t('which_sites')}</span>
          <Switch checked={a.allSites} onChange={(v) => set({ ...a, allSites: v })} label={t('all_sites_incl_new')} />
          {!a.allSites && (
            <div className="row" style={{ gap: 6 }}>
              {db.sites.map((s) => (
                <OptionChip key={s.id} checked={a.sites.includes(s.id)} onChange={(v) => set({ ...a, sites: v ? [...a.sites, s.id] : a.sites.filter((x) => x !== s.id) })}>
                  {s.name}{s.active ? '' : ` (${t('closed')})`}
                </OptionChip>
              ))}
            </div>
          )}
        </div>
      )}
      {a.level === 'hr' && <div className="note">{t('hr_note')}</div>}
    </div>
  );
}

// ---------- link to share ----------
function LinkBox({ link, name }: { link: string; name: string }) {
  const { toast } = useUI();
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast(t('copied')); }
    catch { toast(t('copy_failed'), { bad: true }); }
  };
  const msg = t('wa_message', { name: name.split(' ')[0], app: t('app_name') }) + '\n' + link;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <input type="text" readOnly value={link} dir="ltr" onFocus={(e) => e.target.select()} aria-label={t('invite_link')} />
      <div className="row">
        <button className="btn sm" onClick={() => void copy()}><Icon name="copy" />{t('copy_link')}</button>
        <a className="btn ghost sm" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><Icon name="link" />WhatsApp</a>
      </div>
      <p className="small muted">{t('link_rules')}</p>
    </div>
  );
}

// ---------- give someone access ----------
function InviteDialog() {
  const { closeModal } = useUI();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [lang, setLangChoice] = useState<'en' | 'ar'>(getLang());
  const [a, setA] = useState<AccessState>(stateFrom());
  const [delivery, setDelivery] = useState<'email' | 'link' | 'password'>('email');
  const [pw, setPw] = useState(newPassword());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ link?: string; emailed?: boolean } | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (name.trim().length < 2) return setErr(t('err_bad_name'));
    if (!EMAIL_RE.test(em)) return setErr(t('enter_valid_email'));
    if (db.people.some((p) => p.email.toLowerCase() === em)) return setErr(t('err_email_taken'));
    const ap = accessProblem(a);
    if (ap) return setErr(ap);
    if (delivery === 'password') { const pp = pwProblem(pw); if (pp) return setErr(pp); }
    setErr(''); setBusy(true);
    try {
      const r = await invitePerson({ ...toInput(a), name, email: em, lang, delivery, password: delivery === 'password' ? pw : undefined });
      setDone(r);
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }

  if (done) {
    return (
      <div className="stack" style={{ gap: 14 }}>
        <h2>{t('access_given_title')}</h2>
        {delivery === 'email' && <div className="note ok">{t('invite_emailed', { email: email.trim().toLowerCase() })}</div>}
        {delivery === 'link' && done.link && <><p>{t('invite_link_ready', { name })}</p><LinkBox link={done.link} name={name} /></>}
        {delivery === 'password' && (
          <>
            <div className="note ok">{t('account_ready', { name })}</div>
            <dl className="kv"><dt>{t('sign_in_address')}</dt><dd dir="ltr">{window.location.origin}</dd><dt>{t('email')}</dt><dd dir="ltr">{email.trim().toLowerCase()}</dd><dt>{t('password')}</dt><dd dir="ltr" className="num">{pw}</dd></dl>
            <p className="small muted">{t('password_tell_hint')}</p>
          </>
        )}
        <button className="btn" onClick={closeModal}>{t('done')}</button>
      </div>
    );
  }

  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={submit} noValidate>
      <div><h2>{t('give_access')}</h2><p className="small muted">{t('give_access_sub')}</p></div>
      <div className="fl">
        <Field label={t('full_name')}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" /></Field>
        <Field label={t('email')}><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" autoComplete="off" placeholder="name@company.com" /></Field>
      </div>
      <Field label={t('their_language')} hint={t('their_language_hint')}>
        <select value={lang} onChange={(e) => setLangChoice(e.target.value === 'ar' ? 'ar' : 'en')}><option value="en">English</option><option value="ar">العربية</option></select>
      </Field>
      <AccessEditor a={a} set={setA} />
      <div className="f"><span>{t('how_send')}</span>
        <div className="levels three" role="radiogroup" aria-label={t('how_send')}>
          {(['email', 'link', 'password'] as const).map((d) => (
            <label key={d} className={`level ${delivery === d ? 'on' : ''}`}>
              <input type="radio" name="delivery" checked={delivery === d} onChange={() => setDelivery(d)} />
              <b>{t(('send_' + d) as TKey)}</b><small>{t(('send_' + d + '_d') as TKey)}</small>
            </label>
          ))}
        </div>
      </div>
      {delivery === 'password' && (
        <Field label={t('password')} hint={t('pw_rule')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="text" value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" autoComplete="off" />
            <button type="button" className="btn ghost sm" onClick={() => setPw(newPassword())}><Icon name="refresh" />{t('new')}</button>
          </div>
        </Field>
      )}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('working') : delivery === 'email' ? t('send_invitation') : delivery === 'link' ? t('create_link') : t('create_account')}</button>
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  );
}

// ---------- one person ----------
function PersonDialog({ p }: { p: Profile }) {
  useDb();
  const { me } = useAuth();
  const { closeModal, openModal, toast } = useUI();
  const cur = db.people.find((x) => x.id === p.id) ?? p;
  const st = db.peopleStatus[p.id];
  const isOwner = cur.role === 'owner', isMe = cur.id === me?.id;
  const locked = isOwner || isMe;
  const [name, setName] = useState(cur.name);
  const [a, setA] = useState<AccessState>(stateFrom(cur));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [pw, setPw] = useState<string | null>(null);

  async function save() {
    const ap = accessProblem(a);
    if (ap) return setErr(ap);
    if (name.trim().length < 2) return setErr(t('err_bad_name'));
    setErr(''); setBusy(true);
    try { await saveAccess(cur.id, { ...toInput(a), name }); toast(t('saved')); closeModal(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  async function act(fn: () => Promise<void>) {
    setErr(''); setBusy(true);
    try { await fn(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }
  const resend = (delivery: 'email' | 'link') => act(async () => {
    const r = await resendInvite(cur.id, delivery);
    if (r.link) setLink(r.link); else toast(t('email_sent_to', { email: cur.email }));
  });
  const makePw = () => act(async () => { const np = newPassword(); await setPassword(cur.id, np); setPw(np); });
  const toggleActive = () => act(async () => { await setPersonActive(cur.id, !cur.active); toast(cur.active ? t('access_off_done') : t('access_on_done')); });
  const remove = () => openModal(
    <Confirm bad title={t('remove_person_title')} label={t('remove_access')} text={t('remove_person_body', { name: cur.name, email: cur.email })}
      onYes={async () => { try { await removePerson(cur.id); closeModal(); toast(t('removed')); } catch (e) { toast(errText(e), { bad: true }); } }} />,
  );

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <Av seed={cur.id} name={cur.name} big />
        <div style={{ minWidth: 0 }}><h2>{cur.name}</h2><div className="small muted" dir="ltr">{cur.email}</div></div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <StatusPill p={cur} />
        <span className="small muted">{st?.lastSignIn || cur.lastSeen ? t('last_seen', { when: ago(cur.lastSeen ?? st?.lastSignIn ?? null, nowMs()) }) : t('never_signed_in')}</span>
      </div>
      {isOwner && <div className="note">{t('owner_note')}</div>}
      {isMe && !isOwner && <div className="note">{t('self_note')}</div>}
      {!locked && (
        <>
          <Field label={t('full_name')}><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
          <AccessEditor a={a} set={setA} />
          <button className="btn" onClick={() => void save()} disabled={busy}>{busy ? t('saving') : t('save_access')}</button>
        </>
      )}
      {link && <><div className="note ok">{st?.confirmed ? t('reset_link_ready') : t('invite_link_ready', { name: cur.name })}</div><LinkBox link={link} name={cur.name} /></>}
      {pw && <div className="note ok">{t('new_password_is')} <b dir="ltr" className="num">{pw}</b></div>}
      {err && <div className="note bad" role="alert">{err}</div>}
      {!isMe && !(isOwner && me?.role !== 'owner') && (
        <details className="more">
          <summary>{t('more_actions')}</summary>
          <div className="stack" style={{ gap: 8, marginTop: 10 }}>
            {!st?.confirmed ? <>
              <button className="btn ghost sm" onClick={() => void resend('email')} disabled={busy}><Icon name="mail" />{t('resend_invite_email')}</button>
              <button className="btn ghost sm" onClick={() => void resend('link')} disabled={busy}><Icon name="link" />{t('new_invite_link')}</button>
            </> : <>
              <button className="btn ghost sm" onClick={() => void resend('email')} disabled={busy}><Icon name="mail" />{t('send_reset_email')}</button>
              <button className="btn ghost sm" onClick={() => void resend('link')} disabled={busy}><Icon name="link" />{t('new_reset_link')}</button>
            </>}
            <button className="btn ghost sm" onClick={() => void makePw()} disabled={busy}><Icon name="key" />{t('set_new_password')}</button>
            {!isOwner && <button className={`btn sm ${cur.active ? 'soft-bad' : 'ghost'}`} onClick={() => void toggleActive()} disabled={busy}>{cur.active ? t('switch_off_access') : t('switch_on_access')}</button>}
            {!isOwner && <button className="btn soft-bad sm" onClick={remove} disabled={busy}><Icon name="trash" />{t('remove_access')}</button>}
          </div>
        </details>
      )}
      <button className="btn ghost" onClick={closeModal}>{t('close')}</button>
    </div>
  );
}

function StatusPill({ p }: { p: Profile }) {
  const st = db.peopleStatus[p.id];
  if (!p.active) return <Pill tone="neu" icon="–">{t('access_off')}</Pill>;
  if (st && !st.confirmed) return <Pill tone="warn" icon="…">{t('invited')}</Pill>;
  return <Pill tone="ok" icon="✓">{t('active')}</Pill>;
}

export default function People() {
  useDb(); useLang();
  const { openModal, toast } = useUI();
  const [f, setF] = useState<'all' | 'admin' | 'staff' | 'off'>('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = async () => { setBusy(true); try { await loadPeople(); } catch (e) { toast(errText(e), { bad: true }); } finally { setBusy(false); } };

  const ql = q.trim().toLowerCase();
  const list = db.people
    .filter((p) => (f === 'all' ? true : f === 'admin' ? p.role !== 'staff' && p.active : f === 'staff' ? p.role === 'staff' && p.active : !p.active))
    .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.email.toLowerCase().includes(ql))
    .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0) || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const counts = { admin: db.people.filter((p) => p.role !== 'staff' && p.active).length, staff: db.people.filter((p) => p.role === 'staff' && p.active).length, off: db.people.filter((p) => !p.active).length };

  return (
    <>
      <PageHead title={t('nav_people')} sub={t('people_sub')}>
        <button className="btn ghost sm" onClick={() => void refresh()} disabled={busy} aria-label={t('refresh')}><Icon name="refresh" /></button>
        <button className="btn sm" onClick={() => openModal(<InviteDialog />)}><Icon name="plus" />{t('give_access')}</button>
      </PageHead>
      <div className="card">
        <div className="card-h">
          <Tabs value={f} onChange={setF} label={t('filter')} options={[['all', `${t('all')} ${db.people.length}`], ['admin', `${t('owner_hr')} ${counts.admin}`], ['staff', `${t('staff')} ${counts.staff}`], ['off', `${t('access_off')} ${counts.off}`]]} />
          <label className="srch"><Icon name="search" /><input type="search" placeholder={t('search_people')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search_people')} /></label>
        </div>
        {list.length === 0 ? <Empty title={t('nothing_matches')} /> : (
          <div className="list">
            {list.map((p) => (
              <button key={p.id} className={`item ${p.active ? '' : 'dim'}`} onClick={() => openModal(<PersonDialog p={p} />)}>
                <Av seed={p.id} name={p.name} />
                <div className="grow">
                  <b>{p.name}</b>
                  <div className="small muted" dir="ltr" style={{ textAlign: 'start' }}>{p.email}</div>
                  <div className="small">{accessSummary(p)} · <span className="muted">{sitesSummary(p)}</span></div>
                </div>
                <div className="item-end"><StatusPill p={p} />{p.lastSeen && <small className="muted hide-m">{ago(p.lastSeen, nowMs())}</small>}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
