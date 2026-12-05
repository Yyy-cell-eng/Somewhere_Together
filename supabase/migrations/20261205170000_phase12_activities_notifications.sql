-- ============================================================
-- Somewhere Together — Phase 12
-- Migration: activities + in-app notifications
--
-- 依赖：
--   20261205160000_phase12_letters_delivery.sql
--
-- 说明：
-- 1. activities 记录真实业务操作，客户端只读。
-- 2. notifications 为 World 内的站内通知，客户端只读 + RPC 标记已读。
-- 3. 所有触发器函数 owner = postgres，search_path 固定。
-- ============================================================

-- ------------------------------------------------------------
-- 1. activities
-- ------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  activity_type text not null,
  target_id uuid,
  title text not null,
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint activities_type_check check (
    activity_type in (
      'plant_seed', 'water', 'fertilize',
      'adopt_pet', 'feed', 'play', 'pet',
      'letter', 'gift', 'gift_open', 'memory'
    )
  )
);

comment on table public.activities is
  'World 真实活动流；客户端只读，由业务表触发器写入。';

create index activities_world_available_idx
  on public.activities (world_id, available_at desc, created_at desc);

alter table public.activities enable row level security;

revoke all on table public.activities from anon, authenticated;
grant select on table public.activities to authenticated;

create policy activities_select_active_members
on public.activities
for select
to authenticated
using (
  public.is_active_world_member(world_id)
  and available_at <= now()
);

-- ------------------------------------------------------------
-- 2. activity trigger functions
-- ------------------------------------------------------------
create function public.record_plant_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.created_by,
    'plant_seed',
    new.id,
    format('种下了「%s」', new.nickname)
  );
  return new;
end;
$$;

alter function public.record_plant_activity() owner to postgres;
revoke all on function public.record_plant_activity() from public, anon, authenticated;

create function public.record_plant_care_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nickname text;
begin
  select p.nickname
  into v_nickname
  from public.plants p
  where p.id = new.plant_id;

  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.actor_id,
    new.action,
    new.plant_id,
    case
      when new.action = 'water' then format('给「%s」浇了水', coalesce(v_nickname, '植物'))
      else format('给「%s」施了肥', coalesce(v_nickname, '植物'))
    end
  );
  return new;
end;
$$;

alter function public.record_plant_care_activity() owner to postgres;
revoke all on function public.record_plant_care_activity() from public, anon, authenticated;

create function public.record_pet_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.created_by,
    'adopt_pet',
    new.id,
    format('领养了「%s」', new.name)
  );
  return new;
end;
$$;

alter function public.record_pet_activity() owner to postgres;
revoke all on function public.record_pet_activity() from public, anon, authenticated;

create function public.record_pet_care_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select p.name
  into v_name
  from public.pets p
  where p.id = new.pet_id;

  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.actor_id,
    new.action,
    new.pet_id,
    case
      when new.action = 'feed' then format('喂了%s', coalesce(v_name, '宠物'))
      when new.action = 'play' then format('陪%s玩了一会儿', coalesce(v_name, '宠物'))
      else format('抚摸了%s', coalesce(v_name, '宠物'))
    end
  );
  return new;
end;
$$;

alter function public.record_pet_care_activity() owner to postgres;
revoke all on function public.record_pet_care_activity() from public, anon, authenticated;

create function public.record_letter_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title, available_at
  )
  values (
    new.world_id,
    new.sender_id,
    'letter',
    new.id,
    '寄出了一封信',
    new.deliver_at
  );
  return new;
end;
$$;

alter function public.record_letter_activity() owner to postgres;
revoke all on function public.record_letter_activity() from public, anon, authenticated;

create function public.record_gift_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.sender_id,
    'gift',
    new.id,
    '送出了一份礼物'
  );
  return new;
end;
$$;

alter function public.record_gift_activity() owner to postgres;
revoke all on function public.record_gift_activity() from public, anon, authenticated;

create function public.record_gift_open_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.recipient_id,
    'gift_open',
    new.id,
    '打开了一份礼物'
  );
  return new;
end;
$$;

alter function public.record_gift_open_activity() owner to postgres;
revoke all on function public.record_gift_open_activity() from public, anon, authenticated;

create function public.record_memory_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activities (
    world_id, actor_id, activity_type, target_id, title
  )
  values (
    new.world_id,
    new.created_by,
    'memory',
    new.id,
    format('记录了回忆「%s」', new.title)
  );
  return new;
end;
$$;

alter function public.record_memory_activity() owner to postgres;
revoke all on function public.record_memory_activity() from public, anon, authenticated;

create trigger plants_record_activity
after insert on public.plants
for each row execute function public.record_plant_activity();

