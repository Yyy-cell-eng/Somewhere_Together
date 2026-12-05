-- ============================================================
-- Somewhere Together — Phase 4 Database Foundation
-- Migration: profiles / worlds / world_members / world_invites
--
-- 说明：
-- 1. 本文件只建立表、约束、索引、触发器、RLS 与权限。
-- 2. 不包含 create_world / create_invitation / revoke_invitation /
--    join_world 等业务 RPC，这些在下一步单独实现。
-- 3. 不在客户端暴露 service_role；不向 anon 授予任何权限。
-- 4. 所有时间字段使用 timestamptz，主键使用 UUID。
-- 5. 创建顺序：表 → 触发器 → 辅助函数 → RLS 策略，避免策略引用
--    尚不存在的函数。
-- ============================================================

-- ------------------------------------------------------------
-- 0. 通用函数
-- ------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;


-- ------------------------------------------------------------
-- 1. profiles
-- ------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  display_name text not null default '新朋友',
  avatar_key text not null default 'momo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_length
    check (char_length(btrim(display_name)) between 1 and 24),
  constraint profiles_avatar_key_length
    check (char_length(avatar_key) between 1 and 32)
);

comment on table public.profiles is
  '用户资料；id 与 auth.users.id 一一对应，昵称不要求唯一。';
comment on column public.profiles.display_name is
  '展示昵称，长度 1–24，不唯一，不参与权限判断。';
comment on column public.profiles.avatar_key is
  '像素头像素材 key；未来可改为 Storage 路径。';

create trigger profiles_set_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name, avatar_key) on table public.profiles to authenticated;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
  v_avatar_key text;
begin
  v_display_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');

  if v_display_name is null then
    v_display_name := nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), '');
  end if;

  if v_display_name is null then
    v_display_name := '新朋友';
  end if;

  v_avatar_key := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'avatar_key', '')), '');

  insert into public.profiles (id, display_name, avatar_key)
  values (
    new.id,
    left(v_display_name, 24),
    left(coalesce(v_avatar_key, 'momo'), 32)
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'auth.users 插入后自动创建 profiles；仅由触发器调用，不向客户端开放。';

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- 回填本迁移执行前已经存在的 Auth 用户（幂等）
insert into public.profiles (id, display_name, avatar_key)
select
  u.id,
  left(
    coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(split_part(coalesce(u.email, ''), '@', 1)), ''),
      '新朋友'
    ),
    24
  ),
  left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'avatar_key'), ''), 'momo'), 32)
from auth.users u
on conflict (id) do nothing;


-- ------------------------------------------------------------
-- 2. worlds
-- ------------------------------------------------------------

create table public.worlds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint worlds_name_length
    check (char_length(btrim(name)) between 1 and 40),
  constraint worlds_status_check
    check (status in ('active', 'archived')),
  constraint worlds_archived_at_check
    check (
      (status = 'active' and archived_at is null)
      or (status = 'archived' and archived_at is not null)
    )
);

comment on table public.worlds is
  '双人共享世界；归档后不再允许成员读写。';
comment on column public.worlds.timezone is
  'IANA 时区，创建后不可修改；打卡日期将按此时区由服务端计算。';

create index worlds_created_by_idx on public.worlds (created_by);
create index worlds_status_idx on public.worlds (status);

create function public.enforce_world_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_table_owner name;
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1
      from pg_catalog.pg_timezone_names tz
      where tz.name = new.timezone
    ) then
      raise exception 'invalid_timezone: %', new.timezone
        using errcode = '23514';
    end if;

    return new;
  end if;

  if new.timezone is distinct from old.timezone then
    raise exception 'world_timezone_is_immutable'
      using errcode = '23514';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'world_created_by_is_immutable'
      using errcode = '23514';
  end if;

  -- 已归档：禁止恢复为 active，archived_at 不可再修改。
  if old.status = 'archived' then
    if new.status is distinct from old.status then
      raise exception 'archived_world_cannot_be_reactivated'
        using errcode = '23514';
    end if;

    if new.archived_at is distinct from old.archived_at then
      raise exception 'world_archived_at_is_immutable'
        using errcode = '23514';
    end if;

    return new;
  end if;

  -- 未归档（active）：status 变更只允许表 owner（未来的 security definer RPC）
  -- 执行 active -> archived，且必须同时写入 archived_at。
  -- authenticated / anon 没有 status 的列级 UPDATE 权限，正常客户端无法到达这里。
  if new.status is distinct from old.status then
    if new.status <> 'archived' then
      raise exception 'invalid_world_status_transition'
        using errcode = '23514';
    end if;

    select pg_catalog.pg_get_userbyid(c.relowner)
    into v_table_owner
    from pg_catalog.pg_class c
    where c.oid = 'public.worlds'::regclass;

    if v_table_owner is null or current_user <> v_table_owner then
      raise exception 'world_status_change_requires_controlled_rpc'
        using errcode = '23514';
    end if;

    if new.archived_at is null then
      raise exception 'invalid_world_status_transition'
        using errcode = '23514';
    end if;
  else
    -- active 状态下 archived_at 必须保持 NULL（表级 CHECK 也会兜底）。
    if new.archived_at is distinct from old.archived_at then
      raise exception 'world_archived_at_is_immutable'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.enforce_world_rules() is
  '校验时区；禁止改 timezone/created_by/archived_at；status 仅允许表 owner 通过受控 RPC 执行 active→archived，且不可恢复。';

