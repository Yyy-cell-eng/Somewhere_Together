-- ============================================================
-- Somewhere Together — Phase 9
-- Migration: gifts + Gift RPCs
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 礼物只属于一个 World 的两名 active 成员。
-- 2. authenticated 只能 SELECT 自己的收发礼物；所有写入通过 RPC。
-- 3. 发件人由 auth.uid() 决定，客户端不能伪造。
-- ============================================================

-- ------------------------------------------------------------
-- 1. gifts
-- ------------------------------------------------------------
create table public.gifts (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  sender_id uuid not null references public.profiles (id) on delete restrict,
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  title text not null,
  message text not null,
  item_key text not null,
  box_key text not null,
  opens_at timestamptz not null,
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  constraint gifts_no_self_recipient
    check (sender_id <> recipient_id),
  constraint gifts_title_length
    check (char_length(btrim(title)) between 1 and 40),
  constraint gifts_message_length
    check (char_length(btrim(message)) between 1 and 1000),
  constraint gifts_item_key_check
    check (item_key in ('flower', 'star', 'heart')),
  constraint gifts_box_key_check
    check (box_key in ('butter', 'pink', 'sky')),
  constraint gifts_opened_after_opens
    check (opened_at is null or opened_at >= opens_at)
);

comment on table public.gifts is
  'World 内两名成员之间的惊喜礼物；客户端只读自己的收发礼物，写入只通过 send_gift() / open_gift()。';

create index gifts_world_created_idx
  on public.gifts (world_id, created_at desc);

create index gifts_recipient_opened_idx
  on public.gifts (recipient_id, opened_at);

alter table public.gifts enable row level security;

revoke all on table public.gifts from anon, authenticated;
grant select on table public.gifts to authenticated;

create policy gifts_select_parties
on public.gifts
for select
to authenticated
using (
  public.is_active_world_member(world_id)
  and (sender_id = auth.uid() or recipient_id = auth.uid())
);

-- ------------------------------------------------------------
-- 2. send_gift()
-- ------------------------------------------------------------
create function public.send_gift(
  p_world_id uuid,
  p_recipient_id uuid,
  p_title text,
  p_message text,
  p_item_key text,
  p_box_key text,
  p_opens_at timestamptz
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
  v_message text;
  v_item_key text;
  v_box_key text;
  v_gift_id uuid;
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

  -- 锁 World，再验证成员与 World 状态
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

  -- 收件人必须是同一 World 的另一名 active 成员
  if p_recipient_id is null
     or p_recipient_id = v_user_id
     or not exists (
       select 1
       from public.world_members m
       where m.world_id = p_world_id
         and m.user_id = p_recipient_id
         and m.status = 'active'
     ) then
    raise exception 'invalid_recipient'
      using errcode = 'P0001';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if char_length(v_title) not between 1 and 40 then
    raise exception 'invalid_gift_title'
      using errcode = 'P0001';
  end if;

  v_message := btrim(coalesce(p_message, ''));
  if char_length(v_message) not between 1 and 1000 then
    raise exception 'invalid_gift_message'
      using errcode = 'P0001';
  end if;

  v_item_key := btrim(coalesce(p_item_key, ''));
  if v_item_key not in ('flower', 'star', 'heart') then
    raise exception 'invalid_gift_item'
      using errcode = 'P0001';
  end if;

  v_box_key := btrim(coalesce(p_box_key, ''));
  if v_box_key not in ('butter', 'pink', 'sky') then
    raise exception 'invalid_gift_box'
      using errcode = 'P0001';
  end if;

  if p_opens_at is null or p_opens_at <= now() then
    raise exception 'invalid_gift_open_time'
      using errcode = 'P0001';
  end if;

  insert into public.gifts (
    world_id,
    sender_id,
    recipient_id,
    title,
    message,
    item_key,
    box_key,
    opens_at
  )
  values (
    p_world_id,
    v_user_id,
    p_recipient_id,
    v_title,
    v_message,
    v_item_key,
    v_box_key,
    p_opens_at
  )
  returning id, created_at
  into v_gift_id, v_created_at;

  return jsonb_build_object(
    'success', true,
    'gift', jsonb_build_object(
      'id', v_gift_id,
      'world_id', p_world_id,
      'sender_id', v_user_id,
      'recipient_id', p_recipient_id,
      'title', v_title,
      'message', v_message,
      'item_key', v_item_key,
      'box_key', v_box_key,
      'opens_at', p_opens_at,
      'opened_at', null,
      'created_at', v_created_at
    )
  );
end;
$$;

alter function public.send_gift(uuid, uuid, text, text, text, text, timestamptz) owner to postgres;

comment on function public.send_gift(uuid, uuid, text, text, text, text, timestamptz) is
  '向同一 World 的另一名 active 成员送出惊喜礼物；sender_id 由 auth.uid() 决定。';

revoke all on function public.send_gift(uuid, uuid, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.send_gift(uuid, uuid, text, text, text, text, timestamptz) to authenticated;

-- ------------------------------------------------------------
-- 3. open_gift()
-- ------------------------------------------------------------
create function public.open_gift(p_gift_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_recipient_id uuid;
  v_opens_at timestamptz;
  v_opened_at timestamptz;
  v_world_status text;
  v_already_opened boolean := false;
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

  -- 只查询与当前用户有关的礼物，避免泄露其他礼物的存在性。
  select g.world_id, g.recipient_id, g.opens_at, g.opened_at
  into v_world_id, v_recipient_id, v_opens_at, v_opened_at
  from public.gifts g
  where g.id = p_gift_id
    and (g.sender_id = v_user_id or g.recipient_id = v_user_id);

  if not found then
    raise exception 'gift_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 World（L1）
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'gift_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 Gift（L2），重新读取
  select g.recipient_id, g.opens_at, g.opened_at
  into v_recipient_id, v_opens_at, v_opened_at
  from public.gifts g
  where g.id = p_gift_id
    and g.world_id = v_world_id
    and (g.sender_id = v_user_id or g.recipient_id = v_user_id)
  for update;

  if not found then
    raise exception 'gift_not_found'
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

  -- 只有收件人可以打开
  if v_recipient_id is distinct from v_user_id then
    raise exception 'gift_open_forbidden'
      using errcode = 'P0001';
  end if;

  if v_opened_at is not null then
    v_already_opened := true;

    return jsonb_build_object(
      'success', true,
      'gift_id', p_gift_id,
      'opened_at', v_opened_at,
      'already_opened', v_already_opened
    );
  end if;

  if v_opens_at > now() then
    raise exception 'gift_not_ready'
      using errcode = 'P0001';
  end if;

  update public.gifts
  set opened_at = now()
  where id = p_gift_id
  returning opened_at into v_opened_at;

  return jsonb_build_object(
    'success', true,
    'gift_id', p_gift_id,
    'opened_at', v_opened_at,
    'already_opened', v_already_opened
  );
end;
$$;

alter function public.open_gift(uuid) owner to postgres;

comment on function public.open_gift(uuid) is
  '收件人在开启时间到达后打开礼物；重复调用幂等成功，不修改原 opened_at。';

revoke all on function public.open_gift(uuid) from public, anon;
grant execute on function public.open_gift(uuid) to authenticated;
