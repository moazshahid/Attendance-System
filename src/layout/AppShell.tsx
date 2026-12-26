import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { Av, companyName } from '../components/ui';
import { db, useDb } from '../data/store';
import { t, useLang, type TKey } from '../i18n';
import { has, isAdmin, navFor, type NavItem, type View } from '../lib/access';
import { queueCount, startAutoSync, useOnline, usePending } from '../lib/offline';
import { toggleTheme, useTheme } from '../lib/theme';
import { curMin, today } from '../lib/clock';
import { fmtDateLong } from '../lib/format';
import { TimeText } from '../components/Punch';
import type { Profile } from '../lib/types';

// Menu groups for the Owner and admins. Supervisors and reception get one short list.
const GROUPS: [label: TKey, views: View[]][] = [['grp_workers', ['workers', 'scan']], ['grp_office', ['employees', 'reception']], ['grp_company', ['sites', 'people', 'settings']]];
const navLabel = (v: View) => t(('nav_' + v) as TKey);

/** Which menu item a path belongs to, and the title shown in the top bar. */
function where(path: string): { v: View | null; title: string; icon: string } {
  if (path.startsWith('/workers/')) return { v: isAdmin(db.me) ? 'workers' : 'sites', title: t('worker'), icon: 'user' };
  if (path.startsWith('/employees/')) return { v: 'employees', title: t('employee'), icon: 'user' };
  if (path.startsWith('/cards')) return { v: 'workers', title: t('nav_cards'), icon: 'card' };
  const v = (['workers', 'scan', 'employees', 'payroll', 'reception', 'sites', 'people', 'settings'] as View[]).find((x) => path.startsWith('/' + x)) ?? null;
  const icons: Record<View, string> = { workers: 'users', scan: 'scan', employees: 'user', payroll: 'money', reception: 'desk', sites: 'site', people: 'acc', settings: 'set' };
  return { v, title: v ? navLabel(v) : '', icon: v ? icons[v] : 'dash' };
}

const roleLabel = (p: Pick<Profile, 'role'>) => t(('role_' + p.role) as TKey);

export default function AppShell() {
  useDb();
  useLang();
  const { me, offline } = useAuth();
  const loc = useLocation();
  const [drawer, setDrawer] = useState(false);
  const online = useOnline();
  const w = where(loc.pathname);

  useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => { document.body.classList.toggle('dr', drawer); return () => document.body.classList.remove('dr'); }, [drawer]);
  // Anyone who scans: keep sending scans saved on this phone, on every page.
  const canScan = has(me, 'scan');
  useEffect(() => (me && canScan ? startAutoSync(me.id) : undefined), [me, canScan]);

  if (!me) return null;
  const items = navFor(me);
  return (
    <>
      <a className="skip" href="#main">{t('skip_to_content')}</a>
      <div className="app">
        <Sidebar me={me} items={items} cur={w.v} onClose={() => setDrawer(false)} />
        <div className="col">
          <TopBar me={me} title={w.title} icon={w.icon} onMenu={() => setDrawer(!drawer)} />
          {(!online || offline) && (
            <div className="offbar" role="status"><Icon name="wifioff" /><span>{canScan ? t('offline_bar_scan') : t('offline_bar')}</span></div>
          )}
          <main className="main" id="main" tabIndex={-1}><Outlet /></main>
        </div>
      </div>
      <BottomNav items={items} cur={w.v} />
      {drawer && <div className="drawer-close" onClick={() => setDrawer(false)} aria-hidden="true" />}
    </>
  );
}

/** Sign out, warning first if scans on this phone have not been sent yet. */
function useSignOut() {
  const { me, signOut } = useAuth();
  const { openModal, closeModal } = useUI();
  return async () => {
    const n = me ? await queueCount(me.id).catch(() => ({ waiting: 0, failed: 0 })) : { waiting: 0, failed: 0 };
    if (n.waiting + n.failed === 0) { await signOut(); return; }
    openModal(<Confirm bad title={t('signout_pending_title')} label={t('sign_out_anyway')} text={t('signout_pending_body', { n: n.waiting + n.failed })}
      onYes={async () => { closeModal(); await signOut(); }} />);
  };
}

