-- Rollback for 20261223_01_quote_artwork.sql. Run only if the owner asks to undo it.
-- Removes the three quote-artwork policies, so nobody (customers or the Command Center) can add or read
-- quote pictures any more. Files already uploaded stay in the bucket untouched, so no customer picture is
-- lost; to remove them too, empty the bucket in the dashboard (Storage -> quote-artwork) and then run:
--   delete from storage.buckets where id = 'quote-artwork';
-- Quote requests themselves are not touched.

begin;
drop policy if exists "quote artwork add own" on storage.objects;
drop policy if exists "quote artwork read" on storage.objects;
drop policy if exists "quote artwork remove" on storage.objects;
commit;
