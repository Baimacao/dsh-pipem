// 把 client.js 里的真实组件渲染成 HTML，写成一个静态页，
// 然后用浏览器打开截图——这样不重启 DSH 也能看到视觉效果。
//
// 为什么要这个（2026-12-02）：上一轮我写了几百行 CSS 从没看过渲染结果，
// 结果 CSS 压根没加载（ensureStyles 只在设置卡片里调），
// 面板是无样式裸 HTML。汇报「做了设计」是假的。
// 判据：这个工具产出的 HTML 里必须能看到 .pipem-shell 等类名对应的样式生效。
import fs from 'node:fs'

// 组件里有 setInterval 轮询，真 node 会因此永不退出。
// 静态预览不需要轮询——一次性拿到数据就够。
// setTimeout 也一起桩掉，只放 0ms 的过去：makePoller 退避用的 5000ms
// 会让事件循环一直有活干，脚本就挂在那儿（今天已经挂住一次）。
const realSetTimeout = globalThis.setTimeout
globalThis.setInterval = () => 0
globalThis.clearInterval = () => {}
globalThis.setTimeout = function (fn, ms) {
  if (!ms) return realSetTimeout(fn, 0)
  return 0
}
globalThis.clearTimeout = () => {}

const CLIENT = new URL('../lib/client.js', import.meta.url).pathname.replace(/^\//,'')
const OUT = new URL('./preview.html', import.meta.url).pathname.replace(/^\//,'')

const src = fs.readFileSync(CLIENT, 'utf8')

// ── 一个能把 createElement 渲染成 HTML 字符串的极简 React ──
let slot = 0
const bag = {}

function esc(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link'])

function styleToCss(obj) {
  if (!obj) return ''
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      const name = k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
      return name + ':' + v
    })
    .join(';')
}

// Hook 桩。**每个 hook 都必须占一个稳定的序号**，顺序在多次渲染之间一致，
// 这是 React 的硬规则，预览器也得守。
//
// 今天踩的两个坑都出在这里：
//   1. 一开始 useRef 不占序号，于是它后面的 useState 全部错位，
//      整个面板渲染成「还没有计划」——数据明明 fetch 到了。
//   2. 更早一点，useEffect 用 'e'+slot 做 key 但 slot 不前进，
//      结果第一个 effect 执行后，后面所有 effect 都被当成「已跑过」跳过。
// 判据：把 hook 的 key 打印出来，多次渲染必须是同一串。
const PREVIEW_BOX = { w: Number(process.env.PIPEM_W || 340), h: Number(process.env.PIPEM_H || 520) }

const R = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat().filter((c) => c != null) }
  },
  useState(init) {
    const k = 's' + slot++
    if (!(k in bag)) bag[k] = typeof init === 'function' ? init() : init
    // 预览钩子：环境变量 PIPEM_HOVER 可以强制某个 state 变成指定值，
    // 用来静态渲染出「悬停时」的样子。没有这个就只能靠人肉悬停截图，
    // 而我要能在自动检查里断言 tooltip 真的渲染了。
    if (process.env.PIPEM_HOVER && k === process.env.PIPEM_HOVER_SLOT) {
      bag[k] = process.env.PIPEM_HOVER
    }
    return [bag[k], (v) => { bag[k] = v }]
  },
  useEffect(fn) {
    const k = 'e' + slot++
    if (!(k in bag)) {
      bag[k] = 1
      // 不吞异常。上一版这里静默 catch，于是「面板渲染成空的」
      // 完全看不出是 effect 里炸了——我查了三轮才怀疑到测量那段。
      try { fn() } catch (e) { console.error('[effect 抛错]', e && e.message) }
    }
  },
  useRef(v) {
    const k = 'r' + slot++
    if (!(k in bag)) {
      // 组件把 ref 挂在容器上然后量它；预览没有真实 DOM，给个假元素。
      // 初始值不是 null 的（比如 useRef(0) 存定时器）就保持原值。
      const W = Number(process.env.PIPEM_W || 340)
      const H = Number(process.env.PIPEM_H || 520)
      bag[k] = {
        current: v === null || v === undefined
          ? {
              // 组件算可用高的方式是：innerHeight - rect.top - reserved。
              // 预览要让这个式子算出 H，就必须让 rect.top = innerHeight - H - reserved。
              // 上一版给的是 PIPEM_VIEW - H，跟 innerHeight 不是同一个基准，
              // 结果算出来 106px，被兜底抬到 200，量到的跟我想模拟的完全不是一回事。
              getBoundingClientRect() {
                const reserved = 134
                const ih = PREVIEW_BOX.h + 200   // 跟下面 defineProperty 的 innerHeight 保持一致
                return {
                  width: W, height: H,
                  top: Math.max(0, ih - H - reserved),
                  left: 0, right: W, bottom: H, x: 0, y: 0,
                }
              },
            }
          : v,
      }
    }
    return bag[k]
  },
  useMemo(fn) { return fn() },
}

