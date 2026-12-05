-- ============================================================
-- Somewhere Together — Phase 8
-- Migration: letters + Letter RPCs
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 信件只属于一个 World 的两名 active 成员。
-- 2. authenticated 只能 SELECT 自己的收发信件；所有写入通过 RPC。
-- 3. 发件人由 auth.uid() 决定，客户端不能伪造。
-- ============================================================

-- ------------------------------------------------------------
-- 1. letters
-- ------------------------------------------------------------
create table public.letters (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  sender_id uuid not null references public.profiles (id) on delete restrict,
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  title text not null,
  content text not null,
  stationery text not null default 'cream',
  sticker text not null default 'none',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint letters_no_self_recipient
    check (sender_id <> recipient_id),
  constraint letters_title_length
    check (char_length(btrim(title)) between 1 and 40),
  constraint letters_content_length
    check (char_length(btrim(content)) between 1 and 4000),
  constraint letters_stationery_check
    check (stationery in ('cream', 'pink', 'sky')),
  constraint letters_sticker_check
    check (sticker in ('none', 'heart', 'flower', 'star'))
);

comment on table public.letters is
  'World 内两名成员之间的信件；客户端只读自己的收发信件，写入只通过 send_letter() / mark_letter_read()。';

create index letters_world_created_idx
  on public.letters (world_id, created_at desc);

create index letters_recipient_read_idx
  on public.letters (recipient_id, read_at);

alter table public.letters enable row level security;

revoke all on table public.letters from anon, authenticated;
grant select on table public.letters to authenticated;

create policy letters_select_parties
on public.letters
for select
to authenticated
using (
  public.is_active_world_member(world_id)
  and (sender_id = auth.uid() or recipient_id = auth.uid())
);

-- ------------------------------------------------------------
-- 2. send_letter()
-- ------------------------------------------------------------
create function public.send_letter(
  p_world_id uuid,
  p_recipient_id uuid,
  p_title text,
  p_content text,
  p_stationery text,
  p_sticker text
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
  v_stationery text;
  v_sticker text;
  v_letter_id uuid;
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
    raise exception 'invalid_letter_title'
      using errcode = 'P0001';
  end if;

  v_content := btrim(coalesce(p_content, ''));
  if char_length(v_content) not between 1 and 4000 then
    raise exception 'invalid_letter_content'
      using errcode = 'P0001';
  end if;

  v_stationery := btrim(coalesce(p_stationery, ''));
  if v_stationery not in ('cream', 'pink', 'sky') then
    raise exception 'invalid_letter_stationery'
      using errcode = 'P0001';
  end if;

  v_sticker := btrim(coalesce(p_sticker, ''));
  if v_sticker not in ('none', 'heart', 'flower', 'star') then
    raise exception 'invalid_letter_sticker'
      using errcode = 'P0001';
  end if;

  insert into public.letters (
    world_id,
    sender_id,
    recipient_id,
    title,
    content,
    stationery,
    sticker
  )
  values (
    p_world_id,
    v_user_id,
    p_recipient_id,
    v_title,
    v_content,
    v_stationery,
    v_sticker
  )
  returning id, created_at
  into v_letter_id, v_created_at;

  return jsonb_build_object(
    'success', true,
    'letter', jsonb_build_object(
      'id', v_letter_id,
      'world_id', p_world_id,
      'sender_id', v_user_id,
      'recipient_id', p_recipient_id,
      'title', v_title,
      'content', v_content,
      'stationery', v_stationery,
      'sticker', v_sticker,
      'created_at', v_created_at,
      'read_at', null
    )
  );
end;
$$;

alter function public.send_letter(uuid, uuid, text, text, text, text) owner to postgres;

comment on function public.send_letter(uuid, uuid, text, text, text, text) is
  '向同一 World 的另一名 active 成员寄信；sender_id 由 auth.uid() 决定。';

revoke all on function public.send_letter(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.send_letter(uuid, uuid, text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 3. mark_letter_read()
-- ------------------------------------------------------------
create function public.mark_letter_read(p_letter_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_recipient_id uuid;
  v_read_at timestamptz;
  v_world_status text;
  v_already_read boolean := false;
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

  -- 只允许读取与当前用户有关的信件，避免泄露其他信件的存在性。
  select l.world_id, l.recipient_id, l.read_at
  into v_world_id, v_recipient_id, v_read_at
  from public.letters l
  where l.id = p_letter_id
    and (l.sender_id = v_user_id or l.recipient_id = v_user_id);

  if not found then
    raise exception 'letter_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 World（L1）
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'letter_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 Letter（L2），重新读取
  select l.recipient_id, l.read_at
  into v_recipient_id, v_read_at
  from public.letters l
  where l.id = p_letter_id
    and l.world_id = v_world_id
    and (l.sender_id = v_user_id or l.recipient_id = v_user_id)
  for update;

  if not found then
    raise exception 'letter_not_found'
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

  -- 只有收件人可以标记已读
  if v_recipient_id is distinct from v_user_id then
    raise exception 'letter_read_forbidden'
      using errcode = 'P0001';
  end if;

  if v_read_at is not null then
    v_already_read := true;

    return jsonb_build_object(
      'success', true,
      'letter_id', p_letter_id,
      'read_at', v_read_at,
      'already_read', v_already_read
    );
  end if;

  update public.letters
  set read_at = now()
  where id = p_letter_id
  returning read_at into v_read_at;

  return jsonb_build_object(
    'success', true,
    'letter_id', p_letter_id,
    'read_at', v_read_at,
    'already_read', v_already_read
  );
end;
$$;

alter function public.mark_letter_read(uuid) owner to postgres;

comment on function public.mark_letter_read(uuid) is
  '收件人将信件标记为已读；重复调用幂等成功，不修改原 read_at。';

revoke all on function public.mark_letter_read(uuid) from public, anon;
grant execute on function public.mark_letter_read(uuid) to authenticated;
