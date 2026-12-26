// What the signed-in person may do, in the browser. This only decides what the screens show;
// the database enforces the same rules (supabase/migrations/*_access.sql and *_roles_employees_pay.sql).
//
//   owner, admin  everything
//   supervisor    their own sites: scan workers, see attendance, fix a missed day
//   reception     only the employee sign-in screen
import { db } from '../data/store';
import type { Perm, Profile, Site, Worker } from './types';

export const isAdmin = (u: Profile | null | undefined) => !!u && u.active && (u.role === 'owner' || u.role === 'admin');
export const isSupervisor = (u: Profile | null | undefined) => !!u && u.active && u.role === 'supervisor';
export const isReception = (u: Profile | null | undefined) => !!u && u.active && u.role === 'reception';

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
export const canOnWorker = (u: Profile | null | undefined, p: Perm, w: Worker) =>
  canOnSite(u, p, w.siteId) && (w.kind === 'worker' || isAdmin(u));

/** Workers (not office employees) this person can see. */
export function visibleWorkers(u: Profile | null | undefined): Worker[] {
  const ids = new Set(sitesFor(u, 'any'));
  return db.workers.filter((w) => w.kind === 'worker' && ids.has(w.siteId));
}

export type View = 'workers' | 'scan' | 'employees' | 'payroll' | 'reception' | 'sites' | 'people' | 'settings';
export interface NavItem { v: View; path: string; icon: string }

export function navFor(u: Profile | null | undefined): NavItem[] {
  if (!u || !u.active) return [];
  if (isAdmin(u)) {
    return [
      { v: 'workers', path: '/workers', icon: 'users' },
      { v: 'scan', path: '/scan', icon: 'scan' },
      { v: 'employees', path: '/employees', icon: 'user' },
      { v: 'payroll', path: '/payroll', icon: 'money' },
      { v: 'reception', path: '/reception', icon: 'desk' },
      { v: 'sites', path: '/sites', icon: 'site' },
      { v: 'people', path: '/people', icon: 'acc' },
      { v: 'settings', path: '/settings', icon: 'set' },
    ];
  }
  if (u.role === 'supervisor') {
    return [
      { v: 'sites', path: '/sites', icon: 'site' },
      { v: 'scan', path: '/scan', icon: 'scan' },
    ];
  }
  if (u.role === 'reception') return [{ v: 'reception', path: '/reception', icon: 'desk' }];
  return [];
}
export const homePath = (u: Profile | null | undefined) => navFor(u)[0]?.path ?? '/signin';

/** The roles that can be given from "People & access" (there is only one Owner). */
export const GIVEN_ROLES = ['admin', 'supervisor', 'reception'] as const;
export type GivenRole = (typeof GIVEN_ROLES)[number];
