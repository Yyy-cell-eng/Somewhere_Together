# Somewhere Together — 改进事项清单（Backlog）

> 生成于 Phase 3.4d 全站检查（2026-12-04）。
> 本文件只记录建议与完成状态；**未标注「已完成」的条目均未实施**，任何改动需经确认后单独进行。

## 检查范围与结论

- 覆盖六个页面：Home / Garden / Pet / Letters / Gifts / Memories
- 已执行：`npm run lint`、`npm run build`、六条路由、六页 SSR 回归
- 已检查：颜色 / 字体 / 间距 / 卡片 / 按钮 / 导航、三档响应式、键盘与焦点、`prefers-reduced-motion`、构建体积、依赖安全

**必须修复：0 项**（无阻塞功能、无崩溃、无安全问题，`npm audit` 0 漏洞）。

**原始记录 17 项**；截至 2026-12-04：**已完成 3 项、部分完成 1 项、仍待处理 13 项**。
> 完成状态见各条目下的「状态」行；原始问题描述保留，不删除历史。

---

## P0 · 发布前建议优先处理（可访问性）

### A11Y-01 `html lang` 与页面语言不一致

- **现象**：`index.html` 为 `<html lang="en">`，但全站正文是中文。
- **影响**：屏幕阅读器会用英文语音规则朗读中文，影响可读性。
- **位置**：`index.html:2`
- **建议**：改为 `lang="zh-CN"`，并按需为英文标题片段加 `lang="en"`。
- **工作量**：极小（1 行）
- **状态**：✅ 已完成（2026-12-04）。`index.html` 已改为 `<html lang="zh-CN">`，构建产物同步生效。

### A11Y-02 导航激活项对比度不足

- **现象**：白字 `#ffffff` 叠在鼠尾草绿 `#9caf88` 上，对比度 **2.36:1**（AA 要求 4.5:1，大字 3:1）。
- **影响**：低视力用户难以辨认当前所在页面，桌面与手机导航都受影响。
- **位置**：`src/components/NavBar.css`（`.nav__link--active`）
- **建议**：改为深绿底 `--color-sage-dark`（白字对比 4.10，仍仅达大字标准）或深灰绿底 `#4f6240`（白字 ≈ 6.4:1），并同步检查移动端。
- **工作量**：小（改 1 个背景色 + 回归截图）
- **状态**：✅ 已完成（2026-12-04）。激活底色改用 `--color-sage-deep`（`#4c6338`），白字对比 **6.67:1**；桌面与移动端共用同一类，共同生效。

### A11Y-03 次要文字对比度偏低

- **现象**：
  - `--color-ink-soft`（`#82806f`）在 paper 上 **3.92:1**、在 cream 上 **3.77:1**，用于 11–13px 的说明、日期、活动文案。
  - `--color-sage-dark`（`#6f8459`）在 paper 上 **4.03:1**，用于 10–16px 的小标签与链接。
- **影响**：小字号文字不满足 WCAG AA 4.5:1。
- **位置**：`src/styles/pixel.css`（令牌）；各页 `.page__eyebrow`、卡片 meta、日期等。
- **建议**：把 `ink-soft` 加深到约 `#6f6d5f`，或对小字号场景单独使用更深的 `ink`；`sage-dark` 用于正文时加深。
- **工作量**：中（改令牌 + 全站目测）
- **状态**：✅ 已完成（2026-12-04，随全站色板调整）。`ink-soft` 改为 `#6a6656`，对 paper **5.53:1**、对 cream **5.17:1**；`sage-dark` 改为 `#5a7541`，对 paper **4.98:1**、对 cream **4.65:1**。

---

## P1 · 一致性、响应式与键盘体验

### UX-01 路由切换不重置滚动位置

- **现象**：从较长的列表页（Memories / Letters）进入详情或切换页面时，滚动位置可能停留在上一页的位置。
- **位置**：`src/App.jsx`（无滚动恢复逻辑）
- **建议**：加入 `ScrollRestoration`（react-router-dom 已内置）或在路由变化时 `scrollTo(0,0)`。
- **工作量**：小

### UX-02 所有路由共用同一个 `document.title`

- **现象**：浏览器标签始终显示 “Somewhere Together”，无法区分页面。
- **建议**：每个页面设置 `document.title`（如 “Garden · Somewhere Together”），可在 `AppLayout` 用 `useLocation` 统一处理。
- **工作量**：小

### A11Y-04 视图切换后焦点未移动

- **现象**：列表 → 详情 / 写信 / 送礼 / 新增回忆时，被点击的卡片卸载，焦点回到 `<body>`；只有写信页会聚焦输入框。
- **位置**：Letters / Gifts / Memories 的 `openDetail`、`openCompose`
- **建议**：进入详情时把焦点移到标题（`tabIndex={-1}` + ref），返回列表时把焦点还给原卡片。
- **工作量**：中

### A11Y-05 缺少“跳到主内容”链接

- **现象**：每页需先 Tab 过 6 个导航项才能到内容。
- **建议**：在 `AppLayout` 增加 skip link（视觉隐藏、聚焦时显示）。
- **工作量**：小

### VIS-01 设计令牌外仍有 23 个硬编码颜色

- **现象**：例如 `#a34a5c`（错误文字）、`#2f4f5e`（天空蓝深字）、`#6a5a2a`（奶油黄深字）、`#6b4149`（粉色深字）等直接写在页面 CSS。
- **影响**：改主题时需逐文件搜索，容易与令牌脱节。
- **建议**：把这些语义色补充为令牌（如 `--color-danger`、`--color-on-sky`、`--color-on-butter`、`--color-on-pink`），页面只引用变量。
- **工作量**：中
- **状态**：🟡 部分完成（2026-12-04）。已新增并使用 `--color-on-pink` / `--color-on-sky` / `--color-on-butter` / `--color-danger` / `--color-pink-paper` / `--color-sky-paper`；场景渐变等装饰色仍是局部字面值，尚未全部令牌化。

