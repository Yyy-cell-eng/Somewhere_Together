-- ============================================================
-- Somewhere Together — Phase 6
-- Migration: plants + plant_care_logs + Garden RPCs
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 每个 World 当前只展示一株植物。
-- 2. authenticated 只能 SELECT；所有写入通过 SECURITY DEFINER RPC。
-- 3. 植物操作先锁 World，再锁植物，保持统一锁顺序。
-- ============================================================

-- ------------------------------------------------------------
-- 1. plants
-- ------------------------------------------------------------
create table public.plants (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  nickname text not null,
  species_key text not null default 'daisy',
  stage text not null default 'seed',
  care_points integer not null default 0,
  planted_at timestamptz not null default now(),
  last_watered_at timestamptz,
  last_fertilized_at timestamptz,
  last_cared_by uuid references public.profiles (id) on delete set null,
  last_cared_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plants_nickname_length
    check (char_length(btrim(nickname)) between 1 and 24),
  constraint plants_species_key_format
    check (species_key ~ '^[a-z0-9_]{1,32}$'),
  constraint plants_stage_check
    check (stage in ('seed', 'sprout', 'small', 'growing', 'bloom')),
  constraint plants_care_points_check
    check (care_points between 0 and 20),
  constraint plants_world_unique
    unique (world_id),
  -- 供 plant_care_logs 的复合外键使用，确保日志中的 world_id 与植物一致
  constraint plants_id_world_unique
    unique (id, world_id)
);

comment on table public.plants is
  '每个 World 的一株共享植物；客户端只读，写入只通过 plant_seed() / care_for_plant()。';
comment on column public.plants.species_key is
  '植物类型 key，例如 daisy / tulip / sunflower。';
comment on column public.plants.stage is
  '生长阶段：seed / sprout / small / growing / bloom。';
comment on column public.plants.care_points is
  '照顾值 0–20，影响生长阶段。';


create trigger plants_set_updated_at
before update on public.plants
for each row
execute function public.set_updated_at();

alter table public.plants enable row level security;

revoke all on table public.plants from anon, authenticated;
grant select on table public.plants to authenticated;

create policy plants_select_active_members
on public.plants
for select
to authenticated
using (public.is_active_world_member(world_id));

