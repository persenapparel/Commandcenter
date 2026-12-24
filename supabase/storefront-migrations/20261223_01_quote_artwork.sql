-- Quote pictures (Dec 23, 2026).
-- Lets a signed-in customer's Design Lab quote carry its pictures: a preview of each printed side and any
-- logo or photo they added. Files go to a new PRIVATE bucket, quote-artwork, in a folder named after the
-- customer's own user id. Customers can add files only to their own folder and read only their own files.
-- Owners (is_persen_admin) can read and delete every file. Nobody can change a file after upload.
-- Nothing public: the Command Center shows pictures through short-lived signed links.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quote-artwork', 'quote-artwork', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "quote artwork add own" on storage.objects;
create policy "quote artwork add own" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'quote-artwork'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(name) ~ '\.(png|jpe?g|webp)$'
  );

drop policy if exists "quote artwork read" on storage.objects;
create policy "quote artwork read" on storage.objects for select to authenticated
  using (
    bucket_id = 'quote-artwork'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_persen_admin())
  );

drop policy if exists "quote artwork remove" on storage.objects;
create policy "quote artwork remove" on storage.objects for delete to authenticated
  using (bucket_id = 'quote-artwork' and public.is_persen_admin());

commit;
