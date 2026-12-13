// Scan photos: the camera frame captured at each badge scan (or a placeholder in the demo).
import { db } from '../data/store';
import { fmtDate, fmtShort, fmtT } from '../lib/format';
import type { Employee, Scan } from '../lib/types';
import { useUI } from './Overlay';

const hue = (id: number) => (id * 47) % 360;

export function Placeholder({ emp, size, label }: { emp: Employee | null | undefined; size: number; label?: boolean }) {
  const h = emp ? hue(emp.id) : 210;
  return (
    <span className="ph" style={{ width: size, height: size }} title={label ? 'Simulated photo' : ''}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" fill={`hsl(${h} 35% 30%)`} />
        <circle cx="32" cy="25" r="11" fill={`hsl(${h} 30% 72%)`} />
        <path d="M9 64c2-17 12-25 23-25s21 8 23 25z" fill={`hsl(${h} 30% 72%)`} />
      </svg>
    </span>
  );
}

export function Photo({ s, size }: { s: Scan; size: number }) {
  const emp = s.emp != null ? db.EMPMAP[s.emp] : null;
  return s.photo ? <img className="phimg" src={s.photo} alt="Photo captured at the scan" style={{ width: size, height: size }} /> : <Placeholder emp={emp} size={size} label />;
}

export function PhotoModal({ scans, title }: { scans: Scan[]; title: string }) {
  const { closeModal } = useUI();
  return (
    <>
      <h2>{title}</h2>
      <div className="grid g2" style={{ gap: 12 }}>
        {scans.map((s) => (
          <div key={s.id} className="hcard" style={{ alignItems: 'center', textAlign: 'center' }}>
            <Photo s={s} size={200} />
            <div className="small"><b>{s.kind === 'in' ? 'Check in' : 'Check out'}</b> · {fmtT(s.t)}</div>
            <div className="small muted">{fmtDate(s.date)}<br />Scanned by {s.byName}{s.sim && <><br />Simulated photo (demo)</>}</div>
            {s.flag && <span className="chip bad">Photo to review</span>}
          </div>
        ))}
      </div>
      <button className="btn" onClick={closeModal}>Close</button>
    </>
  );
}

export function ScanPhotos({ empId, date }: { empId: number; date: string }) {
  const scans = db.SCANS.filter((s) => s.emp === empId && s.date === date && s.result === 'ok').sort((a, b) => a.t - b.t);
  return <PhotoModal scans={scans} title={`${db.EMPMAP[empId]?.name ?? ''} · ${fmtShort(date)}`} />;
}
