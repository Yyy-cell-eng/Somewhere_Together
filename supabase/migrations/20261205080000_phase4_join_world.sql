-- ============================================================
-- Somewhere Together — Phase 4 RPC
-- Migration: join_world()
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--   20261205060000_phase4_create_invitation.sql
--
-- 说明：
-- 1. 本迁移只实现 join_world()。
-- 2. 锁顺序固定为 worlds(id) -> world_invites(id)。
-- 3. 邀请状态优先级按设计文档执行。
-- 4. 函数 owner 固定为 postgres。
-- ============================================================

create function public.join_world(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_world_status text;
  v_invite_id uuid;
  v_invite_world_id uuid;
  v_invite_code text;
  v_used_by uuid;
  v_used_at timestamptz;
  v_revoked_at timestamptz;
  v_expires_at timestamptz;
  v_member_id uuid;
  v_is_member boolean;
  v_partner_exists boolean;
  v_constraint_name text;
  v_already_member boolean := false;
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

  -- 3. 先按 code 读取邀请的 world_id，仅用于确定锁定目标。
  --    此时不做状态判断。
  select i.id, i.world_id
  into v_invite_id, v_world_id
  from public.world_invites i
  where i.code = p_code;

  if not found then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 4. 先锁 World（L1）。
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    -- 防御性检查；正常情况下外键保证 World 存在。
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 5. 再锁邀请（L2），并重新读取、校验数据。
  select
    i.world_id,
    i.code,
    i.used_by,
    i.used_at,
    i.revoked_at,
    i.expires_at
  into
    v_invite_world_id,
    v_invite_code,
    v_used_by,
    v_used_at,
    v_revoked_at,
    v_expires_at
  from public.world_invites i
  where i.id = v_invite_id
  for update;

  if not found then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  if v_invite_world_id is distinct from v_world_id
     or v_invite_code is distinct from p_code then
    raise exception 'invite_not_found'
      using errcode = 'P0001';
  end if;

  -- 6. World 已归档优先于邀请的其他状态。
  if v_world_status is distinct from 'active' then
    raise exception 'world_archived'
      using errcode = 'P0001';
  end if;

  -- 7. 查询当前用户在目标 World 的 active 成员记录。
  select m.id
  into v_member_id
  from public.world_members m
  where m.world_id = v_world_id
    and m.user_id = v_user_id
    and m.status = 'active'
  limit 1;

  v_is_member := v_member_id is not null;

  -- 8. 已使用邀请：
  --    - 本人使用且仍是 active 成员 -> 幂等成功；
  --    - 其他情况 -> invite_already_used。
  --    已使用 + 已撤销的异常数据按“已使用优先”处理。
  if v_used_at is not null or v_used_by is not null then
    if v_used_by = v_user_id and v_is_member then
      v_already_member := true;

      return jsonb_build_object(
        'success', true,
        'world_id', v_world_id,
        'member_id', v_member_id,
        'already_member', v_already_member
      );
    end if;

    raise exception 'invite_already_used'
      using errcode = 'P0001';
  end if;

  -- 9. 已撤销邀请（仅未使用邀请走到这里）。
  if v_revoked_at is not null then
    raise exception 'invite_revoked'
      using errcode = 'P0001';
  end if;

  -- 10. 未使用、未撤销但已过期。
  if v_expires_at <= now() then
    raise exception 'invite_expired'
      using errcode = 'P0001';
  end if;

  -- 11. 已经是 active 成员：幂等成功，不消费邀请、不插入成员。
  if v_is_member then
    v_already_member := true;

    return jsonb_build_object(
      'success', true,
      'world_id', v_world_id,
      'member_id', v_member_id,
      'already_member', v_already_member
    );
  end if;

  -- 12. 非成员：检查 Partner 名额。
  select exists (
    select 1
    from public.world_members m
    where m.world_id = v_world_id
      and m.role = 'partner'
      and m.status = 'active'
  )
  into v_partner_exists;

  if v_partner_exists then
    raise exception 'world_full'
      using errcode = 'P0001';
  end if;

  -- 13. 插入 Partner membership；与邀请更新保持同一事务。
  --     先插入成员，再消费邀请：成员插入失败时邀请尚未被修改。
  begin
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
      'partner',
      'active',
      now(),
      null
    )
    returning id into v_member_id;

    -- 14. 标记邀请已使用（条件更新兜底）。
    --     任一步失败都会回滚本子事务，不会留下已消费邀请。
    update public.world_invites
    set
      used_by = v_user_id,
      used_at = now()
    where id = v_invite_id
      and used_at is null
      and revoked_at is null
      and expires_at > now()
    returning used_at into v_used_at;

    if not found then
      raise exception 'invite_not_available'
        using errcode = 'P0001';
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint_name = constraint_name;

      -- 同一用户在本 World 已经存在 active membership
      if v_constraint_name = 'world_members_unique_active_member' then
        -- 子事务已回滚；必须重新确认记录属于当前用户且是 active
        select m.id
        into v_member_id
        from public.world_members m
        where m.world_id = v_world_id
          and m.user_id = v_user_id
          and m.status = 'active'
        limit 1;

        if v_member_id is not null then
          v_already_member := true;

          return jsonb_build_object(
            'success', true,
            'world_id', v_world_id,
            'member_id', v_member_id,
            'already_member', v_already_member
          );
        end if;

        raise exception 'join_failed'
          using errcode = 'P0001';
      end if;

      -- World 已经存在 active Partner
      if v_constraint_name = 'world_members_one_active_per_role' then
        raise exception 'world_full'
          using errcode = 'P0001';
      end if;

      -- 其他唯一约束冲突（例如主键碰撞）
      raise exception 'join_failed'
        using errcode = 'P0001';
  end;

  v_already_member := false;

  return jsonb_build_object(
    'success', true,
    'world_id', v_world_id,
    'member_id', v_member_id,
    'already_member', v_already_member
  );
end;
$$;

-- 保持函数 owner 与 public.worlds 表 owner 一致
alter function public.join_world(text) owner to postgres;

comment on function public.join_world(text) is
  '使用邀请码加入 World；本人已使用时幂等成功；只能加入为 Partner；严格按邀请状态优先级处理。';

-- 只允许 authenticated 调用；不向 PUBLIC / anon 客户端暴露
revoke all on function public.join_world(text) from public, anon;
grant execute on function public.join_world(text) to authenticated;
