-- NEC Attendance: tables
-- Times of day are stored as minutes after midnight (480 = 8:00 AM) in the
-- company time zone (app_settings.timezone). Dates are calendar dates in that zone.

create table public.offices (
  id             text primary key,
  name           text not null,
  city           text not null default '',
  lat            double precision not null,
  lng            double precision not null,
  radius         int not null default 150 check (radius >= 10),
  manager_emp_id int,
  sort           int not null default 0,
  created_at     timestamptz not null default now()
);

create table public.employees (
  id         int primary key,
  code       text not null unique,
  name       text not null,
  office_id  text not null references public.offices (id) on update cascade,
  title      text not null default '',
  sup_id     int references public.employees (id) on delete set null,
  idx        int not null default 0,
  badge_ver  int not null default 1,
  badge_only boolean not null default false,
  perfect    boolean not null default false
);
create index employees_office_idx on public.employees (office_id);
create index employees_sup_idx on public.employees (sup_id);

-- One row: the attendance rules every total is calculated from.
create table public.app_settings (
  id         int primary key default 1 check (id = 1),
  rules      jsonb not null,
  timezone   text not null default 'Asia/Dubai',
  updated_at timestamptz not null default now()
);

create table public.holidays (
  id        text primary key default ('h' || replace(gen_random_uuid()::text, '-', '')),
  name      text not null,
  date_from date not null,
  date_to   date not null,
  yearly    boolean not null default false,
  offices   text[],              -- null means every office
  check (date_to >= date_from)
);

-- A sign-in account. Linked 1:1 to auth.users.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  name       text not null,
  role       text not null check (role in ('owner','hr','manager','supervisor','gatekeeper','viewer','employee')),
  emp_id     int unique references public.employees (id) on delete set null,
  offices    text[] not null default '{}',
  perms      jsonb not null default '{}'::jsonb,
  note       text,
  is_test    boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.attendance (
  emp_id      int not null references public.employees (id) on delete cascade,
  date        date not null,
  type        text not null check (type in ('work','leave','absent')),
  leave_type  text,
  check_in    int,
  check_out   int,
  break_start int,
  break_end   int,
  loc_in      jsonb,
  loc_out     jsonb,
  src         text,
  corrected   boolean not null default false,
  photo_flag  boolean not null default false,
  demo        boolean not null default false,  -- written by the sample-data generator
  updated_at  timestamptz not null default now(),
  primary key (emp_id, date)
);
create index attendance_date_idx on public.attendance (date);

-- Correction requests and extra-overtime approvals.
create table public.approvals (
  id          text primary key default replace(gen_random_uuid()::text, '-', ''),
  type        text not null check (type in ('corr','ot')),
  emp_id      int not null references public.employees (id) on delete cascade,
  date        date not null,
  old         jsonb,
  nw          jsonb,
  reason      text,
  status      text not null default 'pending' check (status in ('pending','approved','rejected','void')),
  created     text,          -- 'YYYY-MM-DD HH:MM' in company time
  decision    jsonb,         -- { by, at, reason }
  created_by  uuid default auth.uid(),
  inserted_at timestamptz not null default now()
);
create unique index approvals_one_ot_per_day on public.approvals (emp_id, date) where type = 'ot';
create index approvals_emp_idx on public.approvals (emp_id);

-- Monthly sign-off. sig = normal/ot/paid totals at the moment of signing.
create table public.signoffs (
  emp_id  int not null references public.employees (id) on delete cascade,
  ym      text not null,
  by_name text not null,
  at      text not null,
  sig     text not null,
  primary key (emp_id, ym)
);

-- Badge scan log. Photos are small JPEG data URLs (demo); move them to Storage for production.
create table public.scans (
  id         text primary key default replace(gen_random_uuid()::text, '-', ''),
  emp_id     int references public.employees (id) on delete cascade,
  date       date not null,
  t          int not null,
  kind       text not null check (kind in ('in','out')),
  by_user    uuid,
  by_name    text,
  office_id  text,
  photo      text,
  sim        boolean not null default true,
  method     text not null default 'qr',
  result     text not null default 'ok',
  flag       boolean not null default false,
  dist       int,
  late       boolean,
  outside    boolean,
  created_at timestamptz not null default now()
);
create index scans_date_idx on public.scans (date);
create index scans_emp_idx on public.scans (emp_id);

-- Sample-data bookkeeping.
create table public.demo_state (
  id             int primary key default 1 check (id = 1),
  filled_through date,
  live_date      date,
  live_minute    int
);
