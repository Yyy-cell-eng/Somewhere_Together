# Phase 4 Database Foundation — 设计说明

> 对应 migration：`supabase/migrations/20261205020000_phase4_profiles_worlds_members_invites.sql`
> 状态：**仅创建/修改迁移文件，未执行 SQL，未连接 Supabase**。
> 依据：`PRD.docx`、`AGENTS.md`、`docs/phase-4-5-architecture.md`、`docs/phase-4-world-audit.md`。

---

## 1. 范围

本批 migration 建立 Phase 4 的基础四表：

1. `profiles`
2. `worlds`
3. `world_members`
4. `world_invites`

同时包含：

- 注册后自动创建 profile 的触发器与历史用户回填；
- 成员唯一性、两人上限、creator 一致性、时区不可变等数据库约束；
- 受控归档的触发器入口；
- 四张表的 RLS 与最小权限授权；
- RLS 所需的辅助函数。

**不包含**（下一步单独实现）：

- `create_world()`
- `create_invitation()`
- `revoke_invitation()`
- `join_world()`
- `leave_world()`
- `archive_world()`（仅预留数据库兼容路径）

---

## 2. 表结构

### 2.1 `profiles`

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `uuid` | PK，FK → `auth.users(id)`，`ON DELETE RESTRICT` |
| `display_name` | `text` | NOT NULL，默认 `'新朋友'`，长度 1–24 |
| `avatar_key` | `text` | NOT NULL，默认 `'momo'`，长度 1–32 |
| `created_at` | `timestamptz` | NOT NULL，默认 `now()` |
| `updated_at` | `timestamptz` | NOT NULL，默认 `now()`，由触发器维护 |

- 昵称**不唯一**，不作为权限依据。
- `avatar_key` 目前是像素头像素材 key，未来可替换为 Storage 路径。

### 2.2 `worlds`

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `uuid` | PK，默认 `gen_random_uuid()` |
| `name` | `text` | NOT NULL，长度 1–40 |
| `timezone` | `text` | NOT NULL，必须是 `pg_timezone_names` 中的名称 |
| `created_by` | `uuid` | NOT NULL，FK → `profiles(id)`，`ON DELETE RESTRICT` |
| `status` | `text` | NOT NULL，默认 `active`，仅 `active` / `archived` |
| `created_at` | `timestamptz` | NOT NULL，默认 `now()` |
| `archived_at` | `timestamptz` | active 时必须为 NULL；archived 时必须有值 |

索引：`(created_by)`、`(status)`。

### 2.3 `world_members`

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `uuid` | PK，默认 `gen_random_uuid()` |
| `world_id` | `uuid` | NOT NULL，FK → `worlds(id)`，`ON DELETE RESTRICT` |
| `user_id` | `uuid` | NOT NULL，FK → `profiles(id)`，`ON DELETE RESTRICT` |
| `role` | `text` | NOT NULL，默认 `partner`，仅 `creator` / `partner` |
| `status` | `text` | NOT NULL，默认 `active`，仅 `active` / `left` |
| `joined_at` | `timestamptz` | NOT NULL，默认 `now()` |
| `left_at` | `timestamptz` | active 时必须 NULL；left 时必须有值 |

唯一约束与索引：

```sql
-- 同一个 World 内同一用户不能重复 active（left 历史行可保留）
unique (world_id, user_id) where status = 'active';

-- 每个 World 每种角色最多一个 active 成员
unique (world_id, role) where status = 'active';

-- 查询辅助
(world_id, status);
(user_id, status);
```

**多 World 参与：**

- **没有** `unique(user_id) WHERE status='active'` 全局索引；
- 同一个用户可以同时是多个 World 的 active creator / partner；
- 不同 World 的成员关系、历史、邀请相互独立；
- `user_id` 索引只用于查询，不限制参与 World 的数量。

**两人上限的证明**：

- `role` 只有 `creator` / `partner` 两个取值；
- `(world_id, role) where active` 保证每个角色最多一人；
- 因此 active 成员最多 2 人，**不依赖计数查询或事务隔离级别**。

### 2.4 `world_invites`

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `uuid` | PK，默认 `gen_random_uuid()` |
| `world_id` | `uuid` | NOT NULL，FK → `worlds(id)`，`ON DELETE RESTRICT` |
| `created_by` | `uuid` | NOT NULL，FK → `profiles(id)`，`ON DELETE RESTRICT` |
| `code` | `text` | NOT NULL，唯一，6–32 位字母/数字/`_`/`-` |
| `expires_at` | `timestamptz` | NOT NULL，默认 `now() + 7 days` |
| `used_by` | `uuid` | FK → `profiles(id)`，`ON DELETE RESTRICT`，可空 |
| `used_at` | `timestamptz` | 可空 |
| `revoked_at` | `timestamptz` | 可空 |
| `created_at` | `timestamptz` | NOT NULL，默认 `now()` |

约束：

- `expires_at > created_at`；
- `(used_at is null) = (used_by is null)`：两者必须同时为空或同时有值；
- `used_at is null or used_at >= created_at`；
- `code` 唯一。

索引：`unique(code)`、`(world_id, expires_at)`。

---

## 3. 触发器

### 3.1 自动创建 profile

`public.handle_new_user()`：

- `AFTER INSERT ON auth.users`；
- 优先读取 `raw_user_meta_data->>'display_name'`；
- 回退到邮箱前缀，再回退到 `'新朋友'`；
- `avatar_key` 同样支持 metadata，默认 `'momo'`；
- `SECURITY DEFINER` + `SET search_path = ''`；
- 执行权限已从 `public / anon / authenticated` 撤销；
- `on conflict (id) do nothing`，幂等；
- 迁移末尾对已存在的 `auth.users` 做一次幂等回填。

### 3.2 时区与受控归档

`public.enforce_world_rules()`：

- INSERT：校验 `timezone` 存在；
- UPDATE：禁止修改 `timezone`、`created_by`；
- `active → archived` 只允许**表 owner**（未来 `SECURITY DEFINER` RPC）执行：
  - 必须同时写入 `archived_at`；
  - 未写 `archived_at` 会被拒绝；
  - 其他状态转换一律拒绝。
- **`archived → active` 明确禁止**，错误码 `archived_world_cannot_be_reactivated`。
- World 已归档后，`archived_at` **不可再修改**，错误码 `world_archived_at_is_immutable`。
- active 状态下 `archived_at` 必须保持 NULL（触发器 + 表级 CHECK 双重约束）。
- 普通客户端没有 `status` 的列级 UPDATE 权限，即使知道 SQL 也无法直接改。

> **`current_user` 与表 owner 的关系**：在 `SECURITY DEFINER` 函数中，`current_user`
> 会切换为函数 owner。未来的 `archive_world()` 必须：
> 1. 由表 owner 拥有；Supabase 托管环境可能是 `postgres` 或 `supabase_admin`，必须实际查询；
> 2. 自身校验调用者是 creator 且仍为 active 成员；
> 3. 在一个 UPDATE 中同时设置 `status='archived'` 与 `archived_at=now()`。
>
> 触发器比较 `current_user` 与 `public.worlds` 的 `relowner`，因此 owner 调用的 RPC 放行，
> `authenticated` 直接调用（或 SECURITY INVOKER 函数）会被拒绝。
> 如果 owner 查询失败（例如 `regclass` 解析异常），代码按 **fail closed** 处理：视为无权限并拒绝。

### 3.3 两人上限：结构化约束

**原方案（已移除）**：advisory lock + `count(*)` 触发器。

**风险**：

- 在 `READ COMMITTED` 下，锁等待结束后的新语句会取新快照，通常能看到已提交成员；
- 但在 `REPEATABLE READ` / `SERIALIZABLE` 下，事务快照可能看不到等待期间提交的行，
  计数可能偏低，无法仅凭代码注释保证上限；
- 该方案还依赖所有写入路径都触发该触发器。

**现方案**：

- 删除计数触发器；
- 使用 `unique (world_id, role) where status='active'`；
- 由角色枚举（2 种）+ 唯一索引直接限制 active 成员 ≤ 2；
- 并发插入由唯一索引在数据库层裁决，与隔离级别无关。

这是**结构性保证**，不依赖 `count()` 的可见性。

### 3.4 creator 与 `worlds.created_by` 一致性

`public.enforce_world_creator_consistency()`：

- `SECURITY DEFINER` + `search_path=''`；
- 两个 `DEFERRABLE INITIALLY DEFERRED` 约束触发器：
  - `worlds` AFTER INSERT/UPDATE；
  - `world_members` AFTER INSERT/UPDATE/DELETE；
- 在**事务提交时**检查：每个 `active` World 必须存在一个 active 成员，
  其 `user_id = worlds.created_by` 且 `role='creator'`。

**UPDATE 的双 World 检查**：

- `INSERT`：检查 `NEW.world_id`；
- `DELETE`：检查 `OLD.world_id`；
- `UPDATE`：同时检查 `OLD.world_id` 与 `NEW.world_id`；
  - 即使 `world_id` 未变，也会对新状态做一次一致性校验（重复检查是幂等的）；
  - 如果成员从 World A 移到 World B，A 失去 creator 会在提交时被发现；
  - 如果同一 World 内把 creator 改成 partner / left，或把 `user_id` 改成别人，
    新状态校验同样会失败。

因此 `create_world()` 必须在同一事务插入 World 与 creator 成员，否则提交失败；
该约束也阻止 creator 单独离开或通过改 `world_id` / `user_id` 使旧 World 失去 creator。

### 3.5 邀请生命周期

`public.enforce_invite_rules()`：

- `world_id`、`created_by`、`code`、`expires_at`、`created_at` 创建后不可修改；
- `used_by` / `used_at` 必须同时从 NULL 写入；
- 首次写入时 `used_by` 必须等于 `auth.uid()`；
- 写入后二者不可修改或清空；
- `revoked_at` 只能从 NULL 写入一次；
- 不允许同一行同时被使用和撤销。

> 「只能成功使用一次」的最终裁决仍在未来 `join_world()`：
> 行锁 + 条件更新 `WHERE used_at IS NULL ... RETURNING`，
> 影响 0 行即失败。本迁移通过权限与触发器保证使用后不可篡改。

---

## 4. RLS 与权限

### 4.1 辅助函数

| 函数 | 作用 |
|---|---|
| `is_active_world_member(world_id)` | 当前用户是否为该 World 的 active 成员，且 World 为 active |
| `shares_world_with(user_id)` | 当前用户是否与目标用户同属一个 active World |

两者均：

- `SECURITY DEFINER`；
- `SET search_path = ''`；
- 全限定名引用 `public.*` / `auth.*`；
- 撤销 `public / anon` 执行权限，仅授予 `authenticated`。

