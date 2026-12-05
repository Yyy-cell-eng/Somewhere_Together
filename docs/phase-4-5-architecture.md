# Phase 4 / Phase 5 数据架构设计

> 状态：设计提案，**尚未实施**。
> 依据：`PRD.docx`（第 6.3 节九张表、第 4 章权限要求）、`AGENTS.md`、`docs/improvement-backlog.md`、现有前端演示数据结构。
> 本文不涉及代码改动、不连接 Supabase、不包含迁移脚本。
> 更新：2026-12-04，已纳入用户确认的九项产品决策。

---

## 0. 已确认产品决策（2026-12-04）

以下决定已确认，后续实施以此为准；本文其余章节均已同步这些规则。

| # | 决策 | 对设计的直接影响 |
|---|---|---|
| 1 | 一个用户同一时间只能属于一个有效 World | `world_members` 增加 `status` / `left_at`；对有效成员建部分唯一索引，而非对 `user_id` 建永久唯一约束 |
| 2 | 奖励阈值暂定 7 / 15 / 30 / 50 / 100 天，保存在数据库配置中，可调整 | `rewards.threshold_days` 由种子数据写入；函数实时读取，前端不得硬编码 |
| 3 | World 时区创建时确定，创建后暂不允许修改 | `worlds.timezone` 不可变（触发器 + 权限双重保护） |
| 4 | 一次性邀请码，有有效期、可撤销、使用后失效 | `world_invites` 增加 `expires_at`、`revoked_at`、`used_at`；加入时行锁防并发 |
| 5 | 普通成员可退出；创建者可解散；解散后先归档，不立即物理删除 | `worlds.status = active/archived`、`archived_at`；归档后成员失去访问、邀请失效、不可加入 |
| 6 | 装饰物纳入 `world_collections`，统一管理植物/宠物/装饰 | `kind in ('plant','pet','decor')`；唯一约束覆盖三类 |
| 7 | 用户主动删除回忆时永久删除 | `memories` 提供 DELETE 策略（按 World + 作者）；不做软删除 |
| 8 | 昵称不要求全站唯一 | `profiles.display_name` 不加唯一约束；权限判断只使用 `user_id` |
| 9 | 首页展示双方当天打卡状态 | 新增 `get_today_checkin()` 派生函数，返回「我已打卡 / 对方已打卡 / 是否完成」 |

> 仍未确定的事项集中在第 13 节，不在本文擅自定稿。

---

## 1. 目标与范围

**Phase 4（本文档覆盖）**

- Supabase Auth 注册 / 登录 / 退出
- `profiles` 用户资料
- 创建 World、邀请另一位用户、加入 World
- 一个 World 最多两名成员，数据仅两人可见
- World 创建时确定统一时区（不可变）
- 成员退出、创建者解散并归档
- 双账号数据隔离与权限验证

**Phase 5（仅前瞻设计，不在 Phase 4 实施）**

- 每日共同打卡与首页打卡状态
- 多植物 / 多宠物收藏与切换
- 打卡奖励与收藏解锁

---

## 2. 设计原则

1. 保留现有九张表，只做增量字段与约束调整。
2. World 是权限边界：共享数据都带 `world_id`，RLS 按「有效成员 + 有效 World」判断。
3. 客户端不可信：打卡日期、奖励资格、成员上限、时区换算全部由数据库计算。
4. 历史不可重算：打卡、奖励、归档状态一旦写入不随配置变化而回溯。
5. 成员关系可恢复、可归档：退出后保留历史行，但不再占用有效成员名额。
6. RPC 写敏感数据：加入、退出、解散、打卡、领奖都通过 `security definer` 函数。

---

## 3. 现有九张表评估