create trigger plant_care_logs_record_activity
after insert on public.plant_care_logs
for each row execute function public.record_plant_care_activity();

create trigger pets_record_activity
after insert on public.pets
for each row execute function public.record_pet_activity();

create trigger pet_care_logs_record_activity
after insert on public.pet_care_logs
for each row execute function public.record_pet_care_activity();

create trigger letters_record_activity
after insert on public.letters
for each row execute function public.record_letter_activity();

create trigger gifts_record_activity
after insert on public.gifts
for each row execute function public.record_gift_activity();

create trigger gifts_record_open_activity
after update on public.gifts
for each row
when (old.opened_at is null and new.opened_at is not null)
execute function public.record_gift_open_activity();

create trigger memories_record_activity
after insert on public.memories
for each row execute function public.record_memory_activity();

-- 为已有业务数据回填活动流。
insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select p.world_id, p.created_by, 'plant_seed', p.id,
       format('种下了「%s」', p.nickname), p.planted_at, p.planted_at
from public.plants p;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select l.world_id, l.actor_id, l.action, l.plant_id,
       case when l.action = 'water'
         then format('给「%s」浇了水', coalesce(p.nickname, '植物'))
         else format('给「%s」施了肥', coalesce(p.nickname, '植物'))
       end,
       l.created_at, l.created_at
from public.plant_care_logs l
left join public.plants p on p.id = l.plant_id;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select p.world_id, p.created_by, 'adopt_pet', p.id,
       format('领养了「%s」', p.name), p.adopted_at, p.adopted_at
from public.pets p;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select l.world_id, l.actor_id, l.action, l.pet_id,
       case
         when l.action = 'feed' then format('喂了%s', coalesce(p.name, '宠物'))
         when l.action = 'play' then format('陪%s玩了一会儿', coalesce(p.name, '宠物'))
         else format('抚摸了%s', coalesce(p.name, '宠物'))
       end,
       l.created_at, l.created_at
from public.pet_care_logs l
left join public.pets p on p.id = l.pet_id;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select l.world_id, l.sender_id, 'letter', l.id,
       '寄出了一封信', l.deliver_at, l.created_at
from public.letters l;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select g.world_id, g.sender_id, 'gift', g.id,
       '送出了一份礼物', g.created_at, g.created_at
from public.gifts g;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select g.world_id, g.recipient_id, 'gift_open', g.id,
       '打开了一份礼物', g.opened_at, g.opened_at
from public.gifts g
where g.opened_at is not null;

insert into public.activities (world_id, actor_id, activity_type, target_id, title, available_at, created_at)
select m.world_id, m.created_by, 'memory', m.id,
       format('记录了回忆「%s」', m.title), m.created_at, m.created_at
from public.memories m;
-- ------------------------------------------------------------
-- 3. notifications
-- ------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete set null,
  notification_type text not null,
  title text not null,
  body text not null default '',
  target_id uuid not null,
  target_path text,
  available_at timestamptz not null default now(),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_type_check check (
    notification_type in (
      'letter_received', 'gift_received', 'gift_ready', 'partner_activity'
    )
  ),
  constraint notifications_unique_target
    unique (user_id, notification_type, target_id)
);

comment on table public.notifications is
  'World 站内通知；客户端只读，标记已读仅通过 RPC。';

create index notifications_user_available_idx
  on public.notifications (user_id, available_at desc, created_at desc);

alter table public.notifications enable row level security;

revoke all on table public.notifications from anon, authenticated;
grant select on table public.notifications to authenticated;

create policy notifications_select_own
on public.notifications
for select
to authenticated
using (
  user_id = auth.uid()
  and public.is_active_world_member(world_id)
  and available_at <= now()
);

-- ------------------------------------------------------------
-- 4. notification trigger functions
-- ------------------------------------------------------------
create function public.notify_letter_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    world_id, user_id, actor_id, notification_type, title, body,
    target_id, target_path, available_at
  )
  values (
    new.world_id, new.recipient_id, new.sender_id,
    'letter_received', '收到一封信', '对方寄来了一封信，等你打开。',
    new.id, '/letters', new.deliver_at
  )
  on conflict (user_id, notification_type, target_id) do nothing;
  return new;
end;
$$;

alter function public.notify_letter_received() owner to postgres;
revoke all on function public.notify_letter_received() from public, anon, authenticated;

