// 客户端模块验收（0.10.0 重写：旧计划面板 / 归档总览已移除，client.js 只剩设置页）。
//
// 为什么重写：旧版 12 组里有 10 组在测已经被删掉的计划面板；继续留着只会测空气。
// 现在验证的是当前真实存在的东西：
//   1. 模块能被 __ModuleLoader__ 加载、factory 能出 exports
//   2. apply 只注册 DSH 设置页成对插槽（settings.section.icon + settings.section）
//   3. 旧计划归档入口（main / sidebar.panellist / 右侧栏标签与内容）一个都不再注册
//   4. configForms 接线仍然有效，设置卡片能真渲染出六组、带原生 input 和折叠按钮
//   5. 改动开关真的会走 scope.set
//   6. 源码 / package.json 里不再有归档入口；同一把扫描尺子喂已知坏样本必须命中
import fs from 'node:fs'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const CLIENT_URL = new URL('../lib/client.js', import.meta.url)
const src = fs.readFileSync(CLIENT_URL, 'utf8')

// ── 最小 React 桩 ───────────────────────────────────────
function makeReact() {
  const bag = {}
  let slot = 0
  let version = 0
  const schedule = () => { version++ }
  const R = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat().filter((c) => c != null) }
    },
    useState(init) {
      const k = slot++
      if (!(k in bag)) bag[k] = typeof init === 'function' ? init() : init
      return [bag[k], (v) => { bag[k] = v; schedule() }]
    },
    useEffect(fn) {
      const k = 'e' + slot
      if (!(k in bag)) {
        bag[k] = 1
        try { fn() } catch { /* 由外层渲染结果观察 */ }
      }
    },
    useMemo(fn) { return fn() },
  }
  return {
    R,
    beginRender: () => { slot = 0 },
    getVersion: () => version,
  }
}

