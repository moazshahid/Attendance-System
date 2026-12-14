-- Who can see and change what (Row Level Security).
--
--   owner   everything; cannot be removed or changed by anyone else
--   hr      everything, including giving access to other people
--   staff   only the sites they were given, and only what they were allowed:
--             can_scan     scan cards at the gate
--             can_view     see workers and attendance
--             can_edit     fix attendance (each change is recorded with a reason)
--             can_workers  add and edit workers, print and replace cards
--             can_export   download reports
--
-- Attendance is never written directly: only record_scan() and edit_attendance() change it.

-- ---------- helpers (security definer so policies can read profiles) ----------
create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role in ('owner', 'hr'))
$$;

-- Sites where the signed-in person has a permission ('scan', 'view', 'edit', 'workers',
-- 'export', or 'any' for scan or view). Owner and HR get every site.
create or replace function public.my_sites(perm text) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  ok boolean;
begin
  select * into p from public.profiles where id = auth.uid() and active;
  if not found then return '{}'; end if;
  if p.role in ('owner', 'hr') then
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

-- ---------- turn on RLS ----------
alter table public.app_settings   enable row level security;
alter table public.sites          enable row level security;
alter table public.workers        enable row level security;
alter table public.badge_tokens   enable row level security;
alter table public.attendance     enable row level security;
alter table public.scans          enable row level security;
alter table public.attendance_log enable row level security;
alter table public.holidays       enable row level security;
alter table public.profiles       enable row level security;

-- settings, sites, holidays: everyone with access reads; Owner and HR change
create policy settings_read  on public.app_settings for select to authenticated using ((select public.has_access()));
create policy settings_write on public.app_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy sites_read  on public.sites for select to authenticated using ((select public.has_access()));
create policy sites_write on public.sites for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy holidays_read  on public.holidays for select to authenticated using ((select public.has_access()));
create policy holidays_write on public.holidays for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- workers: seen by anyone who scans or views their site; changed by people with can_workers there
create policy workers_read on public.workers for select to authenticated
  using (site_id = any ((select public.my_sites('any'))::uuid[]));
create policy workers_insert on public.workers for insert to authenticated
  with check (site_id = any ((select public.my_sites('workers'))::uuid[]));
create policy workers_update on public.workers for update to authenticated
  using (site_id = any ((select public.my_sites('workers'))::uuid[]))
  with check (site_id = any ((select public.my_sites('workers'))::uuid[]));
create policy workers_delete on public.workers for delete to authenticated
  using ((select public.is_admin()));

-- card tokens: for printing cards and for the gate phone's offline list
create policy badge_tokens_read on public.badge_tokens for select to authenticated using (
  exists (select 1 from public.workers w where w.id = worker_id
          and (w.site_id = any ((select public.my_sites('workers'))::uuid[]) or w.site_id = any ((select public.my_sites('scan'))::uuid[])))
);

-- attendance: the worker's site, or the site where they scanned in
create policy attendance_read on public.attendance for select to authenticated using (
  in_site = any ((select public.my_sites('view'))::uuid[])
  or exists (select 1 from public.workers w where w.id = worker_id and w.site_id = any ((select public.my_sites('view'))::uuid[]))
);

-- scans: people who view the site, and the guard who made the scan
create policy scans_read on public.scans for select to authenticated using (
  site_id = any ((select public.my_sites('view'))::uuid[]) or by_user = (select auth.uid())
);

create policy attendance_log_read on public.attendance_log for select to authenticated using (
  exists (select 1 from public.workers w where w.id = worker_id and w.site_id = any ((select public.my_sites('view'))::uuid[]))
);

-- profiles: yourself, or everyone for Owner and HR. Accounts are created and removed
-- only by the admin-users Edge Function.
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update on public.profiles for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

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
     and (new.role, new.active, new.all_sites, new.sites, new.can_scan, new.can_view, new.can_edit, new.can_workers, new.can_export)
         is distinct from
         (old.role, old.active, old.all_sites, old.sites, old.can_scan, old.can_view, old.can_edit, old.can_workers, old.can_export) then
    raise exception 'You cannot change your own access. Ask another HR person or the Owner.';
  end if;
  if new.role in ('owner', 'hr') then
    new.all_sites := true; new.can_scan := true; new.can_view := true;
    new.can_edit := true; new.can_workers := true; new.can_export := true;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

-- ---------- grants ----------
-- Supabase gives new tables to anon and authenticated by default; take that back and
-- grant only what the policies above are written for.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select on all tables in schema public to authenticated;
grant update on public.app_settings to authenticated;
grant insert, update, delete on public.sites, public.holidays, public.workers to authenticated;
grant update (name, role, all_sites, sites, can_scan, can_view, can_edit, can_workers, can_export, lang, active)
  on public.profiles to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.has_access(), public.is_admin(), public.my_sites(text) to authenticated;
