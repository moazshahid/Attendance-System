-- Two levels of access, office employees, and pay.
--
-- Roles (fixed, no per-person switches any more):
--   owner       everything; one per company
--   admin       everything the Owner can do (for HR or a partner)
--   supervisor  the sites they are given: scan workers, see attendance, fix a missed day
--   reception   only the employee sign-in screen at the front desk
--
-- Employees are office staff. They are kept in the workers table with kind = 'employee',
-- get no QR card, and sign in and out at reception with their own PIN.
-- Pay rates (per hour, normal and overtime) are seen and changed only by Owner and admins.

-- ---------- roles ----------
alter table public.profiles drop constraint if exists profiles_view_needed;
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles set role = 'admin' where role = 'hr';
update public.profiles set role = 'supervisor' where role = 'staff';
alter table public.profiles add constraint profiles_role_check
  check (role in ('owner', 'admin', 'supervisor', 'reception'));

-- What each role may do. Runs on every insert and update (also for the service role),
-- so the switches always match the role.
create or replace function public.profile_role_access() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.role in ('owner', 'admin') then
    new.all_sites := true; new.sites := '{}';
    new.can_scan := true; new.can_view := true; new.can_edit := true; new.can_workers := true; new.can_export := true;
  elsif new.role = 'supervisor' then
    new.all_sites := false; new.sites := coalesce(new.sites, '{}');
    new.can_scan := true; new.can_view := true; new.can_edit := true; new.can_workers := false; new.can_export := false;
  else
    new.all_sites := false; new.sites := '{}';
    new.can_scan := false; new.can_view := false; new.can_edit := false; new.can_workers := false; new.can_export := false;
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_access on public.profiles;
create trigger profiles_role_access before insert or update on public.profiles
  for each row execute function public.profile_role_access();
update public.profiles set role = role;  -- apply to existing rows

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role in ('owner', 'admin'))
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.my_sites(perm text) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  ok boolean;
begin
  select * into p from public.profiles where id = auth.uid() and active;
  if not found then return '{}'; end if;
  if p.role in ('owner', 'admin') then
    return coalesce((select array_agg(s.id) from public.sites s), '{}');
  end if;
  ok := case perm
    when 'scan' then p.can_scan
    when 'view' then p.can_view
    when 'edit' then p.can_edit
    when 'workers' then p.can_workers
    when 'export' then p.can_export
    when 'any' then p.can_scan or p.can_view
    else false end;
  if not ok then return '{}'; end if;
  if p.all_sites then return coalesce((select array_agg(s.id) from public.sites s), '{}'); end if;
  return p.sites;
end $$;

-- Nobody can make someone Owner, change the Owner, or change their own access.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor
  if new.id <> old.id or lower(new.email) <> lower(old.email) then
    raise exception 'The email of an account cannot be changed here';
  end if;
  if new.role = 'owner' and old.role <> 'owner' then
    raise exception 'There can only be one Owner';
  end if;
  if old.role = 'owner' then
    if auth.uid() <> old.id then raise exception 'Only the Owner can change the Owner account'; end if;
    if new.role <> 'owner' or not new.active then raise exception 'The Owner account cannot be switched off'; end if;
  end if;
  if new.id = auth.uid() and old.role <> 'owner'
     and (new.role, new.active, new.sites) is distinct from (old.role, old.active, old.sites) then
    raise exception 'You cannot change your own access. Ask the Owner or another admin.';
  end if;
  return new;
end $$;

-- ---------- employees ----------
alter table public.workers add column if not exists kind text not null default 'worker'
  check (kind in ('worker', 'employee'));
create index if not exists workers_kind_idx on public.workers (kind);

-- A worker cannot become an employee later, or the other way round.
create or replace function public.keep_worker_kind() returns trigger
language plpgsql set search_path = public as $$
begin
  new.kind := old.kind;
  return new;
end $$;
drop trigger if exists workers_keep_kind on public.workers;
create trigger workers_keep_kind before update on public.workers
  for each row execute function public.keep_worker_kind();

-- Employees get no QR card.
create or replace function public.issue_first_badge() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'worker' then
    insert into public.badge_tokens (worker_id) values (new.id);
  end if;
  return new;
