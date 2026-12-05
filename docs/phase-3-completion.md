# Phase 3 完成记录

> 记录时间：2026-12-04
> 范围：React + Vite 骨架、六个页面、像素风设计系统、基础交互、响应式与可访问性修复、全站色板调整。
> 状态说明：本文区分「自动测试已通过」与「人工视觉验收状态」，未确认的人工验收不会写成已通过。

---

## 1. 项目骨架

- 技术栈：React 19.3.1 + Vite 8.4.1 + JavaScript + CSS + React Router 7.18.7
- 包管理：npm（`package-lock.json`，`node_modules` 已忽略）
- 代码检查：oxlint（`npm run lint`）
- 目录结构：

```
src/
├── components/
│   ├── AppLayout.jsx/.css     页面外壳（导航 + Outlet）
│   ├── NavBar.jsx/.css        响应式导航
│   ├── sprites/               PixelSprite 引擎、精灵数据、场景封装
│   └── ui/                    PixelButton、PixelCard
├── data/demoWorld.js          前端演示数据（临时）
├── pages/                     六个页面 + 共享排版
├── styles/pixel.css           设计令牌与动效
├── App.jsx                    路由表
├── index.css                  全局重置与背景
└── main.jsx                   入口
```

- 路由：`/`、`/garden`、`/pet`、`/letters`、`/gifts`、`/memories`，未知路径重定向首页。
- 公共命令：`npm run dev` / `build` / `preview` / `lint`。

---

## 2. 像素风设计系统与公共组件

### 2.1 设计令牌（`src/styles/pixel.css`）

- 主色：sage / sage-dark / sage-deep / sage-soft
- 中性色：cream / cream-deep / paper / ink / ink-soft / line / line-dark
- 辅色：pink / pink-deep / sky / sky-deep / butter / butter-deep
- 语义色（色板调整时新增）：on-pink、on-sky、on-butter、danger、pink-paper、sky-paper
- 其余：像素阴影（0 模糊）、圆角、8px 栅格间距、字体、动效时长与曲线、点阵背景。

### 2.2 公共组件

| 组件 | 能力 |
|---|---|
| `PixelSprite` | 字符网格 + 调色板 → 内联 SVG，`crispEdges`，支持 label / aria-hidden / 尺寸 |
| `SceneSprites` | Sun、Cloud、House、Tree、Plant（5 阶段）、Pet（2 表情）、Envelope、GiftBox（3 配色）、Avatar、Heart、Star、Ball |
| `PixelButton` | 6 种变体 × 2 尺寸 × 通栏/禁用；hover 上浮、active 下沉 |
| `PixelCard` | 5 种色调、可切换语义标签、统一描边与硬阴影 |
| `NavBar` | 六项导航，桌面顶部 / 手机底部 3×2，激活态、focus-visible |
| `AppLayout` | 导航 + `<Outlet />`，移动端底部安全区留白 |

### 2.3 动效与降级

- 全部动画由 CSS 实现，未引入 Framer Motion 或第三方动画库。
- 关键帧：漂浮、摇摆、漂移、弹入、淡入、闪烁、水滴、星星、礼盒抖动、彩纸、花瓣等。
- `prefers-reduced-motion: reduce` 在全局把动画/过渡压到 0.001ms。

---

## 3. 六个页面完成情况

| 页面 | 路由 | 已完成内容 | 交互 |
|---|---|---|---|
| Home | `/` | 问候区（双方头像/昵称/问候语）、128 天徽章、分层像素场景、四个入口、最新信件/待开启礼物/最近活动卡片 | 场景入口跳转、卡片跳转、查看全部回忆按钮 |
| Garden | `/garden` | 植物场景、5 阶段成长条、照顾值进度、双方照顾记录、非惩罚说明 | 浇水/施肥（+1 照顾值、1.1s 锁、上限 20）、水滴/星星动画、记录即时更新 |
| Our Pet | `/pet` | 室内房间场景、心情/精力/饥饿三条状态条、照顾记录、成长阶段徽章 | 喂食（饥饿 -18）、玩耍（心情 +8 / 精力 -12）、抚摸（心情 +6），clamp 0–100、1s 锁、爱心动画 |
| Letters | `/letters` | 信件列表（收到/寄出、已读/未读）、详情、三种信纸、贴纸、写信表单 | 打开未读自动标记已读、发送校验并置顶、取消不丢信、成功提示 |
| Gifts | `/gifts` | 礼物列表（收到/送出、待开启/已开启）、详情、礼盒三配色、送礼表单 | 到期且为接收方才能开启、开启动画、记录开启时间、不可重复、日期不得早于当前 |
| Memories | `/memories` | 时间线（倒序）、分类标签、详情、新增、删除确认、空状态 | 新增按日期排序、删除二次确认、取消不删、清空后空状态 |

数据来源均为 `src/data/demoWorld.js` 的**前端演示数据**；刷新后重置，未接入 Supabase，未实现跨账号同步。

---

## 4. 响应式适配

