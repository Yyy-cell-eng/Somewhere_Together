-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: create_invitation()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--   20261205040000_phase4_create_world.sql (migration order only)
--
-- 说明：
-- 1. 本迁移只实现 create_invitation()。
-- 2. 邀请码由数据库端生成，客户端不能指定 code。
-- 3. 依赖 pgcrypto 的 extensions.gen_random_bytes(16)。
-- 4. 函数 owner 固定为 postgres。
-- ============================================================

create function public.create_invitation(p_world_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
  v_is_member boolean;
  v_active_invites integer;
  v_code text;
  v_invite_id uuid;
  v_expires_at timestamptz;
  v_attempt integer;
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

  -- 3. 先锁 World，再检查成员身份和 World 状态
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found'
      using errcode = 'P0001';
  end if;

  -- 4. Creator 和 Partner 都可以创建邀请
  select exists (
    select 1
    from public.world_members m
    where m.world_id = p_world_id
      and m.user_id = v_user_id
      and m.status = 'active'
  )
  into v_is_member;

  if not v_is_member then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  -- 5. 归档 World 不允许创建邀请
  if v_world_status is distinct from 'active' then
    raise exception 'world_archived'
      using errcode = 'P0001';
  end if;

  -- 6. 统计有效邀请；World 锁保证同一 World 的计数/插入串行化
  select count(*)
  into v_active_invites
  from public.world_invites i
  where i.world_id = p_world_id
    and i.used_at is null
    and i.revoked_at is null
    and i.expires_at > now();

  if v_active_invites >= 10 then
    raise exception 'world_invite_limit_reached'
      using errcode = 'P0001';
  end if;

  -- 7. 固定 7 天有效期
  v_expires_at := now() + interval '7 days';

  -- 8. 数据库端生成 32 位十六进制 code；最多 5 次唯一冲突重试
  for v_attempt in 1..5 loop
    begin
      v_code := pg_catalog.encode(
        extensions.gen_random_bytes(16),
        'hex'
      );
    exception
      when undefined_function
        or invalid_schema_name
        or insufficient_privilege then
        raise exception 'invite_code_generation_unavailable'
          using errcode = 'P0001';
    end;

    begin
      v_invite_id := null;

      insert into public.world_invites (
        world_id,
        created_by,
        code,
        expires_at,
        used_by,
        used_at,
        revoked_at
      )
      values (
        p_world_id,
        v_user_id,
        v_code,
        v_expires_at,
        null,
        null,
        null
      )
      on conflict (code) do nothing
      returning id, code, expires_at
      into v_invite_id, v_code, v_expires_at;
    exception
      when unique_violation
        or foreign_key_violation
        or check_violation
        or not_null_violation then
        raise exception 'invite_creation_failed'
          using errcode = 'P0001';
    end;

    if v_invite_id is not null then
      return jsonb_build_object(
        'success', true,
        'world_id', p_world_id,
        'invite_id', v_invite_id,
        'code', v_code,
        'expires_at', v_expires_at
      );
    end if;
  end loop;

  -- 5 次 code 碰撞后仍失败；不使用弱随机回退
  raise exception 'invite_code_generation_failed'
    using errcode = 'P0001';
end;
$$;

-- 保持函数 owner 与 public.worlds 表 owner 一致
alter function public.create_invitation(uuid) owner to postgres;

comment on function public.create_invitation(uuid) is
  '为 active World 创建 7 天有效邀请；最多 10 个有效邀请；code 由数据库端生成并最多重试 5 次。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon 客户端暴露
revoke all on function public.create_invitation(uuid) from public, anon;
grant execute on function public.create_invitation(uuid) to authenticated;
