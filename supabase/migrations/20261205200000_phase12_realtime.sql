-- ============================================================
-- Somewhere Together — Phase 12
-- Migration: enable Supabase Realtime publication
--
-- 说明：
-- 1. 只把业务表加入 supabase_realtime publication。
-- 2. 不修改任何 RLS；Realtime 仍按现有 RLS 和 JWT 授权。
-- 3. 若 publication 不存在，则明确报错，避免 Realtime 静默失效。
-- ============================================================

do $$
declare
  v_table text;
  v_tables text[] := array[
    'worlds',
    'world_members',
    'profiles',
    'plants',
    'plant_care_logs',
    'pets',
    'pet_care_logs',
    'letters',
    'gifts',
    'memories',
    'activities',
    'notifications',
    'world_garden_decorations',
    'world_pet_decorations'
  ];
begin
  if not exists (
    select 1 from pg_catalog.pg_publication
    where pubname = 'supabase_realtime'
  ) then
    raise exception 'supabase_realtime_publication_missing'
      using errcode = 'P0001',
            hint = 'Enable Supabase Realtime or create the supabase_realtime publication before applying this migration.';
  end if;

  foreach v_table in array v_tables
  loop
    if not exists (
      select 1
      from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format(
        'alter publication supabase_realtime add table public.%I',
        v_table
      );
    end if;
  end loop;
end;
$$;
