-- NEC payroll: the monthly salary sheet, made from attendance.
--
--   companies               the visa company each person is under (DXB, AUH, NEC-TECH, ARBAB)
--   designations            one fixed list of job titles, so people can be grouped
--   sites.type, .client     office, camp, yard, workshop, own project or rental (and its client)
--   workers.company_id,
--     .designation_id,
--     .pay_section          which block of the salary sheet the person is in: 'office' or 'site'
--   salary_packages         Basic, Transport, Housing, Mess, labour-contract salary and WPS amount,
--                           each from a start month, so a raise never changes an earlier month
--   payroll_months          one row per month: draft, or final with the sheet frozen in "snapshot"
--   payroll_entries         what the accounts team types each month: deductions, adjustments,
--                           amount already paid, WPS / cash / difference, remark
--   payroll_line_overrides  per person and site: days, mess days, extra and holiday overtime hours
--                           when they should not come from attendance
--
-- Salaries are only visible to the Owner and admins. The hourly pay_rates table is replaced.

-- ---------- companies ----------
create table public.companies (
  id         uuid primary key default gen_random_uuid(),
  code       text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{0,15}$'),
  name       text not null default '' check (char_length(name) <= 120),
  sort       int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index companies_code_key on public.companies (upper(code));

-- ---------- designations ----------
create table public.designations (
  id      uuid primary key default gen_random_uuid(),
  name    text not null check (char_length(btrim(name)) between 1 and 80),
  name_ar text not null default '' check (char_length(name_ar) <= 80),
  sort    int not null default 0,
  active  boolean not null default true
);
create unique index designations_name_key on public.designations (lower(btrim(name)));

-- ---------- sites ----------
alter table public.sites
  add column type   text not null default 'project' check (type in ('office', 'camp', 'yard', 'workshop', 'project', 'rental')),
  add column client text not null default '' check (char_length(client) <= 80);

-- ---------- workers ----------
alter table public.workers
  add column company_id     uuid references public.companies (id) on delete set null,
  add column designation_id uuid references public.designations (id) on delete set null,
  add column pay_section    text not null default 'site' check (pay_section in ('office', 'site'));
create index workers_company_idx on public.workers (company_id);
create index workers_designation_idx on public.workers (designation_id);

-- The designation is the job title shown everywhere (cards, reception, exports), so "trade"
-- follows it. People without a designation keep their typed trade.
create or replace function public.worker_designation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.designation_id is not null then
    new.trade := coalesce((select name from public.designations where id = new.designation_id), new.trade);
  end if;
  return new;
end $$;
create trigger workers_designation before insert or update of designation_id, trade on public.workers
  for each row execute function public.worker_designation();

create or replace function public.designation_renamed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.workers set trade = new.name where designation_id = new.id and trade is distinct from new.name;
  return null;
end $$;
create trigger designations_renamed after update of name on public.designations
  for each row execute function public.designation_renamed();

-- ---------- salary packages ----------
create table public.salary_packages (
  id              bigint generated always as identity primary key,
  worker_id       bigint not null references public.workers (id) on delete cascade,
  starts          date not null check (extract(day from starts) = 1),
  basic           numeric(10, 2) not null default 0 check (basic between 0 and 1000000),
  transport       numeric(10, 2) not null default 0 check (transport between 0 and 1000000),
  housing         numeric(10, 2) not null default 0 check (housing between 0 and 1000000),
  mess            numeric(10, 2) not null default 0 check (mess between 0 and 1000000),
  -- true: Basic covers 26 days of 8 normal + 2 overtime hours (the sheet's 273 hours).
  -- false: Basic is for normal hours only, with no built-in overtime (some office staff).
  ot_in_basic     boolean not null default true,
  contract_salary numeric(10, 2) not null default 0 check (contract_salary between 0 and 1000000),
  wps             numeric(10, 2) not null default 0 check (wps between 0 and 1000000),
  note            text check (char_length(note) <= 300),
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid(),
  unique (worker_id, starts)
);

-- ---------- payroll months ----------
create table public.payroll_months (
  month         date primary key check (extract(day from month) = 1),
  status        text not null default 'draft' check (status in ('draft', 'final')),
  snapshot      jsonb,
  final_at      timestamptz,
  final_by      uuid,
  final_by_name text,
  note          text check (char_length(note) <= 500),
  updated_at    timestamptz not null default now(),
  constraint payroll_final_has_snapshot check (status = 'draft' or snapshot is not null)
);

create table public.payroll_entries (
  month      date not null references public.payroll_months (month) on delete cascade,
  worker_id  bigint not null references public.workers (id) on delete cascade,
  training   numeric(10, 2) not null default 0 check (training between 0 and 1000000),
  insurance  numeric(10, 2) not null default 0 check (insurance between 0 and 1000000),
  advance    numeric(10, 2) not null default 0 check (advance between 0 and 1000000),
  mess_ded   numeric(10, 2) not null default 0 check (mess_ded between 0 and 1000000),
  adj_plus   numeric(10, 2) not null default 0 check (adj_plus between 0 and 1000000),
  adj_minus  numeric(10, 2) not null default 0 check (adj_minus between 0 and 1000000),
  paid       numeric(10, 2) not null default 0 check (paid between 0 and 1000000),
  wps        numeric(10, 2) check (wps between 0 and 1000000),        -- null: the package's WPS amount
  cash       numeric(10, 2) check (cash between 0 and 1000000),
  difference numeric(10, 2) check (difference between -1000000 and 1000000),
  remark     text check (char_length(remark) <= 120),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (month, worker_id)
);

create table public.payroll_line_overrides (
  month      date not null references public.payroll_months (month) on delete cascade,
  worker_id  bigint not null references public.workers (id) on delete cascade,
  site_id    uuid not null references public.sites (id) on delete cascade,
  days       numeric(5, 2) check (days between 0 and 31),
  mess_days  numeric(5, 2) check (mess_days between 0 and 31),
  extra_ot   numeric(6, 2) check (extra_ot between 0 and 400),
  holiday_ot numeric(6, 2) check (holiday_ot between 0 and 400),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (month, worker_id, site_id)
);
create index payroll_entries_worker_idx on public.payroll_entries (worker_id);
create index payroll_line_overrides_worker_idx on public.payroll_line_overrides (worker_id);

-- A final month cannot change. Reopen it (status back to draft) first.
create or replace function public.guard_payroll_month() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status = 'final' and old.status = 'final'
     and (new.snapshot is distinct from old.snapshot or new.note is distinct from old.note) then
    raise exception 'month_locked';
  end if;
  if new.status = 'final' and old.status is distinct from 'final' then
    new.final_at := now();
    new.final_by := auth.uid();
    new.final_by_name := (select name from public.profiles where id = auth.uid());
  elsif new.status = 'draft' then
    new.snapshot := null; new.final_at := null; new.final_by := null; new.final_by_name := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger payroll_months_guard before insert or update on public.payroll_months
  for each row execute function public.guard_payroll_month();

create or replace function public.guard_payroll_rows() returns trigger
language plpgsql set search_path = public as $$
declare
  v_month date := case when tg_op = 'DELETE' then old.month else new.month end;
begin
  if exists (select 1 from public.payroll_months where month = v_month and status = 'final')
     or (tg_op = 'UPDATE' and exists (select 1 from public.payroll_months where month = old.month and status = 'final')) then
    raise exception 'month_locked';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger payroll_entries_guard before insert or update or delete on public.payroll_entries
  for each row execute function public.guard_payroll_rows();
create trigger payroll_line_overrides_guard before insert or update or delete on public.payroll_line_overrides
  for each row execute function public.guard_payroll_rows();

-- Fixing a day in a final month is refused. Every fix goes through edit_attendance, which
-- writes attendance_log in the same transaction, so checking here stops the whole fix.
-- Gate scans are still saved: they are what happened, and the final sheet is frozen anyway.
create or replace function public.guard_locked_day() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.payroll_months
             where month = date_trunc('month', new.day)::date and status = 'final') then
    raise exception 'month_locked';
  end if;
  return new;
end $$;
create trigger attendance_log_locked before insert on public.attendance_log
  for each row execute function public.guard_locked_day();

create or replace function public.touch_package() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger salary_packages_touch before insert or update on public.salary_packages
  for each row execute function public.touch_package();

-- ---------- access ----------
alter table public.companies enable row level security;
alter table public.designations enable row level security;
alter table public.salary_packages enable row level security;
alter table public.payroll_months enable row level security;
alter table public.payroll_entries enable row level security;
alter table public.payroll_line_overrides enable row level security;

create policy companies_read on public.companies for select to authenticated using ((select public.has_access()));
create policy companies_write on public.companies for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy designations_read on public.designations for select to authenticated using ((select public.has_access()));
create policy designations_write on public.designations for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy salary_packages_admin on public.salary_packages for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy payroll_months_admin on public.payroll_months for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy payroll_entries_admin on public.payroll_entries for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy payroll_line_overrides_admin on public.payroll_line_overrides for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.companies, public.designations, public.salary_packages, public.payroll_months,
  public.payroll_entries, public.payroll_line_overrides from anon, authenticated;
grant select on public.companies, public.designations to authenticated;
grant insert, update, delete on public.companies, public.designations to authenticated;
grant select, insert, update, delete on public.salary_packages, public.payroll_months,
  public.payroll_entries, public.payroll_line_overrides to authenticated;
revoke all on sequence public.salary_packages_id_seq from anon, authenticated;

revoke execute on function public.worker_designation(), public.designation_renamed(), public.guard_payroll_month(),
  public.guard_payroll_rows(), public.guard_locked_day(), public.touch_package() from public, anon, authenticated;

-- ---------- the hourly rates are replaced by salary packages ----------
drop table if exists public.pay_rates;
