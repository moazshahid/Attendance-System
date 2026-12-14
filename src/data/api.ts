// Everything that talks to Supabase.
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { atDayMin, minOfDay, nowMs, setServerOffset, setTimezone, today } from '../lib/clock';
import { addDays, daysIn } from '../lib/format';
import { isAdmin } from '../lib/access';
import type { Att, Holiday, LogEntry, PersonStatus, Profile, Rate, Role, Rules, ScanRow, Settings, Site, Worker } from '../lib/types';
import { DEFAULT_RULES, bump, db, dropAtt, putAtt, setSites, setWorkers, upsertWorker } from './store';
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
  const known = ['pin_taken', 'pin_bad', 'pin_not_set', 'pin_locked', 'not_allowed', 'reason_required', 'future_day', 'future_time', 'check_in_required', 'check_in_wrong_day', 'bad_times', 'bad_request'];
  const k = known.find((x) => msg.includes(x));
  if (k) return new AppError(k, msg);
  if (e?.code === '42501' || /row-level security|permission denied/i.test(msg)) return new AppError('not_allowed', msg);
  if (e?.code === '23505' || /duplicate key/i.test(msg)) return new AppError(/code/.test(msg) ? 'code_taken' : /sites_name/.test(msg) ? 'site_taken' : 'duplicate', msg);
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
const toSite = (r: Row): Site => ({ id: r.id, name: r.name, city: r.city, active: r.active, sort: r.sort });
export const toWorker = (r: Row): Worker => ({
  id: Number(r.id), code: r.code, name: r.name, siteId: r.site_id, trade: r.trade ?? '', idNumber: r.id_number,
  kind: r.kind === 'employee' ? 'employee' : 'worker', phone: r.phone, photoPath: r.photo_path, status: r.status, joinedOn: r.joined_on, leftOn: r.left_on, note: r.note,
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
  const [settings, sites, holidays, workers] = await Promise.all([
    sb().from('app_settings').select('*').eq('id', 1).maybeSingle().then(check<Row | null>),
    fetchAll('sites', (q) => q, ['sort', 'name']),
    fetchAll('holidays', (q) => q, ['date_from']),
    fetchAll('workers', (q) => q, ['id']),
  ]);
  if (settings) { db.settings = toSettings(settings); setTimezone(db.settings.timezone); }
  setSites(sites.map(toSite));
  db.holidays = holidays.map(toHoliday);
  setWorkers(workers.map(toWorker));
  db.me = me;
  if (isAdmin(me)) await Promise.all([loadPeople(), loadRates()]);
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
export interface WorkerInput { kind?: 'worker' | 'employee'; code: string; name: string; siteId: string; trade: string; idNumber: string; phone: string; joinedOn: string; note: string }
const fromWorker = (x: WorkerInput) => ({
  code: x.code.trim() ? x.code.trim().toUpperCase() : null, name: x.name, site_id: x.siteId, trade: x.trade,
  id_number: x.idNumber || null, phone: x.phone || null, joined_on: x.joinedOn || null, note: x.note || null,
  ...(x.kind ? { kind: x.kind } : {}),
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
  const body = { name: s.name.trim(), city: s.city.trim(), active: s.active, sort: s.sort };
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

// ---------- pay ----------
export async function loadRates() {
  const [rows, pins] = await Promise.all([
    fetchAll('pay_rates', (q) => q, ['worker_id']),
    sb().rpc('employees_with_pin').then((r) => check<unknown[]>(r)),
  ]);
  db.rates = Object.fromEntries(rows.map((r) => [Number(r.worker_id), { hourly: Number(r.hourly) || 0, ot: Number(r.ot_hourly) || 0 }]));
  db.pins = new Set(pins.map((p) => Number(typeof p === 'object' && p ? Object.values(p)[0] : p)));
  bump();
}
export async function saveRate(workerId: number, r: Rate) {
  const row = check<Row>(await sb().from('pay_rates')
    .upsert({ worker_id: workerId, hourly: r.hourly, ot_hourly: r.ot, updated_at: new Date().toISOString() }, { onConflict: 'worker_id' })
    .select('*').single());
  db.rates = { ...db.rates, [workerId]: { hourly: Number(row.hourly) || 0, ot: Number(row.ot_hourly) || 0 } };
  bump();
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
