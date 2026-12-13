-- NEC Attendance: sample-data generator
--
-- The demo needs believable attendance for 100 people that stays current
-- without anyone typing it in. These functions generate it on the server:
--   demo_reset()  Owner/HR: wipe attendance and rebuild May 2026 + this month
--   demo_tick()   any signed-in user (the app calls it on load and every few
--                 minutes): fills days that passed since the last run and moves
--                 "today" forward, so people check in and out as the day goes on.
-- Rows written here carry demo = true. Real marks (self check-in, badge scans,
-- approved corrections) are never overwritten.

-- Deterministic pseudo-random number in [0,1) from a text seed.
create or replace function public.demo_rand(s text) returns double precision
language sql immutable as $$
  select ('x' || substr(md5(s), 1, 8))::bit(32)::bigint / 4294967296.0
$$;

create or replace function public.demo_hash(s text) returns bigint
language sql immutable as $$
  select ('x' || substr(md5(s), 1, 8))::bit(32)::bigint
$$;

create or replace function public.holiday_on(p_date date, p_office text) returns text
language sql stable set search_path = public as $$
  select h.name from public.holidays h
  where (h.offices is null or p_office = any (h.offices))
    and case when h.yearly
             then to_char(p_date, 'MM-DD') between to_char(h.date_from, 'MM-DD') and to_char(h.date_to, 'MM-DD')
             else p_date between h.date_from and h.date_to end
  limit 1
$$;

-- Default rules, also used by "Reset data" and "Reset to demo defaults".
create or replace function public.default_rules() returns jsonb
language sql immutable as $$
  select '{"shiftStart":480,"shiftEnd":1140,"lateAfter":495,"breakStart":780,"breakEnd":840,"autoBreakAfter":300,"normalMin":480,"otBlock":30,"otApproveAbove":180,"halfBelow":240,"rateWork":1.5,"rateOff":2,"workDays":[false,true,true,true,true,true,true]}'::jsonb
$$;

-- Overtime minutes (in whole blocks) for one attendance row, before approval caps.
create or replace function public.ot_full(a public.attendance, rules jsonb, off boolean) returns int
language plpgsql immutable as $$
declare gross int; br int; net int; blk int := (rules ->> 'otBlock')::int;
begin
  if a.type <> 'work' or a.check_in is null or a.check_out is null then return 0; end if;
  gross := greatest(0, a.check_out - a.check_in);
  if a.break_start is not null then
    br := greatest(0, least(coalesce(a.break_end, a.break_start) - a.break_start, gross));
  else
    br := case when gross > (rules ->> 'autoBreakAfter')::int then (rules ->> 'breakEnd')::int - (rules ->> 'breakStart')::int else 0 end;
  end if;
  net := greatest(0, gross - br);
  if off then return (net / blk) * blk; end if;
  return (greatest(0, net - (rules ->> 'normalMin')::int) / blk) * blk;
end $$;

create or replace function public.demo_loc(seed text, lat double precision, lng double precision, p_out double precision) returns jsonb
language plpgsql immutable as $$
declare dist int; a double precision;
begin
  dist := round(case when public.demo_rand(seed || 'o') < p_out then 200 + public.demo_rand(seed || 'd') * 800
                     else 3 + public.demo_rand(seed || 'd') * 130 end);
  a := public.demo_rand(seed || 'a') * 6.283;
  return jsonb_build_object('dist', dist, 'src', 'gps',
    'lat', lat + cos(a) * dist / 111320.0,
    'lng', lng + sin(a) * dist / (111320.0 * cos(lat * pi() / 180)));
end $$;

-- One person's day. Returns a row with emp_id = null when there is nothing to record.
create or replace function public.demo_gen_day(e public.employees, o public.offices, d date, is_today boolean, now_m int)
returns public.attendance
language plpgsql stable set search_path = public as $$
declare
  r public.attendance;
  b text := e.id || '#' || d;
  hol text := public.holiday_on(d, e.office_id);
  wd boolean := extract(dow from d) <> 0;
  p_late double precision := 0.03 + public.demo_rand('p' || e.id || 'late') * 0.14;
  p_ot double precision := public.demo_rand('p' || e.id || 'ot');
  p_abs double precision := 0.01 + public.demo_rand('p' || e.id || 'abs') * 0.035;
  x double precision; u double precision; pw double precision;
  i int; outt int; o_ int; bs int; be int; miss boolean;
