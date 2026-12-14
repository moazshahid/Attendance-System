-- Attendance for a construction company: tables.
--
-- Times are stored as timestamptz. "day" is the calendar date, in the company
-- time zone (app_settings.timezone), on which a shift started, so a night shift
-- that ends after midnight stays on the day it began.

-- ---------- company settings (one row) ----------
create table public.app_settings (
  id              int primary key default 1 check (id = 1),
  company_name    text not null default 'NEC' check (char_length(btrim(company_name)) between 1 and 80),
  company_name_ar text not null default '' check (char_length(company_name_ar) <= 80),
  -- Employee numbers are made as PREFIX-0001, PREFIX-0002 ...
  code_prefix     text not null default 'NEC' check (code_prefix ~ '^[A-Z0-9]{1,6}$'),
  timezone        text not null default 'Asia/Dubai',
  -- A second scan of the same card within this many minutes is ignored.
  dup_minutes     int  not null default 2 check (dup_minutes between 0 and 60),
  -- Working rules, in minutes. workDays is Sunday..Saturday.
  rules           jsonb not null default '{
    "shiftStart": 480, "lateAfter": 495, "normalMin": 480,
    "breakMin": 60, "autoBreakAfter": 300, "halfBelow": 240,
    "otBlock": 30, "rateWork": 1.5, "rateOff": 2,
    "workDays": [false, true, true, true, true, true, true]
  }'::jsonb,
  updated_at      timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

-- ---------- sites ----------
create table public.sites (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  city       text not null default '' check (char_length(city) <= 80),
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create unique index sites_name_key on public.sites (lower(btrim(name)));

-- ---------- workers ----------
-- Workers do not sign in. They carry a printed card with a QR code.
create sequence public.worker_no_seq;
create table public.workers (
  id         bigint generated always as identity primary key,
  code       text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{0,23}$'),
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  site_id    uuid not null references public.sites (id),
  trade      text not null default '' check (char_length(trade) <= 80),
  id_number  text check (char_length(id_number) <= 40),
  phone      text check (char_length(phone) <= 30),
  photo_path text check (char_length(photo_path) <= 200),
  status     text not null default 'active' check (status in ('active', 'left')),
  joined_on  date,
  left_on    date,
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create index workers_site_idx on public.workers (site_id);

-- The secret on each card. Replacing a card switches the old token off, so a
-- lost or copied card stops working; the old token is kept to recognise it.
create table public.badge_tokens (
  token      text primary key default replace(gen_random_uuid()::text, '-', ''),
  worker_id  bigint not null references public.workers (id) on delete cascade,
  active     boolean not null default true,
  issued_at  timestamptz not null default now(),
  issued_by  uuid default auth.uid(),
  revoked_at timestamptz
);
create unique index badge_tokens_one_active on public.badge_tokens (worker_id) where active;
create index badge_tokens_worker_idx on public.badge_tokens (worker_id);

-- ---------- attendance: one row per worker per day ----------
create table public.attendance (
  worker_id  bigint not null references public.workers (id) on delete cascade,
  day        date not null,
  kind       text not null default 'work' check (kind in ('work', 'leave', 'absent')),
  leave_type text check (char_length(leave_type) <= 40),
  check_in   timestamptz,
  check_out  timestamptz,
  in_site    uuid references public.sites (id) on delete set null,
  out_site   uuid references public.sites (id) on delete set null,
  in_src     text check (in_src in ('scan', 'number', 'offline', 'edit')),
  out_src    text check (out_src in ('scan', 'number', 'offline', 'edit')),
  edited     boolean not null default false,
  note       text check (char_length(note) <= 300),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (worker_id, day),
  constraint attendance_work_has_in check (kind <> 'work' or check_in is not null),
  constraint attendance_other_no_times check (kind = 'work' or (check_in is null and check_out is null)),
  constraint attendance_out_after_in check (check_out is null or check_out > check_in),
  constraint attendance_shift_length check (check_out is null or check_out - check_in <= interval '24 hours')
);
create index attendance_day_idx on public.attendance (day);
create index attendance_open_idx on public.attendance (worker_id, check_in) where check_out is null and check_in is not null;

-- ---------- every scan at a gate, kept as evidence ----------
create table public.scans (
  id          uuid primary key,            -- made by the phone, so a retried upload is saved once
  worker_id   bigint references public.workers (id) on delete cascade,
  site_id     uuid references public.sites (id) on delete set null,
  action      text not null check (action in ('in', 'out', 'back_in', 'duplicate', 'unknown', 'replaced', 'left')),
  at          timestamptz not null,        -- the time that counts
  device_at   timestamptz,                 -- the phone's own clock, for checking offline scans
  received_at timestamptz not null default now(),
  offline     boolean not null default false,
  method      text not null default 'qr' check (method in ('qr', 'number')),
  other_site  boolean not null default false,  -- the worker belongs to a different site
  by_user     uuid,
  by_name     text,
  raw         text                         -- only for cards that were not recognised
);
create index scans_at_idx on public.scans (at);
create index scans_worker_idx on public.scans (worker_id, at);
create index scans_by_idx on public.scans (by_user, at);

-- ---------- history of manual changes to attendance ----------
create table public.attendance_log (
  id        bigint generated always as identity primary key,
  worker_id bigint not null references public.workers (id) on delete cascade,
  day       date not null,
  before    jsonb,
  after     jsonb,
  reason    text not null,
  by_user   uuid,
  by_name   text,
  at        timestamptz not null default now()
);
create index attendance_log_worker_idx on public.attendance_log (worker_id, day);

-- ---------- holidays ----------
create table public.holidays (
  id        uuid primary key default gen_random_uuid(),
  name      text not null check (char_length(btrim(name)) between 1 and 80),
  date_from date not null,
  date_to   date not null,
  yearly    boolean not null default false,
  sites     uuid[],                        -- null means every site
  check (date_to >= date_from and date_to - date_from <= 60)
);

-- ---------- people who can sign in (Owner, HR and staff such as guards) ----------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  role        text not null check (role in ('owner', 'hr', 'staff')),
  -- For staff: which sites, and what they may do there. Owner and HR can do everything.
  all_sites   boolean not null default false,
  sites       uuid[] not null default '{}',
  can_scan    boolean not null default false,
  can_view    boolean not null default false,
  can_edit    boolean not null default false,
  can_workers boolean not null default false,
  can_export  boolean not null default false,
  lang        text not null default 'en' check (lang in ('en', 'ar')),
  active      boolean not null default true,
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz,
  constraint profiles_view_needed check (role <> 'staff' or can_view or not (can_edit or can_workers or can_export))
);
create unique index profiles_one_owner on public.profiles ((true)) where role = 'owner';
create unique index profiles_email_key on public.profiles (lower(email));
