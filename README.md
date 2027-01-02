# dsh-pipem · 哌甲酯

给 DeepSeek Harness 的一颗**会记错的心**。

装上之后，你的智能体会把踩过的坑记成可检索的账本，动手前查、报完成前绑证据；
出错时自动提醒它；同时它还有一颗心——宪章、记忆、和你的相处。

**这不是又一个 memory 插件。** 记忆是"你告诉它什么"，哌甲酯是"它自己犯了什么错"。

---

## 为什么叫哌甲酯

哌甲酯就是利他林。不是让人变聪明，是让注意力能落在该落的地方。
这个插件做的事一样：**不提高模型能力，只是让犯过的错在动手前冒出来。**

原来的名字叫"疤痕"，太吓人。改名了。

---

## 它替代了什么

| 原来的插件 | 现在 |
|---|---|
| `dsh-ops` | bash 工具 + 记账 |
| `dsh-scar` | 记账（改名哌甲酯） |
| `dsh-heart` | 心（宪章 + 心事本，数据不变） |
| `dsh-gitbash-shell` | bash 工具（搬了核心 8 文件 92KB） |

**只保留了核心。** gitbash-shell 那 902KB 里的设置页 UI、sidebar 终端接管、
winget 工具链、预设变体、ops-adopt 全都没搬。

---

## 核心机制

### ① 记账：动手前查，报完成前绑证据

```
pipem_write   记一条：错在哪 / 根因 / 下次怎么判（guard）/ 分类
pipem_check   动手前查这类错，[反复 xN] 的必须重点看
pipem_evidence 报"完成/修好/通过"之前，把结论绑到实际命令和输出
pipem_stats   哪类错最多、哪条 guard 反复出现
```

### ② 出错自动提醒

工具执行失败时，插件往上下文塞一段提示。

**不是拦住它，是让"犯错了"这件事出现在眼前**，而不是等它自己想起来。
按会话、工具、错误指纹去重，十分钟内第二次相似错误会触发复盘。账本和心事本工具不触发自身失败提醒。

