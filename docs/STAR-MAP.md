# 记忆星图（Memory Atlas）· 0.11.0

写于 2027-01-02。完整只读可视化，入口在 DSH 左侧栏「记忆星图」，主面板打开；不是旧计划归档的回归。

## 它画的是什么

数据只来自 `<DSH_HOME>/heart/` 的心事本，不写回任何文件：

| 层 | 数据源 | 位置 |
|---|---|---|
| 核心星 | `longterm.md` | 圆心 `(0,0)` |
| 自述双星 | `self.md` / `self-with-ta.md` | 内圈上方，成对连线 `twin` |
| 分寸 | `tact.jsonl` 当前生效的规则 | 内圈下方 |
| 约定 | `promises.jsonl`（含 later updates 后的状态） | 半径 0.325 轨道；`active`/`done`/`dropped` 三色 |
| 小结 | `summaries.jsonl`（含 `of` 新理解与 `upTo`） | 半径 0.445 / 0.475 轨道 |
| 复盘 | `review.jsonl` | 半径 0.512 的刻度环 |
| 随手记 | `notes.jsonl`（HeartStore 已过滤 Handoff） | 外圈星云 |
| 个人记忆 | `HeartStore.linkedItems()`（只读外部个人层） | 靠近核心的小方星 |

随手记星座：有 `session` 的按会话聚组；没有 `session` 的旧笔记按 ISO 周归组（`无会话 · 2026-W53`）。组内按 id/时间相邻连 `thread` 线。边只有四种，都来自真实字段：

- `thread`：同组相邻随手记
- `covers`：顶层小结 `upTo` 指向真实存在的那条随手记
- `extends`：新理解 `of` 指向旧小结
- `twin`：两份自述同时存在

指向不存在节点的边一律丢弃；空文件/坏行不会生成假星。

## 接口

| 路由 | 方法 | 说明 |
|---|---|---|
| `/dsh-pipem/star-map` | GET / HEAD | 轻量快照：`version`、`stats`、`range`、`nodes`（无全文，`preview` ≤ 180 字）、`edges`、ETag |
| `/dsh-pipem/star-map/node?id=note:123` | GET / HEAD | 全文详情 `node.text` + `related`（最多 12 个直接邻居） |

两条都 `auth: 'required'`，且 handler 只放行 `peer.principal.kind === 'owner'`；非 owner → 403。快照 `If-None-Match` 命中回 304 无 body；GET/HEAD 以外 405；未知 id 404。

数据层在 `lib/star-map.js`：`StarMapSource` 每次请求先比 8 个心事本文件（加 linked 文件）的 `size + mtimeMs` 指纹，没变直接复用对象和 ETag，变了才重建。首次构建真实数据（约 1330 节点、1180 边）约 68ms；缓存命中约 1ms。布局是确定性的：同一 id 永远在同一坐标，不依赖随机数或系统时间。

## 浏览器渲染（零依赖 Canvas 2D）

- 排序/布局在 host 数据层算好；前端只把快照绘出来，不跑物理仿真。
- 深空渐变、星云、远星只在 resize 时画进离屏背景 canvas；光晕按颜色预渲染成 64×64 sprite（`drawImage`），不在每帧 new gradient。
- 每帧最多一帧绘制；`requestAnimationFrame` 仅在「动效开 + 页面可见 + 画布在视口内 + 组件未卸载」时运行。隐藏标签页、滚出视口、关闭动效、卸载都会停；卸载同时移除全部 canvas/document 监听并断开 ResizeObserver / IntersectionObserver。
- 相机指数缓动（目标趋近），滚轮以指针为锚缩放，拖动平移，双击 / ◎ 复位，选中列表项会平滑聚焦。
- 动效：启动 620ms 淡入、浮尘、少量高权重星微弱闪烁、长期笔记核心呼吸环与旋转虚线、选中呼吸准星；密度高的随手记点降低亮度/光晕，不让星群糊成白球。
- 动效开关在工具栏；默认同时尊重 `prefers-reduced-motion: reduce`（默认关动效且不启动 rAF）。
- 可交互语义：悬停 tooltip、点击看全文、搜索标题+预览、按种类筛选、右侧记录栏（键盘可点最近/搜索结果/图例）。窄屏右侧变成可收起浮层。