begin
  r.emp_id := e.id; r.date := d; r.demo := true; r.corrected := false; r.photo_flag := false; r.updated_at := now();
  if e.perfect then
    if hol is null and wd then
      r.type := 'work'; r.check_in := 480; r.check_out := 1140;
      r.loc_in := public.demo_loc(b || 'li', o.lat, o.lng, 0); r.loc_out := public.demo_loc(b || 'lo', o.lat, o.lng, 0);
      if is_today then
        if now_m < 480 then r.emp_id := null; return r; end if;
        if now_m < 1140 then r.check_out := null; r.loc_out := null; end if;
      end if;
      return r;
    end if;
    r.emp_id := null; return r;
  end if;
  if not wd or hol is not null then
    pw := case when hol is not null then 0.02 when e.office_id in ('WS','WH') then 0.07 else 0.02 end;
    if public.demo_rand(b || 'offw') < pw then
      i := 480 + floor(public.demo_rand(b || 'offi') * 60);
      o_ := i + 300 + floor(public.demo_rand(b || 'offo') * 240);
      if not is_today or i <= now_m then
        r.type := 'work'; r.check_in := i;
        r.check_out := case when is_today and o_ > now_m then null else o_ end;
        r.src := case when e.badge_only then 'scan' end;
        r.loc_in := public.demo_loc(b || 'li', o.lat, o.lng, 0.04);
        r.loc_out := case when r.check_out is null then null else public.demo_loc(b || 'lo', o.lat, o.lng, 0.03) end;
        return r;
      end if;
    end if;
    r.emp_id := null; return r;
  end if;
  x := public.demo_rand(b || 'x');
  if x < p_abs then
    if is_today then r.type := 'absent'; return r; end if;
    r.emp_id := null; return r;
  end if;
  if x < p_abs + 0.03 then
    r.type := 'leave';
    r.leave_type := (array['Sick leave','Casual leave','Annual leave'])[1 + floor(public.demo_rand(b || 'lv') * 3)::int];
    return r;
  end if;
  i := case when public.demo_rand(b || 'late') < p_late then 496 + floor(public.demo_rand(b || 'lt') * 75)
            else 470 + floor(public.demo_rand(b || 'ontime') * 24) end;
  if public.demo_rand(b || 'half') < 0.03 then
    i := 480 + floor(public.demo_rand(b || 'hi') * 20);
    outt := i + 170 + floor(public.demo_rand(b || 'ho') * 55);
  else
    u := public.demo_rand(b || 'u');
    if u < 0.42 - p_ot * 0.3 then outt := 1020 + floor(public.demo_rand(b || 'o1') * 25);
    elsif u < 0.86 - p_ot * 0.2 then outt := 1080 + floor(public.demo_rand(b || 'o2') * 70);
    elsif u < 0.96 then outt := 1150 + floor(public.demo_rand(b || 'o3') * 50);
    else outt := 1230 + floor(public.demo_rand(b || 'o4') * 120);
    end if;
  end if;
  if public.demo_rand(b || 'br') < 0.18 and outt > 870 then
    bs := 770 + floor(public.demo_rand(b || 'bs') * 45);
    be := bs + 30 + floor(public.demo_rand(b || 'be') * 50);
  end if;
  if is_today then
    if i > now_m then r.emp_id := null; return r; end if;
    o_ := case when outt <= now_m then outt end;
    if o_ is not null and bs is not null and be > o_ then bs := null; be := null; end if;
    if o_ is null and bs is not null then
      if bs > now_m then bs := null; be := null; elsif be > now_m then be := null; end if;
    end if;
  else
    miss := public.demo_rand(b || 'miss') < 0.018;
    o_ := case when miss then null else outt end;
    if miss then bs := null; be := null; end if;
  end if;
  r.type := 'work'; r.check_in := i; r.check_out := o_; r.break_start := bs; r.break_end := be;
  r.src := case when e.badge_only then 'scan' end;
  r.loc_in := public.demo_loc(b || 'li', o.lat, o.lng, 0.04);
  r.loc_out := case when o_ is null then null else public.demo_loc(b || 'lo', o.lat, o.lng, 0.03) end;
  return r;
