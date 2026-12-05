# Phase 4 — Profiles + World 现状审查与架构准备

> 审查日期：2026-12-05
> 性质：**只读审查**。本次未修改任何源代码、数据库配置或依赖，仅新增本报告。
> 依据：`AGENTS.md`、`PRD.docx`、`docs/phase-4-5-architecture.md`、现有 `src/` 代码。
> 说明：凡无法从本地项目确认的内容，均标注「尚未确认」，不做猜测。

---

## 1. 当前项目架构概况

| 项目 | 现状 |
|---|---|
| 前端 | React 19.3.1 + Vite 8.4.1 + JavaScript |
| 路由 | React Router 7.18.7，`src/App.jsx` |
| 样式 | CSS + 像素风设计令牌（`src/styles/pixel.css`） |
| 后端 | Supabase（仅接入客户端，未建表） |
| 依赖 | `@supabase/supabase-js ^2.120.0`、react、react-dom、react-router-dom |
| 环境变量 | `.env.local`（已忽略）、`.env.example` |
| 源代码规模 | `src/` 下 36 个文件 |
| 文档 | `docs/phase-3-completion.md`、`docs/phase-4-5-architecture.md`、`docs/improvement-backlog.md` |

当前数据层：六个页面仍使用 `src/data/demoWorld.js` 的演示数据与 React 本地状态，**没有**任何 Supabase 数据读写（除 Auth 外）。全局搜索确认，只有 `AuthContext.jsx` 与 `AuthPage.jsx` 引用了 `supabase`。

---

## 2. Auth 系统检查结果

### 2.1 检查项与结论

| 检查项 | 结论 | 位置 |
|---|---|---|
| 客户端初始化 | 从环境变量读取，缺失时抛清晰错误；只使用 publishable key | `src/lib/supabase.js:9-18` |
| Auth 上下文 | 单一 `AuthProvider`，提供 `session` / `user` / `loading` / `signOut` | `src/contexts/AuthContext.jsx:11-65` |
| 会话恢复 | `getSession()` 初始化 + `onAuthStateChange` 监听 | `AuthContext.jsx:16-52` |
| 监听器清理 | `subscription.unsubscribe()` + `active` 标记 | `AuthContext.jsx:48-51` |
| 重复监听 | 全项目仅 **1 处** `supabase.auth.onAuthStateChange` 调用 | `AuthContext.jsx:41` |
| 注册 | `signUp({ email, password })`，区分有无 Session | `src/pages/AuthPage.jsx:96-116` |
| 登录 | `signInWithPassword`；失败保留邮箱 | `AuthPage.jsx:117-126` |
| 退出 | `signOut()` 后跳 `/auth`，有错误提示 | `AuthContext.jsx:54-57`、`src/components/NavBar.jsx:27-40` |
| 路由保护 | `ProtectedRoute` 只判断 session；加载时显示提示 | `src/components/ProtectedRoute.jsx:17-26` |
| 已登录访问 `/auth` | 重定向 `/` | `src/App.jsx:15-20` |
| 用户 UUID | 来自 `session.user.id`（`user` 暴露在上下文），当前页面尚未使用 | `AuthContext.jsx:28,44` |

### 2.2 潜在问题（不修改，仅记录）

| # | 问题 | 影响 | 位置 |
|---|---|---|---|
| A1 | `getSession()` 与 `onAuthStateChange` 两条异步路径都可能把 `loading` 置 false，理论上存在极短的「先判定未登录、后收到 SIGNED_IN」窗口 | 低概率闪现 `/auth` | `AuthContext.jsx:21-46` |
| A2 | `AuthRoute` 只看 session，不看 profile / world | 登录后必然进入 Home，即使还没有 World | `App.jsx:15-20` |
| A3 | `ProtectedRoute` 保存了 `state={{ from }}`，但登录页未消费 | 登录后固定回 `/`，符合当前要求，但该 state 目前无用 | `ProtectedRoute.jsx:23` |
| A4 | `signOut()` 未指定 scope（默认 global） | 会注销该用户其他设备会话；是否符合产品预期尚未确认 | `AuthContext.jsx:55` |
| A5 | 注册未传 `emailRedirectTo` | 验证邮件落点依赖 Dashboard 的 Site URL / Redirect URLs | `AuthPage.jsx:97-100` |
| A6 | 无 Supabase 生成类型（`database.types.ts`） | 后续表查询缺少类型约束 | 全项目无 `.ts` 类型文件 |

