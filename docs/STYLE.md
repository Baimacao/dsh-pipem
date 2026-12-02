# 视觉基调：借《脑叶公司》的界面语言

写这份是为了让后来的人（包括我自己）不用重新猜一遍色值从哪来、为什么这么选。

## 参考

- 官方界面描述（StyleDex 对 Lobotomy Corporation 的样式分析）：
  「近黑底上的地下设施剖面，每个收容室各自染一种颜色（毒绿、紫、橙、血红），
  上面压着黑黄警示条纹的重型工业边框。」
  https://www.styledex.games/game/lobotomy-corporation-monster-management-simulation
- 配色：从该页收录的官方截图抽样色板里取值。
- 字体：官方用 Gill Sans（付费）。**这里不照搬**——宿主有自己的字体栈，
  硬塞会跟界面其他部分打架。层级靠「等宽 vs 常规」「字号」「字距」制造，
  不靠某个具体字体。

## 色板

强调色固定，不跟主题变（跟着变会失去辨识度）：

| 变量 | 值 | 用途 |
| --- | --- | --- |
| `--pipem-rust` | `#d98218` | 主强调：进度、选中、focus 边框 |
| `--pipem-rust-hi` | `#ef9314` | 亮一档：数值、按钮文字 |
| `--pipem-rust-deep` | `#854025` | 暗一档：按钮边框、半完成格子 |
| `--pipem-toxic` | `#3f9c72` | 完成、果实、走过的连线 |
| `--pipem-toxic-hi` | `#4fc48e` | 翼的描边 |
| `--pipem-blood` | `#c2453a` | 卡住、错误 |
| `--pipem-hazard` | `#b9bd66` | 警示斜纹（只用一小段，不铺满） |

表面 / 文字 / 边框**一律走宿主变量**，这样切主题能跟着变：

| 变量 | 取自 |
| --- | --- |
| `--pipem-void` | `--dsw-alias-bg-base` |
| `--pipem-panel` | `--dsw-alias-bg-layer-1` |
| `--pipem-panel-2` | `--dsw-alias-bg-layer-2` |
| `--pipem-line` | `--dsw-alias-border-l1` |
| `--pipem-line-hot` | `--dsw-alias-border-l2` |
| `--pipem-ink` | `--dsw-alias-label-primary` |
| `--pipem-ink-dim` | `--dsw-alias-label-secondary` |
| `--pipem-ink-faint` | `--dsw-alias-label-tertiary` |

## 一条硬规矩：变量名必须查过再用

2026-12-02 发现代码里 9 处写了 `--dsw-alias-state-error`，宿主真正叫
`--dsw-alias-state-error-primary`。因为每处都带了 `var(--x, #f14c4c)` 回退色，
浏览器解析失败就用回退值——**看起来正常，只是切主题不会变**。
这种错肉眼永远发现不了。

同样的坑还有 `--dsw-alias-bg-elevated`（不存在，应为 `--dsw-alias-bg-layer-2`）。

权威来源是 app.asar 里的 `@deepseek-ai/dsh-client-ui-theme/lib/client.js`，
那里定义全部 138 个 alias 变量。**不要用 `cordis_inspect` 的 Theme 表当唯一依据**
——它只列了一部分，`label-tertiary` 在表里没有但宿主确实有。

`verify-theme-tokens.mjs` 每次跑都会对一遍这张表，并自带「喂坏样本必须变红」
的自证。这条检查存在的意义就是让这类错不可能再活过一次提交。

## 术语

专业词保持拉丁文原样，中文退为副标：

- 十个质点：`MALKUTH` `YESOD` `HOD` `NETZACH` `TIFERET`
  `GEVURAH` `CHESED` `BINAH` `CHOKHMAH` `KETHER`
- `Sephirah`（单数）/ `Sephirah` 的复数在界面上统一缩写为 `SEF`
- `Tree of Life`（生命之树）
- `Facility`（设施，左侧总览的标题）
- 状态：`PENDING` / `ACTIVE` / `BLOCKED` / `DONE`

## 界面语言

- **四角折角**：面板和输入框切左下角（`clip-path`），不用圆角。
- **警示斜纹**：只在分区标题左侧一小段、顶栏下面一条细线，不铺满。
  铺满会变成警告灯，抢掉内容。
- **段式进度**：十格对十质点，不用连续条——能看出「卡在第几个」。
- **等宽字**：所有数字、拉丁标签、会话 id 用等宽，工业单据那种感觉。
- **总览 = 楼层图**：每会话一层，左边楼层号 `F01` 和一条成熟度竖条
  （高度 = 完成率），右边十格质点色带。竖条比数字快——一眼看出谁长到哪。

## 无障碍

- 推杆开关保留原生 `<input type=checkbox>`（透明化），Tab 能聚焦、空格能切。
- 分区标题是 `<button>`，带 `aria-expanded`。
- 所有动画都在 `prefers-reduced-motion: reduce` 下减弱。
- 质点有 `aria-label`，含阶段名、完成数和是否有果实。