end $$;

-- Generated scan-log entries for badge-only workers.
create or replace function public.demo_scans(p_from date, p_to date) returns void
language plpgsql set search_path = public as $$
begin
  update public.attendance a set photo_flag = true
   from public.employees e
   where e.id = a.emp_id and a.demo and a.type = 'work' and a.src = 'scan' and not a.corrected
     and a.date between p_from and p_to and public.demo_hash(a.emp_id || '' || a.date || 'pf') % 90 = 0;
  insert into public.scans (id, emp_id, date, t, kind, by_user, by_name, office_id, sim, method, result, flag, dist)
  select 'demo-' || a.emp_id || '-' || a.date || '-' || k.kind, a.emp_id, a.date,
         case when k.kind = 'in' then a.check_in else a.check_out end, k.kind, null,
         'Gate scanner · ' || o.name, e.office_id, true, 'qr', 'ok',
         k.kind = 'in' and a.photo_flag,
         ((case when k.kind = 'in' then a.loc_in else a.loc_out end) ->> 'dist')::int
    from public.attendance a
    join public.employees e on e.id = a.emp_id
    join public.offices o on o.id = e.office_id
    cross join (values ('in'), ('out')) k(kind)
   where a.demo and a.type = 'work' and a.src = 'scan' and not a.corrected
     and a.date between p_from and p_to
     and (k.kind = 'in' or a.check_out is not null)
  on conflict (id) do nothing;
end $$;

-- Pending approvals for extra overtime, and decisions for older ones.
create or replace function public.demo_ot(p_from date, p_to date, p_today date) returns void
language plpgsql set search_path = public as $$
declare rules jsonb := (select s.rules from public.app_settings s where s.id = 1);
begin
  insert into public.approvals (id, type, emp_id, date, status, created_by)
  select 'demo-ot-' || a.emp_id || '-' || a.date, 'ot', a.emp_id, a.date, 'pending', null
    from public.attendance a join public.employees e on e.id = a.emp_id
   where a.date between p_from and p_to and a.type = 'work' and a.check_out is not null
     and public.ot_full(a, rules,
           not coalesce((rules -> 'workDays' ->> extract(dow from a.date)::int)::boolean, false)
           or public.holiday_on(a.date, e.office_id) is not null) > (rules ->> 'otApproveAbove')::int
  on conflict do nothing;

  update public.approvals ap set
    status = case when public.demo_hash(ap.emp_id || '' || ap.date) % 10 < 8 then 'approved' else 'rejected' end,
    decision = case when public.demo_hash(ap.emp_id || '' || ap.date) % 10 < 8
      then jsonb_build_object('by', 'Office Manager, ' || o.name,
             'at', (ap.date + 1)::text || ' 09:' || lpad((10 + (public.demo_hash(ap.emp_id || '' || ap.date) % 10) * 3)::text, 2, '0'),
             'reason', 'Site deadline')
      else jsonb_build_object('by', 'Office Manager, ' || o.name, 'at', (ap.date + 1)::text || ' 09:40', 'reason', 'Not planned in advance') end
    from public.employees e join public.offices o on o.id = e.office_id
   where e.id = ap.emp_id and ap.id like 'demo-ot-%' and ap.status = 'pending'
     and ap.date between p_from and p_to and ap.date < p_today - 6;
end $$;

-- Correction requests: approved, rejected and waiting, like a real month.
create or replace function public.demo_corrections(p_from date, p_to date, p_today date) returns void
language plpgsql set search_path = public as $$
declare
  rec record; h int; v_out int; mgr text; created text; recent date;
  reason_out text[] := array['Forgot to check out when I left the site','Phone battery died before I left','App was not responding at closing time'];
  reason_in text[] := array['No phone signal at the gate in the morning','Checked in late by mistake, I was at my desk on time','Machine breakdown, I was at the site at 8:00 AM'];
