# Somewhere Together

> Even miles apart, we grow together.

Somewhere Together 是一个面向两个人的共享虚拟小世界。两位用户可以创建或加入同一个 World，一起种植物、照顾宠物、写信、送礼物、记录回忆，并看到彼此的近况。

项目使用 React + Vite 构建前端，Supabase 提供认证、PostgreSQL 数据库、Storage 和 Realtime。

---

## 功能概览

### 账号与个人资料

- 邮箱注册、登录、退出登录
- 邮箱验证
- 修改当前用户昵称
- 选择现有像素头像（Momo / Yiyi）
- 只能修改自己的个人资料

### World

- 创建 World
- 生成邀请码邀请另一位用户
- 使用邀请码加入 World
- 一个账号可以加入多个 World
- 当前 World 按用户保存在浏览器中
- Creator 可以归档 World
- Partner 可以离开 World
- 通过 RLS 和 RPC 限制 World 数据访问

### 六个核心页面

1. **Home — Our Little World**
   - 双方头像和昵称
   - 在一起的天数
   - 植物和宠物状态
   - 最近收到的信件
   - 待开启的礼物
   - 最近活动记录
   - 邀请伙伴和 World 管理

2. **Garden — Our Garden**
   - 种下植物
   - 浇水、施肥
   - 植物成长阶段和照顾值
   - 照顾记录
   - 按照顾进度自动解锁花园装饰
   - 选择并展示当前装饰

3. **Our Pet — Our Little Friend**
   - 领养宠物
   - 喂食、玩耍、抚摸
   - 心情、精力、饥饿度
   - 照顾次数与成长阶段
   - 按照顾次数自动解锁宠物装饰
   - 选择并展示当前装饰

4. **Letters — Our Mailbox**
   - 写信、选择信纸和贴纸
   - 立即发送或定时送达
   - 收件人在送达时间前无法读取正文
   - 信件历史、已读状态
   - 收发双方权限隔离

5. **Gifts — Surprise Gifts**
   - 选择礼物盒和礼物
   - 填写留言
   - 设置开启时间
   - 礼物倒计时与开启
   - 礼物记录

6. **Memories — Our Memories**
   - 创建共享回忆
   - 标题、日期、分类和内容
   - 上传一张回忆照片
   - 查看、删除回忆和图片
   - 图片存储在 Supabase Storage 的私有 `memories` bucket 中

### 站内通知

- 收到新信件
- 收到新礼物
- 礼物到达开启时间
- 伙伴完成互动
- 未读数量
- 单条标记已读和全部标记已读

### 活动记录

真实业务操作会写入 `activities`：

- 种植
- 浇水、施肥
- 领养宠物
- 喂食、玩耍、抚摸
- 发信
- 送礼、打开礼物
- 创建回忆

Home 展示最近的真实活动，不使用 demo 数据。

### Realtime

在 World 内使用 Supabase Realtime 同步：

- 植物和照顾日志
- 宠物和照顾日志
- 信件
- 礼物
- 回忆
- 活动
- 通知
- World 成员和资料
- Garden / Pet 装饰选择

Realtime 仍受 Supabase RLS 和 JWT 授权约束。

---

## 技术栈

- **前端**：React 19
- **构建工具**：Vite 8
- **路由**：React Router 7
- **语言**：JavaScript
- **样式**：原生 CSS
- **后端**：Supabase
  - Supabase Auth
  - PostgreSQL
  - Row Level Security (RLS)
  - Supabase Storage
  - Supabase Realtime
- **代码检查**：oxlint

项目没有引入 Framer Motion 或其他额外动画框架，动画主要使用 CSS。

### Node.js 要求

Vite 8 要求：

```text
Node.js ^20.19.0 或 >=22.12.0
```

建议使用 Node.js 22 LTS 或 24 LTS。

---

## 项目结构