| 表 | 现状判断 | 需要调整 |
|---|---|---|
| `profiles` | 基本可用 | 主键 = `auth.users.id`；昵称不加唯一约束 |
| `worlds` | 缺少时区、状态 | 新增 `timezone`（不可变）、`status`、`archived_at` |
| `world_members` | 只有关联关系 | 新增 `status` / `left_at`；有效成员部分唯一索引；成员上限触发器 |
| `plants` | 按「一 World 一株」设计 | 新增 `species_key`、`is_active`；唯一约束改为多种类 + 单 active |
| `pets` | 同上 | 同上，另补三项状态 0–100 约束 |
| `letters` | 缺 `world_id` | 新增 `world_id`；补充成员校验 |
| `gifts` | 缺 `world_id` | 新增 `world_id`；开启时间约束 |
| `memories` | 缺 `world_id`、删除规则 | 新增 `world_id`；增加永久删除策略 |
| `activities` | 目标字段泛化 | 新增 `world_id`、`target_type`、`target_id` |

### 3.1 结构冲突结论

- 没有需要推翻的表，但 `plants` / `pets` 的「每 World 唯一一行」约束与多收藏目标直接冲突，必须迁移。
- `letters` / `gifts` / `memories` / `activities` 缺少 `world_id`，无法可靠隔离，需要加列并回填。
- `worlds` 缺少时区与归档状态；`world_members` 缺少有效/失效状态与上限保护。
- `profiles.display_name` 不能作为身份或权限依据（决策 8）。

---

## 4. 目标表结构

### 4.1 `profiles`

- 用途：用户公开资料
- 主键：`id`（= `auth.users.id`）
- 字段：`id uuid PK`、`display_name text`、`avatar_key text`、`created_at`、`updated_at`
- 外键：`id → auth.users(id) on delete cascade`
- 约束：昵称长度 1–24；无唯一约束（决策 8）
- 关系：被 `world_members.user_id` 等引用；展示时允许重名

### 4.2 `worlds`

- 用途：双人共享空间
- 字段：`id uuid PK`、`name text`、`timezone text`、`status text`、`created_by uuid`、`created_at`、`archived_at timestamptz null`
- 主键：`id`；外键：`created_by → profiles(id)`
- 约束：
  - `status in ('active','archived')`，默认 `active`
  - `timezone` 必须存在于 `pg_timezone_names`
  - 触发器禁止更新 `timezone`（决策 3）
- 关系：1–N `world_members`；所有共享数据的父级

### 4.3 `world_members`

- 用途：用户与 World 的成员关系（含历史）
- 字段：`world_id uuid`、`user_id uuid`、`role text`、`status text`、`joined_at`、`left_at timestamptz null`
- 主键：`(world_id, user_id)`
- 外键：`world_id → worlds(id) on delete cascade`；`user_id → profiles(id)`
- 约束：
  - `role in ('creator','partner')`
  - `status in ('active','left')`，默认 `active`
  - 部分唯一索引：`unique (user_id) where status = 'active'`（决策 1；退出后释放名额）
  - 成员上限触发器：插入 `active` 行时检查该 World 的 active 成员数 < 2
- 关系：RLS 判定基准；历史行保留用于归档与审计

### 4.4 `world_invites`（新增）

- 用途：一次性邀请码，支持有效期、撤销、使用后失效（决策 4）
- 字段：`id uuid PK`、`world_id uuid`、`code text unique`、`created_by uuid`、`expires_at timestamptz`、`used_by uuid null`、`used_at timestamptz null`、`revoked_at timestamptz null`、`created_at`
- 主键：`id`
- 外键：`world_id → worlds(id) on delete cascade`；`created_by / used_by → profiles(id)`
- 唯一约束：`code`
- 有效条件：`used_at is null and revoked_at is null and expires_at > now()`
- 并发处理：`join_world()` 内先锁 World 行，再校验邀请与成员数，最后原子写入（第 10 节）
- 关系：加入 World 的唯一入口

### 4.5 `plant_species` / `pet_species`（新增）

- 用途：植物 / 宠物图鉴与解锁配置
- 字段：`key text PK`、`name text`、`art_key text`、`unlock_reward_key text null`、`sort_order int`
- 主键：`key`
- 关系：被 `plants.species_key` / `pets.species_key`、`rewards.item_key` 引用
- 权限：只读（登录用户可读，无写策略）

### 4.6 `plants`

