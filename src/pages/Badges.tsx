import { useAuth } from '../auth/AuthProvider';
import { Confirm, useUI } from '../components/Overlay';
import { Placeholder } from '../components/ScanPhotos';
import { Denied, Empty, Field, PageHead } from '../components/ui';
import { reissueBadge } from '../data/api';
import { db, useDb } from '../data/store';
import { useRefresh, vs } from '../data/viewState';
import { scope, visibleOffices } from '../lib/access';
import { badgeToken, qrPath } from '../lib/badges';
import type { Employee } from '../lib/types';

function QR({ text }: { text: string }) {
  const q = qrPath(text);
  if (!q) return <div className="small">QR not available</div>;
  return (
    <svg viewBox={`0 0 ${q.size} ${q.size}`} shapeRendering="crispEdges" role="img" aria-label="QR code">
      <rect width="100%" height="100%" fill="#fff" /><path d={q.d} fill="#000" />
    </svg>
  );
}

function BadgeCard({ e, onReplace }: { e: Employee; onReplace: () => void }) {
  return (
    <div className="bcard">
      <div className="bhead"><span>NEC Attendance</span><span>{db.OFFMAP[e.officeId]?.name}</span></div>
      <Placeholder emp={e} size={92} />
      <div className="bname">{e.name}</div>
      <div className="btitle">{e.title}</div>
      <div className="bqr"><QR text={badgeToken(e)} /></div>
      <div className="bcode num">{e.code}{e.badgeVer > 1 ? ' · v' + e.badgeVer : ''}</div>
      <div className="bfoot">Scan at the gate</div>
      <div className="noprint" style={{ marginTop: 8 }}><button className="btn ghost sm" onClick={onReplace}>Replace badge</button></div>
    </div>
  );
}

export default function Badges() {
  useDb();
  const refresh = useRefresh();
  const { me } = useAuth();
  const { openModal, closeModal, toast } = useUI();
  if (!me || !['owner', 'hr', 'manager'].includes(me.role)) return <Denied />;
  const b = vs.badges, q = b.q.trim().toLowerCase();
  const rows = scope(me).filter((e) => (b.office === 'all' || e.officeId === b.office) && (!q || (e.name + ' ' + e.code + ' ' + e.title).toLowerCase().includes(q)));

  const replace = (e: Employee) => openModal(
    <Confirm label="Replace badge" text={<>Print a new badge for <b>{e.name}</b>? The current badge stops working at once.</>}
      onYes={async () => {
        closeModal();
        try { await reissueBadge(e.id); toast(`New badge for ${e.name}. The old badge stopped working.`); }
        catch (x) { toast((x as Error).message, { bad: true }); }
      }} />,
  );
  const print = () => {
    b.shown = 1e9;
    refresh();
    window.setTimeout(() => { try { window.print(); } catch { toast('Printing is blocked here.', { bad: true }); } }, 350);
  };

  return (
    <>
      <div className="noprint">
        <PageHead title="Badges" sub="Each worker gets a printed QR badge. Workers do nothing except wear it.">
          <button className="btn" onClick={print}>Print {rows.length} badge{rows.length === 1 ? '' : 's'}</button>
        </PageHead>
      </div>
      <div className="card stack noprint" style={{ marginBottom: 14 }}>
        <div className="fl">
          <Field label="Search" style={{ flex: '2 1 220px' }}>
            <input type="search" placeholder="Name, number or job title" value={b.q} onChange={(e) => { b.q = e.target.value; b.shown = 12; refresh(); }} />
          </Field>
          <Field label="Office">
            <select value={b.office} onChange={(e) => { b.office = e.target.value; b.shown = 12; refresh(); }}>
              <option value="all">All offices</option>{visibleOffices(me).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="note">Print on laminated card or a helmet sticker. If a badge is lost, tap Replace badge: the old QR code stops working at once, so a found or borrowed badge cannot be used. The photo area is a placeholder; the real badge would carry the worker's photo.</div>
      </div>
      {rows.length ? (
        <>
          <div className="bgrid">{rows.slice(0, b.shown).map((e) => <BadgeCard key={e.id} e={e} onReplace={() => replace(e)} />)}</div>
          {rows.length > b.shown && <div className="noprint" style={{ marginTop: 12 }}><button className="btn alt sm" onClick={() => { b.shown += 12; refresh(); }}>Show more ({rows.length - b.shown} left)</button></div>}
        </>
      ) : <Empty card title="No badges match">Try a different name or office.</Empty>}
    </>
  );
}
