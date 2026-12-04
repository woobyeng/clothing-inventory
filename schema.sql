begin;
create table public.staff (id uuid primary key references auth.users, role text not null check(role in ('owner','admin','customer')));
create unique index one_admin on public.staff(role) where role='admin';
create unique index one_owner on public.staff(role) where role='owner';
create table public.stock (
 id uuid primary key default gen_random_uuid(), product text not null check(length(trim(product)) between 1 and 100),
 size text not null check(length(trim(size)) between 1 and 30), quantity integer not null check(quantity>=0), unique(product,size)
);
create table public.addresses (
 id uuid primary key default gen_random_uuid(), recipient text not null, phone text not null, address text not null,
 check(length(trim(recipient)) between 1 and 100 and length(trim(phone)) between 1 and 40 and length(trim(address)) between 1 and 300)
);
create table public.orders (
 id uuid primary key, owner uuid not null references auth.users,
 recipient text not null, phone text not null, address text not null,
 status text not null default 'pending' check(status in ('pending','shipped','cancelled')),
 created_at timestamptz not null default now(),
 check(length(trim(recipient)) between 1 and 100 and length(trim(phone)) between 1 and 40 and length(trim(address)) between 1 and 300)
);
create index orders_owner_date on public.orders(owner,created_at desc);
create table public.order_items (
 order_id uuid references public.orders, stock_id uuid references public.stock,
 product text not null, size text not null, quantity integer not null check(quantity>0), primary key(order_id,stock_id)
);
alter table public.staff enable row level security;
alter table public.stock enable row level security;
alter table public.addresses enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
revoke all on public.staff,public.stock,public.addresses,public.orders,public.order_items from anon,authenticated;
grant select on public.staff,public.stock,public.addresses,public.orders,public.order_items to authenticated;
grant insert on public.stock,public.addresses to authenticated;
grant update(quantity) on public.stock to authenticated;
create policy read_staff on public.staff for select to authenticated using(id=(select auth.uid()));
create policy read_stock on public.stock for select to authenticated using(exists(select 1 from public.staff));
create policy add_stock on public.stock for insert to authenticated with check(exists(select 1 from public.staff where role in ('owner','admin')));
create policy update_stock on public.stock for update to authenticated using(exists(select 1 from public.staff where role in ('owner','admin')));
create policy read_addresses on public.addresses for select to authenticated using(exists(select 1 from public.staff where role in ('owner','admin')));
create policy add_address on public.addresses for insert to authenticated with check(exists(select 1 from public.staff where role in ('owner','admin')));
create policy read_orders on public.orders for select to authenticated using(exists(select 1 from public.staff where role in ('owner','admin') or id=owner));
create policy read_items on public.order_items for select to authenticated using(exists(select 1 from public.orders where id=order_id));

create function public.submit_order(request_id uuid, recipient_name text, contact text, delivery_address text, lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 line record;
 item public.stock%rowtype;
 inserted uuid;
begin
 if not exists(select 1 from public.staff where id=auth.uid()) then raise exception '사용 권한이 없습니다.'; end if;
 if lines is null or jsonb_typeof(lines)<>'array' then raise exception '상품을 선택해 주세요.'; end if;
 if jsonb_array_length(lines) not between 1 and 200 then raise exception '상품을 1개 이상 선택해 주세요.'; end if;
 if exists(select 1 from jsonb_to_recordset(lines) as x(id uuid, qty integer)
   where id is null or qty is null or qty not between 1 and 1000000) then raise exception '수량을 확인해 주세요.'; end if;
 insert into public.orders(id,owner,recipient,phone,address)
 values(request_id,auth.uid(),trim(recipient_name),trim(contact),trim(delivery_address))
 on conflict(id) do nothing returning id into inserted;
 if inserted is null then
   if exists(select 1 from public.orders where id=request_id and owner=auth.uid()) then return request_id; end if;
   raise exception '요청 번호가 이미 사용 중입니다.';
 end if;
 for line in select id, sum(qty)::integer as qty from jsonb_to_recordset(lines) as x(id uuid,qty integer) group by id order by id loop
   update public.stock set quantity=quantity-line.qty where id=line.id and quantity>=line.qty returning * into item;
   if not found then
     select * into item from public.stock where id=line.id;
     raise exception '재고를 확인해 주세요. %', coalesce(item.product || ' / ' || item.size, '');
   end if;
   insert into public.order_items values(request_id,item.id,item.product,item.size,line.qty);
 end loop;
 return request_id;
end;
$$;

create function public.finish_orders(order_ids uuid[], next_status text)
returns integer language plpgsql security definer set search_path='' as $$
declare
 changed uuid[];
begin
 if not exists(select 1 from public.staff where id=auth.uid() and role in ('owner','admin')) then raise exception '관리자 권한이 필요합니다.'; end if;
 if next_status is null or next_status not in ('shipped','cancelled') then raise exception '배송 상태를 확인해 주세요.'; end if;
 perform id from public.orders where id=any(order_ids) order by id for update;
 with updates as (
   update public.orders set status=next_status where id=any(order_ids) and status='pending' returning id
 )
 select array(select id from updates) into changed;
 if next_status='cancelled' then
   perform id from public.stock where id in (select stock_id from public.order_items where order_id=any(changed)) order by id for update;
   update public.stock s set quantity=s.quantity+items.qty
   from (select stock_id,sum(quantity)::integer qty from public.order_items where order_id=any(changed) group by stock_id) items
   where s.id=items.stock_id;
 end if;
 return cardinality(changed);
end;
$$;
revoke all on function public.submit_order(uuid,text,text,text,jsonb), public.finish_orders(uuid[],text) from public,anon,authenticated;
grant execute on function public.submit_order(uuid,text,text,text,jsonb), public.finish_orders(uuid[],text) to authenticated;
commit;