head('1  模块能被 __ModuleLoader__ 加载，factory 能执行出 exports')
let registered = null
const hooks = makeReact()
const fakeRequire = (name) => {
  if (name === 'react') return hooks.R
  if (name.startsWith('@deepseek-ai/')) return {}
  throw new Error('不需要的依赖: ' + name)
}
const logs = []
try {
  new Function('window', 'require', 'console', src)(
    { __ModuleLoader__: { load(spec) { registered = spec } } },
    fakeRequire,
    { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')) },
  )
  if (registered && registered.id === 'dsh-pipem') ok('load() 被调用，模块 id = dsh-pipem')
  else bad('模块 id 不对', registered?.id)
  if (registered && typeof registered.factory === 'function') ok('factory 是函数')
  else bad('factory 不是函数')
} catch (e) {
  bad('构造时抛错', String(e.message).slice(0, 120))
  process.exit(1)
}

let mod = null
try {
  mod = registered.factory(fakeRequire)
  ok('factory 返回了东西')
} catch (e) {
  bad('factory 抛错', String(e.message).slice(0, 140))
  process.exit(1)
}

head('2  apply 注册设置页 + 记忆星图插槽，不再注册任何计划归档入口')
if (typeof mod.apply === 'function') ok('apply 是函数')
else bad('apply 不是函数')
if (Array.isArray(mod.inject) && mod.inject.includes('slots')) ok('inject 声明了 slots')
else bad('inject 不对', JSON.stringify(mod.inject))

const regs = []
const injected = []
const slotInjectNames = []
const setCalls = []
const getNamespaces = []
const fakeScope = {
  getSnapshot: () => ({ config: { enabled: true, bashTool: true, heart: true } }),
  set: (k, v) => { setCalls.push([k, v]) },
}
const fakeSlots = {
  inject(name, fn) { slotInjectNames.push(name); return fn() },
  register(spec, comp) { regs.push({ name: spec.name, spec, comp }); return () => {} },
}
const fakeCtx = {
  slots: fakeSlots,
  inject(deps, fn) {
    injected.push(deps)
    if (Array.isArray(deps) && deps.includes('configForms')) {
      return fn({
        configForms: {
          get(ns) {
            getNamespaces.push(ns)
            return ns === 'dsh-pipem' ? fakeScope : null
          },
        },
      })
    }
    return undefined
  },
  effect(fn) { return fn() },
  locale: { register() { return () => {} } },
}
let applyErr = null
try { mod.apply(fakeCtx) } catch (e) { applyErr = e }
if (!applyErr) ok('apply 没抛错')
else bad('apply 抛错', String(applyErr.message).slice(0, 140))

const names = regs.map((r) => r.name)
console.log('  注册的 slot:', names.join(', ') || '（无）')
console.log('  ctx.inject 请求:', injected.map((d) => (Array.isArray(d) ? d.join('+') : String(d))).join(' | ') || '（无）')

const want = ['settings.section.icon', 'settings.section', 'main', 'sidebar.panellist']
for (const w of want) {
  if (names.includes(w)) ok('注册了 ' + w)
  else bad('缺 ' + w)
}
// 旧归档入口一个都不能剩下
const forbiddenSlots = [
  'sidebar.right.pane.tab', 'sidebar.right.pane.tab.title',
  'plugins.bundle.config', 'conversation.view',
]
const leftoverSlots = forbiddenSlots.filter((x) => names.includes(x) || slotInjectNames.includes(x))
if (leftoverSlots.length === 0) ok('旧计划入口（右侧栏 / 插件页 / conversation.view）全部没有注册')
else bad('还有旧入口注册', leftoverSlots.join(', '))
const tabsInject = injected.some((d) => Array.isArray(d) && d.includes('sidebarRightTabs'))
if (!tabsInject) ok('不再请求 sidebarRightTabs 服务')
else bad('还在请求 sidebarRightTabs')
if (regs.length === 4) ok('注册了 4 个插槽（设置成对 + 星图 main/panellist）')
else bad('注册数量不对', String(regs.length))

const sec = regs.find((r) => r.name === 'settings.section')
if (sec) {
  const lab = sec.spec.label
  if (typeof lab === 'function' && lab() === '哌甲酯') ok('导航标题是「哌甲酯」')
  else bad('导航标题不对', typeof lab === 'function' ? lab() : String(lab))
  if (sec.spec.order === 60) ok('排序位 order=60')
  else bad('order 不对', String(sec.spec.order))
} else bad('找不到 settings.section 注册')

// 记忆星图：main 的 key 与 sidebar.panellist 的 id 必须逐字相同，否则点图标打不开。
const starMain = regs.find((r) => r.name === 'main')
const starPane = regs.find((r) => r.name === 'sidebar.panellist')
if (starMain && starMain.spec.key === 'dsh-pipem-star') ok('星图主面板 key = dsh-pipem-star')
else bad('星图主面板 key 不对', starMain && starMain.spec.key)
if (starPane && starPane.spec.id === 'dsh-pipem-star' && starMain && starMain.spec.key === starPane.spec.id) ok('星图侧栏图标 id 与主面板 key 逐字相同')
else bad('星图侧栏图标 id 对不上', starPane && starPane.spec.id)
if (starPane && typeof starPane.spec.label === 'function' && starPane.spec.label() === '记忆星图') ok('星图侧栏标签是「记忆星图」')
else bad('星图侧栏标签不对', starPane && typeof starPane.spec.label)
if (!names.some((x) => /^dsh-pipem-plan/.test(x)) && !JSON.stringify(regs).includes('dsh-pipem-plan')) ok('没有重新注册旧计划面板')
else bad('旧计划面板标识又出现')

head('3  configForms 接线：apply 时取到 dsh-pipem 的 scope')
if (getNamespaces.includes('dsh-pipem')) ok('向 configForms.get 请求了 dsh-pipem')
else bad('没请求 dsh-pipem 的配置 scope', getNamespaces.join(','))
const cardProps = sec && typeof sec.spec.inject === 'function' ? sec.spec.inject() : null
if (cardProps && cardProps.scope === fakeScope) ok('设置分区拿到的 scope 就是 configForms 给的那个')
else bad('分区 props.scope 不对', typeof cardProps?.scope)

head('4  设置卡片真渲染（六组 + 原生 input + 折叠按钮）')
function expand(el, before) {
  const texts = []
  const tags = new Set()
  const inputs = []
  let nodes = 0
  const walk = (n, depth) => {
    if (n == null || depth > 40) return
    if (Array.isArray(n)) { n.forEach((x) => walk(x, depth)); return }
    if (typeof n === 'string' || typeof n === 'number') { texts.push(String(n)); return }
    if (typeof n !== 'object') return
    if (typeof n.type === 'function') {
      if (before) before()
      walk(n.type({ ...(n.props || {}), children: n.children }), depth + 1)
      return
    }
    nodes++
    if (typeof n.type === 'string') tags.add(n.type)
    if (n.type === 'input') inputs.push(n.props || {})
    for (const c of n.children || []) walk(c, depth + 1)
  }
  walk(el, 0)
  return { texts, tags, nodes, inputs }
}

if (!sec) {
  bad('没有 settings.section 可渲染')
} else {
  let out = null
  try {
    for (let frame = 1; frame <= 5; frame++) {
      hooks.beginRender()
      out = expand(sec.comp({ scope: fakeScope, ctx: fakeCtx, t: (k) => k }), hooks.beginRender)
      console.log('    帧', frame, '文字数', out.texts.length, '节点', out.nodes)
      if (out.texts.length > 3) break
      await new Promise((r) => setTimeout(r, 5))
    }
  } catch (e) {
    bad('设置卡片渲染抛错', String(e.message).slice(0, 140))
    out = null
  }
  if (out) {
    console.log('  节点数:', out.nodes, '| 标签数:', out.tags.size, '| input 数:', out.inputs.length)
    console.log('  文字:', [...new Set(out.texts)].slice(0, 10).join(' | '))
    if (out.nodes > 40) ok('设置卡片渲染出完整结构（节点 ' + out.nodes + '）')
    else bad('设置卡片结构太小', out.nodes)
    const wantTitles = ['基本', 'Bash', '记账', '心', '压缩', '提醒']
    const shown = wantTitles.filter((k) => out.texts.includes(k))
    console.log('  六个分区标题出现:', shown.length, '/', wantTitles.length, '| 实际:', shown.join(','))
    if (shown.length === wantTitles.length) ok('六组分区都在')
    else bad('有分区没渲染出来', wantTitles.filter((k) => !shown.includes(k)).join(','))
    if (out.tags.has('input')) ok('开关保留原生 input（无障碍 / 键盘可聚焦）')
    else bad('开关丢了原生 input')
    if (out.tags.has('button')) ok('分区标题是可点的按钮（可折叠）')
    else bad('分区标题不是按钮，折不了')
    const checkbox = out.inputs.find((p) => p.type === 'checkbox' && typeof p.onChange === 'function')
    if (checkbox) {
      const before = setCalls.length
      try { checkbox.onChange({ target: { checked: !checkbox.checked } }) } catch (e) { bad('开关 onChange 抛错', String(e.message)) }
      if (setCalls.length === before + 1 && setCalls.at(-1)?.[0] === 'enabled') {
        ok('拨动第一个开关 → scope.set("enabled", ' + JSON.stringify(setCalls.at(-1)[1]) + ')')
      } else bad('开关没有走 scope.set', JSON.stringify(setCalls.slice(-1)[0]))
    } else bad('找不到可交互的 checkbox')
  }
}

head('5  归档入口标识在源码与 package 声明里清空（带坏样本校准）')
// 只盯「归档入口/路由/依赖」的标识符，不把历史说明或草稿归档误算进来
const MARKERS = [
  '计划归档', '归档总览',
  'dsh-pipem-plan', 'dsh-pipem/plan',
  'sidebar.right.pane.tab',
  'planStore.listAll', 'planStore.read', 'compareMaturity', 'toSummary',
]
const scanArchive = (text) => MARKERS.filter((m) => text.includes(m))
const filesToScan = [
  ['lib/client.js', src],
  ['lib/index.js', fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')],
  ['lib/plan-store.js', fs.readFileSync(new URL('../lib/plan-store.js', import.meta.url), 'utf8')],
]
let totalHits = 0
for (const [label, text] of filesToScan) {
  const hits = scanArchive(text)
  totalHits += hits.length
  console.log('  ' + label + ': 扫了 ' + MARKERS.length + ' 个标识，命中 ' + hits.length +
    (hits.length ? ' → ' + hits.join(',') : ''))
}
if (totalHits === 0) ok('三个运行时文件里一个归档入口标识都没有')
else bad('还有归档标识残留', String(totalHits))

// 反向对照：同一把尺子喂一个含旧入口的样本，必须命中；喂干净样本必须 0
const sampleBad = 'slots.register({ name: "sidebar.panellist", label: "计划归档" }); fetch("/dsh-pipem/plans"); planStore.listAll()'
const sampleGood = 'slots.register({ name: "settings.section", label: "哌甲酯" })'
const badHits = scanArchive(sampleBad)
const goodHits = scanArchive(sampleGood)
console.log('  坏样本命中:', badHits.length, '→', badHits.join(','))
console.log('  干净样本命中:', goodHits.length)
if (badHits.length >= 3) ok('坏样本被抓到（' + badHits.length + ' 个命中），尺子有效')
else bad('坏样本没被抓到，扫描形同虚设', String(badHits.length))
if (goodHits.length === 0) ok('干净样本 0 命中（不误报）')
else bad('干净样本被误报', goodHits.join(','))

// package.json：侧栏依赖随面板一起去掉
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const injectList = pkg.dsh?.client?.inject || []
if (!injectList.includes('@deepseek-ai/dsh-client-ui-sidebar-right')) {
  ok('package.json 的 dsh.client.inject 不再依赖 sidebar-right')
} else bad('还声明着 @deepseek-ai/dsh-client-ui-sidebar-right')
if (injectList.includes('@deepseek-ai/dsh-client-ui-settings') && injectList.includes('@deepseek-ai/dsh-client-ui-slots')) {
  ok('设置页需要的前端依赖仍在（ui-settings + ui-slots）')
} else bad('设置页的前端依赖被删过头了', injectList.join(','))

console.log('\n' + (fails === 0 ? '客户端模块 5 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
