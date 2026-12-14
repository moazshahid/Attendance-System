-- Functions the app calls, and the triggers that keep data consistent.

-- ---------- small helpers ----------
create or replace function public.company_tz() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select timezone from public.app_settings where id = 1), 'Asia/Dubai')
$$;

-- The server's clock. The app uses it so a wrong phone clock never changes what is shown.
create or replace function public.server_now() returns timestamptz
language sql stable as $$ select now() $$;

-- Reject a time zone name Postgres does not know.
create or replace function public.guard_settings() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  new.company_name := btrim(new.company_name);
  new.code_prefix := upper(btrim(new.code_prefix));
  new.updated_at := now();
  return new;
end $$;
create trigger app_settings_guard before update on public.app_settings
  for each row execute function public.guard_settings();

-- ---------- workers ----------
-- Fill in the employee number (PREFIX-0001) when none was typed, and tidy the fields.
create or replace function public.prepare_worker() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prefix text := coalesce((select code_prefix from public.app_settings where id = 1), 'NEC');
  v_code text;
begin
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  new.trade := btrim(coalesce(new.trade, ''));
  new.id_number := nullif(btrim(new.id_number), '');
  new.phone := nullif(btrim(new.phone), '');
  new.note := nullif(btrim(new.note), '');
  new.code := nullif(upper(btrim(new.code)), '');
  if tg_op = 'UPDATE' and new.code is null then new.code := old.code; end if;
  if tg_op = 'INSERT' and new.code is null then
    loop
      v_code := v_prefix || '-' || lpad(nextval('public.worker_no_seq')::text, 4, '0');
      exit when not exists (select 1 from public.workers where code = v_code);
    end loop;
    new.code := v_code;
  end if;
  if new.status = 'left' and new.left_on is null then
    new.left_on := (now() at time zone public.company_tz())::date;
  elsif new.status = 'active' then
    new.left_on := null;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger workers_prepare before insert or update on public.workers
  for each row execute function public.prepare_worker();

-- Every new worker gets a card token straight away.
create or replace function public.issue_first_badge() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.badge_tokens (worker_id) values (new.id);
  return new;
end $$;
create trigger workers_first_badge after insert on public.workers
  for each row execute function public.issue_first_badge();