**主动复盘与记忆** `activeLearning` 默认开。参考 [LangGraph 的线程记忆与长期记忆分层](https://docs.langchain.com/oss/python/concepts/memory) 和 Hindsight 的工具使用统计，将任务交接、个人偏好、可执行判据分开处理，不引入新依赖或外部记忆服务。

- 本人私聊的明确偏好、约定和纠正触发查重或记错提醒。同工具恢复成功只提示核实，不直接当成已修复。至少六次有效操作后 Timeline 报完成时提示小结。
- 对偏好和教训，三次其他成功操作后仍未见对应写入，最多补一次提醒。新用户输入或十分钟超时取消旧追问。敏感词、明确拒绝记录时暂停自动提示及失败草稿，不替代手动工具权限。
- `pipem_stats` 分列本会话提醒、补提醒和成功调用次数，重载清零。提醒不代表模型真的写入；成功调用也不代表内容一定有价值。
- `autoLog` 只追加工具名与错误类别或退出码，不存原始参数、输出。`memory=off` 不加载心事本工具和私人摘要；`digest` 只读摘要。`ledgerTool` 与个人记忆开关独立。

提示里那条"顺带给的 guard"是**按错误类型挑的**，不是随手取最新一条：
先把错误归类（引号未闭合 / 路径不存在 / 权限 / 语法 / 超时 / 网络 / 内存 /
类型错 / Git Bash / PowerShell），再用类型去找对应主题的 guard。
账本里没有对得上的就**只给处理顺序、不给 guard**——给错的判据比不给更糟。

### ③ 上下文压缩：到点了就停手、写交接、压完之后接着做

这条是给"长会话"准备的。四个步骤：

1. **到阈值（默认 78%）停手一次**，提醒把当前状态写进**本会话自己的交接**
   （正在做什么 / 下一步 / 走过的死路 / 谈定的结论 / 这次的坑）。
   交接按会话隔离：写到 `<DSH_HOME>/heart/handoffs/<会话id>.md`，或者用 `heart_note`
   写一条以 `# Handoff` 开头的随手记（`notes.jsonl` 里带 session 字段，同样只算本会话的）。
   旧的全局 `<DSH_HOME>/heart/handoff.md` 不再被任何会话读回——以前所有会话共写共读它，
   导致压缩后读到别的会话的交接。
2. 检查本次提醒后写入的交接。常驻摘要、普通召回和模型评分跳过交接。
3. 继续保留用户输入，请求宿主按压力策略压缩；不伪造空闲维护任务，不保证立即压缩。服务未就绪或无须压缩时冷却一分钟；等待五分钟仍未压缩则复位并暂缓提醒。
4. 观察到压缩后复位循环并补回当前会话内容。完整心事本模式下，常驻摘要至多每五分钟存档一次。

压缩之后自动把**交接、长期笔记、最近小结、未兑现的约定**补回上下文——
这四样是压缩最容易丢的东西。预算先按权重给每块保底（交接 45% / 长期 30% / 小结 15% / 约定 10%），
余量按优先级（交接最先）补给还没装满的块；装得下的块一个字不截，装不下的才在换行或句末截断并留可见标记
（交接的标记写明全文在哪个文件或哪条随手记）。结尾说明永远不会被切掉。

**为什么不做"快满了"的中间提醒**：那种提醒每几分钟复发一次，看多了就变成噪音。
只保留真正到点的那一次。

### ④ 一颗心

9 个 `heart_*` 工具：心事本、约定本、分寸、复盘、自述、认人。
如果之前装过 dsh-heart，**数据不用迁移**——路径完全一样，都是 `<DSH_HOME>/heart/`。

### ⑤ 记忆星图（0.11.0）

侧栏点「记忆星图」打开一整张只读星图（不改任何笔记，不写文件）：

- **核心星** = 长期笔记；**内圈信标** = 自述、分寸、约定、小结、复盘；**外圈星云** = 随手记。随手记按会话聚成星座，没有会话的旧笔记按 ISO 周归组，同一星座按时间连成线。
- 连线只来自真实关系：同会话相邻笔记（thread）、小结 `upTo` 覆盖到的那条笔记（covers）、新理解的 `of`（extends）、自述双星（twin）。不编造关系边。
- 交互：悬停看摘要、点击看全文（详情按需取）、搜索标题/片段、按类型筛选、拖动平移、滚轮缩放、双击/◎复位、刷新（带 ETag，未变返回 304）、动效开关。
- **性能**：数据层首次构建约 70ms（1300+ 节点），之后按 mtime+size 指纹命中缓存约 1ms；浏览器用 Canvas 2D：深空背景离屏缓存、光晕预渲染 sprite、每帧只画一次、节流，实测 1170 条随手记 + 其它约 1330 节点/60fps（headless Edge 平均 16.67ms、p95 16.8ms）。页面隐藏、画布离出视口、关闭动效或组件卸载时自动停 rAF；尊重 `prefers-reduced-motion`。
- **私有数据**：`/dsh-pipem/star-map` 与 `/dsh-pipem/star-map/node` 只读、`auth: 'required'` 且只放行 `owner`；列表快照不带全文，仅 180 字预览，全文点击时单独取。
- 隐私学习自 dsh-heart 0.4.0：别的插件用 `dsh-superagent-worker` / `dsh-superagent-router` 等预设开的干活会话默认不挂心事本（`skipPresets` 可配置，默认跳过这两个；会话切换预设时会重新判断）。

设计、接口与性能实测见 [docs/STAR-MAP.md](docs/STAR-MAP.md)；上游审阅记录也在其中。

### ⑥ 复读检测

长上下文下模型会陷进"我要做 X"的空转，而且回合看起来还是成功的。
检查最近完成的助手可见文本，检测到重复就往上下文塞一条提醒——**不折叠历史**，只是让它自己看见。

### ⑦ 旧任务计划（已退役，默认关）

> **2026-12-14 起默认关闭；2026-12-29（0.10.0）起旧计划归档界面也移除了。**
> DSH 0.3.0 自带的官方 Timeline
> （`@deepseek-ai/dsh-timeline`：`timeline_tree` / `timeline_tasks` / `timeline_pull` / `timeline_read` / `timeline_reply`，
> 任务树、权重进度、优先级、定时报告、讨论、分叉继承）接管了规划；它启用时还会屏蔽 `todo_write`。
> pipem 的 `plan_*` 是同类东西的第二套实现，默认不再注册工具，规划统一走 Timeline。
> 侧栏的「计划归档 / 归档总览」面板、右侧栏标签和两条只读数据路由已经删除；
> 磁盘上已有的 `plans/*.json` 不删，只是不再有界面展示。
> 要用回旧工具，把 `planTool` 显式设为 `true`（只注册工具，没有面板）。

```
plan_view    看整棵树：目标、阶段、任务、待办、完成率
plan_goal    设目标（树的顶端）
plan_phase   加阶段
plan_task    在阶段下加任务
plan_todo    在任务下加待办
plan_status  改状态（阶段/任务/待办任一层）
plan_link    连耦合关系：谁挡着谁（成环会被拒绝）
```

七个旧工具仍在 `lib/plan-tools.js`，数据在 `<DSH_HOME>/heart/plans/<会话id>.json`，
每个会话一份。同一台机器上几个会话各记各的计划，互不覆盖。
默认关，只有兼容旧会话时显式打开。`planSyncToTodo` 仍默认关：开着时用 plan
会静默顶掉手写的原生待办；Timeline 启用时本身就会屏蔽 `todo_write`。

DSH 里其它任务系统（官方 Timeline、原生 `todo_write` 和 `create_goal`）的分工、
冲突、为什么不能合并，写在 [docs/TASK-SYSTEMS.md](docs/TASK-SYSTEMS.md)。

---

## 安装

```bash
dsh plugin --profile <你的profile> add dsh-pipem
```

**兼容声明**：`package.json` 的 `engines.dsh` 与对应 peerDependencies 为
`^0.3.0-rc.1 || ^0.4.0-rc.1 || ^0.4.1-alpha.1`（本机运行时 0.4.1-alpha.1），Node `>=22`。
0.10.0 起旧计划归档面板、右侧栏标签与两条只读数据路由已移除。

**一个插件全包**：bash 工具、记账、心。不需要额外装 dsh-gitbash-shell / dsh-heart / dsh-scar / dsh-ops。

> DSH 正在运行时也能装，会热加载。关键是 `DSH_HOME` 要对，否则会报
> "fully quit it before running"——**那句话是误导**，它只是找不到 profile。
> 详见 [AGENTS.md](./AGENTS.md) 里的调用方式。

### 需要先装 Git，PowerShell 7 可选

**bash 工具由本插件提供，但它需要系统里真有 Git for Windows**（不打包，因为 380MB）。

装好后工具表里默认有 15 个：5 个 `pipem_*` + 9 个 `heart_*` + `bash`。旧的 7 个 `plan_*` 默认不再注册（由官方 Timeline 接管）；只有把 `planTool` 显式设为 `true` 才会回来。

缺 Git 就让你的 AI 自己装：

> 读 `node_modules/dsh-pipem/SETUP.md`，按里面的步骤装 Git 和 PowerShell 7。

那份文档是实测的，坑都写进去了：镜像地址、静默安装参数、
为什么 PowerShell 的镜像路径规则和 Git 不一样、为什么改了 PATH 还要重启。

---

## 第一次用

自动播种 7 条预置（标 `[预置]`）。这些是从真实事故里提炼的：

- **shell**：PowerShell 引号冲突、MSYS 路径改写、缺依赖不许静默换后端
- **code**：批量并发、长输出先过滤
- **plugin**：装改卸前先读 description、改配置先备份 patch

`[预置]` 标记消失 = 你真犯过那条。一眼看出哪些是纸面规矩、哪些是血的教训。

---

## 数据在哪

```
<DSH_HOME>/heart/
  pipem.jsonl     哌甲酯账本（只追加，你可以直接打开看）
  notes.jsonl     心事本（如果装过 dsh-heart，就是原来那份）
  summaries.jsonl 小结
  longterm.md     长期笔记
  ...
```

**全部是纯文本，没有数据库，没有网络请求。**

---

## 设置

插件提供 35 项 Config。其中 28 项在设置面板里（DSH 设置 → 哌甲酯），分六组：

| 组 | 项 |
|---|---|
| 基本 | `enabled` 总开关 |
| Bash | `bashTool` / `bashPath` / `bashTimeoutMs` / `bashMaxTimeoutMs` |
| 记账 | `ledgerTool` / `autoRemind` / `activeLearning` / `autoLog` / `autoCheck` / `autoCheckEvery` / `haltAtRatio` |
| 压缩 | `compactionGuard` / `resumeChars` / `autoCompactAtHalt` |
| 提醒 | `reviewHours` / `repetitionGuard` / `recentSummaries` / `llmAlpha` |
| 心 | `heart` / `name` / `callUser` / `userGender` / `ta` / `memory` / `digestChars` / `timeZone` / `repetitionOptions` |

几个值得单独说的：

- `haltAtRatio`（默认 0.78）：到多少停手。`0` = 不停手。
- `autoCompactAtHalt`（默认开）：是否请求宿主压力压缩。关闭不影响宿主自身的压缩策略。
- `reviewHours`（默认 20）：多久没复盘提醒一次。`0` = 不提醒。
  提醒文案里写的是**真实间隔**，不是这个阈值。
- `repetitionGuard` 仅控制复读提醒。
- 没在面板里的 7 项走配置文件：`warnAtRatio`（已废弃，2026-11-24 起不再使用，默认 0，只为老配置保留）、
  `reservedCompletionTokens`、`headroomTokens`、`officialThresholdRatio`（仅兼容旧配置，实际压缩由宿主决定）；
  `planTool`、`planSyncToTodo` 是旧计划工具开关，默认关；`skipPresets` 是默认跳过的干活预设列表（见上）。

---

## 测试

```bash
npm test               # 运行登记的测试套件
npm run test:metrics   # 只跑四项度量的数据层校验
```

跑完会打印每个套件的通过数和最后一行结论，末尾再报「最后一个套件是什么 → 结论」。
不说数量的「全绿」不算证据。

两个约定：

- **反向对照**。每个关键断言写完都要把实现改坏一次，确认它会变红。
  不会变红的断言等于没写。（`verify-metrics` 的注释里
  记着当时做了哪几轮对照。）
- **能用几何算的不用眼睛看**。布局类问题（留白是否对称、标签是否重叠、
  树是否填满容器）全部用纯计算断言，不截图。截图会被别的窗口挡、
  被浏览器缓存糊、被媒体播放器覆盖——这件事上浪费过四轮。

## 这个插件不做什么

- **不联网**。所有数据在本地，没有遥测。
- **不提高模型能力**。它只是让已有的判断力用在对的地方。
- **不强制**。所有工具你都可以不调，自动提醒也可以忽略——但你会发现忽略的代价。
- **不改宿主代码**。只用 DSH 开放的扩展接口。

---

## 给智能体看的那份

如果你是想让智能体自己接进规矩的，读 [AGENTS.md](./AGENTS.md)。
里面有「装完该往自己的全局指令里加什么」，按重要性排好了。

---

## License

MIT