- 用途：某 World 拥有的植物实例（每种一株）
- 字段：`id uuid PK`、`world_id uuid`、`species_key text`、`nickname text`、`stage text`、`care_points int`、`is_active boolean`、`acquired_at`、`updated_at`
- 唯一约束：`unique (world_id, species_key)`
- 部分唯一索引：`unique (world_id) where is_active`（每个 World 只有一株展示中）
- 约束：`care_points 0–100`；`stage in (seed, sprout, small, growing, bloom)`
- 关系：与 `world_collections(kind='plant', item_key=species_key)` 对应

### 4.7 `pets`

- 结构同 `plants`，状态字段为 `happiness / energy / hunger`（均 0–100）
- 唯一约束：`unique (world_id, species_key)` + 部分唯一 `(world_id) where is_active`

### 4.8 `world_collections`（新增）

- 用途：统一记录已解锁的植物、宠物、装饰（决策 6）
- 字段：`id uuid PK`、`world_id uuid`、`kind text`、`item_key text`、`unlocked_at`、`source text`、`reward_claim_id uuid null`
- 约束：`kind in ('plant','pet','decor')`
- 唯一约束：`unique (world_id, kind, item_key)` —— 每项只能解锁一次
- 关系：`plants` / `pets` 通过 `(kind, item_key)` 对应；装饰物暂无实例表

### 4.9 `rewards`（新增，奖励配置）

- 用途：奖励目录与阈值配置（决策 2）
- 字段：`key text PK`、`kind text`、`item_key text`、`title text`、`threshold_days int`、`active boolean`
- 约束：`kind in ('plant','pet','decor')`；`threshold_days > 0`
- 种子数据：初始阈值 7 / 15 / 30 / 50 / 100 天，具体奖励与阈值对应关系待产品填入
- 权限：只读；仅后台/服务角色可改，前端不可写

### 4.10 `reward_claims`（新增）

- 用途：领取记录，保证每项奖励只领一次
- 字段：`id uuid PK`、`world_id uuid`、`reward_key text`、`claimed_by uuid`、`claimed_at`、`shared_days_at_claim int`
- 唯一约束：`unique (world_id, reward_key)`
- 关系：`world_collections.reward_claim_id` 可指回本次领取

### 4.11 `daily_checkins`（新增）

- 用途：记录某成员在某个 World 日历日的访问
- 字段：`id uuid PK`、`world_id uuid`、`user_id uuid`、`checkin_date date`、`timezone text`、`created_at`
- 唯一约束：`unique (world_id, user_id, checkin_date)`
- 索引：`(world_id, checkin_date)`
- 写入：仅 `check_in_today()` RPC；日期由服务端按 `worlds.timezone` 计算

### 4.12 `world_shared_days`（视图）

- 用途：共同打卡日派生视图
- 定义：按 `(world_id, checkin_date)` 分组，`count(distinct user_id) = 2` 的日期
- 为什么用视图：避免打卡表与完成表双写不一致；成员上限为 2，计算成本低；打卡行不可删除，历史稳定
- 权限：`security_invoker = true`，沿用底层 RLS

### 4.13 `letters` / `gifts` / `memories` / `activities`

- 共同调整：新增 `world_id uuid not null`（回填后设约束）
- letters：`from_id <> to_id`；`read_at` 仅收件人可写
- gifts：`from_id <> to_id`；`opens_at > created_at`；`opened_at` 仅接收方通过 RPC 写入
- memories：`category in (daily,garden,pet,letter,gift)`；删除为永久删除（决策 7）
- activities：`world_id`、`target_type`、`target_id`、`metadata jsonb`；只读事件流

---

## 5. RLS 权限设计

### 5.1 辅助函数

```sql
-- 有效成员：成员关系 active 且 World 未归档
create function public.is_active_world_member(p_world uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from world_members m
    join worlds w on w.id = m.world_id
    where m.world_id = p_world
      and m.user_id = auth.uid()
      and m.status = 'active'
      and w.status = 'active'
  );
$$;
```

