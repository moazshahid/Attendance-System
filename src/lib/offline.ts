// Offline support for the gate phone.
//   - Every scan is saved on the phone first (IndexedDB), then sent. If there is no internet
//     it stays on the phone and is sent later; the server saves each scan once (by its id).
//   - The workers of the guard's sites, their card tokens and photos are kept on the phone,
//     so the guard still sees the name and face while offline.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { addDays } from './format';
import { dateAt, today } from './clock';

const DB_NAME = 'attendance-offline';
const VERSION = 1;

export interface QueuedScan {
  id: string; userId: string; siteId: string; code: string; method: 'qr' | 'number';
  deviceAt: string; createdAt: number; tries: number; failed?: string;
}
export interface RosterWorker {
  id: number; code: string; name: string; trade: string; siteId: string;
  photoPath: string | null; status: 'active' | 'left'; token: string | null;
}
export interface Roster { key: string; siteId: string; userId: string; fetchedAt: number; workers: RosterWorker[] }
export interface ScanResult {
  id: string; action: 'in' | 'out' | 'back_in' | 'duplicate' | 'unknown' | 'replaced' | 'left';
  at: string; offline: boolean; other_site: boolean;
  worker: { id: number; code: string; name: string; trade: string; site_id: string; photo_path: string | null } | null;
  check_in: string | null; check_out: string | null;
}

let dbp: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((ok, bad) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('queue')) d.createObjectStore('queue', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('roster')) d.createObjectStore('roster', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'path' });
      if (!d.objectStoreNames.contains('done')) d.createObjectStore('done', { keyPath: 'id' });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { dbp = null; bad(req.error); };
  });
  return dbp;
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await openDb();
  return new Promise((ok, bad) => {
    const tr = d.transaction(store, mode);
    const req = fn(tr.objectStore(store));
    tr.oncomplete = () => ok(req.result);
    tr.onerror = () => bad(tr.error);
    tr.onabort = () => bad(tr.error);
  });
}

// ---------- the queue of scans waiting to be sent ----------
const queueListeners = new Set<() => void>();
const queueChanged = () => queueListeners.forEach((f) => f());
/** Called whenever a scan is added to or removed from the queue. */
export function onQueueChange(f: () => void) { queueListeners.add(f); return () => { queueListeners.delete(f); }; }

export const queueAdd = (q: QueuedScan) => run('queue', 'readwrite', (s) => s.put(q)).finally(queueChanged);
export const queueRemove = (id: string) => run('queue', 'readwrite', (s) => s.delete(id)).finally(queueChanged);
export const queueAll = () => run<QueuedScan[]>('queue', 'readonly', (s) => s.getAll() as IDBRequest<QueuedScan[]>);
export async function queueCount(userId: string): Promise<{ waiting: number; failed: number }> {
  const all = await queueAll().catch(() => [] as QueuedScan[]);
  const mine = all.filter((q) => q.userId === userId);
  return { waiting: mine.filter((q) => !q.failed).length, failed: mine.filter((q) => q.failed).length };
}

// Results already confirmed by the server (kept for the phone's own "today" list).
interface Done { id: string; userId: string; day: string; result: ScanResult }
export const doneAdd = (d: Done) => run('done', 'readwrite', (s) => s.put(d));
export async function doneToday(userId: string): Promise<ScanResult[]> {
  const all = await run<Done[]>('done', 'readonly', (s) => s.getAll() as IDBRequest<Done[]>).catch(() => [] as Done[]);
  const T = today(), Y = addDays(T, -1);
  // Forget anything older than yesterday.
  const old = all.filter((x) => x.day < Y);
  if (old.length) for (const o of old) await run('done', 'readwrite', (s) => s.delete(o.id)).catch(() => undefined);
  return all.filter((x) => x.userId === userId && x.day === T).map((x) => x.result).sort((a, b) => b.at.localeCompare(a.at));
}

// ---------- the guard's workers, kept on the phone ----------
export const rosterKey = (userId: string, siteId: string) => `${userId}|${siteId}`;
export const rosterGet = (userId: string, siteId: string) => run<Roster | undefined>('roster', 'readonly', (s) => s.get(rosterKey(userId, siteId)) as IDBRequest<Roster | undefined>);
const rosterPut = (r: Roster) => run('roster', 'readwrite', (s) => s.put(r));
export const photoGet = (path: string) => run<{ path: string; blob: Blob } | undefined>('photos', 'readonly', (s) => s.get(path) as IDBRequest<{ path: string; blob: Blob } | undefined>);
const photoPut = (path: string, blob: Blob) => run('photos', 'readwrite', (s) => s.put({ path, blob }));

/** Download the site's workers, card tokens and photos to the phone. */
export async function refreshRoster(userId: string, siteId: string): Promise<Roster | null> {
  if (!supabase) return null;
  const ws: RosterWorker[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('workers').select('id, code, name, trade, site_id, photo_path, status')
      .eq('site_id', siteId).order('id').range(from, from + 999);
    if (error) throw error;
    for (const r of data ?? []) ws.push({ id: Number(r.id), code: r.code, name: r.name, trade: r.trade ?? '', siteId: r.site_id, photoPath: r.photo_path, status: r.status, token: null });
    if ((data ?? []).length < 1000) break;
  }
  const byId = new Map(ws.map((w) => [w.id, w]));
  const ids = ws.map((w) => w.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from('badge_tokens').select('worker_id, token').eq('active', true).in('worker_id', ids.slice(i, i + 200));
    if (error) throw error;
    for (const r of data ?? []) { const w = byId.get(Number(r.worker_id)); if (w) w.token = r.token; }
  }
  const roster: Roster = { key: rosterKey(userId, siteId), siteId, userId, fetchedAt: Date.now(), workers: ws };
  await rosterPut(roster);
  void cachePhotos(ws.filter((w) => w.status === 'active' && w.photoPath).map((w) => w.photoPath!));
  return roster;
}