begin
  recent := case when p_today < date '2026-06-01' then p_today - 5 else p_today - 14 end;
  for rec in
    select a.*, o.name as oname from public.attendance a
      join public.employees e on e.id = a.emp_id join public.offices o on o.id = e.office_id
     where a.demo and a.type = 'work' and a.date between p_from and p_to and a.date < p_today and not e.perfect
  loop
    h := public.demo_hash(rec.emp_id || '~' || rec.date) % 1000;
    mgr := 'Office Manager, ' || rec.oname;
    created := (rec.date + 1)::text || ' ' || lpad((9 + public.demo_hash(rec.emp_id || '' || rec.date) % 4)::text, 2, '0')
               || ':' || lpad((10 + public.demo_hash(rec.date || '' || rec.emp_id) % 40)::text, 2, '0');
    if rec.check_out is null then
      v_out := 1050 + h % 90;
      if rec.date >= recent then
        if h % 5 < 3 then
          insert into public.approvals (id, type, emp_id, date, old, nw, reason, status, created, created_by)
          values ('demo-c-' || rec.emp_id || '-' || rec.date, 'corr', rec.emp_id, rec.date,
                  jsonb_build_object('in', rec.check_in, 'out', null), jsonb_build_object('in', rec.check_in, 'out', v_out),
                  reason_out[h % 3 + 1], 'pending', created, null) on conflict do nothing;
        end if;
      elsif h % 10 < 7 then
        insert into public.approvals (id, type, emp_id, date, old, nw, reason, status, created, decision, created_by)
        values ('demo-c-' || rec.emp_id || '-' || rec.date, 'corr', rec.emp_id, rec.date,
                jsonb_build_object('in', rec.check_in, 'out', null), jsonb_build_object('in', rec.check_in, 'out', v_out),
                reason_out[h % 3 + 1], 'approved', created,
                jsonb_build_object('by', mgr, 'at', (rec.date + 2)::text || ' 10:' || lpad((10 + public.demo_hash(rec.emp_id || 'x' || rec.date) % 40)::text, 2, '0'), 'reason', ''),
                null) on conflict do nothing;
        update public.attendance set check_out = v_out, loc_out = loc_in, corrected = true
         where emp_id = rec.emp_id and date = rec.date;
      end if;
    -- Decisions are stamped two days after the day, so only older days get decided ones.
    elsif h < 12 and rec.date <= p_today - 3 then
      insert into public.approvals (id, type, emp_id, date, old, nw, reason, status, created, decision, created_by)
      values ('demo-c-' || rec.emp_id || '-' || rec.date, 'corr', rec.emp_id, rec.date,
              jsonb_build_object('in', rec.check_in + 40 + h % 50, 'out', rec.check_out), jsonb_build_object('in', rec.check_in, 'out', rec.check_out),
              reason_in[h % 3 + 1], 'approved', created,
              jsonb_build_object('by', mgr, 'at', (rec.date + 2)::text || ' 10:' || lpad((10 + public.demo_hash(rec.emp_id || 'x' || rec.date) % 40)::text, 2, '0'), 'reason', ''),
              null) on conflict do nothing;
      update public.attendance set corrected = true where emp_id = rec.emp_id and date = rec.date;
    elsif h >= 12 and h < 20 and rec.date <= p_today - 3 then
      insert into public.approvals (id, type, emp_id, date, old, nw, reason, status, created, decision, created_by)
      values ('demo-c-' || rec.emp_id || '-' || rec.date, 'corr', rec.emp_id, rec.date,
              jsonb_build_object('in', rec.check_in, 'out', rec.check_out), jsonb_build_object('in', greatest(470, rec.check_in - 60), 'out', rec.check_out),
              reason_in[(h + 1) % 3 + 1], 'rejected', created,
              jsonb_build_object('by', mgr, 'at', (rec.date + 2)::text || ' 11:20', 'reason', 'Gate register shows a later arrival time'),
              null) on conflict do nothing;
    elsif h < 60 and rec.date >= recent and rec.check_in > 495 then
      insert into public.approvals (id, type, emp_id, date, old, nw, reason, status, created, created_by)
      values ('demo-c-' || rec.emp_id || '-' || rec.date, 'corr', rec.emp_id, rec.date,
              jsonb_build_object('in', rec.check_in, 'out', rec.check_out), jsonb_build_object('in', 480, 'out', rec.check_out),
              reason_in[3], 'pending', created, null) on conflict do nothing;
    end if;
  end loop;