> **前提**：migration 必须由表 owner 执行；Supabase 托管环境可能是 `postgres` 或 `supabase_admin`，不得假设，必须查询。
> 如果函数 owner 与表 owner 不同，函数内的查询可能受 RLS 影响，
> 从而导致策略递归或误判；执行前需确认 owner 一致。

### 4.2 策略

| 表 | SELECT | UPDATE |
|---|---|---|
| `profiles` | 自己，或与自己同 World 的成员 | 仅自己，且只能改 `display_name` / `avatar_key` |
| `worlds` | 仅 active 成员 | 仅 creator 且仍是 active 成员；列级只允许改 `name` |
| `world_members` | 自己的行，或同 World 的 active 成员 | 无策略（只能通过后续 RPC） |
| `world_invites` | 仅 active 成员 | 无策略（只能通过后续 RPC） |

### 4.3 表级权限

- 四张表全部 `ENABLE ROW LEVEL SECURITY`；
- `anon`：零权限；
- `authenticated`：
  - `profiles`：`SELECT`、`UPDATE(display_name, avatar_key)`
  - `worlds`：`SELECT`、`UPDATE(name)`
  - `world_members`：`SELECT`
  - `world_invites`：`SELECT`
- 四张表都**没有**客户端 `INSERT` / `DELETE`。

### 4.4 本次 RLS / 权限复查结论

| 检查项 | 结论 |
|---|---|
| 策略是否在辅助函数之后创建 | ✅ 是（否则会 `function does not exist`） |
| 是否存在 RLS 递归 | ✅ 辅助函数为 definer，owner 为表 owner 时绕过 RLS；需保证 owner 一致 |
| 客户端能否插入成员 / 邀请 | ✅ 无表级 INSERT 权限，也无 INSERT 策略 |
| 客户端能否改 status / timezone | ✅ 列级权限仅 `name`，触发器再拦截 |
| 邀请码是否对非成员可见 | ✅ 仅 active 成员可 SELECT |
| SECURITY DEFINER 是否固定 search_path | ✅ 全部 `''`，对象全限定 |
| 触发器函数是否可被客户端调用 | ✅ 已撤销执行权限 |
| 昵称是否参与权限 | ✅ 否，仅用 `auth.uid()` / `user_id` |
| 邀请 `used_by` 能否伪造 | ✅ 首次写入必须等于 `auth.uid()`；写入后不可改 |

---

## 5. 并发安全说明

### 5.1 两人上限

- 由 `unique (world_id, role) where active` 保证；
- 两个并发加入请求中，若都试图占用 `partner` 角色，只有一个能成功；
- 不依赖 `count(*)` 的可见性，因此不受 `READ COMMITTED` / `REPEATABLE READ` 影响；
- 该结论基于唯一索引的标准行为，而非实测；**仍需在真实数据库上用并发会话验证**。

### 5.2 多 World 参与

- 已移除 `unique (user_id) where status='active'`；
- 同一用户可以同时加入多个 World；
- 同一用户并发加入**不同** World 时，两个事务都可以成功；
- 同一用户并发加入**同一个** World 时，由 `unique(world_id, user_id) WHERE active` 拒绝重复；
- 同一用户可以在不同 World 中分别担任 creator 和 partner；
- 某个 World 的 leave / archive 不修改该用户在其他 World 的成员记录。

### 5.3 creator 一致性

- 延迟约束触发器在提交时检查；
- `world_members` 的 UPDATE 会同时检查 OLD / NEW 两个 World；
- `create_world()` 必须原子插入 World + creator 成员；
- 并发场景下不会出现「有 World 无 creator」的已提交状态。

### 5.4 未来 `join_world()` 必须校验

本次不实现 RPC，但后续 `join_world(p_code)` 必须在同一事务中逐项校验：

1. 邀请码存在（按 `code` 查询）；
2. `expires_at > now()`；
3. `used_at IS NULL`；
4. `revoked_at IS NULL`；
5. `worlds.status = 'active'`；
6. 调用者不是该 World 的 active 成员（**不再检查其他 active World**）；
7. 该 World 没有 active partner / active 成员 < 2（`(world_id, role)` 唯一索引兜底）；
8. 邀请行加 `FOR UPDATE` 锁，条件更新 `used_by = auth.uid(), used_at = now()`
   （`WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`），
   影响 0 行则回滚；
9. `used_by` 必须是实际加入者（触发器也会校验 `auth.uid()`）。

### 5.5 邀请码并发

- 客户端无 UPDATE 权限；
- `join_world()` 应使用 `FOR UPDATE` + 条件更新；
- 触发器保证 `used_by/used_at` 写入后不可改；
- **尚未实现，需真实并发测试**。

---

## 6. 删除行为与历史保留

| 外键 | 行为 | 原因 |
|---|---|---|
| `profiles.id → auth.users.id` | `ON DELETE RESTRICT` | 删除 Auth 用户前必须先处理资料与历史 |
| `worlds.created_by → profiles.id` | `ON DELETE RESTRICT` | 保留创建者归属 |
| `world_members.user_id → profiles.id` | `ON DELETE RESTRICT` | 保留历史成员记录 |
| `world_members.world_id → worlds.id` | `ON DELETE RESTRICT` | 禁止物理删除 World；归档代替 |
| `world_invites.*` | `ON DELETE RESTRICT` | 保留邀请与使用者审计 |

**代价**：直接删除 Auth 用户会因外键失败。这是有意设计，避免级联删除历史。
后续「删除账号」流程需要先归档/清理关系，再单独处理 profile（待产品确认）。

---

## 7. 尚未实现 / 待确认

1. **业务 RPC 全部未实现**（设计见第 10 节）：
   `create_world()`、`create_invitation()`、`revoke_invitation()`、`join_world()`、
   `leave_world()`、`archive_world()`。
2. **归档 RPC 未实现**：触发器已预留 owner-only 的 `active → archived` 路径，
   但还没有函数调用它；普通客户端无法直接改 status。
3. **邀请码一次性使用**的最终实现依赖 `join_world()`；本迁移只保证权限与写入后不可篡改。
4. **creator 转让**未设计：当前约束会阻止 creator 单独离开。
5. **`used_by` 首次写入必须等于 `auth.uid()`**：因此通过 SQL Editor（无 JWT）手工标记邀请会失败；
   这是有意的安全限制，后续 RPC 不受影响。
6. **云端数据库状态尚未确认**：本迁移未连接 Supabase；如线上已有同名表/触发器会冲突。
7. **迁移执行角色 owner 一致性**：必须由表 owner 创建函数，否则 RLS 辅助函数可能失效。
8. **并发保证未实测**：结构上由唯一索引保证，但仍需真实数据库并发测试确认。
9. **延迟约束的覆盖范围**：
   - `worlds` 的 INSERT / UPDATE；
   - `world_members` 的 INSERT / UPDATE / DELETE；
   - `UPDATE` 会同时检查 `OLD.world_id` 与 `NEW.world_id`。
   - `TRUNCATE` 或表 owner 的直接批量操作不受行级约束触发器保护（仅限受信管理员）。
10. **归档后规则已加强但未实测**：禁止 `archived → active`、禁止修改 `archived_at`；
    仍需真实数据库验证错误码与行为。

---

## 8. 本地静态检查

- 本机没有 `psql`、`pg_format`、`sqlfluff`、Supabase CLI；
- 已做结构检查：

| 检查 | 结果 |
|---|---|
| 4 张表 | ✅ |
| 7 个函数 | ✅ |
| 4 个普通触发器 + 2 个约束触发器 | ✅ |
| 6 条 RLS 策略 | ✅ |
| 4 张表启用 RLS | ✅ |
| `$$` 成对 | ✅ |
| 括号平衡 | ✅ |
| 辅助函数在策略之前 | ✅ |
| 客户端 INSERT/DELETE 授权 | ✅ 0 处 |
| used_by 列与触发器 | ✅ |
| 旧的计数 / advisory lock 残留 | ✅ 0 处 |
| 全局 `user_id` 唯一索引已移除 | ✅ |
| 同 World `(world_id, user_id)` / `(world_id, role)` 唯一 | ✅ |
| `UPDATE` 的 OLD / NEW World 双检查 | ✅ |
| `archived → active` 禁止 | ✅ |
| `archived_at` 不可变 | ✅ |
| owner 查询失败时 fail closed | ✅ |

> 结构检查不等于 SQL 语法验证。**未执行任何 SQL，不能声称迁移已通过真实数据库验证。**

---

## 9. 建议的下一步

1. 由你确认是否接受「角色唯一 + 延迟 creator 一致性」方案，以及是否接受 `used_by` 的 auth.uid 限制。
2. 在 Supabase SQL Editor 或影子库执行本 migration，重点验证：
   - 注册后 profile 是否生成；
   - 同一用户可以创建多个 World / 加入多个 World；
   - 并发插入第三个成员是否被唯一索引拒绝；
   - 插入 World 但不插入 creator 成员是否在提交时报错；
   - 成员 UPDATE 改 `world_id` / `user_id` / `role` / `status` 时，旧 World 失去 creator 是否被拒绝；
   - `archived → active` 与修改 `archived_at` 是否被拒绝；
   - 邀请 used_by/used_at 写入后是否不可改。
3. 通过后再写第二批 migration：`create_world()`、`create_invitation()`、`revoke_invitation()`、`join_world()`、`leave_world()`、`archive_world()`。
4. 最后做前端 `WorldProvider` / onboarding / 邀请页面。

> 本次未修改 `PRD.docx`、`AGENTS.md`、`.env.local`、React 代码或依赖，未连接 Supabase。

---

## 10. RPC 设计（规划，尚未实现）

> 本节是设计，不是 SQL 实现。当前 migration 中没有任何业务 RPC；
> 以下六个 RPC 尚需单独 migration 实现，并必须经过真实 PostgreSQL 并发测试。
>
> 统一锁顺序、权限校验和事务边界是本节的强制约定。

### 10.1 字段命名：统一使用 `created_by`

当前 `world_invites` 表的实际列是：

```text
world_invites.created_by  uuid not null references profiles(id)
```

**最终决定：保留 `created_by`，不新增、不重命名为 `inviter_id`。**

因此：

- 文档、RPC、SQL、接口层统一使用 `created_by`；
- 不再使用 `inviter_id` 作为逻辑别名；
- RPC 的权限判断固定为 `world_invites.created_by = auth.uid()`；
- 如果 API 想展示“邀请人”概念，由 API 层映射 `created_by`，不得引入新的数据库列；
- 实现时不能引用不存在的 `inviter_id`。

### 10.2 全局锁顺序

所有 RPC 必须遵守：

