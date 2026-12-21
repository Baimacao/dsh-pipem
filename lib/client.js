/**
 * dsh-pipem — 浏览器端设置卡片。
 *
 * 一个任务：设置 → 插件 → dsh-pipem 配置页，把 Config schema 的字段渲染成表单。
 *
 * 手写 bundle 规则（没有构建步骤）：
 *   - 一次 window.__ModuleLoader__.load({...})，id = 包名
 *   - 只 require react 和 @deepseek-ai/dsh-client-ui-primitives
 *   - 用 React.createElement，不写 JSX
 *   - dsh.client.inject 里列出的包会先加载
 */
window.__ModuleLoader__.load({
  id: 'dsh-pipem',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    var React = require('react')
    var E = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef

    var TAG = '[pipem/client]'
    var NS = 'dshPipem'
    var ROW_NAMESPACE = 'dsh-pipem'

    // ── 文案 ──────────────────────────────────────────────
    var zh = {
      'title': '哌甲酯',
      'desc': '记账 + 一颗心 + bash。改完即时生效，不用重启。',
      'group.basic': '基本',
      'group.bash': 'Bash',
      'group.ledger': '记账',
      'group.heart': '心',
      'group.compact': '压缩',
      'group.notice': '提醒',
      'enabled': '启用插件',
      'enabled.hint': '关掉后 bash、账本、心全部不加载。',
      'bashTool': '提供 bash 工具',
      'bashTool.hint': '关掉后需要另装 shell 插件才有命令可用。',
      'bashPath': 'bash.exe 路径',
      'bashPath.hint': '留空自动探测（默认安装位置 + PATH）。',
      'ledgerTool': '记账工具',
      'ledgerTool.hint': 'pipem_write / check / evidence / stats 四个工具。',
      'bashTimeoutMs': '命令转后台的时限',
      'bashTimeoutMs.hint': '前台等待 1000–600000 毫秒，默认 60000。支持后台任务时超时转后台。',
      'bashMaxTimeoutMs': '命令硬上限',
      'bashMaxTimeoutMs.hint': '毫秒。超过就杀掉，默认 600000（10 分钟）。',
      'activeLearning': '主动复盘与记忆',
      'activeLearning.hint': '遇到纠正、明确偏好、重复失败和重试成功时提醒查重、记录；不自动编写结论。',
      'autoLog': '失败自动记账',
      'autoLog.hint': '工具失败时自动记一条草稿，不用我主动调 pipem_write。',
      'autoCheck': '周期性注入 guard',
      'autoCheck.hint': '把违反过 2 次以上的 guard 定时塞进上下文。长对话时靠这个兜底。',
      'autoCheckEvery': '每多少步注入',
      'autoCheckEvery.hint': '默认 25 步，约等于 8-12 轮对话。0 = 不注入。',
      'warnAtRatio': '提醒阈值',
      'warnAtRatio.hint': '上下文用到这个比例时提醒「快满了」。0-1，默认 0.75。',
      'haltAtRatio': '强制停手阈值',
      'haltAtRatio.hint': '上下文用到这个比例时强制停手，先写交接提示词再做别的。必须大于提醒阈值，默认 0.78。',
      'autoRemind': '出错自动提醒',
      'autoRemind.hint': '工具失败时自动把相关的教训塞进上下文。',
      'heart': '带一颗心',
      'heart.hint': '宪章 + 心事本 + 9 个 heart_* 工具。关掉就是纯工具插件。',
      'name': '她叫什么',
      'name.hint': '留空 = 第一次聊天时问。',
      'callUser': '她怎么叫你',
      'callUser.hint': '留空 = 用你自己报的名字。',
      'memory': '记忆模式',
      'memory.hint': 'heart=完整心事本；digest=只注入摘要；off=不记忆。',
      'digestChars': '摘要字符上限',
      'digestChars.hint': '常驻上下文塞多少字的摘要。',
      'timeZone': '时区',
      'timeZone.hint': 'IANA 名字，如 Asia/Shanghai。留空 = 本机时区。',
      'userGender': 'ta 的性别',
      'userGender.hint': '决定宪章里用「他」还是「她」。',
      'ta': '哪些账号是你',
      'ta.hint': '逗号分隔：qq:<id> / bili:<uid> / session:<会话id>。本机界面不用填，接 IM 时才用。',
      'repetitionOptions': '复读检测参数',
      'repetitionOptions.hint': 'JSON，留空用内置默认（minChars 400 / minRepeats 25 / maxUnit 80）。',
      'compactionGuard': '压缩感知',
      'compactionGuard.hint': '压缩前存档、压缩后把长期笔记/最近小结/未兑现约定/交接补回上下文。',
      'resumeChars': '压缩后补回的字数上限',
      'resumeChars.hint': '默认 2500。交接/长期笔记/最近小结/未兑现约定四块按权重保底，余量先给交接；装不下才在边界处截并留标记。',
      'autoCompactAtHalt': '停手后自动压缩',
      'autoCompactAtHalt.hint': '写完交接后请求宿主按压力策略压缩，未到阈值继续当前任务。',
      'reviewHours': '多久没复盘就提醒',
      'reviewHours.hint': '小时。0 = 不提醒。提醒文案里写的是真实间隔，不是这个阈值。',
      'repetitionGuard': '复读检测',
      'repetitionGuard.hint': '只检查上一条已完成的助手可见文本，不影响交接和主动记录。',
      'recentSummaries': '摘要里带几条最近小结',
      'recentSummaries.hint': '默认 3。',
      'llmAlpha': '用模型给记忆打分',
      'llmAlpha.hint': '默认关，后台对普通笔记分批调用模型评分。',
      'save': '保存',
      'saving': '保存中…',
      'saved': '已保存',
      'failed': '保存失败',
      'off': '关',
      'on': '开',
    }
    var en = {
      'title': 'Pipem',
      'desc': 'Ledger + a heart + bash. Changes apply immediately.',
      'group.basic': 'Basic',
      'group.bash': 'Bash',
      'group.ledger': 'Ledger',
      'group.heart': 'Heart',
      'group.compact': 'Compaction',
      'group.notice': 'Reminders',
      'enabled': 'Enable plugin',
      'enabled.hint': 'Off disables bash, ledger and heart entirely.',
      'bashTool': 'Provide bash tool',
      'bashTool.hint': 'Off requires another shell plugin.',
      'bashPath': 'bash.exe path',
      'bashPath.hint': 'Empty = auto-detect (default install location + PATH).',
      'ledgerTool': 'Ledger tools',
      'ledgerTool.hint': 'pipem_write / check / evidence / stats.',
      'bashTimeoutMs': 'Promote to background after',
      'bashTimeoutMs.hint': 'Foreground wait: 1000–600000 ms. Default 60000. Promotes when jobs are available.',
      'bashMaxTimeoutMs': 'Hard limit',
      'bashMaxTimeoutMs.hint': 'Milliseconds. Command is killed past this. Default 600000.',
      'activeLearning': 'Active learning',
      'activeLearning.hint': 'Prompt for verified lessons and durable preferences without inventing facts.',
      'autoLog': 'Auto-log failures',
      'autoLog.hint': 'Record a draft when a tool fails, without calling pipem_write manually.',
      'autoCheck': 'Periodic guard injection',
      'autoCheck.hint': 'Re-inject guards violated 2+ times into context on a schedule.',
      'autoCheckEvery': 'Inject every N steps',
      'autoCheckEvery.hint': 'Default 25 steps (8-12 turns). 0 = off.',
      'warnAtRatio': 'Warn threshold',
      'warnAtRatio.hint': 'Context usage ratio that triggers a "getting full" warning. 0-1, default 0.75.',
      'haltAtRatio': 'Hard-stop threshold',
      'haltAtRatio.hint': 'Ratio that forces a stop to write a handoff. Must exceed the warn threshold. Default 0.78.',
      'autoRemind': 'Auto-remind on error',
      'autoRemind.hint': 'Inject related lessons into context when a tool fails.',
      'heart': 'Include a heart',
      'heart.hint': 'Charter + journal + 9 heart_* tools. Off = plain tool plugin.',
      'name': 'Her name',
      'name.hint': 'Empty = ask on first chat.',
      'callUser': 'She calls you',
      'callUser.hint': 'Empty = use your own name.',
      'memory': 'Memory mode',
      'memory.hint': 'heart=full journal; digest=summary only; off=none.',
      'digestChars': 'Digest chars',
      'digestChars.hint': 'How many chars of summary ride the context.',
      'timeZone': 'Time zone',
      'timeZone.hint': 'IANA name. Empty = host time zone.',
      'userGender': 'Gender of ta',
      'userGender.hint': 'Chooses 他 or 她 in the charter.',
      'ta': 'Which accounts are you',
      'ta.hint': 'Comma separated: qq:<id> / bili:<uid> / session:<id>. Not needed for the local UI.',
      'repetitionOptions': 'Repetition options',
      'repetitionOptions.hint': 'JSON. Empty = built-in defaults (minChars 400 / minRepeats 25 / maxUnit 80).',
      'compactionGuard': 'Compaction awareness',
      'compactionGuard.hint': 'Archive before, and re-inject the handoff, long-term note, recent summaries and open agreements after.',
      'resumeChars': 'Re-inject budget (chars)',
      'resumeChars.hint': 'Default 2500. Each block gets its weighted floor; spare budget goes to the handoff first; a block is only cut at a boundary with a visible marker.',
      'autoCompactAtHalt': 'Compact after handoff',
      'autoCompactAtHalt.hint': 'Request pressure compaction after handoff. The host decides when to compact.',
      'reviewHours': 'Review reminder after',
      'reviewHours.hint': 'Hours. 0 = never. The reminder text reports the real elapsed time, not this threshold.',
      'repetitionGuard': 'Repetition guard',
      'repetitionGuard.hint': 'Check completed visible assistant text independently of handoff and learning.',
      'recentSummaries': 'Recent summaries in digest',
      'recentSummaries.hint': 'Default 3.',
      'llmAlpha': 'Model-scored memory',
      'llmAlpha.hint': 'Off by default. Scores ordinary notes in background batches.',
      'save': 'Save',
      'saving': 'Saving…',
      'saved': 'Saved',
      'failed': 'Save failed',
      'off': 'off',
      'on': 'on',
    }

    // ── 设计基调（2026-12-02）─────────────────────────────
    //
    // 参照《脑叶公司》的界面语言。官方描述是「近黑底上的地下设施剖面，
    // 每个收容室各自染一种颜色，上面压着黑黄警示条纹的重型工业边框」。
    // 我从官方截图的抽样色板里取了这几个值（来源见 docs/STYLE.md）：
    //   #ef9314 锈橙（主强调）  #854025 暗红橙  #2a6d53 毒绿（完成）
    //   #b9bd66 警示黄绿        #cfc3a0 米白（原文字色）
    //
    // 一条硬规矩：**表面/边框/文字一律走宿主的 --dsw- 变量**，
    // 自己只在强调色上动手。理由是宿主变量跟着主题变，我写死的颜色不会。
    // 之前 9 处写了 --dsw-alias-state-error（少 -primary 后缀，不存在），
    // 因为带了回退值所以一直用着写死的红，切主题也不变——就是这么来的。
    //
    // 强调色必须深底和浅底都能看清。判据在 verify-theme-tokens.mjs 里
    // 用对比度算，不靠眼睛。
    const TOKENS = `
      --pipem-void: var(--dsw-alias-bg-base, #0a0908);
      --pipem-panel: var(--dsw-alias-bg-layer-1, #14110f);
      --pipem-panel-2: var(--dsw-alias-bg-layer-2, #1c1815);
      --pipem-line: var(--dsw-alias-border-l1, #2a2320);
      --pipem-line-hot: var(--dsw-alias-border-l2, #4a3a2c);
      --pipem-ink: var(--dsw-alias-label-primary, #cfc3a0);
      --pipem-ink-dim: var(--dsw-alias-label-secondary, #8a7f66);
      --pipem-ink-faint: var(--dsw-alias-label-tertiary, #5d5443);
      --pipem-rust: #d98218;
      --pipem-rust-hi: #ef9314;
      --pipem-rust-deep: #854025;
      --pipem-toxic: #3f9c72;
      --pipem-toxic-hi: #4fc48e;
      --pipem-blood: #c2453a;
      --pipem-hazard: #b9bd66;
      --pipem-chip: #2E2823;
    `

    // 字体：宿主字体栈优先，拉丁术语用等宽衬线那一路，和正文分开。
    // 为什么不照搬官方的 Gill Sans：宿主有自己的字体栈，硬塞会跟界面
    // 其他部分打架，而且 Gill Sans 要授权。这里只用「衬线 vs 无衬线」
    // 制造层级——工业单据上那种感觉来自字号和字距，不来自某个具体字体。
    const F_MONO = `ui-monospace, "Cascadia Mono", "SF Mono", Consolas, "Liberation Mono", monospace`

    function ensureStyles() {
      var id = 'dsh-pipem-styles'
      if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return
      if (document.getElementById(id)) return
      var el = document.createElement('style')
      el.id = id
      el.textContent = [
        ':root{' + TOKENS + '}',

        // ── 设置卡片 ────────────────────────────────────
        '.pipem-root{display:flex;flex-direction:column;gap:10px;padding:2px 0}',
        '.pipem-desc{color:var(--pipem-ink-dim);font-size:12px;line-height:1.6;margin:0 0 6px;',
        '  padding-left:10px;border-left:2px solid var(--pipem-rust-deep)}',

        // 折叠分区：标题那条是警示条纹的窄条，不铺满
        '.pipem-group{background:var(--pipem-panel);border:1px solid var(--pipem-line);',
        '  border-radius:2px;overflow:hidden}',
        '.pipem-group>.pipem-gh{display:flex;align-items:center;gap:8px;width:100%;',
        '  padding:8px 12px;background:none;border:0;border-bottom:1px solid transparent;',
        '  color:var(--pipem-ink-dim);font:inherit;font-size:11px;letter-spacing:.14em;',
        '  text-transform:uppercase;text-align:left;cursor:pointer;position:relative}',
        '.pipem-group>.pipem-gh:hover{color:var(--pipem-ink);background:var(--pipem-panel-2)}',
        '.pipem-group.open>.pipem-gh{border-bottom-color:var(--pipem-line);color:var(--pipem-ink)}',
        // 警示斜纹：只贴在标题左侧一小段，不是整条铺满
        '.pipem-group>.pipem-gh::before{content:"";width:9px;height:6px;flex:none;',
        '  background:repeating-linear-gradient(135deg,var(--pipem-hazard) 0 2px,',
        '    transparent 2px 4px);opacity:.4}',
        '.pipem-group>.pipem-gh::after{content:"−";margin-left:auto;flex:none;',
        '  font-family:' + F_MONO + ';font-size:12px;line-height:1;opacity:.5;',
        '  transition:opacity .14s}',
        '.pipem-group:not(.open)>.pipem-gh::after{content:"+"}',

        '.pipem-gb{display:flex;flex-direction:column}',
        '.pipem-group:not(.open)>.pipem-gb{display:none}',

        '.pipem-row{display:flex;align-items:center;gap:12px;padding:8px 12px;',
        '  border-bottom:1px solid var(--pipem-line)}',
        '.pipem-row:last-child{border-bottom:0}',
        '.pipem-row>label{flex:1;display:flex;flex-direction:column;gap:2px;',
        '  font-size:12.5px;color:var(--pipem-ink);cursor:pointer;min-width:0}',
        '.pipem-row .hint{color:var(--pipem-ink-faint);font-size:11px;line-height:1.5}',

        // 输入框：左下切角，focus 变锈橙
        '.pipem-row input[type=text],.pipem-row input[type=number],.pipem-row select{',
        '  font:inherit;font-size:12.5px;padding:5px 9px;border:1px solid var(--pipem-line-hot);',
        '  background:var(--pipem-void);color:var(--pipem-ink);width:96px;box-sizing:border-box;',
        '  border-radius:0;clip-path:polygon(0 0,100% 0,100% 100%,8px 100%,0 calc(100% - 8px));',
        '  transition:border-color .12s}',
        '.pipem-row input[type=text]{width:100%;max-width:210px}',
        '.pipem-row input:focus,.pipem-row select:focus{outline:none;',
        '  border-color:var(--pipem-rust);box-shadow:0 0 0 1px var(--pipem-rust-deep)}',
        '.pipem-row input::placeholder{color:var(--pipem-ink-faint)}',

        // 下拉：去掉系统箭头，自绘 V
        '.pipem-row select{appearance:none;-webkit-appearance:none;padding-right:24px;',
        '  background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),',
        '    linear-gradient(135deg,currentColor 50%,transparent 50%);',
        '  background-position:calc(100% - 13px) calc(50% + 1px),calc(100% - 9px) calc(50% + 1px);',
        '  background-size:4px 4px,4px 4px;background-repeat:no-repeat}',

        // 推杆开关（替代原生 checkbox）
        '.pipem-sw{position:relative;flex:none;width:34px;height:18px;cursor:pointer}',
        '.pipem-sw input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}',
        '.pipem-sw .trk{position:absolute;inset:0;background:var(--pipem-void);',
        '  border:1px solid var(--pipem-line-hot);border-radius:0;pointer-events:none;',
        '  clip-path:polygon(0 0,100% 0,100% 100%,6px 100%,0 calc(100% - 6px));',
        '  transition:border-color .14s,background .14s}',
        '.pipem-sw .knb{position:absolute;top:3px;left:3px;width:12px;height:12px;',
        '  background:var(--pipem-ink-faint);pointer-events:none;transition:transform .14s,background .14s}',
        '.pipem-sw input:checked~.trk{border-color:var(--pipem-rust);',
        '  background:color-mix(in srgb,var(--pipem-rust) 16%,var(--pipem-void))}',
        '.pipem-sw input:checked~.knb{transform:translateX(16px);background:var(--pipem-rust-hi)}',
        '.pipem-sw input:focus-visible~.trk{box-shadow:0 0 0 2px var(--pipem-rust-deep)}',

        '.pipem-bar{display:flex;align-items:center;gap:10px;padding-top:4px}',
        '.pipem-btn{font:inherit;font-size:12px;letter-spacing:.06em;padding:6px 16px;',
        '  border:1px solid var(--pipem-rust-deep);border-radius:0;background:transparent;',
        '  color:var(--pipem-rust-hi);cursor:pointer;text-transform:uppercase;',
        '  clip-path:polygon(0 0,100% 0,100% 100%,7px 100%,0 calc(100% - 7px))}',
        '.pipem-btn:hover{background:color-mix(in srgb,var(--pipem-rust) 14%,transparent)}',
        '.pipem-btn[disabled]{opacity:.45;cursor:default}',
        '.pipem-status{font-size:11px;color:var(--pipem-ink-faint);',
        '  font-family:' + F_MONO + '}',

        '.pipem-row-dirty>.pipem-gl{color:var(--pipem-rust-hi)}',
        '.pipem-row-dirty::before{content:"";width:2px;align-self:stretch;flex:none;',
        '  background:var(--pipem-rust);margin:-8px 0 -8px -12px}',

        // ── 任务面板外壳 ────────────────────────────────
        '.pipem-shell{display:flex;flex-direction:column;height:100%;box-sizing:border-box;',
        '  background:var(--pipem-void);color:var(--pipem-ink);',
        '  font-size:12px;position:relative;overflow:visible}',
        // 四个角标是绝对定位在角落的，需要裁掉溢出；
        // 但顶栏底下那条警示线用 bottom:-1px 故意压出边界，
        // 所以不能给 shell 加 overflow:hidden——那会把顶栏一起切掉。
        // 折中：只让内容区（.pipem-bd）滚动，shell 自己不裁。
        // 四角折角：用四条渐变画 L 形，比四个伪元素省事
        '.pipem-shell::before,.pipem-shell::after{content:"";position:absolute;width:12px;height:12px;',
        '  border:1px solid var(--pipem-line-hot);pointer-events:none;z-index:2}',
        '.pipem-shell::before{top:6px;left:6px;border-right:0;border-bottom:0}',
        '.pipem-shell::after{bottom:6px;right:6px;border-left:0;border-top:0}',
        '.pipem-hd{display:flex;align-items:center;gap:8px;padding:10px 14px 9px;flex:none;',
        '  border-bottom:1px solid var(--pipem-line);background:var(--pipem-panel);',
        '  position:relative;min-height:34px;box-sizing:border-box}',
        // 顶栏文字不能被压没：给个明确的字号下限
        '.pipem-hd-t,.pipem-hd-v,.pipem-hd-f{line-height:1;white-space:nowrap}',
        // 顶栏底下一条细的警示斜纹
        '.pipem-hd::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;',
        '  background:repeating-linear-gradient(90deg,var(--pipem-hazard) 0 6px,transparent 6px 14px);',
        '  opacity:.35}',
        '.pipem-hd-t{font-family:' + F_MONO + ';font-size:10.5px;letter-spacing:.16em;',
        '  text-transform:uppercase;color:var(--pipem-ink-dim)}',
        '.pipem-hd-v{margin-left:auto;font-family:' + F_MONO + ';font-size:10px;',
        '  letter-spacing:.08em;color:var(--pipem-rust-hi)}',
        '.pipem-hd-f{margin-left:auto;display:flex;align-items:center;',
        '  font-family:' + F_MONO + ';font-size:9px;letter-spacing:.08em;',
        '  color:var(--pipem-ink-faint)}',
        '.pipem-hd-f>b{color:var(--pipem-rust-hi);font-weight:600}',
        '.pipem-hd-f>em{opacity:.3;margin:0 6px;font-style:normal}',
        '.pipem-bd{flex:1;min-height:0;overflow:auto;padding:12px 14px;',
        '  display:flex;flex-direction:column;gap:10px}',
        // 楼层图那种「整行表格」需要贴边，单独给它一个窄边距
        '.pipem-bd-floors{padding:0 0 12px}',
        // 图例压到底：中间留白比堆在中间好看
        '.pipem-legend{margin-top:auto;padding-top:10px}',

        // 目标那一行：左边一条锈橙竖杠
        '.pipem-goal{display:flex;gap:9px;align-items:flex-start}',
        '.pipem-goal::before{content:"";width:2px;align-self:stretch;flex:none;',
        '  background:var(--pipem-rust)}',
        '.pipem-goal-k{font-family:' + F_MONO + ';font-size:9.5px;letter-spacing:.18em;',
        '  text-transform:uppercase;color:var(--pipem-ink-faint);display:block;margin-bottom:2px}',
        '.pipem-goal-v{font-size:13.5px;line-height:1.45;color:var(--pipem-ink)}',

        // 段式进度：十格对应十个质点
        '.pipem-seg{display:flex;gap:2px;height:5px}',
        '.pipem-seg>i{flex:1;background:var(--pipem-line);position:relative}',
        '.pipem-seg>i.on{background:var(--pipem-rust)}',
        '.pipem-seg>i.part{background:var(--pipem-rust-deep)}',
        '.pipem-seg>i.done{background:var(--pipem-toxic)}',
        '.pipem-seg>i.bad{background:var(--pipem-blood)}',

        '.pipem-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:10px;',
        '  color:var(--pipem-ink-faint);font-family:' + F_MONO + '}',
        '.pipem-legend>span{display:flex;align-items:center;gap:5px}',
        '.pipem-legend i{width:8px;height:8px;flex:none;border:1px solid var(--pipem-line-hot)}',
        '.pipem-legend i.on{border-color:var(--pipem-rust);background:var(--pipem-rust-deep)}',
        '.pipem-legend i.done{border-color:var(--pipem-toxic);background:var(--pipem-toxic)}',
        '.pipem-legend i.bad{border-color:var(--pipem-blood);background:var(--pipem-blood)}',

        // ── 树主体（右侧栏）────────────────────────────────
        // 内容区要能滚：树比屏幕高，不能把图裁掉
        // 树那一栏整体不滚：一页放得下是硬要求，
        // 需要滚的只有展开的详情块（它自己 max-height + overflow）。
        '.pipem-bd-tree{gap:6px;overflow:hidden}',
        // 目标块最多两行，超了省略——否则长目标会把树往下顶
        '.pipem-bd-tree .pipem-goal-v{display:-webkit-box;-webkit-line-clamp:2;',
        '  -webkit-box-orient:vertical;overflow:hidden}',
        // 树的外框。尺寸全由内联 style 给（布局算出来的真实像素），
        // 这里只管视觉：CRT 那层玻璃。
        //
        // CRT 怎么做才不像贴图（2026-12-02 ta 要的「动态效果 + CRT 风格」）：
        //   1. 扫描线——repeating-linear-gradient，2px 一条，透明不是纯黑而是
        //      稍暗的底色，因为真实显像管的扫描线是「少发光」不是「多画一道」
        //   2. 荧光辉光——径向渐变压在中心，让中间亮一圈，边缘自然暗下去
        //   3. 暗角——inset box-shadow 做晕影，四个角比中间暗
        //   4. 噪点——用 SVG feTurbulence 生成一次，避免 60fps 重算
        // 四层都用 pointer-events:none，绝不挡点击。
        // flex:1 1 auto + min-height:0：让它吃掉 .pipem-bd 里剩下的高度。
        // 上一版是 flex:0 0 auto（不伸不缩），树只按 SVG 自己的高度走，
        // 容器还剩多少它都不管——所以上面画完、下面空一大块。
        // 现在树框会撑满剩余空间，SVG 在里面按 viewBox 居中（xMidYMid）。
        // min-height 给树一个下限：详情再怎么撑，树至少这么高。
        // 没有下限的话 flex 收缩会优先压树（因为树 flex-grow:1 也 flex-shrink:1）。
        // position:relative 给绝对定位的 SVG 当定位上下文。
        // overflow:hidden 让 CRT 的暗角能裁到圆角里。
        '.pipem-tree-wrap{flex:1 1 auto;min-height:240px;position:relative;',
        '  width:100%;box-sizing:border-box;',
        '  border-radius:6px;overflow:hidden;isolation:isolate}',
        // SVG：宽度占满、高度不超过容器，靠 preserveAspectRatio 居中。
        // max-height:100% 是关键——viewBox 已经是像素尺寸，
        // 这里只是防止它在矮容器里顶出去。
        // SVG 绝对定位在树框里，宽高都 100%。
        //
        // 为什么必须绝对定位：如果 SVG 参与正常流，它会把父容器撑高，
        // 而父容器的高度又要拿来算 viewBox —— 成环。
        // 之前就是靠「算一个可用高度」绕这个环，算不准就出现
        // viewBox 520 塞进 700 高盒子 → meet 按 1.0 缩放 → 图形只占 520、
        // 上下各留 90 空白。ta 说的「还是很大」就是这个。
        //
        // 绝对定位之后：树框高度完全由 flex 决定（父容器减兄弟元素），
        // 量树框得到的就是真实可用空间，viewBox 等于它，1:1 不缩放。
        '.pipem-tree-wrap>svg{position:absolute;inset:0;width:100%;height:100%;',
        '  display:block;overflow:visible}',
        // 扫描线 + 荧光 + 暗角，一层叠在内容之上
        '.pipem-tree-wrap::after{content:"";position:absolute;inset:0;pointer-events:none;',
        '  z-index:3;border-radius:6px;',
        '  background:',
        '    radial-gradient(120% 90% at 50% 45%,transparent 30%,',
        '      color-mix(in srgb,var(--pipem-void) 55%,transparent) 100%),',
        '    repeating-linear-gradient(180deg,',
        '      color-mix(in srgb,var(--pipem-void) 42%,transparent) 0 1px,',
        '      transparent 1px 3px);',
        '  box-shadow:inset 0 0 34px color-mix(in srgb,var(--pipem-void) 80%,transparent),',
        '    inset 0 0 6px color-mix(in srgb,var(--pipem-rust) 12%,transparent);',
        '  mix-blend-mode:multiply;opacity:.85}',
        // 中心那一圈荧光：单独一层，好单独调透明度
        '.pipem-tree-wrap::before{content:"";position:absolute;inset:-10%;pointer-events:none;',
        '  z-index:1;border-radius:50%;',
        '  background:radial-gradient(circle at 50% 48%,',
        '    color-mix(in srgb,var(--pipem-toxic) 13%,transparent) 0%,',
        '    color-mix(in srgb,var(--pipem-rust) 7%,transparent) 38%,',
        '    transparent 68%);',
        '  animation:pipem-phosphor 5.5s ease-in-out infinite}',
        '@keyframes pipem-phosphor{0%,100%{opacity:.55;transform:scale(1)}',
        '  50%{opacity:.95;transform:scale(1.035)}}',
        // 溢出模式：内容比一屏高，让它滚，不缩
        '.pipem-tree-wrap.is-overflow{overflow:auto;overflow-x:hidden;',
        '  border:1px solid var(--pipem-line)}',
        '.pipem-tree-wrap.is-overflow>svg{overflow:visible}',
        // 节点：进场时逐个亮起来，像显像管一行行扫出来。
        // 用 animation-delay 按序号错开，纯 CSS，不用 JS 计时器。
        '.pipem-tree-wrap g[role=button]{animation:pipem-node-in .34s ease-out both}',
        '@keyframes pipem-node-in{from{opacity:0}to{opacity:1}}',
        // 连线：走过的路径让它流起来，没走过的静止。
        // stroke-dashoffset 动画 = 信号沿着线路走，不新增 DOM。
        //
        // 为什么用 var(--pipem-dash)：动画位移必须**等于一个 dash 周期**
        // （实线段 + 空线段），否则接缝处会跳一下——上一版写死 -12，
        // 而段长是 r*0.42（4~14px 不等），12 对不上任何一个，
        // 于是每 1.6 秒抖一次。ta 说的「动画不连贯」就是这个。
        // 周期由行内 style 算好（见 strokeDasharray），动画只管照着走。
        '.pipem-tree-wrap svg line.flow{',
        '  animation:pipem-flow 1.15s linear infinite}',
        '@keyframes pipem-flow{from{stroke-dashoffset:0}',
        '  to{stroke-dashoffset:calc(-1 * var(--pipem-dash,8px))}}',
        // 尊重系统设置：开了「减少动态效果」就全停
        '@media (prefers-reduced-motion:reduce){',
        '  .pipem-tree-wrap::before,.pipem-tree-wrap g[role=button],',
        '  .pipem-tree-wrap svg line.flow{animation:none!important}',
        '  .pipem-tree-wrap::before{opacity:.7}}',
        // 活跃质点外框呼吸：虚线绕圈那种「它在跳」的感觉，不抢眼但余光能看到
        '@keyframes pipem-active-ring{0%,100%{opacity:.45}50%{opacity:1}}',
        // ── 悬停详情浮层 ──
        // 绝对定位在树容器里，pointer-events:none（接了事件会自己闪掉）。
        // z-index 高于 CRT 那两层，否则会被扫描线糊住。
        '.pipem-tip{position:absolute;z-index:9;pointer-events:none;',
        '  background:color-mix(in srgb,var(--pipem-panel) 94%,transparent);',
        '  border:1px solid var(--pipem-line-hot);padding:8px 10px;',
        '  box-shadow:0 6px 20px color-mix(in srgb,var(--pipem-void) 70%,transparent);',
        '  backdrop-filter:blur(2px);animation:pipem-tip-in .12s ease-out}',
        '@keyframes pipem-tip-in{from{opacity:0}to{opacity:1}}',
        '.pipem-tip .tip-h{display:flex;align-items:baseline;gap:7px;margin-bottom:3px}',
        '.pipem-tip .tip-no{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.1em;',
        '  color:var(--pipem-rust-hi)}',
        '.pipem-tip .tip-lat{font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.14em;',
        '  color:var(--pipem-ink-faint)}',
        '.pipem-tip .tip-name{font-size:12px;color:var(--pipem-ink);line-height:1.35;',
        '  margin-bottom:6px;word-break:break-word}',
        '.pipem-tip .tip-metrics{display:flex;gap:9px;font-size:9.5px;',
        '  font-family:' + F_MONO + ';color:var(--pipem-ink-faint);',
        '  border-top:1px solid var(--pipem-line);padding-top:5px}',
        '.pipem-tip .tip-metrics b{color:var(--pipem-ink);font-weight:600}',
        '.pipem-tip .tip-counts{display:flex;align-items:center;gap:6px;margin-top:4px;',
        '  font-size:9.5px;font-family:' + F_MONO + ';color:var(--pipem-ink-dim)}',
        '.pipem-tip .tip-counts em{opacity:.3;font-style:normal}',
        '.pipem-tip .tip-why{margin-top:5px;padding-top:5px;font-size:9.5px;',
        '  border-top:1px solid var(--pipem-line);color:var(--pipem-hazard);',
        '  line-height:1.4}',
        // ── 进行中的任务：整行加一道锈橙竖杠 + 左侧留白 ──
        // 详情里一眼要能看出「哪几条正在动」，不用读状态码。
        '.pipem-det .tk.is-active{position:relative}',
        '.pipem-det .tk.is-active::before{content:"";position:absolute;left:-8px;',
        '  top:0;bottom:0;width:2px;background:var(--pipem-rust);',
        '  animation:pipem-active-ring 2.4s ease-in-out infinite}',
        '.pipem-det .tk.is-active .nm{color:var(--pipem-rust-hi)}',
        '.pipem-det .tk.is-blocked::before{content:"";position:absolute;left:-8px;',
        '  top:0;bottom:0;width:2px;background:var(--pipem-blood)}',
        '.pipem-det .tk.is-blocked{position:relative}',
        '.pipem-legend-tree>span>i.ring{border-color:var(--pipem-toxic);border-radius:50%}',
        '.pipem-legend-tree>span>i.dot{border:none;border-radius:50%;background:var(--pipem-toxic)}',
        '.pipem-legend-tree>span>i.diff{border:none;background:var(--pipem-hazard);width:2px;height:9px}',
        '.pipem-legend-tree>span>i.link{border:none;width:10px;height:0;',
        '  border-top:1.5px dashed var(--pipem-rust)}',

        // ── 阶段清单（右侧栏主体）──────────────────────────
        // 细线分隔、无卡片、无阴影——参照终末地那套「用线分区，不用一堆框」
        '.pipem-strip{display:flex;gap:1px;height:3px;flex:none;margin:6px 0 0}',
        '.pipem-strip>.cell{flex:1;background:var(--pipem-line);transition:background .12s}',
        '.pipem-strip>.cell.empty{background:var(--pipem-line);opacity:.5}',
        '.pipem-strip>.cell.pending{background:var(--pipem-chip)}',
        '.pipem-strip>.cell.in_progress{background:var(--pipem-rust)}',
        '.pipem-strip>.cell.blocked{background:var(--pipem-blood)}',
        '.pipem-strip>.cell.done{background:var(--pipem-toxic)}',
        '.pipem-scale{display:flex;gap:8px;font-family:' + F_MONO + ';font-size:8px;',
        '  letter-spacing:.1em;color:var(--pipem-ink-faint);margin-bottom:6px;opacity:.7}',

        '.pipem-list{display:flex;flex-direction:column;flex:none}',
        '.pipem-row2{display:flex;align-items:center;gap:9px;padding:7px 2px;',
        '  border-bottom:1px solid var(--pipem-line);cursor:pointer;',
        '  transition:background .1s}',
        '.pipem-row2:hover{background:var(--pipem-panel)}',
        '.pipem-row2.on{background:var(--pipem-panel-2)}',
        // 选中时左边落下一条锈橙（终末地那套「当前位置色条」）
        '.pipem-row2.on::before{content:"";position:absolute;left:0;width:2px;height:100%;',
        '  background:var(--pipem-rust);margin-left:-14px}',
        '.pipem-row2 .no{flex:none;width:20px;font-family:' + F_MONO + ';font-size:10px;',
        '  color:var(--pipem-ink-faint);letter-spacing:.02em}',
        '.pipem-row2 .main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
        '.pipem-row2 .lat{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.1em;',
        '  color:var(--pipem-ink-faint)}',
        '.pipem-row2 .nm{font-size:12px;color:var(--pipem-ink);overflow:hidden;',
        '  text-overflow:ellipsis;white-space:nowrap}',
        '.pipem-row2 .tail{flex:none;display:flex;align-items:center;gap:6px}',
        '.pipem-row2 .fruit-mark{font-size:9px;color:var(--pipem-toxic-hi)}',
        '.pipem-row2 .st{font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.08em;',
        '  padding:1px 4px;border:1px solid var(--pipem-line-hot);color:var(--pipem-ink-faint)}',
        '.pipem-row2 .st.done{color:var(--pipem-toxic);border-color:var(--pipem-toxic)}',
        '.pipem-row2 .st.in_progress{color:var(--pipem-rust-hi);border-color:var(--pipem-rust)}',
        '.pipem-row2 .st.blocked{color:var(--pipem-blood);border-color:var(--pipem-blood)}',
        '.pipem-row2 .cnt{font-family:' + F_MONO + ';font-size:9.5px;',
        '  color:var(--pipem-ink-dim);min-width:26px;text-align:right}',

        // ── 详情块（树下面独立一块，不叠在图上）──────────
        // 2026-12-02 ta 说「大字糊上面，丑」之后改成这样：
        // 树只负责结构，明细在这块里读。两者分层，不抢地方。
        // 详情块只占一页里剩下的那部分，自己滚。
        // 之前是 flex:none + 内容撑开，任务一多就把树顶出屏幕——
        // ta 要的「树与任务都只在一页」就没了。
        // 现在给一个上限，内容多了在自己里面滚，树的位置不动。
        // 详情块高度：最多占容器高度的 30%，且绝对值不超过 220px。
        //
        // 上一版是 max-height:38vh。ta 的窗口高 846，38vh = 321px，
        // 而树框只分到剩下的 520px —— 树占 71%，看着就是「树小、下面一大块」。
        // 树是这个面板的主体，详情是点开才看的附属，比例该反过来。
        //
        // 用 dvh 而不是 vh：窗口有地址栏/任务栏时 vh 会算错。
        '.pipem-det{background:var(--pipem-panel);border:1px solid var(--pipem-line);',
        '  border-left:2px solid var(--pipem-rust);margin-top:2px;',
        '  flex:0 1 auto;min-height:0;',
        // 关键：用 flex-shrink 让详情先让位，而不是靠一个固定 max-height 猜。
        //   flex-basis 给一个宽松值，收缩系数 1 表示「空间不够时你先缩」
        //   max-height 再兜一层，防止内容多得离谱
        '  flex-basis:auto;flex-shrink:1;',
        '  max-height:min(30dvh,220px);overflow:auto;',
        '  overscroll-behavior:contain}',
        '.pipem-det-h{display:flex;align-items:center;gap:8px;padding:8px 10px 6px}',
        '.pipem-det-no{font-family:' + F_MONO + ';font-size:10px;flex:none;',
        '  color:var(--pipem-ink-faint);letter-spacing:.04em}',
        '.pipem-det-id{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}',
        '.pipem-det-id .lat{font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.12em;',
        '  color:var(--pipem-rust-hi)}',
        '.pipem-det-id .nm{font-size:12px;color:var(--pipem-ink);overflow:hidden;',
        '  text-overflow:ellipsis;white-space:nowrap}',
        '.pipem-det-h .x{background:none;border:0;color:var(--pipem-ink-faint);',
        '  cursor:pointer;font-size:14px;line-height:1;padding:0 2px;flex:none}',
        '.pipem-det-h .x:hover{color:var(--pipem-ink)}',
        // 四项度量：一行小字段，竖线分隔
        '.pipem-det-metrics{display:flex;align-items:center;gap:0;',
        '  padding:0 10px 8px;font-family:' + F_MONO + ';font-size:8.5px;',
        '  letter-spacing:.05em;color:var(--pipem-ink-faint);flex-wrap:wrap}',
        '.pipem-det-metrics>span{padding:0 7px;border-right:1px solid var(--pipem-line)}',
        '.pipem-det-metrics>span:first-child{padding-left:0}',
        '.pipem-det-metrics>span:last-child{border-right:0}',
        '.pipem-det-metrics b{color:var(--pipem-rust-hi);font-weight:600}',
        // 可信度理由：只在有问题时出现
        '.pipem-det-why{padding:0 10px 8px;font-size:9.5px;line-height:1.6;',
        '  color:var(--pipem-hazard);opacity:.85}',
        '.pipem-det-b{padding:0 10px 10px;border-top:1px solid var(--pipem-line);',
        '  padding-top:8px}',
        '.pipem-det-empty{font-size:11px;color:var(--pipem-ink-faint);padding:4px 0}',
        '.pipem-det .tk{margin-bottom:8px}',
        '.pipem-det .tk:last-child{margin-bottom:0}',
        '.pipem-det .tk-h{display:flex;align-items:center;gap:6px;min-width:0}',
        '.pipem-det .tk-h .st{font-family:' + F_MONO + ';font-size:7.5px;flex:none;',
        '  letter-spacing:.06em;color:var(--pipem-ink-faint);min-width:24px}',
        '.pipem-det .tk-h .st.done{color:var(--pipem-toxic)}',
        '.pipem-det .tk-h .st.in_progress{color:var(--pipem-rust-hi)}',
        '.pipem-det .tk-h .st.blocked{color:var(--pipem-blood)}',
        '.pipem-det .tk-h .nm{font-size:11px;color:var(--pipem-ink);flex:1;min-width:0;',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        // 任务自己的细进度条
        '.pipem-det .tk-h .bar{flex:none;width:34px;height:2px;position:relative;',
        '  background:var(--pipem-line)}',
        '.pipem-det .tk-h .bar>i{position:absolute;left:0;top:0;bottom:0;',
        '  background:var(--pipem-toxic);display:block}',
        '.pipem-det .tk-h .cnt{font-family:' + F_MONO + ';font-size:8.5px;flex:none;',
        '  color:var(--pipem-ink-faint);min-width:24px;text-align:right}',
        '.pipem-det .td{display:flex;gap:5px;padding-left:30px;font-size:10.5px;',
        '  line-height:1.75;color:var(--pipem-ink-dim)}',
        '.pipem-det .td.don{color:var(--pipem-ink-faint);text-decoration:line-through}',
        '.pipem-det .td .box{font-size:8.5px;color:var(--pipem-ink-faint);flex:none;',
        '  line-height:1.9}',

        // ── 总览：设施楼层（细线表格，不是卡片堆）──────────
        // 参照终末地：用 1px 细线分区，不要一堆带边框和阴影的卡片。
        // 每层楼 = 一行，左侧一条成熟度竖条，中间目标，右侧计数。
        '.pipem-flr{display:flex;align-items:stretch;gap:0;cursor:pointer;',
        '  border-bottom:1px solid var(--pipem-line);position:relative;',
        '  transition:background .1s;padding-left:0}',
        '.pipem-flr:first-child{border-top:1px solid var(--pipem-line)}',
        '.pipem-flr:hover{background:var(--pipem-panel)}',
        '.pipem-flr.on{background:var(--pipem-panel-2)}',
        // 选中：最左边一条锈橙（当前位置）
        '.pipem-flr.on::before{content:"";position:absolute;left:0;top:0;bottom:0;',
        '  width:2px;background:var(--pipem-rust)}',
        // 楼层号列
        '.pipem-flr-id{flex:none;width:44px;display:flex;flex-direction:column;',
        '  align-items:center;justify-content:center;gap:5px;padding:10px 0 10px 4px}',
        // 楼层号那一列右边也来一条细线，和右边内容分开
        '.pipem-flr-id{border-right:1px solid var(--pipem-line)}',
        '.pipem-flr-no{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.04em;',
        '  color:var(--pipem-ink-faint)}',
        // 成熟度竖条：高度 = 完成率，用 --fill 驱动
        '.pipem-flr-bar{width:3px;height:24px;background:var(--pipem-line);',
        '  position:relative;overflow:hidden}',
        '.pipem-flr-bar>i{position:absolute;left:0;right:0;bottom:0;',
        '  height:var(--fill,0%);background:var(--pipem-rust);transition:height .2s}',
        // 主内容
        '.pipem-flr-mn{flex:1;min-width:0;padding:8px 10px 8px 0;',
        '  display:flex;flex-direction:column;gap:4px}',
        '.pipem-flr-goal{font-size:11.5px;color:var(--pipem-ink);white-space:nowrap;',
        '  overflow:hidden;text-overflow:ellipsis}',
        '.pipem-flr-meta{display:flex;align-items:center;gap:0;font-family:' + F_MONO + ';',
        '  font-size:8.5px;letter-spacing:.06em;color:var(--pipem-ink-faint)}',
        '.pipem-flr-meta>span{padding:0 6px}',
        '.pipem-flr-meta>span:first-child{padding-left:0}',
        '.pipem-flr-meta>span+span{border-left:1px solid var(--pipem-line-hot)}',
        '.pipem-flr-pct{margin-left:auto;color:var(--pipem-rust-hi);border-left:0!important}',
        // 十格细线
        '.pipem-flr-cells{display:flex;gap:1px;height:2px}',
        '.pipem-flr-cells>i{flex:1;background:var(--pipem-line);position:relative}',
        '.pipem-flr-cells>i.on{background:var(--pipem-rust)}',
        '.pipem-flr-cells>i.done{background:var(--pipem-toxic)}',
        '.pipem-flr-cells>i.bad{background:var(--pipem-blood)}',

        // 空状态 / 错误
        '.pipem-empty{padding:20px 14px;color:var(--pipem-ink-dim);font-size:12px;',
        '  line-height:1.7;text-align:center}',
        '.pipem-empty-k{font-family:' + F_MONO + ';font-size:10px;letter-spacing:.14em;',
        '  text-transform:uppercase;color:var(--pipem-ink-faint);display:block;margin-bottom:8px}',
        '.pipem-err{padding:14px;color:var(--pipem-blood);font-size:12px;line-height:1.7}',
        '.pipem-warn{padding:6px 10px;font-size:10.5px;color:var(--pipem-blood);',
        '  background:color-mix(in srgb,var(--pipem-blood) 10%,transparent);',
        '  border-left:2px solid var(--pipem-blood);font-family:' + F_MONO + '}',

        '@keyframes pipem-wing-glow{0%,100%{opacity:.55}50%{opacity:1}}',

        // 减弱动效
        '@media (prefers-reduced-motion:reduce){',
        '  .pipem-sw .knb,.pipem-sw .trk,.pipem-btn,.pipem-flr-bar>i{transition:none}',
        '  .pipem-group>.pipem-gh::after{transition:none}',
        '  @keyframes pipem-wing-glow{0%,100%{opacity:.8}}',
        '}',
      ].join('')
      document.head.appendChild(el)
    }

    // ── 组件 ──────────────────────────────────────────────

    /**
     * 推杆开关。
     * 为什么不用原生 checkbox：原生那个小方块在深色底上几乎看不见，
     * 而且每个浏览器长得都不一样。这里保留 <input type=checkbox>
     * 做无障碍和键盘操作（真正的可聚焦元素还是它），只是把它透明化，
     * 视觉用同级的 .trk / .knb 画。
     * 判据：键盘 Tab 能聚焦、空格能切换（原生 input 天然支持）。
     */
    function Switch(props) {
      return E('span', { className: 'pipem-sw' },
        E('input', {
          type: 'checkbox',
          checked: props.checked !== false,
          onChange: (e) => props.onChange(e.target.checked),
        }),
        E('span', { className: 'trk', 'aria-hidden': 'true' }),
        E('span', { className: 'knb', 'aria-hidden': 'true' }),
      )
    }

    /**
     * 可折叠分区。
     * 为什么默认全展开：设置页的第一需求是「找得到那一项」，
     * 折叠起来要人先猜在哪一组。折叠是给人「看完了收起来」用的，
     * 不是用来省屏幕——这是设置页，不是仪表盘。
     * 判据：初次进入时所有组的项都可见。
     */
    function Group(props) {
      const [open, setOpen] = useState(true)
      return E('section', { className: 'pipem-group' + (open ? ' open' : '') },
        E('button', {
          type: 'button',
          className: 'pipem-gh',
          onClick: function () { setOpen(!open) },
          'aria-expanded': open ? 'true' : 'false',
        }, props.title),
        E('div', { className: 'pipem-gb' }, props.children),
      )
    }

    function Row(props) {
      return E('div', { className: 'pipem-row' },
        E('label', null,
          E('span', null, props.label),
          props.hint ? E('span', { className: 'hint' }, props.hint) : null,
        ),
        props.children,
      )
    }

    function PipemCard(props) {
      var scope = props.scope
      var ctx = props.ctx
      var t = props.t || function (k) { return k }

      var s0 = useState(null)
      var draft = s0[0], setDraft = s0[1]
      var s1 = useState('idle')
      var status = s1[0], setStatus = s1[1]

      useEffect(function () {
        // 样式注入失败不能连累数据加载（2026-12-02 查出来的）：
        // 之前 ensureStyles() 直接裸调，它里面用了 document.getElementById，
        // 在非 DOM 环境（或 DOM 还没就绪）会抛 TypeError，
        // 整个 effect 从这里中断，下面 setDraft 永远不执行，
        // 面板就永远是「…」——而且不报错、不空白，最难查的那种。
        // 判据：样式崩了，设置项仍然要能渲染出来（丑但不残）。
        try { ensureStyles() } catch (e) { console.warn(TAG + ' styles failed', e) }
        if (!scope) { setStatus('no-scope'); return }
        try {
          var snap = scope.getSnapshot ? scope.getSnapshot() : scope.snapshot
          var v = (snap && (snap.config || snap.value || snap)) || {}
          setDraft(Object.assign({}, v))
        } catch (e) { console.warn(TAG + ' read failed', e); setDraft({}) }
      }, [scope])

      function set(key, val) {
        if (!draft) return
        var next = Object.assign({}, draft); next[key] = val
        setDraft(next)
        if (scope && typeof scope.set === 'function') {
          try { scope.set(key, val) } catch (e) { console.warn(TAG + ' set failed', e) }
        }
      }

      if (!draft) return E('div', { className: 'pipem-root' }, E('p', { className: 'pipem-desc' }, '…'))

      function sw(key) {
        return E(Switch, { checked: ['llmAlpha','planTool','planSyncToTodo'].includes(key) ? draft[key] === true : draft[key] !== false, onChange: function (v) { set(key, v) } })
      }
      function txt(key, placeholder) {
        return E('input', {
          type: 'text',
          value: key === 'repetitionOptions' && typeof draft[key] === 'object'
            ? JSON.stringify(draft[key]) : draft[key] == null ? '' : draft[key],
          placeholder: placeholder || '',
          onChange: function (e) {
            var raw = e.target.value
            if (key === 'ta') {
              setDraft(Object.assign({}, draft, { ta: raw }))
              if (scope && typeof scope.set === 'function') scope.set(key, raw.split(/[,，;；\s]+/).filter(Boolean))
              return
            }
            if (key === 'repetitionOptions') {
              setDraft(Object.assign({}, draft, { repetitionOptions: raw }))
              try {
                var parsed = JSON.parse(raw.trim() || '{}')
                if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' ||
                  Object.values(parsed).some(function (v) { return !Number.isFinite(v) || v < 0 })) throw Error('invalid options')
                e.target.setCustomValidity('')
                if (scope && typeof scope.set === 'function') scope.set(key, parsed)
              } catch (error) { e.target.setCustomValidity('Invalid repetition options'); e.target.reportValidity() }
              return
            }
            set(key, raw)
          },
        })
      }
      function num(key) {
        return E('input', {
          type: 'number',
          value: key === 'repetitionOptions' && typeof draft[key] === 'object'
            ? JSON.stringify(draft[key]) : draft[key] == null ? '' : draft[key],
          onChange: function (e) { set(key, Number(e.target.value)) },
        })
      }

      return E('div', { className: 'pipem-root' },
        E('p', { className: 'pipem-desc' }, t('desc')),

        E(Group, { title: t('group.basic') },
          E(Row, { label: t('enabled'), hint: t('enabled.hint') }, sw('enabled')),
        ),

        E(Group, { title: t('group.bash') },
          E(Row, { label: t('bashTool'), hint: t('bashTool.hint') }, sw('bashTool')),
          E(Row, { label: t('bashPath'), hint: t('bashPath.hint') }, txt('bashPath', 'E:/Program Files/Git/bin/bash.exe')),
          E(Row, { label: t('bashTimeoutMs'), hint: t('bashTimeoutMs.hint') }, num('bashTimeoutMs')),
          E(Row, { label: t('bashMaxTimeoutMs'), hint: t('bashMaxTimeoutMs.hint') }, num('bashMaxTimeoutMs')),
        ),

        E(Group, { title: t('group.ledger') },
          E(Row, { label: t('ledgerTool'), hint: t('ledgerTool.hint') }, sw('ledgerTool')),
          E(Row, { label: t('autoRemind'), hint: t('autoRemind.hint') }, sw('autoRemind')),
          E(Row, { label: t('activeLearning'), hint: t('activeLearning.hint') }, sw('activeLearning')),
          E(Row, { label: t('autoLog'), hint: t('autoLog.hint') }, sw('autoLog')),
          E(Row, { label: t('autoCheck'), hint: t('autoCheck.hint') }, sw('autoCheck')),
          E(Row, { label: t('autoCheckEvery'), hint: t('autoCheckEvery.hint') }, num('autoCheckEvery')),
          E(Row, { label: t('warnAtRatio'), hint: t('warnAtRatio.hint') }, num('warnAtRatio')),
          E(Row, { label: t('haltAtRatio'), hint: t('haltAtRatio.hint') }, num('haltAtRatio')),
        ),

        E(Group, { title: t('group.heart') },
          E(Row, { label: t('heart'), hint: t('heart.hint') }, sw('heart')),
          E(Row, { label: t('name'), hint: t('name.hint') }, txt('name')),
          E(Row, { label: t('callUser'), hint: t('callUser.hint') }, txt('callUser')),
          E(Row, { label: t('memory'), hint: t('memory.hint') },
            E('select', {
              value: draft.memory || 'heart',
              onChange: function (e) { set('memory', e.target.value) },
            },
              E('option', { value: 'heart' }, 'heart'),
              E('option', { value: 'digest' }, 'digest'),
              E('option', { value: 'off' }, 'off'),
            )),
          E(Row, { label: t('digestChars'), hint: t('digestChars.hint') }, num('digestChars')),
          E(Row, { label: t('timeZone'), hint: t('timeZone.hint') }, txt('timeZone', 'Asia/Shanghai')),
          // 这三项以前连面板都没有（2026-11-29 审计补）：
          //   userGender  决定宪章里用「他」还是「她」，选错会一直错
          //   ta          哪些账号是你，本机界面不用填，接 IM 时才用
          //   repetitionOptions 复读检测的参数覆盖，JSON，平时留空
          E(Row, { label: t('userGender'), hint: t('userGender.hint') },
            E('select', {
              value: draft.userGender || '男',
              onChange: function (e) { set('userGender', e.target.value) },
            },
              E('option', { value: '男' }, '男'),
              E('option', { value: '女' }, '女'),
            )),
          E(Row, { label: t('ta'), hint: t('ta.hint') }, txt('ta', 'qq:123456')),
          E(Row, { label: t('repetitionOptions'), hint: t('repetitionOptions.hint') }, txt('repetitionOptions', '{}')),
        ),

        // 压缩与提醒（2026-11-29 审计补）。
        // 这三条是主链路的开关，之前一个都没暴露，只能在 cordis.patch.yml 里手改，
        // 等于「功能坏了也关不掉、想调也调不了」。
        E(Group, { title: t('group.compact') },
          E(Row, { label: t('compactionGuard'), hint: t('compactionGuard.hint') }, sw('compactionGuard')),
          E(Row, { label: t('resumeChars'), hint: t('resumeChars.hint') }, num('resumeChars')),
          E(Row, { label: t('autoCompactAtHalt'), hint: t('autoCompactAtHalt.hint') }, sw('autoCompactAtHalt')),
        ),

        E(Group, { title: t('group.notice') },
          E(Row, { label: t('reviewHours'), hint: t('reviewHours.hint') }, num('reviewHours')),
          E(Row, { label: t('repetitionGuard'), hint: t('repetitionGuard.hint') }, sw('repetitionGuard')),
          E(Row, { label: t('recentSummaries'), hint: t('recentSummaries.hint') }, num('recentSummaries')),
          E(Row, { label: t('llmAlpha'), hint: t('llmAlpha.hint') }, sw('llmAlpha')),
        ),

        E('div', { className: 'pipem-bar' },
          E('span', { className: 'pipem-status' }, status === 'no-scope' ? 'no config scope' : ''),
        ),
      )
    }

    // ── 布局：十个质点的位置 ────────────────────────────────
    // 坐标系 0..100 见方。从下往上：第 1 个阶段在 Malkuth（最下、最左偏右）。
    // 三个柱子：严厉（左）、温和（右）、意识（中）。
    // 坐标取自卡巴拉生命之树的经典排布，不是随手摆的。
    /**
     * 树的布局（2026-12-02 改成动态算）。
     *
     * 之前是一张写死的坐标表 + 一套写死的字号，问题在于：
     * 面板宽度会变、阶段会有 0 个到 10 个、标签长短不一，
     * 写死的值只能对某一个尺寸好看，换个宽度就挤。
     * ta 说「能动态加动态，不要变成关怀模式」——就是别靠把字调小硬塞。
     *
     * 现在按顺序算：
     *   1. 视图宽度固定 100（SVG 用户单位），高度由「行数 × 行高」推出来
     *   2. 行高由「节点直径 + 标签高 + 呼吸」算，标签高度跟字号走
     *   3. 三根柱子 x 的位置按画布宽留边算
     *   4. 字号按视图宽度反推：目标屏幕上约 10px，除以换算比
     *
     * 关键：所有尺寸都来自「有多少阶段」这个真实数据，
     * 加一个阶段树就长高一行，不会把现有的挤烂。
     */

    // 十个质点的名字和所属柱子。坐标由 layoutTree 现算，这里不存位置。
    // 为什么单独一张表：名字是固定知识（生命之树的十个 Sephirah），
    // 位置是布局结果——两者生命周期不同，混在一起的话，
    // 想在别的尺寸下换布局就得连名字一起抄一遍。
    // row 是关键：生命之树**不是十个质点一人一行**。
    // 真实结构是七个横向层，中间几层左右各一个质点：
    //   row0 Malkuth（中）
    //   row1 Yesod（中）
    //   row2 Hod（左）+ Netzach（右）
    //   row3 Tiferet（中）
    //   row4 Gevurah（左）+ Chesed（右）
    //   row5 Binah（左）+ Chokhmah（右）
    //   row6 Kether（中）
    // 之前我漏了这个，按 i 直接当行号排——于是 Hod 和 Netzach 一高一低
    // 交替排成一条斜线，十行拉满整个高度。ta 说「质点位置有点怪」就是这个：
    // 那不是生命之树的形状，是一串摊开的点。
    // 七个层还有一个好处：十个阶段只占 7 行高度，一页放得下更容易。
    const TREE_NODES = [
      { i: 0, he: 'Malkuth',  zh: '王国', pillar: 'mid',   row: 0 },
      { i: 1, he: 'Yesod',    zh: '基础', pillar: 'mid',   row: 1 },
      { i: 2, he: 'Hod',      zh: '荣耀', pillar: 'left',  row: 2 },
      { i: 3, he: 'Netzach',  zh: '胜利', pillar: 'right', row: 2 },
      { i: 4, he: 'Tiferet',  zh: '美丽', pillar: 'mid',   row: 3 },
      { i: 5, he: 'Gevurah',  zh: '严厉', pillar: 'left',  row: 4 },
      { i: 6, he: 'Chesed',   zh: '慈悲', pillar: 'right', row: 4 },
      { i: 7, he: 'Binah',    zh: '理解', pillar: 'left',  row: 5 },
      { i: 8, he: 'Chokhmah', zh: '智慧', pillar: 'right', row: 5 },
      { i: 9, he: 'Kether',   zh: '王冠', pillar: 'mid',   row: 6 },
    ]

    // 三根柱子的相对位置（0..1），乘宽度就是 x。
    //
    // 左右柱子不能贴边：标签是居中对齐的，CHOKHMAH / NETZACH 有 8-9 个字母，
    // 半径 34px、字号 21px 时，标签宽度约 21*0.6*9 ≈ 113px，
    // 一半就是 57px。如果柱子放在 0.185W（340px 时 63px），
    // 左边只剩 63-57 = 6px 余量，稍窄一点就被切掉。
    // 按最大标签宽度反解：柱子离边至少 0.5*maxLabel + 4。
    // 取 0.235 / 0.765，340px 时左右是 80px / 260px，两边各留 80px。
    const PILLAR_RATIO = { left: 0.235, mid: 0.5, right: 0.765 }

    /**
     * 算命点在哪。**按真实像素算，不用抽象单位。**
     *
     * 这一版是第四次改布局，前三次都错在同一个地方：用一个假的坐标系
     * （viewBox 宽固定 100），再让浏览器放大到容器宽度。
     * 340px 宽时放大 3.4 倍还算正常；ta 把侧栏拉到 855px，
     * 就变成放大 8.5 倍——节点直径从 42px 涨到 105px，一屏只放得下半个树。
     * 我盯着那张图找了三轮字号问题，其实字号一直是对的。
     *
     * 所以现在反过来：先拿到容器的真实像素（宽 w、一屏能用的高 h），
     * 直接在这个像素空间里排。viewBox 就等于像素尺寸，绝不缩放。
     * 「一页放得下」和「动态」从此不打架：
     *   - 行数少 → 半径按上限给，树居中，上下留白
     *   - 行数多 → 半径收到刚好塞进 h，但**不小于 MIN_R**（读不清的下限）
     *   - 收到下限还塞不进 → 让它溢出滚动，不许再缩
     * 最后那条是关键：MIN_R 之前的所有收缩都由几何算出来，不是手调魔数。
     *
     * @param {number} count 行数（1..10）
     * @param {object} box { w, h } 可用像素；不给就退化成默认值
     */
    function layoutTree(count, box) {
      // count 是「阶段数」，不是「行数」。
      // 行数由 TREE_NODES 的 row 字段算：前 count 个质点用到第几行就是几行。
      // 十个质点只占 7 行——这是生命之树的真实结构，也是「一页放得下」的关键。
      const used = Math.max(1, Math.min(10, Math.floor(count || 0)))
      const lastRow = used <= 0 ? 0 : (TREE_NODES[used - 1] && TREE_NODES[used - 1].row) || 0
      const rows = lastRow + 1
      const b = box || {}
      // 没量到尺寸时的兜底：让预览和测试也能跑。
      //
      // 这两个数不是随便定的：右侧栏默认宽度约 415px，
      // 面板内容区（去掉顶栏、目标块、图例）约 520px 高。
      // 之前写 340x520，宽度偏窄——预览里量不到尺寸时会排出
      // 一棵比真实窄的树，看着和真界面不像，容易误判。
      //
      // 但真实渲染**永远**走量到的值（effect 里 getBoundingClientRect +
      // clientHeight），兜底只在首帧和静态预览里出现。
      // 兜底值改成和真实右侧栏一致的 311 宽（bd 宽 339 减 padding 28）。
      // 415 是我早先拍脑袋的「侧栏宽」，真实的 .pipem-bd-tree 内容宽是 311。
      // 用错的兜底值会让首帧排版和最终排版差一圈，看起来像抖一下。
      const W = Math.max(160, b.w || 311)
      const H = Math.max(200, b.h || 520)

      // 可读下限：屏幕上真的能认。这个下限是硬的。
      const MIN_FONT = 10

      // 行高构成（ta 2026-12-02 的一句话定下来的：
      // 「又不是一定要圆，有这个架构就行」）：
      //
      // 圆节点的行高要吃 2r（上下各半个圈），十个阶段在 340px 窄栏里
      // 怎么排都要 550px 以上。改成菱形/方块以后，节点竖向只占半径，
      // 行高从 2.975r 降到 1.975r，省下整整一个半径给标签。
      // 树的结构感不在「圆不圆」，在连线、柱子和层级——那些一样都在。
      const gapPx = 4
      // 节点竖向半高 = r；标签在节点下方，占 font*1.3
      // rowH = r（上半）+ r（下半）+ 标签 + 缝
      const rowHOf = function (r, f) { return 2 * r + f * 1.15 + gapPx }

      // 反解半径：n 行塞进 H 时 r 的上限。
      // 字跟着 r 走（latin = r*0.62），所以 rowH 可以写成 r 的函数：
      //   rowH = 2r + r*0.62*1.3 + gap = r*2.806 + gap
      //   n * (2.806r + gap) + 2gap <= H
      const ROW_K = 2 + 0.62 * 1.15
      const rFit = function (n) {
        const num = H - (n + 2) * gapPx
        return num > 0 ? num / (ROW_K * n) : 0
      }

      // 半径上限：分两个约束取小
      //   1. 横向：三根柱子之间要留缝，r 不能超过柱距的约 1/3.2
      //   2. 纵向：rFit 已经保证 n 行塞得进 H
      //
      // 上一版写死 Math.min(W*0.09, 34)，于是阶段少的时候半径卡在 34px：
      // 1 阶段时内容块只有 94px，画布 470px，上面下面各空 188px —— 80% 是空白。
      // 那正是 ta 说的「空白部分不均衡（比较多）」。
      //
      // 现在让上限跟着「填满画布」走：阶段少就画大点，把空间用掉。
      // 横向：三根柱子把画布分成两段，每段宽 = W*(0.5-0.235) = 0.265W。
      // 相邻两列各一个节点，两个半径加起来要小于段宽，否则左右会撞。
      // 留 30% 余量给标签（标签比节点宽）。
      const pillarGap = W * (PILLAR_RATIO.mid - PILLAR_RATIO.left)
      // 但左右两列之间是错开的（Hod 和 Netzach 同层，Tiferet 在中间层），
      // 同层相邻的两个节点实际只出现在 row2/4/5，
      // 真正会撞的是「左列节点 vs 中列节点」——它们的水平距离就是 pillarGap。
      // 两个菱形半宽各 s=r*0.82，加上标签半宽（最长的名字约 0.5*8*字号），
      // 留给节点的份额可以放宽到 pillarGap*0.5 减标签。
      const labelHalfMax = MIN_FONT * 0.62 * 9 / 2   // CHOKHMAH 9 字母
      const rByWidth = Math.max(MIN_FONT, (pillarGap - labelHalfMax) * 0.62)
      // 填满纵向：解 rFit 反过来求「刚好占满 H」的半径就是 rFit(rows) 本身，
      // 所以这里只需给一个横向安全上限即可。
      const rCap = Math.min(rByWidth, H * 0.42)
      const rMinForFont = MIN_FONT / 0.62
      let radius = Math.max(rMinForFont, Math.min(rCap, rFit(rows)))

      const font = {
        index: Math.max(MIN_FONT, radius * 0.95),
        latin: Math.max(MIN_FONT, radius * 0.62),
        // 长名字跟主字号同一个下限，不再单独缩小——
        // 缩下去就是 9px，读不清。改由 TreeNode 按宽度决定要不要换行。
        latinLong: Math.max(MIN_FONT, radius * 0.48),
        zh: Math.max(MIN_FONT, radius * 0.6),
      }

      // 标签基线：节点下边缘再下去一个字
      const labelGap = radius + font.latin * 1.25
      // 行高跟 rowHOf 一致（用实际字号，因为字号有下限，可能大于 r*0.62）
      const rowH = rowHOf(radius, font.latin)

      // 真实内容高度。
      //
      // 上一版写 rows * rowH —— 相当于给「几行」算了「几整行」的高度，
      // 但第一个节点上方只需要半径（不是整行），最后一行下方只需要标签，
      // 于是 contentH 比实际画出来的高出一整行还多。
      // 多算的部分全被当成「剩余空间」去居中，结果就是上留白少、下留白多，
      // 看着下重上轻（ta 说的「空白部分不均衡」）。
      //
      // 实际占的高度：
      //   最上一行节点的顶  = top - radius
      //   最下一行的标签底  = top + (rows-1)*rowH + labelGap + 字降部
      // 内容块的底端 = 最下一行的标签基线。
      // 不再额外加降部：一是降部已经包含在 labelGap 里（它是「圈下沿到基线」），
      // 二是我在测量端又加了一次，两边各加一次就变成底比顶多 30 多 px。
      // 判据：顶部留白 == 底部留白。
      //
      // 内容块从「最上一行节点的顶」量到「最下一行的标签基线」：
      //   radius        （最上一行圆心到它的顶）
      //   (rows-1)*rowH （行距）
      //   labelGap      （最下一行圆心到标签基线）
      // 上一版写 2*radius，等于把最上一行当成整行算，多出一个半径——
      // 那一个半径全跑到下留白里去，就是「下重上轻」的来源。
      const realH = radius + (rows - 1) * rowH + labelGap
      // top 是「最上一行圆心的 y」。
      // 上方留白 = top - radius（节点顶到画布顶）。
      // 下方留白 = height - (top + (rows-1)*rowH + lastLabelBottom)。
      // 两者要相等 → top 解出来就是下面这个式子，不再加 gapPx。
      // 上一版多加了 gapPx，于是底总比顶多 2*gapPx + 降部，看着下重上轻。

      // 画布高：
      //   内容比一屏矮 → 用一屏高度，多的空间上下均分（树居中，不贴边）
      //   内容比一屏高 → 用内容高度，外层滚动
      // 画布高 = 容器高。内容在里面居中，上下留白相等。
      // 只有内容真的比容器高（阶段太多塞不下）时才按内容高走，外层滚动。
      const height = Math.max(realH, H)
      // 居中用的是「真实内容高」，不是多算的 contentH
      const extra = Math.max(0, H - realH)
      // 上下留白严格相等：先把「内容块」整体居中，再定位最上一行圆心。
      const top = extra / 2 + radius

      const xOf = function (pillar) {
        return W * (PILLAR_RATIO[pillar] ?? 0.5)
      }
      const yOf = function (i) {
        // 最下面一个（i=0）在最底，往上每行加 rowH
        return top + (rows - 1 - i) * rowH
      }

      const nodes = []
      for (let i = 0; i < used; i++) {
        const meta = TREE_NODES[i]
        if (!meta) break
        nodes.push({
          i: i,
          he: meta.he,
          zh: meta.zh,
          pillar: meta.pillar,
          row: meta.row,
          x: xOf(meta.pillar),
          // y 由真实行号给，不是下标。这是这次改动的核心。
          y: top + (rows - 1 - meta.row) * rowH,
        })
      }

      const pillars = ['left', 'mid', 'right'].map(xOf)

      return {
        nodes, rows, pillars,
        width: W,
        height,
        contentH: realH,
        overflow: realH > H + 0.5,
        rowGap: rowH,
        font, radius, labelGap,
        // 柱子的上下端点：从最上一行的节点顶到最下一行的字底
        spanTop: top - radius,
        spanBottom: top + (rows - 1) * rowH + labelGap + font.latin * 0.4,
        // 行数（不是阶段数）也要露出来，测试和调用方要能分开这两个数
        rowCount: rows,
        fitR: rFit(rows), rCap,
      }
    }

    // 连线：生命之树的标准路径（22 条中取主要的 17 条，够表达"往上走"）
    const EDGES = [
      [0, 1], [0, 2], [0, 3], [0, 4],        // Malkuth 往上四条
      [1, 2], [1, 3], [1, 4],                 // Yesod
      [2, 4], [2, 5], [2, 7],                 // Hod
      [3, 4], [3, 6], [3, 8],                 // Netzach
      [4, 5], [4, 6], [4, 9],                 // Tiferet
      [5, 7], [5, 9],                         // Gevurah
      [6, 8], [6, 9],                         // Chesed
      [7, 9], [8, 9],                         // 顶上两个
    ]

    const PALETTE = {
      pending:     { ring: 'var(--dsw-alias-border-l2, #3a3f46)', glow: 'transparent', text: 'var(--dsw-alias-label-secondary, #9aa0a6)' },
      in_progress: { ring: 'var(--dsw-alias-brand-primary, #4c8dff)', glow: 'var(--dsw-alias-brand-primary, #4c8dff)', text: 'var(--dsw-alias-label-primary, #e8eaed)' },
      blocked:     { ring: 'var(--dsw-alias-state-error-primary, #f14c4c)', glow: 'var(--dsw-alias-state-error-primary, #f14c4c)', text: 'var(--dsw-alias-state-error-primary, #f14c4c)' },
      done:        { ring: 'var(--dsw-alias-state-success-primary, #3fb950)', glow: 'var(--dsw-alias-state-success-primary, #3fb950)', text: 'var(--dsw-alias-state-success-primary, #3fb950)' },
      empty:       { ring: 'var(--dsw-alias-border-l1, #2a2e33)', glow: 'transparent', text: 'var(--dsw-alias-label-tertiary, #6b7075)' },
    }

    /**
     * 主视图：真树状图（2026-12-02 ta 的要求）。
     *
     * 上一版是清单，理由是「340px 放不下十个质点」。ta 说还是要树。
     * 所以这次按 340px 重新设计，不是照搬他给的样本尺寸：
     *
     * 版式（自上而下 = 从 Kether 到 Malkuth，意图从抽象落到具体）：
     *   1. 顶栏：最终目标（Objective），这是整张图的起点
     *   2. 图例：四条度量各代表什么
     *   3. 树主体：SVG，十个质点 + 层级连线 + 耦合虚线
     *   4. 节点上：序号、拉丁名、完成度环、可信度小字、难度色阶
     *
     * 为什么这个高度够：viewBox 用 100×176（比之前 100×104 高），
     * 因为要放得下「名字 + 三个度量」。比例锁死不拉伸——
     * 上一版就是被容器纵向拉爆，文字成了鬼影。
     */
    function Tree(props) {
      const { tree, onPick, picked, renderDetail, activeId } = props
      if (!tree) return E('div', { className: 'pipem-empty' }, '还没有计划')
      const seals = tree.seals || []
      const byIndex = new Map(seals.map((x) => [x.index, x]))
      const s = tree.stats || { total: 0, done: 0, ratio: 0 }
      const pct = Math.round((s.ratio || 0) * 100)
      const used = seals.filter(function (x) { return x.used })
      const fruited = used.filter(function (x) { return x.fruited }).length

      // 耦合连线：从 seal.metrics.coupling.dependsOn 取，转成质点下标
      // 兼容两种情况：依赖的是阶段 id（p1）或已经是质点下标
      const idToIndex = new Map()
      seals.forEach(function (x) { if (x.used && x.id) idToIndex.set(x.id, x.index) })
      const couplingEdges = []
      seals.forEach(function (x) {
        if (!x.used || !x.metrics) return
        const deps = (x.metrics.coupling && x.metrics.coupling.dependsOn) || []
        for (const dep of deps) {
          const from = idToIndex.has(dep) ? idToIndex.get(dep) : null
          if (from !== null && from !== x.index) {
            couplingEdges.push([from, x.index])
          }
        }
      })

      // 布局：先用「还没量到」的兜底值算一份，量到真实尺寸后立刻重算。
      // 为什么要量：侧栏是用户自己能拉的，340px 和 855px 差 2.5 倍。
      // 之前用固定 viewBox + 浏览器缩放，宽度一变节点就跟着胀，
      // 855px 时一屏只放得下半个树（2026-12-02 实测）。
      const maxIndex = used.reduce(function (m, x) {
        return Math.max(m, Number.isFinite(x.index) ? x.index : 0)
      }, -1)
      // 传给 layoutTree 的是「阶段数」，不是行数。
      // 生命之树的十个质点只占 7 行（Hod/Netzach、Gevurah/Chesed、
      // Binah/Chokhmah 各共一层），行数由布局内部按 row 字段算。
      const stageCount = maxIndex + 1

      const boxRef = useRef(null)
      const [box, setBox] = useState(null)
      // 悬停哪个质点：显示 tooltip 用。null 表示没悬停。
      // 单独存一个 state 而不是写进 picked——悬停是「看一眼」，
      // 点选是「固定看这个」，两者不该互相覆盖。
      const [hover, setHover] = useState(null)

      // 量容器可用空间。用 ResizeObserver 而不是只听 window.resize：
      // 侧栏拖动时窗口尺寸不变，只有容器在变。
      //
      // 量的是**外层内容区**（.pipem-bd-tree），不是树自己的外框。
      // 量自己会成环：自己的高度是布局算出来的，再拿它当输入，
      // 一次抖动就能让树越缩越小或者越撑越大。
      useEffect(function () {
        const el = boxRef.current
        if (!el) return
        const measure = function () {
          const r = el.getBoundingClientRect()
          if (r.width < 40) return
          // 高度：这个元素在视口里还剩多少。
          // 减去固定占用（顶栏 + 目标 + 图例 + 详情），留一点余量，
          // 目标是「不被外层滚动条逼着往下拖」。
          // 高度：**直接量这个容器自己的内容高度**，不猜。
          //
          // 上一版是 window.innerHeight - rect.top - 134，那个 134 是我
          // 按「顶栏34 + 目标52 + 图例24 + padding24」估的。
          // ta 的截图里树只占了上半截、下面空一大块，就是因为估错了：
          // 真实占用比 134 小得多，我却按 134 去缩，等于凭空扣掉一截。
          //
          // .pipem-bd-tree 是 flex:1 + min-height:0 的，它自己就有确定的
          // 高度（父容器减去顶栏）。量它本身，再减掉里面其他元素
          // （目标块、图例、展开的详情）实际占的高度，剩下的全给树。
          // 这些子元素用 offsetHeight 量是真实的，不是估值。
          // 直接量树框自己的盒子。
          //
          // SVG 是绝对定位的，不参与流，所以树框的高度完全由 flex 分配，
          // 不会被内容撑大 —— 这就打断了「量高度 → 排布局 → 撑高容器」
          // 那个环。之前所有估「可用高度」的做法都是在绕这个环，绕不准。
          const w = Math.round(r.width)
          const h = Math.round(r.height)
          if (w < 40 || h < 40) return
          setBox({ w: w, h: h })
        }
        measure()
        if (typeof ResizeObserver === 'function') {
          const ro = new ResizeObserver(measure)
          ro.observe(el)
          return function () { ro.disconnect() }
        }
        window.addEventListener('resize', measure)
        return function () { window.removeEventListener('resize', measure) }
      }, [])

      const LAY = layoutTree(stageCount, box)
      // 下标 → 布局节点。连线查坐标用这个，比按下标猜安全。
      const nodeAt = new Map(LAY.nodes.map(function (n) { return [n.i, n] }))

      // 悬停的那个节点 + 它对应的 seal。两个都要：
      // 节点给坐标（浮层贴哪儿），seal 给内容（显示什么）。
      const hoverNode = hover ? (LAY.nodes.find(function (n) { return n.he && byIndex.get(n.i) && byIndex.get(n.i).id === hover }) || null) : null
      const hoverSeal = hoverNode ? byIndex.get(hoverNode.i) : null

      return E('div', { className: 'pipem-shell' },
        // ── 顶栏：最终目标 ──
        E('div', { className: 'pipem-hd' },
          E('span', { className: 'pipem-hd-t' }, 'Tree of Life'),
          E('span', { className: 'pipem-hd-f' },
            used.length + '/10', E('em', null, '│'),
            s.done + '/' + s.total, E('em', null, '│'),
            E('b', null, pct + '%'),
          ),
        ),
        E('div', { className: 'pipem-bd pipem-bd-tree' },
          // 最终目标：整张图的存在理由，给它最重的字号
          E('div', { className: 'pipem-goal' },
            E('div', { style: { minWidth: 0, flex: 1 } },
              E('span', { className: 'pipem-goal-k' }, 'Objective'),
              E('div', { className: 'pipem-goal-v' }, tree.goal || '（还没设目标）'),
            ),
          ),

          // 树主体。
          //
          // 这里挂 ref 用于量尺寸。svg 的 viewBox 就是真实像素，
          // preserveAspectRatio 设 none —— 因为我们按 1:1 算的，
          // 不存在需要保持比例缩放的余地。width/height 直接用数字，
          // 不用 100%/auto：那两样都会让浏览器再套一层缩放，
          // 而「再套一层缩放」正是前三版布局失败的原因。
          E('div', {
            className: 'pipem-tree-wrap' + (LAY.overflow ? ' is-overflow' : ''),
            ref: boxRef,
          },
            E('svg', {
              viewBox: '0 0 ' + LAY.width + ' ' + LAY.height,
              // 宽高都用 100%，让 SVG 盒子永远等于容器。
              //
              // 之前写 width: LAY.width / height: LAY.height（数字），
              // 那等于把「量出来的尺寸」当成盒子的固有大小时——
              // 量不到尺寸时（静态渲染、首帧、容器还是 0 宽）就退回兜底
              // 340x520，于是树盒子只有 520 高、容器 731，下面空 211。
              // ta 的截图就是这个。
              //
              // 现在盒子永远 100%，viewBox 才是坐标系。这样：
              //   - 量到了 → viewBox = 真实像素，1 单位 = 1px，不缩放
              //   - 没量到 → viewBox = 兜底值，浏览器按 none 拉伸填满
              //     会略变形，但至少不会空一块，而且下一帧量到就修正
              width: '100%',
              height: '100%',
              // xMidYMid meet 是默认值，明确写出来更好读。
              // 不去用 preserveAspectRatio="none" 硬拉伸——
              // 实测在 Chrome 里 align 读回来还是 1/xMidYMid，说明
              // 这个属性的解析路径不可靠，靠它拉伸会让节点横向压扁
              // （scaleX 0.749 / scaleY 1.005，我量到过）。
              //
              // 正确做法：让 viewBox 的宽高比**天然等于**盒子比例。
              // 也就是布局必须用真实容器尺寸（下面 measure 里量到的），
              // 而不是兜底值。这样 meet 也不会裁任何东西。
              preserveAspectRatio: 'xMidYMid meet',
              style: { display: 'block' },
              // 说明里报阶段数（节点数），不是行数——行数是内部概念，
              // 10 个阶段只占 7 行，写成「7 个 Sephirah」会让人以为少画了
              'aria-label': `Tree of Life：${LAY.nodes.length} 个 Sephirah，共 ${LAY.rowCount} 层，含耦合连线与四项度量`,
            },
              // 三根柱子：上端到最上面节点的圈顶，下端到最下面节点的字底。
              // 不用 padTop/padBottom——那两个是「行」的留白，
              // 跟柱子该画多长不是一回事（之前混着用，柱子会戳出画面）。
              LAY.pillars.map(function (x, k) {
                return E('line', {
                  key: 'p' + k, x1: x, y1: LAY.spanTop, x2: x, y2: LAY.spanBottom,
                  stroke: 'var(--pipem-line, #2a2320)',
                  strokeWidth: 1, opacity: 0.3,
                })
              }),

              // 层级连线（生命之树的标准 22 条路径）。
              // 只画两端都存在的——多出来的那半边没节点，画了就是悬空线。
              EDGES.map(function (pair) {
                const a = pair[0], b = pair[1]
                const na = nodeAt.get(a), nb = nodeAt.get(b)
                if (!na || !nb) return null
                const da = byIndex.get(a), db = byIndex.get(b)
                const walked = da && db && da.used && db.used &&
                  (da.status === 'done' || db.status === 'done')
                // 一个完整的 dash 周期 = 实线段 + 空隙。
                // 动画位移必须正好等于它，循环才无接缝。
                // 取整避免浮点累积，且不小于 6 免得碎成点。
                const seg = Math.max(3, Math.round(LAY.radius * 0.34))
                const dashCycle = seg * 2
                return E('line', {
                  key: `e${a}-${b}`,
                  className: walked ? 'flow' : undefined,
                  x1: na.x, y1: na.y, x2: nb.x, y2: nb.y,
                  stroke: walked ? 'var(--pipem-toxic, #3f9c72)' : 'var(--pipem-line, #2a2320)',
                  strokeWidth: walked ? Math.max(1.6, LAY.radius * 0.13) : 1,
                  strokeDasharray: walked ? `${seg} ${seg}` : '2 3',
                  // 动画走这个变量：周期跟 dash 一起算出来，两边永远一致
                  style: walked ? { '--pipem-dash': dashCycle + 'px' } : undefined,
                  opacity: walked ? 0.85 : 0.4,
                })
              }),

              // 耦合连线：走一条弯的虚线，和层级线区分开
              // 用 quadratic 弯过去，两根直都直的话会跟层级线糊在一起
              couplingEdges.map(function (pair, k) {
                const a = nodeAt.get(pair[0]), b = nodeAt.get(pair[1])
                if (!a || !b) return null
                // 控制点：在中点向外推，推的方向按两点相对位置定。
                // 弯多少由行高给，不写死——行高变了弯度自动跟上。
                const mx = (a.x + b.x) / 2
                const my = (a.y + b.y) / 2
                const dx = b.x - a.x
                const dy = b.y - a.y
                const len = Math.sqrt(dx * dx + dy * dy) || 1
                const bow = LAY.rowGap * 0.32
                const cx = mx + (-dy / len) * bow
                const cy = my + (dx / len) * bow
                return E('path', {
                  key: `c${pair[0]}-${pair[1]}-${k}`,
                  d: `M${a.x} ${a.y} Q${cx} ${cy} ${b.x} ${b.y}`,
                  fill: 'none',
                  stroke: 'var(--pipem-rust, #d98218)',
                  strokeWidth: LAY.radius * 0.28,
                  strokeDasharray: `${LAY.radius * 1.0} ${LAY.radius * 0.7}`,
                  opacity: 0.55,
                  'aria-hidden': 'true',
                })
              }),

              // 节点。delay 让它们从下往上一个个亮起来——像显像管逐行扫出来。
              // 用索引算延迟而不是随机，这样同一份数据每次打开的顺序一致，
              // 看起来像「树在生长」而不是「一堆东西在乱闪」。
              LAY.nodes.map(function (n) {
                const d = byIndex.get(n.i) || { used: false, status: 'empty' }
                return E(TreeNode, {
                  key: n.i, node: n, lay: LAY, delay: n.i * 0.055,
                  data: d,
                  picked,
                  // 活跃质点：常亮外框，不用鼠标也能一眼看到「现在在做哪个阶段」
                  active: activeId != null && d.id === activeId,
                  hovering: hover === d.id,
                  onPick,
                  onHover: function (id) { setHover(id) },
                })
              }),
            ),
          ),

          // 悬停详情浮层。
          //
          // 为什么用 HTML 浮层而不是 SVG 里的 <text>：
          // SVG 文本不能自动换行，也不能带小标题结构，
          // 而这里要显示「阶段名 + 四项度量 + 任务数」四五行内容。
          // 浮层绝对定位在树容器里，不挡鼠标（pointer-events:none），
          // 否则鼠标移到浮层上会触发 mouseleave，tooltip 自己闪掉。
          hoverNode ? E(Tooltip, { seal: hoverSeal, lay: LAY, node: hoverNode }) : null,

          // 度量图例：告诉人那三个小标识是什么意思
          E('div', { className: 'pipem-legend pipem-legend-tree' },
            E('span', null, E('i', { className: 'ring' }), '完成'),
            E('span', null, E('i', { className: 'dot' }), '可信'),
            E('span', null, E('i', { className: 'diff' }), '难度'),
            E('span', null, E('i', { className: 'link' }), '耦合'),
            E('span', { style: { marginLeft: 'auto', color: 'var(--pipem-toxic)' } },
              '◆ ' + fruited),
          ),

          // 展开的详情（点节点后出现在树下面）
          picked && renderDetail ? renderDetail(picked) : null,
        ),
      )
    }

    /**
     * 悬停详情：鼠标停在质点上时贴出来的小卡片。
     *
     * 只放「树上画不下的那些」：阶段全名、四项度量的具体百分比、
     * 任务/待办数量、卡在哪。序号、拉丁名、状态色图上已经有了，不重复。
     *
     * 定位策略：贴在节点右侧，靠右太近就翻到左侧。
     * 不做上下翻转——树高度可控，纵向溢出由外层滚动兜住，
     * 而横向翻到左边是必须的（右侧的 CHESED / NETZACH 会顶出画面）。
     */
    function Tooltip(props) {
      const { seal, lay, node } = props
      if (!seal || !node) return null
      const mt = seal.metrics || {}
      const pct = function (x) { return Math.round((x || 0) * 100) }
      const tasks = seal.tasks || []
      const doneTasks = tasks.filter(function (t) { return t.status === 'done' }).length
      const todos = tasks.reduce(function (a, t) { return a + (t.todos || []).length }, 0)
      const doneTodos = tasks.reduce(function (a, t) {
        return a + (t.todos || []).filter(function (d) { return d.done }).length
      }, 0)

      // 横向：默认贴右，右边放不下就翻到左
      const PAD = 12
      const CARD = 178
      const flip = node.x + lay.radius + CARD + PAD > lay.width
      const left = flip
        ? Math.max(PAD, node.x - lay.radius - CARD - 6)
        : Math.min(lay.width - CARD - PAD, node.x + lay.radius + 6)
      // 纵向：以节点为中心，上下各一半；顶部溢出就贴顶
      const top = Math.max(PAD, node.y - 46)

      return E('div', {
        className: 'pipem-tip',
        style: { left: left + 'px', top: top + 'px', width: CARD + 'px' },
        // 浮层绝不接鼠标事件：接了就会触发节点的 mouseleave，自己把自己关掉
        'aria-hidden': 'true',
      },
        E('div', { className: 'tip-h' },
          E('span', { className: 'tip-no' }, String(seal.index + 1).padStart(2, '0')),
          E('span', { className: 'tip-lat' }, seal.seal.he.toUpperCase()),
        ),
        E('div', { className: 'tip-name' }, seal.name || '（无名阶段）'),
        E('div', { className: 'tip-metrics' },
          E('span', null, E('b', null, pct(mt.completion && mt.completion.value) + '%'), ' 完成'),
          E('span', null, E('b', null, pct(mt.confidence && mt.confidence.value) + '%'), ' 可信'),
          E('span', null, E('b', null, pct(mt.difficulty && mt.difficulty.value) + '%'), ' 难度'),
        ),
        E('div', { className: 'tip-counts' },
          '任务 ' + doneTasks + '/' + tasks.length,
          E('em', null, '│'),
          '待办 ' + doneTodos + '/' + todos,
        ),
        // 只在可信度低的时候给理由，正常阶段不啰嗦
        (mt.confidence && mt.confidence.reasons && mt.confidence.reasons.length > 0 &&
          mt.confidence.value < 1)
          ? E('div', { className: 'tip-why' }, mt.confidence.reasons.slice(0, 2).join('；'))
          : null,
      )
    }

    /**
     * 树上的一个节点。
     *
     * 信息分三层，从小到大：
     *   圈里：序号（第几个阶段）
     *   圈上：完成度环（弧长 = 完成率）
     *   圈下：拉丁名 + 可信度点 + 难度色阶
     * 为什么不把四项都写成数字：340px 宽的图里塞十组数字会糊。
     * 数字放详情，图上只给「一眼能比」的形态。
     */
    function TreeNode(props) {
      const { node, data, onPick, picked, lay, delay, active, hovering, onHover } = props
      const used = data.used
      const mt = used ? (data.metrics || {}) : null
      // 半径和字号全部从布局拿，不在节点里写死。
      // 之前这里写死 r=5.4、字体 5.6/4.6/4.0/3.4，
      // 结果外层怎么算都没用——节点自己那一份才是最终画出来的。
      const r = lay.radius
      const F = lay.font

      // 状态色
      const stColor = !used ? 'var(--pipem-line, #2a2320)'
        : data.status === 'done' ? 'var(--pipem-toxic, #3f9c72)'
        : data.status === 'blocked' ? 'var(--pipem-blood, #c2453a)'
        : data.status === 'in_progress' ? 'var(--pipem-rust, #d98218)'
        : 'var(--pipem-line-hot, #4a3a2c)'

      // 完成度比例（画成菱形外框的一段虚线，不再用圆环周长）
      const ratio = used && mt && mt.completion ? mt.completion.value : 0

      // 可信度：画成一个小点的亮度（越可信越亮）。
      // 不写百分比是因为图上没地方，而且「亮不亮」比「87%」更容易比。
      const conf = used && mt && mt.confidence ? mt.confidence.value : 0
      const confOpacity = 0.25 + conf * 0.75

      // 难度：节点左侧一条竖条，高度 = 难度，最长不超过一个半径。
      // 放在左边是为了不跟完成度环抢右边。
      const diff = used && mt && mt.difficulty ? mt.difficulty.value : 0
      const diffH = r * 0.38 + diff * r * 1.6

      // 标签字号：跟下面画 <text> 用的必须是同一个表达式，
      // 否则「估算宽度」和「实际画出来的宽度」对不上，绿点还是会错位。
      const labelFont = node.he.length > 7 ? F.latinLong
        : node.he.length > 5 ? Math.max(F.latinLong, F.latin * 0.9) : F.latin
      // 拉丁名宽度估算：等宽字体每个字符约 0.62 个字号宽，
      // 再加 letter-spacing .06em。这个系数是从实测 bbox 反推的
      // （check-layout 里量过 165 个标签）。
      const labelW = node.he.length * labelFont * 0.62 + node.he.length * labelFont * 0.06
      // 绿点贴在名字右端再往外一个点半径的间距。
      // 之前是 s + F.latin*0.55——那是相对「菱形大小」给的固定值，
      // 跟名字多长没关系，所以长名字（CHOKHMah）会把点压进去。
      const dotR = Math.max(1.8, labelFont * 0.18)
      const dotX = labelW / 2 + dotR + labelFont * 0.34
      const dotY = lay.labelGap - labelFont * 0.32

      const isPicked = picked === data.id

      // 节点形状：菱形（旋转 45° 的方块）。
      //
      // 为什么不用圆（2026-12-02 ta：「又不是一定要圆，有这个架构就行」）：
      // 圆在竖向要吃满 2r，十个阶段在窄栏里怎么排都要 550px 以上。
      // 菱形竖向也占 2s（s = 半对角线），但同样视觉面积下 s 比 r 小得多，
      // 而且棱角跟树状图的连线、柱子更配——「架构感」在直线和锐角上，
      // 不在圆润上。信息一个没少：序号、完成弧、可信点、难度条都在。
      const s = r * 0.82

      return E('g', {
        transform: `translate(${node.x} ${node.y})`,
        style: {
          cursor: used ? 'pointer' : 'default',
          // 逐行亮起。用 style 而不是 class，因为延迟是按序号算的，
          // class 表达不了「每个节点不同」。
          animationDelay: (delay || 0) + 's',
        },
        onClick: used ? function () { onPick(data.id) } : undefined,
        // 悬停：显示 tooltip。
        //
        // 用 mouseover/mouseout 而不是 mouseenter/mouseleave：
        // React 的 onMouseEnter 走的是合成事件，某些情况下在 SVG <g> 上
        // 不触发（今天实测 mouseenter 之后 tooltip 数是 0）。
        // mouseover 一定会冒泡，代价是「在子元素之间移动也会触发」——
        // 所以配一个判断：relatedTarget 还在这个 g 里就忽略。
        onMouseOver: used ? function (e) {
          const to = e && e.relatedTarget
          if (to && e.currentTarget && e.currentTarget.contains(to)) return
          onHover(data.id)
        } : undefined,
        onMouseOut: used ? function (e) {
          const to = e && e.relatedTarget
          if (to && e.currentTarget && e.currentTarget.contains(to)) return
          onHover(null)
        } : undefined,
        role: used ? 'button' : undefined,
        'aria-label': used
          ? `${node.he} ${data.name}，完成 ${Math.round(ratio * 100)}%，` +
            `可信 ${Math.round(conf * 100)}%，难度 ${Math.round(diff * 100)}%` +
            (data.fruited ? '，已有果实' : '')
          : `${node.he} 空位`,
      },
        // 节点本体：菱形。用 path 而不是 rect+rotate，
        // 因为描边宽度在旋转后会跟着歪，path 的描边永远垂直于边。
        E('path', {
          d: `M0 ${-s} L${s} 0 L0 ${s} L${-s} 0 Z`,
          fill: used ? 'var(--pipem-void, #0a0908)' : 'none',
          stroke: stColor,
          strokeWidth: used ? Math.max(1.4, s * 0.16) : 1,
          strokeLinejoin: 'miter',
          opacity: used ? 1 : 0.45,
        }),

        // 完成度：菱形外面再套一个同心的菱形框，用 dash 表现进度。
        // 圆环在菱形上用不了（形状不搭），所以改成「外框 + 虚线段」。
        used && ratio > 0 ? E('path', {
          d: `M0 ${-s * 1.36} L${s * 1.36} 0 L0 ${s * 1.36} L${-s * 1.36} 0 Z`,
          fill: 'none',
          stroke: stColor,
          strokeWidth: Math.max(1.1, s * 0.11),
          // 周长 = 4 * s * 1.36 * √2；用 dash 画出 ratio 那一段
          strokeDasharray: `${4 * s * 1.36 * 1.414 * ratio} 9999`,
          opacity: 0.9,
        }) : null,

        // 活跃：常亮外框（不用鼠标也能看到「现在在做哪个」）。
        // 用虚线跟选中的实线区分开——一个是「它在这」，一个是「你在看它」。
        active && !isPicked ? E('path', {
          d: `M0 ${-s * 1.68} L${s * 1.68} 0 L0 ${s * 1.68} L${-s * 1.68} 0 Z`,
          fill: 'none',
          stroke: 'var(--pipem-rust, #d98218)',
          strokeWidth: Math.max(1, s * 0.1),
          strokeDasharray: `${s * 0.34} ${s * 0.26}`,
          opacity: 0.85,
          style: { animation: 'pipem-active-ring 2.4s ease-in-out infinite' },
        }) : null,

        // 选中：最外层一道更亮的菱形框
        isPicked ? E('path', {
          d: `M0 ${-s * 1.85} L${s * 1.85} 0 L0 ${s * 1.85} L${-s * 1.85} 0 Z`,
          fill: 'none',
          stroke: 'var(--pipem-rust-hi, #ef9314)',
          strokeWidth: Math.max(1.2, s * 0.12),
          opacity: 0.95,
        }) : null,

        // 有果实：左右各一道短翼，用折线不用曲线，跟菱形的直线语汇一致
        data.fruited ? E('g', { style: { animation: 'pipem-wing-glow 2.8s ease-in-out infinite' } },
          E('path', {
            d: `M${-s * 1.1} ${-s * 0.2} L${-s * 1.75} ${-s * 1.0} L${-s * 2.0} ${-s * 0.45}`,
            fill: 'none', stroke: 'var(--pipem-toxic-hi, #4fc48e)',
            strokeWidth: Math.max(1, s * 0.15), strokeLinecap: 'round',
            strokeLinejoin: 'round', opacity: 0.9,
          }),
          E('path', {
            d: `M${s * 1.1} ${-s * 0.2} L${s * 1.75} ${-s * 1.0} L${s * 2.0} ${-s * 0.45}`,
            fill: 'none', stroke: 'var(--pipem-toxic-hi, #4fc48e)',
            strokeWidth: Math.max(1, s * 0.15), strokeLinecap: 'round',
            strokeLinejoin: 'round', opacity: 0.9,
          }),
        ) : null,

        // 难度：左侧竖条，跟菱形左顶点对齐
        used && diff > 0 ? E('rect', {
          x: -s * 1.5, y: -diffH / 2,
          width: Math.max(2, s * 0.2), height: diffH,
          fill: 'var(--pipem-hazard, #b9bd66)',
          opacity: 0.6 + diff * 0.4,
        }) : null,

        // 菱形里：序号；空位显示拉丁名前两字母
        E('text', {
          x: 0, y: 0, textAnchor: 'middle', dominantBaseline: 'central',
          fontSize: used ? F.index : F.index * 0.68,
          fill: used ? 'var(--pipem-ink, #cfc3a0)' : 'var(--pipem-ink-faint, #5d5443)',
          opacity: used ? 1 : 0.6,
          style: { userSelect: 'none', fontFamily: F_MONO, fontWeight: used ? 600 : 400 },
        }, used ? String(node.i + 1) : node.he.slice(0, 2).toUpperCase()),

        // 菱形下：拉丁名
        // 长名字（>7 字母）用 latinLong 档，已经卡在 10px 下限，不再往下缩。
        //
        // paint-order:stroke + 背景色描边 = 给字加一圈底色。
        // 加这个是因为十阶段的树里，层级线会从 YESOD、BINAH 这些标签上穿过去，
        // 字被切成两半看不清。SVG 没有「文字总是画在线上面」的开关，
        // 但可以先描一圈背景色的边，等于把线在字周围抹掉。
        E('text', {
          x: 0, y: lay.labelGap, textAnchor: 'middle',
          // 用上面算好的 labelFont，两处必须一致（绿点按它定位）
          fontSize: labelFont,
          fill: 'var(--pipem-ink-dim, #8a7f70)',
          opacity: used ? 0.95 : 0.45,
          stroke: 'var(--pipem-void, #0a0908)',
          strokeWidth: F.latin * 0.46,
          strokeLinejoin: 'round',
          paintOrder: 'stroke',
          style: { userSelect: 'none', fontFamily: F_MONO, letterSpacing: '.06em' },
        }, node.he.toUpperCase()),

        // 可信度：贴在拉丁名**右端**的小点，亮度表示可信度。
        //
        // 位置按名字实际宽度算（dotX = 半个名字宽 + 间隙 + 点半径），
        // 不按菱形大小算——上一版用固定偏移 s+0.55*latin，
        // 名字一长点就压到字上（ta 说的「绿点应该随名字移动」）。
        //
        // 名字是 text-anchor:middle 居中在 x=0，所以右端在 labelW/2。
        used ? E('circle', {
          cx: dotX, cy: dotY, r: dotR,
          fill: 'var(--pipem-toxic, #3f9c72)', opacity: confOpacity,
        }) : null,
      )
    }

    /**
     * 详情：展开某个阶段的任务和待办。
     *
     * 内联在清单下面，不用浮层（2026-12-02 改）：
     * 右侧栏只有 340px，268px 的浮层一展开就把清单盖掉大半，
     * 看的人不知道下面还有内容。内联展开读起来就是「清单里多了一段」。
     */
    /**
     * 详情：点开一个质点后，在树下面单独列出它的内部任务和待办。
     *
     * 为什么不画在图上（2026-12-02 ta 直接说了「大字糊上面，丑」）：
     * 我之前把阶段中文名直接画进 SVG，盖住相邻节点，密密麻麻一片。
     * 树是「看结构」的，内部明细是「读内容」的，两种东西不该叠在同一层。
     * 现在树只留形态，点开之后在下面长出一块清单。
     */
    function Detail(props) {
      const { tree, pickedId, onClose } = props
      if (!pickedId) return null
      const seal = (tree.seals || []).find((s) => s.id === pickedId)
      if (!seal) return null
      const tasks = seal.tasks || []
      const mt = seal.metrics || {}
      const pct = function (x) { return Math.round((x || 0) * 100) }

      return E('section', { className: 'pipem-det' },
        // ── 头：谁、多少、进度 ──
        E('header', { className: 'pipem-det-h' },
          E('span', { className: 'pipem-det-no' }, String(seal.index + 1).padStart(2, '0')),
          E('div', { className: 'pipem-det-id' },
            E('span', { className: 'lat' }, seal.seal.he.toUpperCase()),
            E('span', { className: 'nm' }, seal.name || '（无名阶段）'),
          ),
          E('button', {
            className: 'x',
            onClick: onClose,
            'aria-label': '收起',
            title: '收起',
          }, '×'),
        ),

        // ── 四项度量：用一行小字段排开（终末地那种竖线分隔）──
        E('div', { className: 'pipem-det-metrics' },
          E('span', null, E('b', null, pct(mt.completion && mt.completion.value) + '%'), ' 完成'),
          E('span', null, E('b', null, pct(mt.confidence && mt.confidence.value) + '%'), ' 可信'),
          E('span', null, E('b', null, pct(mt.difficulty && mt.difficulty.value) + '%'), ' 难度'),
          (mt.coupling && (mt.coupling.dependsOn || []).length > 0)
            ? E('span', { title: '依赖的阶段' },
                '← ' + (mt.coupling.dependsOn || []).join(' '))
            : null,
        ),

        // ── 可信度理由：只在真的有问题时出现，不刷屏 ──
        (mt.confidence && mt.confidence.reasons &&
          mt.confidence.reasons.length > 0 &&
          mt.confidence.value < 1)
          ? E('div', { className: 'pipem-det-why' },
              mt.confidence.reasons.join('；'))
          : null,

        // ── 任务清单 ──
        E('div', { className: 'pipem-det-b' },
          tasks.length === 0
            ? E('div', { className: 'pipem-det-empty' }, '这个阶段还没有任务')
            : tasks.map(function (t) {
                const st = t.status
                const mark = st === 'done' ? 'DONE'
                  : st === 'blocked' ? 'HOLD'
                  : st === 'in_progress' ? 'ACTV' : 'IDLE'
                const tt = t.stats || { done: 0, total: 0 }
                const tp = tt.total > 0 ? tt.done / tt.total : 0
                // 进行中/卡住的任务给整行加标记，一眼看出哪几条在动
                return E('div', {
                  key: t.id,
                  className: 'tk' + (st === 'in_progress' ? ' is-active'
                    : st === 'blocked' ? ' is-blocked' : ''),
                },
                  E('div', { className: 'tk-h' },
                    E('span', { className: 'st ' + st }, mark),
                    E('span', { className: 'nm' }, t.name),
                    // 任务自己的细进度条：比数字快
                    E('span', { className: 'bar' },
                      E('i', { style: { width: Math.round(tp * 100) + '%' } })),
                    E('span', { className: 'cnt' }, tt.done + '/' + tt.total),
                  ),
                  (t.todos || []).map(function (d) {
                    return E('div', {
                      key: d.id,
                      className: 'td' + (d.done ? ' don' : ''),
                    },
                      E('span', { className: 'box' }, d.done ? '▣' : '▢'),
                      d.text)
                  }),
                )
              }),
        ),
      )
    }



    /**
     * 轮询器（2026-12-02 审计后重写）。
     *
     * 改之前是裸 setInterval(load, 5000)，有两个真问题：
     *   1. 面板不可见（切到别的标签、面板被收起）时照样每 5 秒打一次
     *   2. 取数失败也照样每 5 秒重试，路由挂了就变成永久失败请求
     * 两个叠起来，一个坏掉的路由能让浏览器一直空转。
     *
     * 现在的行为：
     *   - 页面隐藏时停表，可见时立刻补一次再继续（document.visibilityState）
     *   - 失败按 5s → 10s → 20s → 40s → 60s 退避，成功一次就回到 5s
     *   - 卸载时把定时器和在途请求都收掉
     * 判据：路由全挂时，60 秒内的请求数应该明显少于 12 次（12 = 5s × 12）。
     */
    function makePoller(fetcher, onData, onError, isAlive) {
      const BASE = 5000
      const MAX = 60000
      let delay = BASE
      let tid = 0
      let stopped = false
      let inFlight = false

      const clear = () => { if (tid) { clearTimeout(tid); tid = 0 } }

      const schedule = (ms) => {
        clear()
        if (stopped || !isAlive() || hidden()) return
        tid = setTimeout(tick, ms)
      }

      const hidden = () => {
        try {
          return typeof document !== 'undefined' && document.visibilityState === 'hidden'
        } catch { return false }
      }

      const tick = async () => {
        tid = 0
        if (stopped || !isAlive()) return
        if (hidden()) { schedule(BASE); return }
        if (inFlight) { schedule(delay); return }
        inFlight = true
        try {
          const data = await fetcher()
          if (stopped || !isAlive()) return
          onData(data)
          delay = BASE            // 成功一次就回到基准间隔
        } catch (e) {
          if (stopped || !isAlive()) return
          // 错误文本必须是给人看的一句话。
          // String(e?.message || e) 在 message 本身是对象时得到 "[object Object]"，
          // 界面上就成了「刷新失败，下面是上一次的数据：[object Object]」——
          // 等于什么都没说。这里把非字符串的 message 序列化。
          let text
          const m = e && e.message
          if (typeof m === 'string' && m) text = m
          else if (m && typeof m === 'object') {
            try { text = JSON.stringify(m) } catch { text = String(m) }
          } else text = String(e)
          onError(text)
          delay = Math.min(MAX, delay * 2)   // 失败指数退避，封顶 60s
        } finally {
          inFlight = false
        }
        schedule(delay)
      }

      const onVis = () => {
        if (stopped || !isAlive()) return
        // 从隐藏变可见：立刻补一次，别让人盯着旧数据等 5 秒
        if (!hidden()) { delay = BASE; clear(); tick() }
        else clear()
      }

      return {
        start() {
          stopped = false
          try {
            if (typeof document !== 'undefined' && document.addEventListener) {
              document.addEventListener('visibilitychange', onVis)
            }
          } catch { /* 没有 document 就纯计时 */ }
          tick()
        },
        stop() {
          stopped = true
          clear()
          try {
            if (typeof document !== 'undefined' && document.removeEventListener) {
              document.removeEventListener('visibilitychange', onVis)
            }
          } catch { /* 同上 */ }
        },
      }
    }

    // 路由基址。这段试错过三次，把结论写死在这里，别再猜。
    //
    // 第一次用 '/dsh-pipem/plan'（前导斜杠）：在 Electron 壳里页面是
    //   dsh-app://app/，前导斜杠会钉在 origin 根上，而且壳的自定义协议
    //   没有 HTTP 服务，直接失败。
    // 第二次用 location.origin 拼绝对地址：dsh-app://app 的 host 是字面量
    //   "app"，拼出来是 dsh-app://app/dsh-pipem/plan，同样发不出去；
    //   而壳另发的 __DSH_TRANSPORT__.streamBaseUrl 是 Host 的真实 origin，
    //   跟页面不同源，插件的路由又不回 Access-Control-Allow-*，
    //   浏览器直接 "Failed to fetch"。
    // 正解（dsh-better-sidebar 源码注释里写明的同一条路）：
    //   HTTP 走页面自己的 base（document.baseURI），并且把前导斜杠去掉，
    //   让地址按相对路径解析。壳的 protocol.handle 会把每个非静态的
    //   dsh-app://app 路径转发给 Host，所以这等价于同源请求。
    //   反向代理挂目录前缀时也靠这条规则才对。
    // 判据：拼出来的 scheme 必须是 dsh-app 或 http(s)，且不带前导斜杠。
    function routeUrl(path) {
      const base = (typeof document !== 'undefined' && typeof document.baseURI === 'string' && document.baseURI)
        ? document.baseURI
        : (typeof location !== 'undefined' ? location.href : 'http://127.0.0.1/')
      try {
        return new URL(String(path).replace(/^\/+/, ''), base).href
      } catch {
        return String(path).replace(/^\/+/, '')
      }
    }

    // 两个面板各管一处，没有中间层：
    //   SessionPanel  → 右侧栏，一棵完整的树，只看本对话
    //   OverviewPanel → 左侧栏，所有会话缩略成行，按成熟度排
    // 之前有个 PlanPanel 当 mode 分派器，删了——它只是替两个组件
    // 转一手参数，多一层就得为它多写一条断言，价值不如成本。

    /** 本对话的树。 */
    function SessionPanel(props) {
      const [tree, setTree] = useState(null)
      const [err, setErr] = useState('')
      // 默认展开第一个有内容、且还没做完的阶段。
      // 为什么给它一个默认值：右侧栏窄，进去只看到清单、还要再点一下
      // 才知道有详情，等于把「能做什么」藏起来了。
      // 选「还没做完的第一个」是因为那才是现在该看的东西。
      const [picked, setPicked] = useState('__auto__')
      const timer = useRef(0)
      // 会话 id：右侧栏的槽会给 sessionId，左侧栏主区域没有。
      // 没有就落到 _default，和 host 侧的兜底规则一致。
      const sessionId = (props && typeof props.sessionId === 'string' && props.sessionId) || ''

      useEffect(() => {
        // 面板自己的样式要自己注（2026-12-02 查出来的硬伤）：
        // ensureStyles 之前只在设置卡片里调，两个任务面板从没调过，
        // 所以写的所有 .pipem-* 规则一条都没生效——
        // 面板渲染出来是无样式裸 HTML，还报「丑」的其实是这个。
        // 判据：面板渲染后 document 里必须有 #dsh-pipem-styles。
        try { ensureStyles() } catch (e) { console.warn(TAG + ' styles failed', e) }
        let alive = true
        const ctl = makePoller(
          async () => {
            const q = sessionId ? ('?session=' + encodeURIComponent(sessionId)) : ''
            const r = await fetch(routeUrl('dsh-pipem/plan' + q), { credentials: 'same-origin' })
            const j = await r.json()
            if (j && j.error) throw new Error(String(j.error))
            return j
          },
          (j) => { setTree(j); setErr('') },
          (msg) => { if (alive) setErr(msg) },
          () => alive,
        )
        timer.current = ctl
        ctl.start()
        return () => { alive = false; ctl.stop() }
      }, [sessionId])

      // 四种状态要分开显示，不能都是空白。判断顺序很重要：
      //   tree === null 说明一次都没成功取到过。此时 err 有值就该报错，
      //   不能先判 tree === null 就返回「读取中…」——那样取数失败会永远显示
      //   读取中，错误永远看不到，正是「静默失败」。
      // 判据：让 fetch 抛错，面板必须显示「读不到计划」，不能显示「读取中…」。
      if (tree === null && err) {
        return E('div', { className: 'pipem-shell' },
          E('div', { className: 'pipem-hd' },
            E('span', { className: 'pipem-hd-t' }, 'Tree of Life'),
            E('span', { className: 'pipem-hd-v', style: { color: 'var(--pipem-blood)' } }, 'OFFLINE'),
          ),
          E('div', { className: 'pipem-err' },
            '读不到计划：' + err,
            E('div', { style: { marginTop: 8, color: 'var(--pipem-ink-faint)', fontSize: 11 } },
              '确认 host 侧已挂载 /dsh-pipem/plan 路由。'),
          ),
        )
      }
      if (tree === null) {
        return E('div', { className: 'pipem-shell' },
          E('div', { className: 'pipem-hd' },
            E('span', { className: 'pipem-hd-t' }, 'Tree of Life'),
            E('span', { className: 'pipem-hd-v', style: { color: 'var(--pipem-ink-faint)' } }, 'SYNCING'),
          ),
          E('div', { className: 'pipem-empty' }, '读取中…'),
        )
      }
      if (!tree.seals || !tree.seals.some(function (x) { return x.used })) {
        return E('div', { className: 'pipem-shell' },
          E('div', { className: 'pipem-hd' },
            E('span', { className: 'pipem-hd-t' }, 'Tree of Life'),
            E('span', { className: 'pipem-hd-v', style: { color: 'var(--pipem-ink-faint)' } }, 'EMPTY'),
          ),
          E('div', { className: 'pipem-empty' },
            E('span', { className: 'pipem-empty-k' }, 'No Objective'),
            '这个会话还没有计划',
            E('div', { style: { marginTop: 10, fontSize: 11, color: 'var(--pipem-ink-faint)' } },
              '跟我说「把这件事拆成阶段」，',
              E('br', null),
              '我用 plan_goal / plan_phase / plan_task / plan_todo 建起来。'),
          ),
        )
      }
      // 有数据但最近一次刷新失败：照常显示，只加一条细提示，
      // 免得一次网络抖动就把整块面板换成错误页。
      const stale = err
        ? E('div', { className: 'pipem-warn', style: { margin: '8px 14px 0' } },
            '刷新失败，下面是上一次的数据：' + err)
        : null
      // __auto__ 表示「自动展开当前活跃的质点」。
      //
      // 「活跃」的判法按优先级来，不是随便挑一个未完成的：
      //   1. in_progress —— 正在做的，这才是「当前」
      //   2. blocked     —— 卡住的，比还没开始的更该被看见
      //   3. 第一个未完成的 —— 接下来要做的
      //   4. 已完成的最后一个 —— 全做完了，看最后一个收尾的
      // 之前只判了「第一个 status !== 'done'」，会跳过 in_progress 去选
      // 一个还没开始的阶段，等于把「正在干什么」藏起来。
      const usable = (tree.seals || []).filter(function (x) { return x.used })
      const byStatus = function (st) { return usable.find(function (x) { return x.status === st }) }
      const autoPick = byStatus('in_progress') || byStatus('blocked')
        || usable.find(function (x) { return x.status !== 'done' })
        || usable[usable.length - 1]
      const pickedId = picked === '__auto__'
        ? (autoPick ? autoPick.id : null)
        : picked

      // 活跃质点：给树上那个节点加常亮标记，鼠标没在上面也看得出
      const activeId = autoPick ? autoPick.id : null

      return E('div', { style: { position: 'relative', height: '100%', boxSizing: 'border-box' } },
        stale,
        E(Tree, {
          tree, picked: pickedId, activeId,
          onPick: (id) => setPicked(id === pickedId ? null : id),
          // 详情作为 Tree 的一部分内联渲染，跟在被点中那一行后面
          renderDetail: (id) => E(Detail, { tree, pickedId: id, onClose: () => setPicked(null) }),
        }),
        // 动画：只在用户没要求减少动效时跑
        E('style', null, `
          @keyframes pipem-seal-pulse {
            0%, 100% { opacity: .18; transform: scale(1); }
            50%      { opacity: .42; transform: scale(1.06); }
          }
          @keyframes pipem-wing-glow {
            0%, 100% { opacity: .6; }
            50%      { opacity: 1; }
          }
          @media (prefers-reduced-motion: reduce) {
            @keyframes pipem-seal-pulse { 0%, 100% { opacity: .25 } }
            @keyframes pipem-wing-glow { 0%, 100% { opacity: .85 } }
          }
        `),
      )
    }

    /**
     * 全 DSH 总览：所有会话的计划，按成熟度排。
     *
     * 和 SessionPanel 的区别只有两点：数据源是 /dsh-pipem/plans（数组），
     * 画的是「每棵树缩略成一行小树」，不是一整棵大树。
     * 排序在 host 侧做（compareMaturity），这里不再排一次——
     * 两边各排一次早晚会不一致。
     */
    function OverviewPanel() {
      const [data, setData] = useState(null)
      const [err, setErr] = useState('')
      const timer = useRef(0)
      const [open, setOpen] = useState(null)

      useEffect(() => {
        try { ensureStyles() } catch (e) { console.warn(TAG + ' styles failed', e) }
        let alive = true
        const ctl = makePoller(
          async () => {
            const r = await fetch(routeUrl('dsh-pipem/plans'), { credentials: 'same-origin' })
            const j = await r.json()
            if (j && j.error) throw new Error(String(j.error))
            return j
          },
          (j) => { setData(j); setErr('') },
          (msg) => { if (alive) setErr(msg) },
          () => alive,
        )
        timer.current = ctl
        ctl.start()
        return () => { alive = false; ctl.stop() }
      }, [])

      if (data === null && err) {
        return E('div', { style: { padding: 16, fontSize: 12, color: 'var(--dsw-alias-state-error-primary, #f14c4c)' } },
          '读不到总览：' + err,
          E('div', { style: { opacity: 0.6, marginTop: 8, fontSize: 11 } },
            '确认 host 侧已挂载 /dsh-pipem/plans 路由。'))
      }
      if (data === null) {
        return E('div', { className: 'pipem-shell' },
          E('div', { className: 'pipem-hd' },
            E('span', { className: 'pipem-hd-t' }, 'Facility'),
            E('span', { className: 'pipem-hd-v', style: { color: 'var(--pipem-ink-faint)' } }, 'SYNCING'),
          ),
          E('div', { className: 'pipem-empty' }, '读取中…'),
        )
      }

      const items = Array.isArray(data.items) ? data.items : []
      const broken = Array.isArray(data.broken) ? data.broken : []

      const stale = err
        ? E('div', { className: 'pipem-warn', style: { margin: '8px 14px 0' } },
            '刷新失败，下面是上一次的数据：' + err)
        : null

      // 坏文件必须显示出来。总览的卖点是「全 DSH 都在这」，
      // 少了一条却不说，等于悄悄吞掉一个会话。
      const brokenNote = broken.length > 0
        ? E('div', { className: 'pipem-warn', style: { margin: '8px 14px 0' } },
            broken.length + ' 个计划文件读不出来：' + broken.map(function (b) { return b.id }).join('、'))
        : null

      const hd = E('div', { className: 'pipem-hd' },
        E('span', { className: 'pipem-hd-t' }, 'Facility'),
        E('span', { className: 'pipem-hd-v' }, items.length + ' FLOORS'),
      )

      if (items.length === 0) {
        return E('div', { className: 'pipem-shell' },
          hd,
          stale,
          brokenNote,
          E('div', { className: 'pipem-empty' },
            E('span', { className: 'pipem-empty-k' }, 'No Floor Active'),
            '还没有任何会话建过计划',
            E('div', { style: { marginTop: 10, fontSize: 11, color: 'var(--pipem-ink-faint)' } },
              '在任意对话里说「把这件事拆成阶段」，',
              E('br', null),
              '那个会话就有一层楼亮起来。'),
          ),
        )
      }

      // 楼层从下往上排：成熟度最高的排最上（跟「往下挖」相反，
      // 因为这里要的是「谁长最高」，不是「谁挖最深」）。
      return E('div', { className: 'pipem-shell' },
        hd,
        stale,
        brokenNote,
        E('div', { className: 'pipem-bd pipem-bd-floors' },
          items.map(function (it, idx) {
            return E(FloorRow, {
              key: it.id, item: it, rank: idx, total: items.length,
              expanded: open === it.id,
              onToggle: function () { setOpen(open === it.id ? null : it.id) },
            })
          }),
        ),
      )
    }

    /**
     * 总览的一层楼。
     *
     * 布局照《脑叶公司》的设施剖面：左边是楼层号和一条成熟度竖条，
     * 右边是那一层的目标、十格质点色带、百分比。
     * 竖条高度 = 完成率，一眼能看出谁长到哪，不用读数字。
     */
    function FloorRow(props) {
      const it = props.item
      const s = it.stats || { done: 0, total: 0, ratio: 0 }
      const fruited = Array.isArray(it.fruited) ? it.fruited : []
      const pct = Math.round((s.ratio || 0) * 100)
      // 楼层号从上往下编：上面是最成熟的，标 F01
      const floorNo = 'F' + String(props.rank + 1).padStart(2, '0')

      return E('div', {
        className: 'pipem-flr' + (props.expanded ? ' on' : ''),
        onClick: props.onToggle,
        role: 'button',
        'aria-expanded': props.expanded ? 'true' : 'false',
        'aria-label': floorNo + ' ' + (it.goal || '无目标') + ' 完成 ' + pct + ' 百分比',
        // 楼层竖条的高度用内联变量传进去，CSS 只管画
        style: { '--fill': pct + '%' },
      },
        // 左：楼层号 + 成熟度竖条
        E('div', { className: 'pipem-flr-id' },
          E('span', { className: 'pipem-flr-no' }, floorNo),
          E('div', { className: 'pipem-flr-bar' },
            E('i', { style: { height: pct + '%' } }),
          ),
        ),
        // 右：内容
        E('div', { className: 'pipem-flr-mn' },
          E('div', { className: 'pipem-flr-goal' }, it.goal || '（没有目标）'),
          // 十格质点色带。有果实的格子上叠一对翼。
          E('div', { className: 'pipem-flr-cells' },
            (it.seals || []).slice(0, 10).map(function (seal, i) {
              let cls = ''
              if (seal && seal.used) {
                if (seal.status === 'done') cls = 'done'
                else if (seal.status === 'blocked') cls = 'bad'
                else cls = 'on'
              }
              // 翼：果实的标记。这里用 inline svg 而不是 CSS 伪元素，
              // 因为要画的是曲线，CSS 只能画方块。
              // 判据：fruited 的格子里必须有一条带 Q 的 path。
              const wing = seal && seal.fruited === true
                ? E('svg', {
                    key: 'w', viewBox: '0 0 10 6', width: 10, height: 6,
                    'aria-hidden': 'true',
                    style: { position: 'absolute', left: '50%', top: '50%',
                      transform: 'translate(-50%,-50%)', overflow: 'visible',
                      animation: 'pipem-wing-glow 2.6s ease-in-out infinite' },
                  },
                    E('path', { d: 'M5 3 Q2 0.2 0.4 2.4',
                      fill: 'none', stroke: 'var(--pipem-toxic-hi, #4fc48e)',
                      strokeWidth: 1.1, strokeLinecap: 'round' }),
                    E('path', { d: 'M5 3 Q8 0.2 9.6 2.4',
                      fill: 'none', stroke: 'var(--pipem-toxic-hi, #4fc48e)',
                      strokeWidth: 1.1, strokeLinecap: 'round' }),
                  )
                : null
              return E('i', { key: i, className: cls, style: { position: 'relative' } }, wing)
            }),
          ),
          E('div', { className: 'pipem-flr-meta' },
            E('span', null, it.usedSeals + '/10 SEF'),
            fruited.length > 0
              ? E('span', { style: { color: 'var(--pipem-toxic, #3f9c72)' } }, '◆' + fruited.length)
              : E('span', null, '—'),
            E('span', { className: 'pipem-flr-pct' }, s.done + '/' + s.total + '  ' + pct + '%'),
          ),
          // 展开：细节
          props.expanded
            ? E('div', {
                style: { marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--pipem-line)',
                  fontFamily: F_MONO, fontSize: 9.5, lineHeight: 1.8,
                  color: 'var(--pipem-ink-faint)', letterSpacing: '.03em' },
              },
                E('div', null, 'SESSION ' + it.id),
                E('div', null, 'SEPHIRAH ' + it.usedSeals + ' · FRUIT ' + fruited.length),
                E('div', null, 'UPDATED ' + String(it.updatedAt || '').replace('T', ' ').slice(0, 16)),
              )
            : null,
        ),
      )
    }

    // 侧栏图标（总览）：三棵小树并排，表示「不止一个会话」。
    // 和 PlanIcon（一棵树）区分开——两个入口看的是不同东西，
    // 图标一样会让人以为点错了。
    function OverviewIcon() {
      return E('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true,
        style: { display: 'block' } },
        // 三根树干
        E('line', { x1: 4, y1: 20, x2: 4, y2: 13, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.6 }),
        E('line', { x1: 12, y1: 20, x2: 12, y2: 7, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.6 }),
        E('line', { x1: 20, y1: 20, x2: 20, y2: 10, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.6 }),
        // 树冠：高度不一样，表示各自长到不同的程度
        E('circle', { cx: 4, cy: 11, r: 2.1, fill: 'currentColor', opacity: 0.8 }),
        E('circle', { cx: 12, cy: 5, r: 2.5, fill: 'currentColor' }),
        E('circle', { cx: 20, cy: 8, r: 2.2, fill: 'currentColor', opacity: 0.9 }),
      )
    }

    /** 面板容器：宿主按 key 挂到 main 区时，这一层负责外壳和标题。 */
    // 侧栏图标：一棵小树（三个点 + 一条线），和面板里的形状呼应
    function PlanIcon() {
      return E('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true,
        style: { display: 'block' } },
        E('line', { x1: 12, y1: 19, x2: 12, y2: 5, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.5 }),
        E('circle', { cx: 12, cy: 19, r: 2.4, fill: 'currentColor' }),
        E('circle', { cx: 6, cy: 12, r: 1.9, fill: 'currentColor', opacity: 0.75 }),
        E('circle', { cx: 18, cy: 12, r: 1.9, fill: 'currentColor', opacity: 0.75 }),
        E('circle', { cx: 12, cy: 5, r: 2.2, fill: 'currentColor' }),
      )
    }


    // ── 插件导出 ──────────────────────────────────────────
    exports.name = 'dsh-pipem/client'
    exports.inject = ['slots']

    exports.apply = function (ctx) {
      var scope = null

      // configForms 是可选服务：宿主裁掉它不能让整张卡挂掉
      try {
        ctx.inject(['configForms'], function (fctx) {
          try {
            var forms = fctx && fctx.configForms
            if (forms && typeof forms.get === 'function') scope = forms.get(ROW_NAMESPACE)
          } catch (e) { console.warn(TAG + ' configForms acquisition failed', e) }
        })
      } catch (e) { console.warn(TAG + ' configForms wiring failed', e) }

      // 字典（可选）
      try {
        if (ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(function () {
            var d = ctx.locale.register(NS, { zh: zh, en: en })
            return typeof d === 'function' ? d : undefined
          })
        }
      } catch (e) { console.warn(TAG + ' locale failed', e) }

      // ── 设置入口：挂进 DSH 设置页（不是插件页）──────────
      //
      // 2026-12-02 ta 要求把设置从「插件页里的那张卡」挪到「DSH 设置」。
      // 原来挂 plugins.bundle.config，那个插槽的用途是
      // 「bundle 自己的配置，渲染在 bundle 页的说明和行之间」——
      // 位置是对的，但它只在插件详情页里出现，等于要翻两层才找得到。
      //
      // 现在挂 settings.section：它会在设置页的左侧导航里长出一项。
      // 必须成对注册两个插槽，少一个就不成立：
      //   settings.section.icon  导航项前面的图标
      //   settings.section       点进去之后右边那一整块内容
      // 判据：设置页左侧导航里能看到「哌甲酯」这一项。
      try {
        var slots = ctx.slots
        if (!slots || typeof slots.inject !== 'function') {
          console.warn(TAG + ' slots unavailable; settings section idle')
          return
        }
        var SECTION_ID = 'dsh-pipem'
        var sectionLabel = function () { return '哌甲酯' }

        slots.inject('settings.section.icon', function () {
          return slots.register({
            name: 'settings.section.icon',
            id: SECTION_ID,
            order: 60,
            label: sectionLabel,
          }, function PipemSectionIcon(props) {
            var size = (props && props.size) || 16
            return E('svg', {
              width: size, height: size, viewBox: '0 0 16 16',
              fill: 'none', stroke: 'currentColor',
              strokeWidth: 1.3, 'aria-hidden': 'true',
            },
              // 一棵小树：三个点 + 一条竖线，和面板里的形状呼应
              E('line', { x1: 8, y1: 13.5, x2: 8, y2: 3, opacity: 0.55 }),
              E('circle', { cx: 8, cy: 13.2, r: 1.7, fill: 'currentColor', stroke: 'none' }),
              E('circle', { cx: 4, cy: 8.4, r: 1.3, fill: 'currentColor', stroke: 'none', opacity: 0.8 }),
              E('circle', { cx: 12, cy: 8.4, r: 1.3, fill: 'currentColor', stroke: 'none', opacity: 0.8 }),
              E('circle', { cx: 8, cy: 3.4, r: 1.5, fill: 'currentColor', stroke: 'none' }),
            )
          })
        })

        slots.inject('settings.section', function () {
          return slots.register({
            name: 'settings.section',
            id: SECTION_ID,
            order: 60,
            label: sectionLabel,
            inject: function () { return { scope: scope, ctx: ctx } },
          }, function PipemSection(props) {
            return E(PipemCard, Object.assign({}, props, {
              t: function (k) { return (zh[k] || k) },
            }))
          })
        })
      } catch (e) { console.warn(TAG + ' settings section failed', e) }

      // ── 任务计划面板：左侧看全 DSH，右侧看本对话 ──
      //
      // 两处入口要的东西不一样（ta 2026-12-02 定的）：
      //   左侧栏（main + sidebar.panellist）—— 全 DSH 所有会话的总览，
      //       每棵树按成熟度排，有果实的质点标翼。这是「我的摊子铺多大」。
      //   右侧栏（sidebarRightTabs + sidebar.right.pane.tab）—— 只看本对话，
      //       一棵完整的逆卡巴拉树。这是「这件事做到哪了」。
      //
      // 所以两处不再是同一个组件了。但它们读同一套数据：
      //   左侧 → /dsh-pipem/plans （聚合）
      //   右侧 → /dsh-pipem/plan?session=<id>（单条）
      // 没有第二份存储，不存在两处对不上。
      //
      // 插槽这一路试错太多，把结论固化在这里：
      //   左侧栏：main 的 key 和 sidebar.panellist 的 id 必须逐字相同
      //   右侧栏：先 sidebarRightTabs.register 注册标签类型（必须带 guide，
      //           否则注册成功但没有任何地方能打开它），再往
      //           sidebar.right.pane.tab 注册内容、往 .title 注册标题
      try {
        var slots = ctx.slots
        if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') {
          console.warn(TAG + ' slots unavailable; plan panel not registered')
        } else {
          // 2026-12-14：plan_* 默认退役（官方 Timeline 接管规划），这里只剩只读归档。
          // 名字跟着改，免得和新面板里的「时间线」两棵活跃树打架。
          var PLAN_KEY = 'dsh-pipem-plan'
          var PLAN_LABEL = function () { return '计划归档' }
          var ALL_KEY = 'dsh-pipem-plan-all'
          var ALL_LABEL = function () { return '归档总览' }

          // ── 入口一：左侧栏 → 全 DSH 总览 ─────────────────
          // key 和 id 必须逐字相同，否则点图标进不去。
          slots.inject('main', function () {
            return slots.register({ name: 'main', key: ALL_KEY }, function PlanMain(props) {
              return E(OverviewPanel, props || {})
            })
          })
          slots.inject('sidebar.panellist', function () {
            return slots.register({
              name: 'sidebar.panellist',
              id: ALL_KEY,
              order: 50,
              label: ALL_LABEL,
            }, OverviewIcon)
          })

          // ── 入口二：右侧栏标签 ──────────────────────────
          ctx.inject(['sidebarRightTabs'], function (scope) {
            var tabs = scope.sidebarRightTabs
            if (!tabs || typeof tabs.register !== 'function') {
              console.warn(TAG + ' sidebarRightTabs unavailable; right-side tab skipped')
              return
            }
            var cleanups = []
            try {
              var dTab = tabs.register({
                id: PLAN_KEY,
                kind: PLAN_KEY,
                title: PLAN_LABEL,
                icon: PlanIcon,
                // guide 是这个标签唯一的入口。右侧栏的「开始」页从一个
                // guide 列表里画出可点的小卡片，卡片被点时才 openTab(kind)。
                // 不写 guide 的话标签类型确实注册成功了，但没有任何地方
                // 能打开它——面板永远不出现，而且一个错都不报。
                // 判据：register 的入参里有没有 guide 数组。
                guide: [{
                  id: PLAN_KEY,
                  order: 20,
                  title: PLAN_LABEL,
                  description: function () { return '旧的 pipem 计划（只读）：已在 DSH 0.3.0 退役，新的规划看「时间线」' },
                  icon: PlanIcon,
                }],
              })
              if (typeof dTab === 'function') cleanups.push(dTab)
            } catch (e) { console.warn(TAG + ' right tab type failed', e) }

            try {
              var dBody = slots.inject('sidebar.right.pane.tab', function () {
                return slots.register({
                  name: 'sidebar.right.pane.tab',
                  key: PLAN_KEY,
                }, function (props) {
                  // 右侧栏只显示本对话。槽会带 sessionId 进来。
                  return E(SessionPanel, props || {})
                })
              })
              if (typeof dBody === 'function') cleanups.push(dBody)
            } catch (e) { console.warn(TAG + ' right tab body failed', e) }

            try {
              var dTitle = slots.inject('sidebar.right.pane.tab.title', function () {
                return slots.register({
                  name: 'sidebar.right.pane.tab.title',
                  key: PLAN_KEY,
                }, function () {
                  return E('span', { style: { fontSize: 11, letterSpacing: '.04em' } }, '计划归档')
                })
              })
              if (typeof dTitle === 'function') cleanups.push(dTitle)
            } catch (e) { console.warn(TAG + ' right tab title failed', e) }

            return function () {
              for (var i = cleanups.length - 1; i >= 0; i--) {
                try { cleanups[i] && cleanups[i]() } catch { /* 已经没了 */ }
              }
            }
          })
        }
      } catch (e) { console.warn(TAG + ' plan panel registration failed', e) }
    }
    return module.exports
  },
})