revoke all on function public.enforce_world_rules() from public, anon, authenticated;

create trigger worlds_enforce_rules
before insert or update on public.worlds
for each row
execute function public.enforce_world_rules();

alter table public.worlds enable row level security;

revoke all on table public.worlds from anon, authenticated;
grant select on table public.worlds to authenticated;
-- 只允许改 name；status / timezone / created_by 在列级和触发器级都被禁止
grant update (name) on table public.worlds to authenticated;


-- ------------------------------------------------------------
-- 3. world_members
-- ------------------------------------------------------------

create table public.world_members (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  role text not null default 'partner',
  status text not null default 'active',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  constraint world_members_role_check
    check (role in ('creator', 'partner')),
  constraint world_members_status_check
    check (status in ('active', 'left')),
  constraint world_members_left_at_check
    check (
      (status = 'active' and left_at is null)
      or (status = 'left' and left_at is not null)
    )
);

comment on table public.world_members is
  '成员关系；left 行保留历史；active 行按 (world_id, user_id) 唯一，允许同一用户参与多个 World。';

-- 注意：不再对 user_id 建全局唯一索引。
-- 一个用户可以同时是多个 World 的 active creator / partner；
-- 每个 World 的成员唯一性由下面的 (world_id, user_id) 和 (world_id, role) 保证。
create unique index world_members_unique_active_member
on public.world_members (world_id, user_id)
where status = 'active';

-- 每个 World 每种角色最多一个 active 成员。
-- role 只有 creator / partner 两个取值，配合本唯一索引，
-- 从结构上保证 active 成员最多 2 人，且不依赖事务隔离级别。
create unique index world_members_one_active_per_role
on public.world_members (world_id, role)
where status = 'active';

create index world_members_world_status_idx
on public.world_members (world_id, status);

create index world_members_user_idx
on public.world_members (user_id, status);

-- creator 成员必须与 worlds.created_by 一致。
-- 使用 DEFERRABLE INITIALLY DEFERRED 约束触发器，在事务提交时校验，
-- 因此 create_world() 必须在同一事务内先插入 World、再插入 creator 成员。
create function public.enforce_world_creator_consistency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_world_ids uuid[];
  v_world_id uuid;
  v_world_status text;
  v_created_by uuid;
  v_has_creator boolean;
begin
  if tg_table_name = 'worlds' then
    if tg_op = 'DELETE' then
      return null;
    end if;
    v_world_ids := array[new.id];
  elsif tg_op = 'INSERT' then
    v_world_ids := array[new.world_id];
  elsif tg_op = 'DELETE' then
    v_world_ids := array[old.world_id];
  else
    -- UPDATE：旧 World 与新 World 都要检查。
    -- 覆盖 world_id / user_id / role / status 的变化，
    -- 防止旧 World 失去 creator，或新 World 出现不一致。
    v_world_ids := array[old.world_id, new.world_id];
  end if;

  foreach v_world_id in array v_world_ids
  loop
    if v_world_id is null then
      continue;
    end if;

    select w.status, w.created_by
    into v_world_status, v_created_by
    from public.worlds w
    where w.id = v_world_id;

    if v_world_status is distinct from 'active' then
      continue;
    end if;

    select exists (
      select 1
      from public.world_members m
      where m.world_id = v_world_id
        and m.user_id = v_created_by
        and m.role = 'creator'
        and m.status = 'active'
    )
    into v_has_creator;

    if not v_has_creator then
      raise exception 'world_creator_membership_missing'
        using errcode = '23514';
    end if;
  end loop;

  return null;
end;
$$;

comment on function public.enforce_world_creator_consistency() is
  '提交时校验每个 active World 都有且仅有与 created_by 一致的 active creator 成员。';

revoke all on function public.enforce_world_creator_consistency() from public, anon, authenticated;

create constraint trigger worlds_creator_consistency
after insert or update on public.worlds
deferrable initially deferred
for each row
execute function public.enforce_world_creator_consistency();

create constraint trigger world_members_creator_consistency
after insert or update or delete on public.world_members
deferrable initially deferred
for each row
execute function public.enforce_world_creator_consistency();

alter table public.world_members enable row level security;

revoke all on table public.world_members from anon, authenticated;
grant select on table public.world_members to authenticated;


-- ------------------------------------------------------------
-- 4. world_invites
-- ------------------------------------------------------------

create table public.world_invites (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  code text not null unique,
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_by uuid references public.profiles (id) on delete restrict,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint world_invites_code_format
    check (code ~ '^[A-Za-z0-9_-]{6,32}$'),
  constraint world_invites_expiry_after_creation
    check (expires_at > created_at),
  constraint world_invites_used_pair
    check ((used_at is null) = (used_by is null)),
  constraint world_invites_used_after_creation
    check (used_at is null or used_at >= created_at)
);

