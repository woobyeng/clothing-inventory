begin;
create table public.inventory_settings (
 id smallint primary key default 1 check (id = 1),
 low_stock_threshold integer not null default 3 check (low_stock_threshold between 0 and 1000000)
);
insert into public.inventory_settings default values;
alter table public.inventory_settings enable row level security;
revoke all on public.inventory_settings from anon, authenticated;
grant select on public.inventory_settings to authenticated;
grant update (low_stock_threshold) on public.inventory_settings to authenticated;
create policy read_inventory_settings on public.inventory_settings for select to authenticated
 using (exists(select 1 from public.staff));
create policy update_inventory_settings on public.inventory_settings for update to authenticated
 using (exists(select 1 from public.staff where role in ('owner','admin')))
 with check (exists(select 1 from public.staff where role in ('owner','admin')));
alter publication supabase_realtime add table public.inventory_settings;
commit;
