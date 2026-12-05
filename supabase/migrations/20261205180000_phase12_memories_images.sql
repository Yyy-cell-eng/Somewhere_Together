-- ============================================================
-- Somewhere Together — Phase 12
-- Migration: memory images + private storage
--
-- 依赖：
--   20261205150000_phase10_memories.sql
--
-- 说明：
-- 1. memories 增加 image_path，仅保存 Storage 路径。
-- 2. Storage bucket memories 为 private，路径第一段必须是 World ID。
-- 3. 客户端不能直接写 memories 表，仍通过 RPC。
-- ============================================================

alter table public.memories
add column image_path text;

alter table public.memories
add constraint memories_image_path_format
check (
  image_path is null
  or image_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9][A-Za-z0-9._-]*$'
);

comment on column public.memories.image_path is
  'Supabase Storage 中的相对路径：<world_id>/<file>；null 表示无图片。';

-- 同一 World 内一张图片只能被一条回忆引用，避免删除一条回忆时误删共享文件。
create unique index memories_world_image_unique
on public.memories (world_id, image_path)
where image_path is not null;

-- 私有 bucket
insert into storage.buckets (id, name, public)
values ('memories', 'memories', false)
on conflict (id) do update set public = false;

update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'memories';

-- Storage RLS：只有对应 World 的 active 成员可以读写该 World 路径下的图片。
create policy memories_storage_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'memories'
  and (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  and public.is_active_world_member(((storage.foldername(name))[1])::uuid)
);

create policy memories_storage_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'memories'
  and owner_id::text = auth.uid()::text
  and (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  and public.is_active_world_member(((storage.foldername(name))[1])::uuid)
);

create policy memories_storage_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'memories'
  and (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  and public.is_active_world_member(((storage.foldername(name))[1])::uuid)
);

-- 替换 create_memory：增加图片路径参数。
drop function public.create_memory(uuid, text, text, date, text);

create function public.create_memory(
  p_world_id uuid,
  p_title text,
  p_content text,
  p_memory_date date,
  p_category text,
  p_image_path text default null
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
  v_image_path text;
  v_memory_id uuid;
  v_created_at timestamptz;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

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

  v_image_path := nullif(btrim(coalesce(p_image_path, '')), '');

  if v_image_path is not null
     and v_image_path !~ ('^' || p_world_id::text || '/[A-Za-z0-9][A-Za-z0-9._-]*$') then
    raise exception 'invalid_memory_image'
      using errcode = 'P0001';
  end if;

  if v_image_path is not null and not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'memories'
      and o.name = v_image_path
  ) then
    raise exception 'memory_image_not_found'
      using errcode = 'P0001';
  end if;

  if v_image_path is not null and not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'memories'
      and o.name = v_image_path
      and o.owner_id::text = v_user_id::text
  ) then
    raise exception 'memory_image_not_owned'
      using errcode = 'P0001';
  end if;

  if v_image_path is not null and exists (
    select 1
    from public.memories m
    where m.world_id = p_world_id
      and m.image_path = v_image_path
  ) then
    raise exception 'memory_image_already_used'
      using errcode = 'P0001';
  end if;

  insert into public.memories (
    world_id,
    created_by,
    title,
    content,
    memory_date,
    category,
    image_path
  )
  values (
    p_world_id,
    v_user_id,
    v_title,
    v_content,
    p_memory_date,
    v_category,
    v_image_path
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
      'image_path', v_image_path,
      'created_at', v_created_at
    )
  );
end;
$$;

alter function public.create_memory(uuid, text, text, date, text, text) owner to postgres;
revoke all on function public.create_memory(uuid, text, text, date, text, text) from public, anon;
grant execute on function public.create_memory(uuid, text, text, date, text, text) to authenticated;

create or replace function public.delete_memory(p_memory_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_image_path text;
  v_world_status text;
  v_dummy integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

  select m.world_id, m.image_path
  into v_world_id, v_image_path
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

  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'memory_not_found'
      using errcode = 'P0001';
  end if;

  select 1 into v_dummy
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
    'memory_id', p_memory_id,
    'image_path', v_image_path
  );
end;
$$;

alter function public.delete_memory(uuid) owner to postgres;
revoke all on function public.delete_memory(uuid) from public, anon;
grant execute on function public.delete_memory(uuid) to authenticated;

comment on function public.create_memory(uuid, text, text, date, text, text) is
  '创建回忆；image_path 必须存在、属于当前用户，并且属于当前 World 的 Storage 路径。';
comment on function public.delete_memory(uuid) is
  '删除回忆并返回 image_path；客户端可随后删除 Storage 对象。';