comment on table public.world_invites is
  '一次性邀请码；默认有效期 7 天，可撤销，使用后失效。';

create index world_invites_world_expiry_idx
on public.world_invites (world_id, expires_at);

create function public.enforce_invite_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.world_id is distinct from old.world_id
     or new.created_by is distinct from old.created_by
     or new.code is distinct from old.code
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'world_invite_identity_is_immutable'
      using errcode = '23514';
  end if;

  if (new.used_at is null) <> (new.used_by is null) then
    raise exception 'world_invite_used_fields_must_be_set_together'
      using errcode = '23514';
  end if;

  if new.used_at is not null and new.revoked_at is not null then
    raise exception 'world_invite_cannot_be_used_and_revoked'
      using errcode = '23514';
  end if;

  -- 首次使用时，使用者必须是当前登录用户，避免 RPC 写错归属
  if old.used_by is null
     and new.used_by is not null
     and new.used_by is distinct from auth.uid() then
    raise exception 'world_invite_used_by_must_be_current_user'
      using errcode = '23514';
  end if;

  -- 一旦使用，used_at / used_by 都不可再修改或清空
  if old.used_at is not null or old.used_by is not null then
    if new.used_at is distinct from old.used_at
       or new.used_by is distinct from old.used_by then
      raise exception 'world_invite_cannot_be_reused'
        using errcode = '23514';
    end if;
  end if;

  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'world_invite_revocation_is_immutable'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

comment on function public.enforce_invite_rules() is
  '保护邀请码身份字段；used_by/used_at 必须同时首次写入且之后不可改；revoked_at 只能写入一次。';

revoke all on function public.enforce_invite_rules() from public, anon, authenticated;

create trigger world_invites_enforce_rules
before update on public.world_invites
for each row
execute function public.enforce_invite_rules();

alter table public.world_invites enable row level security;

revoke all on table public.world_invites from anon, authenticated;
grant select on table public.world_invites to authenticated;


-- ------------------------------------------------------------
-- 5. RLS 辅助函数（必须在策略之前创建）
-- ------------------------------------------------------------

create function public.is_active_world_member(p_world uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.world_members m
    join public.worlds w on w.id = m.world_id
    where m.world_id = p_world
      and m.user_id = auth.uid()
      and m.status = 'active'
      and w.status = 'active'
  );
$$;

comment on function public.is_active_world_member(uuid) is
  'RLS 统一入口：当前用户是否为该 World 的有效成员。';

revoke all on function public.is_active_world_member(uuid) from public, anon;
grant execute on function public.is_active_world_member(uuid) to authenticated;

create function public.shares_world_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.world_members me
    join public.world_members them on them.world_id = me.world_id
    join public.worlds w on w.id = me.world_id
    where me.user_id = auth.uid()
      and me.status = 'active'
      and them.user_id = p_user
      and them.status = 'active'
      and w.status = 'active'
  );
$$;

comment on function public.shares_world_with(uuid) is
  '判断当前用户是否与目标用户同属一个有效 World；仅用于资料可见性。';

revoke all on function public.shares_world_with(uuid) from public, anon;
grant execute on function public.shares_world_with(uuid) to authenticated;


-- ------------------------------------------------------------
-- 6. RLS 策略（四张表统一放在函数创建之后）
-- ------------------------------------------------------------

create policy profiles_select_self_or_partner
on public.profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.shares_world_with(id)
);

create policy profiles_update_self
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy worlds_select_active_members
on public.worlds
for select
to authenticated
using (public.is_active_world_member(id));

create policy worlds_update_name_by_creator
on public.worlds
for update
to authenticated
using (created_by = auth.uid() and public.is_active_world_member(id))
with check (created_by = auth.uid());

create policy world_members_select_visible
on public.world_members
for select
to authenticated
using (
  user_id = auth.uid()
  or public.is_active_world_member(world_id)
);

create policy world_invites_select_members
on public.world_invites
for select
to authenticated
using (public.is_active_world_member(world_id));


-- ============================================================
-- 说明（不在本迁移中实现）：
-- * create_world / create_invitation / revoke_invitation / join_world
--   将在下一步 migration 中以 security definer RPC 实现。
-- * 归档 World：status 只允许表 owner（未来的 security definer RPC）
--   执行 active -> archived，并且必须同时写入 archived_at。
--   普通客户端没有 status 的列级 UPDATE 权限。
-- * create_world() 必须在同一事务中插入 worlds 与 creator 成员；
--   enforce_world_creator_consistency() 是 DEFERRABLE INITIALLY DEFERRED
--   约束触发器，会在提交时校验二者一致。
-- * 邀请码的一次性使用由后续 join_world() 的条件更新 + 行锁保证；
--   本迁移已撤销客户端对 world_invites 的 INSERT/UPDATE 权限，
--   并通过触发器保证 used_by / used_at 首次写入后不可修改。
-- ============================================================