-- Replace a lost card: the old QR code stops working at once. Returns the new token.
create or replace function public.reissue_badge(p_worker bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_site uuid;
  v_token text;
begin
  select site_id into v_site from public.workers where id = p_worker;
  if v_site is null or not (v_site = any (public.my_sites('workers'))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.badge_tokens set active = false, revoked_at = now() where worker_id = p_worker and active;
  insert into public.badge_tokens (worker_id) values (p_worker) returning token into v_token;
  return v_token;
end $$;

-- ---------- scanning at the gate ----------
create or replace function public.scan_json(s public.scans) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'action', s.action, 'at', s.at, 'offline', s.offline, 'other_site', s.other_site,
    'worker', (select jsonb_build_object('id', w.id, 'code', w.code, 'name', w.name, 'trade', w.trade,
                                         'site_id', w.site_id, 'photo_path', w.photo_path)
               from public.workers w where w.id = s.worker_id),
    'check_in', (select a.check_in from public.attendance a where a.worker_id = s.worker_id
                 and a.check_in <= s.at order by a.check_in desc limit 1),
    'check_out', (select a.check_out from public.attendance a where a.worker_id = s.worker_id
                  and a.check_in <= s.at order by a.check_in desc limit 1)
  )
$$;

-- One scan of a card (or a typed employee number) at a site gate.
--   First scan of the day checks in, the next one checks out. A scan while the worker is
--   checked in today, or less than 20 hours after yesterday's open check-in, is a check-out,
--   so night shifts work. A repeat within
--   app_settings.dup_minutes is ignored. The server's time is used unless the phone was
--   offline, in which case the phone's time is used (never in the future, never more than
--   72 hours old) and the scan is marked offline.
--   p_id is made by the phone: sending the same scan twice saves it once.
create or replace function public.record_scan(
  p_id uuid, p_site uuid, p_code text, p_method text default 'qr', p_device_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_set public.app_settings;
  v_prev public.scans;
  v_tok public.badge_tokens;
  w public.workers;
  r public.attendance;
  v_raw text := left(btrim(coalesce(p_code, '')), 80);
  v_at timestamptz;
  v_offline boolean := false;
  v_src text;
  v_day date;
  v_action text;
  v_scan public.scans;
begin
  select * into v_me from public.profiles where id = auth.uid() and active;
  if not found or p_site is null or not (p_site = any (public.my_sites('scan'))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_id is null or p_method not in ('qr', 'number') then
    raise exception 'bad_request';
  end if;

  -- A retried upload: answer with what was saved the first time.
  select * into v_prev from public.scans where id = p_id;
  if found then
    if v_prev.by_user is distinct from auth.uid() then raise exception 'bad_request'; end if;
    return public.scan_json(v_prev);
  end if;

  select * into v_set from public.app_settings where id = 1;
  if p_device_at is null or abs(extract(epoch from (now() - p_device_at))) <= 120 then
    v_at := now();
  else
    v_offline := true;
    v_at := least(greatest(p_device_at, now() - interval '72 hours'), now());
  end if;

  -- Whose card is it?
  if p_method = 'qr' then
    select * into v_tok from public.badge_tokens where token = lower(regexp_replace(v_raw, '^ATS:', '', 'i'));
    if found then select * into w from public.workers where id = v_tok.worker_id; end if;
  else
    select * into w from public.workers where code = upper(v_raw);
    if not found and v_raw ~ '^\d{1,6}$' then
      select * into w from public.workers where code = v_set.code_prefix || '-' || lpad(ltrim(v_raw, '0'), 4, '0');
    end if;
  end if;

  if w.id is null then
    v_action := 'unknown';
  elsif v_tok.token is not null and not v_tok.active then
    v_action := 'replaced';
  elsif w.status = 'left' then
    v_action := 'left';
  end if;

  if v_action is null then
    perform pg_advisory_xact_lock(hashtextextended('scan:' || w.id, 0));
    v_src := case when v_offline then 'offline' when p_method = 'number' then 'number' else 'scan' end;

    if exists (select 1 from public.scans s where s.worker_id = w.id and s.action in ('in', 'out', 'back_in')
               and s.at > v_at - make_interval(mins => v_set.dup_minutes)
               and s.at < v_at + make_interval(mins => v_set.dup_minutes)) then
      v_action := 'duplicate';
    end if;
  end if;

  if v_action is null then
    v_day := (v_at at time zone v_set.timezone)::date;
    -- An open shift from today, or one that started less than 20 hours ago (a night
    -- shift from yesterday): this scan checks out.
    select * into r from public.attendance a
     where a.worker_id = w.id and a.kind = 'work' and a.check_out is null and a.check_in <= v_at
       and (a.day = v_day or a.check_in > v_at - interval '20 hours')
     order by a.check_in desc limit 1;
    if found then
      update public.attendance set check_out = v_at, out_site = p_site, out_src = v_src,
             updated_at = now(), updated_by = auth.uid()
       where worker_id = r.worker_id and day = r.day;
      v_action := 'out';
    else
      select * into r from public.attendance where worker_id = w.id and day = v_day;
      if not found then
        insert into public.attendance (worker_id, day, kind, check_in, in_site, in_src, updated_by)
        values (w.id, v_day, 'work', v_at, p_site, v_src, auth.uid());
        v_action := 'in';
      elsif r.kind <> 'work' then
        -- Marked as leave or absent, but the worker came: record the arrival.
        update public.attendance set kind = 'work', leave_type = null, check_in = v_at, check_out = null,
               in_site = p_site, in_src = v_src, out_site = null, out_src = null, updated_at = now(), updated_by = auth.uid()
         where worker_id = w.id and day = v_day;
        v_action := 'in';
      elsif r.check_in > v_at then
        -- An earlier scan that reached the server late (offline phone): it is the arrival.
        update public.attendance set check_in = v_at, in_site = p_site, in_src = v_src, updated_at = now(), updated_by = auth.uid()
         where worker_id = w.id and day = v_day;
        v_action := 'in';
      elsif r.check_out is not null and r.check_out <= v_at then
        -- Came back after checking out: the day is open again until the next scan.
        update public.attendance set check_out = null, out_site = null, out_src = null, updated_at = now(), updated_by = auth.uid()
         where worker_id = w.id and day = v_day;
        v_action := 'back_in';
      else
        v_action := 'duplicate';
      end if;
    end if;
  end if;

  insert into public.scans (id, worker_id, site_id, action, at, device_at, offline, method, other_site, by_user, by_name, raw)
  values (p_id, w.id, p_site, v_action, v_at, p_device_at, v_offline, p_method,
          coalesce(w.site_id <> p_site, false), auth.uid(), v_me.name,
          case when v_action = 'unknown' then v_raw end)
  returning * into v_scan;
  return public.scan_json(v_scan);
end $$;

-- ---------- fixing attendance by hand ----------
-- p_kind: 'work', 'leave', 'absent', or 'clear' to remove the day. A reason is required
-- and every change is kept in attendance_log.
create or replace function public.edit_attendance(
  p_worker bigint, p_day date, p_kind text, p_in timestamptz, p_out timestamptz,
  p_leave text, p_note text, p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  w public.workers;
  r public.attendance;
  v_before jsonb;
  v_after jsonb;
  v_tz text := public.company_tz();
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_me from public.profiles where id = auth.uid() and active;
  select * into w from public.workers where id = p_worker;
  if v_me.id is null or w.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into r from public.attendance where worker_id = p_worker and day = p_day;
  if not (w.site_id = any (public.my_sites('edit')) or (r.in_site is not null and r.in_site = any (public.my_sites('edit')))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_reason) < 3 then raise exception 'reason_required'; end if;
  if p_kind not in ('work', 'leave', 'absent', 'clear') then raise exception 'bad_request'; end if;
  if p_day > (now() at time zone v_tz)::date then raise exception 'future_day'; end if;

  if p_kind = 'work' then
    if p_in is null then raise exception 'check_in_required'; end if;
    if (p_in at time zone v_tz)::date <> p_day then raise exception 'check_in_wrong_day'; end if;
    if p_in > now() + interval '5 minutes' or (p_out is not null and p_out > now() + interval '5 minutes') then
      raise exception 'future_time';
    end if;
    if p_out is not null and (p_out <= p_in or p_out - p_in > interval '24 hours') then raise exception 'bad_times'; end if;
  end if;

  v_before := case when r.worker_id is null then null else to_jsonb(r) end;
  if p_kind = 'clear' then
    delete from public.attendance where worker_id = p_worker and day = p_day;
    v_after := null;
  else
    insert into public.attendance as a (worker_id, day, kind, leave_type, check_in, check_out, in_site, out_site,
                                        in_src, out_src, edited, note, updated_at, updated_by)
    values (p_worker, p_day, p_kind,
            case when p_kind = 'leave' then nullif(btrim(p_leave), '') end,
            case when p_kind = 'work' then p_in end,
            case when p_kind = 'work' then p_out end,
            case when p_kind = 'work' then coalesce(r.in_site, w.site_id) end,
            case when p_kind = 'work' and p_out is not null then coalesce(r.out_site, r.in_site, w.site_id) end,
            case when p_kind = 'work' then case when r.check_in is not distinct from p_in then r.in_src else 'edit' end end,
            case when p_kind = 'work' and p_out is not null then
              case when r.check_out is not distinct from p_out then r.out_src else 'edit' end end,
            true, nullif(btrim(p_note), ''), now(), auth.uid())
    on conflict (worker_id, day) do update set
      kind = excluded.kind, leave_type = excluded.leave_type, check_in = excluded.check_in, check_out = excluded.check_out,
      in_site = excluded.in_site, out_site = excluded.out_site, in_src = excluded.in_src, out_src = excluded.out_src,
      edited = true, note = excluded.note, updated_at = now(), updated_by = auth.uid()
    returning to_jsonb(a.*) into v_after;
  end if;

  insert into public.attendance_log (worker_id, day, before, after, reason, by_user, by_name)
  values (p_worker, p_day, v_before, v_after, v_reason, auth.uid(), v_me.name);
end $$;

-- ---------- the signed-in person ----------
-- Records when someone last used the app, and their language.
create or replace function public.touch_me(p_lang text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
     set last_seen = now(),
         lang = case when p_lang in ('en', 'ar') then p_lang else lang end
   where id = auth.uid();
end $$;

-- ---------- first Owner (run once in the SQL Editor) ----------
-- 1. Authentication > Users > Add user: the Owner's email and a password ("Auto confirm").
-- 2. SQL Editor:  select public.set_owner('owner@company.com', 'Owner name');
create or replace function public.set_owner(p_email text, p_name text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  u auth.users;
begin
  if auth.uid() is not null then raise exception 'Run this in the Supabase SQL Editor'; end if;
  select * into u from auth.users where lower(email) = lower(btrim(p_email));
  if not found then
    raise exception 'No user with email %. Add it first in Authentication > Users.', p_email;
  end if;
  if exists (select 1 from public.profiles where role = 'owner' and id <> u.id) then
    raise exception 'There is already an Owner';
  end if;
  insert into public.profiles (id, email, name, role, all_sites, can_scan, can_view, can_edit, can_workers, can_export, active)
  values (u.id, lower(u.email), coalesce(nullif(btrim(p_name), ''), split_part(u.email, '@', 1)), 'owner',
          true, true, true, true, true, true, true)
  on conflict (id) do update set role = 'owner', all_sites = true, can_scan = true, can_view = true,
    can_edit = true, can_workers = true, can_export = true, active = true,
    name = coalesce(nullif(btrim(p_name), ''), public.profiles.name);
  return 'Owner is now ' || lower(u.email);
end $$;

-- ---------- for the People page and the admin-users Edge Function ----------
-- Has each person used their invite yet, and when did they last sign in? Owner and HR only.
create or replace function public.people_status()
returns table (id uuid, confirmed boolean, last_sign_in timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query
    select u.id, (u.email_confirmed_at is not null), u.last_sign_in_at
      from auth.users u join public.profiles p on p.id = u.id;
end $$;

-- Used by the Edge Function (service role) to find an account by email.
create or replace function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1
$$;

-- ---------- grants ----------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.has_access(), public.is_admin(), public.my_sites(text), public.company_tz(), public.server_now(),
  public.reissue_badge(bigint), public.record_scan(uuid, uuid, text, text, timestamptz),
  public.edit_attendance(bigint, date, text, timestamptz, timestamptz, text, text, text),
  public.touch_me(text), public.people_status()
  to authenticated;
revoke execute on function public.auth_user_id_by_email(text) from authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;
revoke execute on function public.set_owner(text, text) from authenticated;
revoke execute on function public.scan_json(public.scans) from authenticated;
