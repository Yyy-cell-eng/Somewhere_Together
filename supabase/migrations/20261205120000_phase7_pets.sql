-- ============================================================
-- Somewhere Together — Phase 7
-- Migration: pets + pet_care_logs + Pet RPCs
--
-- 依赖：
--   20261205020000_phase4_profiles_worlds_members_invites.sql
--
-- 说明：
-- 1. 每个 World 当前只展示一只宠物。
-- 2. authenticated 只能 SELECT；所有写入通过 SECURITY DEFINER RPC。
-- 3. 宠物操作先锁 World，再锁宠物，保持统一锁顺序。
-- ============================================================

-- ------------------------------------------------------------
-- 1. pets
-- ------------------------------------------------------------
create table public.pets (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete restrict,
  name text not null,
  species_key text not null default 'cat',
  stage text not null default 'young',
  happiness integer not null default 70,
  energy integer not null default 70,
  hunger integer not null default 25,
  adopted_at timestamptz not null default now(),
  last_fed_at timestamptz,
  last_played_at timestamptz,
  last_petted_at timestamptz,
  last_cared_by uuid references public.profiles (id) on delete set null,
  last_cared_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pets_name_length
    check (char_length(btrim(name)) between 1 and 24),
  constraint pets_species_key_format
    check (species_key ~ '^[a-z0-9_]{1,32}$'),
  constraint pets_stage_check
    check (stage in ('baby', 'young', 'adult')),
  constraint pets_happiness_check
    check (happiness between 0 and 100),
  constraint pets_energy_check
    check (energy between 0 and 100),
  constraint pets_hunger_check
    check (hunger between 0 and 100),
  constraint pets_world_unique
    unique (world_id),
  -- 供 pet_care_logs 的复合外键使用，确保日志中的 world_id 与宠物一致
  constraint pets_id_world_unique
    unique (id, world_id)
);

comment on table public.pets is
  '每个 World 的一只共享宠物；客户端只读，写入只通过 adopt_pet() / care_for_pet()。';
comment on column public.pets.species_key is
  '宠物类型 key，例如 cat / dog / bunny。';
comment on column public.pets.stage is
  '成长阶段：baby / young / adult。';
comment on column public.pets.hunger is
  '饥饿度 0–100，越低越舒服。';

create trigger pets_set_updated_at
before update on public.pets
for each row
execute function public.set_updated_at();

alter table public.pets enable row level security;

revoke all on table public.pets from anon, authenticated;
grant select on table public.pets to authenticated;

create policy pets_select_active_members
on public.pets
for select
to authenticated
using (public.is_active_world_member(world_id));

-- ------------------------------------------------------------
-- 2. pet_care_logs
-- ------------------------------------------------------------
create table public.pet_care_logs (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null,
  world_id uuid not null references public.worlds (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null,
  created_at timestamptz not null default now(),
  constraint pet_care_logs_action_check
    check (action in ('feed', 'play', 'pet')),
  constraint pet_care_logs_pet_world_fkey
    foreign key (pet_id, world_id)
    references public.pets (id, world_id)
    on delete cascade
);

comment on table public.pet_care_logs is
  '宠物照顾记录；客户端只读，写入只通过 care_for_pet()。';

create index pet_care_logs_pet_created_idx
  on public.pet_care_logs (pet_id, created_at desc);

create index pet_care_logs_world_created_idx
  on public.pet_care_logs (world_id, created_at desc);

alter table public.pet_care_logs enable row level security;

revoke all on table public.pet_care_logs from anon, authenticated;
grant select on table public.pet_care_logs to authenticated;

create policy pet_care_logs_select_active_members
on public.pet_care_logs
for select
to authenticated
using (public.is_active_world_member(world_id));

-- ------------------------------------------------------------
-- 3. adopt_pet()
-- ------------------------------------------------------------
create function public.adopt_pet(
  p_world_id uuid,
  p_name text,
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
  v_name text;
  v_species_key text;
  v_pet_id uuid;
  v_adopted_at timestamptz;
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

  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) not between 1 and 24 then
    raise exception 'invalid_pet_name'
      using errcode = 'P0001';
  end if;

  v_species_key := btrim(coalesce(p_species_key, ''));
  if v_species_key !~ '^[a-z0-9_]{1,32}$' then
    raise exception 'invalid_pet_species'
      using errcode = 'P0001';
  end if;

  -- 每个 World 只能有一只宠物；unique(world_id) 兜底
  insert into public.pets (
    world_id,
    name,
    species_key,
    stage,
    happiness,
    energy,
    hunger,
    created_by
  )
  values (
    p_world_id,
    v_name,
    v_species_key,
    'young',
    70,
    70,
    25,
    v_user_id
  )
  on conflict (world_id) do nothing
  returning id, adopted_at
  into v_pet_id, v_adopted_at;

  if not found then
    raise exception 'pet_already_exists'
      using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'success', true,
    'pet', jsonb_build_object(
      'id', v_pet_id,
      'world_id', p_world_id,
      'name', v_name,
      'species_key', v_species_key,
      'stage', 'young',
      'happiness', 70,
      'energy', 70,
      'hunger', 25,
      'adopted_at', v_adopted_at,
      'last_fed_at', null,
      'last_played_at', null,
      'last_petted_at', null,
      'last_cared_by', null,
      'last_cared_at', null
    )
  );