```text
L1. worlds(id)                —— 按 id 升序
L2. world_invites(id)         —— 按 id 升序
```

规则：

1. 同一事务内只能按 L1 → L2 的顺序加锁；可以跳过某一层，但不能反向。
2. 需要多个 World 时，按 `id` 升序逐个锁，不依赖查询计划。
3. 需要多个邀请时，按 `id` 升序锁。
4. **禁止先锁邀请再等待 World。**
   - `join_world()` / `revoke_invitation()` 先做一次**不加锁**的邀请查询取得 `world_id`；
   - 再锁 World；
   - 最后锁邀请并重新校验。
5. 成员行不需要单独层级：持有 World 行锁后，该 World 的成员变更已被串行化。
6. 邀请行锁永远在 World 行锁之后；归档更新邀请也遵守此顺序。

**不再锁 `profiles` 行：**

- 产品已允许一个用户参与多个 World；
- 不再存在“一个用户只能有一个 active World”的全局不变量；
- `create_world()` / `join_world()` / `leave_world()` 不再用 profile 锁串行化；
- 同一个用户并发创建多个 World、并发加入不同 World 都是允许的；
- 同一用户在同一 World 的重复 active 由 `unique(world_id, user_id) WHERE active` 保证；
- Profile 行仍由外键保证存在，但不需要为成员数量限制加锁。

### 10.3 通用安全模板

每个 RPC 必须满足：

- `SECURITY DEFINER`；
- `SET search_path = ''`，所有对象使用 `public.` / `auth.` / `pg_catalog.` 全限定名；
- 函数 owner 必须与所操作表的 owner 一致，并在 migration 中显式设置（见 12.1）；尤其 `archive_world`；
- `REVOKE ALL ... FROM PUBLIC, anon`；
- `GRANT EXECUTE ... TO authenticated`；
- 入口检查 `auth.uid() IS NOT NULL`；
- 不依赖 RLS 代替授权：SECURITY DEFINER 会绕过 RLS，必须在函数内显式校验成员身份/角色；
- 所有写操作在同一事务；任何 `RAISE EXCEPTION` 自动回滚；
- 不拼接动态 SQL；
- 错误使用稳定业务错误码，唯一约束冲突映射为明确错误，不把数据库约束名直接暴露给前端。

**RLS 关系：**

- `world_invites` 对客户端只有 SELECT，没有 UPDATE / INSERT / DELETE 授权；
- `world_members` 只有 SELECT；
- `worlds` 只有 SELECT + `UPDATE(name)`；
- 因此 RPC 的写权限来自函数 owner，必须自行完成授权判断；
- `world_invites` 的 SELECT 策略只允许 active 成员读取，非成员看不到邀请码。

### 10.4 六个 RPC

#### 10.4.1 `create_world()`

**身份/权限**

- `auth.uid()` 非空；
- `profiles` 行存在（注册触发器负责）。

**锁定**

- 不需要锁 profile；
- 不需要锁已有 World（新行）；
- 不需要锁邀请。

**事务步骤**

1. 校验调用者 profile 存在（外键兜底）；
2. 插入 `worlds`（`created_by=auth.uid()`、`status='active'`、`archived_at=null`）；
3. 同一事务插入 `world_members`（同一 `world_id`、`user_id=auth.uid()`、`role='creator'`、`status='active'`）；
4. 返回 World id；
5. 提交。

**检查/冲突**

- **允许**调用者已经参与其他 World；不得再检查“用户已有 active World”；
- 可以并发创建多个 World，每个 World 独立；
- 名称/时区合法；
- 插入成员失败 → 整个事务回滚，不留下无 creator 的 World；
- 提交时延迟 creator 一致性检查必须通过；
- 新 World 的 `(world_id, user_id)` / `(world_id, role)` 唯一性天然满足。

**错误**

`invalid_world_name`、`invalid_timezone`、`profile_missing`；
不再返回 `user_already_in_world`。

#### 10.4.2 `create_invitation()`

**身份/权限**

- `auth.uid()` 非空；
- 必须是目标 World 的 active 成员（creator 或 partner 都可以）。

**锁定**

- 锁 `worlds` 目标行（L1）；
- 新邀请是 INSERT，不需要预锁 invite。

**事务步骤**

1. 锁 World；
2. 先校验调用者是该 World 的 active 成员；不满足 → `not_world_member`；
3. 再校验 World 仍 active；已归档 → `world_archived`；
4. 统计该 World 当前有效邀请数：
   - 条件：`used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`；
   - 若已 >= 10 → `world_invite_limit_reached`，不再生成 code；
5. **数据库端生成高熵 code**（RPC 不接受客户端传入 code）：
   - 依赖 `pgcrypto` 扩展的 `gen_random_bytes(16)`，经 `encode(..., 'hex')` 得到 32 位十六进制；
   - 32 位符合 `^[A-Za-z0-9_-]{6,32}$`；
   - 函数可能位于 `extensions` 或 `public` schema，必须按部署实际 schema 全限定调用；
6. 插入 `world_invites`：
   - 使用 `INSERT ... ON CONFLICT (code) DO NOTHING RETURNING id`；
   - 0 行表示 code 碰撞，重新生成并重试；
   - 最大重试 5 次；耗尽后返回 `invite_code_generation_failed`；
   - `ON CONFLICT` 重试是事务安全的，不需要 exception 子事务；
7. 插入字段：
   - `world_id`；
   - `created_by=auth.uid()`；
   - `expires_at = now() + 7 days`；
   - `used_by/used_at/revoked_at = null`；
8. 返回 invite_id / code / expires_at / world_id；
9. 提交。

**检查/冲突**

- 每个 World 最多 10 个有效邀请：未使用、未撤销、未过期；
- 已使用、已撤销、已过期邀请不占上限；
- `world_invites_code_key` 碰撞：生成新 code，最多 5 次；
- 邀请有效期固定为 7 天；
- World 已归档 → `world_archived`；
- 达到上限 → `world_invite_limit_reached`；
- `pgcrypto` / `gen_random_bytes` 不存在或不可调用 → `invite_code_generation_unavailable`（不得降级为弱随机）。

**错误**

`not_authenticated`、`profile_missing`、`world_not_found`、`not_world_member`、`world_archived`、`world_invite_limit_reached`、
`invite_code_generation_failed`、`invite_code_generation_unavailable`。

**不做的事：**

- 不接受客户端提供 code；
- 不使用可预测的序列/时间戳；
- 不假设 `pgcrypto` 已安装；
- 不在扩展缺失时改用 `random()` 或应用端弱随机。

#### 10.4.3 `revoke_invitation()`

**身份/权限（最终确定规则）**

- `auth.uid()` 非空；
- **权限检查第一优先**：邀请的 `created_by = auth.uid()`；
- 非创建者永远不能撤销，即使邀请已经撤销、调用者仍是 active 成员；
- **不再要求调用者当前是 active 成员**：
  - 创建者已经离开 World，仍可首次撤销自己创建的未使用、未撤销邀请；
  - 创建者已经离开 World，重复撤销自己已撤销的邀请也幂等成功；
- 这是为了覆盖 leave 自动撤销后的重试，以及创建者离开后的兜底清理。

**锁定**

1. 按邀请 id/code 做一次**不加锁**查询，取得 `world_id`；
2. 锁 `worlds(world_id)`（L1）；
3. 锁 `world_invites(invite_id)`（L2）；
4. 重新校验 `world_id` / `code` 未变。

**事务步骤**

1. 锁 World；
2. 锁邀请；
3. **先校验 `created_by = auth.uid()`**（权限先于状态、先于成员资格/World 状态）；
4. 校验 `used_at IS NULL`；已使用则返回 `invite_already_used`，不修改状态；
5. 若 `revoked_at` 已非空：**幂等成功**，不更新、不报错；
   - 不要求调用者当前仍是 active 成员；
   - 不要求 World 仍 active（已归档 World 的重复撤销也成功）；
6. 若邀请未撤销且未使用：
   - World 已归档 → 返回 `world_archived`，不修改状态；
   - World 正常（active）→ 允许创建者首次撤销；
     - 不要求创建者当前是 active 成员；
     - 条件更新 `revoked_at = now()`；
7. 提交。

**状态优先级（最终）：**

1. 邀请不存在 → `invite_not_found`；
2. `created_by <> auth.uid()` → `invite_revoke_forbidden`（非创建者始终无权）；
3. `used_at IS NOT NULL` → `invite_already_used`；
4. `revoked_at IS NOT NULL` → 幂等成功（即使 World 已归档）；
5. 未使用、未撤销 + World archived → `world_archived`；
6. 未使用、未撤销 + World active → 更新 `revoked_at`（不要求 active 成员）。

**重复撤销**

- 创建者重复撤销已撤销邀请：返回成功，`revoked_at` 保持不变；
- 创建者已离开 World 后再次撤销自己的已撤销邀请：仍返回成功；
- 调用者不是创建者时，即使邀请已经撤销、调用者仍是 active 成员，
  也必须返回 `invite_revoke_forbidden`；
- 已使用邀请不能通过主动撤销改变状态，返回 `invite_already_used`；
- 权限检查必须在状态检查之前，避免“已撤销”成为绕过创建者校验的入口。

**撤销后效果**

- 邀请立即失效；
- `join_world()` 默认路径必须看到 `revoked_at` 非空并拒绝；
- 已使用邀请不能撤销（触发器也不允许 used + revoked 同时存在）。

**错误**

- `invite_revoke_forbidden`（调用者不是该邀请的创建者；包括邀请已撤销、调用者是 active 成员的情况）
- `invite_already_used`
- `invite_not_found`
- `world_archived`（仅用于未使用、未撤销邀请；已撤销邀请的幂等成功不受此限制）

> 重复撤销**不再**返回 `invite_already_revoked`；按幂等成功处理。
> 创建者已离开 active 成员身份不影响撤销；
> 只有“未使用、未撤销 + World 已归档”才返回 `world_archived`。

**系统清理与例外的区别**

- `leave_world()` 自动撤销的是**离开者自己创建的**未使用邀请；
  它仍然遵守“只有创建者能撤销该邀请”，不是权限扩展。
- `archive_world()` 由 World creator 执行时，可以撤销该 World 的所有未使用邀请，
  包括 partner 创建的邀请；这是归档流程的管理动作，是唯一“撤销他人邀请”的例外。
- 三者都只处理 `revoked_at IS NULL` 的行，已撤销行保持原状，因此与幂等撤销一致。

#### 10.4.4 `join_world()`

**身份/权限**

- `auth.uid()` 非空；
- 不要求邀请的创建者是调用者；任何持有有效 code 的登录用户都可尝试加入；
- 最终 `used_by` 必须是实际加入者。

