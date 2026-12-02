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

    // ── 样式 ──────────────────────────────────────────────
    function ensureStyles() {
      var id = 'dsh-pipem-styles'
      if (typeof document === 'undefined' || document.getElementById(id)) return
      var el = document.createElement('style')
      el.id = id
      el.textContent = [
        '.pipem-root{display:flex;flex-direction:column;gap:18px;padding:4px 0}',
        '.pipem-desc{opacity:.7;font-size:13px;margin:0 0 4px}',
        '.pipem-group{border:1px solid rgba(128,128,128,.22);border-radius:8px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}',
        '.pipem-group>h4{margin:0;font-size:12px;text-transform:uppercase;letter-spacing:.06em;opacity:.55}',
        '.pipem-row{display:flex;align-items:flex-start;gap:10px}',
        '.pipem-row>label{flex:1;display:flex;flex-direction:column;gap:2px;font-size:13px}',
        '.pipem-row .hint{opacity:.55;font-size:12px;line-height:1.4}',
        '.pipem-row input[type=text],.pipem-row input[type=number],.pipem-row select{font:inherit;font-size:13px;padding:5px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;width:100%;box-sizing:border-box}',
        '.pipem-bar{display:flex;align-items:center;gap:10px}',
        '.pipem-btn{font:inherit;font-size:13px;padding:6px 14px;border-radius:6px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;cursor:pointer}',
        '.pipem-btn:hover{background:rgba(128,128,128,.1)}',
        '.pipem-btn[disabled]{opacity:.45;cursor:default}',
        '.pipem-status{font-size:12px;opacity:.7}',
      ].join('')
      document.head.appendChild(el)
    }

    // ── 组件 ──────────────────────────────────────────────
    function Switch(props) {
      return E('input', {
        type: 'checkbox',
        checked: props.checked !== false,
        onChange: (e) => props.onChange(e.target.checked),
      })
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
        ensureStyles()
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

        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.basic')),
          E(Row, { label: t('enabled'), hint: t('enabled.hint') }, sw('enabled')),
        ),

        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.bash')),
          E(Row, { label: t('bashTool'), hint: t('bashTool.hint') }, sw('bashTool')),
          E(Row, { label: t('bashPath'), hint: t('bashPath.hint') }, txt('bashPath', 'E:/Program Files/Git/bin/bash.exe')),
          E(Row, { label: t('bashTimeoutMs'), hint: t('bashTimeoutMs.hint') }, num('bashTimeoutMs')),
          E(Row, { label: t('bashMaxTimeoutMs'), hint: t('bashMaxTimeoutMs.hint') }, num('bashMaxTimeoutMs')),
        ),

        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.ledger')),
          E(Row, { label: t('ledgerTool'), hint: t('ledgerTool.hint') }, sw('ledgerTool')),
          E(Row, { label: t('autoRemind'), hint: t('autoRemind.hint') }, sw('autoRemind')),
          E(Row, { label: t('autoLog'), hint: t('autoLog.hint') }, sw('autoLog')),
          E(Row, { label: t('autoCheck'), hint: t('autoCheck.hint') }, sw('autoCheck')),
          E(Row, { label: t('autoCheckEvery'), hint: t('autoCheckEvery.hint') }, num('autoCheckEvery')),
          E(Row, { label: t('warnAtRatio'), hint: t('warnAtRatio.hint') }, num('warnAtRatio')),
          E(Row, { label: t('haltAtRatio'), hint: t('haltAtRatio.hint') }, num('haltAtRatio')),
        ),

        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.heart')),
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
        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.compact')),
          E(Row, { label: t('compactionGuard'), hint: t('compactionGuard.hint') }, sw('compactionGuard')),
          E(Row, { label: t('resumeChars'), hint: t('resumeChars.hint') }, num('resumeChars')),
          E(Row, { label: t('autoCompactAtHalt'), hint: t('autoCompactAtHalt.hint') }, sw('autoCompactAtHalt')),
          E(Row, { label: t('reservedCompletionTokens'), hint: t('reservedCompletionTokens.hint') }, num('reservedCompletionTokens')),
          E(Row, { label: t('headroomTokens'), hint: t('headroomTokens.hint') }, num('headroomTokens')),
          E(Row, { label: t('officialThresholdRatio'), hint: t('officialThresholdRatio.hint') }, num('officialThresholdRatio')),
        ),

        E('section', { className: 'pipem-group' },
          E('h4', null, t('group.notice')),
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
      blocked:     { ring: 'var(--dsw-alias-state-error, #f14c4c)', glow: 'var(--dsw-alias-state-error, #f14c4c)', text: 'var(--dsw-alias-state-error, #f14c4c)' },
      done:        { ring: 'var(--dsw-alias-state-success, #3fb950)', glow: 'var(--dsw-alias-state-success, #3fb950)', text: 'var(--dsw-alias-state-success, #3fb950)' },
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
                fill: 'none', stroke: 'var(--dsw-alias-state-success, #3fb950)',
                strokeWidth: 0.8, strokeLinecap: 'round', opacity: 0.9 }),
              E('path', { d: `M${r + 0.6} ${-1.2} Q${r + 4} ${-5.2} ${r + 6.4} ${-2.2}`,
                fill: 'none', stroke: 'var(--dsw-alias-state-success, #3fb950)',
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
        // 中间的字：阶段序号；有用到的显示，空位显示质点中文名首字
        E('text', {
          x: 0, y: 0, textAnchor: 'middle', dominantBaseline: 'central',
          fontSize: used ? 3.4 : 2.6, fill: p.text,
          style: { userSelect: 'none', fontWeight: used ? 600 : 400 },
        }, used ? String(node.i + 1) : node.zh[0]),
        // 完成数
        used && data.stats?.total
          ? E('text', { x: 0, y: r + 4.2, textAnchor: 'middle', fontSize: 2.6,
              fill: p.text, opacity: 0.8, style: { userSelect: 'none' } },
              `${data.stats.done}/${data.stats.total}`)
          : null,
        // 名字
        used
          ? E('text', { x: 0, y: -r - 3.2, textAnchor: 'middle', fontSize: 2.8,
              fill: 'var(--dsw-alias-label-primary, #e8eaed)', opacity: 0.9,
              style: { userSelect: 'none' } },
              data.name.length > 8 ? data.name.slice(0, 7) + '…' : data.name)
          : null,
        // 溢出的阶段数
        data.overflow > 0
          ? E('text', { x: 0, y: -r - 6.6, textAnchor: 'middle', fontSize: 2.4,
              fill: 'var(--dsw-alias-label-tertiary, #6b7075)', style: { userSelect: 'none' } },
              `+${data.overflow}`)
          : null,
      )
    }

    // 主视图
    function Tree(props) {
      const { tree, onPick, picked } = props
      if (!tree) return E('div', { style: { padding: 16, color: 'var(--dsw-alias-label-secondary)' } }, '还没有计划')
      const byIndex = new Map((tree.seals || []).map((s) => [s.index, s]))
      const s = tree.stats || { total: 0, done: 0, ratio: 0 }
      return E('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, height: '100%' } },
        // 目标
        E('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
          E('span', { style: { fontSize: 11, opacity: 0.55, letterSpacing: '.08em' } }, '目标'),
          E('span', { style: { fontSize: 15, fontWeight: 600 } }, tree.goal || '（还没设）'),
        ),
        // 总进度
        E('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: 0.75 } },
          E('span', null, `${s.done}/${s.total} 件`),
          E('div', { style: { flex: 1, height: 3, background: 'var(--dsw-alias-border-l1, #2a2e33)', borderRadius: 2, overflow: 'hidden' } },
            E('div', { style: { width: `${(s.ratio || 0) * 100}%`, height: '100%',
              background: 'var(--dsw-alias-brand-primary, #4c8dff)' } })),
          E('span', null, `${Math.round((s.ratio || 0) * 100)}%`),
        ),
        // 树
        E('svg', {
          viewBox: '0 0 100 104',
          style: { flex: 1, minHeight: 0, width: '100%' },
          'aria-label': '逆卡巴拉生命之树：十个质点对应十个阶段',
        },
          // 三个柱子的竖线
          [28, 50, 72].map((x) => E('line', { key: 'p' + x, x1: x, y1: 6, x2: x, y2: 98,
            stroke: 'var(--dsw-alias-border-l1, #2a2e33)', strokeWidth: 0.25, opacity: 0.5 })),
          // 连线：走过的是实线，没走的是虚线
          EDGES.map(([a, b]) => {
            const na = NODES[a], nb = NODES[b]
            const da = byIndex.get(a), db = byIndex.get(b)
            const walked = da?.used && db?.used && da.status === 'done'
            return E('line', {
              key: `e${a}-${b}`,
              x1: na.x, y1: na.y, x2: nb.x, y2: nb.y,
              stroke: walked ? 'var(--dsw-alias-state-success, #3fb950)' : 'var(--dsw-alias-border-l2, #3a3f46)',
              strokeWidth: walked ? 0.5 : 0.3,
              strokeDasharray: walked ? 'none' : '1.2 1.2',
              opacity: walked ? 0.7 : 0.45,
            })
          }),
          // 质点
          NODES.map((n) => E(Seal, {
            key: n.i, node: n,
            data: byIndex.get(n.i) || { used: false, status: 'empty', stats: { total: 0, done: 0 } },
            onPick, active: picked === byIndex.get(n.i)?.id,
          })),
        ),
        // 图例
        E('div', { style: { display: 'flex', gap: 12, fontSize: 10, opacity: 0.6, flexWrap: 'wrap' } },
          [['pending', '未开始'], ['in_progress', '在做'], ['blocked', '卡住'], ['done', '完成']].map(([k, label]) =>
            E('span', { key: k, style: { display: 'flex', alignItems: 'center', gap: 4 } },
              E('span', { style: { width: 7, height: 7, borderRadius: '50%',
                border: `1.5px solid ${PALETTE[k].ring}` } }),
              label)),
        ),
      )
    }

    // 详情：点开一个质点后显示它的任务和待办
    function Detail(props) {
      const { tree, pickedId, onClose } = props
      if (!pickedId) return null
      const seal = (tree.seals || []).find((s) => s.id === pickedId)
      if (!seal) return null
      return E('div', { style: {
        position: 'absolute', right: 8, top: 8, bottom: 8, width: 260,
        background: 'var(--dsw-alias-bg-elevated, #22262b)',
        border: '1px solid var(--dsw-alias-border-l1, #2a2e33)',
        borderRadius: 8, padding: 12, overflow: 'auto', fontSize: 12,
        boxShadow: '0 8px 24px rgba(0,0,0,.35)',
      } },
        E('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
          E('strong', null, seal.name || '（无名）'),
          E('button', { onClick: onClose, style: { background: 'none', border: 'none',
            color: 'inherit', opacity: 0.6, cursor: 'pointer', fontSize: 14 } }, '×')),
        E('div', { style: { opacity: 0.55, fontSize: 11, marginBottom: 8 } },
          `${seal.seal.he} / ${seal.seal.zh}　${seal.stats.done}/${seal.stats.total}`),
        (seal.tasks || []).map((t) =>
          E('div', { key: t.id, style: { marginBottom: 10 } },
            E('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
              E('span', { style: { opacity: 0.5 } },
                t.status === 'done' ? '✓' : t.status === 'blocked' ? '!' : t.status === 'in_progress' ? '▶' : '·'),
              E('span', { style: { fontWeight: 500 } }, t.name),
              E('span', { style: { opacity: 0.45, fontSize: 10 } }, `${t.stats.done}/${t.stats.total}`)),
            (t.todos || []).map((d) =>
              E('div', { key: d.id, style: { paddingLeft: 16, opacity: d.done ? 0.5 : 0.9,
                textDecoration: d.done ? 'line-through' : 'none', fontSize: 11 } },
                (d.done ? '☑ ' : '☐ ') + d.text))),
        ),
        (seal.tasks || []).length === 0
          ? E('div', { style: { opacity: 0.4, fontSize: 11 } }, '这个阶段还没有任务')
          : null,
      )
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
      const [picked, setPicked] = useState(null)
      const timer = useRef(0)
      // 会话 id：右侧栏的槽会给 sessionId，左侧栏主区域没有。
      // 没有就落到 _default，和 host 侧的兜底规则一致。
      const sessionId = (props && typeof props.sessionId === 'string' && props.sessionId) || ''

      useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const q = sessionId ? ('?session=' + encodeURIComponent(sessionId)) : ''
            const r = await fetch(routeUrl('dsh-pipem/plan' + q), { credentials: 'same-origin' })
            const j = await r.json()
            if (!alive) return
            if (j && j.error) { setErr(String(j.error)); return }
            setTree(j); setErr('')
          } catch (e) {
            if (alive) setErr(String(e.message || e))
          }
        }
        load()
        timer.current = setInterval(load, 5000)   // 5 秒刷新一次，够看进度
        return () => { alive = false; clearInterval(timer.current) }
      }, [sessionId])

      // 四种状态要分开显示，不能都是空白。判断顺序很重要：
      //   tree === null 说明一次都没成功取到过。此时 err 有值就该报错，
      //   不能先判 tree === null 就返回「读取中…」——那样取数失败会永远显示
      //   读取中，错误永远看不到，正是「静默失败」。
      // 判据：让 fetch 抛错，面板必须显示「读不到计划」，不能显示「读取中…」。
      if (tree === null && err) {
        return E('div', { style: { padding: 16, fontSize: 12, color: 'var(--dsw-alias-state-error, #f14c4c)' } },
          '读不到计划：' + err,
          E('div', { style: { opacity: 0.6, marginTop: 8, fontSize: 11 } },
            '确认 dsh-pipem 的 host 侧已挂载 /dsh-pipem/plan 路由。'),
        )
      }
      if (tree === null) {
        return E('div', { style: { padding: 16, fontSize: 12, opacity: 0.55 } }, '读取中…')
      }
      if (!tree.seals || !tree.seals.some(function (x) { return x.used })) {
        return E('div', { style: { padding: 16, fontSize: 12 } },
          E('div', { style: { opacity: 0.55, marginBottom: 8 } }, '还没有计划'),
          E('div', { style: { opacity: 0.4, fontSize: 11, lineHeight: 1.6 } },
            '跟我说「把这件事拆成阶段」，我用 plan_goal / plan_phase / plan_task / plan_todo 建起来。'),
        )
      }
      // 有数据但最近一次刷新失败：照常显示，只加一条细提示，
      // 免得一次网络抖动就把整块面板换成错误页。
      const stale = err
        ? E('div', { style: { fontSize: 10, opacity: 0.7, marginBottom: 6,
            color: 'var(--dsw-alias-state-error, #f14c4c)' } },
            '刷新失败，下面是上一次的数据：' + err)
        : null
      return E('div', { style: { position: 'relative', padding: 12, height: '100%', boxSizing: 'border-box' } },
        stale,
        E(Tree, { tree, picked, onPick: (id) => setPicked(id === picked ? null : id) }),
        E(Detail, { tree, pickedId: picked, onClose: () => setPicked(null) }),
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
        let alive = true
        const load = async () => {
          try {
            const r = await fetch(routeUrl('dsh-pipem/plans'), { credentials: 'same-origin' })
            const j = await r.json()
            if (!alive) return
            if (j && j.error) { setErr(String(j.error)); return }
            setData(j); setErr('')
          } catch (e) {
            if (alive) setErr(String(e.message || e))
          }
        }
        load()
        timer.current = setInterval(load, 5000)
        return () => { alive = false; clearInterval(timer.current) }
      }, [])

      if (data === null && err) {
        return E('div', { style: { padding: 16, fontSize: 12, color: 'var(--dsw-alias-state-error, #f14c4c)' } },
          '读不到总览：' + err,
          E('div', { style: { opacity: 0.6, marginTop: 8, fontSize: 11 } },
            '确认 host 侧已挂载 /dsh-pipem/plans 路由。'))
      }
      if (data === null) {
        return E('div', { style: { padding: 16, fontSize: 12, opacity: 0.55 } }, '读取中…')
      }

      const items = Array.isArray(data.items) ? data.items : []
      const broken = Array.isArray(data.broken) ? data.broken : []

      const stale = err
        ? E('div', { style: { fontSize: 10, opacity: 0.7, marginBottom: 6,
            color: 'var(--dsw-alias-state-error, #f14c4c)' } },
            '刷新失败，下面是上一次的数据：' + err)
        : null

      // 坏文件必须显示出来。总览的卖点是「全 DSH 都在这」，
      // 少了一条却不说，等于悄悄吞掉一个会话。
      const brokenNote = broken.length > 0
        ? E('div', { style: { fontSize: 10, opacity: 0.75, marginBottom: 8,
            color: 'var(--dsw-alias-state-error, #f14c4c)' } },
            broken.length + ' 个计划文件读不出来：' + broken.map(function (b) { return b.id }).join('、'))
        : null

      if (items.length === 0) {
        return E('div', { style: { padding: 16, fontSize: 12 } },
          stale,
          brokenNote,
          E('div', { style: { opacity: 0.55, marginBottom: 8 } }, '还没有任何会话建过计划'),
          E('div', { style: { opacity: 0.4, fontSize: 11, lineHeight: 1.6 } },
            '在任意对话里说「把这件事拆成阶段」，那个会话就有一棵树长出来了。'))
      }

      return E('div', { style: { padding: 12, height: '100%', overflow: 'auto', boxSizing: 'border-box' } },
        stale,
        brokenNote,
        E('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 } },
          E('span', { style: { fontSize: 11, opacity: 0.55, letterSpacing: '.08em' } }, '全部'),
          E('span', { style: { fontSize: 12, opacity: 0.7 } }, items.length + ' 个会话有计划'),
          E('span', { style: { fontSize: 10, opacity: 0.4, marginLeft: 'auto' } }, '按成熟度 · 高的在上面'),
        ),
        items.map(function (it) { return E(OverviewRow, {
          key: it.id, item: it,
          expanded: open === it.id,
          onToggle: function () { setOpen(open === it.id ? null : it.id) },
        }) }),
        E('style', null, `
          @keyframes pipem-wing-glow {
            0%, 100% { opacity: .55; }
            50%      { opacity: 1; }
          }
          @media (prefers-reduced-motion: reduce) {
            @keyframes pipem-wing-glow { 0%, 100% { opacity: .8 } }
          }
        `),
      )
    }

    /** 总览里的一行：会话名 + 缩略小树 + 进度。 */
    function OverviewRow(props) {
      const it = props.item
      const s = it.stats || { done: 0, total: 0, ratio: 0 }
      const fruited = Array.isArray(it.fruited) ? it.fruited : []
      const pct = Math.round((s.ratio || 0) * 100)

      // 缩略树：十个质点横着排（下→上就是左→右），
      // 有果实的那个带上翅膀标记。
      const mini = E('svg', {
        viewBox: '0 0 100 14', width: '100%', height: 14,
        style: { display: 'block', marginTop: 4 },
        'aria-label': '十个质点，有果实的标为翼',
      },
        (it.seals || []).map(function (seal, i) {
          const x = 5 + i * 10
          const used = seal.used
          const wit = seal.fruited === true
          const ring = !used
            ? 'var(--dsw-alias-border-l1, #2a2e33)'
            : seal.status === 'done' ? 'var(--dsw-alias-state-success, #3fb950)'
            : seal.status === 'blocked' ? 'var(--dsw-alias-state-error, #f14c4c)'
            : seal.status === 'in_progress' ? 'var(--dsw-alias-brand-primary, #4c8dff)'
            : 'var(--dsw-alias-border-l2, #3a3f46)'
          const parts = [
            E('circle', {
              key: 'c', cx: x, cy: 9, r: used ? 3.2 : 2.2,
              fill: used ? 'var(--dsw-alias-bg-base, #1b1e21)' : 'transparent',
              stroke: ring, strokeWidth: used ? 1 : 0.5, opacity: used ? 1 : 0.4,
            }),
          ]
          // 翼：两片小弧线从质点两侧张开。用 path 不用文字，
          // 文字在小尺寸下会糊，而且不同字体宽度不一样。
          if (wit) {
            parts.push(E('path', {
              key: 'wl', d: `M${x - 3.2} 7.2 Q${x - 6} 4.4 ${x - 7.4} 6.6`,
              fill: 'none', stroke: 'var(--dsw-alias-state-success, #3fb950)',
              strokeWidth: 0.9, strokeLinecap: 'round',
              style: { animation: 'pipem-wing-glow 2.6s ease-in-out infinite' },
            }))
            parts.push(E('path', {
              key: 'wr', d: `M${x + 3.2} 7.2 Q${x + 6} 4.4 ${x + 7.4} 6.6`,
              fill: 'none', stroke: 'var(--dsw-alias-state-success, #3fb950)',
              strokeWidth: 0.9, strokeLinecap: 'round',
              style: { animation: 'pipem-wing-glow 2.6s ease-in-out infinite' },
            }))
          }
          return E('g', { key: i }, parts)
        }),
      )

      return E('div', {
        style: {
          border: '1px solid var(--dsw-alias-border-l1, #2a2e33)',
          borderRadius: 6, padding: '8px 10px', marginBottom: 6, cursor: 'pointer',
        },
        onClick: props.onToggle,
        role: 'button',
        'aria-expanded': props.expanded ? 'true' : 'false',
      },
        E('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
          E('span', { style: { fontSize: 12, fontWeight: 600, flex: '0 1 auto',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            it.goal || '（没有目标）'),
          E('span', { style: { fontSize: 10, opacity: 0.45, marginLeft: 'auto', flex: 'none' } },
            s.done + '/' + s.total + ' · ' + pct + '%'),
        ),
        mini,
        props.expanded
          ? E('div', { style: { marginTop: 6, fontSize: 11, lineHeight: 1.7, opacity: 0.75 } },
              E('div', { style: { opacity: 0.5, fontSize: 10 } }, '会话 ' + it.id),
              E('div', null, '阶段 ' + it.usedSeals + ' 个' +
                (fruited.length ? '，已有果实的 ' + fruited.length + ' 个' : '，还没有果实')),
              E('div', { style: { fontSize: 10, opacity: 0.5 } },
                '更新于 ' + String(it.updatedAt || '').replace('T', ' ').slice(0, 16)),
            )
          : null,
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

      // 注册到插件配置插槽
      try {
        var slots = ctx.slots
        if (!slots || typeof slots.inject !== 'function') {
          console.warn(TAG + ' slots unavailable; settings card idle')
          return
        }
        slots.inject('plugins.bundle.config', function () {
          return slots.register({
            name: 'plugins.bundle.config',
            key: 'dsh-pipem',
            inject: function () { return { scope: scope, ctx: ctx } },
          }, function PipemCardBoundary(props) {
            return E(PipemCard, Object.assign({}, props, { t: function (k) { return (zh[k] || k) } }))
          })
        })
      } catch (e) { console.warn(TAG + ' card registration failed', e) }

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
