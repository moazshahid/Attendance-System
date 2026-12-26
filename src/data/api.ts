// Everything that talks to Supabase.
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { atDayMin, minOfDay, nowMs, setServerOffset, setTimezone, today } from '../lib/clock';
import { addDays, daysIn } from '../lib/format';
import { isAdmin } from '../lib/access';
import type { Att, Company, Designation, Holiday, LineOverride, LogEntry, Package, PayEntry, PersonStatus, Profile, Role, Rules, ScanRow, Settings, Site, SiteType, Worker } from '../lib/types';
import { DEFAULT_RULES, bump, db, dropAtt, putAtt, setCompanies, setDesignations, setSites, setWorkers, upsertWorker, type PayMonth } from './store';
import { saveBoot, type Boot } from './cache';
import { newScanId } from '../lib/offline';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const sb = () => {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
};

/** An error with a code the screens can translate (see i18n "err_*"). */
export class AppError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code); }
}
function check<T>(res: { data: unknown; error: PostgrestError | null }): T {
  if (res.error) throw toAppError(res.error);
  return res.data as T;
}
export function toAppError(e: { message?: string; code?: string } | null | undefined): AppError {
  const msg = e?.message ?? 'error';
  const known = ['pin_taken', 'pin_bad', 'pin_not_set', 'pin_locked', 'not_allowed', 'reason_required', 'future_day', 'future_time', 'check_in_required', 'check_in_wrong_day', 'bad_times', 'bad_request', 'month_locked'];
  const k = known.find((x) => msg.includes(x));
  if (k) return new AppError(k, msg);
  if (e?.code === '42501' || /row-level security|permission denied/i.test(msg)) return new AppError('not_allowed', msg);
  if (e?.code === '23505' || /duplicate key/i.test(msg)) return new AppError(/companies_code/.test(msg) ? 'company_taken' : /designations_name/.test(msg) ? 'designation_taken' : /code/.test(msg) ? 'code_taken' : /sites_name/.test(msg) ? 'site_taken' : 'duplicate', msg);
  if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(msg)) return new AppError('offline', msg);
  return new AppError('unknown', msg);
}