**锁定**

```text
worlds(邀请所属) → world_invites(该邀请)
```

- 不再锁 profile；
- 同一个用户可以同时加入多个不同 World。

**事务步骤**

1. 按 code 查邀请（不加锁）得到 `world_id`；
2. 锁 World；
3. 锁邀请并重新校验；
4. 校验：
   - World active；
   - 邀请属于该 World；
5. 按以下**固定优先级**判定邀请状态：
   1. `revoked_at IS NOT NULL` → `invite_revoked`；
   2. `used_at IS NOT NULL AND used_by = auth.uid()` → 本人已使用，进入幂等判断；
   3. `used_at IS NOT NULL AND used_by <> auth.uid()` → `invite_already_used`
      （即使调用者已经是该 World 成员，也不改变结果）；
   4. `expires_at <= now()` → `invite_expired`；
   5. 否则为有效邀请；
6. 查询调用者是否为该 World 的 active 成员：
   - **是**：
     - 有效邀请 → 幂等成功；
     - 本人已使用邀请 → 幂等成功；
     - 其他状态 → 按第 5 步对应错误返回；
     - 成功路径：不更新邀请、不插入成员、不改角色、不覆盖历史、不触发奖励；
       `already_member=true`；
   - **否**：
     - 只有有效邀请才继续；
     - 本人已使用但已不是 active 成员 → `invite_already_used`；
     - 他人已使用 → `invite_already_used`；
     - 已撤销 → `invite_revoked`；
     - 已过期 → `invite_expired`；
7. 检查目标 World 没有 active partner（满员）；
8. 条件更新邀请：
   - `used_by = auth.uid()`；
   - `used_at = now()`；
   - `WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`；
   - 0 行 → `invite_not_available`；
9. 插入 `world_members`（`role='partner'`、`status='active'`）；
10. 提交。

**已加入成员再次使用邀请码**

- 幂等成功有两种情况：
  1. 邀请当前有效；
  2. 邀请已被**本人**使用（`used_by = auth.uid()`），属于同一操作的重试；
- 已加入成员使用**他人已使用**、已撤销、已过期的邀请：按对应错误返回（推荐，见未决定项）；
- 幂等成功不修改邀请、不插入成员、不改变角色、不覆盖历史、不触发奖励；
- `used_by = auth.uid()` 的例外用于解决并发重复 join：
  - 第一个请求使用邀请并插入成员；
  - 第二个请求后到，看到邀请已被本人使用，仍返回成功；
- 不会重复插入 `world_members`，因为幂等路径提前返回，不走到 INSERT；
- 奖励逻辑只能放在“新成员插入成功”路径，不能放在幂等成功路径；
- 如果调用者已经 leave（不是 active），不走幂等路径；使用已使用邀请会按无效邀请失败。

**是否消耗邀请码：不消耗（已确定）**

**已加入成员再次使用当前有效邀请码时，不消耗邀请码。**

理由：

1. 该调用没有产生新的成员关系，消耗没有业务收益；
2. 避免误伤真正需要加入的新 Partner：Creator 用自己的成员身份测试邀请，
   不应让邀请失效；
3. 与幂等语义一致：重复操作不改变状态；
4. World 仍有空位时，邀请应继续可供新 Partner 使用。

**自己已使用邀请的重试：**

- `used_by = auth.uid()` 时也幂等成功；
- 不重复写 `used_at`、不重复插入成员、不重复触发奖励；
- 该路径用于网络重试/并发重复请求；
- 如果该邀请同时已过期，按最终状态优先级（本人已使用先于过期）仍返回成功；
  这是已确定的“重试”例外。

**检查/冲突**

- 同一邀请并发使用：World 锁串行化，第二个看到 used；
- 同一用户并发加入**不同** World：两个事务都可成功；
- 同一用户并发加入**同一个** World：已有 active 成员时幂等成功；
  若邀请已被本人使用，`used_by = auth.uid()` 例外仍返回成功，不会重复插入；
- 满员且调用者不是成员：`unique(world_id, role) WHERE active` 兜底；
- 成员插入失败 → 邀请更新回滚；
- `used_by` 触发器校验 `auth.uid()`。

**错误**

`invite_not_found`、`invite_already_used`、`invite_revoked`、`invite_expired`、
`world_archived`、`world_full`；
`already_member` 不再是错误，而是成功响应；
不再返回 `user_already_in_world`。

**错误优先级：**

1. 邀请不存在 → `invite_not_found`；
2. World 已归档 → `world_archived`；
3. 已撤销 → `invite_revoked`；
4. 被本人使用且调用者是该 World 的 active 成员 → 幂等成功；
   被本人使用但调用者已不是 active 成员 → `invite_already_used`；
5. 被他人使用 → `invite_already_used`（即使调用者已是成员）；
6. 未使用、未撤销但已过期 → `invite_expired`；
7. 有效邀请 → 继续正常加入 / 已加入成员幂等成功；
8. 非成员且满员 → `world_full`。

#### 10.4.5 `leave_world()`

**身份/权限**

- `auth.uid()` 非空；
- 必须存在该用户在目标 World 的成员行（active 或 left）；
- `role='creator'` 时，无论 active 还是 left，都返回 `creator_cannot_leave`；
- Partner：
  - `status='left'`：幂等成功，不修改 `left_at`，不重复撤销邀请；
  - `status='active'`：正常离开。

**锁定顺序**

```text
worlds(目标)
→ world_invites(该成员创建、未使用、未撤销，按 id 升序)
→ 自己的 world_members 行
```

- 不锁 profile；
- World 锁必须先于邀请锁；
- 多个邀请按 id 升序锁定；
- 成员行最后更新（更新时自然加锁）；
- 不在持有邀请锁时反向等待 World。

**事务步骤**

1. 锁 World；
2. 读取自己的成员记录（不要求 active）；
   - 没有成员行 → `not_world_member`；
3. 若 `role='creator'`：
   - 拒绝离开，返回 `creator_cannot_leave`；
   - **不撤销任何邀请**；
   - 不修改 World 状态；
4. 若 `role='partner'` 且 `status='left'`：
   - 幂等成功，`already_left=true`；
   - 不修改 `left_at`；
   - 不重复撤销邀请；
5. 若 `role='partner'` 且 `status='active'`：
   - 若 World 已归档（异常状态）→ `world_archived`；
   - 选出该成员在本 World 创建、`used_at IS NULL`、`revoked_at IS NULL` 的所有邀请；
   - 按 id 升序锁定这些邀请行；
   - 将它们的 `revoked_at` 设为 `now()`；
   - 更新自己的成员行：`status='left'`、`left_at=now()`；
6. 提交。

**自动撤销范围**

- 只撤销 `world_invites.created_by = auth.uid()` 的邀请；
- 只撤销 `used_at IS NULL AND revoked_at IS NULL` 的邀请；
- 已使用、已撤销的邀请保持不变；
- 已过期但未使用、未撤销的邀请也会被撤销（属于清理）；
- 不撤销同一 World 中其他成员创建的邀请。

**事务性**

- 邀请撤销与成员离开必须在**同一个事务**；
- 成员更新失败 → 邀请撤销全部回滚；
- 邀请更新失败 → 成员不会变成 left；
- 不允许先提交成员离开、再异步清理邀请。

**Partner 退出后的 World**

- 只把调用者在**当前 World** 的成员行置为 left；
- **不删除、不归档**当前 World；
- World 保持 `active`，creator 仍可正常使用；
- Creator 可以重新创建邀请，邀请新的 partner；
- 新 partner 加入时插入新的 `(world_id, user_id)` active 行；
- 旧 partner 的 left 行保留，不覆盖、不删除；
- 调用者在其他 World 的成员记录完全不受影响。

**creator 规则**

- 当前 `worlds.created_by` 不可变，且延迟 creator 约束要求 active creator 与 `created_by` 一致；
- 因此 creator 直接离开必然在提交时失败；
- 在 RPC 层提前返回明确业务错误，而不是让延迟约束抛底层错误；
- creator 的唯一退出路径是 `archive_world()`；未来若做转让，需要单独的受控 RPC 和 trigger 例外。

**错误**

`not_world_member`、`creator_cannot_leave`、`world_archived`（active Partner + 已归档异常）、
`leave_cleanup_failed`（内部失败时统一回滚）。

`already_left` 不再是错误，而是幂等成功响应字段。

#### 10.4.6 `archive_world()`

**身份/权限**

- `auth.uid()` 非空；
- 必须是 `worlds.created_by`；
- 如果 World 已经 archived：直接幂等成功（`already_archived=true`），不要求仍是 active 成员；
- 如果 World active：必须是该 World 的 active creator 成员。

**锁定**

1. 锁 `worlds` 目标行（L1）；
2. 更新邀请/成员时按 L2 / 成员行加锁；
3. 不锁 profile。

**事务步骤**

1. 锁 World；
2. 校验 `created_by = auth.uid()`；不满足 → `not_world_creator`；
3. 若 World 已 archived：
   - 返回成功，`already_archived=true`；
   - 不再批量清理，不修改 `archived_at`；
4. 若 World active：
   - 校验调用者是 active creator 成员；不满足 → `not_world_member`；
   - 撤销所有未使用邀请：
     - `used_at IS NULL`；
     - `revoked_at IS NULL`；
     - 设为 `revoked_at=now()`；
   - 将所有 active 成员置为 left：
     - `status='left'`、`left_at=now()`；
   - 更新 World：
     - `status='archived'`、`archived_at=now()`；
5. 提交。

**owner 要求**

- `enforce_world_rules()` 只允许 `current_user = worlds 表 owner` 修改 status；
- `archive_world()` 必须是 `SECURITY DEFINER`，且函数 owner = `worlds` 表 owner；
- 在函数体内 `current_user` 是函数 owner；
- 如果 owner 不一致，归档会失败并回滚；
- 部署前必须检查 `pg_proc.proowner` 与 `pg_class.relowner`。

**归档后**

- 只影响目标 World；
- 未使用邀请已撤销；
- 所有 active 成员已 left；
- `worlds.status='archived'`；
- `is_active_world_member()` 返回 false，RLS 拒绝成员读取；
- `join_world()` 检查 World active，拒绝加入；
- `archived → active` 与修改 `archived_at` 均被触发器禁止；
- 调用者在其他 World 的 creator / partner 身份、成员记录、邀请和数据不受影响；
- 归档一个 World 不会归档或删除该用户参与的其他 World。

**错误**

`not_world_creator`、`not_world_member`（active World 中缺少 active creator 成员）、
`world_status_change_requires_controlled_rpc`（owner 不一致）。

重复归档不再是错误，而是幂等成功 `already_archived=true`。

