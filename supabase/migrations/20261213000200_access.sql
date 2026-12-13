-- NEC Attendance: who can see and change what (Row Level Security)
--
-- Roles
--   owner, hr     everything
--   manager       employees of their offices; approve; scan; badges
--   supervisor    their own team; scan; view only
--   gatekeeper    scan badges at their site only
--   viewer        read-only view of granted offices
--   employee      only their own records

-- ---------- helpers (security definer so policies can read profiles) ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.my_emp() returns int
language sql stable security definer set search_path = public as $$
  select emp_id from public.profiles where id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('owner','hr') from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (perms ->> p) in ('1','true') from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.can_see_emp(e int) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case p.role
      when 'owner' then true
      when 'hr' then true
      when 'manager' then exists (select 1 from public.employees x where x.id = e and x.office_id = any (p.offices))
      when 'viewer' then exists (select 1 from public.employees x where x.id = e and x.office_id = any (p.offices))
      when 'gatekeeper' then exists (select 1 from public.employees x where x.id = e and x.office_id = any (p.offices))
      when 'supervisor' then e = p.emp_id or exists (select 1 from public.employees x where x.id = e and x.sup_id = p.emp_id)
      when 'employee' then e = p.emp_id
      else false end
    from public.profiles p where p.id = auth.uid()
  ), false)
$$;

create or replace function public.my_sup() returns int
language sql stable security definer set search_path = public as $$
  select e.sup_id from public.employees e join public.profiles p on p.emp_id = e.id where p.id = auth.uid()
$$;

create or replace function public.can_scan() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('owner','hr','manager','supervisor','gatekeeper') and (perms ->> 'scan') in ('1','true')
                   from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.can_approve() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('owner','hr','manager') and (perms ->> 'apr') in ('1','true')
                   from public.profiles where id = auth.uid()), false)
$$;

-- An approver may decide for people in scope, but not for themselves (the Owner may).
create or replace function public.can_decide_for(e int) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_approve() and public.can_see_emp(e)
         and (e is distinct from public.my_emp() or public.my_role() = 'owner')
$$;

-- ---------- enable RLS ----------
alter table public.offices      enable row level security;
alter table public.employees    enable row level security;
alter table public.app_settings enable row level security;
alter table public.holidays     enable row level security;
alter table public.profiles     enable row level security;
alter table public.attendance   enable row level security;
alter table public.approvals    enable row level security;
alter table public.signoffs     enable row level security;
alter table public.scans        enable row level security;
alter table public.demo_state   enable row level security;

-- offices, settings, holidays: everyone signed in reads; Owner and HR change
create policy offices_read  on public.offices for select to authenticated using (true);
create policy offices_write on public.offices for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy settings_read  on public.app_settings for select to authenticated using (true);
create policy settings_write on public.app_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy holidays_read  on public.holidays for select to authenticated using (true);
create policy holidays_write on public.holidays for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy demo_read on public.demo_state for select to authenticated using (true);

-- employees: people in scope, plus your own supervisor's name
create policy employees_read on public.employees for select to authenticated using (
  public.can_see_emp(id)
  or id = public.my_sup()
);
create policy employees_write on public.employees for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- profiles: yourself, or everyone for Owner and HR
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Nobody can make someone Owner, change the Owner's role, or (unless Owner) edit the Owner account.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor
  if new.role = 'owner' and old.role <> 'owner' then
    raise exception 'Only one Owner is allowed';
  end if;
  if old.role = 'owner' and (new.role <> 'owner' or public.my_role() <> 'owner') then
    raise exception 'The Owner account can only be changed by the Owner';
  end if;
  if new.id <> old.id or new.email <> old.email then
    raise exception 'Email and id cannot be changed here';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile();

-- attendance: read in scope; scanners, approvers and admins write in scope.
-- Employees mark their own day through self_mark(), which stamps server time.
create policy attendance_read on public.attendance for select to authenticated using (public.can_see_emp(emp_id));
create policy attendance_write on public.attendance for all to authenticated
  using (public.is_admin() or ((public.can_scan() or public.can_approve()) and public.can_see_emp(emp_id)))
  with check (public.is_admin() or ((public.can_scan() or public.can_approve()) and public.can_see_emp(emp_id)));

-- approvals
create policy approvals_read on public.approvals for select to authenticated using (public.can_see_emp(emp_id));
create policy approvals_insert on public.approvals for insert to authenticated with check (
  public.is_admin()
  or ((public.can_approve() or public.can_scan()) and public.can_see_emp(emp_id))
  or (emp_id = public.my_emp() and status = 'pending')
);
create policy approvals_update on public.approvals for update to authenticated
  using (public.is_admin() or public.can_decide_for(emp_id))
  with check (public.is_admin() or public.can_decide_for(emp_id));
create policy approvals_delete on public.approvals for delete to authenticated using (public.is_admin());

-- sign-offs
create policy signoffs_read on public.signoffs for select to authenticated using (public.can_see_emp(emp_id));
create policy signoffs_write on public.signoffs for all to authenticated
  using (public.is_admin() or public.can_decide_for(emp_id))
  with check (public.is_admin() or public.can_decide_for(emp_id));

-- scans: people in scope; unrecognised badges only for admins and whoever scanned them
create policy scans_read on public.scans for select to authenticated using (
  case when emp_id is null then public.is_admin() or by_user = auth.uid() else public.can_see_emp(emp_id) end
);
create policy scans_insert on public.scans for insert to authenticated with check (
  public.is_admin() or (public.can_scan() and by_user = auth.uid() and (emp_id is null or public.can_see_emp(emp_id)))
);
create policy scans_update on public.scans for update to authenticated
  using (public.is_admin() or ((public.can_scan() or public.can_approve()) and public.can_see_emp(emp_id)))
  with check (public.is_admin() or ((public.can_scan() or public.can_approve()) and public.can_see_emp(emp_id)));
