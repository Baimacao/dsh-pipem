/**
 * dsh-pipem — 浏览器端设置卡片。
 *
 * 一个任务：DSH 设置 → 哌甲酯，把 Config schema 的字段渲染成表单。
 * 0.10.0 起旧计划面板与只读数据路由已整体移除，只剩设置页。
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
      'haltAtRatio': '强制停手阈值',
      'haltAtRatio.hint': '上下文用到这个比例时强制停手，先写交接提示词再做别的。默认 0.78；0 = 不停手。',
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
      'haltAtRatio': 'Hard-stop threshold',
      'haltAtRatio.hint': 'Ratio that forces a stop to write a handoff. Default 0.78; 0 = off.',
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

        // ── 记忆星图（0.11.0）────────────────────────────────
        // 画布是深空观测台，属于 artwork、自带配色；周边控件用宿主可读的中性色，
        // 这样在浅色主题下也是嵌在页面里的一张图，不抢宿主界面的底色。
        '.pipem-star{position:relative;display:flex;flex-direction:column;width:100%;height:100%;',
        '  min-height:0;box-sizing:border-box;overflow:hidden;',
        '  background:#07090f;color:#e8dfcf;',
        '  font-family:"Microsoft YaHei UI","Segoe UI",system-ui,sans-serif;',
        '  --star-ink:#e8dfcf;--star-dim:#9a9283;--star-faint:#5f5c63;',
        '  --star-amber:#ef9314;--star-amber2:#d98218;--star-teal:#6fd6b0;--star-rule:rgba(232,223,207,.10)}',
        '.pipem-star *{box-sizing:border-box}',
        '.pipem-star-head{display:flex;align-items:center;gap:12px;flex:none;padding:13px 18px 11px;',
        '  background:linear-gradient(180deg,#0b0e16 0%,#080a10 100%);',
        '  border-bottom:1px solid rgba(239,147,20,.22);position:relative;z-index:4}',
        '.pipem-star-brand{display:flex;flex-direction:column;gap:2px;min-width:0}',
        '.pipem-star-eye{font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.20em;color:var(--star-amber);opacity:.9}',
        '.pipem-star-title{font-size:18px;font-weight:600;letter-spacing:.10em;color:var(--star-ink);line-height:1.25;white-space:nowrap}',
        '.pipem-star-title em{font-style:normal;font-family:' + F_MONO + ';font-size:9px;letter-spacing:.14em;',
        '  color:var(--star-dim);margin-left:8px;font-weight:400}',
        '.pipem-star-head-meta{margin-left:auto;display:flex;align-items:center;gap:8px;flex:0 1 auto;min-width:0;flex-wrap:wrap;justify-content:flex-end}',
        '.pipem-star-stat{font-family:' + F_MONO + ';font-size:9px;letter-spacing:.08em;color:var(--star-dim);white-space:nowrap}',
        '.pipem-star-stat b{color:var(--star-ink);font-weight:500}',
        '.pipem-star-search{display:flex;align-items:center;position:relative;flex:0 1 220px;min-width:120px}',
        '.pipem-star-search input{width:100%;height:28px;padding:0 26px 0 10px;border:1px solid rgba(232,223,207,.18);',
        '  border-radius:0;background:rgba(5,7,12,.72);color:var(--star-ink);font:inherit;font-size:11.5px;outline:none;',
        '  clip-path:polygon(0 0,100% 0,100% 100%,7px 100%,0 calc(100% - 7px));transition:border-color .14s}',
        '.pipem-star-search input::placeholder{color:rgba(232,223,207,.36)}',
        '.pipem-star-search input:focus{border-color:var(--star-amber)}',
        '.pipem-star-search .clr{position:absolute;right:4px;top:3px;width:22px;height:22px;border:0;background:none;',
        '  color:var(--star-dim);cursor:pointer;font-size:14px;line-height:1;padding:0}',
        '.pipem-star-search .clr:hover{color:var(--star-ink)}',
        '.pipem-star-btn{height:28px;padding:0 10px;border:1px solid rgba(232,223,207,.18);border-radius:0;',
        '  background:transparent;color:var(--star-dim);font-family:' + F_MONO + ';font-size:9px;letter-spacing:.10em;',
        '  cursor:pointer;white-space:nowrap;clip-path:polygon(0 0,100% 0,100% 100%,6px 100%,0 calc(100% - 6px));',
        '  transition:color .12s,border-color .12s,background .12s}',
        '.pipem-star-btn:hover{color:var(--star-ink);border-color:rgba(239,147,20,.55);background:rgba(239,147,20,.07)}',
        '.pipem-star-btn:focus-visible{outline:1px solid var(--star-amber);outline-offset:1px}',
        '.pipem-star-btn[aria-pressed=true]{color:#1a1208;border-color:var(--star-amber);background:var(--star-amber);font-weight:600}',
        '.pipem-star-btn.busy{opacity:.55;cursor:progress}',
        '.pipem-star-btn.only-sm{display:none}',
        '.pipem-star-bar{display:flex;align-items:center;gap:6px;flex:none;flex-wrap:wrap;padding:7px 18px;',
        '  background:#080a10;border-bottom:1px solid rgba(232,223,207,.08);position:relative;z-index:3}',
        '.pipem-star-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border:1px solid transparent;',
        '  border-radius:0;background:transparent;color:var(--star-dim);font-family:' + F_MONO + ';font-size:9.5px;',
        '  letter-spacing:.06em;cursor:pointer;white-space:nowrap;transition:color .12s,border-color .12s,background .12s}',
        '.pipem-star-chip:hover{color:var(--star-ink)}',
        '.pipem-star-chip.on{color:var(--star-amber);border-color:rgba(239,147,20,.48);background:rgba(239,147,20,.08)}',
        '.pipem-star-chip .ct{font-size:8.5px;opacity:.62}',
        '.pipem-star-chip .dot{width:5px;height:5px;border-radius:50%;flex:none}',
        '.pipem-star-bar .match{margin-left:auto;font-family:' + F_MONO + ';font-size:9px;letter-spacing:.06em;color:var(--star-dim);white-space:nowrap}',
        '.pipem-star-bar .match b{color:var(--star-amber);font-weight:500}',
        '.pipem-star-body{flex:1;min-height:0;display:flex;position:relative;overflow:hidden}',
        '.pipem-star-map{position:relative;flex:1;min-width:0;min-height:0;overflow:hidden;',
        '  background:radial-gradient(120% 100% at 50% 46%,#0c111b 0%,#080a11 55%,#05070c 100%)}',
        '.pipem-star-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;',
        '  cursor:grab;outline:none;user-select:none;-webkit-user-select:none}',
        '.pipem-star-canvas.grabbing{cursor:grabbing}',
        '.pipem-star-canvas:focus-visible{outline:1px solid rgba(239,147,20,.6);outline-offset:-3px}',
        '.pipem-star-hud{position:absolute;left:16px;top:13px;z-index:2;pointer-events:none;',
        '  font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.14em;line-height:1.8;color:rgba(232,223,207,.46)}',
        '.pipem-star-hud b{color:var(--star-amber);font-weight:500}',
        '.pipem-star-hint{position:absolute;left:16px;bottom:11px;z-index:2;pointer-events:none;',
        '  font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.09em;color:rgba(232,223,207,.34);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100% - 32px)}',
        '.pipem-star-corner{position:absolute;right:12px;bottom:10px;z-index:2;pointer-events:none;',
        '  font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.10em;color:rgba(232,223,207,.34)}',
        '.pipem-star-zoom{position:absolute;right:12px;top:12px;z-index:3;display:flex;flex-direction:column;gap:0}',
        '.pipem-star-zoom button{width:28px;height:28px;border:1px solid rgba(232,223,207,.16);margin-top:-1px;',
        '  background:rgba(8,10,16,.74);color:var(--star-dim);font-family:' + F_MONO + ';font-size:13px;line-height:1;',
        '  cursor:pointer;padding:0;transition:color .12s,border-color .12s,background .12s}',
        '.pipem-star-zoom button:first-child{margin-top:0}',
        '.pipem-star-zoom button:hover{color:var(--star-amber);border-color:rgba(239,147,20,.55);background:rgba(12,16,24,.92)}',
        '.pipem-star-zoom button:focus-visible{outline:1px solid var(--star-amber);outline-offset:-2px}',
        '.pipem-star-tip{position:absolute;left:0;top:0;z-index:8;display:none;max-width:286px;padding:8px 10px 9px;',
        '  background:rgba(9,12,19,.95);border:1px solid rgba(239,147,20,.40);',
        '  box-shadow:0 10px 30px rgba(0,0,0,.5);pointer-events:none;will-change:transform}',
        '.pipem-star-tip-k{display:block;font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.12em;color:var(--star-amber);margin-bottom:3px}',
        '.pipem-star-tip-t{display:block;font-size:11.5px;font-weight:600;color:var(--star-ink);line-height:1.45}',
        '.pipem-star-tip-p{margin:4px 0 0;font-size:11px;line-height:1.6;color:var(--star-dim);',
        '  overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}',
        '.pipem-star-aside{flex:none;width:318px;min-height:0;display:flex;flex-direction:column;overflow:hidden;',
        '  border-left:1px solid rgba(232,223,207,.10);background:rgba(8,10,16,.94);z-index:5}',
        '.pipem-star-aside-h{display:flex;align-items:center;gap:8px;flex:none;padding:12px 14px 9px;',
        '  border-bottom:1px solid rgba(232,223,207,.08)}',
        '.pipem-star-aside-h .k{font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.18em;color:var(--star-amber)}',
        '.pipem-star-aside-h .x{margin-left:auto;border:0;background:none;color:var(--star-dim);cursor:pointer;',
        '  font-size:16px;line-height:1;padding:0 2px;height:22px}',
        '.pipem-star-aside-h .x:hover{color:var(--star-ink)}',
        '.pipem-star-aside-b{flex:1;min-height:0;overflow:auto;padding:11px 14px 18px;display:flex;flex-direction:column;gap:8px;',
        '  overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(239,147,20,.38) transparent}',
        '.pipem-star-back{border:0;background:none;color:var(--star-amber);cursor:pointer;',
        '  font-family:' + F_MONO + ';font-size:9px;letter-spacing:.10em;padding:0;text-align:left;align-self:flex-start}',
        '.pipem-star-back:hover{color:#ffd38a}',
        '.pipem-star-dt{font-size:15px;font-weight:600;line-height:1.45;color:var(--star-ink);margin:0}',
        '.pipem-star-kv{display:flex;flex-wrap:wrap;gap:5px;align-items:center}',
        '.pipem-star-pill{display:inline-flex;align-items:center;gap:4px;font-family:' + F_MONO + ';font-size:8.5px;',
        '  letter-spacing:.06em;padding:2px 6px;border:1px solid rgba(232,223,207,.16);color:var(--star-dim);line-height:1.5;white-space:nowrap}',
        '.pipem-star-pill.hot{color:var(--star-amber);border-color:rgba(239,147,20,.42);background:rgba(239,147,20,.07)}',
        '.pipem-star-pill.ok{color:var(--star-teal);border-color:rgba(111,214,176,.34)}',
        '.pipem-star-pill.warn{color:#e0a08f;border-color:rgba(224,160,143,.34)}',
        '.pipem-star-pill .dot{width:5px;height:5px;border-radius:50%;flex:none}',
        '.pipem-star-text{margin:0;font-size:12.5px;line-height:1.85;color:#d8d0c0;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere}',
        '.pipem-star-text.dim{color:var(--star-dim)}',
        '.pipem-star-line{height:1px;background:rgba(232,223,207,.08);flex:none;margin:2px 0}',
        '.pipem-star-sec{display:flex;align-items:center;gap:8px;margin:5px 0 1px;',
        '  font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.16em;color:var(--star-dim);text-transform:uppercase}',
        '.pipem-star-sec::after{content:"";height:1px;flex:1;background:rgba(232,223,207,.09)}',
        '.pipem-star-sec b{color:var(--star-amber);font-weight:500}',
        '.pipem-star-lg{display:flex;align-items:center;gap:8px;width:100%;padding:6px 0;border:0;border-bottom:1px solid rgba(232,223,207,.055);',
        '  background:none;color:inherit;text-align:left;font:inherit;cursor:pointer;transition:background .12s}',
        '.pipem-star-lg:hover{background:rgba(255,255,255,.035)}',
        '.pipem-star-lg.on{background:rgba(239,147,20,.07)}',
        '.pipem-star-lg .dot{width:7px;height:7px;border-radius:50%;flex:none;box-shadow:0 0 8px currentColor}',
        '.pipem-star-lg .nm{flex:1;font-size:11.5px;color:#d8d0c0}',
        '.pipem-star-lg .en{font-family:' + F_MONO + ';font-size:8px;letter-spacing:.10em;color:var(--star-faint)}',
        '.pipem-star-lg .ct{font-family:' + F_MONO + ';font-size:10px;color:var(--star-dim);min-width:28px;text-align:right}',
        '.pipem-star-lg.on .ct{color:var(--star-amber)}',
        '.pipem-star-item{display:flex;flex-direction:column;gap:3px;width:100%;padding:8px 8px 8px 9px;border:0;',
        '  border-left:2px solid transparent;border-bottom:1px solid rgba(232,223,207,.055);background:none;color:inherit;',
        '  text-align:left;font:inherit;cursor:pointer;transition:background .12s,border-color .12s}',
        '.pipem-star-item:hover{background:rgba(255,255,255,.035)}',
        '.pipem-star-item.on{background:rgba(239,147,20,.08);border-left-color:var(--star-amber)}',
        '.pipem-star-item-k{display:flex;align-items:center;gap:6px;font-family:' + F_MONO + ';font-size:8.5px;letter-spacing:.08em;color:var(--star-amber2)}',
        '.pipem-star-item-k .dot{width:4px;height:4px;border-radius:50%;flex:none}',
        '.pipem-star-item-k .tm{margin-left:auto;color:var(--star-faint);letter-spacing:.02em}',
        '.pipem-star-item-t{font-size:12px;color:var(--star-ink);line-height:1.45;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.pipem-star-item-p{font-size:11px;line-height:1.55;color:var(--star-dim);overflow:hidden;display:-webkit-box;',
        '  -webkit-line-clamp:2;-webkit-box-orient:vertical}',
        '.pipem-star-empty{padding:18px 4px;font-size:11.5px;line-height:1.75;color:var(--star-dim);text-align:center}',
        '.pipem-star-state{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;',
        '  gap:8px;text-align:center;padding:24px;pointer-events:none;color:var(--star-dim)}',
        '.pipem-star-state .glyph{width:46px;height:46px;border:1px solid rgba(239,147,20,.35);border-radius:50%;position:relative;opacity:.8}',
        '.pipem-star-state .glyph::before,.pipem-star-state .glyph::after{content:"";position:absolute;left:50%;top:50%;width:5px;height:5px;',
        '  border-radius:50%;background:var(--star-amber);transform:translate(-50%,-50%);box-shadow:0 0 12px var(--star-amber)}',
        '.pipem-star-state .glyph::after{width:2px;height:2px;left:75%;top:26%;opacity:.6}',
        '.pipem-star-state b{color:var(--star-ink);font-size:13px;font-weight:600;letter-spacing:.06em}',
        '.pipem-star-state span{font-size:11.5px;line-height:1.7;max-width:360px}',
        '.pipem-star-state button{pointer-events:auto;margin-top:4px}',
        '.pipem-star-err{position:absolute;left:50%;bottom:42px;transform:translateX(-50%);z-index:6;display:flex;align-items:center;gap:9px;',
        '  padding:6px 10px;background:rgba(30,12,10,.94);border:1px solid rgba(224,120,95,.45);color:#f0b3a5;',
        '  font-size:11px;line-height:1.5;max-width:calc(100% - 28px);box-shadow:0 8px 24px rgba(0,0,0,.45)}',
        '.pipem-star-err button{border:1px solid rgba(224,120,95,.4);background:none;color:#f0b3a5;font:inherit;font-size:10px;padding:2px 7px;cursor:pointer;white-space:nowrap}',
        '.pipem-star-loading{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:1;',
        '  font-family:' + F_MONO + ';font-size:9px;letter-spacing:.16em;color:rgba(232,223,207,.4);pointer-events:none}',
        '@media (max-width: 920px){',
        '  .pipem-star-head{padding:11px 13px 9px;gap:9px;flex-wrap:wrap}',
        '  .pipem-star-title{font-size:16px}',
        '  .pipem-star-title em{display:none}',
        '  .pipem-star-head-meta{margin-left:0;flex:1 1 100%;justify-content:flex-start}',
        '  .pipem-star-search{flex:1 1 150px}',
        '  .pipem-star-bar{padding:7px 13px}',
        '  .pipem-star-btn.only-sm{display:inline-flex;align-items:center}',
        '  .pipem-star-aside{position:absolute;right:0;top:0;bottom:0;width:min(318px,88%);transform:translateX(102%);',
        '    transition:transform .22s cubic-bezier(.22,.8,.3,1);box-shadow:-14px 0 34px rgba(0,0,0,.55)}',
        '  .pipem-star-aside.open{transform:none}',
        '  .pipem-star-hint{max-width:calc(100% - 24px);left:12px}',
        '}',
        '@media (prefers-reduced-motion:reduce){',
        '  .pipem-star-aside{transition:none}',
        '  .pipem-star-btn,.pipem-star-chip,.pipem-star-item{transition:none}',
        '}',

        // 设置控件在「减少动态效果」下不做过渡
        '@media (prefers-reduced-motion:reduce){',
        '  .pipem-sw .knb,.pipem-sw .trk,.pipem-btn{transition:none}',
        '  .pipem-group>.pipem-gh::after{transition:none}',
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
          // warnAtRatio 自 2026-11-24 起已废弃（Config 里只为老配置保留），面板上还摆着
          // 一个写着旧默认值和旧约束的输入框只会误导人——已从面板移除。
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

    // ── 记忆星图（0.11.0）────────────────────────────────
    // 画布不是 React 渲染的：1200+ 颗星若每帧走虚拟 DOM 会掉帧。
    // 这里是一个独立的 Canvas 2D 引擎，React 只负责把快照/筛选/选中喂进来。
    // 性能做法（参考 particle-system skill）：
    //   · 光晕用预渲染 sprite + drawImage，不在每帧新建 gradient
    //   · 背景（深空、星云、远星）只在 resize 时画一次，缓存在离屏 canvas
    //   · 每帧只画一次；页面隐藏 / 不在视口 / 关闭动效 / 组件卸载时停 rAF
    //   · 相机用指数缓动，目标值不变时直接收敛；无每帧对象分配
    //   · 小数据用 canvas，不上 WebGL（1000 量级 2D 足够，省 GPU 和兼容麻烦）
    var STAR_COLORS = {
      longterm: '#ffd38a',
      self: '#8fe0c0',
      tact: '#c7a8ff',
      promiseActive: '#ffb36b',
      promiseDone: '#6fd6b0',
      promiseDropped: '#7b7c88',
      summary: '#f2a541',
      summaryLater: '#d6c08b',
      review: '#8faac9',
      note: '#dfe6f4',
      linked: '#7fd0b8',
    }
    var STAR_KIND_META = {
      longterm: { label: '长期笔记', en: 'LONG-TERM', color: '#ffd38a' },
      note: { label: '随手记', en: 'NOTES', color: '#dfe6f4' },
      summary: { label: '小结', en: 'SUMMARIES', color: '#f2a541' },
      promise: { label: '约定', en: 'PROMISES', color: '#ffb36b' },
      review: { label: '复盘', en: 'REVIEWS', color: '#8faac9' },
      tact: { label: '分寸', en: 'TACT', color: '#c7a8ff' },
      self: { label: '自述', en: 'SELF', color: '#8fe0c0' },
      linked: { label: '个人记忆', en: 'LINKED', color: '#7fd0b8' },
    }
    var STAR_KIND_ORDER = ['note', 'summary', 'promise', 'review', 'tact', 'self', 'longterm', 'linked']
    var STAR_ROUTE = 'dsh-pipem/star-map'
    var STAR_KEY = 'dsh-pipem-star'
    var STAR_GLYPH = {
      longterm: '\u2726', note: '\u00b7', summary: '\u25c6', promise: '\u25c7',
      review: '\u25e6', tact: '\u25b3', self: '\u25ce', linked: '\u25a1',
    }

    function routeUrl(path) {
      var base = (typeof document !== 'undefined' && typeof document.baseURI === 'string' && document.baseURI)
        ? document.baseURI
        : (typeof location !== 'undefined' ? location.href : 'http://127.0.0.1/')
      try {
        return new URL(String(path).replace(/^\/+/, ''), base).href
      } catch (e) {
        return String(path).replace(/^\/+/, '')
      }
    }

    function starHash(s) {
      var h = 2166136261
      s = String(s == null ? '' : s)
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
      return h >>> 0
    }

    function starPad(n) { return n < 10 ? '0' + n : String(n) }

    function formatStarTime(at) {
      if (!at) return ''
      var d = new Date(at)
      if (Number.isNaN(d.getTime())) return String(at).slice(0, 16)
      return d.getFullYear() + '-' + starPad(d.getMonth() + 1) + '-' + starPad(d.getDate())
        + ' ' + starPad(d.getHours()) + ':' + starPad(d.getMinutes())
    }

    function prefersReducedMotion() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      } catch (e) { return false }
    }

    function starColorOf(n) {
      if (n.kind === 'promise') {
        return n.state === 'done' ? STAR_COLORS.promiseDone
          : n.state === 'dropped' ? STAR_COLORS.promiseDropped : STAR_COLORS.promiseActive
      }
      if (n.kind === 'summary') return n.state === 'later' ? STAR_COLORS.summaryLater : STAR_COLORS.summary
      return STAR_COLORS[n.kind] || STAR_COLORS.note
    }

    function starRadiusOf(n) {
      if (n.kind === 'note') return 0.62 + 1.2 * Math.max(0, Math.min(1, Number(n.weight) || 0))
      if (n.kind === 'longterm') return 6.2
      if (n.kind === 'summary') return n.state === 'later' ? 2.0 : 2.5
      if (n.kind === 'promise') return n.state === 'active' ? 2.6 : 2.1
      if (n.kind === 'self') return 3.0
      if (n.kind === 'tact') return 2.4
      if (n.kind === 'review') return 1.0
      if (n.kind === 'linked') return 2.0
      return 1.8
    }

    function makeStarGlow(color) {
      if (typeof document === 'undefined' || !document.createElement) return null
      var c = document.createElement('canvas')
      c.width = 64; c.height = 64
      var g = c.getContext && c.getContext('2d')
      if (!g) return null
      var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      // 光晕本身不再带白心：白心由每颗星的实心核单独画，避免密集星群糊成白球。
      grd.addColorStop(0, color + 'e0')
      grd.addColorStop(0.16, color + '7a')
      grd.addColorStop(0.42, color + '24')
      grd.addColorStop(0.72, color + '08')
      grd.addColorStop(1, color + '00')
      g.fillStyle = grd
      g.fillRect(0, 0, 64, 64)
      return c
    }

    function createStarRenderer(canvas, opts) {
      opts = opts || {}
      var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null
      if (!ctx) return { setData: function () {}, setFilter: function () {}, setSelected: function () {}, setMotion: function () {}, focusNode: function () {}, resetView: function () {}, zoomBy: function () {}, destroy: function () {} }
      var w = 0, h = 0, dpr = 1, R = 1, cx = 0, cy = 0
      var bg = null
      var nodes = [], byId = new Map(), edges = [], edgePairs = [], edgeByGroup = new Map()
      var snapshot = null
      var activeKind = 'all', query = ''
      var matchSet = new Set(), matchCount = 0
      var selectedId = null, hoverId = null
      var motion = true, pageVisible = true, inView = true, destroyed = false
      var running = false, rafId = 0, lastTs = 0, time = 0, introAt = 0
      var cam = { x: 0, y: 0, z: 1 }
      var target = { x: 0, y: 0, z: 1 }
      var drag = null
      var pointerInside = false
      var dust = [], dustColors = ['#e8dfcf', '#ef9314', '#8faac9', '#8fe0c0']
      for (var di = 0; di < 34; di++) {
        dust.push({
          x: (starHash('dust-x-' + di) % 1000) / 1000,
          y: (starHash('dust-y-' + di) % 1000) / 1000,
          r: 0.55 + (starHash('dust-r-' + di) % 100) / 110,
          a: 0.10 + (starHash('dust-a-' + di) % 100) / 360,
          sx: 0.010 + (starHash('dust-sx-' + di) % 100) / 9000,
          sy: -0.006 - (starHash('dust-sy-' + di) % 100) / 9000,
          ph: ((starHash('dust-ph-' + di) % 628) / 100),
          c: dustColors[di % dustColors.length],
        })
      }
      var sprites = {}
      function sprite(color) {
        if (!sprites[color]) sprites[color] = makeStarGlow(color)
        return sprites[color]
      }

      function clamp(n, lo, hi) { return n < lo ? lo : n > hi ? hi : n }
      function easeOutCubic(t) { t = clamp(t, 0, 1); var p = 1 - t; return 1 - p * p * p }
      function screenX(n, c) { return cx + c.x + n.x * R * c.z }
      function screenY(n, c) { return cy + c.y + n.y * R * c.z }
      function worldToScreen(x, y, c) { return { x: cx + c.x + x * R * c.z, y: cy + c.y + y * R * c.z } }
      function nodeR(n, z) { return (n._r || 2) * (0.82 + 0.18 * z) }

      function applyFilter() {
        var q = String(query || '').toLowerCase()
        matchSet = new Set()
        matchCount = 0
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i]
          if (activeKind !== 'all' && n.kind !== activeKind) continue
          if (q && (String(n.title || '') + ' ' + String(n.preview || '')).toLowerCase().indexOf(q) < 0) continue
          matchSet.add(n.id); matchCount++
        }
      }

      function buildEdges() {
        edgePairs = []
        edgeByGroup = new Map()
        for (var i = 0; i < edges.length; i++) {
          var e = edges[i]
          var a = byId.get(e.from), b = byId.get(e.to)
          if (!a || !b) continue
          var p = { a: a, b: b, kind: e.kind, group: e.group == null ? -1 : e.group }
          edgePairs.push(p)
          if (p.kind === 'thread') {
            if (!edgeByGroup.has(p.group)) edgeByGroup.set(p.group, [])
            edgeByGroup.get(p.group).push(p)
          }
        }
      }

      function buildBackground() {
        bg = document.createElement('canvas')
        bg.width = Math.max(1, Math.round(w * dpr))
        bg.height = Math.max(1, Math.round(h * dpr))
        var g = bg.getContext('2d')
        if (!g) return
        g.setTransform(dpr, 0, 0, dpr, 0, 0)
        var grd = g.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.max(w, h) * 0.74)
        grd.addColorStop(0, '#0d121c')
        grd.addColorStop(0.48, '#080b12')
        grd.addColorStop(1, '#05070c')
        g.fillStyle = grd
        g.fillRect(0, 0, w, h)
        // 一层很淡的星云；颜色只属于画面，不表达数据
        function nebula(x, y, r, color) {
          var ng = g.createRadialGradient(w * x, h * y, 0, w * x, h * y, r)
          ng.addColorStop(0, color)
          ng.addColorStop(1, 'rgba(0,0,0,0)')
          g.fillStyle = ng
          g.fillRect(0, 0, w, h)
        }
        nebula(0.72, 0.28, Math.max(w, h) * 0.54, 'rgba(120,76,30,0.12)')
        nebula(0.22, 0.72, Math.max(w, h) * 0.48, 'rgba(34,76,84,0.11)')
        nebula(0.50, 0.50, Math.min(w, h) * 0.34, 'rgba(60,68,112,0.08)')
        // 远星：固定种子，只是氛围；真实数据的星单独画
        for (var i = 0; i < 150; i++) {
          var x = (starHash('bg-x-' + i) % 10000) / 10000 * w
          var y = (starHash('bg-y-' + i) % 10000) / 10000 * h
          var r = 0.35 + (starHash('bg-r-' + i) % 100) / 170
          var a = 0.10 + (starHash('bg-a-' + i) % 100) / 520
          g.fillStyle = 'rgba(205,214,232,' + a.toFixed(3) + ')'
          g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill()
        }
        var vg = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
        vg.addColorStop(0, 'rgba(0,0,0,0)')
        vg.addColorStop(1, 'rgba(0,0,0,0.42)')
        g.fillStyle = vg
        g.fillRect(0, 0, w, h)
      }

      function resize() {
        var rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: canvas.clientWidth || 0, height: canvas.clientHeight || 0 }
        var nw = Math.round(rect.width || canvas.clientWidth || 0)
        var nh = Math.round(rect.height || canvas.clientHeight || 0)
        if (nw < 2 || nh < 2) return
        var nd = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1)
        if (nw === w && nh === h && nd === dpr && bg) return
        w = nw; h = nh; dpr = nd
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
        if (canvas.style) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px' }
        R = Math.min(w, h) * 0.435
        cx = w * 0.5; cy = h * 0.5
        buildBackground()
        drawNow()
      }

      function drawStarMark(n, x, y, r, alpha, color, isSelected, isHover, glowBoost) {
        var c = color
        // glow sprite
        var sp = sprite(c)
        var glowOn = n.kind !== 'note' || isSelected || isHover || (Number(n.weight) || 0) > 0.55
        if (sp && glowOn) {
          var gs = r * (n.kind === 'note' ? 3.3 : n.kind === 'longterm' ? 5.2 : 4.2) * (glowBoost || 1)
          ctx.globalAlpha = alpha * (isSelected || isHover ? 1 : n.kind === 'note' ? 0.55 : 0.86)
          ctx.drawImage(sp, x - gs / 2, y - gs / 2, gs, gs)
        }
        ctx.globalAlpha = alpha
        ctx.fillStyle = c
        ctx.strokeStyle = c
        if (n.kind === 'note') {
          ctx.beginPath(); ctx.arc(x, y, Math.max(0.55, r * 0.52), 0, Math.PI * 2); ctx.fill()
        } else if (n.kind === 'longterm') {
          ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, r * 0.40), 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = '#fff4da'
          ctx.beginPath(); ctx.arc(x, y, Math.max(0.9, r * 0.20), 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = c
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.moveTo(x - r * 2.5, y); ctx.lineTo(x + r * 2.5, y); ctx.moveTo(x, y - r * 2.5); ctx.lineTo(x, y + r * 2.5); ctx.stroke()
          ctx.globalAlpha = alpha * 0.55
          ctx.beginPath(); ctx.moveTo(x - r * 1.35, y - r * 1.35); ctx.lineTo(x + r * 1.35, y + r * 1.35); ctx.moveTo(x + r * 1.35, y - r * 1.35); ctx.lineTo(x - r * 1.35, y + r * 1.35); ctx.stroke()
        } else if (n.kind === 'summary') {
          ctx.lineWidth = 1
          var len = r * (n.state === 'later' ? 1.9 : 2.6)
          ctx.beginPath(); ctx.moveTo(x - len, y); ctx.lineTo(x + len, y); ctx.moveTo(x, y - len); ctx.lineTo(x, y + len); ctx.stroke()
          ctx.beginPath(); ctx.arc(x, y, Math.max(1.15, r * 0.42), 0, Math.PI * 2); ctx.fill()
        } else if (n.kind === 'promise') {
          var s = r * (n.state === 'active' ? 1.02 : 0.86)
          ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath()
          if (n.state === 'active' || n.state === 'done') { ctx.fill(); ctx.strokeStyle = '#0a0d14'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.arc(x, y, s * 0.22, 0, Math.PI * 2); ctx.fill() }
          else { ctx.lineWidth = 1; ctx.stroke() }
        } else if (n.kind === 'self') {
          ctx.lineWidth = 1.1
          ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0, Math.PI * 2); ctx.stroke()
          ctx.beginPath(); ctx.arc(x, y, Math.max(1.1, r * 0.32), 0, Math.PI * 2); ctx.fill()
        } else if (n.kind === 'tact') {
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.9, y + r * 0.72); ctx.lineTo(x - r * 0.9, y + r * 0.72); ctx.closePath(); ctx.stroke()
          ctx.beginPath(); ctx.arc(x, y + r * 0.12, Math.max(0.8, r * 0.26), 0, Math.PI * 2); ctx.fill()
        } else if (n.kind === 'review') {
          ctx.globalAlpha = alpha * 0.9
          ctx.fillRect(x - 0.8, y - 1.5, 1.6, 3)
        } else if (n.kind === 'linked') {
          ctx.lineWidth = 1
          ctx.strokeRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6)
          ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, r * 0.25), 0, Math.PI * 2); ctx.fill()
        } else {
          ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0, Math.PI * 2); ctx.fill()
        }
        ctx.globalAlpha = 1
      }

      function drawLabel(text, x, y, color, align, alpha) {
        if (x < -80 || y < -20 || x > w + 80 || y > h + 20) return
        ctx.font = '9px ' + F_MONO
        ctx.textAlign = align || 'center'
        ctx.textBaseline = 'middle'
        ctx.lineJoin = 'round'
        ctx.globalAlpha = (alpha == null ? 0.52 : alpha) * 0.82
        ctx.strokeStyle = 'rgba(5,7,12,0.92)'
        ctx.lineWidth = 3
        ctx.strokeText(text, x, y)
        ctx.fillStyle = color
        ctx.globalAlpha = alpha == null ? 0.52 : alpha
        ctx.fillText(text, x, y)
        ctx.globalAlpha = 1
      }

      function advance(dt) {
        if (!motion) {
          cam.x = target.x; cam.y = target.y; cam.z = target.z
          return
        }
        time += dt
        var k = 1 - Math.exp(-dt * 9)
        cam.x += (target.x - cam.x) * k
        cam.y += (target.y - cam.y) * k
        cam.z += (target.z - cam.z) * k
        if (Math.abs(target.x - cam.x) < 0.25) cam.x = target.x
        if (Math.abs(target.y - cam.y) < 0.25) cam.y = target.y
        if (Math.abs(target.z - cam.z) < 0.0015) cam.z = target.z
      }

      function snapCam() {
        cam.x = target.x; cam.y = target.y; cam.z = target.z
      }

      function ring(label, radius, alpha, dash) {
        var x = cx + cam.x, y = cy + cam.y, rr = radius * R * cam.z
        if (rr < 2) return
        ctx.save()
        ctx.beginPath()
        ctx.arc(x, y, rr, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(232,223,207,' + alpha + ')'
        ctx.lineWidth = 1
        if (dash && motion) { ctx.setLineDash(dash); ctx.lineDashOffset = -time * 2.5 }
        ctx.stroke()
        ctx.restore()
      }

      function labelAt(text, wx, wy, color, align, alpha) {
        var p = worldToScreen(wx, wy, cam)
        drawLabel(text, p.x, p.y, color, align, alpha)
      }

      function draw(now) {
        if (destroyed || w < 2 || h < 2) return
        if (!bg) buildBackground()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(bg, 0, 0, canvas.width, canvas.height)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        var intro = motion && introAt ? easeOutCubic((now - introAt) / 620) : 1
        var hasFilter = activeKind !== 'all' || !!query
        var fade = hasFilter ? 0.42 : 1
        var selected = selectedId ? byId.get(selectedId) : null
        var hover = hoverId ? byId.get(hoverId) : null
        var activeGroup = -1
        if (hover && hover.kind === 'note') activeGroup = hover.group
        else if (selected && selected.kind === 'note') activeGroup = selected.group
        var ox = cx + cam.x, oy = cy + cam.y

        // 浮尘：屏幕空间的慢速粒子，给静止画面一点呼吸感；不表达数据
        if (motion && intro > 0.2) {
          for (var d = 0; d < dust.length; d++) {
            var p = dust[d]
            var px = ((p.x + time * p.sx) % 1 + 1) % 1 * w
            var py = ((p.y + time * p.sy) % 1 + 1) % 1 * h
            ctx.globalAlpha = p.a * (0.55 + 0.45 * Math.sin(time * 0.7 + p.ph)) * intro
            ctx.fillStyle = p.c
            ctx.beginPath(); ctx.arc(px, py, p.r, 0, Math.PI * 2); ctx.fill()
          }
          ctx.globalAlpha = 1
        }

        // 星轨：轨道半径对应各类记忆；只是坐标线，不是卡片
        ring('', 0.17, 0.055)
        ring('', 0.24, 0.05)
        ring('', 0.325, 0.11)
        ring('', 0.445, 0.10)
        ring('', 0.512, 0.07)
        ring('', 0.60, 0.055, [2, 6])
        ring('', 0.79, 0.035, [1, 8])
        // 十字准线 + 外圈刻度（观测台语汇）
        ctx.save()
        ctx.strokeStyle = 'rgba(232,223,207,0.045)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(ox - R * cam.z, oy); ctx.lineTo(ox + R * cam.z, oy)
        ctx.moveTo(ox, oy - R * cam.z); ctx.lineTo(ox, oy + R * cam.z)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(232,223,207,0.13)'
        for (var t = 0; t < 72; t++) {
          var a = t * Math.PI / 36
          var long = t % 6 === 0
          var r1 = 0.985, r2 = long ? 0.962 : 0.973
          ctx.beginPath()
          ctx.moveTo(ox + Math.cos(a) * r1 * R * cam.z, oy + Math.sin(a) * r1 * R * cam.z)
          ctx.lineTo(ox + Math.cos(a) * r2 * R * cam.z, oy + Math.sin(a) * r2 * R * cam.z)
          ctx.stroke()
        }
        ctx.restore()

        // 连线：全部来自真实关系（同会话按时间相邻 / 小结 covers / 新理解 extends / 双自述）
        ctx.save()
        ctx.lineCap = 'round'
        ctx.lineWidth = 1
        ctx.beginPath()
        for (var i = 0; i < edgePairs.length; i++) {
          var e = edgePairs[i]
          if (e.kind !== 'thread') continue
          ctx.moveTo(screenX(e.a, cam), screenY(e.a, cam))
          ctx.lineTo(screenX(e.b, cam), screenY(e.b, cam))
        }
        ctx.strokeStyle = 'rgba(186,204,232,' + (0.095 * intro * fade).toFixed(3) + ')'
        ctx.stroke()

        ctx.beginPath()
        for (i = 0; i < edgePairs.length; i++) {
          e = edgePairs[i]
          if (e.kind !== 'covers') continue
          ctx.moveTo(screenX(e.a, cam), screenY(e.a, cam))
          ctx.lineTo(screenX(e.b, cam), screenY(e.b, cam))
        }
        ctx.strokeStyle = 'rgba(242,165,65,' + (0.16 * intro * fade).toFixed(3) + ')'
        ctx.stroke()

        ctx.beginPath()
        for (i = 0; i < edgePairs.length; i++) {
          e = edgePairs[i]
          if (e.kind !== 'extends' && e.kind !== 'twin') continue
          ctx.moveTo(screenX(e.a, cam), screenY(e.a, cam))
          ctx.lineTo(screenX(e.b, cam), screenY(e.b, cam))
        }
        ctx.strokeStyle = 'rgba(214,192,139,' + (0.20 * intro * fade).toFixed(3) + ')'
        ctx.stroke()

        // 选中/悬停笔记的星座线：整条会话星座提亮
        if (activeGroup >= 0) {
          var gl = edgeByGroup.get(activeGroup) || []
          ctx.beginPath()
          for (i = 0; i < gl.length; i++) {
            e = gl[i]
            ctx.moveTo(screenX(e.a, cam), screenY(e.a, cam))
            ctx.lineTo(screenX(e.b, cam), screenY(e.b, cam))
          }
          ctx.strokeStyle = 'rgba(239,147,20,' + (0.58 * intro).toFixed(3) + ')'
          ctx.lineWidth = 1.35
          ctx.stroke()
          ctx.lineWidth = 1
        }
        // 选中信标/笔记直接相连的关系线
        if (selectedId) {
          ctx.beginPath()
          for (i = 0; i < edgePairs.length; i++) {
            e = edgePairs[i]
            if (e.kind === 'thread') continue
            if (e.a.id !== selectedId && e.b.id !== selectedId) continue
            ctx.moveTo(screenX(e.a, cam), screenY(e.a, cam))
            ctx.lineTo(screenX(e.b, cam), screenY(e.b, cam))
          }
          ctx.strokeStyle = 'rgba(255,211,138,' + (0.62 * intro).toFixed(3) + ')'
          ctx.lineWidth = 1.25
          ctx.stroke()
          ctx.lineWidth = 1
        }
        ctx.restore()

        // 星体
        var matchesToRing = !!query && matchCount > 0 && matchCount <= 160
        for (i = 0; i < nodes.length; i++) {
          var n = nodes[i]
          var nx = screenX(n, cam), ny = screenY(n, cam)
          if (nx < -36 || ny < -36 || nx > w + 36 || ny > h + 36) continue
          var isDim = hasFilter && !matchSet.has(n.id)
          var isSel = n.id === selectedId
          var isHov = n.id === hoverId
          var rr = nodeR(n, cam.z)
          var baseAlpha = n.kind === 'note' ? (isSel || isHov ? 1 : 0.22 + 0.62 * clamp(Number(n.weight) || 0, 0, 1)) : 0.94
          var alpha = (isDim ? (n.kind === 'note' ? 0.07 : 0.13) : baseAlpha) * intro
          var tw = 1
          if (!isDim && motion) {
            if (n.kind === 'note' && n.weight > 0.70) tw = 0.90 + 0.10 * Math.sin(time * 1.25 + n._phase)
            else if (n.kind === 'promise' && n.state === 'active') tw = 0.88 + 0.12 * Math.sin(time * 1.05 + n._phase)
            else if (n.kind === 'summary' && n.state !== 'later') tw = 0.9 + 0.1 * Math.sin(time * 0.9 + n._phase)
          }
          var glowBoost = (isSel || isHov) ? 1.55 : (matchesToRing && matchSet.has(n.id) ? 1.18 : 1)
          drawStarMark(n, nx, ny, rr, alpha * tw, starColorOf(n), isSel, isHov, glowBoost)
          if (matchesToRing && matchSet.has(n.id) && !isSel && !isHov && n.kind !== 'note') {
            ctx.globalAlpha = 0.38 * intro
            ctx.strokeStyle = STAR_COLORS.summary
            ctx.lineWidth = 1
            ctx.beginPath(); ctx.arc(nx, ny, rr + 4.5, 0, Math.PI * 2); ctx.stroke()
            ctx.globalAlpha = 1
          }
        }

        // 长期笔记核心：呼吸环 + 旋转虚线环（只作用于核心，不动整张图）
        if (byId.has('longterm')) {
          var core = byId.get('longterm')
          var kx = screenX(core, cam), ky = screenY(core, cam)
          var kr = nodeR(core, cam.z)
          var pulse = motion ? 0.5 + 0.5 * Math.sin(time * 1.15) : 0.5
          ctx.save()
          ctx.strokeStyle = 'rgba(255,211,138,' + (0.25 + 0.18 * pulse).toFixed(3) + ')'
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(kx, ky, kr * (3.1 + 0.5 * pulse), 0, Math.PI * 2); ctx.stroke()
          ctx.setLineDash([2, 6])
          ctx.lineDashOffset = motion ? -time * 5 : 0
          ctx.strokeStyle = 'rgba(255,211,138,0.28)'
          ctx.beginPath(); ctx.arc(kx, ky, kr * 4.7, 0, Math.PI * 2); ctx.stroke()
          ctx.restore()
        }

        // 悬停/选中光环
        if (hover && hover.id !== selectedId) {
          var hp = worldToScreen(hover.x, hover.y, cam)
          ctx.save()
          ctx.strokeStyle = 'rgba(232,223,207,0.55)'
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(hp.x, hp.y, Math.max(7, nodeR(hover, cam.z) + 6), 0, Math.PI * 2); ctx.stroke()
          ctx.restore()
        }
        if (selected) {
          var sp = worldToScreen(selected.x, selected.y, cam)
          var sr = Math.max(8, nodeR(selected, cam.z) + 8)
          var p2 = motion ? 0.5 + 0.5 * Math.sin(time * 2.1) : 0
          ctx.save()
          ctx.strokeStyle = 'rgba(255,211,138,0.92)'
          ctx.lineWidth = 1.2
          ctx.beginPath(); ctx.arc(sp.x, sp.y, sr + p2 * 2.2, 0, Math.PI * 2); ctx.stroke()
          ctx.strokeStyle = 'rgba(255,211,138,0.38)'
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(sp.x, sp.y, sr + 5 + p2 * 3, 0, Math.PI * 2); ctx.stroke()
          // 准星四个短刻度
          var tick = sr + 11
          ctx.beginPath()
          ctx.moveTo(sp.x - tick, sp.y); ctx.lineTo(sp.x - tick + 5, sp.y)
          ctx.moveTo(sp.x + tick, sp.y); ctx.lineTo(sp.x + tick - 5, sp.y)
          ctx.moveTo(sp.x, sp.y - tick); ctx.lineTo(sp.x, sp.y - tick + 5)
          ctx.moveTo(sp.x, sp.y + tick); ctx.lineTo(sp.x, sp.y + tick - 5)
          ctx.stroke()
          ctx.restore()
        }

        // 轨道铭牌：文字是真计数，不是装饰数字
        var st = snapshot && snapshot.stats ? snapshot.stats : {}
        if (byId.has('longterm')) {
          var cp = worldToScreen(0, 0, cam)
          drawLabel('LONG-TERM · 长期笔记', cp.x, cp.y + Math.max(22, nodeR(byId.get('longterm'), cam.z) * 2.6), '#ffd38a', 'center', 0.72 * intro)
        }
        function ringLabel(radius, angle, text, color) {
          var p3 = worldToScreen(Math.cos(angle) * radius, Math.sin(angle) * radius, cam)
          drawLabel(text, p3.x, p3.y, color, 'center', 0.52 * intro)
        }
        if (st.self) ringLabel(0.215, -Math.PI / 2 - 0.10, 'SELF · 自述 ' + st.self, '#8fe0c0')
        if (st.tact) ringLabel(0.292, Math.PI / 2 + 0.10, 'TACT · 分寸 ' + st.tact, '#c7a8ff')
        // 三个环的铭牌分散在不同方位，避免同心环文字挤在同一射线上
        if (st.promise) labelAt('PROMISES · 约定 ' + st.promise, Math.cos(-1.15) * 0.365, Math.sin(-1.15) * 0.365, '#ffb36b', 'right', 0.62 * intro)
        if (st.summary) labelAt('SUMMARIES · 小结 ' + st.summary, Math.cos(-0.45) * 0.50, Math.sin(-0.45) * 0.50, '#f2a541', 'left', 0.62 * intro)
        if (st.review) labelAt('REVIEWS · 复盘 ' + st.review, Math.cos(0.75) * 0.57, Math.sin(0.75) * 0.57, '#8faac9', 'left', 0.58 * intro)
        if (st.note) labelAt('NOTES · 随手记 ' + st.note, Math.cos(2.42) * 0.92, Math.sin(2.42) * 0.92, '#b9c4dc', 'right', 0.52 * intro)
        if (st.linked) ringLabel(0.82, -Math.PI * 0.23, 'LINKED · 个人记忆 ' + st.linked, '#7fd0b8')
      }

      function drawNow() {
        if (running) return
        if (!motion) snapCam()
        draw(typeof performance !== 'undefined' ? performance.now() : Date.now())
      }

      function tick(ts) {
        if (!running) return
        if (destroyed || !motion || !pageVisible || !inView) { running = false; rafId = 0; return }
        var dt = lastTs ? Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) : 0.016
        lastTs = ts
        advance(dt)
        draw(ts)
        if (running) rafId = requestAnimationFrame(tick)
      }

      function requestedRun() { return motion && !destroyed && pageVisible && inView }
      function syncLoop() {
        var want = requestedRun()
        if (want && !running) {
          running = true; lastTs = 0
          rafId = requestAnimationFrame(tick)
        } else if (!want && running) {
          running = false
          if (rafId) cancelAnimationFrame(rafId)
          rafId = 0
        }
      }

      function requestDraw() {
        syncLoop()
        if (!running) drawNow()
      }

      function hoverScreen(n, e) {
        var tip = opts.tooltipEl
        if (!tip) return
        if (!n) { tip.style.display = 'none'; return }
        if (!e) return
        var rect = canvas.getBoundingClientRect()
        var x = e.clientX - rect.left + 16
        var y = e.clientY - rect.top + 16
        var tw = tip.offsetWidth || 270, th = tip.offsetHeight || 84
        x = Math.max(8, Math.min(x, w - tw - 8))
        y = Math.max(8, Math.min(y, h - th - 8))
        tip.style.display = 'block'
        tip.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)'
      }

      function setHover(n, e) {
        var id = n ? n.id : null
        if (id !== hoverId) {
          hoverId = id
          if (typeof opts.onHoverChange === 'function') opts.onHoverChange(n || null)
        }
        hoverScreen(n, e)
      }

      function pointerOf(e) {
        var rect = canvas.getBoundingClientRect()
        return { x: e.clientX - rect.left, y: e.clientY - rect.top }
      }

      function hitTest(x, y) {
        var hasFilter = activeKind !== 'all' || !!query
        var best = null, bestScore = 1e9
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i]
          if (hasFilter && !matchSet.has(n.id) && n.id !== selectedId) continue
          var tx = screenX(n, cam), ty = screenY(n, cam)
          var hitR = Math.max(9, nodeR(n, cam.z) + (n.kind === 'note' ? 5 : 7))
          var dx = x - tx, dy = y - ty
          var dist = Math.sqrt(dx * dx + dy * dy)
          if (dist > hitR) continue
          var score = dist - (n.kind === 'note' ? 0 : 3.5) + (n.id === selectedId ? -2 : 0)
          if (score < bestScore) { bestScore = score; best = n }
        }
        return best
      }

      function onDown(e) {
        if (e.button !== 0) return
        if (e.currentTarget && e.currentTarget.setPointerCapture) { try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) {} }
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, tx: target.x, ty: target.y, moved: false }
        if (canvas.classList) canvas.classList.add('grabbing')
      }
      function onMove(e) {
        var pt = pointerOf(e)
        if (drag && drag.id === e.pointerId) {
          var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
          if (drag.moved) {
            var lim = R * 1.1
            target.x = Math.max(-lim, Math.min(lim, drag.tx + dx))
            target.y = Math.max(-lim, Math.min(lim, drag.ty + dy))
            if (!motion) snapCam()
            setHover(null, e)
            requestDraw()
          }
          return
        }
        var n = hitTest(pt.x, pt.y)
        setHover(n, e)
        if (canvas.style) canvas.style.cursor = n ? 'pointer' : 'grab'
        requestDraw()
      }
      function onUp(e) {
        if (!drag || drag.id !== e.pointerId) return
        var wasDrag = drag.moved
        drag = null
        if (canvas.classList) canvas.classList.remove('grabbing')
        if (e.currentTarget && e.currentTarget.releasePointerCapture) { try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (err) {} }
        if (!wasDrag) {
          var pt = pointerOf(e)
          var n = hitTest(pt.x, pt.y)
          if (typeof opts.onPick === 'function') opts.onPick(n ? n.id : null)
        }
      }
      function onCancel(e) {
        drag = null
        if (canvas.classList) canvas.classList.remove('grabbing')
      }
      function onLeave(e) {
        if (drag) return
        if (canvas.style) canvas.style.cursor = 'grab'
        setHover(null, e)
        requestDraw()
      }
      function onWheel(e) {
        e.preventDefault()
        var pt = pointerOf(e)
        var factor = Math.exp(-e.deltaY * 0.00115)
        var nz = clamp(target.z * factor, 0.72, 2.8)
        var wx = (pt.x - cx - target.x) / (R * target.z)
        var wy = (pt.y - cy - target.y) / (R * target.z)
        target.x = pt.x - cx - wx * R * nz
        target.y = pt.y - cy - wy * R * nz
        target.z = nz
        if (!motion) snapCam()
        requestDraw()
      }
      function onDblClick() { resetView() }
      function onKeyDown(e) {
        var s = 44
        if (e.key === 'ArrowLeft') { target.x += s; e.preventDefault() }
        else if (e.key === 'ArrowRight') { target.x -= s; e.preventDefault() }
        else if (e.key === 'ArrowUp') { target.y += s; e.preventDefault() }
        else if (e.key === 'ArrowDown') { target.y -= s; e.preventDefault() }
        else if (e.key === '+' || e.key === '=') { zoomBy(1.16); e.preventDefault(); return }
        else if (e.key === '-' || e.key === '_') { zoomBy(1 / 1.16); e.preventDefault(); return }
        else if (e.key === '0') { resetView(); e.preventDefault(); return }
        else return
        if (!motion) snapCam()
        requestDraw()
      }
      function onVisibility() {
        pageVisible = (typeof document === 'undefined' || document.visibilityState !== 'hidden')
        syncLoop()
      }

      function resetView() {
        target.x = 0; target.y = 0; target.z = 1
        if (!motion) snapCam()
        requestDraw()
      }
      function zoomBy(f) {
        target.z = clamp(target.z * f, 0.72, 2.8)
        if (target.z === 1) { target.x = 0; target.y = 0 }
        if (!motion) snapCam()
        requestDraw()
      }
      function focusNode(id) {
        var n = byId.get(id)
        if (!n) return
        target.z = Math.max(1.45, Math.min(2.1, target.z < 1.2 ? 1.45 : target.z))
        var lim = R * 1.15
        target.x = Math.max(-lim, Math.min(lim, -n.x * R * target.z))
        target.y = Math.max(-lim, Math.min(lim, -n.y * R * target.z))
        if (!motion) snapCam()
        requestDraw()
      }

      function setData(snap) {
        snapshot = snap || { nodes: [], edges: [], stats: {} }
        nodes = (snapshot.nodes || []).map(function (n) {
          var o = Object.assign({}, n)
          o._r = starRadiusOf(o)
          o._phase = (starHash(o.id) % 628) / 100
          return o
        })
        byId = new Map()
        for (var i = 0; i < nodes.length; i++) byId.set(nodes[i].id, nodes[i])
        edges = snapshot.edges || []
        buildEdges()
        applyFilter()
        if (selectedId && !byId.has(selectedId)) selectedId = null
        if (hoverId && !byId.has(hoverId)) hoverId = null
        introAt = motion ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) : 0
        requestDraw()
      }
      function setFilter(kind, q) {
        activeKind = kind || 'all'
        query = q || ''
        applyFilter()
        requestDraw()
      }
      function setSelected(id) {
        selectedId = id || null
        requestDraw()
      }
      function setMotion(on) {
        motion = !!on
        if (motion) introAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
        else snapCam()
        syncLoop()
        requestDraw()
      }

      canvas.addEventListener('pointerdown', onDown)
      canvas.addEventListener('pointermove', onMove)
      canvas.addEventListener('pointerup', onUp)
      canvas.addEventListener('pointercancel', onCancel)
      canvas.addEventListener('pointerleave', onLeave)
      canvas.addEventListener('dblclick', onDblClick)
      canvas.addEventListener('keydown', onKeyDown)
      canvas.addEventListener('wheel', onWheel, { passive: false })
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      var ro = null
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(function () { resize() })
        ro.observe(canvas)
      }
      if (typeof window !== 'undefined') window.addEventListener('resize', resize)
      var io = null
      if (typeof IntersectionObserver === 'function') {
        io = new IntersectionObserver(function (entries) {
          inView = entries.length ? !!entries[0].isIntersecting : true
          syncLoop()
        })
        io.observe(canvas)
      }
      pageVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden'
      resize()

      return {
        setData: setData,
        setFilter: setFilter,
        setSelected: setSelected,
        setMotion: setMotion,
        focusNode: focusNode,
        resetView: resetView,
        zoomBy: zoomBy,
        resize: resize,
        getMetrics: function () {
          return { w: w, h: h, dpr: dpr, nodes: nodes.length, edges: edgePairs.length, matchCount: matchCount, running: running, time: time, cam: { x: cam.x, y: cam.y, z: cam.z }, dust: dust.length }
        },
        destroy: function () {
          destroyed = true; running = false
          if (rafId) cancelAnimationFrame(rafId)
          rafId = 0
          canvas.removeEventListener('pointerdown', onDown)
          canvas.removeEventListener('pointermove', onMove)
          canvas.removeEventListener('pointerup', onUp)
          canvas.removeEventListener('pointercancel', onCancel)
          canvas.removeEventListener('pointerleave', onLeave)
          canvas.removeEventListener('dblclick', onDblClick)
          canvas.removeEventListener('keydown', onKeyDown)
          canvas.removeEventListener('wheel', onWheel)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
          if (ro) { try { ro.disconnect() } catch (e) {} }
          if (io) { try { io.disconnect() } catch (e) {} }
          if (typeof window !== 'undefined') window.removeEventListener('resize', resize)
          sprites = {}; bg = null; byId = new Map(); edgePairs = []
        },
      }
    }

    // ── 记忆星图 React 组件 ────────────────────────────────
    function starKindName(kind) { return (STAR_KIND_META[kind] || { label: kind }).label }

    function StarPanelIcon(props) {
      var size = (props && props.size) || 16
      return E('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.05, strokeLinecap: 'round', 'aria-hidden': 'true',
      },
        E('path', { d: 'M2.6 11.8 L6.4 6.1 L10 8.8 L13.4 3.2', opacity: .75 }),
        E('circle', { cx: 2.6, cy: 11.8, r: 1.25, fill: 'currentColor', stroke: 'none' }),
        E('circle', { cx: 6.4, cy: 6.1, r: 1.05, fill: 'currentColor', stroke: 'none' }),
        E('circle', { cx: 10, cy: 8.8, r: 1.05, fill: 'currentColor', stroke: 'none' }),
        E('path', { d: 'M13.4 1.7 V4.7 M11.9 3.2 H14.9', opacity: .9 }),
        E('circle', { cx: 13.4, cy: 3.2, r: 0.85, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function StarMapPanel(props) {
      var sData = useState(null)
      var data = sData[0], setData = sData[1]
      var sErr = useState('')
      var dataErr = sErr[0], setDataErr = sErr[1]
      var sRefreshing = useState(false)
      var refreshing = sRefreshing[0], setRefreshing = sRefreshing[1]
      var sLoaded = useState(null)
      var loadedAt = sLoaded[0], setLoadedAt = sLoaded[1]
      var sSel = useState(null)
      var selectedId = sSel[0], setSelectedId = sSel[1]
      var sHover = useState(null)
      var hoverNode = sHover[0], setHoverNode = sHover[1]
      var sKind = useState('all')
      var kind = sKind[0], setKind = sKind[1]
      var sQuery = useState('')
      var query = sQuery[0], setQuery = sQuery[1]
      var sMotion = useState(function () { return !prefersReducedMotion() })
      var motionOn = sMotion[0], setMotionOn = sMotion[1]
      var sAside = useState(false)
      var asideOpen = sAside[0], setAsideOpen = sAside[1]
      var sDetail = useState(null)
      var detail = sDetail[0], setDetail = sDetail[1]
      var sDetailBusy = useState(false)
      var detailBusy = sDetailBusy[0], setDetailBusy = sDetailBusy[1]
      var sDetailErr = useState('')
      var detailErr = sDetailErr[0], setDetailErr = sDetailErr[1]
      var sDetailTick = useState(0)
      var detailTick = sDetailTick[0], setDetailTick = sDetailTick[1]

      var wrapRef = useRef(null)
      var canvasRef = useRef(null)
      var tipRef = useRef(null)
      var rendererRef = useRef(null)
      var refreshRef = useRef(null)
      var cacheRef = useRef(null)
      if (!cacheRef.current && typeof Map === 'function') cacheRef.current = new Map()

      // 1) 先挂渲染引擎：它自己负责样式、画布、rAF 和所有清理。
      useEffect(function () {
        try { ensureStyles() } catch (e) { console.warn(TAG + ' star styles failed', e) }
        var canvas = canvasRef.current
        if (!canvas) return undefined
        var r = createStarRenderer(canvas, {
          tooltipEl: tipRef.current,
          onPick: function (id) { setSelectedId(id); if (id) setAsideOpen(true) },
          onHoverChange: function (n) { setHoverNode(n) },
        })
        rendererRef.current = r
        return function () { rendererRef.current = null; r.destroy() }
      }, [])

      // 2) 读取快照：带 ETag 条件请求；20 秒轮询只在页面可见时跑；切回页面立即拉一次。
      useEffect(function () {
        var alive = true
        var etag = ''
        var ctl = null
        var timer = 0
        function load() {
          if (!alive) return
          if (ctl) ctl.abort()
          ctl = new AbortController()
          setRefreshing(true)
          var headers = {}
          if (etag) headers['If-None-Match'] = etag
          fetch(routeUrl(STAR_ROUTE), { credentials: 'same-origin', headers: headers, signal: ctl.signal, cache: 'no-store' })
            .then(function (r) {
              if (!alive) return null
              if (r.status === 304) return { notModified: true }
              var ct = (r.headers && typeof r.headers.get === 'function' && r.headers.get('content-type')) || ''
              if (!r.ok) {
                return r.json().catch(function () { return null }).then(function (j) {
                  throw new Error((j && j.error) || ('读取失败 HTTP ' + r.status))
                })
              }
              if (ct && ct.indexOf('json') < 0) throw new Error('星图返回格式不是 JSON')
              return r.json().then(function (j) {
                if (!j || j.version !== 1 || !Array.isArray(j.nodes) || !Array.isArray(j.edges)) throw new Error('星图数据格式不对')
                etag = (r.headers && typeof r.headers.get === 'function' && r.headers.get('etag')) || ''
                return { snapshot: j }
              })
            })
            .then(function (res) {
              if (!alive || !res) return
              if (res.notModified) {
                setLoadedAt(new Date()); setDataErr(''); setRefreshing(false)
                return
              }
              if (cacheRef.current) cacheRef.current.clear()
              setData(res.snapshot)
              setDataErr('')
              setLoadedAt(new Date())
              setRefreshing(false)
            })
            .catch(function (e) {
              if (!alive || (e && e.name === 'AbortError')) return
              setDataErr(String((e && e.message) || e))
              setRefreshing(false)
            })
        }
        refreshRef.current = load
        load()
        timer = setInterval(function () {
          if (typeof document === 'undefined' || document.visibilityState !== 'hidden') load()
        }, 20000)
        function onVisible() {
          if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') load()
        }
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
        return function () {
          alive = false
          if (ctl) ctl.abort()
          clearInterval(timer)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
          refreshRef.current = null
        }
      }, [])

      // 3) 选中记录后才取全文；详情按 id 缓存，刷新快照后清空重取。
      useEffect(function () {
        if (!selectedId) { setDetail(null); setDetailErr(''); setDetailBusy(false); return undefined }
        if (cacheRef.current && cacheRef.current.has(selectedId)) {
          setDetail(cacheRef.current.get(selectedId)); setDetailErr(''); setDetailBusy(false)
          return undefined
        }
        setDetail(null); setDetailErr(''); setDetailBusy(true)
        var alive = true
        var ctl = new AbortController()
        fetch(routeUrl(STAR_ROUTE + '/node?id=' + encodeURIComponent(selectedId)), { credentials: 'same-origin', signal: ctl.signal, cache: 'no-store' })
          .then(function (r) {
            var ct = (r.headers && typeof r.headers.get === 'function' && r.headers.get('content-type')) || ''
            if (!r.ok) return r.json().catch(function () { return null }).then(function (j) { throw new Error((j && j.error) || ('读取失败 HTTP ' + r.status)) })
            if (ct && ct.indexOf('json') < 0) throw new Error('详情返回格式不是 JSON')
            return r.json()
          })
          .then(function (j) {
            if (!alive) return
            if (!j || !j.node) throw new Error('详情数据格式不对')
            if (cacheRef.current) cacheRef.current.set(selectedId, j)
            setDetail(j); setDetailBusy(false)
          })
          .catch(function (e) {
            if (!alive || (e && e.name === 'AbortError')) return
            setDetailErr(String((e && e.message) || e)); setDetailBusy(false)
          })
        return function () { alive = false; ctl.abort() }
      }, [selectedId, data && data.updatedAt, detailTick])

      // 4) 把状态喂给引擎；顺序固定，引擎不存在时静默等待下一次。
      useEffect(function () { if (rendererRef.current && data) rendererRef.current.setData(data) }, [data])
      useEffect(function () { if (rendererRef.current) rendererRef.current.setFilter(kind, query.trim()) }, [kind, query, data])
      useEffect(function () { if (rendererRef.current) rendererRef.current.setSelected(selectedId) }, [selectedId])
      useEffect(function () { if (rendererRef.current) rendererRef.current.setMotion(motionOn) }, [motionOn])

      var stats = (data && data.stats) || {}
      var total = Number(stats.total) || 0
      var edgesN = (data && data.edges && data.edges.length) || 0
      var kinds = STAR_KIND_ORDER.filter(function (k) { return Number(stats[k]) > 0 })
      var q = query.trim().toLowerCase()
      var matches = []
      if (data && q) {
        for (var i = 0; i < data.nodes.length; i++) {
          var n = data.nodes[i]
          if (kind !== 'all' && n.kind !== kind) continue
          if ((String(n.title || '') + ' ' + String(n.preview || '')).toLowerCase().indexOf(q) >= 0) matches.push(n)
        }
        matches.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')) })
      }
      var recent = []
      if (data) {
        recent = data.nodes.filter(function (n) { return n.at && n.kind !== 'review' })
          .slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')) }).slice(0, 10)
      }
      var selectedLite = null
      if (data && selectedId) {
        for (var j = 0; j < data.nodes.length; j++) if (data.nodes[j].id === selectedId) { selectedLite = data.nodes[j]; break }
      }
      var shownDetail = detail && detail.node && detail.node.id === selectedId ? detail : null

      function pickId(id, focus) {
        setSelectedId(id)
        if (id) setAsideOpen(true)
        if (focus && rendererRef.current && id) rendererRef.current.focusNode(id)
      }
      function closeAside() {
        if (selectedId) setSelectedId(null)
        setAsideOpen(false)
      }
      function kindChip(k, label, count, color) {
        return E('button', {
          key: k === 'all' ? 'all' : 'kind-' + k,
          type: 'button',
          className: 'pipem-star-chip' + (kind === k ? ' on' : ''),
          'aria-pressed': kind === k ? 'true' : 'false',
          onClick: function () { setKind(k) },
        }, color ? E('span', { className: 'dot', style: { background: color } }) : null, label,
          E('span', { className: 'ct' }, String(count)))
      }
      function itemButton(n, focus) {
        var meta = STAR_KIND_META[n.kind] || { label: n.kind, color: '#e8dfcf' }
        return E('button', {
          key: n.id, type: 'button',
          className: 'pipem-star-item' + (n.id === selectedId ? ' on' : ''),
          onClick: function () { pickId(n.id, focus !== false) },
        },
          E('span', { className: 'pipem-star-item-k' },
            E('span', { className: 'dot', style: { background: starColorOf(n) } }),
            meta.label,
            n.kind === 'promise' && n.state && n.state !== 'active' ? ' · ' + (n.state === 'done' ? '做到了' : '不作数了') : null,
            n.at ? E('span', { className: 'tm' }, formatStarTime(n.at).slice(2, 10)) : null),
          E('span', { className: 'pipem-star-item-t' }, n.title || meta.label),
          E('span', { className: 'pipem-star-item-p' }, n.preview || ''),
        )
      }

      var asideContent = null
      if (selectedId) {
        var dn = shownDetail ? shownDetail.node : selectedLite
        if (!dn) {
          asideContent = [
            E('button', { key: 'back', type: 'button', className: 'pipem-star-back', onClick: function () { setSelectedId(null); setAsideOpen(false) } }, '← 返回概览'),
            E('div', { key: 'gone', className: 'pipem-star-empty' }, detailBusy ? '正在读取这条记忆…' : '这条记忆已经不在当前星图里了。'),
          ]
        } else {
          var meta = STAR_KIND_META[dn.kind] || { label: dn.kind, color: '#e8dfcf' }
          var pills = [E('span', { key: 'kind', className: 'pipem-star-pill hot' },
            E('span', { className: 'dot', style: { background: starColorOf(dn) } }), meta.label)]
          if (dn.kind === 'promise') {
            pills.push(E('span', { key: 'st', className: 'pipem-star-pill ' + (dn.state === 'active' ? 'hot' : dn.state === 'done' ? 'ok' : 'warn') },
              dn.state === 'active' ? '仍然算数' : dn.state === 'done' ? '做到了' : '不作数了'))
            if (dn.meta && dn.meta.due) pills.push(E('span', { key: 'due', className: 'pipem-star-pill' }, '到期 ' + dn.meta.due))
          }
          if (dn.kind === 'summary') {
            if (dn.meta && dn.meta.of !== null && dn.meta.of !== undefined) pills.push(E('span', { key: 'of', className: 'pipem-star-pill' }, '对 #' + dn.meta.of + ' 的新理解'))
            if (dn.meta && dn.meta.upTo !== null && dn.meta.upTo !== undefined) pills.push(E('span', { key: 'upto', className: 'pipem-star-pill' }, '覆盖到随手记 #' + dn.meta.upTo))
          }
          if (dn.kind === 'note') {
            if (dn.groupLabel) pills.push(E('span', { key: 'grp', className: 'pipem-star-pill' }, dn.groupLabel))
            pills.push(E('span', { key: 'alpha', className: 'pipem-star-pill' }, '重要度 α ' + Number(dn.weight || 0).toFixed(2)))
          }
          if (dn.kind === 'tact') {
            var lv = { open: '直接说', light: '轻轻带过', tone: '只影响语气', wait: '等 ta 问起' }[dn.state] || dn.state
            if (lv) pills.push(E('span', { key: 'lv', className: 'pipem-star-pill' }, String(lv)))
            if (dn.meta && dn.meta.reactions) pills.push(E('span', { key: 'rx', className: 'pipem-star-pill' }, '反应 ' + dn.meta.reactions + ' 条'))
          }
          if (dn.kind === 'linked') pills.push(E('span', { key: 'ext', className: 'pipem-star-pill' }, '只读 · 别的记忆插件'))
          if (dn.kind === 'longterm' || dn.kind === 'self') pills.push(E('span', { key: 'chars', className: 'pipem-star-pill' }, (dn.meta && dn.meta.chars ? dn.meta.chars : String(dn.preview || '').length) + ' 字'))
          if (dn.at) pills.push(E('span', { key: 'at', className: 'pipem-star-pill' }, formatStarTime(dn.at)))
          asideContent = [
            E('button', { key: 'back', type: 'button', className: 'pipem-star-back', onClick: function () { setSelectedId(null); setAsideOpen(false) } }, '← 返回概览'),
            E('h2', { key: 'title', className: 'pipem-star-dt' }, dn.title || meta.label),
            E('div', { key: 'kv', className: 'pipem-star-kv' }, pills),
            E('div', { key: 'line', className: 'pipem-star-line' }),
            E('div', { key: 'text', className: 'pipem-star-text' + (shownDetail ? '' : ' dim') },
              shownDetail ? dn.text : ((dn.preview || '') + (detailBusy ? '\n\n（正在读取全文…）' : ''))),
            detailErr ? E('div', { key: 'derr', className: 'pipem-star-err', role: 'alert', style: { position: 'static', transform: 'none', maxWidth: '100%' } },
              '读不到全文：' + detailErr,
              E('button', { type: 'button', onClick: function () { if (cacheRef.current) cacheRef.current.delete(selectedId); setDetailTick(function (n) { return n + 1 }) } }, '重试')) : null,
            shownDetail && shownDetail.related && shownDetail.related.length
              ? E('div', { key: 'relwrap', style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                E('div', { className: 'pipem-star-sec' }, '相连的记忆 ', E('b', null, String(shownDetail.related.length))),
                shownDetail.related.map(function (rel) { return itemButton(rel, true) }))
              : null,
          ]
        }
      } else if (q) {
        asideContent = [
          E('div', { key: 'sec', className: 'pipem-star-sec' }, '搜索结果 ', E('b', null, String(matches.length))),
          matches.length === 0
            ? E('div', { key: 'none', className: 'pipem-star-empty' }, '没有匹配这条线索的记忆。换个词试试。')
            : matches.slice(0, 60).map(function (n) { return itemButton(n, true) }),
        ]
      } else {
        asideContent = [
          E('div', { key: 'lg', className: 'pipem-star-sec' }, '图例 ', E('b', null, String(kinds.length) + ' 类')),
          kinds.map(function (k) {
            var m = STAR_KIND_META[k] || { label: k, en: '', color: '#e8dfcf' }
            return E('button', {
              key: k, type: 'button', className: 'pipem-star-lg' + (kind === k ? ' on' : ''),
              onClick: function () { setKind(kind === k ? 'all' : k) },
              title: kind === k ? '再点一次看全部' : '只看这一类',
            },
              E('span', { className: 'dot', style: { background: m.color || '#e8dfcf', color: m.color || '#e8dfcf' } }),
              E('span', { className: 'nm' }, m.label),
              E('span', { className: 'en' }, m.en || ''),
              E('span', { className: 'ct' }, String(stats[k])),
            )
          }),
          E('div', { key: 'rcsec', className: 'pipem-star-sec' }, '最近记录 ', E('b', null, String(recent.length))),
          recent.length ? recent.map(function (n) { return itemButton(n, true) })
            : E('div', { key: 'empty', className: 'pipem-star-empty' }, '星图还是空的。在对话里留下一句随手记、一条约定或一份小结，这里就会亮起第一颗星。'),
          E('div', { key: 'foot', className: 'pipem-star-empty', style: { textAlign: 'left', padding: '10px 0 0', fontSize: '10.5px' } },
            '星图只读心事本：星 = 记录；星座 = 同一会话（无会话按 ISO 周归组）；连线 = 同会话相邻 / 小结覆盖 / 新理解 / 自述双星。'),
        ]
      }

      return E('div', { className: 'pipem-star', 'data-pipem-star': '1', ref: wrapRef },
        E('div', { className: 'pipem-star-head' },
          E('div', { className: 'pipem-star-brand' },
            E('span', { className: 'pipem-star-eye' }, 'MEMORY ATLAS · 心事本'),
            E('div', { className: 'pipem-star-title' }, '记忆星图',
              E('em', null, 'HEART ' + (data ? String(total).padStart(4, '0') : '····'))),
          ),
          E('div', { className: 'pipem-star-head-meta' },
            E('span', { className: 'pipem-star-stat' }, E('b', null, String(total)), ' 条记忆'),
            E('span', { className: 'pipem-star-stat' }, E('b', null, String(edgesN)), ' 条连线'),
            E('div', { className: 'pipem-star-search' },
              E('input', {
                type: 'search', value: query, placeholder: '搜索标题或片段…', 'aria-label': '搜索记忆',
                onChange: function (e) { setQuery(e.target.value); if (selectedId) setSelectedId(null) },
              }),
              query ? E('button', { type: 'button', className: 'clr', 'aria-label': '清空搜索', onClick: function () { setQuery('') } }, '×') : null,
            ),
            E('button', { type: 'button', className: 'pipem-star-btn only-sm', 'aria-expanded': asideOpen ? 'true' : 'false', onClick: function () { setAsideOpen(!asideOpen) } }, '记录'),
            E('button', {
              type: 'button', className: 'pipem-star-btn' + (refreshing ? ' busy' : ''), disabled: refreshing,
              onClick: function () { if (refreshRef.current) refreshRef.current() }, 'aria-label': '刷新星图',
            }, refreshing ? 'SYNC…' : '刷新'),
            E('button', {
              type: 'button', className: 'pipem-star-btn', 'aria-pressed': motionOn ? 'true' : 'false',
              title: '关闭后停止所有画布动画；也会尊重系统的减少动效设置',
              onClick: function () { setMotionOn(!motionOn) },
            }, motionOn ? '动效 开' : '动效 关'),
          ),
        ),
        E('div', { className: 'pipem-star-bar' },
          kindChip('all', '全部', total, null),
          kinds.map(function (k) {
            var m = STAR_KIND_META[k] || { label: k, color: '#e8dfcf' }
            return kindChip(k, m.label, stats[k], m.color || '#e8dfcf')
          }),
          q
            ? E('span', { className: 'match' }, E('b', null, String(matches.length)), ' / ' + total + ' 命中')
            : E('span', { className: 'match' }, '拖动平移 · 滚轮缩放 · 点击星辰看记录'),
        ),
        E('div', { className: 'pipem-star-body' },
          E('div', { className: 'pipem-star-map' },
            E('canvas', {
              ref: canvasRef, className: 'pipem-star-canvas', tabIndex: 0, role: 'img',
              'aria-label': '记忆星图，共 ' + total + ' 个节点，' + edgesN + ' 条连线',
            }),
            E('div', { className: 'pipem-star-hud', 'aria-hidden': 'true' },
              E('div', null, 'AVATAR ATLAS  ', E('b', null, '·'), '  ' + (data ? 'SYNCED' : 'INIT')),
              E('div', null, 'NODES ' + (data ? String(data.nodes.length) : '—') + '  /  THREADS ' + (data ? String(edgesN) : '—')),
            ),
            E('div', { className: 'pipem-star-zoom' },
              E('button', { type: 'button', title: '放大', 'aria-label': '放大', onClick: function () { if (rendererRef.current) rendererRef.current.zoomBy(1.22) } }, '+'),
              E('button', { type: 'button', title: '缩小', 'aria-label': '缩小', onClick: function () { if (rendererRef.current) rendererRef.current.zoomBy(1 / 1.22) } }, '−'),
              E('button', { type: 'button', title: '回到全图', 'aria-label': '回到全图', onClick: function () { if (rendererRef.current) rendererRef.current.resetView() } }, '◎'),
            ),
            E('div', { className: 'pipem-star-hint' },
              !data && !dataErr ? '读取星图中…' : '拖动平移 · 滚轮缩放 · 双击复位 · 点击星辰看记录'),
            loadedAt ? E('div', { className: 'pipem-star-corner' }, 'SYNC ' + formatStarTime(loadedAt).slice(11)) : null,
            !data && !dataErr ? E('div', { className: 'pipem-star-state' }, E('div', { className: 'glyph' }), E('b', null, '正在点亮星图'), E('span', null, '读取心事本…')) : null,
            !data && dataErr ? E('div', { className: 'pipem-star-state' },
              E('div', { className: 'glyph' }), E('b', null, '读不到星图'), E('span', null, dataErr),
              E('button', { type: 'button', className: 'pipem-star-btn', onClick: function () { if (refreshRef.current) refreshRef.current() } }, '重试')) : null,
            data && data.nodes.length === 0 ? E('div', { className: 'pipem-star-state' },
              E('div', { className: 'glyph' }), E('b', null, '星图还是空的'),
              E('span', null, '在对话里留下一句随手记、一条约定或一份小结，这里就会亮起第一颗星。')) : null,
            dataErr && data ? E('div', { className: 'pipem-star-err', role: 'alert' },
              '刷新失败：' + dataErr,
              E('button', { type: 'button', onClick: function () { if (refreshRef.current) refreshRef.current() } }, '重试')) : null,
            E('div', { className: 'pipem-star-tip', ref: tipRef, role: 'tooltip' },
              hoverNode ? [
                E('span', { key: 'k', className: 'pipem-star-tip-k' },
                  starKindName(hoverNode.kind) + (hoverNode.at ? ' · ' + formatStarTime(hoverNode.at) : '')),
                E('span', { key: 't', className: 'pipem-star-tip-t' }, hoverNode.title || starKindName(hoverNode.kind)),
                E('p', { key: 'p', className: 'pipem-star-tip-p' }, hoverNode.preview || ''),
              ] : null),
          ),
          E('aside', { className: 'pipem-star-aside' + (asideOpen ? ' open' : ''), 'aria-label': '记忆记录' },
            E('div', { className: 'pipem-star-aside-h' },
              E('span', { className: 'k' }, selectedId ? 'RECORD' : (q ? 'SEARCH' : 'OVERVIEW')),
              (selectedId || q || asideOpen)
                ? E('button', { type: 'button', className: 'x', 'aria-label': '收起记录', onClick: closeAside }, '×') : null,
            ),
            E('div', { className: 'pipem-star-aside-b' }, asideContent),
          ),
        ),
      )
    }

    // ── 插件导出 ──────────────────────────────────────────
    exports.name = 'dsh-pipem/client'
    exports.inject = ['slots']
    // 供单元测试/离线预览读取的纯函数句柄；不参与宿主协议。
    exports.__star = {
      createStarRenderer: createStarRenderer,
      routeUrl: routeUrl,
      formatStarTime: formatStarTime,
      STAR_KIND_META: STAR_KIND_META,
      STAR_KIND_ORDER: STAR_KIND_ORDER,
      STAR_KEY: STAR_KEY,
      STAR_ROUTE: STAR_ROUTE,
      StarMapPanel: StarMapPanel,
    }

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
              // 一棵小树：三个点 + 一条竖线，和设置图标呼应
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

      // ── 记忆星图：左侧栏入口 + 主面板 ──────────────────────
      // 和旧侧栏主面板同一套接入方式，但 key 全新：main 的 key 与 sidebar.panellist 的 id
      // 必须逐字相同，点图标才能打开对应主面板。
      try {
        var starSlots = ctx.slots
        if (starSlots && typeof starSlots.inject === 'function' && typeof starSlots.register === 'function') {
          starSlots.inject('main', function () {
            return starSlots.register({ name: 'main', key: STAR_KEY }, function StarMain(props) {
              return E(StarMapPanel, props || {})
            })
          })
          starSlots.inject('sidebar.panellist', function () {
            return starSlots.register({
              name: 'sidebar.panellist', id: STAR_KEY, order: 46,
              label: function () { return '记忆星图' },
            }, StarPanelIcon)
          })
        }
      } catch (e) { console.warn(TAG + ' star map registration failed', e) }

      exports.__star = {
        createStarRenderer: createStarRenderer,
        routeUrl: routeUrl,
        formatStarTime: formatStarTime,
        STAR_KIND_META: STAR_KIND_META,
        STAR_KIND_ORDER: STAR_KIND_ORDER,
        STAR_KEY: STAR_KEY,
        STAR_ROUTE: STAR_ROUTE,
        StarMapPanel: StarMapPanel,
      }
    }
    return module.exports
  },
})