### 10.5 撤销规则与 RLS 的关系

- 客户端对 `world_invites` **没有 UPDATE 权限**，也没有 UPDATE RLS 策略；
- 因此主动撤销只能通过 `revoke_invitation()`（SECURITY DEFINER）；
- 函数 owner 绕过 RLS，必须在函数内显式校验：
  - **首先** `created_by = auth.uid()`；
  - 不要求调用者当前是 active 成员；
  - 创建者离开 World 后，首次撤销未使用邀请、重复撤销已撤销邀请都允许；
- **权限检查先于状态检查**：即使邀请已撤销，非创建者仍必须得到 `invite_revoke_forbidden`；
- 创建者重复撤销已撤销邀请：幂等成功，不重复更新；
- 已使用邀请不能被主动撤销改变状态：返回 `invite_already_used`；
- `leave_world()` / `archive_world()` 只处理 `revoked_at IS NULL` 的行，已撤销行保持原状；
- RLS 的 SELECT 策略仍然限制非成员读取邀请码；
- `used_by` / `used_at` 的触发器校验 `auth.uid()`，RPC 不能代替用户伪造 others；
- `leave_world()` 的自动撤销只清理**离开者自己创建的**未使用邀请，
  不是“成员可以撤销他人邀请”的权限扩展；
- `archive_world()` 的批量撤销是唯一允许撤销“非自己创建”邀请的路径；
- 这一点必须在 API 文档和错误码中写明，避免被理解为普通成员可撤销他人邀请。

### 10.6 并发与竞态

| 场景 | 锁如何裁决 | 结果 |
|---|---|---|
| 两个非成员同时用同一邀请 | 都要先锁 World | 只有一人成功；另一人看到 used |
| join 与 revoke 竞争 | 都要先锁 World，再锁邀请 | 只会 join 成功或 revoke 成功 |
| 创建者重复撤销同一邀请 | World → Invite 串行 | 第一次写 revoked；后续幂等成功，不改时间 |
| 非创建者撤销已撤销邀请 | 权限检查先于状态 | `invite_revoke_forbidden`，不能借已撤销绕过 |
| 创建者撤销已使用邀请 | 状态检查 | `invite_already_used`，不改变状态 |
| Partner 离开后重复撤销自己已被系统撤销的邀请 | World → Invite；权限 `created_by` | 幂等成功，不要求仍为 active 成员 |
| 已离开的 Partner 撤销他人已撤销邀请 | 权限检查先于状态 | `invite_revoke_forbidden` |
| 已加入成员再次使用有效邀请 | 已持 World 锁 | 幂等成功；不插入、不消耗、不触发奖励 |
| 同一成员并发两次 join 同一邀请 | World 锁串行 | 第一次插入；第二次 `used_by = auth.uid()` 幂等成功 |
| 已加入成员使用他人已使用邀请 | World → Invite | `invite_already_used` |
| 已加入成员使用已撤销邀请 | World → Invite | `invite_revoked` |
| 已加入成员使用已过期邀请 | World → Invite | `invite_expired` |
| 成员 A 撤销成员 B 的邀请 | 锁不阻止，但函数内 `created_by` 校验 | `invite_revoke_forbidden` |
| archive 与 create_invitation | 都要锁 World | archive 先则创建失败；create 先则归档撤销之 |
| archive 与 join | 都要锁 World | archive 先则 join 失败；join 先则随后被置 left |
| partner leave 与 join | 都要锁 World | 不会超过 2 个 active；离开者邀请随后自动撤销 |
| leave 自动撤销 vs 使用离开者邀请的 join | leave 先锁 World，join 等待 | leave 先撤销，join 看不到有效邀请；join 先则因满员失败 |
| leave 自动撤销 vs 自己的 revoke | 都按 World → Invite 加锁 | 串行；最终邀请均为 revoked，无双重状态 |
| leave 与 create_invitation | 都要锁 World | create 先则新邀请也被 leave 自动撤销；leave 先则 create 因非成员失败 |
| leave 与 archive | 都要锁 World | 串行；archive 先则 leave 因非 active 失败 |
| 同一用户并发创建多个 World | 无需 profile 锁 | 都可以成功，World 相互独立 |
| 同一用户并发加入不同 World | 无需 profile 锁 | 都可以成功 |
| 同一用户并发加入同一 World | World 锁 + `unique(world_id,user_id) WHERE active` | 只成功一个 |
| 同一用户 leave 一个 World 同时活跃于其他 World | 只锁目标 World | 其他 World 不受影响 |
| 两次 archive | World 锁串行化 | 第二次看到 archived，幂等成功，不改 archived_at |

**`leave_world()` 与 `join_world()` / `revoke_invitation()` 的具体交错：**

1. **leave 与“使用离开者邀请”的 join**
   - 离开前 World 已有 creator + partner，达到 2 人；
   - 任何第三个 join 都会先因满员失败；
   - 如果 join 先获得 World 锁，它仍然失败（满员），随后 leave 撤销邀请；
   - 如果 leave 先获得 World 锁，它撤销自己的邀请并置 left，join 后到只能看到失效邀请；
   - 结果：不会出现“离开者已走但邀请仍可用”。

2. **leave 与“使用另一位成员邀请”的 join**
   - 两者都先锁 World；
   - 如果 join 在 leave 前先获得 World 锁，World 仍是 creator + partner，join 会因满员失败；
   - 如果 leave 先完成，World 空出 partner 槽位，另一位成员的邀请不受影响，之后 join 可以成功；
   - 结果：自动撤销只影响离开者自己的邀请，不误伤另一位成员。

3. **leave 与同一邀请创建者的 revoke**
   - 两者都按 World → Invite 加锁；
   - revoke 先完成：该邀请已 revoked，leave 的清理会跳过它；
   - leave 先完成：leave 撤销所有自己的未使用邀请，revoke 后到只能看到 `revoked_at` 非空；
   - 结果：不会重复写入，也不会出现“撤销成功但 join 仍可用”。

4. **leave 与 archive**
   - 两者都先锁 World；
   - archive 先完成：成员已被置 left，leave 看到非 active，返回 `not_world_member`；
   - leave 先完成：只清理自己的邀请；archive 随后清理整个 World；
   - 结果：串行、可回滚，无交叉锁。

**死锁：**

- 统一 World → Invite 顺序消除了 join/revoke 的交叉等待；
- 当前六个 RPC 不修改 `world_id`，不会产生跨 World 移动死锁；
- 未来若增加 `transfer_creator()` 或跨 World 移动，必须锁两个 World 并按 id 升序；
- 角色互换（creator ↔ partner）不能通过两条独立 update 完成，需要受控流程或 schema 支持。

### 10.7 需要真实 PostgreSQL 测试

1. 非邀请创建者的 active 成员调用 revoke：必须 `invite_revoke_forbidden`，即使他是 World creator。
2. 邀请创建者撤销自己的邀请：成功；之后 join 失败。
3. partner leave：其创建的未使用邀请全部自动撤销，之后 join 失败。
4. partner leave：**不撤销**另一位成员创建的未使用邀请。
5. partner leave：已使用、已撤销的邀请保持不变。
6. partner leave：已过期但未使用、未撤销的邀请也被自动撤销。
7. partner leave 的成员更新失败时，邀请撤销必须回滚。
8. creator leave：稳定返回 `creator_cannot_leave`，且不撤销任何邀请。
9. 两个用户同时使用同一 code：只成功一个。
10. join 与 revoke 并发：不能 both 成功。
11. leave 自动撤销与 join/revoke/create_invitation 并发：结果符合锁顺序。
12. archive 撤销 partner 的邀请：成功，且之后 join 失败。
13. archive 与 join/create_invitation 并发：结果符合锁顺序。
14. 同一用户已经参与其他 World 时调用 create_world：成功；并发创建两个 World 也都成功。
15. 同一用户已经参与其他 World 时 join 另一个 World：成功；并发 join 两个不同 World 都成功。
16. 同一用户并发 join 同一个 World：只有一条 active 成员记录。
17. partner leave 一个 World 后，该用户在另一个 World 的成员关系仍然 active。
18. archive 一个 World 后，该用户在另一个 World 仍可正常读取/操作。
19. `SECURITY DEFINER` owner 与 `worlds` 表 owner 不一致时 archive 必须失败。
20. `REPEATABLE READ` 下重复关键场景。
21. 检查唯一约束名映射、延迟触发器错误时机、`used_by` 触发器。
22. 同一用户在同一时间分别担任 W1 的 Creator、W2 的 Partner：两条 active 记录并存且互不影响。
23. 两个用户使用同一 World 的两个不同有效邀请竞争 Partner 名额：只有一个成功。
24. Partner 退出后 Creator 创建新邀请并邀请新 Partner：新 Partner 成功加入，旧 Partner 的 left 行保留。
25. 同一 World 的 join / leave / revoke / archive 并发：成员数 ≤2、creator 一致、邀请状态合法。
26. 同一用户创建两个 World 后，其中一个 World 的 creator 成员异常不影响另一个 World 的 creator 一致性。
27. Creator 在 W1 归档后，仍可正常读取/操作自己作为 Partner 的 W2。
28. 邀请创建者连续撤销同一邀请两次：两次都成功，`revoked_at` 只写一次且不再变化。
29. 非创建者撤销一个已撤销的邀请：仍然返回 `invite_revoke_forbidden`。
30. 创建者撤销一个已使用的邀请：返回 `invite_already_used`，邀请状态不变。
31. 已加入成员使用有效邀请：返回成功；不新增成员、不改变角色、不覆盖历史、邀请仍未被消耗。
32. 已加入成员使用有效邀请后，新 Partner 仍可使用同一邀请加入（若 World 有 slot）。
33. 已加入成员使用**已撤销**邀请：返回 `invite_revoked`；使用**已过期**邀请：返回 `invite_expired`；不因成员身份绕过。
34. leave / archive 清理遇到已撤销邀请：跳过，不报错、不重复写 `revoked_at`。
35. 已加入成员 join 与 leave 并发：World 锁串行；不会重复成员，也不会重复触发奖励。
36. 已加入成员使用自己已使用的邀请：返回成功（`used_by = auth.uid()`），且不重复插入/不重复奖励。
37. 已加入成员使用他人已使用的邀请：返回 `invite_already_used`，不插入、不消耗。
38. 邀请创建者离开 World 后再次撤销自己的已撤销邀请：返回成功（不再要求 active 成员）。
39. 同一成员并发两次 join 同一 World 同一邀请：只插入一条成员记录，第二次幂等成功。
40. 已离开的创建者撤销自己**未使用、未撤销**的邀请：允许成功（规则 4 的兜底路径）。
41. 已离开的 Partner 撤销另一位成员的已撤销邀请：返回 `invite_revoke_forbidden`，不能借离开身份绕过。
42. Partner leave 自动撤销自己的未使用邀请后再次 revoke：幂等成功且不重复写时间。
43. 已加入成员使用**自己已使用但已过期**的邀请：返回成功（本人已使用优先于过期）。
44. 已加入成员使用**他人已使用且已过期**的邀请：返回 `invite_already_used`（他人已使用优先于过期）。
45. 已加入成员使用**已撤销且已过期**的邀请：返回 `invite_revoked`（撤销优先于过期）。
46. 已归档 World 中，创建者重复撤销自己的已撤销邀请：幂等成功（不再检查 World active）。
47. 非创建者撤销已使用邀请：权限先于状态，返回 `invite_revoke_forbidden`，而非 `invite_already_used`。
48. 非创建者撤销已撤销邀请：权限先于状态，返回 `invite_revoke_forbidden`。
49. 已归档 World 中，创建者撤销**未使用、未撤销**邀请：返回 `world_archived`，不修改状态。
50. 已归档 World 中，非创建者撤销未使用邀请：权限先于状态，返回 `invite_revoke_forbidden`。
51. 已归档 World 中，创建者撤销**已使用**邀请：状态优先于归档，返回 `invite_already_used`。
52. 已归档 World 中，创建者撤销**已撤销**邀请：幂等成功。