> 结论：Auth 核心实现是健康且集中的，没有重复监听；上述均为 Phase 4 后续需要注意的边界，不是当前阻断问题。

---

## 3. 当前数据库文件及 schema 情况

### 3.1 本地项目

- **没有任何** `.sql`、schema、migration、seed 文件（全项目递归搜索，排除 `node_modules` 后结果为空）。
- 没有 `supabase/` 目录、没有 `supabase/config.toml`、没有 Supabase CLI 配置。
- 没有 `profiles` / `worlds` / `world_members` / RLS / function / trigger / index 的任何本地定义。
- 没有数据库类型定义文件。

### 3.2 云端数据库

- **尚未确认**。本次按要求未连接、未查询 Supabase 云端数据库。
- 因此不能假设云端为空，也不能假设云端已有表；所有关于 RLS、约束、触发器的判断都必须等实际查看 Dashboard / SQL Editor 后才能确认。

### 3.3 结论

当前仓库**不具备可复现的数据库定义**。即使云端已手工建表，换环境或重新部署时也无法重建，这是 Phase 4 的首要工程风险。

---

## 4. PRD 与架构文档中的关键约束

| 来源 | 约束 |
|---|---|
| `PRD.docx` 2.1 | 一个 World 最多绑定两名用户（创建者 + 受邀者） |
| `PRD.docx` 2.2 | 注册登录 → 创建 World → 生成邀请 → 另一方加入 → 共同 Home |
| `PRD.docx` 4.2 | 创建 World、邀请码/链接、接受邀请、两个账号进入同一 World、最多两名成员 |
| `PRD.docx` 4.3 | A 的操作 B 能看到；数据必须存数据库，不只存在浏览器本地 |
| `PRD.docx` 6.3 | 九张表：profiles、worlds、world_members、plants、pets、letters、gifts、memories、activities |
| `PRD.docx` 6.4 | 必须用 RLS；只有 World 成员能访问共同数据 |
| `AGENTS.md` §6 | 前端先行、增量实现、可复用、响应式、数据持久化、RLS、不让植物/宠物因不登录而受损 |
| `AGENTS.md` §9 | PRD 是需求权威，AGENTS 是流程权威；V1 不引入 Framer Motion |
| `docs/phase-4-5-architecture.md` §0 | 九项已确认决策（一人一 active World、阈值 7/15/30/50/100、时区固定、一次性邀请、退出/解散归档、装饰统一收藏、回忆永久删除、昵称不唯一、首页打卡状态） |
| 同上 §4.2–4.4 | `worlds.status/timezone/archived_at`、`world_members.status/left_at`、`world_invites` |
| 同上 §5 | `is_active_world_member()` 统一判定；归档 World 不可读写 |

---

## 5. 建议数据库设计（Profiles / Worlds / Members / Invitations）

> 以下为建议，不是最终 schema；与现有架构文档的差异见 5.5。

### 5.1 `profiles`

- **用途**：用户资料，主键与 Auth 用户一一对应。
- **字段**：
  - `id uuid primary key references auth.users(id) on delete cascade`
  - `nickname text not null`（长度 1–24；**不唯一**，决策 8）
  - `avatar_url text null`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
- **约束**：`char_length(nickname) between 1 and 24`；昵称不做唯一索引。
- **关系**：被 `worlds.created_by`、`world_members.user_id` 等引用。
- **自动创建**：见 6.4 的 `handle_new_user()` 触发器。

### 5.2 `worlds`

- **用途**：双人共享空间。
- **字段**：
  - `id uuid primary key default gen_random_uuid()`
  - `name text not null`
  - `timezone text not null`
  - `created_by uuid not null references profiles(id)`
  - `status text not null default 'active'`
  - `created_at timestamptz not null default now()`
  - `archived_at timestamptz null`
