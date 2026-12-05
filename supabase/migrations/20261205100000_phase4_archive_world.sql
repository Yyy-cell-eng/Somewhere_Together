-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: archive_world()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--   20261205090000_phase4_leave_world.sql (migration order only)
--
-- 说明：
-- 1. 本迁移只实现 archive_world()。
-- 2. 锁顺序固定为 worlds(id) -> world_invites(id)。
-- 3. 已归档 World 对 Creator 幂等成功，不重复清理。
-- 4. 函数 owner 固定为 postgres；依赖现有 enforce_world_rules() 的 owner 校验。
-- ============================================================

create function public.archive_world(p_world_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_created_by uuid;
  v_world_status text;
  v_archived_at timestamptz;
  v_creator_member_id uuid;
  v_already_archived boolean := false;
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

  -- 3. 先锁目标 World（L1）。
  select w.created_by, w.status, w.archived_at
  into v_created_by, v_world_status, v_archived_at
  from public.worlds w
  where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found'
      using errcode = 'P0001';
  end if;

  -- 4. 权限首先看 worlds.created_by，不依赖客户端传入角色。
  if v_created_by is distinct from v_user_id then
    raise exception 'not_world_creator'
      using errcode = 'P0001';
  end if;

  -- 5. 已归档：Creator 幂等成功。
  --    不重复清理邀请或成员，不修改 archived_at。
  if v_world_status = 'archived' then
    v_already_archived := true;

    return jsonb_build_object(
      'success', true,
      'world_id', p_world_id,
      'archived_at', v_archived_at,
      'already_archived', v_already_archived
    );
  end if;

  -- 6. active World 必须存在当前用户对应的 active Creator membership。
  select m.id
  into v_creator_member_id
  from public.world_members m
  where m.world_id = p_world_id
    and m.user_id = v_user_id
    and m.role = 'creator'
    and m.status = 'active'
  limit 1
  for update;

  if not found then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  -- 7. 撤销该 World 所有未使用、未撤销邀请。
  --    不区分创建者，不限制 expires_at；已使用/已撤销保持不变。
  update public.world_invites
  set revoked_at = now()
  where world_id = p_world_id
    and used_at is null
    and revoked_at is null;

  -- 8. 所有 active memberships 置为 left，并设置 left_at。
  update public.world_members
  set
    status = 'left',
    left_at = now()
  where world_id = p_world_id
    and status = 'active';

  -- 9. 最后更新 World 状态；enforce_world_rules() 会校验
  --    current_user 与 worlds 表 owner 一致。
  update public.worlds
  set
    status = 'archived',
    archived_at = now()
  where id = p_world_id
  returning archived_at into v_archived_at;

  if not found then
    raise exception 'world_not_found'
      using errcode = 'P0001';
  end if;

  v_already_archived := false;

  return jsonb_build_object(
    'success', true,
    'world_id', p_world_id,
    'archived_at', v_archived_at,
    'already_archived', v_already_archived
  );
end;
$$;

-- 保持函数 owner 与 public.worlds 表 owner 一致
alter function public.archive_world(uuid) owner to postgres;

comment on function public.archive_world(uuid) is
  'Creator 归档 World；撤销全部未使用邀请、所有 active 成员置 left；已归档时幂等成功且不重复清理。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon 客户端暴露
revoke all on function public.archive_world(uuid) from public, anon;
grant execute on function public.archive_world(uuid) to authenticated;