end $$;

-- Rows the gatekeeper cleared for today stay cleared until the day ends.
create table public.demo_skip (
  emp_id int not null references public.employees (id) on delete cascade,
  date   date not null,
  primary key (emp_id, date)
);
alter table public.demo_skip enable row level security;
create policy demo_skip_read on public.demo_skip for select to authenticated using (true);
create policy demo_skip_write on public.demo_skip for all to authenticated
  using (public.is_admin() or (public.can_scan() and public.can_see_emp(emp_id)))
  with check (public.is_admin() or (public.can_scan() and public.can_see_emp(emp_id)));

-- Past days, finished.
create or replace function public.demo_fill_range(p_from date, p_to date, p_today date) returns void
language plpgsql set search_path = public as $$
begin
  if p_from > p_to then return; end if;
  delete from public.scans where id like 'demo-%' and date between p_from and p_to;
  delete from public.approvals where id like 'demo-%' and date between p_from and p_to;
  delete from public.attendance where demo and date between p_from and p_to;
  insert into public.attendance
  select g.* from public.employees e
    join public.offices o on o.id = e.office_id
    cross join generate_series(p_from, p_to, interval '1 day') d
    cross join lateral public.demo_gen_day(e, o, d::date, false, 0) g
   where g.emp_id is not null
     and not exists (select 1 from public.attendance a where a.emp_id = e.id and a.date = d::date)
     and not exists (select 1 from public.demo_skip s where s.emp_id = e.id and s.date = d::date);
  perform public.demo_corrections(p_from, p_to, p_today);
  perform public.demo_ot(p_from, p_to, p_today);
  perform public.demo_scans(greatest(p_from, p_today - 7), p_to);
end $$;

-- Today, up to the current minute. People with their own login mark their own day.
create or replace function public.demo_live(p_today date, p_now int) returns void
language plpgsql set search_path = public as $$
begin
  delete from public.attendance a
   where a.demo and a.date = p_today
     and not exists (select 1 from public.profiles p where p.emp_id = a.emp_id);
  insert into public.attendance
  select g.* from public.employees e
    join public.offices o on o.id = e.office_id
    cross join lateral public.demo_gen_day(e, o, p_today, true, p_now) g
   where g.emp_id is not null
     and not exists (select 1 from public.profiles p where p.emp_id = e.id)
     and not exists (select 1 from public.attendance a where a.emp_id = e.id and a.date = p_today)
     and not exists (select 1 from public.demo_skip s where s.emp_id = e.id and s.date = p_today);
  perform public.demo_ot(p_today, p_today, p_today);
  perform public.demo_scans(p_today, p_today);
  update public.demo_state set live_date = p_today, live_minute = p_now where id = 1;
end $$;

-- Called by the app. Cheap when nothing changed.
create or replace function public.demo_tick() returns void
language plpgsql security definer set search_path = public as $$
declare v_d date; v_m int; st public.demo_state; v_from date;
begin
  if auth.uid() is null and current_user not in ('postgres', 'service_role') then return; end if;
  select d, m into v_d, v_m from public.company_now();
  select * into st from public.demo_state where id = 1;
  if st.filled_through is not null and st.filled_through >= v_d - 1
     and st.live_date = v_d and st.live_minute >= v_m - 4 then
    return;
  end if;
  perform pg_advisory_xact_lock(4242);
  select * into st from public.demo_state where id = 1;
  if st.filled_through is null then return; end if;  -- run demo_reset() first
  if st.filled_through < v_d - 1 then
    v_from := greatest(st.filled_through + 1, date_trunc('month', v_d)::date);
    perform public.demo_fill_range(v_from, v_d - 1, v_d);
    update public.demo_state set filled_through = v_d - 1 where id = 1;
  end if;
  perform public.demo_live(v_d, v_m);
