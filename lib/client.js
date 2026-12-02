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
      'bashTimeoutMs.hint': '毫秒。命令跑这么久还没结束就转成后台任务，默认 60000（60 秒）。0 = 不转。',
      'bashMaxTimeoutMs': '命令硬上限',
      'bashMaxTimeoutMs.hint': '毫秒。超过就杀掉，默认 600000（10 分钟）。',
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
      'resumeChars.hint': '默认 2500。四块内容按权重分这块预算，超了按比例截。',
      'autoCompactAtHalt': '停手后自动压缩',
      'autoCompactAtHalt.hint': '交接写完、会话空闲时自动压一次并开新轮注入交接。关掉就得手动压。',
      'reservedCompletionTokens': '留给回复的 token',
      'reservedCompletionTokens.hint': '算占用量时从窗口里扣掉。默认 32768，和模型 maxOutputTokens 一致。',
      'headroomTokens': '安全余量 token',
      'headroomTokens.hint': '默认 65536，和官方 compaction-basic 一致。',
      'officialThresholdRatio': '官方压缩触发比例',
      'officialThresholdRatio.hint': '用来把百分比换算成和官方同一个口径，默认 0.8。',
      'reviewHours': '多久没复盘就提醒',
      'reviewHours.hint': '小时。0 = 不提醒。提醒文案里写的是真实间隔，不是这个阈值。',
      'repetitionGuard': '复读检测(连同停手/复盘/压缩感知)',
      'repetitionGuard.hint': '注意：这一个开关现在同时罩着复读检测、78% 停手、复盘提醒、压缩感知、周期 guard、模型打分、自动压缩共 7 个功能。关掉等于全关。',
      'recentSummaries': '摘要里带几条最近小结',
      'recentSummaries.hint': '默认 3。',
      'llmAlpha': '用模型给记忆打分',
      'llmAlpha.hint': '默认关。开了每次 heart_note 会多一次模型调用。',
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
      'bashTimeoutMs.hint': 'Milliseconds. Command running longer than this moves to a background job. Default 60000. 0 = never.',
      'bashMaxTimeoutMs': 'Hard limit',
      'bashMaxTimeoutMs.hint': 'Milliseconds. Command is killed past this. Default 600000.',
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
      'resumeChars.hint': 'Default 2500, split across the blocks by weight.',
      'autoCompactAtHalt': 'Compact after handoff',
      'autoCompactAtHalt.hint': 'When the handoff is written and the agent goes idle, compact once and inject the handoff into a fresh turn.',
      'reservedCompletionTokens': 'Reserved for the reply',
      'reservedCompletionTokens.hint': 'Subtracted from the window. Default 32768.',
      'headroomTokens': 'Headroom tokens',
      'headroomTokens.hint': 'Default 65536, same as stock compaction-basic.',
      'officialThresholdRatio': 'Stock compaction ratio',
      'officialThresholdRatio.hint': 'Keeps the percentage on the same scale as stock. Default 0.8.',
      'reviewHours': 'Review reminder after',
      'reviewHours.hint': 'Hours. 0 = never. The reminder text reports the real elapsed time, not this threshold.',
      'repetitionGuard': 'Repetition guard (also gates 6 others)',
      'repetitionGuard.hint': 'This single switch currently gates seven features: repetition, the 78% hard stop, review reminder, compaction awareness, periodic guards, model scoring, auto-compact. Off means all off.',
      'recentSummaries': 'Recent summaries in digest',
      'recentSummaries.hint': 'Default 3.',
      'llmAlpha': 'Model-scored memory',
      'llmAlpha.hint': 'Default off. On adds one model call per heart_note.',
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
        '  font-size:12px;position:relative;overflow:hidden}',
        // 四角折角：用四条渐变画 L 形，比四个伪元素省事
        '.pipem-shell::before,.pipem-shell::after{content:"";position:absolute;width:12px;height:12px;',
        '  border:1px solid var(--pipem-line-hot);pointer-events:none;z-index:2}',
        '.pipem-shell::before{top:6px;left:6px;border-right:0;border-bottom:0}',
        '.pipem-shell::after{bottom:6px;right:6px;border-left:0;border-top:0}',
        '.pipem-hd{display:flex;align-items:center;gap:8px;padding:9px 14px;flex:none;',
        '  border-bottom:1px solid var(--pipem-line);background:var(--pipem-panel);',
        '  position:relative}',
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

        // ── 内联详情（展开在清单行后面）──────────────────
        '.pipem-det{background:var(--pipem-panel);border-bottom:1px solid var(--pipem-line);',
        '  margin:0 -2px}',
        '.pipem-det-h{display:flex;align-items:center;gap:7px;padding:7px 8px 6px;',
        '  border-bottom:1px solid var(--pipem-line)}',
        '.pipem-det-h .lat{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.12em;',
        '  color:var(--pipem-rust-hi)}',
        '.pipem-det-h .zh{font-size:10.5px;color:var(--pipem-ink-dim)}',
        '.pipem-det-h .fig{margin-left:auto;display:flex;align-items:center;',
        '  font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.06em;',
        '  color:var(--pipem-ink-faint)}',
        '.pipem-det-h .fig em{opacity:.3;margin:0 5px;font-style:normal}',
        '.pipem-det-h .x{background:none;border:0;color:var(--pipem-ink-faint);',
        '  cursor:pointer;font-size:13px;line-height:1;padding:0 2px}',
        '.pipem-det-h .x:hover{color:var(--pipem-ink)}',
        '.pipem-det-b{padding:6px 8px 8px}',
        '.pipem-det .tk{margin-bottom:6px}',
        '.pipem-det .tk:last-child{margin-bottom:0}',
        '.pipem-det .tk-h{display:flex;align-items:center;gap:6px}',
        '.pipem-det .tk-h .st{font-family:' + F_MONO + ';font-size:8px;letter-spacing:.08em;',
        '  color:var(--pipem-ink-faint);flex:none;min-width:26px}',
        '.pipem-det .tk-h .st.done{color:var(--pipem-toxic)}',
        '.pipem-det .tk-h .st.in_progress{color:var(--pipem-rust-hi)}',
        '.pipem-det .tk-h .st.blocked{color:var(--pipem-blood)}',
        '.pipem-det .tk-h .nm{font-size:11px;color:var(--pipem-ink);flex:1;min-width:0;',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.pipem-det .tk-h .cnt{font-family:' + F_MONO + ';font-size:8.5px;',
        '  color:var(--pipem-ink-faint);flex:none}',
        '.pipem-det .td{display:flex;gap:5px;padding-left:32px;font-size:10.5px;',
        '  line-height:1.7;color:var(--pipem-ink-dim)}',
        '.pipem-det .td.don{color:var(--pipem-ink-faint);text-decoration:line-through}',
        '.pipem-det .td .box{font-size:9px;color:var(--pipem-ink-faint);flex:none}',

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
        '.pipem-flr-id{flex:none;width:38px;display:flex;flex-direction:column;',
        '  align-items:center;justify-content:center;gap:5px;padding:9px 0 9px 2px}',
        '.pipem-flr-no{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.04em;',
        '  color:var(--pipem-ink-faint)}',
        // 成熟度竖条：高度 = 完成率，用 --fill 驱动
        '.pipem-flr-bar{width:2px;height:22px;background:var(--pipem-line);',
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
        return E(Switch, { checked: draft[key] !== false, onChange: function (v) { set(key, v) } })
      }
      function txt(key, placeholder) {
        return E('input', {
          type: 'text',
          value: draft[key] == null ? '' : draft[key],
          placeholder: placeholder || '',
          onChange: function (e) { set(key, e.target.value) },
        })
      }
      function num(key) {
        return E('input', {
          type: 'number',
          value: draft[key] == null ? '' : draft[key],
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
          E(Row, { label: t('ta'), hint: t('ta.hint') }, txt('ta', 'qq:1807774957')),
          E(Row, { label: t('repetitionOptions'), hint: t('repetitionOptions.hint') }, txt('repetitionOptions', '{}')),
        ),

        // 压缩与提醒（2026-11-29 审计补）。
        // 这三条是主链路的开关，之前一个都没暴露，只能在 cordis.patch.yml 里手改，
        // 等于「功能坏了也关不掉、想调也调不了」。
        E(Group, { title: t('group.compact') },
          E(Row, { label: t('compactionGuard'), hint: t('compactionGuard.hint') }, sw('compactionGuard')),
          E(Row, { label: t('resumeChars'), hint: t('resumeChars.hint') }, num('resumeChars')),
          E(Row, { label: t('autoCompactAtHalt'), hint: t('autoCompactAtHalt.hint') }, sw('autoCompactAtHalt')),
          E(Row, { label: t('reservedCompletionTokens'), hint: t('reservedCompletionTokens.hint') }, num('reservedCompletionTokens')),
          E(Row, { label: t('headroomTokens'), hint: t('headroomTokens.hint') }, num('headroomTokens')),
          E(Row, { label: t('officialThresholdRatio'), hint: t('officialThresholdRatio.hint') }, num('officialThresholdRatio')),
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
    const NODES = [
      { i: 0, he: 'Malkuth', zh: '王国',  x: 50, y: 94, pillar: 'mid'  },
      { i: 1, he: 'Yesod',   zh: '基础',  x: 50, y: 78, pillar: 'mid'  },
      { i: 2, he: 'Hod',     zh: '荣耀',  x: 28, y: 66, pillar: 'left' },
      { i: 3, he: 'Netzach', zh: '胜利',  x: 72, y: 66, pillar: 'right'},
      { i: 4, he: 'Tiferet', zh: '美丽',  x: 50, y: 56, pillar: 'mid'  },
      { i: 5, he: 'Gevurah', zh: '严厉',  x: 28, y: 44, pillar: 'left' },
      { i: 6, he: 'Chesed',  zh: '慈悲',  x: 72, y: 44, pillar: 'right'},
      { i: 7, he: 'Binah',   zh: '理解',  x: 28, y: 26, pillar: 'left' },
      { i: 8, he: 'Chokhmah',zh: '智慧',  x: 72, y: 26, pillar: 'right'},
      { i: 9, he: 'Kether',  zh: '王冠',  x: 50, y: 10, pillar: 'mid'  },
    ]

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

    // 一个质点
    function Seal(props) {
      const { node, data, onPick, active } = props
      const p = PALETTE[data.status] || PALETTE.pending
      const r = 5.2
      const used = data.used
      const ratio = data.stats?.total ? data.stats.done / data.stats.total : 0

      // 进度环：圆周 2πr，用 dash 表示完成比例
      const C = 2 * Math.PI * (r + 1.4)
      return E('g', {
        transform: `translate(${node.x} ${node.y})`,
        style: { cursor: used ? 'pointer' : 'default' },
        onClick: used ? () => onPick(data.id) : undefined,
        role: used ? 'button' : undefined,
        'aria-label': used
          ? `${data.name} ${data.stats.done}/${data.stats.total}` + (data.fruited ? '，已有果实' : '')
          : `${node.he} 空位`,
      },
        // 翼：这个质点已经有果实（下面有做完了的东西）。
        // 用两片弧线从两侧张开，不用文字——这个尺寸下文字会糊，
        // 而且不同字体宽度不一样，位置会飘。
        // 判据：fruited 为 true 时 SVG 里必须出现这两条 path。
        data.fruited
          ? E('g', { style: { animation: 'pipem-wing-glow 2.8s ease-in-out infinite' } },
              E('path', { d: `M${-r - 0.6} ${-1.2} Q${-r - 4} ${-5.2} ${-r - 6.4} ${-2.2}`,
                fill: 'none', stroke: 'var(--dsw-alias-state-success-primary, #3fb950)',
                strokeWidth: 0.8, strokeLinecap: 'round', opacity: 0.9 }),
              E('path', { d: `M${r + 0.6} ${-1.2} Q${r + 4} ${-5.2} ${r + 6.4} ${-2.2}`,
                fill: 'none', stroke: 'var(--dsw-alias-state-success-primary, #3fb950)',
                strokeWidth: 0.8, strokeLinecap: 'round', opacity: 0.9 }),
            )
          : null,
        // 发光圈（只在 in_progress / blocked 时亮）
        data.status !== 'pending' && data.status !== 'empty' && data.status !== 'done'
          ? E('circle', { r: r + 2.6, fill: 'none', stroke: p.glow, strokeWidth: 0.6, opacity: 0.35,
              style: { animation: 'pipem-seal-pulse 2.4s ease-in-out infinite' } })
          : null,
        // 外环
        E('circle', { r, fill: used ? 'var(--dsw-alias-bg-base, #1b1e21)' : 'transparent',
          stroke: p.ring, strokeWidth: used ? 1.1 : 0.5, opacity: used ? 1 : 0.45 }),
        // 进度环
        used && data.stats?.total
          ? E('circle', { r: r + 1.4, fill: 'none', stroke: p.ring, strokeWidth: 0.5, opacity: 0.85,
              strokeDasharray: `${C * ratio} ${C}`,
              transform: 'rotate(-90)',
              strokeLinecap: 'round' })
          : null,
        // 中间的字：有用到的显示阶段序号；空壳显示质点拉丁名的前两个字母。
        // 为什么是拉丁文缩写而不是中文首字：ta 要求专业术语保持拉丁文，
        // 而且这个尺寸下中文笔画会糊成一团，拉丁字母反而认得出来。
        E('text', {
          x: 0, y: 0, textAnchor: 'middle', dominantBaseline: 'central',
          fontSize: used ? 3.4 : 2.4, fill: p.text,
          style: { userSelect: 'none', fontWeight: used ? 600 : 400,
            fontFamily: used ? undefined : F_MONO, letterSpacing: used ? 0 : '.04em' },
        }, used ? String(node.i + 1) : node.he.slice(0, 2).toUpperCase()),
        // 完成数：贴在质点右下，和阶段名错开
        used && data.stats?.total
          ? E('text', { x: r + 1.2, y: r + 1.2, textAnchor: 'start', fontSize: 2.2,
              fill: p.text, opacity: 0.85,
              style: { userSelect: 'none', fontFamily: F_MONO } },
              `${data.stats.done}/${data.stats.total}`)
          : null,
        // 质点拉丁名：专业术语一律大写拉丁文，提示是哪个 Sephirah。
        // 字号按字母数缩——NAMES 从 HOD(3) 到 CHOKHMAH(8) 差得多，
        // 固定字号会让长的那个戳出质点外。
        E('text', { x: 0, y: -r - 2.8, textAnchor: 'middle',
          fontSize: node.he.length > 7 ? 2.0 : node.he.length > 5 ? 2.3 : 2.6,
          fill: 'var(--dsw-alias-label-secondary, #8a7f66)', opacity: used ? 0.95 : 0.5,
          style: { userSelect: 'none', fontFamily: F_MONO, letterSpacing: '.06em' } },
          node.he.toUpperCase()),
        // 阶段自己的名字（中文）：只在有用到的时候显示，压在质点下面
        used
          ? E('text', { x: 0, y: r + 4.6, textAnchor: 'middle', fontSize: 2.4,
              fill: 'var(--dsw-alias-label-primary, #cfc3a0)', opacity: 0.85,
              style: { userSelect: 'none' } },
              data.name.length > 7 ? data.name.slice(0, 6) + '…' : data.name)
          : null,
        // 溢出的阶段数
        data.overflow > 0
          ? E('text', { x: 0, y: -r - 6.6, textAnchor: 'middle', fontSize: 2.4,
              fill: 'var(--dsw-alias-label-tertiary, #6b7075)', style: { userSelect: 'none' } },
              `+${data.overflow}`)
          : null,
      )
    }

    /** 段式进度：十格 = 十个质点。比连续条好在能看出「卡在第几个」。 */
    function SegBar(props) {
      const seals = props.seals || []
      return E('div', { className: 'pipem-seg', 'aria-hidden': 'true' },
        seals.slice(0, 10).map(function (seal, i) {
          let cls = ''
          if (seal && seal.used) {
            if (seal.status === 'done') cls = 'done'
            else if (seal.status === 'blocked') cls = 'bad'
            else if ((seal.stats && seal.stats.done) > 0) cls = 'part'
            else cls = 'on'
          }
          return E('i', { key: i, className: cls })
        }),
      )
    }

    /**
     * 主视图：本对话的阶段清单。
     *
     * 为什么不再画一棵大 SVG 树（2026-12-02 看截图之后改的）：
     * 右侧栏宽 340px，十个质点 + 22 条连线 + 名字 + 进度全塞进去，
     * 渲染出来是一团糊。我原来那版被容器纵向拉满，viewBox 比例爆掉，
     * 文字变成又瘦又高的鬼影——截图一看就穿帮。
     * 窄栏里该给的是「能读的清单」，不是「能看的图」。
     * 树形保留成顶部一条 20px 高的缩略带，只表达「走到第几个」。
     */
    function Tree(props) {
      const { tree, onPick, picked, renderDetail } = props
      if (!tree) return E('div', { className: 'pipem-empty' }, '还没有计划')
      const seals = tree.seals || []
      const s = tree.stats || { total: 0, done: 0, ratio: 0 }
      const pct = Math.round((s.ratio || 0) * 100)
      const used = seals.filter(function (x) { return x.used })
      const fruited = used.filter(function (x) { return x.fruited }).length

      return E('div', { className: 'pipem-shell' },
        // 顶栏：左边是树的标识，右边是真实计数（装饰必须来自真数据）
        E('div', { className: 'pipem-hd' },
          E('span', { className: 'pipem-hd-t' }, 'Tree of Life'),
          E('span', { className: 'pipem-hd-f' },
            used.length + '/10 SEPHIRAH',
            E('em', null, '│'),
            s.done + '/' + s.total + ' TASK',
            E('em', null, '│'),
            E('b', null, pct + '%'),
          ),
        ),
        E('div', { className: 'pipem-bd' },
          // 目标：唯一的正文，给它最多呼吸
          E('div', { className: 'pipem-goal' },
            E('div', { style: { minWidth: 0, flex: 1 } },
              E('span', { className: 'pipem-goal-k' }, 'Objective'),
              E('div', { className: 'pipem-goal-v' }, tree.goal || '（还没设目标）'),
            ),
          ),

          // 十格细线：3px 高，只用两种色——
          // 锈橙 = 有机会（用到或正在做），毒绿 = 已完成，其余是底色。
          // 之前那是绿橙红紫四色的 18px 方块条，像进度条玩具，
          // 违反了「单一强调色只做填充」。现在压到一条线，靠位置读进度。
          E('div', { className: 'pipem-strip' },
            seals.map(function (seal, i) {
              const st = seal.used ? (seal.status || 'pending') : 'empty'
              return E('div', {
                key: i,
                className: 'cell ' + st,
                title: seal.seal.he + ' ' + seal.seal.zh +
                  (seal.used ? '　' + (seal.stats.done) + '/' + (seal.stats.total) : '　空位'),
              })
            }),
          ),
          // 刻度：1 和 10 两端标号，给这条线一个坐标感
          E('div', { className: 'pipem-scale' },
            E('span', null, '01 MALKUTH'),
            E('span', { style: { marginLeft: 'auto' } }, 'KETHER 10'),
          ),

          // 阶段清单：一行一个，细线分隔。这是主体。
          E('div', { className: 'pipem-list' },
            used.length === 0
              ? E('div', { className: 'pipem-empty' },
                  E('span', { className: 'pipem-empty-k' }, 'No Sephirah'),
                  '还没有阶段',
                  E('div', { style: { marginTop: 8, fontSize: 11, color: 'var(--pipem-ink-faint)' } },
                    '跟我说「把这件事拆成阶段」'))
              : used.map(function (seal) {
                  const st = seal.status
                  const isPicked = picked === seal.id
                  const mark = st === 'done' ? 'DONE'
                    : st === 'blocked' ? 'HOLD'
                    : st === 'in_progress' ? 'ACTV' : 'IDLE'
                  const row = E('div', {
                    key: seal.id,
                    className: 'pipem-row2' + (isPicked ? ' on' : ''),
                    onClick: function () { onPick(seal.id) },
                    role: 'button',
                    'aria-expanded': isPicked ? 'true' : 'false',
                  },
                    // 左：序号（真实位置，1-10）
                    E('span', { className: 'no' }, String(seal.index + 1).padStart(2, '0')),
                    // 中：拉丁名 + 阶段名
                    E('span', { className: 'main' },
                      E('span', { className: 'lat' }, seal.seal.he.toUpperCase()),
                      E('span', { className: 'nm' }, seal.name),
                    ),
                    // 右：状态 + 计数
                    E('span', { className: 'tail' },
                      seal.fruited ? E('span', { className: 'fruit-mark', title: '已有果实' }, '◆') : null,
                      E('span', { className: 'st ' + st }, mark),
                      E('span', { className: 'cnt' },
                        seal.stats.done + '/' + seal.stats.total),
                    ),
                  )
                  // 展开的详情直接跟在那一行后面，读起来是「清单里多了一段」，
                  // 而不是「弹出一个盖住清单的框」。
                  if (!isPicked || !renderDetail) return row
                  return [row, E('div', { key: seal.id + '-d' }, renderDetail(seal.id))]
                }),
          ),

          // 图例：只留三种真实状态
          E('div', { className: 'pipem-legend' },
            [['pending', 'IDLE', '未开始'], ['in_progress', 'ACTV', '在做'],
             ['blocked', 'HOLD', '卡住'], ['done', 'DONE', '完成']].map(function (x) {
              return E('span', { key: x[0] },
                E('i', { className: x[0] === 'done' ? 'done' : x[0] === 'blocked' ? 'bad'
                  : x[0] === 'in_progress' ? 'on' : '' }),
                x[1] + ' ' + x[2])
            }),
            E('span', { style: { marginLeft: 'auto', color: 'var(--pipem-toxic)' } },
              '◆ ' + fruited + ' FRUIT'),
          ),
        ),
      )
    }

    /**
     * 详情：展开某个阶段的任务和待办。
     *
     * 内联在清单下面，不用浮层（2026-12-02 改）：
     * 右侧栏只有 340px，268px 的浮层一展开就把清单盖掉大半，
     * 看的人不知道下面还有内容。内联展开读起来就是「清单里多了一段」。
     */
    function Detail(props) {
      const { tree, pickedId, onClose } = props
      if (!pickedId) return null
      const seal = (tree.seals || []).find((s) => s.id === pickedId)
      if (!seal) return null
      const tasks = seal.tasks || []
      const todos = tasks.reduce(function (n, t) { return n + (t.todos || []).length }, 0)

      return E('div', { className: 'pipem-det' },
        // 详情头：拉丁名 + 中文名 + 进度 + 关闭
        E('div', { className: 'pipem-det-h' },
          E('span', { className: 'lat' }, seal.seal.he.toUpperCase()),
          E('span', { className: 'zh' }, seal.seal.zh),
          E('span', { className: 'fig' },
            tasks.length + ' TASK', E('em', null, '│'),
            seal.stats.done + '/' + seal.stats.total),
          E('button', {
            className: 'x', onClick: onClose, 'aria-label': '收起',
          }, '×'),
        ),
        E('div', { className: 'pipem-det-b' },
          tasks.length === 0
            ? E('div', { style: { color: 'var(--pipem-ink-faint)', fontSize: 11 } },
                '这个阶段还没有任务')
            : tasks.map(function (t) {
                const st = t.status
                const mark = st === 'done' ? 'DONE'
                  : st === 'blocked' ? 'HOLD'
                  : st === 'in_progress' ? 'ACTV' : 'IDLE'
                return E('div', { key: t.id, className: 'tk' },
                  E('div', { className: 'tk-h' },
                    E('span', { className: 'st ' + st }, mark),
                    E('span', { className: 'nm' }, t.name),
                    E('span', { className: 'cnt' },
                      t.stats.done + '/' + t.stats.total),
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
          onError(String(e?.message || e))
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
      // __auto__ 表示「自动选第一个未完成的阶段」
      const usable = (tree.seals || []).filter(function (x) { return x.used })
      const autoPick = usable.find(function (x) { return x.status !== 'done' }) || usable[0]
      const pickedId = picked === '__auto__'
        ? (autoPick ? autoPick.id : null)
        : picked

      return E('div', { style: { position: 'relative', height: '100%', boxSizing: 'border-box' } },
        stale,
        E(Tree, {
          tree, picked: pickedId,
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
        E('div', { className: 'pipem-bd', style: { gap: 3, paddingTop: 10 } },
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
          var PLAN_KEY = 'dsh-pipem-plan'
          var PLAN_LABEL = function () { return '任务进度' }
          var ALL_KEY = 'dsh-pipem-plan-all'
          var ALL_LABEL = function () { return '任务总览' }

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
                  description: function () { return '我的目标、阶段、任务和待办' },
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
                  return E('span', { style: { fontSize: 11, letterSpacing: '.04em' } }, '任务进度')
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