end $$;

-- Supervisors see workers only, not office employees.
drop policy if exists workers_read on public.workers;
create policy workers_read on public.workers for select to authenticated
  using (site_id = any ((select public.my_sites('any'))::uuid[]) and (kind = 'worker' or (select public.is_admin())));

-- Sign-ins at reception are kept with the other scans.
alter table public.scans drop constraint if exists scans_method_check;
alter table public.scans add constraint scans_method_check check (method in ('qr', 'number', 'pin'));
alter table public.attendance drop constraint if exists attendance_in_src_check;
alter table public.attendance drop constraint if exists attendance_out_src_check;
alter table public.attendance add constraint attendance_in_src_check check (in_src in ('scan', 'number', 'offline', 'edit', 'pin'));
alter table public.attendance add constraint attendance_out_src_check check (out_src in ('scan', 'number', 'offline', 'edit', 'pin'));

-- PINs are stored hashed and are never readable from the app.
create table if not exists public.employee_pins (
  worker_id    bigint primary key references public.workers (id) on delete cascade,
  pin_hash     text not null,
  fails        int not null default 0,
  locked_until timestamptz,
  set_at       timestamptz not null default now()
);
alter table public.employee_pins enable row level security;
revoke all on public.employee_pins from anon, authenticated;

-- ---------- pay ----------
create table if not exists public.pay_rates (
  worker_id  bigint primary key references public.workers (id) on delete cascade,
  hourly     numeric(10, 2) not null default 0 check (hourly >= 0 and hourly <= 100000),
  ot_hourly  numeric(10, 2) not null default 0 check (ot_hourly >= 0 and ot_hourly <= 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.pay_rates enable row level security;
drop policy if exists pay_rates_admin on public.pay_rates;
create policy pay_rates_admin on public.pay_rates for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.pay_rates from anon, authenticated;
grant select, insert, update, delete on public.pay_rates to authenticated;

-- ---------- PIN functions ----------
-- Set or change an employee's PIN (4 to 6 digits, different from every other employee's).
create or replace function public.set_employee_pin(p_worker bigint, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare
  w public.workers;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into w from public.workers where id = p_worker;
  if w.id is null or w.kind <> 'employee' then raise exception 'bad_request'; end if;
  if p_pin is null or p_pin !~ '^\d{4,6}$' then raise exception 'pin_bad'; end if;
  if exists (select 1 from public.employee_pins e join public.workers x on x.id = e.worker_id
             where e.worker_id <> p_worker and x.status = 'active'
               and e.pin_hash = extensions.crypt(p_pin, e.pin_hash)) then
    raise exception 'pin_taken';
  end if;
  insert into public.employee_pins (worker_id, pin_hash, fails, locked_until, set_at)
  values (p_worker, extensions.crypt(p_pin, extensions.gen_salt('bf')), 0, null, now())
  on conflict (worker_id) do update set pin_hash = excluded.pin_hash, fails = 0, locked_until = null, set_at = now();
end $$;

-- Which employees have a PIN (for the Employee dashboard).
create or replace function public.employees_with_pin() returns setof bigint
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select worker_id from public.employee_pins;
end $$;

-- The reception screen: every active employee and where they are today.
create or replace function public.reception_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.company_tz();
  v_day date := (now() at time zone v_tz)::date;
begin
  if coalesce(public.my_role(), '') not in ('owner', 'admin', 'reception') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id, 'code', w.code, 'name', w.name, 'trade', w.trade, 'photo_path', w.photo_path,
      'has_pin', exists (select 1 from public.employee_pins e where e.worker_id = w.id),
      'check_in', a.check_in, 'check_out', a.check_out, 'kind', a.kind
    ) order by w.name)
    from public.workers w
    left join public.attendance a on a.worker_id = w.id and a.day = v_day
    where w.kind = 'employee' and w.status = 'active'
  ), '[]'::jsonb);
end $$;

