import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { Av } from '../components/ui';
import { demoReset } from '../data/api';
import { db, useDb } from '../data/store';
import { resetViewState, vs } from '../data/viewState';
import { ROLE_LBL, canApprove, canExport, isAdmin, navFor, pathFor, pendingCount, visibleOffices, type NavItem, type View } from '../lib/access';
import { toggleTheme, useTheme } from '../lib/theme';
import type { Profile } from '../lib/types';

const ADMIN_VIEWS: View[] = ['badges', 'settings', 'access'];
const OFF_COL = ['#6d8cf5', '#3fb88a', '#e0a23c', '#e0736a', '#a07cf0'];
const VIEW_TITLE: Record<View, string> = { dashboard: 'Dashboard', myday: 'My day', scan: 'Scan badges', approvals: 'Approvals', reports: 'Reports', badges: 'Badges', settings: 'Settings', access: 'Access', profile: 'Employee profile' };
const VIEW_ICON: Record<View, string> = { dashboard: 'dash', myday: 'day', scan: 'scan', approvals: 'appr', reports: 'rep', badges: 'badge', settings: 'set', access: 'acc', profile: 'users' };

export function viewFromPath(path: string): View {
  if (path.startsWith('/people/')) return 'profile';
  const v = (Object.keys(VIEW_TITLE) as View[]).find((k) => k !== 'profile' && pathFor(k) === path);
  return v ?? 'dashboard';
}

export default function AppShell() {
  useDb();
  const { me } = useAuth();
  const loc = useLocation();
  const [drawer, setDrawer] = useState(false);
  const view = viewFromPath(loc.pathname);

  useEffect(() => { if (!vs.dash.date) resetViewState(); }, []);
  useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => { document.body.classList.toggle('dr', drawer); }, [drawer]);
  useEffect(() => () => document.body.classList.remove('dr'), []);

  if (!me) return null;
  const items = navFor(me);
  const cur: View = view === 'profile' ? (me.role === 'employee' ? 'myday' : 'dashboard') : view;

  return (
    <>
      <DemoBar me={me} />
      <div className="app">
        <Sidebar me={me} items={items} cur={cur} onClose={() => setDrawer(false)} />
        <div className="col">
          <TopBar me={me} view={view} onMenu={() => setDrawer(!drawer)} />
          <main className="main" id="main" tabIndex={-1}><Outlet /></main>
        </div>
      </div>
      <BottomNav me={me} items={items} cur={cur} />
      {drawer && <div style={{ position: 'fixed', inset: 0, zIndex: 44 }} onClick={() => setDrawer(false)} aria-hidden="true" />}
    </>
  );
}

function DemoBar({ me }: { me: Profile }) {
  const { openModal, closeModal, toast } = useUI();
  const [busy, setBusy] = useState(false);
  const reset = () => openModal(
    <Confirm bad label="Reset demo data" text="Rebuild all sample attendance, approvals and scans, and restore the default rules, offices and holidays? Accounts are kept. This affects everyone using the demo."
      onYes={async () => {
        closeModal(); setBusy(true);
        try { await demoReset(me); resetViewState(); toast('Demo data was reset to the starting point.'); }
        catch (e) { toast((e as Error).message, { bad: true }); }
        setBusy(false);
      }} />,
  );
  return (
    <div className="demo">
      <div className="demo-in">
        <span className="demo-tag">Demo</span>
        <span className="demo-who">Signed in as <b>{me.email || me.name}</b> · {ROLE_LBL[me.role]}</span>
        <span className="sp" />
        <span className="tip">Accounts and data live in Supabase · attendance is sample data</span>
        {isAdmin(me) && <button onClick={reset} disabled={busy}>{busy ? 'Resetting…' : 'Reset data'}</button>}
      </div>
    </div>
  );
}

function Sidebar({ me, items, cur, onClose }: { me: Profile; items: NavItem[]; cur: View; onClose: () => void }) {
  const nav = useNavigate();
  const { signOut } = useAuth();
  const pc = pendingCount(me);
  const offs = items.some((n) => n.v === 'dashboard') ? visibleOffices(me) : [];
  const mainNav = items.filter((n) => !ADMIN_VIEWS.includes(n.v)), admNav = items.filter((n) => ADMIN_VIEWS.includes(n.v));
  const btn = (n: NavItem) => (
    <button key={n.v} onClick={() => { nav(pathFor(n.v)); onClose(); }} aria-current={n.v === cur ? 'page' : undefined}>
      <Icon name={n.i} /><span>{n.l}</span>{n.v === 'approvals' && pc > 0 && <span className="cnt" aria-label={`${pc} waiting`}>{pc}</span>}
    </button>
  );
  return (
    <nav className="side" aria-label="Main">
      <div className="sb-brand"><div className="logo" aria-hidden="true">N</div><div><b>NEC Attendance</b><small>{db.OFFICES.length} offices · {db.EMPS.length} employees</small></div></div>
      {items.some((n) => n.v === 'dashboard') && (
        <button className="sb-search" onClick={() => { nav('/dashboard', { state: { focusSearch: Date.now() } }); onClose(); }}><Icon name="search" /><span>Search people</span><kbd>/</kbd></button>
      )}
      <div className="sb-scroll">
        <div className="sb-label">Menu</div><div className="sb-nav">{mainNav.map(btn)}</div>
        {admNav.length > 0 && <><div className="sb-label">Manage</div><div className="sb-nav">{admNav.map(btn)}</div></>}
        {offs.length > 1 && (
          <>
            <div className="sb-label">Offices</div>
            {offs.map((o, i) => (
              <button key={o.id} onClick={() => { vs.dash.office = o.id; nav('/dashboard', { state: { office: o.id, at: Date.now() } }); onClose(); }}
                aria-current={cur === 'dashboard' && vs.dash.office === o.id ? 'true' : undefined}>
                <span className="fold" style={{ color: OFF_COL[i % 5] }}><Icon name="folder" /></span><span>{o.name}</span>
              </button>
            ))}
          </>
        )}
      </div>
      <div className="sb-foot">
        <div className="sb-me"><Av id={me.empId ?? 7} name={me.name} /><div style={{ minWidth: 0 }}><b>{me.name}</b><small className="sb-mail">{me.email}</small><small>{ROLE_LBL[me.role]}</small></div></div>
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <button className="btn ghost sm" onClick={toggleTheme} style={{ flex: 1 }}>◐ Theme</button>
          <button className="btn ghost sm" onClick={() => signOut()} style={{ flex: 1 }}><Icon name="logout" />Sign out</button>
        </div>
      </div>
    </nav>
  );
}

