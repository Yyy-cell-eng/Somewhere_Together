-- ============================================================
-- Somewhere Together — Phase 12
-- Migration: scheduled letter delivery
--
-- 依赖：
--   20261205130000_phase8_letters.sql
--
-- 说明：
-- 1. 增加 deliver_at；历史信件立即送达。
-- 2. 收件人在 deliver_at 之前看不到信件行。
-- 3. send_letter 增加 p_deliver_at 参数。
-- ============================================================

alter table public.letters
add column deliver_at timestamptz not null default now();

create index letters_recipient_deliver_idx
  on public.letters (recipient_id, deliver_at);

drop policy if exists letters_select_parties on public.letters;

create policy letters_select_parties
on public.letters
for select
to authenticated
using (
  public.is_active_world_member(world_id)
  and (
    sender_id = auth.uid()
    or (recipient_id = auth.uid() and deliver_at <= now())
  )
);

-- 旧签名没有 deliver_at，需要替换为唯一的新签名。
drop function public.send_letter(uuid, uuid, text, text, text, text);

create function public.send_letter(
  p_world_id uuid,
  p_recipient_id uuid,
  p_title text,
  p_content text,
  p_stationery text,
  p_sticker text,
  p_deliver_at timestamptz default now()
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
  v_deliver_at timestamptz;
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

  -- 过去时间按立即送达处理；客户端仍应做未来时间校验。
  v_deliver_at := coalesce(p_deliver_at, now());
  if v_deliver_at <= now() then
    v_deliver_at := now();
  end if;

  insert into public.letters (
    world_id,
    sender_id,
    recipient_id,
    title,
    content,
    stationery,
    sticker,
    deliver_at
  )
  values (
    p_world_id,
    v_user_id,
    p_recipient_id,
    v_title,
    v_content,
    v_stationery,
    v_sticker,
    v_deliver_at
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
      'deliver_at', v_deliver_at,
      'read_at', null
    )
  );
end;
$$;

alter function public.send_letter(uuid, uuid, text, text, text, text, timestamptz)
  owner to postgres;

revoke all on function public.send_letter(uuid, uuid, text, text, text, text, timestamptz)
  from public, anon;
grant execute on function public.send_letter(uuid, uuid, text, text, text, text, timestamptz)
  to authenticated;

create or replace function public.mark_letter_read(p_letter_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_recipient_id uuid;
  v_deliver_at timestamptz;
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

  select l.world_id, l.recipient_id, l.deliver_at, l.read_at
  into v_world_id, v_recipient_id, v_deliver_at, v_read_at
  from public.letters l
  where l.id = p_letter_id
    and (l.sender_id = v_user_id or l.recipient_id = v_user_id);

  if not found then
    raise exception 'letter_not_found'
      using errcode = 'P0001';
  end if;

  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'letter_not_found'
      using errcode = 'P0001';
  end if;

  select l.recipient_id, l.deliver_at, l.read_at
  into v_recipient_id, v_deliver_at, v_read_at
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

  if v_recipient_id is distinct from v_user_id then
    raise exception 'letter_read_forbidden'
      using errcode = 'P0001';
  end if;

  if v_deliver_at > now() then
    raise exception 'letter_not_ready'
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
revoke all on function public.mark_letter_read(uuid) from public, anon;
grant execute on function public.mark_letter_read(uuid) to authenticated;

comment on function public.send_letter(uuid, uuid, text, text, text, text, timestamptz) is
  '寄信并设置送达时间；收件人在 deliver_at 前不可读取。';
comment on function public.mark_letter_read(uuid) is
  '收件人标记已读；未到送达时间返回 letter_not_ready。';
