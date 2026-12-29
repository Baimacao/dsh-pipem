# DSH 里到底有几套任务系统

写于 2026-12-07。触发问题：「dsh 现在有两套任务系统（其中一套是子代理的？）」。

> **2026-12-14 补（DSH 0.3.0-rc.2）：本页的结论只到 0.3.0 之前。**
> 0.3.0 带来了官方 `@deepseek-ai/dsh-timeline`（`timeline_tree` / `timeline_tasks` / `timeline_pull` / `timeline_read` / `timeline_reply`）：
> 会话级任务树 + 权重进度 + 优先级 + 定时报告 + 讨论 + 分叉继承，默认 `allowTodo=false` 会屏蔽 `todo_write`。
> 它没有依赖/耦合边（`plan_link` 那类功能它没有），也不碰 `plan_*` 与 goal。
> **决定：pipem 的 `plan_*` 默认关、不再注册工具，规划统一走 Timeline；旧 `plans/*.json` 与只读面板保留为归档。**
> 下面的三套→四套对比、冲突清单与"为什么不能合并"是 0.3.0 之前的第一手实测，保留不改。
> **2026-12-29 再补（0.10.0，DSH 0.4.0-rc.1）：旧计划面板（计划归档 / 归档总览）、右侧栏标签与两条只读路由已全部移除；`plans/*.json` 文件不删；`plan_*` 工具仍是默认关的显式兼容项，规划统一走 Timeline。**

答案：**三套，而且没有一套是"子代理专用的"。**

| # | 名字 | 数据在哪 | 谁提供 | 生命周期 |
|---|---|---|---|---|
| 1 | `todo_write` | 会话事件 `todo/write` | `@deepseek-ai/dsh-tool-todo` | **每轮开头清空** |
| 2 | goal（`create_goal` / `get_goal` / `update_goal`） | `ctx.goals`，同会话持久 | `@deepseek-ai/dsh-tool-goal` + `dsh-goal` | 跨轮，自动续跑 |
| 3 | `plan_*` | `<DSH_HOME>/heart/plans/<会话id>.json` | **本插件** dsh-pipem | 跨会话持久 |

另有 `@deepseek-ai/dsh-agent-team` 的 `task-board` / `task-graph` / `task-view`，
那是**多智能体协作的任务板**，跟这三套不是同一层，没装就没影响。

---

## 一、三套各自是什么

### 1. 原生 todo（`todo_write`）

读源码 `dsh-tool-todo/lib/index.js` 确认的行为：

- **整体替换**。参数是 `todos: [...]`，每次调用替换全部。没有"改一条"。
- **每轮开头清空**。projection 里写着 `if (event.type === "turn/start") return null`。
  也就是说这一轮结束、下一轮开始，列表就空了。
- **三档状态**：`pending` / `in_progress` / `completed`。
- **校验**：内容去空格后不能为空、不能重复、`in_progress` 数量受
  `allowParallelInProgress` 限制（本机默认 `true`，即允许多个）。
- 只有三档，没有 `blocked`。

定位：**一次回合内的临时清单**。它设计给"这一轮要做哪几步"，
不设计给"这个项目做到哪了"。

### 2. 原生 goal（`create_goal` / `update_goal`）

读 `dsh-tool-goal/lib/index.js` 确认：

- 存在 `ctx.goals` 里，**同会话持久**，带 `roundsStarted` / `maxGoalRounds`。
- 有 `goal-round-driver`，会**自动续跑轮次**，直到完成、被挡、或达到轮数上限。
- **硬权限约束**：`create` / `edit` / `complete` 都走 `requireDirectHuman(ctx, execution)`。
  要么是人类直接回合（`user/message` 且 `source.kind === "user"`），
  要么是精确匹配当前 goal 的那一轮。**子代理永远不满足**（`origin === "subagent"` 直接 false）。
- `complete` / `blocked` 之后会注入一段收尾指令，要求写总结而不是直接断掉。

定位：**自动推进的长任务**。它不是给人看的清单，是驱动循环的锚点。