// 收集要注入的样式：拦截 ensureStyles 的 document 调用
// 组件会用 ref.current.getBoundingClientRect() 量容器。
globalThis.window = globalThis.window || {}
Object.defineProperty(globalThis, 'innerHeight', { value: PREVIEW_BOX.h + 200, configurable: true })
globalThis.ResizeObserver = function (cb) { return { observe() {}, disconnect() {} } }

let collectedCSS = ''
const fakeDoc = {
  getElementById: () => null,
  head: { appendChild(el) { collectedCSS += el.textContent } },
  createElement: () => ({ id: '', textContent: '' }),
}

let registered = null
new Function('window', 'require', 'console', 'document', src)(
  { __ModuleLoader__: { load(s) { registered = s } } },
  (n) => (n === 'react' ? R : {}),
  { log() {}, warn() {} },
  fakeDoc,
)
const mod = registered.factory((n) => (n === 'react' ? R : {}))

// 渲染成 HTML 字符串
// 静态预览不联网：fetch 返回我们准备好的假数据
// 惰性取：TREE/OVERVIEW 定义在后面，直接引用会撞 TDZ。
// 用 globalThis 上的挂载点，等数据准备好再放进去。
globalThis.fetch = async (url) => {
  const u = String(url)
  const isPlans = u.includes('plans')
  const body = isPlans ? globalThis.__OVERVIEW : globalThis.__TREE
  console.log('[fetch]', u, '-> plans?', isPlans, '有数据?', !!body)
  return { json: async () => body || { error: 'preview data not ready' } }
}

// SVG 属性名要改写成 kebab-case。
//
// 这里是踩过的坑（2026-12-02）：预览渲染器把 fontSize 原样写成属性名，
// HTML 解析时属性名一律转小写 → fontsize，SVG 不认这个，font-size 就退化成
// 继承的 12px。于是屏幕上每个字母都比圈大三倍、全部叠在一起。
// 我先怀疑的是真组件的布局算错了，白查两轮。
// 判据：真实 React 对 SVG 元素会做 camelCase → kebab-case 转换；预览器也必须做，
// 否则「预览看起来坏了」和「组件真的坏了」分不开。
const SVG_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'defs', 'clipPath', 'mask', 'use', 'linearGradient',
  'radialGradient', 'stop', 'pattern', 'filter',
])
// 这些看着像 camelCase 但必须原样保留（React 也是原样传的）
const KEEP_AS_IS = new Set([
  'viewBox', 'preserveAspectRatio', 'gradientUnits', 'patternUnits',
  'clipPathUnits', 'maskUnits', 'textLength', 'lengthAdjust',
  'gradientTransform', 'patternTransform', 'markerWidth', 'markerHeight',
  'stdDeviation', 'baseFrequency', 'numOctaves', 'spreadMethod',
])
function svgAttrName(k) {
  if (KEEP_AS_IS.has(k)) return k
  return k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
}

function render(el) {
  if (el == null) return ''
  if (Array.isArray(el)) return el.map(render).join('')
  if (typeof el === 'string' || typeof el === 'number') return esc(el)
  if (typeof el !== 'object') return ''
  if (typeof el.type === 'function') {
    slot = 0
    return render(el.type({ ...(el.props || {}), children: el.children }))
  }
  const p = el.props || {}
  const tag = el.type
  const isSvg = SVG_TAGS.has(tag)
  let attrs = ''
  if (p.className) attrs += ` class="${esc(p.className)}"`
  if (p.style) {
    const css = styleToCss(p.style)
    if (css) attrs += ` style="${esc(css)}"`
  }
  for (const [k, v] of Object.entries(p)) {
    if (k === 'className' || k === 'style' || k === 'children') continue
    if (v === undefined || v === null || v === false) continue
    if (k === 'checked') { if (v) attrs += ' checked'; continue }
    if (k.startsWith('on')) continue
    if (typeof v === 'object') continue
    const name = isSvg ? svgAttrName(k) : k
    attrs += ` ${name}="${esc(v)}"`
  }
  const inner = (el.children || []).map(render).join('')
  if (VOID.has(tag)) return `<${tag}${attrs}>`
  return `<${tag}${attrs}>${inner}</${tag}>`
}