### 10.8 未决定的产品规则

1. 邀请创建者离开后，已使用/已撤销邀请保留；是否需要额外审计或历史查询。
2. creator 是否永远不能离开（V1 建议是）；转让是否进入 V1。
3. archive 是否允许有 partner 时直接执行，是否需要二次确认。
4. archive 后数据完全隐藏还是只读纪念页。
5. partner 离开是否需要通知 creator。
6. 创建 World 是否自动生成初始植物/宠物。
7. `archive_world()` 批量撤销所有未使用邀请（包括 partner 创建的）是否确认；
   这是“只能撤销自己邀请”规则的管理例外。
8. 创建者离开后的“首次撤销未使用邀请”与 leave 自动撤销在正常流程中互为兜底：
   正常 leave 会先自动撤销，因此这条主要用于异常/历史数据；是否需要额外的数据修复流程？

### 10.9 可能需要调整的数据库设计

1. **creator 转让**：`worlds.created_by` 当前不可变；若支持转让，需要受控 RPC + trigger 例外/专门字段。
2. **archive 可见性**：当前归档后 RLS 完全不可见；若产品要只读纪念页，要改 `is_active_world_member()` 或新增策略。
3. **审计字段**：可考虑 `revoked_by`、`archived_by`；当前只有时间，没有操作者。
4. **邀请码生成**：最终决定为数据库端生成；具体随机函数/schema 与部署验证见第 12 节。
5. **函数 owner 校验**：部署时必须验证 `SECURITY DEFINER` 函数 owner 与表 owner 一致，尤其 archive；见第 12 节。
6. **角色互换**：`unique(world_id, role)` 会让 creator/partner 直接互换产生唯一冲突；转让流程必须专门设计。
7. **锁顺序文档化**：将 `worlds(id ASC) → invites(id ASC)` 写入实现规范，避免后续 RPC 破坏。
8. **全局 `user_id` 唯一索引已移除**：`world_members_one_active_world_per_user` 不再是 schema 的一部分；
   新增 RPC 不得重新引入“一个用户只能一个 active World”的假设。
9. **多 World 查询/RLS**：现有 RLS 均按 `world_id` 或 `user_id` 独立判断，理论上天然支持多 World；
   仍需真实验证用户在不同 World 的可见性不会互相泄露。

> 本节仅设计。**未执行 SQL，未连接 Supabase，未在真实 PostgreSQL 验证并发行为。**
---

## 11. 多 World 成员模型专项说明

> 本节是第 2、4、5、10 节的补充，集中解释“一个用户参与多个 World”后的模型边界。
> 本次只更新文档，**不修改 SQL migration、不执行 SQL、不连接 Supabase**。

### 11.1 新的模型不变量

**每个 World 内部（强不变量）：**

1. 最多一个 active `creator`；
2. 最多一个 active `partner`；
3. active 成员总数最多 2；
4. 同一个用户在同一 World 最多一条 active 成员记录；
5. 必须存在一个 active creator，且其 `user_id = worlds.created_by`；
6. 允许存在多条历史 `left` 记录；
7. 新 Partner 加入时只能新增 active 行，不能覆盖旧 Partner 的 left 行。

**每个用户维度（无全局上限）：**

1. 一个用户可以创建多个 World；
2. 一个用户可以加入多个 World；
3. 同一个用户可以在 W1 是 Creator，在 W2 是 Partner；
4. 不同 World 的成员记录、邀请、数据互不影响；
5. 没有“一个用户只能有一个 active World”的约束。

**跨 World 隔离：**

- W1 的 leave 不修改 W2 的成员记录；
- W1 的 archive 不归档 W2；
- W1 的邀请失效不影响 W2；
- W1 的 creator 一致性失败不应影响 W2 的 creator 行。

### 11.2 旧设计中已经过时的内容

| 旧内容 | 状态 | 处理 |
|---|---|---|
| `world_members_one_active_world_per_user` | 过时 | 删除；不再对 `user_id` 建全局唯一索引 |
| RPC 检查“用户已有 active World” | 过时 | 从 `create_world()` / `join_world()` 移除 |
| 错误 `user_already_in_world` | 过时 | 不再返回 |
| 文档中“一人一个 active World” | 过时 | 改为“多 World 参与” |
| Profile 锁用于限制一个用户一个 World | 过时 | 移除；六个 RPC 都不需要 |
| `world_members_user_idx` | 保留 | 非唯一索引，只用于查询 |
| `unique(world_id, user_id) WHERE active` | 保留 | 同一 World 不重复 active |
| `unique(world_id, role) WHERE active` | 保留 | 每个 World 每角色最多一人 |
| 延迟 creator 约束 | 保留 | 按 World 检查，不限制用户参与数量 |
| RLS `is_active_world_member(world_id)` | 保留 | 按 World 判定，天然支持多 World |

### 11.3 迁移层面的目标状态

**表结构：不需要新增/删除列。**

**索引：**

- 删除 `world_members_one_active_world_per_user`；
- 保留 `world_members_unique_active_member`；
- 保留 `world_members_one_active_per_role`；
- 保留 `world_members_world_status_idx`；
- 保留非唯一的 `world_members_user_idx`；
- 检查没有其他 `unique(user_id)` 约束。

**触发器：**

- `enforce_world_creator_consistency()` 不需要改逻辑：它只按单个 World 检查；
- `enforce_world_rules()` 不需要改；
- `handle_new_user()` 不需要改；
- `enforce_invite_rules()` 不需要改。

**注释/命名：**

- 更新 `world_members` 表注释，说明允许同一用户参与多个 World；
- 删除“一个用户一个 active World”的注释；
- `world_members_user_idx` 的注释应说明“查询用途，不是业务上限”。

### 11.4 现有 migration 与已部署数据库

**如果 migration 尚未执行：**

- 确保最终 migration 不包含 `world_members_one_active_world_per_user`；
- 确保表注释已更新；
- 其余索引/触发器保持。

**如果旧版 migration 已经执行过：**

需要新增一个 forward migration，而不是只改历史文件：

- `DROP INDEX IF EXISTS public.world_members_one_active_world_per_user;`
- 更新表注释（可选，但建议）；
- 不删除任何历史成员行；
- 不修改已有 `world_members` 数据；
- 不修改 `worlds` / `profiles` 数据。

**未来可能新增的 migration：**

1. 六个 RPC 的实现迁移；
2. 若支持 creator 转让，增加受控 RPC 和 `created_by` 例外/专门字段；
3. 若归档世界需要只读纪念页，调整 RLS；
4. 若需要审计，增加 `revoked_by` / `archived_by`。

### 11.5 六个 RPC 的调整摘要

| RPC | 多 World 调整 |
|---|---|
| `create_world()` | 不检查用户已有 World；不锁 profile；每次创建独立 World |
| `create_invitation()` | 不变；只针对目标 World |
| `revoke_invitation()` | 不变；仅 `created_by = auth.uid()` 可主动撤销 |
| `join_world()` | 不检查用户其他 World；只防同一 World 重复；不锁 profile |
| `leave_world()` | 只改目标 World 的成员行；creator 拒绝；partner 离开后 World 继续 |
| `archive_world()` | 只归档目标 World；不影响用户其他 World |

### 11.6 Profile 锁评估

**结论：当前六个 RPC 都不需要锁 `profiles`。**

| RPC | 是否需要 Profile 锁 | 原因 |
|---|---|---|
| `create_world()` | 否 | 允许同一用户多个 World；每个 World 独立 |
| `create_invitation()` | 否 | 只依赖 World 成员身份 |
| `revoke_invitation()` | 否 | 只依赖 World 成员 + 邀请创建者 |
| `join_world()` | 否 | 允许加入多个 World；同一 World 由 World 锁 + 唯一索引保护 |
| `leave_world()` | 否 | 只改目标 World 的成员行 |
| `archive_world()` | 否 | 只归档目标 World |

**为什么安全：**

- 同一用户并发创建多个 World：没有共享行锁，两个事务各自插入不同 World；
- 同一用户并发加入不同 World：没有共享行锁，两个事务各自插入不同 World 的成员行；
- 同一用户并发加入同一 World：都要先锁同一个 World，串行化；`unique(world_id, user_id)` 兜底；
- 同一用户 leave W1 同时加入 W2：锁的是不同 World 行，互不等待；
- 不再存在“一个用户只能一个 active World”的全局不变量，因此不需要 profile 锁来串行化。

**是否引入新死锁风险：**

- 移除 profile 层减少了锁层级，不会新增“profile ↔ world”环；
- 保留 `worlds → world_invites` 顺序；
- 同一 World 的成员变更由 World 锁串行化；
- 跨 World 操作不共享锁，天然并行；
- 未来若增加跨 World 转让，仍需按 World id 排序锁两个 World。

### 11.7 RLS 与权限在多 World 下的行为

- `worlds_select_active_members`：只允许该 World 的 active 成员读取；用户参与多个 World 时，逐个 World 判断；
- `world_members_select_visible`：允许 `user_id = auth.uid()` 的行，或同 World active 成员；
  - Partner 离开后仍能看到自己的 left 历史行；
  - 但不能读取原 World 的 `worlds` / `world_invites` / 前 Partner 的 profile；