create function public.notify_gift_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    world_id, user_id, actor_id, notification_type, title, body,
    target_id, target_path, available_at
  )
  values (
    new.world_id, new.recipient_id, new.sender_id,
    'gift_received', '收到一份礼物', '对方为你准备了一份礼物。',
    new.id, '/gifts', now()
  )
  on conflict (user_id, notification_type, target_id) do nothing;

  insert into public.notifications (
    world_id, user_id, actor_id, notification_type, title, body,
    target_id, target_path, available_at
  )
  values (
    new.world_id, new.recipient_id, new.sender_id,
    'gift_ready', '有一份礼物可以打开了', '到开启时间了，去看看这份心意吧。',
    new.id, '/gifts', new.opens_at
  )
  on conflict (user_id, notification_type, target_id) do nothing;

  return new;
end;
$$;

alter function public.notify_gift_received() owner to postgres;
revoke all on function public.notify_gift_received() from public, anon, authenticated;

-- 礼物打开后，把该礼物的 received / ready 通知标记为已读，避免继续显示未读。
create function public.resolve_gift_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications
  set read_at = coalesce(read_at, now())
  where target_id = new.id
    and notification_type in ('gift_received', 'gift_ready');
  return new;
end;
$$;

alter function public.resolve_gift_notifications() owner to postgres;
revoke all on function public.resolve_gift_notifications() from public, anon, authenticated;

create function public.notify_partner_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_target_path text;
begin
  if new.activity_type in ('letter', 'gift', 'gift_open') then
    return new;
  end if;

  select m.user_id
  into v_user_id
  from public.world_members m
  where m.world_id = new.world_id
    and m.user_id <> new.actor_id
    and m.status = 'active'
  limit 1;

  if v_user_id is null then
    return new;
  end if;

  v_target_path := case
    when new.activity_type in ('plant_seed', 'water', 'fertilize') then '/garden'
    when new.activity_type in ('adopt_pet', 'feed', 'play', 'pet') then '/pet'
    when new.activity_type = 'memory' then '/memories'
    else '/'
  end;

  insert into public.notifications (
    world_id, user_id, actor_id, notification_type, title, body,
    target_id, target_path, available_at
  )
  values (
    new.world_id, v_user_id, new.actor_id,
    'partner_activity', '对方完成了一次互动', new.title,
    new.id, v_target_path, new.available_at
  )
  on conflict (user_id, notification_type, target_id) do nothing;

  return new;
end;
$$;

alter function public.notify_partner_activity() owner to postgres;
revoke all on function public.notify_partner_activity() from public, anon, authenticated;

create trigger letters_notify_received
after insert on public.letters
for each row execute function public.notify_letter_received();

create trigger gifts_notify_received
after insert on public.gifts
for each row execute function public.notify_gift_received();

create trigger gifts_resolve_notifications
after update on public.gifts
for each row
when (old.opened_at is null and new.opened_at is not null)
execute function public.resolve_gift_notifications();

create trigger activities_notify_partner
after insert on public.activities
for each row execute function public.notify_partner_activity();

-- ------------------------------------------------------------
-- 5. notification RPCs
-- ------------------------------------------------------------
create function public.mark_notification_read(p_notification_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_read_at timestamptz;
  v_available_at timestamptz;
  v_updated integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  select n.world_id, n.read_at, n.available_at
  into v_world_id, v_read_at, v_available_at
  from public.notifications n
  where n.id = p_notification_id
    and n.user_id = v_user_id;

  if not found then
    raise exception 'notification_not_found'
      using errcode = 'P0001';
  end if;

  if not public.is_active_world_member(v_world_id) then
    raise exception 'not_world_member'
      using errcode = 'P0001';
  end if;

  if v_available_at > now() then
    raise exception 'notification_not_available'
      using errcode = 'P0001';
  end if;

  if v_read_at is not null then
    return jsonb_build_object(
      'success', true,
      'notification_id', p_notification_id,
      'read_at', v_read_at,
      'already_read', true
    );
  end if;

  update public.notifications
  set read_at = now()
  where id = p_notification_id
    and user_id = v_user_id
    and read_at is null
  returning read_at into v_read_at;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    select n.read_at into v_read_at
    from public.notifications n
    where n.id = p_notification_id and n.user_id = v_user_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'notification_id', p_notification_id,
    'read_at', v_read_at,
    'already_read', false
  );
end;
$$;

alter function public.mark_notification_read(uuid) owner to postgres;
revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

create function public.mark_all_notifications_read()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_updated integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated'
      using errcode = 'P0001';
  end if;

  update public.notifications
  set read_at = now()
  where user_id = v_user_id
    and read_at is null
    and available_at <= now()
    and public.is_active_world_member(world_id);

  get diagnostics v_updated = row_count;

  return jsonb_build_object(
    'success', true,
    'marked_count', v_updated
  );
end;
$$;

alter function public.mark_all_notifications_read() owner to postgres;
revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;