// ── 注册拿到组件 ──
const comps = {}
const tabs = []
const fakeSlots = {
  inject(name, F) { return F() },
  register(spec, comp) { comps[spec.name] = comp; return () => {} },
}
mod.apply({
  slots: fakeSlots,
  inject(deps, F) {
    if (Array.isArray(deps) && deps.includes('sidebarRightTabs')) {
      return F({ sidebarRightTabs: { register(spec) { tabs.push(spec); return () => {} } }, slots: fakeSlots })
    }
  },
  effect(f) { return f() },
  locale: { register() { return () => {} } },
})

// ── 假数据 ──
function seal(i, over) {
  const he = ['Malkuth','Yesod','Hod','Netzach','Tiferet','Gevurah','Chesed','Binah','Chokhmah','Kether'][i]
  const zh = ['王国','基础','荣耀','胜利','美丽','严厉','慈悲','理解','智慧','王冠'][i]
  return {
    index: i, seal: { he, zh }, used: false, id: null, name: '', status: 'empty',
    fruited: false, stats: { total: 0, done: 0, blocked: 0, inProgress: 0, pending: 0, ratio: 0 },
    overflow: 0, tasks: [], ...over,
  }
}

const TREE = {
  goal: '把任务面板做成能一眼看懂进度的那种',
  sessionId: 'session-469bbffacb97',
  updatedAt: '2026-12-02T04:20:00.000Z',
  stats: { total: 9, done: 4, blocked: 1, inProgress: 2, pending: 2, ratio: 4 / 9 },
  seals: [
    seal(0, { used: true, id: 'p1', name: '摸清现状', status: 'done', fruited: true,
      stats: { total: 3, done: 3, blocked: 0, inProgress: 0, pending: 0, ratio: 1 },
      tasks: [
        { id: 't1', name: '查插槽注册', status: 'done', stats: { total: 1, done: 1, ratio: 1 },
          todos: [{ id: 'd1', text: '确认 main 和 panellist 成对', done: true }] },
        { id: 't2', name: '查样式注入', status: 'done', stats: { total: 2, done: 2, ratio: 1 },
          todos: [{ id: 'd2', text: 'ensureStyles 有没有被调', done: true },
                  { id: 'd3', text: '看渲染结果', done: true }] },
      ] }),
    seal(1, { used: true, id: 'p2', name: '定色板', status: 'done', fruited: true,
      stats: { total: 2, done: 2, blocked: 0, inProgress: 0, pending: 0, ratio: 1 },
      tasks: [{ id: 't1', name: '抽官方截图配色', status: 'done',
        stats: { total: 2, done: 2, ratio: 1 },
        todos: [{ id: 'd1', text: '锈橙 #ef9314', done: true },
                { id: 'd2', text: '毒绿 #3f9c72', done: true }] }] }),
    seal(2, { used: true, id: 'p3', name: '重画面板', status: 'in_progress', fruited: true,
      stats: { total: 4, done: 2, blocked: 1, inProgress: 1, pending: 0, ratio: 0.5 },
      tasks: [
        { id: 't1', name: '树形外壳', status: 'in_progress',
          stats: { total: 2, done: 1, ratio: 0.5 },
          todos: [{ id: 'd1', text: '四角折角', done: true },
                  { id: 'd2', text: '段式进度条', done: false }] },
        { id: 't2', name: '楼层图', status: 'blocked',
          stats: { total: 1, done: 0, blocked: 1, ratio: 0 },
          todos: [{ id: 'd3', text: '排不下这么宽的十格', done: false }] },
      ] }),
    seal(3, { used: true, id: 'p4', name: '设置页迁移', status: 'pending', fruited: false,
      stats: { total: 2, done: 0, blocked: 0, inProgress: 0, pending: 2, ratio: 0 },
      tasks: [{ id: 't1', name: '六组分区', status: 'pending', stats: { total: 2, done: 0, ratio: 0 },
        todos: [{ id: 'd1', text: '折叠', done: false }, { id: 'd2', text: '推杆', done: false }] }] }),
    seal(4), seal(5), seal(6), seal(7), seal(8), seal(9),
  ],
}