-- ------------------------------------------------------------
-- 2. plant_care_logs
-- ------------------------------------------------------------
create table public.plant_care_logs (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null,
  world_id uuid not null references public.worlds (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null,
  created_at timestamptz not null default now(),
  constraint plant_care_logs_action_check
    check (action in ('water', 'fertilize')),
  constraint plant_care_logs_plant_world_fkey
    foreign key (plant_id, world_id)
    references public.plants (id, world_id)
    on delete cascade
);

comment on table public.plant_care_logs is
  '植物照顾记录；客户端只读，写入只通过 care_for_plant()。';

create index plant_care_logs_plant_created_idx
  on public.plant_care_logs (plant_id, created_at desc);

create index plant_care_logs_world_created_idx
  on public.plant_care_logs (world_id, created_at desc);

alter table public.plant_care_logs enable row level security;

revoke all on table public.plant_care_logs from anon, authenticated;
grant select on table public.plant_care_logs to authenticated;

create policy plant_care_logs_select_active_members
on public.plant_care_logs
for select
to authenticated
using (public.is_active_world_member(world_id));

-- ------------------------------------------------------------
-- 3. plant_seed()
-- ------------------------------------------------------------
create function public.plant_seed(
  p_world_id uuid,
  p_nickname text,
  p_species_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_status text;
  v_nickname text;
  v_species_key text;
  v_plant_id uuid;
  v_planted_at timestamptz;
begin
  -- 身份与 profile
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

  -- 锁 World，再验证成员与状态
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

  -- 输入校验
  v_nickname := btrim(coalesce(p_nickname, ''));
  if char_length(v_nickname) not between 1 and 24 then
    raise exception 'invalid_plant_name'
      using errcode = 'P0001';
  end if;

  v_species_key := btrim(coalesce(p_species_key, ''));
  if v_species_key !~ '^[a-z0-9_]{1,32}$' then
    raise exception 'invalid_plant_species'
      using errcode = 'P0001';
  end if;

  -- 每个 World 只能有一株；unique(world_id) 兜底
  insert into public.plants (
    world_id,
    nickname,
    species_key,
    stage,
    care_points,
    created_by
  )
  values (
    p_world_id,
    v_nickname,
    v_species_key,
    'seed',
    0,
    v_user_id
  )
  on conflict (world_id) do nothing
  returning id, planted_at
  into v_plant_id, v_planted_at;

  if not found then
    raise exception 'plant_already_exists'
      using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'success', true,
    'plant', jsonb_build_object(
      'id', v_plant_id,
      'world_id', p_world_id,
      'nickname', v_nickname,
      'species_key', v_species_key,
      'stage', 'seed',
      'care_points', 0,
      'planted_at', v_planted_at,
      'last_watered_at', null,
      'last_fertilized_at', null,
      'last_cared_by', null,
      'last_cared_at', null
    )
  );
end;
$$;

alter function public.plant_seed(uuid, text, text) owner to postgres;

comment on function public.plant_seed(uuid, text, text) is
  '为当前 active World 种下一株植物；每个 World 只能有一株。';

revoke all on function public.plant_seed(uuid, text, text) from public, anon;
grant execute on function public.plant_seed(uuid, text, text) to authenticated;

-- ------------------------------------------------------------
-- 4. care_for_plant()
-- ------------------------------------------------------------
create function public.care_for_plant(
  p_plant_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_world_id uuid;
  v_world_status text;
  v_nickname text;
  v_species_key text;
  v_stage text;
  v_care_points integer;
  v_planted_at timestamptz;
  v_last_watered_at timestamptz;
  v_last_fertilized_at timestamptz;
  v_action text;
  v_new_points integer;
  v_new_stage text;
  v_cared_at timestamptz;
  v_log_id uuid;
  v_log_created_at timestamptz;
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

  -- 先读 plant 的 world_id，仅用于确定锁定目标。
  select p.world_id
  into v_world_id
  from public.plants p
  where p.id = p_plant_id;

  if not found then
    raise exception 'plant_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 World（L1）
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'plant_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 Plant（L2），重新读取
  select
    p.nickname,
    p.species_key,
    p.stage,
    p.care_points,
    p.planted_at,
    p.last_watered_at,
    p.last_fertilized_at
  into
    v_nickname,
    v_species_key,
    v_stage,
    v_care_points,
    v_planted_at,
    v_last_watered_at,
    v_last_fertilized_at
  from public.plants p
  where p.id = p_plant_id
    and p.world_id = v_world_id
  for update;

  if not found then
    raise exception 'plant_not_found'
      using errcode = 'P0001';
  end if;

  -- active 成员与 World 状态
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

  v_action := lower(btrim(coalesce(p_action, '')));

  if v_action not in ('water', 'fertilize') then
    raise exception 'invalid_plant_action'
      using errcode = 'P0001';
  end if;

  if v_care_points >= 20 then
    raise exception 'plant_care_limit_reached'
      using errcode = 'P0001';
  end if;

  v_new_points := v_care_points + 1;

  v_new_stage := case
    when v_new_points >= 12 then 'bloom'
    when v_new_points >= 9 then 'growing'
    when v_new_points >= 6 then 'small'
    when v_new_points >= 3 then 'sprout'
    else 'seed'
  end;

  update public.plants
  set
    care_points = v_new_points,
    stage = v_new_stage,
    last_watered_at = case
      when v_action = 'water' then now()
      else last_watered_at
    end,
    last_fertilized_at = case
      when v_action = 'fertilize' then now()
      else last_fertilized_at
    end,
    last_cared_by = v_user_id,
    last_cared_at = now()
  where id = p_plant_id
  returning
    care_points,
    stage,
    last_watered_at,
    last_fertilized_at,
    last_cared_at
  into
    v_care_points,
    v_stage,
    v_last_watered_at,
    v_last_fertilized_at,
    v_cared_at;

  insert into public.plant_care_logs (
    plant_id,
    world_id,
    actor_id,
    action
  )
  values (
    p_plant_id,
    v_world_id,
    v_user_id,
    v_action
  )
  returning id, created_at
  into v_log_id, v_log_created_at;

  return jsonb_build_object(
    'success', true,
    'plant', jsonb_build_object(
      'id', p_plant_id,
      'world_id', v_world_id,
      'nickname', v_nickname,
      'species_key', v_species_key,
      'stage', v_stage,
      'care_points', v_care_points,
      'planted_at', v_planted_at,
      'last_watered_at', v_last_watered_at,
      'last_fertilized_at', v_last_fertilized_at,
      'last_cared_by', v_user_id,
      'last_cared_at', v_cared_at
    ),
    'log', jsonb_build_object(
      'id', v_log_id,
      'plant_id', p_plant_id,
      'world_id', v_world_id,
      'actor_id', v_user_id,
      'action', v_action,
      'created_at', v_log_created_at
    )
  );
end;
$$;

alter function public.care_for_plant(uuid, text) owner to postgres;

comment on function public.care_for_plant(uuid, text) is
  '给植物浇水或施肥 +1 照顾值；同一事务写入 plant_care_logs。';

revoke all on function public.care_for_plant(uuid, text) from public, anon;
grant execute on function public.care_for_plant(uuid, text) to authenticated;
