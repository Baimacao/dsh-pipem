/**
 * dsh-pipem — 任务计划的逆卡巴拉树面板。
 *
 * 单独一份 client 模块，id 用 `dsh-pipem/plan`，和设置卡（dsh-pipem）分开：
 * 设置卡是给配置用的，这份是给看进度用的，两者的生命周期和挂载点都不一样。
 *
 * 手写 bundle 规则（没有构建步骤）：
 *   - 一次 window.__ModuleLoader__.load({...})，id 必须等于 package.json 里
 *     dsh.client 声明的那一份能对上
 *   - 只 require react 和宿主已注入的包，绝不自带 React
 *   - React.createElement，不写 JSX
 *
 * 数据从哪来：宿主没有给我一个「读任意文件」的通道，所以这份面板读的是
 * 同目录 plan.json 的快照——由 host 侧在每次 plan_* 工具调用后更新，
 * 面板定时重读。这里用 fetch 打宿主自己的 route（plan 路由见 plan-route.js）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-pipem-plan',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo } = React

    const TAG = '[pipem/plan]'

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
      return h('g', {
        transform: `translate(${node.x} ${node.y})`,
        style: { cursor: used ? 'pointer' : 'default' },
        onClick: used ? () => onPick(data.id) : undefined,
        role: used ? 'button' : undefined,
        'aria-label': used ? `${data.name} ${data.stats.done}/${data.stats.total}` : `${node.he} 空位`,
      },
        // 发光圈（只在 in_progress / blocked 时亮）
        data.status !== 'pending' && data.status !== 'empty' && data.status !== 'done'
          ? h('circle', { r: r + 2.6, fill: 'none', stroke: p.glow, strokeWidth: 0.6, opacity: 0.35,
              style: { animation: 'pipem-seal-pulse 2.4s ease-in-out infinite' } })
          : null,
        // 外环
        h('circle', { r, fill: used ? 'var(--dsw-alias-bg-base, #1b1e21)' : 'transparent',
          stroke: p.ring, strokeWidth: used ? 1.1 : 0.5, opacity: used ? 1 : 0.45 }),
        // 进度环
        used && data.stats?.total
          ? h('circle', { r: r + 1.4, fill: 'none', stroke: p.ring, strokeWidth: 0.5, opacity: 0.85,
              strokeDasharray: `${C * ratio} ${C}`,
              transform: 'rotate(-90)',
              strokeLinecap: 'round' })
          : null,
        // 中间的字：阶段序号；有用到的显示，空位显示质点中文名首字
        h('text', {
          x: 0, y: 0, textAnchor: 'middle', dominantBaseline: 'central',
          fontSize: used ? 3.4 : 2.6, fill: p.text,
          style: { userSelect: 'none', fontWeight: used ? 600 : 400 },
        }, used ? String(node.i + 1) : node.zh[0]),
        // 完成数
        used && data.stats?.total
          ? h('text', { x: 0, y: r + 4.2, textAnchor: 'middle', fontSize: 2.6,
              fill: p.text, opacity: 0.8, style: { userSelect: 'none' } },
              `${data.stats.done}/${data.stats.total}`)
          : null,
        // 名字
        used
          ? h('text', { x: 0, y: -r - 3.2, textAnchor: 'middle', fontSize: 2.8,
              fill: 'var(--dsw-alias-label-primary, #e8eaed)', opacity: 0.9,
              style: { userSelect: 'none' } },
              data.name.length > 8 ? data.name.slice(0, 7) + '…' : data.name)
          : null,
        // 溢出的阶段数
        data.overflow > 0
          ? h('text', { x: 0, y: -r - 6.6, textAnchor: 'middle', fontSize: 2.4,
              fill: 'var(--dsw-alias-label-tertiary, #6b7075)', style: { userSelect: 'none' } },
              `+${data.overflow}`)
          : null,
      )
    }

    // 主视图
    function Tree(props) {
      const { tree, onPick, picked } = props
      if (!tree) return h('div', { style: { padding: 16, color: 'var(--dsw-alias-label-secondary)' } }, '还没有计划')
      const byIndex = new Map((tree.seals || []).map((s) => [s.index, s]))
      const s = tree.stats || { total: 0, done: 0, ratio: 0 }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, height: '100%' } },
        // 目标
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 11, opacity: 0.55, letterSpacing: '.08em' } }, '目标'),
          h('span', { style: { fontSize: 15, fontWeight: 600 } }, tree.goal || '（还没设）'),
        ),
        // 总进度
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: 0.75 } },
          h('span', null, `${s.done}/${s.total} 件`),
          h('div', { style: { flex: 1, height: 3, background: 'var(--dsw-alias-border-l1, #2a2e33)', borderRadius: 2, overflow: 'hidden' } },
            h('div', { style: { width: `${(s.ratio || 0) * 100}%`, height: '100%',
              background: 'var(--dsw-alias-brand-primary, #4c8dff)' } })),
          h('span', null, `${Math.round((s.ratio || 0) * 100)}%`),
        ),
        // 树
        h('svg', {
          viewBox: '0 0 100 104',
          style: { flex: 1, minHeight: 0, width: '100%' },
          'aria-label': '逆卡巴拉生命之树：十个质点对应十个阶段',
        },
          // 三个柱子的竖线
          [28, 50, 72].map((x) => h('line', { key: 'p' + x, x1: x, y1: 6, x2: x, y2: 98,
            stroke: 'var(--dsw-alias-border-l1, #2a2e33)', strokeWidth: 0.25, opacity: 0.5 })),
          // 连线：走过的是实线，没走的是虚线
          EDGES.map(([a, b]) => {
            const na = NODES[a], nb = NODES[b]
            const da = byIndex.get(a), db = byIndex.get(b)
            const walked = da?.used && db?.used && da.status === 'done'
            return h('line', {
              key: `e${a}-${b}`,
              x1: na.x, y1: na.y, x2: nb.x, y2: nb.y,
              stroke: walked ? 'var(--dsw-alias-state-success, #3fb950)' : 'var(--dsw-alias-border-l2, #3a3f46)',
              strokeWidth: walked ? 0.5 : 0.3,
              strokeDasharray: walked ? 'none' : '1.2 1.2',
              opacity: walked ? 0.7 : 0.45,
            })
          }),
          // 质点
          NODES.map((n) => h(Seal, {
            key: n.i, node: n,
            data: byIndex.get(n.i) || { used: false, status: 'empty', stats: { total: 0, done: 0 } },
            onPick, active: picked === byIndex.get(n.i)?.id,
          })),
        ),
        // 图例
        h('div', { style: { display: 'flex', gap: 12, fontSize: 10, opacity: 0.6, flexWrap: 'wrap' } },
          [['pending', '未开始'], ['in_progress', '在做'], ['blocked', '卡住'], ['done', '完成']].map(([k, label]) =>
            h('span', { key: k, style: { display: 'flex', alignItems: 'center', gap: 4 } },
              h('span', { style: { width: 7, height: 7, borderRadius: '50%',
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
      return h('div', { style: {
        position: 'absolute', right: 8, top: 8, bottom: 8, width: 260,
        background: 'var(--dsw-alias-bg-elevated, #22262b)',
        border: '1px solid var(--dsw-alias-border-l1, #2a2e33)',
        borderRadius: 8, padding: 12, overflow: 'auto', fontSize: 12,
        boxShadow: '0 8px 24px rgba(0,0,0,.35)',
      } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
          h('strong', null, seal.name || '（无名）'),
          h('button', { onClick: onClose, style: { background: 'none', border: 'none',
            color: 'inherit', opacity: 0.6, cursor: 'pointer', fontSize: 14 } }, '×')),
        h('div', { style: { opacity: 0.55, fontSize: 11, marginBottom: 8 } },
          `${seal.seal.he} / ${seal.seal.zh}　${seal.stats.done}/${seal.stats.total}`),
        (seal.tasks || []).map((t) =>
          h('div', { key: t.id, style: { marginBottom: 10 } },
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
              h('span', { style: { opacity: 0.5 } },
                t.status === 'done' ? '✓' : t.status === 'blocked' ? '!' : t.status === 'in_progress' ? '▶' : '·'),
              h('span', { style: { fontWeight: 500 } }, t.name),
              h('span', { style: { opacity: 0.45, fontSize: 10 } }, `${t.stats.done}/${t.stats.total}`)),
            (t.todos || []).map((d) =>
              h('div', { key: d.id, style: { paddingLeft: 16, opacity: d.done ? 0.5 : 0.9,
                textDecoration: d.done ? 'line-through' : 'none', fontSize: 11 } },
                (d.done ? '☑ ' : '☐ ') + d.text))),
        ),
        (seal.tasks || []).length === 0
          ? h('div', { style: { opacity: 0.4, fontSize: 11 } }, '这个阶段还没有任务')
          : null,
      )
    }

    // 面板根：负责取数据
    function PlanPanel() {
      const [tree, setTree] = useState(null)
      const [err, setErr] = useState('')
      const [picked, setPicked] = useState(null)
      const timer = useRef(0)

      useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const r = await fetch('/dsh-pipem/plan', { credentials: 'same-origin' })
            if (!r.ok) throw new Error('HTTP ' + r.status)
            const j = await r.json()
            if (alive) { setTree(j); setErr('') }
          } catch (e) {
            if (alive) setErr(String(e.message || e))
          }
        }
        load()
        timer.current = setInterval(load, 5000)   // 5 秒刷新一次，够看进度
        return () => { alive = false; clearInterval(timer.current) }
      }, [])

      if (err) {
        return h('div', { style: { padding: 16, fontSize: 12, color: 'var(--dsw-alias-state-error, #f14c4c)' } },
          '读不到计划：' + err,
          h('div', { style: { opacity: 0.6, marginTop: 8, fontSize: 11 } },
            '确认 dsh-pipem 的 host 侧已挂载 /dsh-pipem/plan 路由。'))
      }
      return h('div', { style: { position: 'relative', padding: 12, height: '100%', boxSizing: 'border-box' } },
        h(Tree, { tree, picked, onPick: (id) => setPicked(id === picked ? null : id) }),
        h(Detail, { tree, pickedId: picked, onClose: () => setPicked(null) }),
        // 动画：只在用户没要求减少动效时跑
        h('style', null, `
          @keyframes pipem-seal-pulse {
            0%, 100% { opacity: .18; transform: scale(1); }
            50%      { opacity: .42; transform: scale(1.06); }
          }
          @media (prefers-reduced-motion: reduce) {
            @keyframes pipem-seal-pulse { 0%, 100% { opacity: .25 } }
          }
        `),
      )
    }

    /** 面板容器：宿主按 key 挂到 main 区时，这一层负责外壳和标题。 */
    function PlanPane() {
      return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
        h('div', { style: { padding: '10px 14px', borderBottom: '1px solid var(--dsw-alias-border-l1, #2a2e33)',
          fontSize: 12, letterSpacing: '.06em', opacity: 0.7 } }, '任务进度'),
        h('div', { style: { flex: 1, minHeight: 0 } }, h(PlanPanel)),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        console.log(TAG + ' applying')
        const slots = ctx.slots
        if (!slots || typeof slots.inject !== 'function') {
          console.warn(TAG + ' slots unavailable; plan panel idle')
          return
        }
        // 挂到主面板：key 用 'dsh-pipem/plan'，侧栏条目用同一个 key 打开它
        try {
          slots.inject('main', () => slots.register({
            name: 'main',
            key: 'dsh-pipem/plan',
          }, PlanPane))
        } catch (e) { console.warn(TAG + ' main registration failed', e) }

        // 侧栏图标：点了打开上面那个 key
        try {
          slots.inject('sidebar.panellist', () => slots.register({
            name: 'sidebar.panellist',
            id: 'dsh-pipem/plan',
            order: 50,
            label: () => '任务进度',
          }, PlanIcon))
        } catch (e) { console.warn(TAG + ' sidebar registration failed', e) }
      },
    }

    // 侧栏图标：一棵小树（三个点 + 一条线），和面板里的形状呼应
    function PlanIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true,
        style: { display: 'block' } },
        h('line', { x1: 12, y1: 19, x2: 12, y2: 5, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.5 }),
        h('circle', { cx: 12, cy: 19, r: 2.4, fill: 'currentColor' }),
        h('circle', { cx: 6, cy: 12, r: 1.9, fill: 'currentColor', opacity: 0.75 }),
        h('circle', { cx: 18, cy: 12, r: 1.9, fill: 'currentColor', opacity: 0.75 }),
        h('circle', { cx: 12, cy: 5, r: 2.2, fill: 'currentColor' }),
      )
    }
  },
})