function LangButton({ className }: { className: string }) {
  const { changeLang } = useAuth();
  const lang = useLang();
  return (
    <button type="button" className={className} role={className.includes('um') ? 'menuitem' : undefined} onClick={() => changeLang(lang === 'ar' ? 'en' : 'ar')} lang={lang === 'ar' ? 'en' : 'ar'}>
      <Icon name="globe" /><span>{lang === 'ar' ? 'English' : 'العربية'}</span>
    </button>
  );
}

/** The company's letters, set in a ruled box like a card number (no logo is used). */
const mark = () => (db.settings.companyName || 'A').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'A';

function Brand() {
  const name = companyName();
  return (
    <div className="sb-brand">
      <div className="logo" aria-hidden="true">{mark()}</div>
      <div style={{ minWidth: 0 }}><b>{name}</b><small>{t('app_name')}</small></div>
    </div>
  );
}

function Sidebar({ me, items, cur, onClose }: { me: Profile; items: NavItem[]; cur: View | null; onClose: () => void }) {
  const nav = useNavigate();
  const out = useSignOut();
  const pend = usePending(has(me, 'scan') ? me.id : null);
  const grouped = isAdmin(me);
  const lang = useLang();
  const box = useRef<HTMLDivElement>(null);
  const slip = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  // The current item is a card pulled from the rack: one slip slides to it.
  useLayoutEffect(() => {
    const el = box.current, s = slip.current;
    if (!el || !s) return;
    const place = (glide: boolean) => {
      const on = el.querySelector<HTMLElement>('button[aria-current=page]');
      if (!on || !on.offsetHeight) { gsap.set(s, { opacity: 0 }); placed.current = false; return; }
      const y = on.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const still = !glide || !placed.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (still) gsap.set(s, { y, height: on.offsetHeight, opacity: 1 });
      else gsap.to(s, { y, height: on.offsetHeight, opacity: 1, duration: 0.36, ease: 'expo.out', overwrite: true });
      placed.current = true;
    };
    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [cur, lang, items.length]);
  const btn = (n: NavItem) => (
    <button key={n.v} onClick={() => { nav(n.path); onClose(); }} aria-current={n.v === cur ? 'page' : undefined}>
      <Icon name={n.icon} /><span>{navLabel(n.v)}</span>
      {n.v === 'scan' && pend.waiting + pend.failed > 0 && <span className="cnt warn" title={t('waiting_to_send')}>{pend.waiting + pend.failed}</span>}
    </button>
  );
  return (
    <nav className="side" aria-label={t('menu')}>
      <Brand />
      <div className="sb-scroll" ref={box}>
        <div className="sb-slip" ref={slip} aria-hidden="true" />
        {grouped ? GROUPS.map(([label, views]) => (
          <div key={label}><div className="sb-label">{t(label)}</div><div className="sb-nav">{items.filter((n) => views.includes(n.v)).map(btn)}</div></div>
        )) : <><div className="sb-label">{t('menu')}</div><div className="sb-nav">{items.map(btn)}</div></>}
      </div>
      <div className="sb-foot">
        <div className="sb-me"><Av seed={me.id} name={me.name} /><div style={{ minWidth: 0 }}><b>{me.name}</b><small className="sb-mail" dir="ltr">{me.email}</small><small>{roleLabel(me)}</small></div></div>
        <div className="row sb-tools">
          <LangButton className="btn ghost sm" />
          <ThemeButton />
          <button className="btn ghost sm" onClick={() => void out()}><Icon name="logout" />{t('sign_out')}</button>
        </div>
      </div>
    </nav>
  );
}

function TopBar({ me, title, icon, onMenu }: { me: Profile; title: string; icon: string; onMenu: () => void }) {
  const pend = usePending(has(me, 'scan') ? me.id : null);
  const n = pend.waiting + pend.failed;
  return (
    <header className="top">
      <button className="iconbtn menu" onClick={onMenu} aria-label={t('open_menu')}><Icon name="menu" /></button>
      <div className="mbrand"><div className="logo" aria-hidden="true">{mark()}</div><b>{title || companyName()}</b></div>
      <nav className="crumb" aria-label={t('breadcrumb')}>
        <span className="c-home">{companyName()}</span><span className="c-sep" aria-hidden="true">/</span>
        <Icon name={icon} /><b>{title}</b>
      </nav>
      <div className="sp" />
      <TopClock />
      {n > 0 && (
        <Link className="btn ghost sm pendbtn" to="/scan" title={t('waiting_to_send')}><Icon name="refresh" /><span className="num">{n}</span><span className="hide-s">{t('waiting_to_send')}</span></Link>
      )}
      <AccountMenu me={me} />
    </header>
  );
}

function AccountMenu({ me }: { me: Profile }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const out = useSignOut();
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="umenu-wrap" ref={ref}>
      <button className="avbtn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label={t('account_menu')}>
        <Av seed={me.id} name={me.name} /><Icon name="chev" className="chev" />
      </button>
      {open && (
        <div className="umenu" role="menu" aria-label={t('account_menu')}>
          <div className="um-head"><Av big seed={me.id} name={me.name} /><div style={{ minWidth: 0 }}><b>{me.name}</b><small dir="ltr">{me.email}</small><span className="um-role">{roleLabel(me)}</span></div></div>
          <LangButton className="um-item" />
          <button role="menuitem" onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /><span>{theme === 'dark' ? t('light_mode') : t('dark_mode')}</span></button>
          <div className="um-sep" role="separator" />
          <button role="menuitem" className="um-out" onClick={() => { setOpen(false); void out(); }}><Icon name="logout" /><span>{t('sign_out')}</span></button>
        </div>
      )}
    </div>
  );
}

