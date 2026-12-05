-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: create_world()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 本迁移只实现 create_world()，不包含其他业务 RPC。
-- 2. 函数 owner 固定为 postgres（已确认 public.worlds 的 owner）。
-- 3. 使用 SECURITY DEFINER + 固定 search_path。
-- ============================================================

create function public.create_world(
  p_name text,
  p_timezone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_member_id uuid;
  v_name text;
begin
  -- 1. 身份验证
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  -- 2. 当前用户的 profile 必须存在
  if not exists (
    select 1
    from public.profiles p
    where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

  -- 3. 名称：去除首尾空格后长度 1–40
  v_name := btrim(coalesce(p_name, ''));

  if char_length(v_name) not between 1 and 40 then
    raise exception 'invalid_world_name'
      using errcode = 'P0001';
  end if;

  -- 4. 时区：必须是 pg_timezone_names 中的有效 IANA 名称
  if p_timezone is null
     or not exists (
       select 1
       from pg_catalog.pg_timezone_names tz
       where tz.name = p_timezone
     ) then
    raise exception 'invalid_timezone'
      using errcode = 'P0001';
  end if;

  -- 5. 插入 World 与 creator 成员（同一事务；失败时整体回滚）
  begin
    insert into public.worlds (
      name,
      timezone,
      created_by,
      status,
      archived_at
    )
    values (
      v_name,
      p_timezone,
      v_user_id,
      'active',
      null
    )
    returning id into v_world_id;

    -- 6. 同一事务插入 creator 成员；延迟约束在提交时校验
    insert into public.world_members (
      world_id,
      user_id,
      role,
      status,
      joined_at,
      left_at
    )
    values (
      v_world_id,
      v_user_id,
      'creator',
      'active',
      now(),
      null
    )
    returning id into v_member_id;
  exception
    when others then
      raise exception 'world_creation_failed'
        using errcode = 'P0001';
  end;

  -- 7. 统一成功返回结构
  return jsonb_build_object(
    'success', true,
    'world_id', v_world_id,
    'member_id', v_member_id
  );
end;
$$;

-- 显式设置函数 owner；当前已确认 worlds 表 owner 为 postgres
alter function public.create_world(text, text) owner to postgres;

comment on function public.create_world(text, text) is
  '创建 World 与 creator 成员；同一事务完成，返回 world_id / member_id。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon / service_role 暴露
revoke all on function public.create_world(text, text) from public, anon;
grant execute on function public.create_world(text, text) to authenticated;
