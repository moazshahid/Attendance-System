// Everything that talks to Supabase: loading the data a person may see, and saving changes.
// Each write updates the in-memory store first so the screen reacts at once.
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { addDays, fromMin } from '../lib/format';
import { curMin, months, today } from '../lib/clock';
import { calcDay, sigOf, sheet } from '../lib/rules';
import { canApprove, inScope, isAdmin } from '../lib/access';
import type { Approval, AttRecord, Employee, Holiday, Loc, Office, Perms, Profile, Role, Rules, Scan } from '../lib/types';
import { DEFAULT_S, bump, db, setApprovals, setEmployees, setOffices } from './store';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const sb = () => {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
};
function check<T>(res: { data: unknown; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}
export const stamp = () => today() + ' ' + fromMin(curMin());
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, '');

// ---------- row mapping ----------
const toOffice = (r: Row): Office => ({ id: r.id, name: r.name, city: r.city, lat: r.lat, lng: r.lng, radius: r.radius, managerId: r.manager_emp_id, sort: r.sort });
const toEmp = (r: Row): Employee => ({ id: r.id, code: r.code, name: r.name, officeId: r.office_id, title: r.title, supId: r.sup_id, idx: r.idx, badgeVer: r.badge_ver, badgeOnly: r.badge_only, perfect: r.perfect });
const toHoliday = (r: Row): Holiday => ({ id: r.id, name: r.name, from: r.date_from, to: r.date_to, yearly: r.yearly, offices: r.offices ?? 'all' });
const fromHoliday = (h: Holiday) => ({ id: h.id, name: h.name, date_from: h.from, date_to: h.to, yearly: h.yearly, offices: h.offices === 'all' ? null : h.offices });
export const toProfile = (r: Row): Profile => ({ id: r.id, email: r.email, name: r.name, role: r.role, empId: r.emp_id, offices: r.offices ?? [], perms: r.perms ?? {}, note: r.note, test: r.is_test });
export const toRec = (r: Row): AttRecord => ({
  e: r.emp_id, d: r.date, type: r.type, leave: r.leave_type, in: r.check_in, out: r.check_out, bs: r.break_start, be: r.break_end,
  li: r.loc_in, lo: r.loc_out, src: r.src, corrected: r.corrected, photoFlag: r.photo_flag, demo: r.demo,
});
const fromRec = (x: AttRecord) => ({
  emp_id: x.e, date: x.d, type: x.type, leave_type: x.leave ?? null, check_in: x.in, check_out: x.out, break_start: x.bs, break_end: x.be,
  loc_in: x.li, loc_out: x.lo, src: x.src ?? null, corrected: !!x.corrected, photo_flag: !!x.photoFlag, demo: false, updated_at: new Date().toISOString(),
});
const toAppr = (r: Row): Approval => ({ id: r.id, type: r.type, emp: r.emp_id, date: r.date, old: r.old, nw: r.nw, reason: r.reason, status: r.status, created: r.created, dec: r.decision });
const fromAppr = (a: Approval) => ({ id: a.id, type: a.type, emp_id: a.emp, date: a.date, old: a.old ?? null, nw: a.nw ?? null, reason: a.reason ?? null, status: a.status, created: a.created ?? null, decision: a.dec ?? null });
const toScan = (r: Row): Scan => ({
  id: r.id, emp: r.emp_id, date: r.date, t: r.t, kind: r.kind, by: r.by_user, byName: r.by_name ?? '', office: r.office_id, photo: r.photo,
  sim: r.sim, method: r.method, result: r.result, flag: r.flag, dist: r.dist, late: r.late, outside: r.outside,
});
const fromScan = (s: Scan) => ({
  id: s.id, emp_id: s.emp, date: s.date, t: s.t, kind: s.kind, by_user: s.by, by_name: s.byName, office_id: s.office, photo: s.photo,
  sim: s.sim, method: s.method, result: s.result, flag: s.flag, dist: s.dist, late: s.late ?? null, outside: s.outside ?? null,
});

