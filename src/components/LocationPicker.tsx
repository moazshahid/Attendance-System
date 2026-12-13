// Real GPS or a simulated position (demo), used for check-in and the badge scanner.
import { useEffect } from 'react';
import { fmtDist, haversine } from '../lib/format';
import type { Loc, Office } from '../lib/types';
import { Field, OptionChip } from './ui';

export const SIMS: Record<string, [string, number]> = { in: ['At the office', 25], edge: ['Just outside the gate', 210], far: ['Away from the office', 1400] };
export type Gps = { state: 'idle' | 'checking' | 'ok' | 'none'; lat?: number; lng?: number; acc?: number; msg?: string };
export interface LocChoice { src: 'gps' | 'sim'; sim: string; gps: Gps }

export function resolveLoc(c: LocChoice, o: Office): Loc {
  if (c.src === 'gps' && c.gps.state === 'ok') return { src: 'gps', lat: c.gps.lat, lng: c.gps.lng, dist: haversine(c.gps.lat!, c.gps.lng!, o.lat, o.lng) };
  const d = SIMS[c.sim][1];
  return { src: 'sim', dist: d, lat: o.lat + d / 111320, lng: o.lng };
}

export function requestGps(set: (g: Gps) => void) {
  set({ state: 'checking' });
  if (!navigator.geolocation) { set({ state: 'none', msg: 'This browser does not offer GPS.' }); return; }
  try {
    navigator.geolocation.getCurrentPosition(
      (p) => set({ state: 'ok', lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      (e) => set({ state: 'none', msg: e && e.code === 1 ? 'Location permission is blocked for this page.' : 'GPS could not get a position.' }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  } catch { set({ state: 'none', msg: 'GPS is not available here.' }); }
}

export function LocationPicker({ office: o, value: c, onChange, autoGps }: { office: Office; value: LocChoice; onChange: (c: LocChoice) => void; autoGps?: boolean }) {
  useEffect(() => {
    if (!autoGps) return;
    let alive = true;
    requestGps((g) => { if (alive) onChange({ ...c, gps: g, src: g.state === 'ok' ? 'gps' : c.src }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const g = c.gps;
  const gtxt = g.state === 'checking' ? 'Checking GPS…'
    : g.state === 'ok' ? `GPS found${g.acc ? ` (accuracy ${g.acc} m)` : ''}. You are ${fmtDist(haversine(g.lat!, g.lng!, o.lat, o.lng))} from ${o.name}.`
      : g.state === 'none' ? `GPS is not available. ${g.msg ?? ''} Use "Simulate location" below for this demo.`
        : 'Tap "Try GPS" to use this device\'s real location.';
  return (
    <>
      <div className={`note ${g.state === 'ok' ? 'ok' : g.state === 'none' ? 'warn' : ''}`}>{gtxt}</div>
      {!autoGps && <button className="btn alt sm" style={{ alignSelf: 'flex-start' }} onClick={() => requestGps((gg) => onChange({ ...c, gps: gg, src: gg.state === 'ok' ? 'gps' : c.src }))}>Try GPS</button>}
      <OptionChip type="radio" name="locsrc" checked={c.src === 'gps'} disabled={g.state !== 'ok'} onChange={() => onChange({ ...c, src: 'gps' })}>Use my real GPS location</OptionChip>
      <OptionChip type="radio" name="locsrc" checked={c.src === 'sim'} onChange={() => onChange({ ...c, src: 'sim' })}>Simulate location <b style={{ color: 'var(--warn)' }}>(demo only)</b></OptionChip>
      {c.src === 'sim' && (
        <Field label="Pretend I am">
          <select value={c.sim} onChange={(e) => onChange({ ...c, sim: e.target.value })}>
            {Object.entries(SIMS).map(([k, v]) => <option key={k} value={k}>{v[0]} (about {fmtDist(v[1])})</option>)}
          </select>
        </Field>
      )}
    </>
  );
}
