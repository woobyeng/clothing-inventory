begin;
create function public.register_stock(p_product text, p_size text, p_quantity integer, p_photo_path text default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
 product_name text := trim(p_product);
 size_name text := trim(p_size);
begin
 if not exists (select 1 from public.staff where role in ('owner','admin')) then
   raise exception '관리자 권한이 필요합니다.';
 end if;
 if product_name is null or length(product_name) not between 1 and 100 or size_name is null
    or length(size_name) not between 1 and 30 or p_quantity is null or p_quantity not between 0 and 1000000 then
   raise exception '상품명, 사이즈, 재고 수량을 확인해 주세요.';
 end if;
 if p_photo_path is not null and not exists (
   select 1 from storage.objects where bucket_id='product-photos' and name=p_photo_path
 ) then
   raise exception '업로드한 사진을 찾을 수 없습니다.';
 end if;
 insert into public.stock (product,size,quantity) values (product_name,size_name,p_quantity);
 if p_photo_path is not null then
   insert into public.product_photos (product,object_path) values (product_name,p_photo_path)
   on conflict (product) do update set object_path=excluded.object_path,sample_sheet=null,sample_slot=null;
 end if;
exception when unique_violation then
 raise exception '이미 등록된 상품과 사이즈입니다. 재고 탭에서 수량을 수정해 주세요.';
end;
$$;
revoke all on function public.register_stock(text,text,integer,text) from public,anon,authenticated;
grant execute on function public.register_stock(text,text,integer,text) to authenticated;
commit;