/** PostgREST returns at most 1000 rows per request, so page through larger results. */
async function fetchAll(table: string, build: (q: any) => any, order: string[], cols = '*'): Promise<Row[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: Row[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let q = build(sb().from(table).select(cols));
    for (const o of order) q = q.order(o);
    const rows = check<Row[]>(await q.range(from, from + size - 1));
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

// ---------- row mapping ----------
export const toProfile = (r: Row): Profile => ({
  id: r.id, email: r.email, name: r.name, role: r.role, allSites: r.all_sites, sites: r.sites ?? [],
  scan: r.can_scan, view: r.can_view, edit: r.can_edit, workers: r.can_workers, export: r.can_export,
  lang: r.lang === 'ar' ? 'ar' : 'en', active: r.active, lastSeen: r.last_seen, createdAt: r.created_at,
});
const toSite = (r: Row): Site => ({ id: r.id, name: r.name, city: r.city, active: r.active, sort: r.sort, type: (r.type ?? 'project') as SiteType, client: r.client ?? '' });
const toCompany = (r: Row): Company => ({ id: r.id, code: r.code, name: r.name ?? '', sort: r.sort ?? 0, active: r.active !== false });
const toDesignation = (r: Row): Designation => ({ id: r.id, name: r.name, nameAr: r.name_ar ?? '', sort: r.sort ?? 0, active: r.active !== false });
const n0 = (v: unknown) => Number(v) || 0;
const nN = (v: unknown) => (v == null ? null : Number(v));
/** 'YYYY-MM' <-> the first day of that month, as the payroll tables store it. */
const monthDay = (ym: string) => `${ym}-01`;
const toPackage = (r: Row): Package => ({
  id: Number(r.id), workerId: Number(r.worker_id), starts: String(r.starts).slice(0, 7),
  basic: n0(r.basic), transport: n0(r.transport), housing: n0(r.housing), mess: n0(r.mess), otInBasic: r.ot_in_basic !== false,
  contractSalary: n0(r.contract_salary), wps: n0(r.wps), note: r.note ?? null,
});
const toEntry = (r: Row): PayEntry => ({
  w: Number(r.worker_id), training: n0(r.training), insurance: n0(r.insurance), advance: n0(r.advance), messDed: n0(r.mess_ded),
  adjPlus: n0(r.adj_plus), adjMinus: n0(r.adj_minus), paid: n0(r.paid), wps: nN(r.wps), cash: nN(r.cash), difference: nN(r.difference), remark: r.remark ?? '',
});
const toOverride = (r: Row): LineOverride => ({
  w: Number(r.worker_id), site: r.site_id, days: nN(r.days), messDays: nN(r.mess_days), extraOt: nN(r.extra_ot), holidayOt: nN(r.holiday_ot),
});
export const toWorker = (r: Row): Worker => ({
  id: Number(r.id), code: r.code, name: r.name, siteId: r.site_id, trade: r.trade ?? '', idNumber: r.id_number,
  kind: r.kind === 'employee' ? 'employee' : 'worker', phone: r.phone, photoPath: r.photo_path, status: r.status, joinedOn: r.joined_on, leftOn: r.left_on, note: r.note,
  companyId: r.company_id ?? null, designationId: r.designation_id ?? null, paySection: r.pay_section === 'office' ? 'office' : 'site',
});
const toHoliday = (r: Row): Holiday => ({ id: r.id, name: r.name, from: r.date_from, to: r.date_to, yearly: r.yearly, sites: r.sites });
export const toAtt = (r: Row): Att => ({
  w: Number(r.worker_id), d: r.day, kind: r.kind, leave: r.leave_type,
  inAt: r.check_in, outAt: r.check_out,
  in: r.check_in ? minOfDay(r.check_in, r.day) : null,
  out: r.check_out ? minOfDay(r.check_out, r.day) : null,
  inSite: r.in_site, outSite: r.out_site, inSrc: r.in_src, outSrc: r.out_src, edited: !!r.edited, note: r.note,
});
const toSettings = (r: Row): Settings => ({
  companyName: r.company_name, companyNameAr: r.company_name_ar ?? '', codePrefix: r.code_prefix,
  timezone: r.timezone, dupMinutes: r.dup_minutes, rules: { ...DEFAULT_RULES, ...(r.rules as Partial<Rules>) },
});
export const toScan = (r: Row): ScanRow => ({
  id: r.id, workerId: r.worker_id == null ? null : Number(r.worker_id), siteId: r.site_id, action: r.action, at: r.at,
  offline: !!r.offline, method: r.method, otherSite: !!r.other_site, byName: r.by_name,
});

// ---------- start-up ----------
export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  const r = check<Row | null>(await sb().from('profiles').select('*').eq('id', userId).maybeSingle());
  return r ? toProfile(r) : null;
}

/** Correct for a wrong device clock: remember how far it is from the server's. */
export async function syncClock() {
  const t0 = Date.now();
  const { data, error } = await sb().rpc('server_now');
  if (error || !data) return;
  const t1 = Date.now();
  setServerOffset(new Date(data as string).getTime() - (t0 + t1) / 2);
}

export async function loadBase(me: Profile) {
  await syncClock().catch(() => undefined);
  const [settings, sites, holidays, workers, companies, designations] = await Promise.all([
    sb().from('app_settings').select('*').eq('id', 1).maybeSingle().then(check<Row | null>),
    fetchAll('sites', (q) => q, ['sort', 'name']),
    fetchAll('holidays', (q) => q, ['date_from']),
    fetchAll('workers', (q) => q, ['id']),
    fetchAll('companies', (q) => q, ['sort', 'code']),
    fetchAll('designations', (q) => q, ['sort', 'name']),
  ]);
  if (settings) { db.settings = toSettings(settings); setTimezone(db.settings.timezone); }
  setSites(sites.map(toSite));
  db.holidays = holidays.map(toHoliday);
  setWorkers(workers.map(toWorker));
  setCompanies(companies.map(toCompany));
  setDesignations(designations.map(toDesignation));
  db.me = me;
  if (isAdmin(me)) await Promise.all([loadPeople(), loadPayData()]);
  db.loaded = true;
  db.offline = false;
  saveBoot({ at: Date.now(), profile: me, settings: db.settings, sites: db.sites, holidays: db.holidays });
  bump();
}

/** Open the app from the copy kept on this device (no internet). Only the scanner works fully. */
export function bootFromCache(b: Boot) {
  db.settings = { ...b.settings, rules: { ...DEFAULT_RULES, ...b.settings.rules } };
  setTimezone(db.settings.timezone);
  setSites(b.sites);
  db.holidays = b.holidays;
  db.me = b.profile;
  db.loaded = true;
  db.offline = true;
  bump();
}

/** Fetch the worker list again (other people may have added workers). */
export async function reloadWorkers() {
  const rows = await fetchAll('workers', (q) => q, ['id']);
  setWorkers(rows.map(toWorker));
  bump();
}

export async function touchMe(lang?: 'en' | 'ar') {
  await sb().rpc('touch_me', { p_lang: lang ?? null });
}

// ---------- attendance ----------
/** Attendance for every visible worker in a month. */
export async function loadMonth(ym: string) {
  const from = `${ym}-01`, to = `${ym}-${String(daysIn(ym)).padStart(2, '0')}`;
  const rows = await fetchAll('attendance', (q) => q.gte('day', from).lte('day', to), ['worker_id', 'day']);
  const m = new Map<string, Att>();
  for (const r of rows) { const a = toAtt(r); m.set(a.w + '|' + a.d, a); }
  db.months.set(ym, m);
  bump();
}

/** Yesterday and today (for night shifts still open), for the Today page. */
export async function loadRecent() {
  const T = today(), Y = addDays(T, -1);
  const rows = await fetchAll('attendance', (q) => q.gte('day', Y).lte('day', T), ['worker_id', 'day']);
  db.recent = new Map(rows.map((r) => { const a = toAtt(r); return [a.w + '|' + a.d, a] as const; }));
  db.recentAt = nowMs();
  bump();
}

/** One worker's month, plus the change history for it. */
export async function loadWorkerMonth(workerId: number, ym: string): Promise<LogEntry[]> {
  const from = `${ym}-01`, to = `${ym}-${String(daysIn(ym)).padStart(2, '0')}`;
  const [rows, logs] = await Promise.all([
    fetchAll('attendance', (q) => q.eq('worker_id', workerId).gte('day', from).lte('day', to), ['day']),
    fetchAll('attendance_log', (q) => q.eq('worker_id', workerId).gte('day', from).lte('day', to), ['at']),
  ]);
  const m = db.months.get(ym) ?? new Map<string, Att>();
  for (const [k] of m) if (k.startsWith(workerId + '|')) m.delete(k);
  for (const r of rows) { const a = toAtt(r); m.set(a.w + '|' + a.d, a); }
  db.months.set(ym, m);
  bump();
  return logs.map((l) => ({ id: Number(l.id), w: Number(l.worker_id), d: l.day, before: l.before, after: l.after, reason: l.reason, byName: l.by_name, at: l.at }));
}

export interface DayEdit { kind: 'work' | 'leave' | 'absent' | 'clear'; inMin: number | null; outMin: number | null; leave: string | null; note: string; reason: string }
export async function editDay(w: Worker, day: string, e: DayEdit) {
  check(await sb().rpc('edit_attendance', {
    p_worker: w.id, p_day: day, p_kind: e.kind,
    p_in: e.kind === 'work' && e.inMin != null ? atDayMin(day, e.inMin) : null,
    p_out: e.kind === 'work' && e.outMin != null ? atDayMin(day, e.outMin) : null,
    p_leave: e.kind === 'leave' ? e.leave : null, p_note: e.note || null, p_reason: e.reason,
  }));
  const r = check<Row | null>(await sb().from('attendance').select('*').eq('worker_id', w.id).eq('day', day).maybeSingle());
  dropAtt(w.id, day);
  if (r) { const a = toAtt(r); putAtt([a]); if (db.recent.size && (day === today() || day === addDays(today(), -1))) db.recent.set(a.w + '|' + a.d, a); }
  bump();
}

export async function fetchScans(opts: { from: string; to: string; workerId?: number; siteId?: string; mineOnly?: string }): Promise<ScanRow[]> {
  const rows = await fetchAll('scans', (q) => {
    let x = q.gte('at', opts.from).lt('at', opts.to);
    if (opts.workerId != null) x = x.eq('worker_id', opts.workerId);
    if (opts.siteId) x = x.eq('site_id', opts.siteId);
    if (opts.mineOnly) x = x.eq('by_user', opts.mineOnly);
    return x;
  }, ['at']);
  return rows.map(toScan);
}

// ---------- workers ----------
export interface WorkerInput {
  kind?: 'worker' | 'employee'; code: string; name: string; siteId: string; trade: string; idNumber: string; phone: string; joinedOn: string; note: string;
  companyId?: string | null; designationId?: string | null; paySection?: 'office' | 'site';
}
const fromWorker = (x: WorkerInput) => ({
  code: x.code.trim() ? x.code.trim().toUpperCase() : null, name: x.name, site_id: x.siteId, trade: x.trade,
  id_number: x.idNumber || null, phone: x.phone || null, joined_on: x.joinedOn || null, note: x.note || null,
  ...(x.kind ? { kind: x.kind } : {}),
  ...(x.companyId !== undefined ? { company_id: x.companyId || null } : {}),
  ...(x.designationId !== undefined ? { designation_id: x.designationId || null } : {}),
  ...(x.paySection ? { pay_section: x.paySection } : {}),
});

export async function createWorker(x: WorkerInput): Promise<Worker> {
  const r = check<Row>(await sb().from('workers').insert(fromWorker(x)).select('*').single());
  const w = toWorker(r);
  upsertWorker(w);
  bump();
  return w;
}
export async function updateWorker(id: number, x: Partial<WorkerInput> & { status?: 'active' | 'left'; photoPath?: string | null }): Promise<Worker> {
  const patch: Row = {};
  if (x.code !== undefined) patch.code = x.code.trim() ? x.code.trim().toUpperCase() : null;
  if (x.name !== undefined) patch.name = x.name;
  if (x.siteId !== undefined) patch.site_id = x.siteId;
  if (x.trade !== undefined) patch.trade = x.trade;
  if (x.idNumber !== undefined) patch.id_number = x.idNumber || null;
  if (x.phone !== undefined) patch.phone = x.phone || null;
  if (x.joinedOn !== undefined) patch.joined_on = x.joinedOn || null;
  if (x.note !== undefined) patch.note = x.note || null;
  if (x.status !== undefined) patch.status = x.status;
  if (x.photoPath !== undefined) patch.photo_path = x.photoPath;
  if (x.companyId !== undefined) patch.company_id = x.companyId || null;
  if (x.designationId !== undefined) patch.designation_id = x.designationId || null;
  if (x.paySection !== undefined) patch.pay_section = x.paySection;
  const r = check<Row>(await sb().from('workers').update(patch).eq('id', id).select('*').single());
  const w = toWorker(r);
  upsertWorker(w);
  bump();
  return w;
}
export async function deleteWorker(id: number) {
  check(await sb().from('workers').delete().eq('id', id));
  setWorkers(db.workers.filter((w) => w.id !== id));
  bump();
}

/** Save a new photo for a worker and remove the old one. */
export async function setWorkerPhoto(w: Worker, jpeg: Blob): Promise<Worker> {
  const path = `${w.id}/${newScanId()}.jpg`;
  const up = await sb().storage.from('worker-photos').upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (up.error) throw toAppError(up.error);
  const old = w.photoPath;
  const nw = await updateWorker(w.id, { photoPath: path });
  if (old) await sb().storage.from('worker-photos').remove([old]).catch(() => undefined);
  return nw;
}

/** The active card token of each worker (for printing cards). */
export async function fetchTokens(workerIds: number[]): Promise<Record<number, string>> {
  const out: Record<number, string> = {};
  for (let i = 0; i < workerIds.length; i += 200) {
    const part = workerIds.slice(i, i + 200);
    const rows = check<Row[]>(await sb().from('badge_tokens').select('worker_id, token').eq('active', true).in('worker_id', part));
    for (const r of rows) out[Number(r.worker_id)] = r.token;
  }
  return out;
}
export async function reissueCard(workerId: number): Promise<string> {
  return check<string>(await sb().rpc('reissue_badge', { p_worker: workerId }));
}

// ---------- settings ----------
export async function saveSettings(s: Settings) {
  const r = check<Row>(await sb().from('app_settings').update({
    company_name: s.companyName, company_name_ar: s.companyNameAr, code_prefix: s.codePrefix,
    timezone: s.timezone, dup_minutes: s.dupMinutes, rules: s.rules,
  }).eq('id', 1).select('*').single());
  db.settings = toSettings(r);
  setTimezone(db.settings.timezone);
  bump();
}
export async function saveSite(s: Omit<Site, 'id'> & { id?: string }) {
  const body = { name: s.name.trim(), city: s.city.trim(), active: s.active, sort: s.sort, type: s.type, client: s.client.trim() };
  const r = s.id
    ? check<Row>(await sb().from('sites').update(body).eq('id', s.id).select('*').single())
    : check<Row>(await sb().from('sites').insert(body).select('*').single());
  const site = toSite(r);
  setSites([...db.sites.filter((x) => x.id !== site.id), site]);
  bump();
  return site;
}
export async function saveHoliday(h: Omit<Holiday, 'id'> & { id?: string }) {
  const body = { name: h.name.trim(), date_from: h.from, date_to: h.to, yearly: h.yearly, sites: h.sites };
  const r = h.id
    ? check<Row>(await sb().from('holidays').update(body).eq('id', h.id).select('*').single())
    : check<Row>(await sb().from('holidays').insert(body).select('*').single());
  const x = toHoliday(r);
  db.holidays = [...db.holidays.filter((y) => y.id !== x.id), x].sort((a, b) => a.from.localeCompare(b.from));
  bump();
}
export async function deleteHoliday(id: string) {
  check(await sb().from('holidays').delete().eq('id', id));
  db.holidays = db.holidays.filter((h) => h.id !== id);
  bump();
}

// ---------- people and access ----------
export async function loadPeople() {
  const [rows, st] = await Promise.all([
    fetchAll('profiles', (q) => q, ['created_at']),
    sb().rpc('people_status').then((r) => check<Row[]>(r)),
  ]);
  db.people = rows.map(toProfile);
  db.peopleStatus = Object.fromEntries(st.map((s) => [s.id, { confirmed: !!s.confirmed, lastSignIn: s.last_sign_in } as PersonStatus]));
  bump();
}

export interface AccessInput { role: Exclude<Role, 'owner'>; sites: string[] }
export async function saveAccess(id: string, a: AccessInput & { name?: string; active?: boolean }) {
  // The database sets what each role may do; only the role and a supervisor's sites are sent.
  const patch: Row = { role: a.role, sites: a.role === 'supervisor' ? a.sites : [] };
  if (a.name !== undefined) patch.name = a.name.trim();
  if (a.active !== undefined) patch.active = a.active;
  const r = check<Row>(await sb().from('profiles').update(patch).eq('id', id).select('*').single());
  const p = toProfile(r);
  db.people = db.people.map((x) => (x.id === p.id ? p : x));
  bump();
}
export async function setPersonActive(id: string, active: boolean) {
  const r = check<Row>(await sb().from('profiles').update({ active }).eq('id', id).select('*').single());
  const p = toProfile(r);
  db.people = db.people.map((x) => (x.id === p.id ? p : x));
  bump();
}

async function adminCall<T = Row>(body: Row): Promise<T> {
  const { data, error } = await sb().functions.invoke('admin-users', { body });
  if (error) {
    const res = (error as { context?: Response }).context;
    let j: Row | null = null;
    try { j = await res?.json(); } catch { /* not json */ }
    if (j?.error) throw new AppError(j.error, j.message);
    if (res?.status === 404 || /Failed to send|FunctionsFetchError|FunctionsRelayError/i.test(error.message)) throw new AppError('no_function', error.message);
    throw toAppError(error);
  }
  if (data?.error) throw new AppError(data.error, data.message);
  return data as T;
}
const appUrl = () => window.location.origin;

export interface InviteInput extends AccessInput { name: string; email: string; lang: 'en' | 'ar'; delivery: 'email' | 'link' | 'password'; password?: string }
export async function invitePerson(x: InviteInput): Promise<{ id: string; link?: string; emailed?: boolean }> {
  const res = await adminCall<{ id: string; link?: string; emailed?: boolean }>({
    action: 'invite', email: x.email.trim().toLowerCase(), name: x.name.trim(), lang: x.lang, delivery: x.delivery,
    password: x.password, redirectTo: appUrl(), role: x.role, sites: x.sites,
  });
  await loadPeople();
  return res;
}
export const resendInvite = (userId: string, delivery: 'email' | 'link') =>
  adminCall<{ link?: string; emailed?: boolean }>({ action: 'resend', userId, delivery, redirectTo: appUrl() });
export const setPassword = (userId: string, password: string) => adminCall({ action: 'set_password', userId, password });
export async function removePerson(userId: string) {
  await adminCall({ action: 'remove', userId });
  db.people = db.people.filter((p) => p.id !== userId);
  bump();
}

// ---------- companies and designations ----------
export async function saveCompany(c: Omit<Company, 'id'> & { id?: string }) {
  const body = { code: c.code.trim().toUpperCase(), name: c.name.trim(), sort: c.sort, active: c.active };
  const r = c.id
    ? check<Row>(await sb().from('companies').update(body).eq('id', c.id).select('*').single())
    : check<Row>(await sb().from('companies').insert(body).select('*').single());
  const x = toCompany(r);
  setCompanies([...db.companies.filter((y) => y.id !== x.id), x]);
  bump();
  return x;
}
export async function saveDesignation(d: Omit<Designation, 'id'> & { id?: string }) {
  const body = { name: d.name.trim().replace(/\s+/g, ' '), name_ar: d.nameAr.trim(), sort: d.sort, active: d.active };
  const r = d.id
    ? check<Row>(await sb().from('designations').update(body).eq('id', d.id).select('*').single())
    : check<Row>(await sb().from('designations').insert(body).select('*').single());
  const x = toDesignation(r);
  setDesignations([...db.designations.filter((y) => y.id !== x.id), x]);
  if (d.id) await reloadWorkers(); // a renamed designation renames the job title of its people
  bump();
  return x;
}

// ---------- salary packages and payroll (Owner and admins) ----------
export async function loadPayData() {
  const [rows, pins] = await Promise.all([
    fetchAll('salary_packages', (q) => q, ['worker_id', 'starts']),
    sb().rpc('employees_with_pin').then((r) => check<unknown[]>(r)),
  ]);
  const by: Record<number, Package[]> = {};
  for (const r of rows) { const p = toPackage(r); (by[p.workerId] ??= []).push(p); }
  db.packages = by;
  db.pins = new Set(pins.map((p) => Number(typeof p === 'object' && p ? Object.values(p)[0] : p)));
  bump();
}

export type PackageInput = Omit<Package, 'id' | 'workerId'>;
/** Save the package that starts in a month (replacing one that already starts then). */
export async function savePackage(workerId: number, p: PackageInput) {
  const row = check<Row>(await sb().from('salary_packages').upsert({
    worker_id: workerId, starts: monthDay(p.starts), basic: p.basic, transport: p.transport, housing: p.housing, mess: p.mess,
    ot_in_basic: p.otInBasic, contract_salary: p.contractSalary, wps: p.wps, note: p.note?.trim() || null,
  }, { onConflict: 'worker_id,starts' }).select('*').single());
  const pkg = toPackage(row);
  const list = (db.packages[workerId] ?? []).filter((x) => x.starts !== pkg.starts);
  db.packages = { ...db.packages, [workerId]: [...list, pkg].sort((a, b) => a.starts.localeCompare(b.starts)) };
  bump();
}
export async function deletePackage(p: Package) {
  check(await sb().from('salary_packages').delete().eq('id', p.id));
  db.packages = { ...db.packages, [p.workerId]: (db.packages[p.workerId] ?? []).filter((x) => x.id !== p.id) };
  bump();
}

/** A month's payroll status, typed entries and overrides. */
export async function loadPayMonth(ym: string): Promise<PayMonth> {
  const d = monthDay(ym);
  const [m, entries, overrides] = await Promise.all([
    sb().from('payroll_months').select('*').eq('month', d).maybeSingle().then(check<Row | null>),
    fetchAll('payroll_entries', (q) => q.eq('month', d), ['worker_id']),
    fetchAll('payroll_line_overrides', (q) => q.eq('month', d), ['worker_id', 'site_id']),
  ]);
  const pm: PayMonth = {
    status: m?.status === 'final' ? 'final' : 'draft', snapshot: m?.snapshot ?? null, finalAt: m?.final_at ?? null,
    finalByName: m?.final_by_name ?? null, note: m?.note ?? '',
    entries: Object.fromEntries(entries.map((r) => { const e = toEntry(r); return [e.w, e]; })),
    overrides: overrides.map(toOverride),
  };
  db.payMonths.set(ym, pm);
  bump();
  return pm;
}
async function ensureMonth(ym: string) {
  check(await sb().from('payroll_months').upsert({ month: monthDay(ym) }, { onConflict: 'month', ignoreDuplicates: true }));
}

/** Save what was typed for one person in a month: their entry and the per-site overrides. */
export async function savePayInput(ym: string, e: PayEntry, overrides: LineOverride[]) {
  await ensureMonth(ym);
  const d = monthDay(ym);
  check(await sb().from('payroll_entries').upsert({
    month: d, worker_id: e.w, training: e.training, insurance: e.insurance, advance: e.advance, mess_ded: e.messDed,
    adj_plus: e.adjPlus, adj_minus: e.adjMinus, paid: e.paid, wps: e.wps, cash: e.cash, difference: e.difference, remark: e.remark.trim() || null,
  }, { onConflict: 'month,worker_id' }));
  const keep = overrides.filter((o) => o.days != null || o.messDays != null || o.extraOt != null || o.holidayOt != null);
  check(await sb().from('payroll_line_overrides').delete().eq('month', d).eq('worker_id', e.w));
  if (keep.length) {
    check(await sb().from('payroll_line_overrides').insert(keep.map((o) => ({
      month: d, worker_id: o.w, site_id: o.site, days: o.days, mess_days: o.messDays, extra_ot: o.extraOt, holiday_ot: o.holidayOt,
    }))));
  }
  await loadPayMonth(ym);
}

/** Freeze the month as it stands now (rows = the sheet), or reopen it. */
export async function setPayMonthFinal(ym: string, rows: unknown[] | null) {
  await ensureMonth(ym);
  check(await sb().from('payroll_months').update(rows ? { status: 'final', snapshot: rows } : { status: 'draft' }).eq('month', monthDay(ym)));
  await loadPayMonth(ym);
}

// ---------- employees at reception ----------
export async function setEmployeePin(workerId: number, pin: string) {
  check(await sb().rpc('set_employee_pin', { p_worker: workerId, p_pin: pin }));
  db.pins = new Set([...db.pins, workerId]);
  bump();
}
export interface BoardRow { id: number; code: string; name: string; trade: string; photoPath: string | null; hasPin: boolean; inAt: string | null; outAt: string | null; kind: string | null }
export async function loadReception(): Promise<BoardRow[]> {
  const rows = check<Row[]>(await sb().rpc('reception_board'));
  return (rows ?? []).map((r) => ({
    id: Number(r.id), code: r.code, name: r.name, trade: r.trade ?? '', photoPath: r.photo_path, hasPin: !!r.has_pin,
    inAt: r.check_in, outAt: r.check_out, kind: r.kind,
  }));
}
export type SignResult = { ok: true; action: 'in' | 'out' | 'back_in' | 'duplicate'; at: string; name: string; inAt: string | null; outAt: string | null }
  | { ok: false; error: 'pin_wrong' | 'pin_locked'; left: number };
export async function employeeSign(workerId: number, pin: string): Promise<SignResult> {
  const r = check<Row>(await sb().rpc('employee_sign', { p_worker: workerId, p_pin: pin }));
  if (!r.ok) return { ok: false, error: r.error === 'pin_locked' ? 'pin_locked' : 'pin_wrong', left: Number(r.left) || 0 };
  return { ok: true, action: r.action, at: r.at, name: r.name, inAt: r.check_in, outAt: r.check_out };
}