end $$;

-- Owner / HR: back to the starting point.
create or replace function public.demo_reset() returns void
language plpgsql security definer set search_path = public as $$
declare v_d date; v_m int; v_month date;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only the Owner or HR Admin can reset the demo data';
  end if;
  perform pg_advisory_xact_lock(4242);
  select d, m into v_d, v_m from public.company_now();
  v_month := date_trunc('month', v_d)::date;

  delete from public.scans where true;
  delete from public.approvals where true;
  delete from public.signoffs where true;
  delete from public.attendance where true;
  delete from public.demo_skip where true;

  insert into public.app_settings (id, rules) values (1, public.default_rules())
  on conflict (id) do update set rules = excluded.rules, updated_at = now();

  insert into public.offices (id, name, city, lat, lng, radius, sort) values
    ('HO', 'Head Office', 'Dubai', 25.2048, 55.2708, 150, 1),
    ('NS', 'North Site', 'Ras Al Khaimah', 25.7895, 55.9432, 150, 2),
    ('SS', 'South Site', 'Abu Dhabi', 24.4539, 54.3773, 150, 3),
    ('WH', 'Warehouse', 'Sharjah', 25.3463, 55.4209, 150, 4),
    ('WS', 'Workshop', 'Al Ain', 24.2075, 55.7447, 150, 5)
  on conflict (id) do update set name = excluded.name, city = excluded.city, lat = excluded.lat,
    lng = excluded.lng, radius = excluded.radius, sort = excluded.sort;
  delete from public.offices o where o.id not in ('HO','NS','SS','WH','WS')
    and not exists (select 1 from public.employees e where e.office_id = o.id);
  update public.profiles set offices = array(select x from unnest(offices) x where exists (select 1 from public.offices o where o.id = x));

  delete from public.holidays where true;
  insert into public.holidays (id, name, date_from, date_to, yearly, offices) values
    ('h1', 'Eid holidays', '2026-05-26', '2026-05-29', false, null),
    ('h2', 'Public holiday (14 Aug)', '2026-08-14', '2026-08-14', true, null),
    ('h3', 'Public holiday (9 Nov)', '2026-11-09', '2026-11-09', true, null),
    ('h4', 'Public holiday (25 Dec)', '2026-12-25', '2026-12-25', true, null);

  update public.employees set badge_ver = 1 where badge_ver <> 1;

  insert into public.demo_state (id) values (1) on conflict (id) do nothing;

  perform public.demo_fill_range(date '2026-05-01', least(date '2026-05-31', v_d - 1), v_d);
  if v_month > date '2026-05-01' then
    perform public.demo_fill_range(v_month, v_d - 1, v_d);
  end if;
  update public.demo_state set filled_through = v_d - 1 where id = 1;
  perform public.demo_live(v_d, v_m);

  -- Most May timesheets were signed off by the office manager. 'seed' is replaced
  -- with the real totals signature the first time an approver opens the app.
  insert into public.signoffs (emp_id, ym, by_name, at, sig)
  select e.id, '2026-05', 'Office Manager, ' || o.name, '2026-06-02 11:' || lpad((public.demo_hash(e.id::text) % 60)::text, 2, '0'), 'seed'
    from public.employees e join public.offices o on o.id = e.office_id
   where v_d > date '2026-05-31' and public.demo_hash(e.id || 'sg') % 100 < 88;
end $$;

revoke all on public.demo_skip, public.demo_state from anon;
grant select, insert, update, delete on public.demo_skip to authenticated;
revoke execute on function public.demo_tick() from public, anon;
grant execute on function public.demo_tick() to authenticated;
revoke execute on function public.demo_reset() from public, anon;
grant execute on function public.demo_reset() to authenticated;
revoke execute on function public.demo_fill_range(date, date, date) from public, anon, authenticated;
revoke execute on function public.demo_live(date, int) from public, anon, authenticated;
revoke execute on function public.demo_corrections(date, date, date) from public, anon, authenticated;
revoke execute on function public.demo_ot(date, date, date) from public, anon, authenticated;
revoke execute on function public.demo_scans(date, date) from public, anon, authenticated;
