// Today at one site (or all of the person's sites): who is on site, who has not arrived,
// who left, and yesterday's missing check-outs to fix. Used on the Site dashboard.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from './Icon';
import { Empty, StatusBadge, Tabs, WorkerPhoto, errText, siteName } from './ui';
import { loadRecent, reloadWorkers } from '../data/api';
import { db, getAtt, useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { sitesFor } from '../lib/access';
import { minAt, today } from '../lib/clock';
import { addDays, fmtHM, fmtT } from '../lib/format';
import { calcDay, isOpenNow } from '../lib/rules';
import type { DayCalc, Worker } from '../lib/types';

type F = 'all' | 'onsite' | 'arrived' | 'notin' | 'left' | 'late' | 'off';
interface Row { w: Worker; c: DayCalc; arrived: boolean; left: boolean; off: boolean; night: boolean }

const ORDER: Record<string, number> = { onsite: 0, missing: 1, late: 2, present: 2, half: 2, workedoff: 2, notin: 3, absent: 3, leave: 4, holiday: 5, off: 6, notyet: 7, future: 8 };
const PAGE = 150;

export function TodayBoard({ site }: { site: string }) {
  useDb(); useLang();
  const { me } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState<F>('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [tk, tick] = useState(0);
  useEffect(() => setShown(PAGE), [site]);

  async function refresh(all = false) {
    setBusy(true);
    try { await Promise.all([loadRecent(), all ? reloadWorkers() : null]); setErr(''); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    void refresh(db.recentAt === 0 ? false : true);
    const id = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    const clock = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => { window.clearInterval(id); window.clearInterval(clock); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const T = today(), Y = addDays(T, -1);
  const viewIds = useMemo(() => new Set(sitesFor(me, 'view')), [me, db.sites]); // eslint-disable-line react-hooks/exhaustive-deps

  const { rows, missing } = useMemo(() => {
    const rows: Row[] = [], missing: { w: Worker; c: DayCalc }[] = [];
    for (const w of db.workers) {
      if (w.kind !== 'worker' || !viewIds.has(w.siteId) || (site !== 'all' && w.siteId !== site)) continue;
      const yRec = getAtt(w.id, Y), tRec = getAtt(w.id, T);
      const night = isOpenNow(yRec);
      if (w.status !== 'active' && !tRec && !night) continue;
      if (yRec && yRec.kind === 'work' && yRec.in != null && yRec.out == null && !night) missing.push({ w, c: calcDay(w, Y, yRec) });
      const c = night ? calcDay(w, Y, yRec) : calcDay(w, T, tRec);
      const arrived = c.inMin != null;
      rows.push({ w, c, arrived, night, left: !night && arrived && c.rec?.out != null, off: ['off', 'holiday', 'leave', 'notyet'].includes(c.status) });
    }
    rows.sort((a, b) => (ORDER[a.c.status] ?? 9) - (ORDER[b.c.status] ?? 9) || a.w.name.localeCompare(b.w.name));
    return { rows, missing };
  }, [db.workers, db.recent, db.recentAt, site, viewIds, T, Y, tk]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = {
    onsite: rows.filter((r) => r.c.onsite).length,
    arrived: rows.filter((r) => r.arrived).length,
    notin: rows.filter((r) => r.c.status === 'notin').length,
    left: rows.filter((r) => r.left).length,
    late: rows.filter((r) => r.arrived && r.c.late).length,
    off: rows.filter((r) => r.off).length,
  };
  const ql = q.trim().toLowerCase();
  const list = rows.filter((r) => {
    if (f === 'onsite' && !r.c.onsite) return false;
    if (f === 'arrived' && !r.arrived) return false;
    if (f === 'notin' && r.c.status !== 'notin') return false;
    if (f === 'left' && !r.left) return false;
    if (f === 'late' && !(r.arrived && r.c.late)) return false;
    if (f === 'off' && !r.off) return false;
    return !ql || r.w.name.toLowerCase().includes(ql) || r.w.code.toLowerCase().includes(ql) || r.w.trade.toLowerCase().includes(ql);
  });
  const updated = db.recentAt ? fmtT(minAt(db.recentAt)) : '';

  return (
    <>
      <div className="row between" style={{ marginBottom: 10 }}>
        <h2>{t('today_on_site')} <span className="live">{t('live')}</span></h2>
        <button className="btn ghost sm" onClick={() => void refresh(true)} disabled={busy} aria-label={t('refresh')}><Icon name="refresh" /><span className="hide-s">{busy ? t('loading') : t('refresh')}</span></button>
      </div>

      {err && <div className="note bad" role="alert" style={{ marginBottom: 14 }}>{err}</div>}

      {missing.length > 0 && (
        <div className="note warn" style={{ marginBottom: 14 }}>
          <div className="row between">
            <span>{t('missing_checkout_note', { n: missing.length })}</span>
            <button className="btn sm ghost" onClick={() => setShowMissing(!showMissing)}>{showMissing ? t('hide') : t('show')}</button>
          </div>
          {showMissing && (
            <div className="list" style={{ marginTop: 10 }}>
              {missing.map(({ w, c }) => (
                <button key={w.id} className="item" onClick={() => nav(`/workers/${w.id}`, { state: { day: Y } })}>
                  <WorkerPhoto w={w} size={34} />
                  <div className="grow"><b>{w.name}</b><div className="small muted">{w.code} · {t('in')} {fmtT(c.inMin)} · {siteName(c.rec?.inSite, db.siteMap)}</div></div>
                  <span className="small">{t('fix')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}


      <div className="card">
        <div className="card-h">
          <Tabs value={f} onChange={(v) => { setF(v); setShown(PAGE); }} label={t('filter')} options={[
            ['all', `${t('all')} ${rows.length}`], ['onsite', `${t('st_onsite')} ${n.onsite}`], ['notin', `${t('st_notin')} ${n.notin}`],
            ['left', `${t('left')} ${n.left}`], ['off', `${t('off_today')} ${n.off}`],
          ]} />
          <label className="srch"><Icon name="search" /><input type="search" placeholder={t('search_workers')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} aria-label={t('search_workers')} /></label>
        </div>
        {list.length === 0 ? (
          <Empty title={rows.length === 0 ? t('no_workers_title') : t('nothing_matches')}>{rows.length === 0 ? t('no_workers_today') : ''}</Empty>
        ) : (
          <div className="wl" role="list">
            <div className="wl-h" aria-hidden="true"><span /><span>{t('worker')}</span><span>{t('status')}</span><span>{t('in')}</span><span>{t('out')}</span><span>{t('worked')}</span></div>
            {list.slice(0, shown).map(({ w, c, night }) => (
              <button key={w.id} className="wl-r" role="listitem" onClick={() => nav(`/workers/${w.id}`)}>
                <WorkerPhoto w={w} size={38} />
                <span className="wl-n"><b>{w.name}</b><small>{w.code}{w.trade ? ` · ${w.trade}` : ''}{site === 'all' ? ` · ${siteName(w.siteId, db.siteMap)}` : ''}</small></span>
                <span className="wl-s"><StatusBadge st={c.status} />{c.late && c.status !== 'late' && c.inMin != null && <span className="chip warn">{t('st_late')}</span>}{night && <span className="chip">{t('night_shift')}</span>}</span>
                <span className="wl-t num" data-l={t('in')}>{fmtT(c.inMin)}{c.rec?.inSite && c.rec.inSite !== w.siteId ? <small>{siteName(c.rec.inSite, db.siteMap)}</small> : null}</span>
                <span className="wl-t num" data-l={t('out')}>{c.onsite ? '—' : fmtT(c.outMin)}</span>
                <span className="wl-t num" data-l={t('worked')}>{c.netMin ? fmtHM(c.netMin) : '—'}</span>
              </button>
            ))}
          </div>
        )}
        {list.length > shown && <button className="btn ghost morebtn" onClick={() => setShown(shown + PAGE)}>{t('show_more', { n: list.length - shown })}</button>}
        {updated && <p className="small muted" style={{ marginTop: 12 }}>{t('updated_at', { time: updated })}</p>}
      </div>
    </>
  );
}