// 满树版：十个阶段全用上，专门看极端情况会不会挤。
// 4 阶段的预览好看不能说明布局对——真正的压力在 10 行。
const TREE_FULL = {
  goal: '把 DSH 的全部插件都审计一遍，该修的修，该记的记',
  sessionId: 'session-full10',
  updatedAt: '2026-12-02T05:00:00.000Z',
  stats: { total: 30, done: 14, blocked: 2, inProgress: 5, pending: 9, ratio: 14 / 30 },
  usedByDefault: true,
  seals: [0,1,2,3,4,5,6,7,8,9].map(function (i) {
    const st = ['done','done','in_progress','done','blocked','pending','in_progress','done','pending','pending'][i];
    return seal(i, {
      used: true, id: 'p' + (i + 1), name: '阶段 ' + (i + 1), status: st,
      fruited: st === 'done',
      metrics: {
        completion: { value: st === 'done' ? 1 : 0.33 },
        confidence: { value: st === 'done' ? 1 : 0.55, reasons: st === 'done' ? [] : ['有 1 条明细还是空的'] },
        difficulty: { value: (i % 4) * 0.25 },
        coupling: { dependsOn: (i === 2 ? ['p2'] : i === 4 ? ['p1', 'p3'] : i === 7 ? ['p6'] : []), dependents: [] },
      },
      stats: { total: 3, done: st === 'done' ? 3 : 1, blocked: st === 'blocked' ? 1 : 0,
               inProgress: st === 'in_progress' ? 1 : 0, pending: 1, ratio: st === 'done' ? 1 : 0.33 },
      tasks: [
        { id: 't1', name: '任务一', status: st, stats: { total: 2, done: st === 'done' ? 2 : 1, ratio: st === 'done' ? 1 : 0.5 },
          todos: [{ id: 'd1', text: '待办甲', done: true }, { id: 'd2', text: '待办乙', done: st === 'done' }] },
        { id: 't2', name: '任务二', status: 'pending', stats: { total: 1, done: 0, ratio: 0 },
          todos: [{ id: 'd3', text: '待办丙', done: false }] },
      ],
    })
  }),
}
globalThis.__TREE_FULL = TREE_FULL

globalThis.__TREE = TREE
globalThis.__OVERVIEW = {
  __placeholder: true,
}
const OVERVIEW = {
  items: [
    { id: 'session-469bbffacb97', goal: '把任务面板做成能一眼看懂进度的那种',
      updatedAt: '2026-12-02T04:20:00.000Z',
      stats: { total: 9, done: 4, ratio: 4 / 9 }, fruited: [0, 1, 2], usedSeals: 4,
      seals: TREE.seals },
    { id: 'session-c1a2b3', goal: 'ICC 冒烟测试的 CRASHLOG-3 断言',
      updatedAt: '2026-12-01T20:11:00.000Z',
      stats: { total: 6, done: 6, ratio: 1 }, fruited: [0, 1, 2, 3], usedSeals: 5,
      seals: [seal(0, { used: true, status: 'done', fruited: true }),
              seal(1, { used: true, status: 'done', fruited: true }),
              seal(2, { used: true, status: 'done', fruited: true }),
              seal(3, { used: true, status: 'done', fruited: true }),
              seal(4, { used: true, status: 'done', fruited: false }),
              seal(5), seal(6), seal(7), seal(8), seal(9)] },
    { id: 'session-deadbeef42', goal: '整理上游 dsh-world 的可学之处',
      updatedAt: '2026-11-29T09:00:00.000Z',
      stats: { total: 4, done: 0, ratio: 0 }, fruited: [], usedSeals: 1,
      seals: [seal(0, { used: true, status: 'pending', fruited: false }),
              seal(1), seal(2), seal(3), seal(4), seal(5), seal(6), seal(7), seal(8), seal(9)] },
  ],
  broken: [{ id: 'session-c0ffee', error: '不是合法 JSON' }],
  brokenCount: 1,
  total: 3,
}

globalThis.__OVERVIEW = OVERVIEW

// ── 产出 HTML ──
// 多帧渲染：第一帧组件只显示「读取中…」，useEffect 里 await fetch 之后
// 状态才有值。所以同一组件连渲染两遍，第二遍就能看到真内容。
async function renderFrames(comp, n = 4) {
  // 每个组件要有自己的一份 hook 状态：不清空的话，
  // 前一个组件的 effect 标记会让后一个组件的 effect 被跳过。
  for (const k of Object.keys(bag)) delete bag[k]
  let last = ''
  for (let i = 0; i < n; i++) {
    slot = 0
    last = render(comp())
    // 等微任务把 fetch 的 promise 跑完，状态才会被写上
    await new Promise((r) => setTimeout(r, 0))
  }
  return last
}