- 所有共享表策略统一使用 `is_active_world_member(world_id)`。
- 归档 World 后，即使历史成员行仍在，访问也会被拒绝（决策 5）。
- 权限只认 `auth.uid()`，不依赖昵称（决策 8）。

### 5.2 策略矩阵

| 表 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | 自己 + 同 World 有效成员 | Auth 触发器创建 | 仅自己 | 否 |
| `worlds` | 有效成员 | 登录用户（creator） | 仅 creator，且最多只能改 `name`（是否允许改名待定；时区受触发器保护） | 否 |
| `world_members` | 同 World 有效成员 | 仅 `join_world()` | 仅 RPC（退出/归档） | 否 |
| `world_invites` | 同 World 有效成员 | 成员可创建 | 仅 RPC（使用/撤销） | 否 |
| `plant_species` / `pet_species` / `rewards` | 登录用户 | 否 | 否 | 否 |
| `plants` / `pets` | 有效成员 | 仅 RPC | 仅 RPC | 否 |
| `letters` | 有效成员 | 成员且 `from_id = auth.uid()` | 收件人写 `read_at` | 否 |
| `gifts` | 有效成员 | 成员且 `from_id = auth.uid()` | 仅 `open_gift()` | 否 |
| `memories` | 有效成员 | 成员且 `author_id = auth.uid()` | 作者 | 作者永久删除（决策 7） |
| `activities` | 有效成员 | 成员且 `actor_id = auth.uid()` | 否 | 否 |
| `daily_checkins` | 有效成员 | 仅 `check_in_today()` | 否 | 否 |
| `world_shared_days`（视图） | 有效成员 | — | — | — |
| `world_collections` | 有效成员 | 仅 `claim_reward()` | 否 | 否 |
| `reward_claims` | 有效成员 | 仅 `claim_reward()` | 否 | 否 |

### 5.3 回忆永久删除（决策 7）

- 删除策略：`using (author_id = auth.uid() and is_active_world_member(world_id))`
- 仅删除本 World 内、由本人创建的回忆；`world_id` 条件防止跨 World 误删
- 无软删除字段，删除后不可恢复
- 是否级联删除关联 `activities`：待定（当前不级联，活动流保留历史）

### 5.4 归档后的访问规则（决策 5）

- `worlds.status = 'archived'` 后：
  - `is_active_world_member()` 恒为 false，所有共享数据不可读写
  - 邀请全部失效（归档事务内写入 `revoked_at`）
  - 不能再创建邀请、不能加入
  - 成员可在其他 World 重新建立有效关系（部分唯一索引已释放）
- 归档数据保留在库中，供后台导出/审计；物理清理策略待定

---

## 6. 每日共同打卡设计

### 6.1 规则

1. 两名成员在同一 World 日历日都产生 `daily_checkins`，才算共同打卡
2. 不要求同时在线；先登录的人只记录自己
3. 同一成员同一天重复登录只算一次（唯一约束）
4. 共同打卡天数永久累计，漏掉不清零
5. 日历日由 `worlds.timezone` 在服务端计算，客户端不能提交日期（决策 3）
6. 时区创建后固定，因此不存在历史重算问题

### 6.2 `check_in_today()`

```
1. 取 auth.uid() 的有效 World（必须唯一）
2. tz = worlds.timezone
3. d = (now() at time zone tz)::date
4. insert daily_checkins(world_id, user_id, d, tz)
   on conflict do nothing
5. 返回 { checked_in: true, shared_today, total_shared_days }
```

- `shared_today` 通过查询同日另一名成员的记录得出
- `total_shared_days` 从 `world_shared_days` 视图读取
- 不接受客户端传入日期或时区

### 6.3 首页打卡状态（决策 9）

新增派生函数，前端只展示，不自行判断：

```
get_today_checkin() returns (
  world_id,
  local_date,
  me_checked_in boolean,
  partner_checked_in boolean,
  shared_today boolean
)
```

- 依据 `daily_checkins` 实时计算，不读取客户端状态
- 三种文案由布尔组合派生：
  - 自己已打、对方未打 →「你已打卡，等待对方」
  - 对方已打、自己未打 →「对方已打卡，等待你」
  - 两人都已打 →「今日共同打卡完成」
