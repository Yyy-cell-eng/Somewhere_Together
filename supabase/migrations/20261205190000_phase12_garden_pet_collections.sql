-- ============================================================
-- Somewhere Together — Phase 12
-- Migration: Garden / Pet collections, decorations and pet growth
--
-- 依赖：
--   20261205110000_phase6_plants.sql
--   20261205120000_phase7_pets.sql
--
-- 说明：
-- 1. 装饰图鉴自动按照顾进度解锁。
-- 2. 每个 World 每种装饰只解锁一次，最多选择一个当前装饰。
-- 3. 客户端只能 SELECT，写入通过 RPC/触发器。
-- ============================================================

-- ============================================================
-- Garden catalog
-- ============================================================
create table public.garden_decorations (
  key text primary key,
  name text not null,
  description text not null default '',
  unlock_care_points integer not null check (unlock_care_points >= 0),
  sprite_key text not null,
  sort_order integer not null default 0,
  constraint garden_decorations_sprite_check
    check (sprite_key in ('flower', 'star', 'heart', 'cloud'))
);

insert into public.garden_decorations
  (key, name, description, unlock_care_points, sprite_key, sort_order)
values
  ('butterfly', '小蝴蝶', '在花盆边轻轻停留。', 3, 'star', 10),
  ('lantern', '小灯笼', '夜里给花园一点暖光。', 6, 'heart', 20),
  ('bench', '小木凳', '一起坐下看看花。', 9, 'cloud', 30),
  ('flower_arch', '花拱门', '花园开满花时出现的拱门。', 12, 'flower', 40);

alter table public.garden_decorations enable row level security;
revoke all on table public.garden_decorations from anon, authenticated;
grant select on table public.garden_decorations to authenticated;
create policy garden_decorations_read
on public.garden_decorations for select to authenticated using (true);

create table public.world_garden_decorations (
  world_id uuid not null references public.worlds (id) on delete restrict,
  decoration_key text not null references public.garden_decorations (key) on delete restrict,
  unlocked_at timestamptz not null default now(),
  selected boolean not null default false,
  primary key (world_id, decoration_key)
);

create unique index world_garden_decorations_one_selected
on public.world_garden_decorations (world_id)
where selected;

alter table public.world_garden_decorations enable row level security;
revoke all on table public.world_garden_decorations from anon, authenticated;
grant select on table public.world_garden_decorations to authenticated;
create policy world_garden_decorations_select
on public.world_garden_decorations for select to authenticated
using (public.is_active_world_member(world_id));

create function public.unlock_garden_decorations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.world_garden_decorations (world_id, decoration_key)
  select new.world_id, d.key
  from public.garden_decorations d
  where d.unlock_care_points <= new.care_points
  on conflict (world_id, decoration_key) do nothing;
  return new;
end;
$$;

alter function public.unlock_garden_decorations() owner to postgres;
revoke all on function public.unlock_garden_decorations() from public, anon, authenticated;

create trigger plants_unlock_garden_decorations
after insert or update on public.plants
for each row execute function public.unlock_garden_decorations();

-- 为已经存在的植物补齐解锁。
insert into public.world_garden_decorations (world_id, decoration_key)
select p.world_id, d.key
from public.plants p
join public.garden_decorations d
  on d.unlock_care_points <= p.care_points
on conflict (world_id, decoration_key) do nothing;

create function public.select_garden_decoration(
  p_world_id uuid,
  p_decoration_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select w.status into v_world_status
  from public.worlds w where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.world_members m
    where m.world_id = p_world_id
      and m.user_id = v_user_id
      and m.status = 'active'
  ) then
    raise exception 'not_world_member' using errcode = 'P0001';
  end if;

  if v_world_status is distinct from 'active' then
    raise exception 'world_archived' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.world_garden_decorations d
    where d.world_id = p_world_id and d.decoration_key = p_decoration_key
  ) then
    raise exception 'garden_decoration_not_unlocked' using errcode = 'P0001';
  end if;

  update public.world_garden_decorations
  set selected = false
  where world_id = p_world_id and selected;

  update public.world_garden_decorations
  set selected = true
  where world_id = p_world_id and decoration_key = p_decoration_key;

  return jsonb_build_object(
    'success', true,
    'world_id', p_world_id,
    'decoration_key', p_decoration_key
  );
end;
$$;

alter function public.select_garden_decoration(uuid, text) owner to postgres;
revoke all on function public.select_garden_decoration(uuid, text) from public, anon;
grant execute on function public.select_garden_decoration(uuid, text) to authenticated;

-- ============================================================
-- Pet growth and catalog
-- ============================================================
alter table public.pets
add column care_count integer not null default 0
check (care_count >= 0);

-- 历史宠物按已有照顾日志回填。
update public.pets p
set care_count = (
  select count(*)::integer
  from public.pet_care_logs l
  where l.pet_id = p.id
);