-- An employee signs in or out at reception with their PIN. The first sign of the day
-- checks in, the next checks out; signing in again after leaving opens the day again.
-- Five wrong PINs lock that employee for 5 minutes.
create or replace function public.employee_sign(p_worker bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  w public.workers;
  e public.employee_pins;
  r public.attendance;
  v_tz text := public.company_tz();
  v_now timestamptz := now();
  v_day date := (now() at time zone public.company_tz())::date;
  v_action text;
begin
  select * into v_me from public.profiles where id = auth.uid() and active;
  if v_me.id is null or v_me.role not in ('owner', 'admin', 'reception') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into w from public.workers where id = p_worker;
  if w.id is null or w.kind <> 'employee' or w.status <> 'active' then raise exception 'bad_request'; end if;

  select * into e from public.employee_pins where worker_id = p_worker for update;
  if e.worker_id is null then raise exception 'pin_not_set'; end if;
  if e.locked_until is not null and e.locked_until > v_now then raise exception 'pin_locked'; end if;
  if p_pin is null or e.pin_hash <> extensions.crypt(p_pin, e.pin_hash) then
    update public.employee_pins
       set fails = case when e.fails + 1 >= 5 then 0 else e.fails + 1 end,
           locked_until = case when e.fails + 1 >= 5 then v_now + interval '5 minutes' end
     where worker_id = p_worker;
    return jsonb_build_object('ok', false, 'error', case when e.fails + 1 >= 5 then 'pin_locked' else 'pin_wrong' end,
                              'left', greatest(0, 4 - e.fails));
  end if;
  update public.employee_pins set fails = 0, locked_until = null where worker_id = p_worker;

  perform pg_advisory_xact_lock(hashtextextended('scan:' || w.id, 0));
  -- A second tap within a minute is ignored.
  if exists (select 1 from public.scans s where s.worker_id = w.id and s.action in ('in', 'out', 'back_in')
             and s.at > v_now - interval '1 minute') then
    v_action := 'duplicate';
  else
    select * into r from public.attendance where worker_id = w.id and day = v_day;
    if r.worker_id is null then
      insert into public.attendance (worker_id, day, kind, check_in, in_site, in_src, updated_by)
      values (w.id, v_day, 'work', v_now, w.site_id, 'pin', auth.uid());
      v_action := 'in';
    elsif r.kind <> 'work' then
      update public.attendance set kind = 'work', leave_type = null, check_in = v_now, check_out = null,
             in_site = w.site_id, in_src = 'pin', out_site = null, out_src = null, updated_at = now(), updated_by = auth.uid()
       where worker_id = w.id and day = v_day;
      v_action := 'in';
    elsif r.check_out is null then
      update public.attendance set check_out = v_now, out_site = w.site_id, out_src = 'pin', updated_at = now(), updated_by = auth.uid()
       where worker_id = w.id and day = v_day;
      v_action := 'out';
    else
      update public.attendance set check_out = null, out_site = null, out_src = null, updated_at = now(), updated_by = auth.uid()
       where worker_id = w.id and day = v_day;
      v_action := 'back_in';
    end if;
  end if;

  insert into public.scans (id, worker_id, site_id, action, at, method, by_user, by_name)
  values (gen_random_uuid(), w.id, w.site_id, v_action, v_now, 'pin', auth.uid(), v_me.name);

  select * into r from public.attendance where worker_id = w.id and day = v_day;
  return jsonb_build_object('ok', true, 'action', v_action, 'at', v_now, 'name', w.name,
                            'check_in', r.check_in, 'check_out', r.check_out);
end $$;

-- ---------- grants ----------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.has_access(), public.is_admin(), public.my_role(), public.my_sites(text), public.company_tz(), public.server_now(),
  public.reissue_badge(bigint), public.record_scan(uuid, uuid, text, text, timestamptz),
  public.edit_attendance(bigint, date, text, timestamptz, timestamptz, text, text, text),
  public.touch_me(text), public.people_status(),
  public.set_employee_pin(bigint, text), public.employees_with_pin(), public.reception_board(), public.employee_sign(bigint, text)
  to authenticated;
revoke execute on function public.auth_user_id_by_email(text) from authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;
revoke execute on function public.set_owner(text, text) from authenticated;
revoke execute on function public.scan_json(public.scans) from authenticated;
-- The access switches follow the role now, so only these can be changed.
revoke update on public.profiles from authenticated;
grant update (name, role, sites, lang, active) on public.profiles to authenticated;