- `world_invites_select_members`：只允许该 World 的 active 成员；
- `profiles_select_self_or_partner`：自己，或与自己共享 active World 的用户；
  - 离开 W1 后，不再因 W1 看到前 Partner；
  - 不影响 W2 的可见性；
- `world_members` / `world_invites` 仍无客户端写权限；
- `revoke_invitation()` 仍只允许邀请创建者；
- `leave_world()` 自动撤销只清理自己的未使用邀请；
- `archive_world()` 只影响目标 World。

### 11.8 必须测试的场景

1. **同一用户并发创建多个 World**
   - 两个事务都插入 World + creator；
   - 两个都成功；
   - 每个 World 的 creator 行都满足 `user_id = created_by`。

2. **同一用户并发加入多个不同 World**
   - 使用不同邀请；
   - 两个都成功；
   - 该用户拥有多条 active 成员记录，分别属于不同 World。

3. **同一用户在多个 World 中担任不同角色**
   - W1 为 Creator，W2 为 Partner；
   - 两条 active 记录并存；
   - 两个 World 的 creator 一致性都成立。

4. **同一 World 两人竞争 Partner 名额**
   - 两个不同邀请，或同一邀请；
   - 只能一个成功；
   - 另一个得到 `world_full` / `invite_already_used`；
   - active 成员数不超过 2。

5. **Partner 退出后新 Partner 加入**
   - 旧 Partner 置 left；
   - World 保持 active，Creator 保留；
   - Creator 创建新邀请；
   - 新 Partner 成功加入；
   - 旧 Partner 的 left 行仍存在。

6. **旧 Partner 历史记录保留**
   - 新 Partner 插入不会 UPDATE/DELETE 旧 Partner 行；
   - 旧行 `status='left'`、`left_at` 保留；
   - 旧邀请已按规则撤销。

7. **Partner 退出一个 World 不影响其他 World**
   - 在 W1 leave；
   - W2 的成员行、角色、数据保持 active；
   - 用户仍可访问 W2。

8. **一个 World 归档不影响其他 World**
   - W1 archive；
   - W2 的成员行、邀请、数据不受影响；
   - 用户仍可访问 W2。

9. **同一 World 的 join / leave / revoke / archive 并发**
   - 全部按 `worlds → world_invites` 加锁；
   - 成员数 ≤2；
   - creator 始终存在；
   - 邀请不会同时被 used 和 revoked；
   - 归档后没有 active 成员。

10. **creator 一致性延迟约束在新规则下仍成立**
    - 每个 active World 都有且仅有一个 creator，且 `user_id = created_by`；
    - 同一用户是多个 World 的 creator 时，每个 World 分别检查；
    - W1 的一致性失败不影响 W2 的已提交状态。

> 以上均为设计与测试计划。**未执行 SQL，未连接 Supabase，未在真实 PostgreSQL 验证。**
### 11.9 邀请幂等规则与多 World 一致性

两条新增规则都按**单个邀请 / 单个 World** 作用，不受用户参与其他 World 影响：

1. **重复撤销邀请**
   - 权限第一优先：`created_by = auth.uid()`；
   - 不要求调用者当前是 active 成员；
   - 创建者离开 World 后，首次撤销未使用邀请、重复撤销已撤销邀请都允许；
   - 已归档 World 中的已撤销邀请重复撤销：仍幂等成功；
   - 已归档 World 中的未使用、未撤销邀请：返回 `world_archived`；
   - 已归档 World 中的已使用邀请：返回 `invite_already_used`；
   - 用户在其他 World 的角色不会让其获得本邀请的撤销权；
   - 创建者重复撤销：不重复写 `revoked_at`；
   - 非创建者即使面对已撤销邀请、仍是 active 成员：返回 `invite_revoke_forbidden`；
   - 已使用邀请：返回 `invite_already_used`，不改变状态；
   - 与 leave / archive 的系统清理一致：只处理 `revoked_at IS NULL` 的行。

2. **已加入成员再次使用邀请**
   - 只检查调用者是否是**目标 World** 的 active 成员；
   - 用户在 W1 的成员身份不会让 W2 的邀请产生不同结果；
   - 有效邀请：返回成功，不插入成员、不改角色、不覆盖历史、不触发奖励、不消耗邀请；
   - `used_by = auth.uid()` 的已使用邀请：幂等成功（重试）；
   - 他人已使用：`invite_already_used`；
   - 已撤销：`invite_revoked`；
   - 未使用、未撤销且已过期：`invite_expired`；
   - 如果调用者已 leave（不再是 active），则走正常加入路径，会按邀请状态处理；
   - 与多 World 模型一致：W2 的加入/幂等成功不会修改 W1 的成员记录。

**锁与事务：**

- 两个 RPC 都遵守 `worlds → world_invites`；
- 已加入成员的幂等成功也在 World 锁和邀请锁之后判断；
- 不使用 profile 锁；
- 幂等路径不写邀请、不写成员，因此不需要额外事务补偿。

**测试补充：**

- 创建者连续撤销两次：两次成功，`revoked_at` 只写一次；
- 非创建者撤销已撤销邀请：仍然 forbidden；
- 创建者撤销已使用邀请：used 错误，状态不变；
- 已加入成员使用有效邀请：成功但无 INSERT、无奖励、邀请不消耗；
- 已加入成员使用已撤销邀请：`invite_revoked`；
- 已加入成员使用已过期邀请：`invite_expired`；
- 已加入成员使用自己已使用但已过期的邀请：按“本人已使用”优先，返回成功；
- 已加入成员使用他人已使用且已过期的邀请：按“他人已使用”优先，返回 `invite_already_used`；
- 已加入成员使用已撤销且已过期的邀请：按“已撤销”优先，返回 `invite_revoked`；
- 已加入成员在 W1 的幂等加入不影响 W2。
---

## 12. RPC 实现约定（P0）

> 本章是六个 RPC 进入 SQL 实现前必须遵守的约定。
> 本轮只写文档，不修改 migration、不执行 SQL、不连接 Supabase。

### 12.1 函数 owner 约定

**所有六个 RPC 都必须是 `SECURITY DEFINER`，且函数 owner 显式设置为 `public.worlds` 表的 owner。**

不得假设 Supabase 环境的 owner 名称。托管环境可能是：

- `postgres`；
- `supabase_admin`；
- 其他项目自定义角色。

**migration 中的实现要求：**

1. 创建函数时记录目标 owner；
2. 显式执行 owner 设置，例如：

   ```text
   ALTER FUNCTION public.<rpc_name>(<args>) OWNER TO <worlds_table_owner>;
   ```

3. 不把 `<worlds_table_owner>` 硬编码为 `postgres`；
4. 如果 migration 执行角色与表 owner 不同，必须由具备权限的角色执行 `ALTER FUNCTION`；
5. 不对普通客户端放宽 `worlds` 的 `status` / `archived_at` / `created_by` / `timezone` 写权限来规避 owner 问题。

**部署时必须查询验证：**

- `pg_class.relowner`：`public.worlds` 的 owner；
- `pg_proc.proowner`：每个 RPC 的 owner；
- `pg_proc.prosecdef`：必须为 true；
- 两者 owner 必须一致；
- 辅助函数 `is_active_world_member` / `shares_world_with` 也应与表 owner 一致。

**如果 owner 不一致：**

- 修复函数 owner；
- 不要修改 `enforce_world_rules()` 的 owner 检查；
- 不要给 `authenticated` 增加 status/timezone/created_by 的写权限。

### 12.2 邀请码生成约定

**生成位置：数据库端。**

- RPC 不接受客户端传入的 `code` 参数；
- 客户端不能指定邀请码内容；
- RPC 生成后返回 code。

**随机源依赖：**

- 首选 `pgcrypto` 扩展的 `gen_random_bytes(16)`；
- 通过 `encode(..., 'hex')` 得到 32 位十六进制字符串；
- 32 位符合 `world_invites_code_format` 的 6–32 位限制；
- `gen_random_bytes` 可能位于 `extensions` 或 `public` schema；
- 必须按部署实际 schema 全限定调用，例如：
  - `extensions.gen_random_bytes(16)`；
  - 或 `public.gen_random_bytes(16)`；
- 由于 RPC `SET search_path=''`，不能依赖未限定的 `gen_random_bytes`。

**部署时必须查询验证：**

- `pg_extension` 中是否存在 `pgcrypto`；
- `pg_proc` 中 `gen_random_bytes` 的实际 schema；
- 当前 RPC owner 是否有 EXECUTE 权限。

**扩展缺失时：**

- 返回 `invite_code_generation_unavailable`；
- 不允许降级为 `random()`、时间戳、序列或客户端弱随机；
- 不声称 Supabase 已默认安装 `pgcrypto`，这是部署验证项。

**唯一冲突重试：**

- 使用 `INSERT ... ON CONFLICT (code) DO NOTHING RETURNING id`；
- 返回 0 行表示碰撞，重新生成；
- 最大重试 **5 次**；
- 5 次都碰撞 → `invite_code_generation_failed`；
- 该方式事务安全，不需要 exception 子事务；
- 如果使用 PL/pgSQL `EXCEPTION` 方案，必须使用子事务/savepoint，不能直接在同一事务中继续 INSERT。

### 12.3 字段命名约定

- 保留 `world_invites.created_by`；
- 不新增 `inviter_id`；
- 文档、RPC、SQL、接口层统一使用 `created_by`；
- 如 UI 需要“邀请人”展示，由 API 层映射，不改变数据库列名。

### 12.4 错误与授权约定

所有 RPC 必须：

- 检查 `auth.uid()` 非空；未登录返回 `not_authenticated`；
- 检查 profile 存在；缺失返回 `profile_missing`；
- 在 SECURITY DEFINER 内显式校验成员/创建者；
- 不依赖 RLS 代替授权；
- 将唯一约束冲突映射为业务错误；
- 不把 PostgreSQL 约束名、SQL 文本或内部错误直接返回前端。

**已完整定义优先级的 RPC：**

- `join_world()`；
- `revoke_invitation()`。

**仍需补齐优先级（P1）：**

- `create_world()`；
- `create_invitation()`；
- `leave_world()`；
- `archive_world()`。

### 12.5 部署验证清单

实现 RPC migration 后、上线前必须逐项验证：

1. `worlds` 表 owner；
2. 六个 RPC 的 owner 是否一致；
3. 六个 RPC 是否 `prosecdef = true`；
4. 是否 `SET search_path=''`；
5. 是否 `REVOKE ALL FROM PUBLIC, anon`；
6. 是否 `GRANT EXECUTE TO authenticated`；
7. `pgcrypto` 是否存在、`gen_random_bytes` 的 schema；
8. 普通客户端是否仍无法直接写 `world_members` / `world_invites`；
9. 普通客户端是否仍无法改 `status` / `archived_at` / `created_by` / `timezone`；
10. `archive_world()` 在 owner 正确时成功、owner 错误时失败；
11. 邀请码碰撞重试不 abort 整个事务；
12. RLS 对 anon / 非成员 / 前成员的行为符合预期。

