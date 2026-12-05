-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: revoke_invitation()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--   20261205060000_phase4_create_invitation.sql (existing invites)
--
-- 说明：
-- 1. 本迁移只实现 revoke_invitation()。
-- 2. 权限检查先于邀请状态检查。
-- 3. 锁顺序固定为 worlds(id) -> world_invites(id)。
-- 4. 函数 owner 固定为 postgres。
-- ============================================================

create function public.revoke_invitation(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_world_status text;
  v_invite_world_id uuid;
  v_created_by uuid;
  v_used_at timestamptz;
  v_revoked_at timestamptz;
  v_already_revoked boolean := false;
begin
  -- 1. 身份验证
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  -- 1.1 当前用户的 profile 必须存在
  if not exists (
    select 1
    from public.profiles p
    where p.id = v_user_id
  ) then
    raise exception 'profile_missing'
      using errcode = 'P0001';
  end if;

  -- 2. 先读取 invite 的 world_id，仅用于确定锁定目标。
  --    此时不做权限或状态判断。
  select i.world_id
  into v_world_id
  from public.world_invites i
  where i.id = p_invite_id;

  if not found then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 3. 先锁 World（L1）。
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    -- 防御性检查；正常情况下 world_invites.world_id 的外键保证 World 存在。
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 4. 再锁邀请（L2），并重新读取、校验数据。
  select
    i.world_id,
    i.created_by,
    i.used_at,
    i.revoked_at
  into
    v_invite_world_id,
    v_created_by,
    v_used_at,
    v_revoked_at
  from public.world_invites i
  where i.id = p_invite_id
  for update;

  if not found then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 邀请身份字段不可变；重新校验，防止异常数据。
  if v_invite_world_id is distinct from v_world_id then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 5. 权限先于状态检查：非创建者永远无权。
  if v_created_by is distinct from v_user_id then
    raise exception 'invite_revoke_forbidden'
      using errcode = 'P0001';
  end if;

  -- 6. 已使用邀请不能撤销。
  if v_used_at is not null then
    raise exception 'invite_already_used'
      using errcode = 'P0001';
  end if;

  -- 7. 已撤销：幂等成功，不修改 revoked_at。
  if v_revoked_at is not null then
    v_already_revoked := true;

    return jsonb_build_object(
      'success', true,
      'world_id', v_world_id,
      'invite_id', p_invite_id,
      'revoked_at', v_revoked_at,
      'already_revoked', v_already_revoked
    );
  end if;

  -- 8. 未使用、未撤销，但 World 已归档：不允许撤销。
  if v_world_status is distinct from 'active' then
    raise exception 'world_archived'
      using errcode = 'P0001';
  end if;

  -- 9. 首次撤销；持有 World 行锁和邀请行锁。
  update public.world_invites
  set revoked_at = now()
  where id = p_invite_id
  returning revoked_at into v_revoked_at;

  if not found then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'success', true,
    'world_id', v_world_id,
    'invite_id', p_invite_id,
    'revoked_at', v_revoked_at,
    'already_revoked', v_already_revoked
  );
end;
$$;

-- 保持函数 owner 与 public.worlds 表 owner 一致
alter function public.revoke_invitation(uuid) owner to postgres;

comment on function public.revoke_invitation(uuid) is
  '撤销本人创建的邀请；权限先于状态；已撤销邀请幂等成功；归档 World 的未使用邀请返回 world_archived。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon 客户端暴露
revoke all on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;
