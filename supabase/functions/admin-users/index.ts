// Supabase Edge Function: admin-users
// The Owner and HR give people access, send or copy invite links, set passwords and remove
// accounts. It runs with the service-role key, which never reaches the browser.
//
// Deploy:  npx supabase functions deploy admin-users --project-ref <your-project-ref>
// Call:    supabase.functions.invoke('admin-users', { body: { action: 'invite', ... } })
//
// Errors come back as { error: '<code>', message: '<English text>' } so the app can show
// them in English or Arabic.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (status: number, error: string, message: string) => json(status, { error, message });

function pwProblem(pw: unknown): string {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 72) return 'weak_password';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'weak_password';
  return '';
}

// Only redirect back to the app's own pages.
function safeRedirect(v: unknown): string | undefined {
  try {
    const u = new URL(String(v));
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return undefined;
    return u.origin + '/welcome';
  } catch {
    return undefined;
  }
}

interface Access {
  role: 'hr' | 'staff';
  all_sites: boolean;
  sites: string[];
  can_scan: boolean; can_view: boolean; can_edit: boolean; can_workers: boolean; can_export: boolean;
}

async function readAccess(admin: SupabaseClient, body: Record<string, unknown>): Promise<Access | string> {
  const role = body.role === 'hr' ? 'hr' : body.role === 'staff' ? 'staff' : null;
  if (!role) return 'bad_role';
  if (role === 'hr') {
    return { role, all_sites: true, sites: [], can_scan: true, can_view: true, can_edit: true, can_workers: true, can_export: true };
  }
  const p = (body.perms ?? {}) as Record<string, unknown>;
  const a: Access = {
    role, all_sites: body.all_sites === true,
    sites: Array.isArray(body.sites) ? [...new Set(body.sites.map(String))].filter((s) => UUID_RE.test(s)) : [],
    can_scan: p.scan === true, can_view: p.view === true, can_edit: p.edit === true,
    can_workers: p.workers === true, can_export: p.export === true,
  };
  if (a.can_edit || a.can_workers || a.can_export) a.can_view = true;
  if (!a.can_scan && !a.can_view) return 'no_permissions';
  if (a.all_sites) a.sites = [];
  else {
    if (!a.sites.length) return 'no_sites';
    const { data } = await admin.from('sites').select('id').in('id', a.sites);
    if ((data ?? []).length !== a.sites.length) return 'bad_sites';
  }
  return a;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail(405, 'bad_request', 'Use POST');

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // Who is calling? Check the session, then their role.
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return fail(401, 'signed_out', 'Sign in first.');
  const asCaller = createClient(url, anon, { auth: { persistSession: false } });
  const { data: who } = await asCaller.auth.getUser(token);
  if (!who?.user) return fail(401, 'signed_out', 'Sign in first.');

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: me } = await admin.from('profiles').select('id, role, active, name').eq('id', who.user.id).maybeSingle();
  if (!me || !me.active || !['owner', 'hr'].includes(me.role)) {
    return fail(403, 'not_allowed', 'Only the Owner or HR can manage access.');
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(400, 'bad_request', 'Invalid request.'); }
  const action = String(body.action ?? '');

  // ---------- give someone access ----------
  if (action === 'invite') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const name = String(body.name ?? '').trim().replace(/\s+/g, ' ');
    const lang = body.lang === 'ar' ? 'ar' : 'en';
    const delivery = body.delivery === 'link' ? 'link' : body.delivery === 'password' ? 'password' : 'email';
    const redirectTo = safeRedirect(body.redirectTo);
    if (!EMAIL_RE.test(email) || email.length > 200) return fail(400, 'bad_email', 'Enter a valid email address.');
    if (name.length < 2 || name.length > 120) return fail(400, 'bad_name', "Enter the person's name.");
    if (delivery !== 'password' && !redirectTo) return fail(400, 'bad_request', 'Missing the app address.');
    const access = await readAccess(admin, body);
    if (typeof access === 'string') return fail(400, access, 'Check the access you chose.');
    if (delivery === 'password') {
      const pp = pwProblem(body.password);
      if (pp) return fail(400, pp, 'Use at least 8 characters with a letter and a number.');
    }

    const { data: existing } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
    if (existing) return fail(400, 'email_taken', 'This email already has access.');
    // An account left over from an invite that failed half way, with no access: clear it.
    const { data: orphan } = await admin.rpc('auth_user_id_by_email', { p_email: email });
    if (orphan) await admin.auth.admin.deleteUser(orphan as string);

    let userId: string | undefined;
    let link: string | undefined;
    if (delivery === 'password') {
      const { data, error } = await admin.auth.admin.createUser({
        email, password: String(body.password), email_confirm: true, user_metadata: { name },
      });
      if (error || !data.user) return fail(400, 'create_failed', error?.message ?? 'Could not create the account.');
      userId = data.user.id;
    } else if (delivery === 'link') {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo, data: { name } } });
      if (error || !data.user) return fail(400, 'create_failed', error?.message ?? 'Could not create the invite.');
      userId = data.user.id;
      link = data.properties?.action_link;
    } else {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { name } });
      if (error || !data.user) {
        const left = await admin.rpc('auth_user_id_by_email', { p_email: email });
        if (left.data) await admin.auth.admin.deleteUser(left.data as string);
        return fail(400, 'email_failed', 'The invite email could not be sent. Use "Copy invite link" instead, or set up email sending (see the README).');
      }
      userId = data.user.id;
    }

    const { error: pe } = await admin.from('profiles').insert({
      id: userId, email, name, lang, active: true, invited_by: me.id, ...access,
    });
    if (pe) {
      await admin.auth.admin.deleteUser(userId!);
      return fail(400, 'create_failed', pe.message);
    }
    return json(200, { ok: true, id: userId, link, emailed: delivery === 'email' });
  }

  // The other actions work on an existing account.
  const userId = String(body.userId ?? '');
  if (!UUID_RE.test(userId)) return fail(400, 'bad_request', 'Invalid account.');
  const { data: target } = await admin.from('profiles').select('id, email, role').eq('id', userId).maybeSingle();
  if (!target) return fail(404, 'not_found', 'Account not found.');
  if (target.role === 'owner' && me.role !== 'owner') return fail(403, 'not_allowed', 'Only the Owner can change the Owner account.');

  // ---------- send a new link (invite not used, or password forgotten) ----------
  if (action === 'resend') {
    const redirectTo = safeRedirect(body.redirectTo);
    if (!redirectTo) return fail(400, 'bad_request', 'Missing the app address.');
    if (body.delivery === 'link') {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: target.email, options: { redirectTo } });
      if (error || !data.properties?.action_link) return fail(400, 'link_failed', error?.message ?? 'Could not make a link.');
      return json(200, { ok: true, link: data.properties.action_link });
    }
    const { error } = await admin.auth.resetPasswordForEmail(target.email, { redirectTo });
    if (error) return fail(400, 'email_failed', 'The email could not be sent. Use "Copy link" instead, or set up email sending (see the README).');
    return json(200, { ok: true, emailed: true });
  }

  // ---------- set a password for them ----------
  if (action === 'set_password') {
    const pp = pwProblem(body.password);
    if (pp) return fail(400, pp, 'Use at least 8 characters with a letter and a number.');
    const { error } = await admin.auth.admin.updateUserById(userId, { password: String(body.password), email_confirm: true });
    if (error) return fail(400, 'update_failed', error.message);
    return json(200, { ok: true });
  }

  // ---------- remove access completely ----------
  if (action === 'remove') {
    if (target.role === 'owner') return fail(403, 'not_allowed', 'The Owner account cannot be removed.');
    if (target.id === me.id) return fail(403, 'not_allowed', 'You cannot remove your own account.');
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return fail(400, 'update_failed', error.message);
    return json(200, { ok: true });
  }

  return fail(400, 'bad_request', 'Unknown action.');
});