### 3. `plan_*`（本插件）

- 四层：目标 → 阶段 → 任务 → 待办。
- 存文件，**跨会话、跨重启都在**。
- 状态四档，比原生多一个 `blocked`。
- 视觉上是逆卡巴拉树，右侧栏一个面板。

定位：**给人看的进度面板 + 跨会话的项目记忆**。

---

## 二、冲突清单

不是猜的，是实测出来的。

### 冲突 1：`plan_*` 会覆盖手写的原生待办（已实测）

`plan-tools.js` 里每次调用都执行 `syncTodos()`，往 `session.append('todo/write')`
写一份**完整快照**。而原生 todo 是整体替换。

实测过程：

```
todo_write({todos:[审计原生任务系统 / 比对冲突面 / 确认合并方案]})
  → "Updated todo list: 2 pending, 1 in progress, 0 completed."

plan_goal("审计 DSH 三套任务系统…")
  → "已同步 29 条到 DSH 待办"
```

手写的 3 条**没了**，被 29 条 plan 映射顶掉。

判据：只要 `plan_*` 用过一次，原生 todo 里就只剩 plan 的映射。

### 冲突 2：映射会因「重名」被宿主拒绝（已实测）

`toDshTodos()` 用 `阶段 / 任务 / 待办` 拼 content 当唯一标识。
但原生 todo 校验 `duplicate content`，而两个阶段同名是完全正常的
（比如两个阶段都叫「修 bug」）。

实测：

```
两个同名阶段 → 内容都是 "同名"
  → 抛错: duplicate content "同名"
```

`syncTodos` 会 `catch` 掉这个异常，只返回 `{ok:false}`，
工具输出里显示「（DSH 待办没同步上：…）」。
**plan 本身写进去了，所以用户看到的计划是对的，只有原生待办静默没更新。**

### 冲突 3：任务级 `in_progress` 丢失（已实测）

映射只处理「阶段」和「待办」两层，任务层被跳过：

```
任务B 状态 in_progress
  → 映射出 [pending] 阶段二 / 任务B / 待办3
```

任务正在进行中，映射里显示 pending。原生面板上看不出来。

### 冲突 4：生命周期对不上

| | 原生 todo | plan |
|---|---|---|
| 跨轮 | 清空 | 保留 |
| 跨会话 | 不存在 | 保留 |

所以会出现：这一轮 plan 同步了 29 条，下一轮原生 todo 自动清空，
plan 面板还是 29 条。**两个地方显示的不是同一件事**，
但用户会以为它们在说同一件事。

### 冲突 5：goal 只能单向读

`plan_goal` 里已经写明：goal 的 create/edit 要人类直接回合，
插件替用户建 goal 会 reject。所以现在的做法是**只读**
（`readHostGoalState`），不双向同步。

这不是 bug，是权限边界。但它意味着：**plan 的目标和 goal 的目标可能不一致**，
而两者都叫「目标」。

---

## 三、可以学的地方

原生 todo 有两处比我的 plan 做得好：

1. **校验前置且明确**。空内容、重复内容、`in_progress` 数量，
   全在 schema 边界抛错，错误信息说清是哪一条。
   我的 `checkText` 有长度限制，但没有重复检查——
   这也是冲突 2 的根因。

2. **整体替换比增量改更不容易不一致**。
   我的 `plan_status` 是增量改（改一个 id 的状态），
   好处是省事，坏处是状态散在多处、容易和明细对不上。
   原生 todo 每次给全量，天然一致。

原生 goal 有一处值得抄：

3. **`complete` 之后注入收尾指令**（`renderWrapupContext`）。
   它要求模型「state the outcome, summarize what was done and how it was verified,
   and point to the concrete results」，而且明确说
   「Report only what earlier rounds and tool results in this session actually establish」。
   这跟我账本里那条「报完成前先绑证据」是同一个意思，但它写在了系统层。

---

## 四、能不能合并

**不能合并成一套，但应该划清边界。**

理由：

- 原生 todo 的「每轮清空」是**设计意图**，不是缺陷。它服务的是
  「这一轮我打算做哪几步」。把它改成持久化，会破坏它自己的定位。