- 客户端不能通过传参伪造任一状态

---

## 7. 多植物 / 多宠物收藏

- 图鉴：`plant_species` / `pet_species`
- 拥有：`world_collections`（植物 / 宠物 / 装饰统一管理，决策 6）
- 实例：`plants` / `pets`（每种一行，独立状态）
- 展示中：`is_active` + 部分唯一索引（每个 World 同时只有一株/一只展示）
- 切换：同一事务内切换 `is_active`，不触碰成长/状态字段，因此不会重置其他收藏
- 初始化：创建 World 时赠送基础植物与宠物（`source='starter'`），Phase 5 实施

---

## 8. 奖励与解锁

- 阈值存放在 `rewards.threshold_days`，初始为 7 / 15 / 30 / 50 / 100 天（决策 2）；前端不出现阈值常量
- `claim_reward(p_key)` 流程：
  1. 校验有效成员
  2. 读取奖励配置（`active = true`）
  3. 实时统计 `world_shared_days` 行数
  4. 不足阈值则拒绝
  5. 写入 `reward_claims`（唯一约束保证只领一次）
  6. 写入 `world_collections`（植物/宠物/装饰）
- 领取不扣除累计天数
- 阈值调整只影响之后的领取判断，不追溯已领取记录；`shared_days_at_claim` 保留领取时的天数快照
- 阈值与具体奖励的对应关系仍需产品填入（第 13 节）

---

## 9. 成员生命周期：加入、退出、解散与归档

### 9.1 加入

通过 `join_world(p_code)`：

1. 校验邀请码存在、未过期、未撤销、未使用
2. 锁定目标 World 行（`for update`）
3. 校验 World 为 `active`、active 成员数 < 2
4. 插入或恢复 `world_members`（`status='active'`，`left_at=null`）
5. 标记邀请 `used_by / used_at`

并发：World 行锁串行化两个同时加入请求；`unique(user_id) where active` 防止同一用户同时加入两个 World。

### 9.2 退出（普通成员）

- `leave_world()`：将本人成员行置为 `status='left'`、`left_at=now()`
- 退出后失去该 World 访问权限；历史行保留；可在其他 World 建立新关系
- 创建者不能直接退出，必须先解散或转让（转让是否支持：待定）

### 9.3 解散与归档（创建者）

`dissolve_world()` 事务内：

1. 校验调用者为 creator
2. 将 World 置为 `status='archived'`、`archived_at=now()`
3. 撤销该 World 的全部邀请（`revoked_at=now()`）
4. 将全部成员行置为 `status='left'`（保留 `joined_at` 历史）
5. 不删除任何共享数据（先归档，不物理删除）

归档后：成员无法访问、邀请失效、不可加入；成员可加入新 World。

### 9.4 重新邀请

- 已退出成员再次加入同一 World 时，复用原 `(world_id,user_id)` 行并恢复 `status='active'`，不新增重复行
- 归档 World 不可恢复加入（恢复策略待定）

---

## 10. 邀请并发与安全

- 邀请码为一次性随机串（建议 8–10 位），唯一索引
- 校验条件集中在 `join_world()`，避免前端绕过
- 两个用户同时用不同邀请码加入同一 World：World 行锁 + 成员数检查，只有一个成功
- 同一用户同时用两个邀请码加入两个 World：`unique(user_id) where active` 使一个事务失败
- 同一邀请码被并发使用：先锁 World，再检查 `used_at`，第二次更新影响 0 行即失败
- 撤销：`revoke_invite()` 仅成员可调用，写入 `revoked_at`
- 有效期默认值与上限：待定（决策只要求有有效期，未给具体天数）

---

## 11. 索引与性能