## 本地实测（2027-01-02，headless Edge + 真实 React UMD 加载真实 client.js + 真实快照）

- 真实心事本快照：**1328 节点 / 1184 边**（随手记 1170、小结 59、约定 23、复盘 70、分寸 3、自述 2、长期笔记 1；当时数据）
- 首帧有内容、无 console 错误；悬停核心星 tooltip 正常；点击核心 → 详情「长期笔记」；缩放/拖动/复位后画布仍有内容。
- 动效开关切到「动效 关」正常；模拟 `prefers-reduced-motion: reduce` 后默认就是关，画布仍渲染。
- rAF 帧间隔采样 90 帧：**平均 16.67ms，p95 16.8ms，max 16.8ms**（60fps）。
- 点击最近记录 → 详情显示全文；搜索「约定」或「第二条」计数正确；单个筛选只剩对应种类。
- 注意：以上是离线预览（真实 client.js/React UMD/真实数据，不是运行中的 DSH 宿主页面）；要让当前 DSH 显示新面板需要重启/重载后从左侧栏打开。

## 测试

- `tests/verify-star-map.mjs`（9 组 50 项）：数据映射、四类边、确定性/边界、详情/预览裁剪、缓存/ETag、空与坏输入、1500 条随手记压力（实测构建+公开快照约 25ms，预算 1500ms）、宿主集成静态检查。
- `tests/verify-star-client.mjs`（4 组 25 项）：`__star` 导出、三种基址的 routeUrl、样式/监听/减少动效、假 canvas 上真实渲染器建帧/筛选/搜索/选中/聚焦/缩放、rAF 启停、页面隐藏/恢复、销毁清理与幂等。
- `tests/verify-star-route.mjs`（5 组 19 项）：真实 `installStarMapRoutes` handler、auth、owner 403（含无 peer）、HEAD/304/405/404、dispose 注销、缺 webServer 降级。
- `tests/verify-heart-presets.mjs`（4 组 16 项）：dsh-heart 0.4.0 隐私学习——`skipPresets` 默认/自定义、worker/router 与子智能体不挂、投影优先、预设切换事件接线。

## 上游学习（2027-01-02）

- `dsh-ops` v0.5.14（T-Auto/dsh-ops）：2026-12-31 → 2027-01-01 的更新强调复用 worker/缓存、设置与发布稳定性；v0.5.12 起只支持 DSH 0.4+，v0.5.13 恢复宿主模块实例锚定，v0.5.14 修了设置引用序列化、并发锁、打包 JS 校验等。吸收：星图宿主缓存（文件指纹）、客户端 abort/response.ok/Content-Type 校验、发布前 pack 校验。
- `dsh-heart` 0.4.0（EinsAI/dsh-heart，npm 2026-12-18）：GitHub 仓库停在 0.3.1 左右，npm 0.4.0 多出 `skipPresets`、投影/预设切换、工具表探测失败保守处理、仅 rpcId 验证的本地身份缓存。吸收：pipem 新增 `skipPresets`（默认 `dsh-superagent-worker` / `dsh-superagent-router`），`agent-preset/selected` 时重判挂/卸；见 `verify-heart-presets.mjs`。
- `dsh-gitbash-shell` v0.63.1（KannaKuron/dsh-gitbash-shell，2026-12-31）：v0.62.0 精简掉路径方言层，v0.63.0 适配 DSH `0.4.1-alpha.1`，v0.63.1 修 Windows 真实宿主预览测试。吸收：`engines.dsh` 与 dsh-home-paths/dsh-tools peer 加入 `^0.4.1-alpha.1`（之前范围不含该运行时）；bash 核心未再搬代码（pipem 已稳定，保持小改动）。
- `dsh-scar`：只找到本地 0.1.0 源码副本，npm 无此包、GitHub 未搜到同名公开上游；无新版本可学。
- `/find-skills`：技能库搜了 memory visualization / star map / data visualization / canvas animation / WebGL particles；安装 `iart-ai/webgl-animation-skills@particle-system`（skills.sh 约 5.1K 安装）到 `E:\DSH\home\skills\particle-system`。采用其预渲染 sprite、固定/限幅 dt、确定性种子、空间网格思路；1000 量级用 Canvas 2D 而不是 Three.js（更省依赖和启动）。