- **约束**：
  - `name` 长度 1–40
  - `status in ('active','archived')`
  - `timezone` 必须存在于 `pg_timezone_names`
  - 触发器禁止更新 `timezone`（决策 3）
- **索引**：`(created_by)`、`(status)`。

### 5.3 `world_members`

- **用途**：成员关系（保留历史）。
- **字段**：
  - `id uuid primary key default gen_random_uuid()`（按你的初步设计保留 id）
  - `world_id uuid not null references worlds(id) on delete cascade`
  - `user_id uuid not null references profiles(id)`
  - `role text not null`（`creator` / `partner`）
  - `status text not null default 'active'`（`active` / `left`）
  - `joined_at timestamptz not null default now()`
  - `left_at timestamptz null`
- **唯一约束**：
  - `unique (world_id, user_id)` —— 同一 World 不重复加入
  - **部分唯一索引** `unique (user_id) where status = 'active'` —— 一人同一时间只能属于一个有效 World，退出后自动释放（决策 1）
- **索引**：`(world_id, status)`。
- **成员上限**：见 6.3。

### 5.4 `world_invitations`

- **用途**：一次性邀请码（决策 4）。
- **字段**：
  - `id uuid primary key default gen_random_uuid()`
  - `world_id uuid not null references worlds(id) on delete cascade`
  - `created_by uuid not null references profiles(id)`
  - `invite_code text not null unique`
  - `expires_at timestamptz not null`
  - `used_by uuid null references profiles(id)`（**你的初步列表缺少此字段**，建议补充）
  - `used_at timestamptz null`
  - `revoked_at timestamptz null`
  - `created_at timestamptz not null default now()`
- **约束**：`expires_at > created_at`；`used_at is null or used_by is not null`。
- **索引**：`unique(invite_code)`、`(world_id, expires_at)`。

### 5.5 与现有架构文档的差异（需确认）

| # | 你的初步设计 | 架构文档 | 说明 |
|---|---|---|---|
| D1 | 表名 `world_invitations` | 表名 `world_invites` | 两者都可用，但必须二选一；代码、SQL、文档需统一 |
| D2 | 字段 `invite_code` | 字段 `code` | 同上 |
| D3 | `profiles.nickname` | `profiles.display_name` | 同一语义两种命名 |
| D4 | `profiles.avatar_url` | `profiles.avatar_key` | 存 URL 还是存素材 key，取决于是否使用 Storage |
| D5 | `world_members` 有独立 `id` | 架构用复合主键 `(world_id,user_id)` | 独立 id 可用，但需额外 `unique(world_id,user_id)`，否则会重复 |
| D6 | 邀请无 `used_by` | 架构有 `used_by` | 建议补充，便于审计「谁用了哪个邀请」 |

> 这些差异**不应由本次审查擅自决定**，需要你确认命名与存储方式后再写迁移。

---

## 6. RLS、索引、唯一约束与并发安全建议

### 6.1 辅助函数

```sql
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

- 所有共享表统一使用该函数，避免每个策略重复 join。
- 归档 World 自动失效（`w.status='active'` 条件）。

### 6.2 RLS 策略原则

| 表 | SELECT | INSERT | UPDATE |
|---|---|---|---|
| `profiles` | 自己 + 同 World 有效成员 | 仅触发器（客户端无 insert） | 仅自己 |
| `worlds` | 有效成员 | 登录用户且 `created_by = auth.uid()` | 仅 creator（时区触发器保护） |
| `world_members` | 同 World 有效成员 | 仅 `join_world()` RPC | 仅 RPC（退出/归档） |
| `world_invitations` | 同 World 有效成员 | 成员可创建（或 RPC） | 仅 RPC（使用/撤销） |

- 对敏感表 `revoke insert/update/delete from authenticated`，只保留 RPC 写入。
- `auth.uid()` 为空时一律拒绝。
- 禁止跨 World：任何策略都必须带 `is_active_world_member(world_id)`。
- 昵称不参与权限判断（决策 8）。

### 6.3 两名成员上限

仅靠 RLS 无法表达「最多两人」，建议：

1. **触发器 + 事务级咨询锁**：

```sql
-- before insert on world_members
perform pg_advisory_xact_lock(hashtextextended(new.world_id::text, 0));
select count(*) into v_count
from world_members
where world_id = new.world_id and status = 'active';
if v_count >= 2 then
  raise exception 'world_member_limit_reached';
