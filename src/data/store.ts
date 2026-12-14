// In-memory copy of what the signed-in person may see. Row Level Security decides what
// arrives from Supabase; src/data/api.ts loads and saves it.
import { useSyncExternalStore } from 'react';
import type { Att, Holiday, PersonStatus, Profile, Rate, Rules, Settings, Site, Worker } from '../lib/types';

export const DEFAULT_RULES: Rules = {
  shiftStart: 480, lateAfter: 495, normalMin: 480, breakMin: 60, autoBreakAfter: 300,
  halfBelow: 240, otBlock: 30, rateWork: 1.5, rateOff: 2,
  workDays: [false, true, true, true, true, true, true],
};

export const db = {
  settings: {
    companyName: 'NEC', companyNameAr: '', codePrefix: 'NEC', timezone: 'Asia/Dubai', dupMinutes: 2,
    rules: structuredClone(DEFAULT_RULES),
  } as Settings,
  sites: [] as Site[],
  siteMap: {} as Record<string, Site>,
  workers: [] as Worker[],
  workerMap: {} as Record<number, Worker>,
  holidays: [] as Holiday[],
  people: [] as Profile[],
  /** Pay per hour, by worker id (Owner and admins only). */
  rates: {} as Record<number, Rate>,
  /** Employees who have a reception PIN (Owner and admins only). */
  pins: new Set<number>(),
  peopleStatus: {} as Record<string, PersonStatus>,
  me: null as Profile | null,
  /** Attendance by month ('YYYY-MM'), each keyed 'workerId|date'. */
  months: new Map<string, Map<string, Att>>(),
  /** Today and yesterday, refreshed often for the Today page. */
  recent: new Map<string, Att>(),
  recentAt: 0,
  loaded: false,
  /** Opened from the copy on this device because there was no internet. */
  offline: false,
};

let version = 0;
const listeners = new Set<() => void>();

/** Call after any change: re-renders everything that uses useDb(). */
export function bump() {
  version++;
  listeners.forEach((l) => l());
}

export function useDb() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
}

export function setSites(list: Site[]) {
  db.sites = list.slice().sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  db.siteMap = Object.fromEntries(db.sites.map((s) => [s.id, s]));
}
export function setWorkers(list: Worker[]) {
  db.workers = list.slice().sort((a, b) => a.name.localeCompare(b.name));
  db.workerMap = Object.fromEntries(db.workers.map((w) => [w.id, w]));
}
export function upsertWorker(w: Worker) {
  const i = db.workers.findIndex((x) => x.id === w.id);
  if (i >= 0) db.workers[i] = w; else db.workers.push(w);
  setWorkers(db.workers);
}

/** Put attendance rows into the month cache and today's cache. */
export function putAtt(rows: Att[]) {
  for (const r of rows) {
    const ym = r.d.slice(0, 7);
    let m = db.months.get(ym);
    if (!m) { m = new Map(); db.months.set(ym, m); }
    m.set(r.w + '|' + r.d, r);
  }
}
export function dropAtt(w: number, d: string) {
  db.months.get(d.slice(0, 7))?.delete(w + '|' + d);
  db.recent.delete(w + '|' + d);
}
export function getAtt(w: number, d: string): Att | undefined {
  return db.recent.get(w + '|' + d) ?? db.months.get(d.slice(0, 7))?.get(w + '|' + d);
}

export function resetStore() {
  db.sites = []; db.siteMap = {}; db.workers = []; db.workerMap = {}; db.holidays = [];
  db.people = []; db.peopleStatus = {}; db.rates = {}; db.pins = new Set(); db.me = null; db.months = new Map(); db.recent = new Map();
  db.recentAt = 0; db.loaded = false; db.offline = false;
  bump();
}