### 12.6 仍未解决的 P1 问题

1. `revoke_invitation()` 对非成员返回 `invite_not_found` 还是 `invite_revoke_forbidden` 的存在性泄露边界。
2. 审计字段 `revoked_by` / `archived_by`。
3. creator 转让。
4. archive 后只读纪念页。
5. archive 时是否允许有 partner、是否需要二次确认。
6. partner 离开是否通知 creator。
7. 创建 World 是否自动生成初始植物/宠物。
8. archive 批量撤销 partner 邀请的管理例外是否最终确认。
9. 创建者离开后的异常未使用邀请是否需要数据修复工具。

> 本章是 P0 实现约定。**未执行 SQL，未连接 Supabase；owner、pgcrypto/schema、并发行为都必须在部署环境验证。**
---

## 13. V1 RPC 业务决策（P1）

> 本章记录已经确定的 V1 规则，供 SQL 实现直接使用。
> 本轮只写文档，不修改 migration、不执行 SQL。

### 13.1 重复调用语义

**`leave_world()`**

- 没有成员行 → `not_world_member`；
- `role='creator'`（无论 active / left）→ `creator_cannot_leave`；
- `role='partner'` 且 `status='left'`：
  - 幂等成功，`already_left=true`；
  - 不修改 `left_at`；
  - 不重复撤销邀请；
  - 同一用户在同一 World 可能有多条历史 left 行（leave → rejoin → leave）；
    返回最新一条（`left_at DESC, joined_at DESC, id DESC`）的 `member_id`，不修改任何行；
- `role='partner'` 且 `status='active'`：
  - World 正常 → 撤销本人未使用邀请，置 left；
  - World 已归档（异常状态）→ `world_archived`；
- 已 left 的 Partner 即使 World 已归档，仍返回幂等成功。

**`archive_world()`**

- 非创建者 → `not_world_creator`；
- 创建者调用已归档 World：
  - 幂等成功，`already_archived=true`；
  - 不修改 `archived_at`；
  - 不重复批量清理；
  - 不要求仍是 active 成员；
- 创建者调用 active World：
  - 必须有 active creator 成员；
  - 撤销未使用邀请、成员 left、World archived，同一事务。

**Creator 调用 `leave_world()`**

- 始终返回 `creator_cannot_leave`；
- 不撤销邀请，不修改成员，不修改 World。

### 13.2 创建操作重试

**`create_world()`**

- V1 **不增加客户端幂等键**；
- 前端负责防重复提交；
- 网络重试仍可能创建多个 World；
- 这是已知限制，不视为数据损坏：多 World 模型允许一个用户拥有多个 World；
- 文档/API 必须提示：超时后先查询自己的 World，不要盲目重试。

**`create_invitation()`**

- 每次成功调用都创建一个新的邀请码；
- 不把重复调用合并为同一次请求；
- 每次调用都受“最多 10 个有效邀请”限制；
- 客户端不能指定 code。

### 13.3 邀请码数量上限

- 有效期固定 **7 天**；
- 每个 World 最多 **10 个有效邀请**；
- 有效邀请定义：
  - `used_at IS NULL`
  - `revoked_at IS NULL`
  - `expires_at > now()`
- 已使用、已撤销、已过期邀请不占上限；
- 达到上限 → `world_invite_limit_reached`；
- 检查顺序：锁 World → 校验成员/归档 → 统计有效邀请 → 生成 code → 插入。

**并发控制：**

- 所有会改变有效邀请数量的 RPC 都先锁同一个 World：
  - `create_invitation()` 增加数量；
  - `join_world()` 标记 used，减少数量；
  - `revoke_invitation()` 标记 revoked，减少数量；
  - `leave_world()` 自动撤销本人邀请，减少数量；
  - `archive_world()` 批量撤销，减少数量；
- `create_invitation()` 在 World 锁内统计并插入，两个并发创建被串行化；
- 第二个事务在第一个提交后统计，达到 10 时返回 `world_invite_limit_reached`；
- 不需要额外锁 invite 行来计数；
- 该设计依赖默认 `READ COMMITTED`；`REPEATABLE READ` 下的统计可见性必须真实验证；
- 不能仅靠前端限制 10 个。

### 13.4 统一 RPC 返回结构

**成功返回统一为 JSON 对象：**

```json
{ "success": true, "...": "按 RPC 附带字段" }
```

**字段约定：**

| RPC | 成功字段 |
|---|---|
| `create_world()` | `success`, `world_id`, `member_id` |
| `create_invitation()` | `success`, `world_id`, `invite_id`, `code`, `expires_at` |
| `revoke_invitation()` | `success`, `world_id`, `invite_id`, `revoked_at`, `already_revoked` |
| `join_world()` | `success`, `world_id`, `member_id`, `already_member` |
| `leave_world()` | `success`, `world_id`, `member_id`, `already_left` |
| `archive_world()` | `success`, `world_id`, `archived_at`, `already_archived` |

约束：

- 不返回无用字段；
- `already_*` 是布尔值，仅对应幂等 RPC 使用；
- `invite_id` 只用于邀请相关 RPC；
- `member_id` 只用于创建/加入/离开；
- 已加入成员 join 时 `member_id` 是已有成员行 id；
- 已 left 的 leave 返回最新一条 left 行的 `member_id`（按 `left_at DESC, joined_at DESC, id DESC`）；
- 已归档 archive 返回原 `archived_at`；
- 失败不返回 `success=false` 的部分结果，而是抛出异常。

**错误返回约定：**

- 所有失败使用 `RAISE EXCEPTION`；
- `message` 使用稳定的业务错误码（例如 `not_world_member`）；
- `DETAIL` 可放人类可读说明，但不包含 SQL、表名细节或敏感数据；
- 事务自动回滚，不产生部分提交；
- PostgREST 层把异常映射为错误响应，客户端按 `message` 映射 UI；
- 不使用 `{ success:false }` 返回值，避免“返回了错误但事务未回滚”的风险。

### 13.5 错误优先级

**通用前缀：**

1. `not_authenticated`（`auth.uid()` 为空）；
2. `profile_missing`（profile 不存在）。

然后按各 RPC 顺序。

#### `create_world()`

1. `not_authenticated`
2. `profile_missing`
3. `invalid_world_name`
4. `invalid_timezone`
5. `world_creation_failed`（数据库意外失败）

没有“已存在 World”“无权限”“资源不存在”错误：多 World 模型下允许用户创建多个 World。

#### `create_invitation()`

1. `not_authenticated`
2. `profile_missing`
3. `world_not_found`
4. `not_world_member`
5. `world_archived`
6. `world_invite_limit_reached`
7. `invite_code_generation_unavailable`
8. `invite_code_generation_failed`
9. `invite_creation_failed`（其他数据库失败）

说明：

- 归档检查先于数量上限；
- 数量上限先于生成 code，避免无意义随机数；
- code 生成依赖缺失时返回 unavailable，不降级。

#### `leave_world()`

1. `not_authenticated`
2. `profile_missing`
3. `world_not_found`
4. `not_world_member`
5. `creator_cannot_leave`
6. `world_archived`（仅 active Partner + 已归档异常）
7. `leave_cleanup_failed`（数据库/触发器失败）

已 left 的 Partner 在 `world_archived` 之前返回幂等成功。

#### `archive_world()`

1. `not_authenticated`
2. `profile_missing`
3. `world_not_found`
4. `not_world_creator`
5. 已归档 → 幂等成功（不是错误）
6. `not_world_member`（active World 中缺少 active creator 成员）
7. `world_status_change_requires_controlled_rpc`（owner 配置错误）

说明：

- 已归档 World 的创建者重复调用直接成功；
- 非创建者即使 World 已归档仍得到 `not_world_creator`；
- owner 错误属于部署/内部错误，不应由普通业务输入触发。

#### 已确定、不再修改的 RPC

- `join_world()` 的 1–7 状态优先级保持不变；
- `revoke_invitation()` 的权限 → used → revoked → archived unused → active unused 优先级保持不变。

### 13.6 与当前 migration 的冲突检查

| 规则 | schema 是否支持 | 说明 |
|---|---|---|
| Partner left 幂等 | ✅ | `world_members.status='left'` + `left_at` 已存在 |
| archive 幂等 | ✅ | `worlds.status='archived'` + `archived_at` 已存在 |
| 10 个有效邀请 | ✅ | 可查询 `world_invites` 计数；无需新增列 |
| 7 天有效期 | ✅ | `expires_at` 默认 7 天 |
| 邀请码客户端不可指定 | ✅ | RPC 不暴露 code 参数即可 |
| 统一返回 JSON | ✅ | RPC 可 `RETURNS jsonb` |
| 错误码 | ✅ | 通过异常 `message` / `DETAIL` 约定 |
| `created_by` 命名 | ✅ | 现有列；不新增 `inviter_id` |
| 10 上限并发 | ⚠️ | 依赖 World 锁和默认隔离级别；需真实测试 |

**没有发现必须修改当前 migration 才能实现 V1 规则的结构冲突。**
`world_invites.created_by` 已满足权限判断；`world_members` 历史行已满足 leave 幂等；`worlds.archived_at` 已满足 archive 幂等。

### 13.7 测试补充

- Partner leave 两次：第二次成功、`left_at` 不变、邀请不重复撤销；
- Creator leave 两次：均 `creator_cannot_leave`；
- archive 两次：第二次成功、`archived_at` 不变、无重复清理；
- 第 11 个有效邀请：`world_invite_limit_reached`；
- 过期/撤销/已使用邀请不占 10 个上限；
- 两个并发 create_invitation 在 9 个有效邀请时：一个成功、一个 limit；
- 同一 World 的 create_invitation 与 join/revoke/archive 并发；
- create_world 网络重试：可能创建多个 World（已知限制）；
- create_invitation 重复调用：每次新建一个邀请；
- 六个 RPC 的 JSON 字段与 `already_*` 值；
- 错误优先级按 13.5 返回。

### 13.8 仍未解决的问题

沿用 10.8 与 12.6：

- invite 存在性泄露边界；
- 审计字段；
- creator 转让；
- archive 只读纪念页；
- archive 与 partner 的产品确认；
- partner 离开通知；
- 初始植物/宠物；
- archive 批量撤销管理例外；
- 创建者离开后的异常数据修复流程。

> 本章是 V1 决策，不代表已实现或已测试。
> **未执行 SQL，未连接 Supabase。**