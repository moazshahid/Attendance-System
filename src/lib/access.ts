// What the signed-in person may do, in the browser. This only decides what the screens show;
// the database enforces the same rules (supabase/migrations/*_access.sql).
import { db } from '../data/store';
import type { Perm, Profile, Site, Worker } from './types';

export const isAdmin = (u: Profile | null | undefined) => !!u && u.active && (u.role === 'owner' || u.role === 'hr');

export function has(u: Profile | null | undefined, p: Perm): boolean {
  if (!u || !u.active) return false;
  if (isAdmin(u)) return true;
  return !!u[p];
}

/** Site ids where the person has a permission. */
export function sitesFor(u: Profile | null | undefined, p: Perm | 'any'): string[] {
  if (!u || !u.active) return [];
  if (isAdmin(u)) return db.sites.map((s) => s.id);
  const ok = p === 'any' ? u.scan || u.view : u[p];
  if (!ok) return [];
  return u.allSites ? db.sites.map((s) => s.id) : u.sites.filter((id) => db.siteMap[id]);
}
export const sitesListFor = (u: Profile | null | undefined, p: Perm | 'any'): Site[] => {
  const ids = new Set(sitesFor(u, p));
  return db.sites.filter((s) => ids.has(s.id));
};
export const canOnSite = (u: Profile | null | undefined, p: Perm, siteId: string | null | undefined) =>
  !!siteId && sitesFor(u, p).includes(siteId);
export const canOnWorker = (u: Profile | null | undefined, p: Perm, w: Worker) => canOnSite(u, p, w.siteId);

/** Workers this person can see (on sites where they can view or scan). */
export function visibleWorkers(u: Profile | null | undefined): Worker[] {
  const ids = new Set(sitesFor(u, 'any'));
  return db.workers.filter((w) => ids.has(w.siteId));
}

export type View = 'today' | 'workers' | 'scan' | 'reports' | 'people' | 'settings';
export interface NavItem { v: View; path: string; icon: string }

export function navFor(u: Profile | null | undefined): NavItem[] {
  const n: NavItem[] = [];
  if (has(u, 'view')) n.push({ v: 'today', path: '/today', icon: 'dash' });
  if (has(u, 'scan')) n.push({ v: 'scan', path: '/scan', icon: 'scan' });
  if (has(u, 'view')) n.push({ v: 'workers', path: '/workers', icon: 'users' });
  if (has(u, 'view')) n.push({ v: 'reports', path: '/reports', icon: 'rep' });
  if (isAdmin(u)) n.push({ v: 'people', path: '/people', icon: 'acc' }, { v: 'settings', path: '/settings', icon: 'set' });
  return n;
}
export const homePath = (u: Profile | null | undefined) => navFor(u)[0]?.path ?? '/today';

/** The ready-made access levels shown when giving someone access. */
export type Preset = 'hr' | 'manager' | 'supervisor' | 'guard' | 'viewer' | 'custom';
export const PRESETS: Record<'manager' | 'supervisor' | 'guard' | 'viewer', Record<Perm, boolean>> = {
  manager: { scan: true, view: true, edit: true, workers: true, export: true },
  supervisor: { scan: true, view: true, edit: false, workers: false, export: false },
  guard: { scan: true, view: false, edit: false, workers: false, export: false },
  viewer: { scan: false, view: true, edit: false, workers: false, export: false },
};
export function presetOf(p: Pick<Profile, 'role' | Perm>): Preset {
  if (p.role === 'owner' || p.role === 'hr') return 'hr';
  for (const [k, v] of Object.entries(PRESETS)) {
    if ((Object.keys(v) as Perm[]).every((x) => !!p[x] === v[x])) return k as Preset;
  }
  return 'custom';
}