### VIS-02 字号未统一为比例尺

- **现象**：页面 CSS 出现 16 种字号（9 / 10 / 10.5 / 11 / 12 / 12.5 / 13 / 14 / 15 / 16 / 17 / 18 / 19 / 20 / 22 / 24 / 26 / 34）。
- **影响**：视觉层级略显随意，后续改版难统一。
- **建议**：定义 6–7 档字号令牌（如 `--text-xs/sm/base/lg/xl/2xl`），逐步替换。
- **工作量**：中

### VIS-03 卡片样式重复，Pet 复用了 Garden 的列表类

- **现象**：
  - `letter-card` / `gift-card` / `memory-card` 各自实现一套相似的纸卡样式。
  - `PetPage.jsx` 使用了 `garden-section__title`、`care-list`、`care-item`、`garden-history__note`（来自 `GardenPage.css`），形成隐式跨页依赖。
- **建议**：抽出 `PixelList` 或在 `pages.css` 提供共享 `.info-list` 样式，Pet 不再引用 Garden 的类名。
- **工作量**：中

### VIS-04 未读信件卡片宽度比已读多 6px

- **现象**：`.letter-card--unread` 使用 `border-left: 6px`，在网格中与已读卡片宽度不一致。
- **建议**：改用 `box-shadow: inset 6px 0 0 var(--color-pink-deep)`，保持外框尺寸一致。
- **工作量**：极小

### RESP-01 320px 宽度下 Home 两个入口间距仅 4.6px

- **现象**：Our Pet 与 Gifts 在 320px 视口下几何间距约 4.6px（此前已修正为不重叠）。
- **建议**：为 ≤360px 增加一档：缩小 Pet 精灵 1 档或进一步左移（需确认视觉）。
- **工作量**：小

---

## P2 · 性能与体验优化

### PERF-01 路由全部静态导入，首屏加载整站代码

- **现象**：`App.jsx` 静态 import 六个页面，构建为**单个 317.14 kB（gzip 96.69 kB）** chunk，访问首页也会下载六页代码。
- **建议**：使用 `React.lazy` + `Suspense` 做路由级代码分割，预计首屏 JS 减少约 50–60%。
- **工作量**：中

### PERF-02 像素精灵的 DOM 节点偏多

- **现象**：页面 HTML 节点量（SSR 近似值）：
  - Home ≈ 1,955 节点（其中 1,880 个 `<rect>`）
  - Gifts ≈ 495（450 rect）、Garden ≈ 462（399 rect）、Pet ≈ 237、Letters ≈ 171
- **影响**：低端手机上布局与重绘成本偏高；Home 最明显。
- **建议**：`PixelSprite` 合并同一行连续同色像素为一个矩形（可减少约 50–70% rect），或改用 `<symbol>` + `<use>` 复用重复精灵。
- **工作量**：中

### UX-03 Garden 满值 / Pet 数值封顶时反馈不够精确

- **现象**：
  - Garden 达到 20 后按钮直接禁用，点击无法看到「已满」的解释（只有静态提示）。
  - Pet 反馈中的「+2 / +8 / -12」是名义值，接近 100 或 0 时实际变化更小。
- **建议**：按钮保持可用但点击时给出提示；反馈改为显示实际增量。
- **工作量**：小

### SEO-01 缺少 meta description / OG 标签

- **建议**：在 `index.html` 补充 `description`、`og:title`、`og:description`。
- **工作量**：极小

### TEST-01 缺少可重复的自动化测试

- **现象**：当前回归依赖临时 SSR 脚本（`%TEMP%/verify-*.mjs`），不在仓库内，换环境无法复现。
- **建议**：后续引入 Vitest + Testing Library（需批准新增 devDependency），把六页渲染、表单校验、开启/删除逻辑固化为测试。
- **工作量**：大（需新增依赖）

---

## 附：本次检查的通过项（无需改动）

- 六条路由全部 200，未知路径回到首页
- 六页 SSR 回归全部 PASS（Home / Garden / Pet / Letters / Gifts / Memories）
- `npm run lint`：0 warnings / 0 errors
- `npm run build`：成功，CSS 47.42 kB（gzip 8.30），JS 317.14 kB（gzip 96.69）
- `npm audit --omit=dev`：0 vulnerabilities
- 无 `dangerouslySetInnerHTML`、`eval`、外链请求、localStorage 密钥等风险写法
- `prefers-reduced-motion` 全局降级已覆盖所有动画
- 三档断点统一为 899px / 640px；移动端导航 44px 触控目标、底部安全区已处理
- 无横向滚动风险（长文本均设置 `overflow-wrap`）

---

## 更新记录

| 日期 | 条目 | 变更 |
|---|---|---|
| 2026-12-04 | A11Y-01 | ✅ 完成：`index.html` 改为 `lang="zh-CN"` |
| 2026-12-04 | A11Y-02 | ✅ 完成：导航激活底色 `--color-sage-deep`，白字 6.67:1 |
| 2026-12-04 | A11Y-03 | ✅ 完成：`ink-soft` / `sage-dark` 加深，均达 4.5:1 以上 |
| 2026-12-04 | VIS-01 | 🟡 部分完成：新增 6 个语义令牌并替换主要用法；场景装饰色仍为字面值 |
| 2026-12-04 | 全站色板 | 17 个基础令牌加深；主按钮改为 `sage-dark`；场景渐变同步加深 |

> 其余 13 项未改动，状态保持「待处理」。相关实施记录见 `docs/phase-3-completion.md`，后续架构见 `docs/phase-4-5-architecture.md`。
