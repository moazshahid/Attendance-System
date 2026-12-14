-- SAMPLE DATA FOR TESTING. Do not run this on the real company's project.
-- Test sign-ins, all with the password LocalTest123:
--   owner@local.test         Owner (everything)
--   admin@local.test         Admin (same access as the Owner, e.g. for HR)
--   supervisor1@local.test   Site supervisor: North Site + Warehouse
--   supervisor2@local.test   Site supervisor: South Site
--   reception@local.test     Reception desk: employee sign-in only
-- Office employees sign in at reception with a PIN: 1001, 1002, ... in the order listed below.

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new)
select '00000000-0000-0000-0000-000000000000', v.id::uuid, 'authenticated', 'authenticated', v.email,
       extensions.crypt('LocalTest123', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
from (values
  ('10000000-0000-4000-a000-000000000001', 'owner@local.test'),
  ('10000000-0000-4000-a000-000000000002', 'admin@local.test'),
  ('10000000-0000-4000-a000-000000000003', 'supervisor1@local.test'),
  ('10000000-0000-4000-a000-000000000004', 'supervisor2@local.test'),
  ('10000000-0000-4000-a000-000000000005', 'reception@local.test')
) v(id, email);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u where u.email like '%@local.test';

select public.set_owner('owner@local.test', 'Owner');

insert into public.profiles (id, email, name, role, sites)
select v.id::uuid, v.email, v.name, v.role,
       coalesce((select array_agg(s.id) from public.sites s where s.name = any (v.site_names)), '{}')
from (values
  ('10000000-0000-4000-a000-000000000002', 'admin@local.test', 'Office Admin', 'admin', array[]::text[]),
  ('10000000-0000-4000-a000-000000000003', 'supervisor1@local.test', 'Shahid (North + Warehouse)', 'supervisor', array['North Site', 'Warehouse']),
  ('10000000-0000-4000-a000-000000000004', 'supervisor2@local.test', 'Ahmed (South Site)', 'supervisor', array['South Site']),
  ('10000000-0000-4000-a000-000000000005', 'reception@local.test', 'Reception Desk', 'reception', array[]::text[])
) v(id, email, name, role, site_names);

-- 40 sample workers, 8 per site.
insert into public.workers (name, site_id, trade, phone, joined_on)
select n.name, s.id, n.trade, '+97150' || lpad((1000000 + i * 7919 % 8999999)::text, 7, '0'), date '2025-01-01' + (i * 17 % 600)::int
from (select row_number() over () as i, name, trade, site from (values
  ('Mohammed Rafiq', 'Mason', 'Head Office'), ('Anil Kumar', 'Driver', 'Head Office'), ('Bilal Hussain', 'Storekeeper', 'Head Office'),
  ('Rajesh Nair', 'Electrician', 'Head Office'), ('Imran Khan', 'Helper', 'Head Office'), ('Suresh Babu', 'Plumber', 'Head Office'),
  ('Abdul Rahman', 'Foreman', 'Head Office'), ('Joseph Thomas', 'Carpenter', 'Head Office'),
  ('Muhammad Asif', 'Steel Fixer', 'North Site'), ('Ramesh Yadav', 'Mason', 'North Site'), ('Tariq Mahmood', 'Crane Operator', 'North Site'),
  ('Sanjay Patel', 'Helper', 'North Site'), ('Naveed Akhtar', 'Shuttering Carpenter', 'North Site'), ('Ganesh Rao', 'Helper', 'North Site'),
  ('Shahid Iqbal', 'Foreman', 'North Site'), ('Vijay Singh', 'Scaffolder', 'North Site'),
  ('Kamal Uddin', 'Mason', 'South Site'), ('Arjun Das', 'Painter', 'South Site'), ('Faisal Ali', 'Welder', 'South Site'),
  ('Prakash Sharma', 'Helper', 'South Site'), ('Zahid Hussain', 'Steel Fixer', 'South Site'), ('Manoj Kumar', 'Electrician', 'South Site'),
  ('Ahmed Raza', 'Foreman', 'South Site'), ('Dinesh Pillai', 'Plumber', 'South Site'),
  ('Usman Ghani', 'Forklift Operator', 'Warehouse'), ('Ravi Shankar', 'Loader', 'Warehouse'), ('Sajid Mehmood', 'Storekeeper', 'Warehouse'),
  ('Harish Menon', 'Loader', 'Warehouse'), ('Nasir Ahmed', 'Driver', 'Warehouse'), ('Sunil Verma', 'Helper', 'Warehouse'),
  ('Rashid Minhas', 'Security Guard', 'Warehouse'), ('Mahesh Gupta', 'Packer', 'Warehouse'),
  ('Kashif Javed', 'Mechanic', 'Workshop'), ('Babu Lal', 'Welder', 'Workshop'), ('Arif Hussain', 'Fabricator', 'Workshop'),
  ('Santosh Kumar', 'Painter', 'Workshop'), ('Waqar Younis', 'Electrician', 'Workshop'), ('Mukesh Rana', 'Helper', 'Workshop'),
  ('Javed Akram', 'Lathe Operator', 'Workshop'), ('Rakesh Joshi', 'Tool Keeper', 'Workshop')
) t(name, trade, site)) n
join public.sites s on s.name = n.site
order by n.i;


-- 8 office employees at Head Office. No QR card; they sign in at reception with a PIN.
insert into public.workers (name, site_id, trade, phone, joined_on, kind)
select n.name, s.id, n.trade, '+97155' || lpad((2000000 + n.i * 6151 % 7999999)::text, 7, '0'), date '2024-06-01' + (n.i * 41 % 500)::int, 'employee'
from (select row_number() over () as i, name, trade from (values
  ('Sara Khalid', 'Office Manager'), ('Omar Haddad', 'Accountant'), ('Priya Menon', 'HR Officer'),
  ('Hassan Ali', 'Quantity Surveyor'), ('Fatima Noor', 'Receptionist'), ('Daniel George', 'Project Engineer'),
  ('Ayesha Siddiqui', 'Purchasing Officer'), ('Karim Mansour', 'Site Coordinator')
) t(name, trade)) n
join public.sites s on s.name = 'Head Office'
order by n.i;

-- PINs 1001, 1002, ... for the employees in the order above.
insert into public.employee_pins (worker_id, pin_hash)
select w.id, extensions.crypt((1000 + row_number() over (order by w.id))::text, extensions.gen_salt('bf'))
from public.workers w where w.kind = 'employee';

-- Pay per hour in AED. Overtime rate = normal rate x the workday overtime factor in Settings (1.5).
insert into public.pay_rates (worker_id, hourly, ot_hourly)
select w.id, r.h, round(r.h * coalesce((select (rules->>'rateWork')::numeric from public.app_settings where id = 1), 1.5), 2)
from public.workers w
cross join lateral (select case when w.kind = 'employee' then 30 + (w.id * 13 % 40) else 8 + (w.id * 7 % 10) end::numeric as h) r;
-- Sample attendance for the last 20 days (today is added below). Mostly on time, some late,
-- a few absent, a couple of missing check-outs, no work on the weekly day off.
insert into public.attendance (worker_id, day, kind, leave_type, check_in, check_out, in_site, out_site, in_src, out_src)
select w.id, d.day,
       case when h % 100 < 4 then 'leave' else 'work' end,
       case when h % 100 < 4 then 'Sick leave' end,
       case when h % 100 < 4 then null else (d.day + make_interval(mins => 450 + (h % 50) + case when h % 9 = 0 then 25 else 0 end)) at time zone 'Asia/Dubai' end,
       case when h % 100 < 4 or h % 97 = 0 then null else (d.day + make_interval(mins => 1020 + (h % 90))) at time zone 'Asia/Dubai' end,
       case when h % 100 < 4 then null else w.site_id end,
       case when h % 100 < 4 or h % 97 = 0 then null else w.site_id end,
       case when h % 100 < 4 then null else 'scan' end,
       case when h % 100 < 4 or h % 97 = 0 then null else 'scan' end
from public.workers w
cross join lateral (
  select g::date as day from generate_series((now() at time zone 'Asia/Dubai')::date - 20, (now() at time zone 'Asia/Dubai')::date - 1, interval '1 day') g
) d
cross join lateral (select abs(hashtext(w.id::text || d.day::text)) as h) x
where extract(dow from d.day) <> 0          -- Sunday is the day off in the default rules
  and h % 100 >= 2;                          -- about 2% absent (no record)

-- Today so far, so the Today page looks like a working day: about 70% of workers checked in
-- this morning (6:45-7:45 AM, a few late), a few already checked out at noon. Only times that
-- are already past are added.
insert into public.attendance (worker_id, day, kind, check_in, check_out, in_site, out_site, in_src, out_src)
select w.id, t.day, 'work', (t.day + make_interval(mins => 405 + (h % 60) + case when h % 8 = 0 then 40 else 0 end)) at time zone 'Asia/Dubai',
       case when h % 10 = 0 and (t.day + time '12:00') at time zone 'Asia/Dubai' < now() then (t.day + time '12:00') at time zone 'Asia/Dubai' end,
       w.site_id,
       case when h % 10 = 0 and (t.day + time '12:00') at time zone 'Asia/Dubai' < now() then w.site_id end,
       'scan',
       case when h % 10 = 0 and (t.day + time '12:00') at time zone 'Asia/Dubai' < now() then 'scan' end
from public.workers w
cross join (select (now() at time zone 'Asia/Dubai')::date as day) t
cross join lateral (select abs(hashtext(w.id::text || 'today')) as h) x
where extract(dow from t.day) <> 0
  and h % 10 < 7
  and (t.day + make_interval(mins => 405 + (h % 60) + case when h % 8 = 0 then 40 else 0 end)) at time zone 'Asia/Dubai' < now();