| 表 | 索引 |
|---|---|
| `world_members` | `unique (user_id) where status='active'`、`(world_id, status)` |
| `world_invites` | `unique (code)`、`(world_id, expires_at)` |
| `daily_checkins` | `(world_id, checkin_date)`、`(user_id, checkin_date)` |
| `plants` / `pets` | `(world_id)`、部分唯一 `(world_id) where is_active` |
| `letters` | `(world_id, sent_at desc)`、`(to_id, read_at)` |
| `gifts` | `(world_id, opens_at)` |
| `memories` | `(world_id, memory_date desc)`、`(author_id)` |
| `activities` | `(world_id, created_at desc)` |
| `world_collections` | `unique (world_id, kind, item_key)` |

---

## 12. 迁移顺序（Phase 4 实施时）

1. 新建 `plant_species` / `pet_species` / `rewards` 并写入种子（阈值 7/15/30/50/100）
2. 新建 `world_invites`、`daily_checkins`、`world_collections`、`reward_claims`
3. `worlds` 增加 `timezone`、`status`、`archived_at`；加时区不可变触发器
4. `world_members` 增加 `status`、`left_at`；建有效成员部分唯一索引；加成员上限触发器
5. `letters` / `gifts` / `memories` / `activities` 增加 `world_id` 并回填，再设 NOT NULL
6. `plants` / `pets` 增加 `species_key`、`is_active`，替换旧唯一约束
7. 创建 `world_shared_days` 视图
8. 创建辅助函数与 RPC：`is_active_world_member`、`join_world`、`leave_world`、`dissolve_world`、`check_in_today`、`get_today_checkin`、`claim_reward`
9. 逐表启用 RLS 并写策略，用双账号验证隔离

---

## 13. 仍待确定的事项

以下事项尚未决定，本文不擅自定稿：

1. 具体奖励内容：7/15/30/50/100 天分别对应哪种植物/宠物/装饰
2. 邀请有效期：默认多少天、是否允许自定义上限
3. 归档数据保留期：归档多久后物理清理；是否需要成员只读导出
4. 回忆删除权限：当前设计为「作者本人可删」，是否需要两位成员都可删除
5. 创建者转让：是否支持转让 creator 身份（影响退出规则）
6. 装饰物品类：装饰是否也需要独立图鉴表（当前只用 `world_collections.item_key`）
7. 奖励领取方式：手动领取还是达到阈值自动解锁
8. World 名称：创建后是否允许修改
9. 归档 World 的可见性：成员是否能在设置页看到已归档记录
10. 打卡补签：是否允许补打（当前设计不允许）

---

## 14. Phase 4 实施顺序（建议）

1. Supabase 项目配置与环境变量：创建项目、`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`、`.env.local` 不入库、提供 `.env.example`
2. Auth 注册 / 登录 / 退出：会话恢复、错误提示
3. `profiles` 用户资料：注册后创建资料（昵称不唯一）
4. World 创建：写入 `worlds`（含不可变时区）、creator 成员行
5. 邀请和加入 World：`create_invite` / `revoke_invite` / `join_world`，处理有效期与并发
6. 两人绑定状态与权限验证：路由守卫、未加入引导、RLS 验证
7. World 时区保存与读取：创建时选择并写入；确认不可修改
8. 退出与解散归档：`leave_world()`、`dissolve_world()`、归档后访问测试
9. 双账号数据隔离测试：两个账号 / 两个 World，验证无法互读互写，归档后无法访问

**Phase 5 才实施**：每日打卡、首页打卡状态、植物/宠物收藏与切换、奖励领取。

---

## 15. 安全清单

- [ ] 所有表启用 RLS，匿名角色无权限
- [ ] 敏感写入只走 RPC，固定 `search_path`
- [ ] 打卡日期、奖励资格、成员上限、时区换算均由数据库计算
- [ ] 前端不出现 7/15/30/50/100 等阈值常量
- [ ] 昵称不参与任何权限判断
- [ ] 归档 World 的读写、邀请、加入全部被拒绝
- [ ] 邀请一次性、可过期、可撤销、并发安全
- [ ] 回忆删除限定在本人 + 本 World
- [ ] 不把 `service_role` key 放入前端
- [ ] 双账号隔离测试覆盖 SELECT / INSERT / UPDATE / DELETE
