// All workers: search, filter by site, add, select for printing cards, export the list.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { useUI } from '../components/Overlay';
import { WorkerForm } from '../components/WorkerForm';
import { Empty, PageHead, Pill, SiteSelect, Tabs, WorkerPhoto, siteName } from '../components/ui';
import { db, useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { has, sitesFor, sitesListFor } from '../lib/access';
import { today } from '../lib/clock';
import { downloadCSV, downloadXLSX, type Cell } from '../lib/exports';
import { fmtDayMonthYear, num } from '../lib/format';

type St = 'active' | 'left' | 'all';
const SITE_KEY = 'att-workers-site';
const PAGE = 100;

export default function Workers() {
  useDb(); useLang();
  const { me } = useAuth();
  const nav = useNavigate();
  const { openModal, toast } = useUI();
  const sites = sitesListFor(me, 'view');
  const [site, setSiteState] = useState(() => {
    const s = sessionStorage.getItem(SITE_KEY);
    return s && (s === 'all' || sites.some((x) => x.id === s)) ? s : sites.length === 1 ? sites[0].id : 'all';
  });
  const setSite = (s: string) => { setSiteState(s); sessionStorage.setItem(SITE_KEY, s); setShown(PAGE); };
  const [st, setSt] = useState<St>('active');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(PAGE);

  const viewIds = useMemo(() => new Set(sitesFor(me, 'view')), [me, db.sites]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardIds = useMemo(() => new Set(sitesFor(me, 'workers')), [me, db.sites]); // eslint-disable-line react-hooks/exhaustive-deps
  const canAdd = cardIds.size > 0 && sitesListFor(me, 'workers').some((s) => s.active);
  const canCards = cardIds.size > 0;
  const canExport = has(me, 'export');

  const base = db.workers.filter((w) => viewIds.has(w.siteId) && (site === 'all' || w.siteId === site));
  const counts = { active: base.filter((w) => w.status === 'active').length, left: base.filter((w) => w.status === 'left').length };
  const ql = q.trim().toLowerCase();
  const list = base.filter((w) => (st === 'all' || w.status === st) && (!ql
    || w.name.toLowerCase().includes(ql) || w.code.toLowerCase().includes(ql) || w.trade.toLowerCase().includes(ql)
    || (w.phone ?? '').replace(/\s/g, '').includes(ql.replace(/\s/g, '')) || (w.idNumber ?? '').toLowerCase().includes(ql)));
  const selectable = list.filter((w) => w.status === 'active' && cardIds.has(w.siteId));
  const allSel = selectable.length > 0 && selectable.every((w) => sel.has(w.id));

  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSel(allSel ? new Set() : new Set(selectable.map((w) => w.id)));
  const printCards = () => {
    const ids = sel.size ? [...sel] : selectable.map((w) => w.id);
    if (!ids.length) { toast(t('nothing_to_print'), { bad: true }); return; }
    nav(`/cards?ids=${ids.join(',')}`);
  };
  const add = () => openModal(<WorkerForm onDone={(w) => {
    toast(t('worker_added', { name: w.name, code: w.code }), { action: { label: t('print_card'), fn: () => nav(`/cards?ids=${w.id}`) } });
    nav(`/workers/${w.id}`);
  }} />);

  function exportList(kind: 'xlsx' | 'csv') {
    const rows: Cell[][] = [[t('employee_no'), t('full_name'), t('trade'), t('site'), t('phone'), t('id_number'), t('joined_on'), t('status'), t('left_on'), t('note')]];
    for (const w of list) rows.push([w.code, w.name, w.trade, siteName(w.siteId, db.siteMap), w.phone, w.idNumber, w.joinedOn, w.status === 'active' ? t('active') : t('left'), w.leftOn, w.note]);
    const name = `workers-${today()}`;
    if (kind === 'csv') downloadCSV(`${name}.csv`, rows); else void downloadXLSX(`${name}.xlsx`, t('nav_workers'), rows);
  }

  return (
    <>
      <PageHead title={t('nav_workers')} sub={`${t('active_workers_n', { n: num(counts.active) })} · ${t('sites_n', { n: site === 'all' ? sites.length : 1 })}`}>
        {canExport && list.length > 0 && <>
          <button className="btn ghost sm" onClick={() => exportList('xlsx')}><Icon name="download" />Excel</button>
          <button className="btn ghost sm hide-s" onClick={() => exportList('csv')}>CSV</button>
        </>}
        {canCards && <button className="btn ghost sm" onClick={printCards}><Icon name="print" />{sel.size ? t('print_n_cards', { n: sel.size }) : t('print_cards')}</button>}
        {canAdd && <button className="btn sm" onClick={add}><Icon name="plus" />{t('add_worker')}</button>}
      </PageHead>

      <div className="card">
        <div className="card-h">
          <div className="toolbar">
            <Tabs value={st} onChange={(v) => { setSt(v); setShown(PAGE); }} label={t('status')} options={[['active', `${t('active')} ${counts.active}`], ['left', `${t('left')} ${counts.left}`], ['all', t('all')]]} />
            {sites.length > 1 && <SiteSelect value={site} onChange={setSite} sites={sites} all />}
          </div>
          <label className="srch"><Icon name="search" /><input type="search" placeholder={t('search_workers_full')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} aria-label={t('search_workers')} /></label>
        </div>

        {list.length === 0 ? (
          base.length === 0
            ? <Empty title={t('no_workers_title')}>{canAdd ? t('no_workers_add') : t('no_workers_view')}{canAdd && <div style={{ marginTop: 12 }}><button className="btn sm" onClick={add}><Icon name="plus" />{t('add_worker')}</button></div>}</Empty>
            : <Empty title={t('nothing_matches')} />
        ) : (
          <div className="table-wrap flat">
            <table className="wtable">
              <thead>
                <tr>
                  {canCards && <th className="ck"><input type="checkbox" checked={allSel} onChange={toggleAll} aria-label={t('select_all')} disabled={!selectable.length} /></th>}
                  <th>{t('worker')}</th><th className="hide-m">{t('trade')}</th><th className="hide-m">{t('site')}</th><th className="hide-m">{t('phone')}</th><th className="hide-m">{t('joined_on')}</th><th>{t('status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, shown).map((w) => {
                  const canSel = w.status === 'active' && cardIds.has(w.siteId);
                  return (
                    <tr key={w.id} className="clickable" onClick={() => nav(`/workers/${w.id}`)}>
                      {canCards && <td className="ck" onClick={(e) => e.stopPropagation()}>{canSel && <input type="checkbox" checked={sel.has(w.id)} onChange={() => toggle(w.id)} aria-label={t('select_name', { name: w.name })} />}</td>}
                      <td><div className="wcell"><WorkerPhoto w={w} size={36} /><div style={{ minWidth: 0 }}><b>{w.name}</b><small className="num" dir="ltr">{w.code}</small><small className="show-m">{[w.trade, siteName(w.siteId, db.siteMap)].filter(Boolean).join(' · ')}</small></div></div></td>
                      <td className="hide-m">{w.trade || '—'}</td>
                      <td className="hide-m nowrap">{siteName(w.siteId, db.siteMap)}</td>
                      <td className="hide-m num" dir="ltr">{w.phone || '—'}</td>
                      <td className="hide-m nowrap">{w.joinedOn ? fmtDayMonthYear(w.joinedOn) : '—'}</td>
                      <td>{w.status === 'active' ? <Pill tone="ok" icon="✓">{t('active')}</Pill> : <Pill tone="neu" icon="–">{t('left')}</Pill>}{!w.photoPath && w.status === 'active' && <span className="chip hide-m">{t('no_photo')}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.length > shown && <button className="btn ghost morebtn" onClick={() => setShown(shown + PAGE)}>{t('show_more', { n: list.length - shown })}</button>}
      </div>
    </>
  );
}
