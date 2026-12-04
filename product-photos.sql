begin;
create table public.product_photos (
 product text primary key check(length(trim(product)) between 1 and 100),
 object_path text,
 sample_sheet text,
 sample_slot smallint,
 check (
   (object_path is not null and object_path ~ '^[0-9a-f]{64}$' and sample_sheet is null and sample_slot is null)
   or (object_path is null and sample_sheet is not null and sample_sheet in ('tops','bottoms') and sample_slot is not null and sample_slot between 0 and 9)
 )
);
alter table public.product_photos enable row level security;
revoke all on public.product_photos from anon,authenticated;
grant select,insert,update on public.product_photos to authenticated;
create policy product_photos_read on public.product_photos for select to authenticated
using (exists(select 1 from public.staff));
create policy product_photos_add on public.product_photos for insert to authenticated
with check (exists(select 1 from public.staff where role in ('owner','admin')));
create policy product_photos_change on public.product_photos for update to authenticated
using (exists(select 1 from public.staff where role in ('owner','admin')));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-photos','product-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy inventory_photos_read on storage.objects for select to authenticated
using (bucket_id='product-photos' and exists(select 1 from public.staff));
create policy inventory_photos_add on storage.objects for insert to authenticated
with check (bucket_id='product-photos' and name ~ '^[0-9a-f]{64}$' and exists(select 1 from public.staff where role in ('owner','admin')));
create policy inventory_photos_change on storage.objects for update to authenticated
using (bucket_id='product-photos' and exists(select 1 from public.staff where role in ('owner','admin')))
with check (bucket_id='product-photos' and name ~ '^[0-9a-f]{64}$' and exists(select 1 from public.staff where role in ('owner','admin')));
commit;