const USE_FULL = process.argv.includes('--full') || !!process.env.PIPEM_FULL
// 这里只能有一个赋值。上一版在 IF 后面又无条件赋了一次 TREE，
// 于是 --full 永远被覆盖回 4 阶段的样例——我拿它生成的「满树预览」
// 其实是旧数据，还盯着它判断过布局。
// 悬停演示：PIPEM_HOVER=p3 时让第一个 seal 的节点呈现 hover 态。
// 静态页没法真悬停，所以直接把 hover 初值塞進 bag 里第一个匹配的 state。
globalThis.__TREE = USE_FULL ? TREE_FULL : TREE
const sessionHTML = await renderFrames(() => comps['sidebar.right.pane.tab']({ sessionId: 'x' }))
if (process.env.DBG) console.log('SESSION LEN', sessionHTML.length)
const detailHTML2 = null
const overviewHTML = await renderFrames(() => comps['main']({}))
const detailHTML = await renderFrames(() => comps['sidebar.right.pane.tab']({ sessionId: 'x' }))

// 设置卡片也要看——这一轮把它整个重画了，不看等于没做
const FAKE_SCOPE = {
  getSnapshot: () => ({ config: {
    enabled: true, bashTool: true, bashPath: 'E:/Program Files/Git/bin/bash.exe',
    bashTimeoutMs: 120000, bashMaxTimeoutMs: 600000,
    ledgerTool: true, autoRemind: true, autoLog: true, autoCheck: true,
    autoCheckEvery: 5, warnAtRatio: 0.7, haltAtRatio: 0.85,
    heart: true, name: '鲸仔', callUser: '白马曹', memory: 'heart',
    digestChars: 2500, timeZone: 'Asia/Shanghai', userGender: '男',
    ta: 'qq:1807774957', repetitionOptions: '{}',
    compactionGuard: true, resumeChars: 2500, autoCompactAtHalt: false,
    reservedCompletionTokens: 8000, headroomTokens: 12000, officialThresholdRatio: 0.9,
    reviewHours: 72, repetitionGuard: true, recentSummaries: 3, llmAlpha: false,
  } }),
  set: () => {},
}
const cardHTML = await renderFrames(() =>
  comps['settings.section']({ scope: FAKE_SCOPE, ctx: {}, t: (k) => k }))

// 详情面板要手动塞一个 picked 状态才能看到——单独渲染 Detail
// （它闭在 factory 里拿不到，所以靠点击态不好搞；这里用 CSS 强制显示那块）
const page = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<title>pipem preview</title>
<style>
  html,body{margin:0;padding:0;background:#0E0C0A;color:#EDE6DA;
    font-family:"Microsoft YaHei UI","Segoe UI",system-ui,sans-serif}
  .wrap{display:grid;grid-template-columns:360px 340px 1fr;gap:0;height:100vh}
  .col{border-right:1px solid #2E2823;overflow:auto;display:flex;flex-direction:column}
  .lbl{position:sticky;top:0;z-index:9;background:#0E0C0A;border-bottom:1px solid #2E2823;
    padding:8px 12px;font-size:10px;letter-spacing:.16em;color:#8A7F70;
    font-family:ui-monospace,Consolas,monospace}
  .host{padding:12px;flex:1;min-height:0}
  .host-tight{padding:0}
</style></head>
<body>
<div class="wrap">
  <div class="col"><div class="lbl">OVERVIEW / 左侧栏总览</div><div class="host">${overviewHTML}</div></div>
  <div class="col"><div class="lbl">SESSION / 右侧栏本对话</div><div class="host host-tight">${sessionHTML}</div></div>
  <div class="col"><div class="lbl">SETTINGS / 设置卡片</div><div class="host">${cardHTML}</div></div>
</div>
</body></html>`

// 把组件注入的 CSS 塞进 head
const withCSS = page.replace('</style>', collectedCSS + '</style>')

fs.writeFileSync(OUT, withCSS, 'utf8')
console.log('写出:', OUT)
console.log('样式长度:', collectedCSS.length, '字节')
console.log('包含 .pipem-shell:', collectedCSS.includes('.pipem-shell'))
console.log('包含 --pipem-rust:', collectedCSS.includes('--pipem-rust'))
console.log('总览渲染:', overviewHTML.length, '字节')
console.log('会话渲染:', sessionHTML.length, '字节')
