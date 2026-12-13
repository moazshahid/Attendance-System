// Supabase Edge Function: admin-users
// Owner and HR Admin create sign-in accounts, reset passwords and remove people.
// Runs with the service-role key, which never reaches the browser.
//
// Deploy:  npx supabase functions deploy admin-users --project-ref <your-project-ref>
// Call:    supabase.functions.invoke('admin-users', { body: { action: 'create', ... } })
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ROLES = ['hr', 'manager', 'supervisor', 'gatekeeper', 'viewer', 'employee'];
const PERM_KEYS = ['loc', 'ot', 'exp', 'apr', 'scan'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function pwProblem(pw: string): string {
  if (typeof pw !== 'string' || pw.length < 8) return 'Use at least 8 characters for the password.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use at least one letter and one number in the password.';
  return '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // Who is calling? Verify their session, then read their role.
  const authHeader = req.headers.get('Authorization') ?? '';
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: who } = await asCaller.auth.getUser();
  if (!who?.user) return json(401, { error: 'Sign in first.' });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await admin.from('profiles').select('id, role').eq('id', who.user.id).single();
  if (!me || !['owner', 'hr'].includes(me.role)) return json(403, { error: 'Only the Owner or HR Admin can manage accounts.' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid request.' }); }
  const action = String(body.action ?? '');

  if (action === 'create') {
    const role = String(body.role ?? '');
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const empId = body.empId == null || body.empId === '' ? null : Number(body.empId);
    const offices = Array.isArray(body.offices) ? body.offices.map(String) : [];
    const permsIn = (body.perms ?? {}) as Record<string, unknown>;
    if (!ROLES.includes(role)) return json(400, { error: 'Choose a valid role.' });
    if (!EMAIL_RE.test(email)) return json(400, { error: 'Enter a valid email so they can sign in.' });
    const pp = pwProblem(password); if (pp) return json(400, { error: pp.replace('the password', 'the temporary password') });

    let name = String(body.name ?? '').trim();
    let officeList = offices;
    if (role === 'employee' || role === 'supervisor') {
      if (!empId) return json(400, { error: 'Choose which employee this login belongs to.' });
      const { data: emp } = await admin.from('employees').select('id, name, office_id').eq('id', empId).single();
      if (!emp) return json(400, { error: 'That employee was not found.' });
      const { data: taken } = await admin.from('profiles').select('id').eq('emp_id', empId).maybeSingle();
      if (taken) return json(400, { error: `${emp.name} already has a login.` });
      name = emp.name; officeList = [emp.office_id];
    } else if (name.length < 2) {
      return json(400, { error: "Enter the person's name." });
    }
    if (role === 'hr') {
      const { data: all } = await admin.from('offices').select('id');
      officeList = (all ?? []).map((o) => o.id);
    }
    if (['manager', 'viewer', 'gatekeeper'].includes(role) && !officeList.length) return json(400, { error: 'Choose at least one office.' });

    const perms: Record<string, number> = {};
    for (const k of PERM_KEYS) perms[k] = permsIn[k] ? 1 : 0;
    if (role === 'employee') Object.assign(perms, { loc: 1, ot: 1, exp: 0, apr: 0, scan: 0 });
    if (role === 'gatekeeper') Object.assign(perms, { loc: 0, ot: 0, exp: 0, apr: 0, scan: 1 });
    if (role === 'supervisor' || role === 'viewer') perms.apr = 0;
    if (role === 'viewer') perms.scan = 0;

    const { data: created, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { provisioned: true },
    });
    if (error || !created.user) {
      const msg = /already/i.test(error?.message ?? '') ? 'Another account already uses this email.' : (error?.message ?? 'Could not create the account.');
      return json(400, { error: msg });
    }
    const { error: pe } = await admin.from('profiles').insert({
      id: created.user.id, email, name, role, emp_id: empId, offices: officeList, perms,
    });
    if (pe) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json(400, { error: pe.message });
    }
    if (empId) {
      // The person now marks their own attendance: drop today's generated placeholder.
      const { data: now } = await admin.rpc('company_now');
      const today = Array.isArray(now) ? now[0]?.d : (now as { d?: string } | null)?.d;
      if (today) await admin.from('attendance').delete().eq('emp_id', empId).eq('date', today).eq('demo', true).neq('type', 'work');
    }
    return json(200, { ok: true, id: created.user.id, name, email, role });
  }

  if (action === 'reset_password') {
    const id = String(body.userId ?? '');
    const password = String(body.password ?? '');
    const pp = pwProblem(password); if (pp) return json(400, { error: pp });
    const { data: target } = await admin.from('profiles').select('role').eq('id', id).single();
    if (!target) return json(404, { error: 'Account not found.' });
    if (target.role === 'owner' && me.role !== 'owner') return json(403, { error: 'Only the Owner can reset the Owner password.' });
    const { error } = await admin.auth.admin.updateUserById(id, { password });
    if (error) return json(400, { error: error.message });
    return json(200, { ok: true });
  }

  if (action === 'delete') {
    const id = String(body.userId ?? '');
    const { data: target } = await admin.from('profiles').select('role').eq('id', id).single();
    if (!target) return json(404, { error: 'Account not found.' });
    if (target.role === 'owner') return json(403, { error: 'The Owner account cannot be removed.' });
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) return json(400, { error: error.message });
    return json(200, { ok: true });
  }

  return json(400, { error: 'Unknown action.' });
});
