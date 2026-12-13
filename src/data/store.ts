// In-memory copy of everything the signed-in person is allowed to see.
// Loaded from Supabase (Row Level Security decides what arrives), recalculated
// locally, and written back through src/data/api.ts.
import { useSyncExternalStore } from 'react';
import type { Approval, AttRecord, DayCalc, Employee, Holiday, Office, Profile, Rules, Scan, Sheet, SignOff } from '../lib/types';

export const DEFAULT_S: Rules = {
  shiftStart: 480, shiftEnd: 1140, lateAfter: 495, breakStart: 780, breakEnd: 840, autoBreakAfter: 300,
  normalMin: 480, otBlock: 30, otApproveAbove: 180, halfBelow: 240, rateWork: 1.5, rateOff: 2,
  workDays: [false, true, true, true, true, true, true],
};

export const db = {
  S: structuredClone(DEFAULT_S) as Rules,
  tz: 'Asia/Dubai',
  OFFICES: [] as Office[],
  OFFMAP: {} as Record<string, Office>,
  HOLIDAYS: [] as Holiday[],
  EMPS: [] as Employee[],
  EMPMAP: {} as Record<number, Employee>,
  USERS: [] as Profile[],
  REC: new Map<string, AttRecord>(),
  APPROVALS: [] as Approval[],
  OTMAP: new Map<string, Approval>(),
  SIGN: {} as Record<string, SignOff>,
  SCANS: [] as Scan[],
  me: null as Profile | null,
  loaded: false,
};

export const CACHE = new Map<string, DayCalc>();
export const MCACHE = new Map<string, Sheet>();

let version = 0;
const listeners = new Set<() => void>();

/** Call after any data change: clears calculation caches and re-renders subscribers. */
export function bump() {
  CACHE.clear();
  MCACHE.clear();
  version++;
  listeners.forEach((l) => l());
}

export function setOffices(list: Office[]) {
  db.OFFICES = list.slice().sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
  db.OFFMAP = {};
  db.OFFICES.forEach((o) => (db.OFFMAP[o.id] = o));
}
export function setEmployees(list: Employee[]) {
  db.EMPS = list.slice().sort((a, b) => a.id - b.id);
  db.EMPMAP = {};
  db.EMPS.forEach((e) => (db.EMPMAP[e.id] = e));
}
export function setApprovals(list: Approval[]) {
  db.APPROVALS = list;
  db.OTMAP = new Map();
  for (const a of list) if (a.type === 'ot') db.OTMAP.set(a.emp + '|' + a.date, a);
}

export function resetStore() {
  db.S = structuredClone(DEFAULT_S);
  db.OFFICES = []; db.OFFMAP = {}; db.HOLIDAYS = []; db.EMPS = []; db.EMPMAP = {}; db.USERS = [];
  db.REC = new Map(); db.APPROVALS = []; db.OTMAP = new Map(); db.SIGN = {}; db.SCANS = [];
  db.me = null; db.loaded = false;
  bump();
}

/** Re-render when the data changes. Returns a number that changes on every update. */
export function useDb() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => version,
  );
}
