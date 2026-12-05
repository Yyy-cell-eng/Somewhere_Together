-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: leave_world()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 本迁移只实现 leave_world()。
-- 2. 锁顺序固定为 worlds(id) -> world_invites(id)。
-- 3. Creator 不允许主动离开；Partner 离开时清理本人未使用邀请。
-- 4. 函数 owner 固定为 postgres。
-- ============================================================

create function public.leave_world(p_world_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
  v_creator_member_id uuid;
  v_member_id uuid;
  v_left_at timestamptz;
  v_already_left boolean := false;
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

  -- 3. 先锁 World（L1）。
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found'
      using errcode = 'P0001';
  end if;

  -- 4. Creator（无论 active / left）都不能主动离开。
  select m.id
  into v_creator_member_id
  from public.world_members m
  where m.world_id = p_world_id
    and m.user_id = v_user_id
    and m.role = 'creator'
  limit 1
  for update;

  if found then
    raise exception 'creator_cannot_leave'
      using errcode = 'P0001';
  end if;

  -- 5. 检查并锁定当前用户的 active membership。
  select m.id, m.left_at
  into v_member_id, v_left_at
  from public.world_members m
  where m.world_id = p_world_id
    and m.user_id = v_user_id
    and m.status = 'active'
  limit 1
  for update;

  if found then
    -- 6. active Partner 但 World 已归档：防御性拒绝。
    if v_world_status is distinct from 'active' then
      raise exception 'world_archived'
        using errcode = 'P0001';
    end if;

    -- 7. 撤销该 Partner 在本 World 创建的所有未使用、未撤销邀请。
    --    不限制 expires_at；过期但未使用/未撤销的邀请也要清理。
    update public.world_invites
    set revoked_at = now()
    where world_id = p_world_id
      and created_by = v_user_id
      and used_at is null
      and revoked_at is null;

    -- 8. 将当前 active membership 置为 left。
    update public.world_members
    set
      status = 'left',
      left_at = now()
    where id = v_member_id
      and status = 'active'
    returning left_at into v_left_at;

    if not found then
      raise exception 'leave_cleanup_failed'
        using errcode = 'P0001';
    end if;

    return jsonb_build_object(
      'success', true,
      'world_id', p_world_id,
      'member_id', v_member_id,
      'left_at', v_left_at,
      'already_left', v_already_left
    );
  end if;

  -- 9. 没有 active membership：查找最近一条 left Partner 记录。
  select m.id, m.left_at
  into v_member_id, v_left_at
  from public.world_members m
  where m.world_id = p_world_id
    and m.user_id = v_user_id
    and m.status = 'left'
  order by m.left_at desc, m.joined_at desc, m.id desc
  limit 1
  for update;

  if not found then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  -- 10. 已经是 left Partner：幂等成功，不修改 left_at，不重复撤销邀请。
  v_already_left := true;

  return jsonb_build_object(
    'success', true,
    'world_id', p_world_id,
    'member_id', v_member_id,
    'left_at', v_left_at,
    'already_left', v_already_left
  );
end;
$$;

-- 保持函数 owner 与 public.worlds 表 owner 一致
alter function public.leave_world(uuid) owner to postgres;

comment on function public.leave_world(uuid) is
  'Partner 离开 World；Creator 不允许离开；重复离开幂等成功；同一事务撤销本人未使用邀请并置 left。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon 客户端暴露
revoke all on function public.leave_world(uuid) from public, anon;
grant execute on function public.leave_world(uuid) to authenticated;
