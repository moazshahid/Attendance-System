// Printable worker ID cards with QR codes. Two layouts:
//   - A4 sheet: 10 cards per page (cut out and laminate, or put in a card holder)
//   - Card printer: one card per page, standard ID-card size 85.6 × 54 mm (CR80)
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Empty, Loading, PageHead, SiteSelect, Tabs, errText } from '../components/ui';
import { fetchTokens } from '../data/api';
import { db, useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { sitesFor, sitesListFor } from '../lib/access';
import { qrPath, qrText } from '../lib/badges';
import { photoUrls } from '../lib/photos';
import type { Worker } from '../lib/types';

type Layout = 'sheet' | 'card';
const LAYOUT_KEY = 'att-card-layout';

export default function Cards() {
  useDb(); useLang();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const allowed = useMemo(() => new Set(sitesFor(me, 'workers')), [me, db.sites]); // eslint-disable-line react-hooks/exhaustive-deps
  const sites = sitesListFor(me, 'workers');
  const ids = (params.get('ids') ?? '').split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const siteParam = params.get('site') ?? '';
  const [layout, setLayoutState] = useState<Layout>(() => (localStorage.getItem(LAYOUT_KEY) === 'card' ? 'card' : 'sheet'));
  const setLayout = (l: Layout) => { setLayoutState(l); localStorage.setItem(LAYOUT_KEY, l); };

  const workers: Worker[] = (ids.length
    ? ids.map((id) => db.workerMap[id]).filter(Boolean)
    : siteParam ? db.workers.filter((w) => w.siteId === siteParam) : []
  ).filter((w) => w.status === 'active' && allowed.has(w.siteId));

  const [tokens, setTokens] = useState<Record<number, string> | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const key = workers.map((w) => w.id + ':' + (w.photoPath ?? '')).join(',');

  useEffect(() => {
    if (!workers.length) { setTokens({}); return; }
    let live = true;
    setTokens(null);
    Promise.all([fetchTokens(workers.map((w) => w.id)), photoUrls(workers.map((w) => w.photoPath).filter((p): p is string => !!p))])
      .then(([tk, ph]) => { if (live) { setTokens(tk); setPhotos(ph); setErr(''); } })
      .catch((e) => { if (live) { setErr(errText(e)); setTokens({}); } });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Page size for printing depends on the layout.
  useEffect(() => {
    const el = document.createElement('style');
    el.textContent = layout === 'card'
      ? '@page{size:85.6mm 54mm;margin:0}'
      : '@page{size:A4 portrait;margin:8mm 10mm}';
    document.head.appendChild(el);
    document.body.classList.add('printing-cards');
    return () => { el.remove(); document.body.classList.remove('printing-cards'); };
  }, [layout]);

  const noPhoto = workers.filter((w) => !w.photoPath).length;
  const ready = tokens != null;
  const missingToken = ready ? workers.filter((w) => !tokens![w.id]).length : 0;

  return (
    <>
      <div className="noprint">
        <PageHead title={t('nav_cards')} back={<Link className="backlink" to="/workers"><Icon name="back" className="flip-i" />{t('nav_workers')}</Link>}
          sub={workers.length ? t('n_cards', { n: workers.length }) : t('choose_workers_cards')}>
          {workers.length > 0 && <button className="btn" onClick={() => window.print()} disabled={!ready}><Icon name="print" />{t('print')}</button>}
        </PageHead>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row between">
            <Tabs value={layout} onChange={setLayout} label={t('card_layout')} options={[['sheet', t('layout_sheet')], ['card', t('layout_card')]]} />
            {!ids.length && sites.length > 0 && (
              <SiteSelect value={siteParam} onChange={(v) => setParams({ site: v })} sites={sites} />
            )}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>{layout === 'sheet' ? t('layout_sheet_hint') : t('layout_card_hint')}</p>
          {noPhoto > 0 && <div className="note warn" style={{ marginTop: 10 }}>{t('n_without_photo', { n: noPhoto })}</div>}
          {missingToken > 0 && <div className="note bad" style={{ marginTop: 10 }}>{t('n_without_token', { n: missingToken })}</div>}
          {err && <div className="note bad" style={{ marginTop: 10 }}>{err}</div>}
        </div>
      </div>

      {!workers.length ? (
        <Empty card title={t('no_cards_title')}>{t('no_cards_body')}</Empty>
      ) : !ready ? <Loading /> : (
        <div className={`cards-${layout}`}>
          {workers.filter((w) => tokens![w.id]).map((w) => <IdCard key={w.id} w={w} token={tokens![w.id]} photo={w.photoPath ? photos[w.photoPath] : undefined} />)}
        </div>
      )}
    </>
  );
}

function IdCard({ w, token, photo }: { w: Worker; token: string; photo?: string }) {
  const qr = qrPath(qrText(token));
  const s = db.settings;
  return (
    <div className="idc" dir="ltr">
      <div className="idc-head">
        <span className="idc-co">{s.companyName}</span>
        {s.companyNameAr && <span className="idc-co ar" lang="ar" dir="rtl">{s.companyNameAr}</span>}
      </div>
      <div className="idc-body">
        <div className="idc-photo">{photo ? <img src={photo} alt="" /> : <span>{t('photo')}</span>}</div>
        <div className="idc-info">
          <div className="idc-name">{w.name}</div>
          {w.trade && <div className="idc-trade">{w.trade}</div>}
          <div className="idc-site">{db.siteMap[w.siteId]?.name ?? ''}</div>
          <div className="idc-code">{w.code}</div>
        </div>
        <div className="idc-qr">
          {qr && <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR ${w.code}`}><rect width={qr.size} height={qr.size} fill="#fff" /><path d={qr.d} fill="#000" /></svg>}
        </div>
      </div>
      <div className="idc-foot"><span>Scan at the gate · IN &amp; OUT</span><span lang="ar" dir="rtl">امسح البطاقة عند الدخول والخروج</span></div>
    </div>
  );
}
