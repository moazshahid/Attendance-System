// Site dashboard. Owner and admins: every site, add sites, choose each site's supervisors.
// Supervisors: only their own sites. Pick a site to see who is there today.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { useUI } from '../components/Overlay';
import { TodayBoard } from '../components/TodayBoard';
import { Empty, OptionChip, PageHead, errText } from '../components/ui';
import { loadMonth, saveAccess } from '../data/api';
import { db, getAtt, useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { isAdmin, sitesListFor } from '../lib/access';
import { thisMonth, today } from '../lib/clock';
import { addDays, fmtDateLong, fmtH, monthName } from '../lib/format';
import { calcDay, isOpenNow, sheet } from '../lib/rules';
import type { Profile, Site } from '../lib/types';
import { SiteDialog } from './Settings';

interface Stat { workers: number; expected: number; onsite: number; arrived: number; notin: number; late: number; missing: number; hours: number; ot: number }
const OFF = ['off', 'holiday', 'leave', 'notyet', 'future'];
const SEL_KEY = 'att-sites-sel';

export default function Sites() {
  useDb(); useLang();
  const { me } = useAuth();
  const { openModal } = useUI();
  const admin = isAdmin(me);
  const sites = admin ? db.sites : sitesListFor(me, 'view');
  const [sel, setSelState] = useState(() => {
    const s = sessionStorage.getItem(SEL_KEY);
    return s && (s === 'all' || sites.some((x) => x.id === s)) ? s : sites.length === 1 ? sites[0].id : 'all';
  });
  const setSel = (s: string) => { setSelState(s); sessionStorage.setItem(SEL_KEY, s); };
  const ym = thisMonth();
  const T = today(), Y = addDays(T, -1);

  useEffect(() => { void loadMonth(ym).catch(() => undefined); }, [ym]);

  const stats = useMemo(() => {
    const m: Record<string, Stat> = {};
    for (const s of sites) m[s.id] = { workers: 0, expected: 0, onsite: 0, arrived: 0, notin: 0, late: 0, missing: 0, hours: 0, ot: 0 };
    for (const w of db.workers) {
      const st = m[w.siteId];
      if (!st || w.kind !== 'worker') continue;
      if (w.status === 'active') {
        st.workers++;
        const yRec = getAtt(w.id, Y), tRec = getAtt(w.id, T);
        const night = isOpenNow(yRec);
        const c = night ? calcDay(w, Y, yRec) : calcDay(w, T, tRec);
        if (!OFF.includes(c.status)) st.expected++;
        if (c.onsite) st.onsite++;
        if (c.inMin != null) { st.arrived++; if (c.late) st.late++; }
        if (c.status === 'notin') st.notin++;
        if (yRec && yRec.kind === 'work' && yRec.in != null && yRec.out == null && !night) st.missing++;
      }
      if (db.months.has(ym)) { const x = sheet(w, ym).t; st.hours += x.total; st.ot += x.ot; }
    }
    return m;
  }, [sites, db.workers, db.recent, db.months, T, Y, ym]); // eslint-disable-line react-hooks/exhaustive-deps

  const supervisorsOf = (siteId: string) => db.people.filter((p) => p.active && p.role === 'supervisor' && p.sites.includes(siteId));
  const tot = Object.values(stats).reduce((a, s) => ({ onsite: a.onsite + s.onsite, expected: a.expected + s.expected }), { onsite: 0, expected: 0 });

  return (
    <>
      <PageHead title={t('nav_sites')} sub={<>{fmtDateLong(T)} · {t('on_site_of', { n: tot.onsite, of: tot.expected })}</>}>
        {admin && <button className="btn sm" onClick={() => openModal(<SiteDialog />)}><Icon name="plus" />{t('add_site')}</button>}
      </PageHead>

      {sites.length === 0 ? <Empty card title={t('no_sites_title')}>{admin ? t('no_sites_admin') : t('no_sites_supervisor')}</Empty> : (
        <div className="site-grid">
          {sites.length > 1 && (
            <button type="button" className={`site-card all ${sel === 'all' ? 'on' : ''}`} onClick={() => setSel('all')} aria-pressed={sel === 'all'}>
              <div className="site-top"><b>{admin ? t('all_sites') : t('all_my_sites')}</b><span className="muted small">{t('sites_n', { n: sites.length })}</span></div>
              <div className="site-big num">{tot.onsite}<small> / {tot.expected}</small></div>
              <div className="small muted">{t('on_site_now')}</div>
            </button>
          )}
          {sites.map((s) => <SiteCard key={s.id} s={s} st={stats[s.id]} on={sel === s.id} onPick={() => setSel(s.id)} admin={admin} sups={supervisorsOf(s.id)} ym={ym} />)}
        </div>
      )}

      {sites.length > 0 && <div style={{ marginTop: 18 }}><TodayBoard site={sel} /></div>}
    </>
  );
}

function SiteCard({ s, st, on, onPick, admin, sups, ym }: { s: Site; st: Stat; on: boolean; onPick: () => void; admin: boolean; sups: Profile[]; ym: string }) {
  const { openModal } = useUI();
  const pct = st.expected ? Math.round((st.arrived / st.expected) * 100) : 0;
  return (
    <div className={`site-card ${on ? 'on' : ''} ${s.active ? '' : 'dim'}`} role="button" tabIndex={0} aria-pressed={on} onClick={onPick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}>
      <div className="site-top">
        <div style={{ minWidth: 0 }}><b>{s.name}</b><div className="small muted">{s.city || '—'}{s.active ? '' : ` · ${t('closed')}`}</div></div>
        {admin && <button type="button" className="iconbtn" onClick={(e) => { e.stopPropagation(); openModal(<SiteDialog s={s} />); }} aria-label={t('edit_site')}><Icon name="edit" /></button>}
      </div>
      <div className="site-big num">{st.onsite}<small> / {st.expected}</small></div>
      <div className="small muted">{t('on_site_now')} · {t('arrived_pct', { n: pct })}</div>
      <div className="meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
      <div className="site-mini">
        <span className={st.notin ? 'bad-t' : ''}><b className="num">{st.notin}</b> {t('st_notin')}</span>
        <span className={st.late ? 'warn-t' : ''}><b className="num">{st.late}</b> {t('st_late')}</span>
        <span className={st.missing ? 'bad-t' : ''}><b className="num">{st.missing}</b> {t('missing_out_short')}</span>
      </div>
      <div className="site-month small muted">{monthName(ym)}: <b className="num">{fmtH(st.hours)} h</b> · {t('overtime')} <b className="num">{fmtH(st.ot)} h</b> · {t('workers_n', { n: st.workers })}</div>
      {admin && (
        <div className="site-sups" onClick={(e) => e.stopPropagation()}>
          <span className="small muted">{t('supervisors')}:</span>
          {sups.length ? sups.map((p) => <span key={p.id} className="chip">{p.name}</span>) : <span className="chip warn">{t('no_supervisor')}</span>}
          <button type="button" className="linkbtn small" onClick={() => openModal(<SupervisorsDialog s={s} />)}>{t('change')}</button>
        </div>
      )}
    </div>
  );
}

/** Choose who supervises a site. A supervisor can have several sites. */
function SupervisorsDialog({ s }: { s: Site }) {
  useDb();
  const { closeModal, toast } = useUI();
  const nav = useNavigate();
  const list = db.people.filter((p) => p.role === 'supervisor').sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const [on, setOn] = useState<Set<string>>(() => new Set(list.filter((p) => p.sites.includes(s.id)).map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    setBusy(true); setErr('');
    try {
      for (const p of list) {
        const had = p.sites.includes(s.id), want = on.has(p.id);
        if (had === want) continue;
        const sites = want ? [...p.sites, s.id] : p.sites.filter((x) => x !== s.id);
        await saveAccess(p.id, { role: 'supervisor', sites });
      }
      closeModal(); toast(t('saved'));
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const otherSites = (p: Profile) => p.sites.filter((x) => x !== s.id).map((x) => db.siteMap[x]?.name).filter(Boolean).join(', ');

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div><h2>{t('supervisors_of', { site: s.name })}</h2><p className="small muted">{t('supervisors_sub')}</p></div>
      {list.length === 0 ? <div className="note">{t('no_supervisors_yet')}</div> : (
        <div className="stack" style={{ gap: 6 }}>
          {list.map((p) => (
            <OptionChip key={p.id} checked={on.has(p.id)} disabled={!p.active} onChange={(v) => setOn((x) => { const n = new Set(x); if (v) n.add(p.id); else n.delete(p.id); return n; })}>
              <b>{p.name}</b>{otherSites(p) && <small className="muted"> · {t('also_sites', { sites: otherSites(p) })}</small>}{!p.active && <small className="muted"> · {t('access_off')}</small>}
            </OptionChip>
          ))}
        </div>
      )}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        {list.length > 0 && <button className="btn" style={{ flex: 1 }} onClick={() => void save()} disabled={busy}>{busy ? t('saving') : t('save')}</button>}
        <button className="btn ghost" onClick={() => { closeModal(); nav('/people'); }}><Icon name="plus" />{t('add_supervisor')}</button>
        <button className="btn ghost" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </div>
  );
}
