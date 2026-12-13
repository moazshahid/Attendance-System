// Role-based access in the browser. This decides what the UI shows; the database
// enforces the same rules with Row Level Security (supabase/migrations/*_access.sql).
import { db } from '../data/store';
import type { Approval, Employee, Office, Perms, Profile, Role } from './types';

export const ROLE_LBL: Record<Role, string> = {
  owner: 'Owner', hr: 'HR Admin', manager: 'Office Manager', supervisor: 'Supervisor',
  gatekeeper: 'Gatekeeper', viewer: 'Viewer', employee: 'Employee',
};
export const ROLE_DEF: Record<Role, Perms> = {
  owner: { loc: 1, ot: 1, exp: 1, apr: 1, scan: 1 }, hr: { loc: 1, ot: 1, exp: 1, apr: 1, scan: 1 },
  manager: { loc: 1, ot: 1, exp: 1, apr: 1, scan: 1 }, supervisor: { loc: 1, ot: 1, exp: 0, apr: 0, scan: 1 },
  gatekeeper: { loc: 0, ot: 0, exp: 0, apr: 0, scan: 1 }, viewer: { loc: 0, ot: 0, exp: 0, apr: 0, scan: 0 },
  employee: { loc: 1, ot: 1, exp: 0, apr: 0, scan: 0 },
};

export function scope(u: Profile): Employee[] {
  const E = db.EMPS;
  switch (u.role) {
    case 'owner': case 'hr': return E;
    case 'manager': case 'viewer': case 'gatekeeper': return E.filter((e) => u.offices.includes(e.officeId));
    case 'supervisor': return E.filter((e) => e.id === u.empId || e.supId === u.empId);
    case 'employee': return E.filter((e) => e.id === u.empId);
  }
  return [];
}
export const inScope = (u: Profile, id: number) => scope(u).some((e) => e.id === id);
export const visibleOffices = (u: Profile): Office[] =>
  db.OFFICES.filter((o) => u.role === 'owner' || u.role === 'hr' || u.offices.includes(o.id) ||
    ((u.role === 'supervisor' || u.role === 'employee') && scope(u).some((e) => e.officeId === o.id)));

export function can(u: Profile, p: keyof Perms, empId?: number | null) {
  if (empId != null && u.empId === empId && (p === 'loc' || p === 'ot')) return true;
  if (u.role === 'employee') return false;
  return !!u.perms[p];
}
export const canScan = (u: Profile) => !!u.perms.scan && ['owner', 'hr', 'manager', 'supervisor', 'gatekeeper'].includes(u.role);
export const canApprove = (u: Profile) => ['owner', 'hr', 'manager'].includes(u.role) && !!u.perms.apr;
export const canExport = (u: Profile) => u.role === 'owner' || u.role === 'hr' || !!u.perms.exp;
export const canSeeOT = (u: Profile) => u.role === 'owner' || u.role === 'hr' || !!u.perms.ot;
export const canPhoto = (u: Profile, id: number) => canScan(u) && inScope(u, id);
export const isAdmin = (u: Profile | null) => !!u && (u.role === 'owner' || u.role === 'hr');

const canSeeItem = (u: Profile, it: Approval) => it.type === 'corr' || can(u, 'ot', it.emp);
export const canDecide = (u: Profile, it: Approval) =>
  canApprove(u) && inScope(u, it.emp) && canSeeItem(u, it) && (it.emp !== u.empId || u.role === 'owner');
export function visibleItems(u: Profile) {
  if (!canApprove(u)) return [];
  return db.APPROVALS.filter((it) => it.status !== 'void' && inScope(u, it.emp) && canSeeItem(u, it));
}
export const pendingCount = (u: Profile) => visibleItems(u).filter((i) => i.status === 'pending' && canDecide(u, i)).length;

export type View = 'myday' | 'dashboard' | 'scan' | 'approvals' | 'reports' | 'badges' | 'settings' | 'access' | 'profile';
export interface NavItem { v: View; l: string; i: string }
export function navFor(u: Profile): NavItem[] {
  const n: NavItem[] = [], g = u.role === 'gatekeeper';
  if (u.empId) n.push({ v: 'myday', l: 'My day', i: 'day' });
  if (u.role !== 'employee' && !g) n.push({ v: 'dashboard', l: 'Dashboard', i: 'dash' });
  if (canScan(u)) n.push({ v: 'scan', l: 'Scan', i: 'scan' });
  if (canApprove(u)) n.push({ v: 'approvals', l: 'Approvals', i: 'appr' });
  if (u.role !== 'employee' && !g) n.push({ v: 'reports', l: 'Reports', i: 'rep' });
  if (['owner', 'hr', 'manager'].includes(u.role)) n.push({ v: 'badges', l: 'Badges', i: 'badge' });
  if (u.role === 'owner' || u.role === 'hr') { n.push({ v: 'settings', l: 'Settings', i: 'set' }); n.push({ v: 'access', l: 'Access', i: 'acc' }); }
  return n;
}
export const homeFor = (u: Profile): View => (u.role === 'employee' ? 'myday' : u.role === 'gatekeeper' ? 'scan' : 'dashboard');

export const PATHS: Record<Exclude<View, 'profile'>, string> = {
  myday: '/my-day', dashboard: '/dashboard', scan: '/scan', approvals: '/approvals', reports: '/reports',
  badges: '/badges', settings: '/settings', access: '/access',
};
export const pathFor = (v: View) => (v === 'profile' ? '/dashboard' : PATHS[v]);