- 统一断点：`641–899px`（平板）、`≤640px`（手机）。
- 桌面：Home 内容 1080px，其余 880px；三卡 3 列；Garden/Pet 左右分栏。
- 平板：Home/Garden/Pet 单列或两列；列表页自适应网格。
- 手机：单列、按钮最小 44px、底部导航 3×2 + `env(safe-area-inset-bottom)`、页面预留 128px 避免遮挡。
- 长文本统一 `overflow-wrap`，未发现横向溢出。

---

## 5. 可访问性

- `index.html` 语言标记已改为 `lang="zh-CN"`（A11Y-01）。
- 全局 `:focus-visible` 3px 描边；导航、卡片、按钮、单选项均有可见焦点。
- 表单：`label/htmlFor`、`fieldset/legend`、`aria-invalid`、`aria-describedby`、`role="alert"`。
- 动态反馈使用 `role="status"` / `aria-live`。
- 导航与主按钮对比度在全站色板调整后达到 WCAG AA（见第 7 节）。
- 删除回忆有二次确认并自动聚焦确认按钮。

---

## 6. 全站色板调整（2026-12-04）

在保持 sage / cream / pink / sky / butter 色相与像素风的前提下，统一加深、提高饱和度：

| 令牌 | 调整前 | 调整后 |
|---|---|---|
| sage | `#9caf88` | `#85a06a` |
| sage-dark | `#6f8459` | `#5a7541` |
| sage-deep | `#5f7349` | `#4c6338` |
| cream | `#fdf8ef` | `#fbf2de` |
| paper | `#fffdf7` | `#fffaf0` |
| pink | `#f6c9d0` | `#f1b9c4` |
| sky | `#bfdcea` | `#a6cddd` |
| butter | `#f7e3a1` | `#f1d78b` |
| ink | `#4a4a42` | `#3d3b32` |
| ink-soft | `#82806f` | `#6a6656` |

同时新增 6 个语义令牌：`--color-on-pink`、`--color-on-sky`、`--color-on-butter`、`--color-danger`、`--color-pink-paper`、`--color-sky-paper`，并把页面中的语义文字色/信纸底色改为引用令牌；场景渐变与装饰色同步加深约 8–12%。

**主按钮**底色由 `sage` 改为 `sage-dark`（白字 5.18:1），**导航激活**使用 `sage-deep`（白字 6.67:1）。

调整后主要对比度：

| 组合 | 对比度 |
|---|---|
| ink / paper | 10.79:1 |
| ink-soft / paper | 5.53:1 |
| sage-dark / paper | 4.98:1 |
| 白字 / 主按钮 | 5.18:1 |
| 白字 / 导航激活 | 6.67:1 |
| on-pink / pink | 5.75:1 |
| on-sky / sky | 5.57:1 |
| on-butter / butter | 5.51:1 |
| danger / paper | 6.40:1 |

---

## 7. 测试结果

### 7.1 自动测试（已通过）

| 检查 | 结果 |
|---|---|
| `npm run lint` | 0 warnings / 0 errors（17 文件） |
| `npm run build` | 成功；CSS 47.99 kB（gzip 8.35）、JS 317.14 kB（gzip 96.69） |
| 六条路由 | 全部 200；`/nope` 返回 200 并由前端重定向首页 |
| 六页 SSR 回归 | Home / Garden / Pet / Letters / Gifts / Memories 全部 PASS |
| 色板对比度 | 主要文字组合全部 ≥4.5:1（见第 6 节） |
| 旧色残留 | 旧令牌值与旧 rgba 数值零残留 |
| 依赖安全 | `npm audit --omit=dev`：0 vulnerabilities |

> 说明：回归使用临时 SSR 脚本（`%TEMP%/verify-*.mjs`）执行，未纳入仓库；换环境无法直接复现（见 backlog TEST-01）。

### 7.2 人工验收状态

**已由你明确确认：**

- Phase 2：六个页面与导航（手动验收通过）
- Phase 3.1：设计基座（颜色/阴影/导航/背景，视觉检查通过）

**尚未获得明确确认、仍需人工视觉验收：**

- Garden、Pet、Letters、Gifts、Memories 五个页面的整体视觉与动效
- 全站色板调整后的实际观感（六页、三档屏幕）
- 真实设备上的底部导航、安全区、触控手感
- 键盘完整走查（Tab / Shift+Tab / Enter / Esc）
- `prefers-reduced-motion` 在真实浏览器中的表现

> 自动测试只能证明结构、路由、数据与样式规则正确，不能替代视觉与交互手感验收。

---

## 8. 已知限制与后续

- 数据仅前端演示，刷新重置；无账号、无 World、无跨设备同步。
- 性能与一致性改进项记录在 `docs/improvement-backlog.md`（字体比例、卡片样式复用、路由懒加载、精灵节点优化等）。
- 下一阶段为 Phase 4：Supabase 认证、双人 World、邀请与时区；每日打卡、收藏与奖励留到 Phase 5。
