-- ============================================================
-- Somewhere Together — Phase 10
-- Migration: memories + Memory RPCs
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 回忆属于一个 World，创建者由 auth.uid() 决定。
-- 2. authenticated 只能 SELECT 当前 World 的回忆；所有写入通过 RPC。
-- 3. 回忆创建/删除都先锁 World，再锁回忆。
-- ============================================================

-- ------------------------------------------------------------
-- 1. memories
-- ------------------------------------------------------------
create table public.memories (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  title text not null,
  content text not null,
  memory_date date not null,
  category text not null default 'daily',
  created_at timestamptz not null default now(),
  constraint memories_title_length
    check (char_length(btrim(title)) between 1 and 40),
  constraint memories_content_length
    check (char_length(btrim(content)) between 1 and 4000),
  constraint memories_category_check
    check (category in ('daily', 'garden', 'pet', 'letter', 'gift'))
);

comment on table public.memories is
  'World 共同回忆；客户端只读，创建和删除只通过 create_memory() / delete_memory()。';
comment on column public.memories.memory_date is
  '回忆对应的日期，与创建时间 created_at 区分。';

create index memories_world_date_idx
  on public.memories (world_id, memory_date desc, created_at desc);

alter table public.memories enable row level security;

revoke all on table public.memories from anon, authenticated;
grant select on table public.memories to authenticated;

create policy memories_select_active_members
on public.memories
for select
to authenticated
using (public.is_active_world_member(world_id));

-- ------------------------------------------------------------
-- 2. create_memory()
-- ------------------------------------------------------------
create function public.create_memory(
  p_world_id uuid,
  p_title text,
  p_content text,
  p_memory_date date,
  p_category text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
  v_title text;
  v_content text;
  v_category text;
  v_memory_id uuid;
  v_created_at timestamptz;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

  -- 锁 World，再验证成员与状态
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.world_members m
    where m.world_id = p_world_id
      and m.user_id = v_user_id
      and m.status = 'active'
  ) then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  if v_world_status is distinct from 'active' then
    raise exception 'world_archived'
      using errcode = 'P0001';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if char_length(v_title) not between 1 and 40 then
    raise exception 'invalid_memory_title'
      using errcode = 'P0001';
  end if;

  v_content := btrim(coalesce(p_content, ''));
  if char_length(v_content) not between 1 and 4000 then
    raise exception 'invalid_memory_content'
      using errcode = 'P0001';
  end if;

  if p_memory_date is null then
    raise exception 'invalid_memory_date'
      using errcode = 'P0001';
  end if;

  v_category := btrim(coalesce(p_category, ''));
  if v_category not in ('daily', 'garden', 'pet', 'letter', 'gift') then
    raise exception 'invalid_memory_category'
      using errcode = 'P0001';
  end if;

  insert into public.memories (
    world_id,
    created_by,
    title,
    content,
    memory_date,
    category
  )
  values (
    p_world_id,
    v_user_id,
    v_title,
    v_content,
    p_memory_date,
    v_category
  )
  returning id, created_at
  into v_memory_id, v_created_at;

  return jsonb_build_object(
    'success', true,
    'memory', jsonb_build_object(
      'id', v_memory_id,
      'world_id', p_world_id,
      'created_by', v_user_id,
      'title', v_title,
      'content', v_content,
      'memory_date', p_memory_date,
      'category', v_category,
      'created_at', v_created_at
    )
  );
end;
$$;

alter function public.create_memory(uuid, text, text, date, text) owner to postgres;

comment on function public.create_memory(uuid, text, text, date, text) is
  '为当前 active World 创建一段回忆；created_by 由 auth.uid() 决定。';

revoke all on function public.create_memory(uuid, text, text, date, text) from public, anon;
grant execute on function public.create_memory(uuid, text, text, date, text) to authenticated;

-- ------------------------------------------------------------
-- 3. delete_memory()
-- ------------------------------------------------------------
create function public.delete_memory(p_memory_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_world_status text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

  select m.world_id
  into v_world_id
  from public.memories m
  where m.id = p_memory_id
    and exists (
      select 1
      from public.world_members wm
      where wm.world_id = m.world_id
        and wm.user_id = v_user_id
        and wm.status = 'active'
    );

  if not found then
    raise exception 'memory_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 World（L1）
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'memory_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 Memory（L2），重新读取
  perform 1
  from public.memories m
  where m.id = p_memory_id
    and m.world_id = v_world_id
  for update;

  if not found then
    raise exception 'memory_not_found'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.world_members m
    where m.world_id = v_world_id
      and m.user_id = v_user_id
      and m.status = 'active'
  ) then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  if v_world_status is distinct from 'active' then
    raise exception 'world_archived'
      using errcode = 'P0001';
  end if;

  delete from public.memories
  where id = p_memory_id;

  return jsonb_build_object(
    'success', true,
    'memory_id', p_memory_id
  );
end;
$$;

alter function public.delete_memory(uuid) owner to postgres;

comment on function public.delete_memory(uuid) is
  'active 成员删除当前 World 的一段回忆；删除后无法恢复。';

revoke all on function public.delete_memory(uuid) from public, anon;
grant execute on function public.delete_memory(uuid) to authenticated;