function BottomNav({ items, cur }: { items: NavItem[]; cur: View | null }) {
  const nav = useNavigate();
  const { openModal, closeModal } = useUI();
  const out = useSignOut();
  const more = () => openModal(
    <>
      <h2>{t('more')}</h2>
      <div className="list">
        {items.slice(4).map((n) => (
          <button key={n.v} className="item" aria-current={n.v === cur ? 'page' : undefined} onClick={() => { closeModal(); nav(n.path); }}>
            <span className="item-ic"><Icon name={n.icon} /></span><div className="grow"><b>{navLabel(n.v)}</b></div>
          </button>
        ))}
        <button className="item" onClick={() => { closeModal(); void out(); }}><span className="item-ic bad"><Icon name="logout" /></span><div className="grow"><b>{t('sign_out')}</b></div></button>
      </div>
      <button className="btn ghost" onClick={closeModal}>{t('close')}</button>
    </>,
  );
  const shown = items.length > 5 ? items.slice(0, 4) : items, rest = items.length > 5;
  return (
    <nav className="bottom" aria-label={t('menu')}>
      {shown.map((n) => (
        <button key={n.v} onClick={() => nav(n.path)} aria-current={n.v === cur ? 'page' : undefined}><Icon name={n.icon} /><span>{navLabel(n.v)}</span></button>
      ))}
      {rest && <button onClick={more} aria-current={items.slice(4).some((n) => n.v === cur) ? 'page' : undefined}><Icon name="more" /><span>{t('more')}</span></button>}
    </nav>
  );
}

function ThemeButton() {
  const theme = useTheme();
  return <button className="btn ghost sm" onClick={toggleTheme} aria-label={theme === 'dark' ? t('light_mode') : t('dark_mode')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>;
}

/** The time clock on the wall: today's date and the time, updated every few seconds. */
function TopClock() {
  useLang();
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 10_000); return () => window.clearInterval(id); }, []);
  return <span className="top-clock" aria-hidden="true"><span>{fmtDateLong(today())}</span><b className="punch"><TimeText min={curMin()} /></b></span>;
}