let photoJob: Promise<void> | null = null;
async function cachePhotos(paths: string[]) {
  if (photoJob || !supabase) return;
  photoJob = (async () => {
    const todo: string[] = [];
    for (const p of paths) if (!(await photoGet(p).catch(() => undefined))) todo.push(p);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const p = todo[i++];
        const { data } = await supabase!.storage.from('worker-photos').download(p);
        if (data) await photoPut(p, data).catch(() => undefined);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  })().catch(() => undefined).finally(() => { photoJob = null; });
  await photoJob;
}

// ---------- sending ----------
export type SendOutcome = { ok: true; result: ScanResult } | { ok: false; reason: 'offline' | 'signed_out' | 'refused'; message?: string };

const isNetwork = (m: string) => /Failed to fetch|NetworkError|fetch failed|Load failed|network/i.test(m);
const isAuth = (m: string, code?: string) => code === 'PGRST301' || code === 'PGRST303' || /JWT|jwt|not authenticated|401/.test(m);

export async function sendScan(q: QueuedScan): Promise<SendOutcome> {
  if (!supabase) return { ok: false, reason: 'offline' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
  try {
    const { data, error } = await supabase.rpc('record_scan', {
      p_id: q.id, p_site: q.siteId, p_code: q.code, p_method: q.method, p_device_at: q.deviceAt,
    });
    if (error) {
      if (isNetwork(error.message)) return { ok: false, reason: 'offline' };
      if (isAuth(error.message, error.code)) return { ok: false, reason: 'signed_out' };
      return { ok: false, reason: 'refused', message: error.message };
    }
    return { ok: true, result: data as ScanResult };
  } catch (e) {
    const m = (e as Error)?.message ?? '';
    return { ok: false, reason: isNetwork(m) || !m ? 'offline' : 'refused', message: m };
  }
}

/** What happened to each scan the last time it was sent (read by submitScan). */
const outcomes = new Map<string, SendOutcome>();

let syncing: Promise<number> | null = null;
/** Send every waiting scan of this user, oldest first, so check-in always goes before
 *  check-out. Scans added while it runs are sent in the same run. Returns how many were sent. */
export function syncQueue(userId: string): Promise<number> {
  if (syncing) return syncing;
  syncing = (async () => {
    let sent = 0;
    const tried = new Set<string>();
    for (;;) {
      const items = (await queueAll()).filter((q) => q.userId === userId && !q.failed && !tried.has(q.id))
        .sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
      if (!items.length) break;
      let stop = false;
      for (const q of items) {
        tried.add(q.id);
        const out = await sendScan(q);
        outcomes.set(q.id, out);
        if (out.ok) {
          await queueRemove(q.id);
          await doneAdd({ id: q.id, userId, day: dateAt(new Date(out.result.at).getTime()), result: out.result }).catch(() => undefined);
          sent++;
        } else if (out.reason === 'refused') {
          await queueAdd({ ...q, tries: q.tries + 1, failed: out.message ?? 'refused' });
        } else { stop = true; break; }  // offline or signed out: try again later
      }
      if (stop) break;
    }
    return sent;
  })().finally(() => { syncing = null; });
  return syncing;
}

/** Save a new scan on the phone and send it (after any older ones). Resolves with what the
 *  server said, or 'offline' if it could not be sent; the scan then waits on the phone. */
export async function submitScan(q: QueuedScan): Promise<SendOutcome> {
  await queueAdd(q);
  for (let i = 0; i < 2; i++) {
    await syncQueue(q.userId).catch(() => 0);
    const out = outcomes.get(q.id);
    if (out) { outcomes.delete(q.id); return out; }
    // A run that started before this scan was saved: run once more.
  }
  return { ok: false, reason: 'offline' };
}

/** Scans the server refused (kept so nothing is lost silently). */
export async function failedScans(userId: string): Promise<QueuedScan[]> {
  return (await queueAll().catch(() => [] as QueuedScan[])).filter((q) => q.userId === userId && q.failed);
}
/** Scans still waiting to be sent. */
export async function waitingScans(userId: string): Promise<QueuedScan[]> {
  return (await queueAll().catch(() => [] as QueuedScan[])).filter((q) => q.userId === userId && !q.failed);
}

/** A random id for a scan (works on http too, where crypto.randomUUID is missing). */
export function newScanId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** While the app is open: send waiting scans every 20 seconds, when the internet comes back,
 *  and when the phone screen is turned on again. Returns a function that stops it. */
export function startAutoSync(userId: string): () => void {
  const tick = () => { if (navigator.onLine !== false && !document.hidden) void syncQueue(userId).catch(() => undefined); };
  const id = window.setInterval(tick, 20_000);
  window.addEventListener('online', tick);
  document.addEventListener('visibilitychange', tick);
  tick();
  return () => {
    window.clearInterval(id);
    window.removeEventListener('online', tick);
    document.removeEventListener('visibilitychange', tick);
  };
}

/** Scans on this phone not yet saved on the server, kept up to date. */
export function usePending(userId: string | null | undefined) {
  const [n, setN] = useState({ waiting: 0, failed: 0 });
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const load = () => { void queueCount(userId).then((c) => { if (live) setN(c); }); };
    load();
    const off = onQueueChange(load);
    return () => { live = false; off(); };
  }, [userId]);
  return n;
}

/** Whether the browser thinks it is online, kept up to date. */
export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}
