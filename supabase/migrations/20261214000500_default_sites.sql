-- The company's starting sites. Owner and HR can rename, add or close sites in Settings.
insert into public.sites (name, city, sort) values
  ('Head Office', 'Dubai', 1),
  ('North Site', 'Ras Al Khaimah', 2),
  ('South Site', 'Abu Dhabi', 3),
  ('Warehouse', 'Sharjah', 4),
  ('Workshop', 'Al Ain', 5)
on conflict do nothing;