-- 保留现有 stage；成长阶段只会在之后的新照顾操作中推进。
create table public.pet_decorations (
  key text primary key,
  name text not null,
  description text not null default '',
  unlock_care_count integer not null check (unlock_care_count >= 0),
  sprite_key text not null,
  sort_order integer not null default 0,
  constraint pet_decorations_sprite_check
    check (sprite_key in ('ball', 'heart', 'star', 'cloud'))
);

insert into public.pet_decorations
  (key, name, description, unlock_care_count, sprite_key, sort_order)
values
  ('ribbon', '小蝴蝶结', '轻轻系在脖子上的蝴蝶结。', 3, 'heart', 10),
  ('bell', '小铃铛', '走路时会发出很轻的声音。', 6, 'star', 20),
  ('cushion', '软垫子', '它最喜欢的午睡位置。', 9, 'cloud', 30),
  ('crown', '小皇冠', '照顾很久以后才会出现的皇冠。', 15, 'star', 40);

alter table public.pet_decorations enable row level security;
revoke all on table public.pet_decorations from anon, authenticated;
grant select on table public.pet_decorations to authenticated;
create policy pet_decorations_read
on public.pet_decorations for select to authenticated using (true);

create table public.world_pet_decorations (
  world_id uuid not null references public.worlds (id) on delete restrict,
  decoration_key text not null references public.pet_decorations (key) on delete restrict,
  unlocked_at timestamptz not null default now(),
  selected boolean not null default false,
  primary key (world_id, decoration_key)
);

create unique index world_pet_decorations_one_selected
on public.world_pet_decorations (world_id)
where selected;

alter table public.world_pet_decorations enable row level security;
revoke all on table public.world_pet_decorations from anon, authenticated;
grant select on table public.world_pet_decorations to authenticated;
create policy world_pet_decorations_select
on public.world_pet_decorations for select to authenticated
using (public.is_active_world_member(world_id));

create function public.increment_pet_care_and_growth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_stage text;
begin
  select p.care_count, p.stage
  into v_count, v_stage
  from public.pets p
  where p.id = new.pet_id
  for update;

  if v_count is null then
    return new;
  end if;

  v_count := v_count + 1;

  if v_count >= 15 then
    v_stage := 'adult';
  elsif v_count >= 5 and v_stage = 'baby' then
    v_stage := 'young';
  end if;

  update public.pets
  set care_count = v_count, stage = v_stage
  where id = new.pet_id;

  return new;
end;
$$;

alter function public.increment_pet_care_and_growth() owner to postgres;
revoke all on function public.increment_pet_care_and_growth() from public, anon, authenticated;

create trigger pet_care_logs_increment_growth
after insert on public.pet_care_logs
for each row execute function public.increment_pet_care_and_growth();

create function public.unlock_pet_decorations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.world_pet_decorations (world_id, decoration_key)
  select new.world_id, d.key
  from public.pet_decorations d
  where d.unlock_care_count <= new.care_count
  on conflict (world_id, decoration_key) do nothing;
  return new;
end;
$$;

alter function public.unlock_pet_decorations() owner to postgres;
revoke all on function public.unlock_pet_decorations() from public, anon, authenticated;

create trigger pets_unlock_pet_decorations
after insert or update on public.pets
for each row execute function public.unlock_pet_decorations();

-- 为已有宠物补齐解锁。
insert into public.world_pet_decorations (world_id, decoration_key)
select p.world_id, d.key
from public.pets p
join public.pet_decorations d
  on d.unlock_care_count <= p.care_count
on conflict (world_id, decoration_key) do nothing;

create function public.select_pet_decoration(
  p_world_id uuid,
  p_decoration_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select w.status into v_world_status
  from public.worlds w where w.id = p_world_id
  for update;

  if not found then
    raise exception 'world_not_found' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.world_members m
    where m.world_id = p_world_id
      and m.user_id = v_user_id
      and m.status = 'active'
  ) then
    raise exception 'not_world_member' using errcode = 'P0001';
  end if;

  if v_world_status is distinct from 'active' then
    raise exception 'world_archived' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.world_pet_decorations d
    where d.world_id = p_world_id and d.decoration_key = p_decoration_key
  ) then
    raise exception 'pet_decoration_not_unlocked' using errcode = 'P0001';
  end if;

  update public.world_pet_decorations
  set selected = false
  where world_id = p_world_id and selected;

  update public.world_pet_decorations
  set selected = true
  where world_id = p_world_id and decoration_key = p_decoration_key;

  return jsonb_build_object(
    'success', true,
    'world_id', p_world_id,
    'decoration_key', p_decoration_key
  );
end;
$$;

alter function public.select_pet_decoration(uuid, text) owner to postgres;
revoke all on function public.select_pet_decoration(uuid, text) from public, anon;
grant execute on function public.select_pet_decoration(uuid, text) to authenticated;