end if;
```

2. 客户端不直接 insert，只通过 `join_world()` RPC；RPC 内先 `select ... from worlds where id = ? for update`，再计数。

两者叠加，避免并发第 3 人。

### 6.4 用户创建时自动生成 profile

```sql
create function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname)
  values (
    new.id,
    coalesce(nullif(split_part(new.email, '@', 1), ''), '新朋友')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
```

- 触发器必须由具备权限的角色创建（通常通过 Dashboard SQL Editor）。
- `security definer` + 固定 `search_path`，避免权限与注入问题。
- `on conflict do nothing` 保证幂等。
- 昵称默认取邮箱前缀，后续允许用户修改。

### 6.5 邀请码并发与一次性

`join_world(p_code)` 建议流程：

```
1. 查邀请行（for update），校验 used_at/revoked_at/expires_at
2. 锁目标 World 行（select ... for update）
3. 校验 world.status = 'active'
4. 统计 active 成员数，>= 2 则拒绝
5. 若该用户已有 left 记录则恢复为 active，否则插入
6. update world_invitations
   set used_by = auth.uid(), used_at = now()
   where id = ? and used_at is null and revoked_at is null and expires_at > now()
   returning id
7. 若第 6 步影响 0 行 → 回滚（说明被并发使用）
```

- 邀请唯一索引保证同一 code 只有一条。
- 条件更新 + 行锁保证「只能使用一次」。
- World 行锁保证两人同时加入时不会出现第 3 人。
- 部分唯一索引保证同一用户不能同时加入两个 World。

### 6.6 索引汇总

| 表 | 索引 |
|---|---|
| `profiles` | PK(id)；无昵称唯一索引 |
| `worlds` | `(created_by)`、`(status)` |
| `world_members` | `unique(world_id,user_id)`、`unique(user_id) where status='active'`、`(world_id,status)` |
| `world_invitations` | `unique(invite_code)`、`(world_id, expires_at)` |

---

## 7. 前端路由与组件调整建议（不实现）

### 7.1 现有路由

`src/App.jsx:31-44` 当前只有：

```
/auth
/（Home） /garden /pet /letters /gifts /memories
* → /
```

`ProtectedRoute` 只判断 session（`ProtectedRoute.jsx:17-26`），不判断 profile 或 World。

### 7.2 建议的目标路由

```
/auth
  （已登录 → 根据是否有 active World 决定去向）

受保护区域（session）
├── /onboarding            创建或加入 World
├── /join/:code            通过邀请链接加入
└── /（需要 active World）
    ├── /garden /pet /letters /gifts /memories
```

### 7.3 需要新增的组件 / 上下文

| 新增 | 作用 |
|---|---|
| `WorldProvider` / `useWorld` | 登录后加载 profile、active membership、world；提供 `world`、`membership`、`loading` |
| `RequireWorld` | 有 session 但无 active World → `/onboarding`；加载中显示占位 |
| `CreateWorldPage` / `OnboardingPage` | 输入 World 名称、选择 IANA 时区，调用 `create_world()` RPC |
| `JoinWorldPage` | 解析邀请码，调用 `join_world()`；展示错误（过期/已用/已满） |
| `InvitePanel` | 创建后展示邀请码/链接、复制、撤销 |
| 更新 `NavBar` | 显示 World 名称/成员，保留退出 |

### 7.4 登录后的数据流

1. `onAuthStateChange` 得到 session → `user.id`；
2. `WorldProvider` 查询 `profiles`（触发器应已创建）与 `world_members`（`status='active'`）；
3. 有 profile 无 World → `/onboarding`；
4. 有 World → 直接进入 `/`；
5. 已有 active World 的用户再次登录 → 跳过 onboarding，直接 Home。

### 7.5 与现有代码的衔接点

- `AuthContext` 保持不动，`WorldProvider` 嵌在 `AuthProvider` 内、`BrowserRouter` 内（需要路由跳转）。
- `ProtectedRoute` 继续只负责 session；World 判断放到更内层的 `RequireWorld`，避免把两种职责混在一起。
- 六个页面的数据访问后续从 `demoWorld` 切换为按 `world_id` 查询；本阶段不动。

---

## 8. 风险与待确认问题

### 8.1 风险

| # | 风险 | 级别 | 依据 |
|---|---|---|---|
| R1 | 仓库没有任何 SQL / migration，数据库不可复现 | **高** | 全项目无 `.sql`；见第 3 节 |
| R2 | 无法确认云端是否已有表、RLS、触发器 | **高** | 本次未连接云端（按要求） |
| R3 | 命名不一致（invitations/invites、nickname/display_name、avatar_url/avatar_key） | 中 | 本报告 5.5 |
| R4 | 登录后没有 World 检查，直接进 Home | 中 | `App.jsx:15-44`、`ProtectedRoute.jsx` |
| R5 | 邀请并发、成员上限、时区不可变目前只存在于文档 | 高 | 无 SQL 实现 |
| R6 | 验证邮件落点依赖 Dashboard Site URL | 中 | `AuthPage.jsx:97-100`，未传 `emailRedirectTo` |
| R7 | Auth 初始加载存在极短竞态窗口 | 低 | `AuthContext.jsx:21-46` |
| R8 | 无生成类型，后续查询缺少静态校验 | 低 | 无 `.ts` 数据库类型 |
| R9 | 昵称/邮箱等资料展示尚无数据来源 | 中 | 页面仍用 `demoWorld` |

### 8.2 待确认问题（不擅自决定）

1. **表名**：`world_invitations` 还是 `world_invites`？字段 `invite_code` 还是 `code`？
2. **资料字段**：`nickname` 还是 `display_name`？`avatar_url` 还是 `avatar_key`（是否使用 Supabase Storage）？
3. **邀请有效期**默认多少天（决策只要求「有有效期」）。
4. **谁可以邀请**：仅 creator，还是两位成员都可以？
5. **World 名称**创建后是否允许修改？
6. **归档 World** 是否在设置页对成员可见；保留多久后物理清理？
7. **头像**：使用 Storage 上传，还是预设像素头像 key？
8. **创建 World 时**是否自动赠送初始植物/宠物（架构建议 starter，需确认）。
9. **邀请链接形式**：`/join/:code` 还是查询参数？
10. **云端数据库当前状态**：是否已有手工创建的表？需要在 Supabase Dashboard / SQL Editor 查看后确认（本次未连接）。

---

## 9. 推荐的 Phase 4 后续开发顺序

1. **确认第 8.2 节的命名与产品问题**（尤其是 invitations 表名、资料字段、邀请权限）。
2. **在仓库建立数据库迁移目录**（如 `supabase/migrations/`），把 schema 写成可复现 SQL；先不执行。
3. **实现第一批迁移**：`profiles` + `handle_new_user` 触发器 → `worlds` → `world_members` + 上限触发器 → `world_invitations`。
4. **实现 RLS 与 RPC**：`is_active_world_member`、`create_world`、`create_invitation`、`revoke_invitation`、`join_world`。
5. **在 Supabase SQL Editor 执行并由你确认结果**（我不使用 service_role；需要你授权/操作）。
6. **前端接入**：`WorldProvider` + `RequireWorld` + `/onboarding` + `/join/:code`。
7. **双账号隔离测试**：两个账号、两个 World，验证 SELECT/INSERT/UPDATE 均不可跨 World，归档后不可访问。
8. **最后**再把六个页面的 demo 数据替换为按 `world_id` 的真实查询。

> Phase 5（打卡、收藏、奖励）继续留后，不在本阶段实施。

---

## 10. 本次审查的边界

- 未修改任何源代码、`PRD.docx`、`AGENTS.md`、`.env.local`。
- 未连接、未查询、未修改 Supabase 云端数据库。
- 未执行 SQL、未安装依赖。
- 新增文件仅本报告：`docs/phase-4-world-audit.md`。