```text
src/
├── components/        # 页面布局、导航、通知、个人资料编辑等组件
├── contexts/          # Auth、Profile、World 状态
├── hooks/             # Realtime 等自定义 Hook
├── lib/               # Supabase 客户端
├── pages/             # 六个核心页面 + 认证页面
├── styles/            # 全局像素风样式
└── main.jsx

supabase/
└── migrations/        # 数据库表、RLS、RPC、Storage、Realtime migration
```

主要页面：

```text
src/pages/HomePage.jsx
src/pages/GardenPage.jsx
src/pages/PetPage.jsx
src/pages/LettersPage.jsx
src/pages/GiftsPage.jsx
src/pages/MemoriesPage.jsx
src/pages/AuthPage.jsx
src/pages/OnboardingPage.jsx
```

---

## 本地运行

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

复制环境变量示例文件：

```bash
cp .env.example .env.local
```

Windows PowerShell 可以使用：

```powershell
Copy-Item .env.example .env.local
```

在 `.env.local` 中填写 Supabase 项目配置：

```env
VITE_SUPABASE_URL=你的 Supabase 项目 URL
VITE_SUPABASE_ANON_KEY=你的 Supabase Publishable/Anon Key
```

注意：

- 只使用 Publishable / Anon key；
- 不要把 `service_role` 密钥放进前端；
- `.env.local` 已被 `.gitignore` 忽略，不应提交。

### 3. 启动开发服务器

```bash
npm run dev
```

默认地址：

```text
http://localhost:5173
```

---

## Supabase 准备

项目包含 `supabase/migrations/` 下的完整 migration。

首次连接新的 Supabase 项目时，需要按文件名顺序执行这些 migration，以创建：

- profiles、worlds、world_members、world_invites
- plants、plant_care_logs
- pets、pet_care_logs
- letters
- gifts
- memories
- activities
- notifications
- garden / pet 装饰图鉴与 World 解锁表
- 相关 RLS、RPC、触发器和权限

### Storage

migration 会尝试创建私有 bucket：

```text
memories
```

如果自动创建失败，需要在 Supabase Storage 中手动创建同名私有 bucket，并配置对应 Storage Policy。

### Realtime

需要在 Supabase 中启用 Realtime，并确保 `supabase_realtime` publication 存在。项目中的 Realtime migration 会把需要的业务表加入 publication；如果 publication 不存在，该 migration 会明确报错，而不是静默跳过。

---

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run build` | 生产构建，输出到 `dist/` |
| `npm run preview` | 本地预览生产构建 |
| `npm run lint` | 使用 oxlint 检查代码 |

生产构建：

```bash
npm run build
```

构建产物位于：

```text
dist/
```

---

## 安全设计

- 所有 World 业务表启用 RLS。
- 共享数据通过 `is_active_world_member(world_id)` 限制为当前 World 的 active 成员。
- 信件和礼物使用收发双方权限检查。
- 业务表写操作通过 `SECURITY DEFINER` RPC 完成，客户端通常只拥有 `SELECT` 权限。
- RPC 固定 `search_path`，并限制 `PUBLIC` / `anon` 执行权限。
- 回忆图片使用私有 Storage bucket，路径绑定 World ID，并由 Storage RLS 限制访问。
- 前端只使用 Supabase Publishable / Anon key，不使用 service role key。

---

## 部署提示

项目是使用 `BrowserRouter` 的单页应用。部署到 EdgeOne、Vercel 等静态托管平台时，需要确认：

- `/garden`
- `/pet`
- `/letters`
- `/gifts`
- `/memories`
- `/start`

等客户端路由在直接访问或刷新时回退到 `index.html`。

同时需要在部署平台配置：

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

---

## 项目文档

- `PRD.docx`：产品需求与验收标准
- `AGENTS.md`：项目开发规则与协作约定

---

## 开发状态说明

前端功能和 Supabase migration 代码已经实现，但实际运行仍依赖正确的 Supabase 项目配置。

在公开发布或正式使用前，建议在真实 Supabase 环境中验证：

- 注册和登录
- World 创建、邀请码加入、离开与归档
- 双账号数据隔离
- 回忆图片上传与 Storage 权限
- 通知和 Realtime 同步
- 生产环境的 SPA fallback 配置