create policy scans_delete on public.scans for delete to authenticated
  using (public.is_admin() or (public.can_scan() and public.can_see_emp(emp_id)));

-- ---------- functions the app calls ----------

-- Current date and minute in the company time zone.
create or replace function public.company_now(out d date, out m int)
language sql stable security definer set search_path = public as $$
  select (now() at time zone tz)::date,
         (extract(hour from now() at time zone tz) * 60 + extract(minute from now() at time zone tz))::int
  from (select coalesce((select timezone from public.app_settings where id = 1), 'Asia/Dubai') as tz) s
$$;

-- Employee check in / check out / break, stamped with server time.
create or replace function public.self_mark(p_kind text, p_loc jsonb default null)
returns public.attendance
language plpgsql security definer set search_path = public as $$
declare
  v_emp int := public.my_emp();
  v_d date; v_m int;
  r public.attendance;
begin
  if v_emp is null then raise exception 'Your account is not linked to an employee'; end if;
  select d, m into v_d, v_m from public.company_now();
  select * into r from public.attendance where emp_id = v_emp and date = v_d;

  if p_kind = 'in' then
    if found and r.type = 'work' then raise exception 'You are already checked in today'; end if;
    if found and r.type = 'leave' then raise exception 'You are on approved leave today'; end if;
    insert into public.attendance (emp_id, date, type, check_in, loc_in, demo)
    values (v_emp, v_d, 'work', v_m, p_loc, false)
    on conflict (emp_id, date) do update
      set type = 'work', check_in = excluded.check_in, check_out = null, break_start = null, break_end = null,
          loc_in = excluded.loc_in, loc_out = null, demo = false, updated_at = now()
    returning * into r;
  elsif p_kind = 'out' then
    if not found or r.type <> 'work' or r.check_out is not null then raise exception 'You are not checked in'; end if;
    update public.attendance
      set check_out = greatest(v_m, r.check_in + 1), loc_out = p_loc,
          break_end = case when r.break_start is not null and r.break_end is null then greatest(v_m, r.check_in + 1) else r.break_end end,
          updated_at = now()
      where emp_id = v_emp and date = v_d returning * into r;
  elsif p_kind = 'break_start' then
    if not found or r.type <> 'work' or r.check_out is not null or r.break_start is not null then raise exception 'Break cannot start now'; end if;
    update public.attendance set break_start = greatest(v_m, r.check_in), break_end = null, updated_at = now()
      where emp_id = v_emp and date = v_d returning * into r;
  elsif p_kind = 'break_end' then
    if not found or r.break_start is null or r.break_end is not null then raise exception 'You are not on a break'; end if;
    update public.attendance set break_end = greatest(v_m, r.break_start + 1), updated_at = now()
      where emp_id = v_emp and date = v_d returning * into r;
  else
    raise exception 'Unknown action %', p_kind;
  end if;
  return r;
end $$;

-- Replace a lost badge: the old QR code stops working.
create or replace function public.reissue_badge(p_emp int) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not (public.my_role() in ('owner','hr','manager') and public.can_see_emp(p_emp)) then
    raise exception 'Not allowed';
  end if;
  update public.employees set badge_ver = badge_ver + 1 where id = p_emp returning badge_ver into v;
  return v;
end $$;

-- Registration check (called before sign-up, so it is open to anonymous users).
create or replace function public.check_registration(p_code text, p_email text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_emp public.employees;
begin
  select * into v_emp from public.employees where code = upper(trim(p_code));
  if not found then return 'no_employee'; end if;
  if exists (select 1 from public.profiles where emp_id = v_emp.id) then return 'has_login'; end if;
  if exists (select 1 from auth.users where lower(email) = lower(trim(p_email))) then return 'email_taken'; end if;
  return 'ok';
end $$;

-- New auth user: self-registration links the account to an employee number.
-- Accounts created by HR through the admin-users Edge Function write their own profile.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_code text := new.raw_user_meta_data ->> 'emp_code';
  v_emp public.employees;
begin
  if v_code is null then return new; end if;
  select * into v_emp from public.employees where code = upper(trim(v_code));
  if not found then raise exception 'Employee number not found'; end if;
  if exists (select 1 from public.profiles where emp_id = v_emp.id) then
    raise exception 'This employee number already has an account';
  end if;
  insert into public.profiles (id, email, name, role, emp_id, offices, perms)
  values (new.id, lower(new.email), v_emp.name, 'employee', v_emp.id, array[v_emp.office_id],
          '{"loc":1,"ot":1,"exp":0,"apr":0,"scan":0}'::jsonb);
  -- The employee now marks their own attendance; drop today's generated placeholder.
  delete from public.attendance a using public.company_now() n
   where a.emp_id = v_emp.id and a.date = n.d and a.demo and a.type <> 'work';
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- grants ----------
-- Signed-in users reach the tables through the Data API; the RLS policies above
-- decide which rows. Signed-out visitors (anon) get no table access at all.
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke execute on function public.check_registration(text, text) from public;
grant execute on function public.check_registration(text, text) to anon, authenticated;
revoke execute on function public.self_mark(text, jsonb) from public, anon;
grant execute on function public.self_mark(text, jsonb) to authenticated;
revoke execute on function public.reissue_badge(int) from public, anon;
grant execute on function public.reissue_badge(int) to authenticated;
