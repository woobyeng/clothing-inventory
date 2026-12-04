do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='stock'
  ) then
    alter publication supabase_realtime add table public.stock;
  end if;
end;
$$;
