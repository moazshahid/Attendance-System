-- Worker photos (for the card and for the guard to compare faces).
-- Private bucket. Files are stored as <worker id>/<random>.jpg.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('worker-photos', 'worker-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The worker a photo belongs to, from its path, or null.
create or replace function public.photo_worker_site(p_name text) returns uuid
language sql stable security definer set search_path = public as $$
  select w.site_id from public.workers w
   where w.id = case when (storage.foldername(p_name))[1] ~ '^\d{1,18}$'
                     then ((storage.foldername(p_name))[1])::bigint end
$$;
revoke execute on function public.photo_worker_site(text) from public, anon;
grant execute on function public.photo_worker_site(text) to authenticated;

create policy worker_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'worker-photos' and public.photo_worker_site(name) = any ((select public.my_sites('any'))::uuid[])
);
create policy worker_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'worker-photos' and public.photo_worker_site(name) = any ((select public.my_sites('workers'))::uuid[])
);
create policy worker_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'worker-photos' and public.photo_worker_site(name) = any ((select public.my_sites('workers'))::uuid[]))
  with check (bucket_id = 'worker-photos' and public.photo_worker_site(name) = any ((select public.my_sites('workers'))::uuid[]));
create policy worker_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'worker-photos' and public.photo_worker_site(name) = any ((select public.my_sites('workers'))::uuid[])
);