function TopBar({ me, view, onMenu }: { me: Profile; view: View; onMenu: () => void }) {
  const nav = useNavigate();
  const { toast } = useUI();
  const pc = pendingCount(me);
  return (
    <header className="top">
      <button className="iconbtn menu" onClick={onMenu} aria-label="Open menu"><Icon name="menu" /></button>
      <div className="mbrand"><div className="logo" aria-hidden="true">N</div><b>NEC Attendance</b></div>
      <nav className="crumb" aria-label="Breadcrumb">
        <span className="c-home">NEC Attendance</span><span className="c-sep" aria-hidden="true">/</span>
        <Icon name={VIEW_ICON[view]} /><b>{VIEW_TITLE[view]}</b>
      </nav>
      <div className="sp" />
      {canExport(me) && me.role !== 'employee' && navFor(me).some((n) => n.v === 'reports') && (
        <Link className="btn ghost sm hide-s" to="/reports"><Icon name="export" /><span>Export</span></Link>
      )}
      <button className="iconbtn" aria-label={`Notifications${pc ? ', ' + pc + ' waiting' : ''}`}
        onClick={() => { if (pc && canApprove(me)) nav('/approvals'); else toast(pc ? `You have ${pc} items waiting. Only approvers can open them.` : 'No new notifications.'); }}>
        <Icon name="bell" />{pc > 0 && <span className="cnt">{pc}</span>}
      </button>
      <AccountMenu me={me} />
    </header>
  );
}

function AccountMenu({ me }: { me: Profile }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const { signOut } = useAuth();
  const theme = useTheme();
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  const canSheet = !!me.empId && navFor(me).some((n) => n.v === 'myday' || n.v === 'dashboard');
  return (
    <div className="umenu-wrap" ref={ref}>
      <button className="avbtn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${me.name}`}>
        <Av id={me.empId ?? 7} name={me.name} /><Icon name="chev" className="chev" />
      </button>
      {open && (
        <div className="umenu" role="menu" aria-label="Account">
          <div className="um-head"><Av big id={me.empId ?? 7} name={me.name} /><div style={{ minWidth: 0 }}><b>{me.name}</b><small>{me.email}</small><span className="um-role">{ROLE_LBL[me.role]}</span></div></div>
          {canSheet && <button role="menuitem" onClick={() => { setOpen(false); vs.prof.hl = null; nav(`/people/${me.empId}`); }}><Icon name="sheet" /><span>My timesheet</span></button>}
          <button role="menuitem" onClick={toggleTheme}><Icon name="moon" /><span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span></button>
          <div className="um-sep" role="separator" />
          <button role="menuitem" className="um-out" onClick={() => signOut()}><Icon name="logout" /><span>Sign out</span></button>
        </div>
      )}
    </div>
  );
}

function BottomNav({ me, items, cur }: { me: Profile; items: NavItem[]; cur: View }) {
  const nav = useNavigate();
  const { openModal, closeModal } = useUI();
  const pc = pendingCount(me);
  const btn = (n: NavItem) => (
    <button key={n.v} onClick={() => nav(pathFor(n.v))} aria-current={n.v === cur ? 'page' : undefined}>
      <Icon name={n.i} /><span>{n.l}</span>{n.v === 'approvals' && pc > 0 && <span className="cnt" aria-label={`${pc} waiting`}>{pc}</span>}
    </button>
  );
  const more = () => openModal(
    <>
      <h2>More</h2>
      <div className="list">
        {items.map((n) => (
          <button key={n.v} className="item" aria-current={n.v === cur ? 'page' : undefined} onClick={() => { closeModal(); nav(pathFor(n.v)); }}>
            <span style={{ width: 24, display: 'grid', placeItems: 'center', color: 'var(--primary)' }}><Icon name={n.i} className="w-5 h-5 stroke-current fill-none" /></span>
            <div className="grow"><b>{n.l}</b></div>
          </button>
        ))}
      </div>
      <button className="btn ghost" onClick={closeModal}>Close</button>
    </>,
  );
  const shown = items.length > 5 ? items.slice(0, 4) : items, rest = items.length > 5 ? items.slice(4) : [];
  return (
    <nav className="bottom" aria-label="Main">
      {shown.map(btn)}
      {rest.length > 0 && <button onClick={more} aria-current={rest.some((n) => n.v === cur) ? 'page' : undefined}><Icon name="more" /><span>More</span></button>}
    </nav>
  );
}