- 原生 goal 的「自动续跑」也是设计意图，它要驱动轮次。
  我的 plan 不驱动任何东西，只是一块面板。
- `plan_*` 的价值恰恰在**跨会话**：换了会话、重启了，树还在。
  这三者服务的时间尺度不同。

### 建议的分工（按时间尺度）

| 时间尺度 | 用什么 | 为什么 |
|---|---|---|
| 这一轮几步 | `todo_write` | 它天生就是干这个的，会自动清空 |
| 这个目标要自动跑完 | `create_goal` | 有轮次驱动，能自己往下走 |
| 这个项目做到哪了 | `plan_*` | 跨会话持久，有树形面板 |

**同一件事不要同时用两套。** 现在的 AGENTS.md 第 2 节写的是
「PLAN WITH `plan_*`, NOT IN YOUR HEAD」，没提原生 todo 和 goal，
这是对的——但也没说清三者关系，所以我在真需要临时清单时还是会犹豫。

### 具体要改的三件事 —— 都改完了（2026-12-07）

1. **冲突 2 已修**：`toDshTodos` 现在保证 content 唯一。
   重名的第二次出现补序号：`修 bug` / `修 bug (2)`。
   第一次保持原名，不打扰正常情况。

2. **冲突 3 已修，但修法跟原计划不同。**
   原计划是「把任务级 in_progress 映射出来」，真做下去发现那样会
   让「阶段 / 任务 / 待办」三层同时报 in_progress，一条工作被数三次。
   所以改成：**只有最底层可执行的待办能报 in_progress**，
   阶段和任务都是目录，只表达「这组做完没有」（completed / pending）。

   配套还修了一个原先没发现的毛病：阶段标 done 但明细没勾时，
   旧代码回落到 `statusMap[ph.status]`，于是报 completed——
   跟它下面 pending 的待办自相矛盾。现在明细说了算，标签不算。

3. **冲突 1 已加开关**：新增 `planSyncToTodo`，**默认关**。
   关着的时候 `syncTodos` 直接返回 `{ok:true, skipped:true}`，一次都不碰 session。

   为什么默认关而不是默认开：覆盖是静默的。开着的时候，
   用一次 `plan_goal` 就会把用户手写的原生待办整批顶掉，
   而界面上看不出发生过这件事。

### 验证

新增两个套件，都进了 `npm test`：

- `verify-todo-mapping.mjs`（10 项）：重名、in_progress 只数一次、
  目录不撒谎、全做完报 completed、空/脏数据不炸、
  以及「任意合法 plan 的映射都能过宿主校验」这条整体验收。
- `verify-sync-switch.mjs`（8 项）：三态 append 次数、
  打开时 payload 形状能被宿主接受、关掉时连续调两个工具都不碰 session。

反向对照做过三轮，都变红：
- 去掉 `unique()` → 「content 仍有重复」
- 让待办层回到「未勾就 pending」→ 「in_progress 重复计数：0 条」
- 去掉开关判断 → 「默认 → append 1 次，应为 0」

### 踩到的坑（记下来免得重犯）

第一版 `verify-sync-switch` 判的是**返回值文本**（"已同步 0 条"）。
但 `skipped` 和「空计划」的输出完全一样，于是「默认关」那条断言
永远通过，反向对照也测不出来。改成数 `append` 调用次数才有区分度。

同一轮还有个更基础的错：假 store 里写的是 `goal()`，
而 `plan_goal` 实际调 `setGoal()`。异常在到达 `syncTodos` 之前就抛了，
被 `textOut` 的 catch 吞成一句文本，测试照样绿。

### 不建议做的

- **不要试图把 plan 塞进 goal**。权限上做不到（`requireDirectHuman`），
  而且 goal 是驱动循环的，塞进去会触发自动续跑，等于让面板去驱动会话。
- **不要让 plan 去读原生 todo 做反向同步**。原生 todo 每轮清空，
  反向同步等于把 plan 也清掉。

---

