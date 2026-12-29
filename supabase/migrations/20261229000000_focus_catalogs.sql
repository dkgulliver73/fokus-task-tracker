begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('focus-catalogs','focus-catalogs',false,26214400,array['application/gzip']);
create policy "Focus private product catalog" on storage.objects for all to authenticated
using (bucket_id='focus-catalogs' and name=(select auth.uid())::text || '/products.gz')
with check (bucket_id='focus-catalogs' and name=(select auth.uid())::text || '/products.gz');
commit;