end;
$$;

alter function public.adopt_pet(uuid, text, text) owner to postgres;

comment on function public.adopt_pet(uuid, text, text) is
  '为当前 active World 领养一只宠物；每个 World 只能有一只。';

revoke all on function public.adopt_pet(uuid, text, text) from public, anon;
grant execute on function public.adopt_pet(uuid, text, text) to authenticated;

-- ------------------------------------------------------------
-- 4. care_for_pet()
-- ------------------------------------------------------------
create function public.care_for_pet(
  p_pet_id uuid,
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
  v_name text;
  v_species_key text;
  v_stage text;
  v_happiness integer;
  v_energy integer;
  v_hunger integer;
  v_adopted_at timestamptz;
  v_last_fed_at timestamptz;
  v_last_played_at timestamptz;
  v_last_petted_at timestamptz;
  v_action text;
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

  -- 先读 pet 的 world_id，仅用于确定锁定目标。
  select p.world_id
  into v_world_id
  from public.pets p
  where p.id = p_pet_id;

  if not found then
    raise exception 'pet_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 World（L1）
  select w.status
  into v_world_status
  from public.worlds w
  where w.id = v_world_id
  for update;

  if not found then
    raise exception 'pet_not_found'
      using errcode = 'P0001';
  end if;

  -- 锁 Pet（L2），重新读取
  select
    p.name,
    p.species_key,
    p.stage,
    p.happiness,
    p.energy,
    p.hunger,
    p.adopted_at,
    p.last_fed_at,
    p.last_played_at,
    p.last_petted_at
  into
    v_name,
    v_species_key,
    v_stage,
    v_happiness,
    v_energy,
    v_hunger,
    v_adopted_at,
    v_last_fed_at,
    v_last_played_at,
    v_last_petted_at
  from public.pets p
  where p.id = p_pet_id
    and p.world_id = v_world_id
  for update;

  if not found then
    raise exception 'pet_not_found'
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

  if v_action not in ('feed', 'play', 'pet') then
    raise exception 'invalid_pet_action'
      using errcode = 'P0001';
  end if;

  if v_action = 'feed' then
    if v_hunger <= 0 then
      raise exception 'pet_already_full'
        using errcode = 'P0001';
    end if;

    v_hunger := greatest(0, v_hunger - 18);
    v_happiness := least(100, v_happiness + 2);
    v_energy := least(100, v_energy + 3);
    v_last_fed_at := now();
  elsif v_action = 'play' then
    if v_energy < 15 then
      raise exception 'pet_too_tired'
        using errcode = 'P0001';
    end if;

    v_energy := greatest(0, v_energy - 12);
    v_happiness := least(100, v_happiness + 8);
    v_last_played_at := now();
  else
    v_happiness := least(100, v_happiness + 6);
    v_energy := least(100, v_energy + 1);
    v_last_petted_at := now();
  end if;

  update public.pets
  set
    happiness = v_happiness,
    energy = v_energy,
    hunger = v_hunger,
    last_fed_at = v_last_fed_at,
    last_played_at = v_last_played_at,
    last_petted_at = v_last_petted_at,
    last_cared_by = v_user_id,
    last_cared_at = now()
  where id = p_pet_id
  returning
    happiness,
    energy,
    hunger,
    last_fed_at,
    last_played_at,
    last_petted_at,
    last_cared_at
  into
    v_happiness,
    v_energy,
    v_hunger,
    v_last_fed_at,
    v_last_played_at,
    v_last_petted_at,
    v_cared_at;

  insert into public.pet_care_logs (
    pet_id,
    world_id,
    actor_id,
    action
  )
  values (
    p_pet_id,
    v_world_id,
    v_user_id,
    v_action
  )
  returning id, created_at
  into v_log_id, v_log_created_at;

  return jsonb_build_object(
    'success', true,
    'pet', jsonb_build_object(
      'id', p_pet_id,
      'world_id', v_world_id,
      'name', v_name,
      'species_key', v_species_key,
      'stage', v_stage,
      'happiness', v_happiness,
      'energy', v_energy,
      'hunger', v_hunger,
      'adopted_at', v_adopted_at,
      'last_fed_at', v_last_fed_at,
      'last_played_at', v_last_played_at,
      'last_petted_at', v_last_petted_at,
      'last_cared_by', v_user_id,
      'last_cared_at', v_cared_at
    ),
    'log', jsonb_build_object(
      'id', v_log_id,
      'pet_id', p_pet_id,
      'world_id', v_world_id,
      'actor_id', v_user_id,
      'action', v_action,
      'created_at', v_log_created_at
    )
  );
end;
$$;

alter function public.care_for_pet(uuid, text) owner to postgres;

comment on function public.care_for_pet(uuid, text) is
  '喂食、玩耍或抚摸宠物；同一事务写入 pet_care_logs。';

revoke all on function public.care_for_pet(uuid, text) from public, anon;
grant execute on function public.care_for_pet(uuid, text) to authenticated;
