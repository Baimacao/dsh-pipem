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

    }
    return module.exports
  },
})