/** PostgREST returns at most 1000 rows per request, so page through larger tables. */
async function fetchAll(table: string, build: (q: any) => any, order: string[]): Promise<Row[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: Row[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let q = build(sb().from(table).select('*'));
    for (const o of order) q = q.order(o);
    const rows = check<Row[]>(await q.range(from, from + size - 1));
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

// ---------- load ----------
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const r = check<Row | null>(await sb().from('profiles').select('*').eq('id', userId).maybeSingle());
  return r ? toProfile(r) : null;
}

export async function demoTick() {
  try { await sb().rpc('demo_tick'); } catch { /* sample data is optional */ }
}

export async function loadAll(me: Profile) {
  await demoTick();
  const M = months(), TODAY = today();
  const monthFilter = M.length > 1
    ? `and(date.gte.2026-05-01,date.lte.2026-05-31),date.gte.${M[1]}-01`
    : 'date.gte.2026-05-01';
  const [settings, offices, holidays, emps, profiles, att, appr, sign, scans] = await Promise.all([
    sb().from('app_settings').select('*').eq('id', 1).maybeSingle().then(check<Row | null>),
    fetchAll('offices', (q) => q, ['sort', 'id']),
    fetchAll('holidays', (q) => q, ['id']),
    fetchAll('employees', (q) => q, ['id']),
    isAdmin(me) ? fetchAll('profiles', (q) => q, ['created_at', 'id']) : Promise.resolve([] as Row[]),
    fetchAll('attendance', (q) => q.or(monthFilter), ['emp_id', 'date']),
    fetchAll('approvals', (q) => q, ['inserted_at', 'id']),
    fetchAll('signoffs', (q) => q, ['emp_id', 'ym']),
    fetchAll('scans', (q) => q.gte('date', addDays(TODAY, -31)), ['date', 't', 'id']),
  ]);
  if (settings) { db.S = { ...DEFAULT_S, ...(settings.rules as Rules) }; db.tz = settings.timezone || 'Asia/Dubai'; }
  setOffices(offices.map(toOffice));
  db.HOLIDAYS = holidays.map(toHoliday);
  setEmployees(emps.map(toEmp));
  db.USERS = isAdmin(me) ? profiles.map(toProfile) : [me];
  db.me = me;
  db.REC = new Map(att.map((r) => { const x = toRec(r); return [x.e + '|' + x.d, x]; }));
  setApprovals(appr.map(toAppr));
  db.SIGN = {};
  for (const s of sign) db.SIGN[s.emp_id + '|' + s.ym] = { by: s.by_name, at: s.at, sig: s.sig };
  db.SCANS = scans.map(toScan);
  db.loaded = true;
  bump();
  if (canApprove(me) || isAdmin(me)) {
    await fixSeedSignoffs(me).catch(() => undefined);
    await syncOt().catch(() => undefined);
  }
}

/** Sample sign-offs arrive as sig 'seed'; replace with the real totals fingerprint. */
async function fixSeedSignoffs(me: Profile) {
  const rows: Row[] = [];
  for (const [k, s] of Object.entries(db.SIGN)) {
    if (s.sig !== 'seed') continue;
    const [id, ym] = k.split('|');
    const e = db.EMPMAP[+id];
    if (!e || !inScope(me, e.id)) continue;
    s.sig = sigOf(sheet(e, ym).t);
    rows.push({ emp_id: e.id, ym, by_name: s.by, at: s.at, sig: s.sig });
  }
  if (rows.length) check(await sb().from('signoffs').upsert(rows));
}

// ---------- overtime approvals ----------
/** Make sure every day with overtime above the limit has an approval item, and void stale ones. */
export async function syncOt(onlyEmp?: number) {
  bump();
  const S = db.S, add: Approval[] = [], change: Approval[] = [];
  for (const rec of db.REC.values()) {
    if (rec.type !== 'work' || (onlyEmp != null && rec.e !== onlyEmp)) continue;
    const emp = db.EMPMAP[rec.e];
    if (!emp) continue;
    const r = calcDay(emp, rec.d), k = rec.e + '|' + rec.d;
    if (r.live) continue;
    if (r.otFull > S.otApproveAbove) {
      const it = db.OTMAP.get(k);
      if (!it) { const n: Approval = { id: newId(), type: 'ot', emp: rec.e, date: rec.d, status: 'pending', created: stamp() }; db.APPROVALS.push(n); db.OTMAP.set(k, n); add.push(n); }
      else if (it.status === 'void') { it.status = 'pending'; change.push(it); }
    } else {
      const it = db.OTMAP.get(k);
      if (it && it.status === 'pending') { it.status = 'void'; change.push(it); }
    }
  }
  bump();
  if (add.length) {
    const { error } = await sb().from('approvals').insert(add.map(fromAppr));
    // One already exists (or is out of reach) for some day: fall back to one at a time.
    if (error) for (const a of add) await sb().from('approvals').insert(fromAppr(a));
  }
  for (const it of change) await sb().from('approvals').update({ status: it.status }).eq('id', it.id);
}

// ---------- attendance ----------
export async function selfMark(kind: 'in' | 'out' | 'break_start' | 'break_end', loc: Loc | null) {
  const row = check<Row>(await sb().rpc('self_mark', { p_kind: kind, p_loc: loc }).single());
  const rec = toRec(row);
  db.REC.set(rec.e + '|' + rec.d, rec);
  bump();
  if (kind === 'out') await syncOt(rec.e).catch(() => undefined);
  return rec;
}

export async function saveRecord(rec: AttRecord) {
  rec.demo = false;
  db.REC.set(rec.e + '|' + rec.d, rec);
  bump();
  check(await sb().from('attendance').upsert(fromRec(rec)));
}

/** Clear today's marks for these workers so they can be scanned again. */
export async function clearToday(ids: number[]) {
  const d = today();
  ids.forEach((id) => db.REC.delete(id + '|' + d));
  db.SCANS = db.SCANS.filter((s) => !(s.date === d && s.emp != null && ids.includes(s.emp)));
  bump();
  check(await sb().from('demo_skip').upsert(ids.map((id) => ({ emp_id: id, date: d }))));
  check(await sb().from('attendance').delete().eq('date', d).in('emp_id', ids));
  check(await sb().from('scans').delete().eq('date', d).in('emp_id', ids));
}

// ---------- approvals and sign-off ----------
export async function addApproval(a: Approval) {
  db.APPROVALS.push(a);
  if (a.type === 'ot') db.OTMAP.set(a.emp + '|' + a.date, a);
  bump();
  check(await sb().from('approvals').insert(fromAppr(a)));
}
export async function saveApproval(a: Approval) {
  bump();
  check(await sb().from('approvals').update({ status: a.status, decision: a.dec ?? null }).eq('id', a.id));
}
export async function signOff(empId: number, ym: string, by: string) {
  const e = db.EMPMAP[empId];
  const s = { by, at: stamp(), sig: sigOf(sheet(e, ym).t) };
  db.SIGN[empId + '|' + ym] = s;
  bump();
  check(await sb().from('signoffs').upsert({ emp_id: empId, ym, by_name: s.by, at: s.at, sig: s.sig }));
}

// ---------- scans ----------
export async function addScan(s: Scan) {
  db.SCANS.push(s);
  bump();
  check(await sb().from('scans').insert(fromScan(s)));
}
export async function setPhotoFlag(s: Scan, on: boolean) {
  s.flag = on;
  const rec = s.emp != null ? db.REC.get(s.emp + '|' + s.date) : null;
  if (rec) rec.photoFlag = db.SCANS.some((x) => x.emp === s.emp && x.date === s.date && x.flag && x.result === 'ok');
  bump();
  check(await sb().from('scans').update({ flag: on }).eq('id', s.id));
  if (rec && rec.e != null) await sb().from('attendance').update({ photo_flag: rec.photoFlag }).eq('emp_id', rec.e).eq('date', rec.d);
}
export async function reissueBadge(empId: number) {
  const v = check<number>(await sb().rpc('reissue_badge', { p_emp: empId }));
  const e = db.EMPMAP[empId];
  if (e) e.badgeVer = v;
  bump();
}

// ---------- settings ----------
export async function saveRules(rules: Rules) {
  db.S = structuredClone(rules);
  bump();
  check(await sb().from('app_settings').update({ rules, updated_at: new Date().toISOString() }).eq('id', 1));
  await syncOt().catch(() => undefined);
}
export async function saveOffices(list: Office[]) {
  setOffices(list);
  bump();
  check(await sb().from('offices').upsert(list.map((o) => ({ id: o.id, name: o.name, city: o.city, lat: o.lat, lng: o.lng, radius: o.radius, sort: o.sort ?? 0 }))));
}
export async function deleteOffice(id: string) {
  setOffices(db.OFFICES.filter((o) => o.id !== id));
  db.HOLIDAYS.forEach((h) => { if (h.offices !== 'all') h.offices = h.offices.filter((x) => x !== id); });
  db.USERS.forEach((u) => { u.offices = u.offices.filter((x) => x !== id); });
  bump();
  check(await sb().from('offices').delete().eq('id', id));
}
export async function saveHoliday(h: Holiday) {
  const i = db.HOLIDAYS.findIndex((x) => x.id === h.id);
  if (i >= 0) db.HOLIDAYS[i] = h; else db.HOLIDAYS.push(h);
  bump();
  check(await sb().from('holidays').upsert(fromHoliday(h)));
  await syncOt().catch(() => undefined);
}
export async function deleteHoliday(id: string) {
  db.HOLIDAYS = db.HOLIDAYS.filter((h) => h.id !== id);
  bump();
  check(await sb().from('holidays').delete().eq('id', id));
  await syncOt().catch(() => undefined);
}

// ---------- people and access ----------
export async function saveProfile(p: Profile) {
  bump();
  check(await sb().from('profiles').update({ role: p.role, offices: p.offices, perms: p.perms }).eq('id', p.id));
}

async function adminCall(body: Record<string, unknown>) {
  const { data, error } = await sb().functions.invoke('admin-users', { body });
  if (error) {
    let msg = error.message;
    const res = (error as { context?: Response }).context;
    try { const j = await res?.json(); if (j?.error || j?.message) msg = j.error || j.message; } catch { /* keep message */ }
    if (res?.status === 404 || /Failed to send|FunctionsFetchError/i.test(msg)) msg = 'The admin-users server function is not deployed yet. See README: "Deploy the Edge Function".';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
export async function createPerson(p: { role: Role; email: string; password: string; name: string; empId: number | null; offices: string[]; perms: Perms }) {
  const res = await adminCall({ action: 'create', ...p });
  const prof = check<Row | null>(await sb().from('profiles').select('*').eq('id', res.id).maybeSingle());
  if (prof) db.USERS.push(toProfile(prof));
  bump();
  return res as { name: string; email: string; role: Role };
}
export const resetPassword = (userId: string, password: string) => adminCall({ action: 'reset_password', userId, password });
export async function removePerson(userId: string) {
  await adminCall({ action: 'delete', userId });
  db.USERS = db.USERS.filter((u) => u.id !== userId);
  bump();
}

// ---------- demo ----------
export async function demoReset(me: Profile) {
  check(await sb().rpc('demo_reset'));
  await loadAll(me);
}

export async function checkRegistration(code: string, email: string) {
  return check<string>(await sb().rpc('check_registration', { p_code: code, p_email: email }));
}