## 五、让三套互相认识（2026-12-08）

不合并数据，但让它们在同一个视图里互相交代。

`plan_view` 现在末尾会附一段：

```
── 三套任务系统的当前状态 ──
- plan：3 个阶段 / 12 条待办（跨会话持久）
- 原生待办：0 条（它每轮开头会自动清空，这是设计如此）
- goal：active，第 2/5 轮（自动续跑）
```

要点：

- **原生待办为空时要解释原因**，不能让用户以为坏了。
  所以那句「它每轮开头会自动清空，这是设计如此」是刻意写的。
- **「确实没有」和「读不到」要分开**：有 session 但没写过 → `count: 0`；
  没有 session → `null`。两者在输出里是不同的句子。
- **目标文字不一致要警告**（plan 的 goal vs 宿主的 goal）。
  这是真的漂移，不警告的话两边会越走越远。

读法（都是只读，不写）：

- 原生待办：`session.snapshotEvents()` 从后往前找最后一次 `todo/write`。
  不用 projection，那是宿主内部注册表，没有公开读法。
- 原生 goal：`ctx.goals.get(agent)`。读不到返回 null，不抛。

## 六、硬链接：改完必须验（2026-12-08 的第二次事故）

DSH 加载的是 `home/profiles/desktop/node_modules/dsh-pipem/lib/*`，
而我改的是 `vendor/dsh-pipem/lib/*`。两者本该是**文件级硬链接**（同 inode）。

但 `write`/`edit` 走「写临时文件 + rename」，**rename 会静默断开硬链接**。

那次的后果：我修好了 vendor 里的 `cfg` bug，测试全绿（测试 import 的是 vendor），
但 profile 还是旧版 → 旧版那行抛 ReferenceError → 整个 inject 回调中断 →
**plan_view / pipem_check / heart_* 全部 unknown tool**。
我以为修好了，其实 DSH 根本没加载到我的修改。

现在有 `tests/verify-hardlinks.mjs` 兜这个：逐文件比 inode，断了就打印修复命令。

修复：

```bash
rm -f <profile>/index.js && ln <vendor>/index.js <profile>/index.js
```

## 七、`cfg` 那行到底错在哪（2026-12-07 的第一次事故）

加 `planSyncToTodo` 开关时写成了 `cfg.planSyncToTodo`，
而全文件只有 `config`，没有 `cfg`。

一行 `ReferenceError` 的后果为什么这么大：它在 `agent.ctx.inject` 的回调里。
回调里任何未捕获异常都会让**整批按会话注册的工具**装不上——
`pipem_*` / `plan_*` / `heart_*` 一起消失，
而挂在插件级的 `bash` 不受影响。

所以表现是：「插件 enabled、bash 能用、但工具表里一个都没有」。
看到 bash 正常就以为插件是好的——**部分能用不等于整体能用**。

插件里原本有一段自检，但它只扫 `agent/pre-step` 一小段、`suspects` 是硬编码的
8 个名字，所以完全没抓到 `cfg`。

现在有 `tests/verify-no-undeclared.mjs`：扫整份 `index.js`，
声明自动提取，可疑列表必须为空。它自带两组校准——
喂真实事故（必须抓到 `cfg`）、喂干净代码（必须零误报）。

## 附：怎么验证这些结论

```bash
# 三套工具各自的实现
# （asar 里，用 node 解出来看）
dsh/node_modules/@deepseek-ai/dsh-tool-todo/lib/index.js
dsh/node_modules/@deepseek-ai/dsh-tool-goal/lib/index.js

# 宿主默认配置
dsh/node_modules/@deepseek-ai/dsh-base/cordis.patch.yml
# → tool-todo: config.allowParallelInProgress: true

# 冲突 2、3 的复现
node -e "…toDshTodos(两个同名阶段)…"   # 抛 duplicate content
node -e "…toDshTodos(任务 in_progress)…" # 映射成 pending
```

冲突 1 的复现最简单：先 `todo_write` 三条，再 `plan_goal`，
回看原生 todo 就只剩 plan 的映射了。
