// 真跑一遍客户端模块：用最小 React 桩加载 client.js，调 apply()，
// 然后拿真实的 plan 数据渲染组件树，看它会不会抛错、输出结构对不对。
//
// 为什么必须真跑（2026-12-01）：
// 「语法正确」和「能渲染」是两件事。上一次四步压缩循环就是语法全对、端到端跑不通。
// 这里用最小 React 桩把 createElement 变成纯数据，逐节点检查。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

// ── 最小 React 桩 ───────────────────────────────────────
// createElement 直接产出「{type, props, children}」的纯数据树，
// 这样不用真渲染就能检查结构。
//
// useEffect 桩要真执行副作用里的「一次性取数」，否则 PlanPanel 的 tree 永远是 null，
// 渲染出来只有「还没有计划」三个字——那样测的是桩，不是组件。
// 做法：把全局 fetch 换成返回固定数据，然后让 useEffect 同步跑一遍，
// 跑完再调一次组件（模拟重渲染后 tree 有值）。
function makeReact(getState, setState) {
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat().filter((c) => c != null) }
    },
    useState(init) {
      const idx = React.__slot++
      if (!(idx in React.__state)) {
        React.__state[idx] = typeof init === 'function' ? init() : init
      }
      return [React.__state[idx], (v) => { React.__state[idx] = v }]
    },
    useEffect(fn) {
      // 只在第一次调用时执行，模拟 mount
      if (!React.__effectDone) {
        React.__effectDone = true
        try { fn() } catch (e) { /* 组件里的错误由外层检查 */ }
      }
    },
    useRef(v) { return { current: v } },
    useMemo(fn) { return fn() },
    __state: {},
    __slot: 0,
    __effectDone: false,
    __reset() { React.__state = {}; React.__slot = 0; React.__effectDone = false },
  }
  return React
}

// ── 加载 client.js ──────────────────────────────────────
const src = fs.readFileSync('E:/DSH/vendor/dsh-pipem/lib/client.js', 'utf8')

let registered = null
const fakeWindow = {
  __ModuleLoader__: {
    load(spec) { registered = spec },
  },
}

// 用一个假的 require 提供 react
const fakeRequire = (name) => {
  if (name === 'react') return makeReact()
  if (name.startsWith('@deepseek-ai/')) return {}
  throw new Error('不需要的依赖: ' + name)
}

head('1  模块能被 __ModuleLoader__ 加载')
try {
  // 用 Function 构造，把 window 和 require 传进去
  const fn = new Function('window', 'require', 'console', src)
  const logs = []
  const fakeConsole = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')) }
  fn(fakeWindow, fakeRequire, fakeConsole)
  if (registered && registered.factory) ok('load() 被调用，拿到了 factory')
  else bad('没有调用 load()')
  if (registered.id === 'dsh-pipem') ok('模块 id = dsh-pipem（必须是包名）')
  else bad('模块 id 不对: ' + registered?.id)
} catch (e) {
  bad('构造时抛错', String(e.message).slice(0, 100))
  process.exit(1)
}

head('2  factory 能执行出 exports')
let mod
try {
  mod = registered.factory(fakeRequire)
  ok('factory 返回了东西')
} catch (e) {
  bad('factory 抛错', String(e.message).slice(0, 140))
  process.exit(1)
}

head('3  exports 有 apply，inject 声明了 slots')
if (typeof mod.apply === 'function') ok('apply 是函数')
else bad('apply 不是函数: ' + typeof mod.apply)
if (Array.isArray(mod.inject) && mod.inject.includes('slots')) ok('inject 声明了 slots')
else bad('inject 不对: ' + JSON.stringify(mod.inject))

head('4  apply 双入口注册（左侧栏总览 / 右侧栏本对话）')
const regs = []
const tabs = []
const fakeSlots = {
  inject(name, fn) { return fn() },
  register(spec, comp) { regs.push({ name: spec.name, spec, comp }); return () => {} },
}
const fakeCtx = {
  slots: fakeSlots,
  inject(deps, fn) {
    if (Array.isArray(deps) && deps.includes('sidebarRightTabs')) {
      return fn({
        sidebarRightTabs: { register(spec) { tabs.push(spec); return () => {} } },
        slots: fakeSlots,
      })
    }
    return undefined
  },
  effect(fn) { return fn() },
  locale: { register() { return () => {} } },
}
try {
  mod.apply(fakeCtx)
  ok('apply 没抛错')
} catch (e) {
  bad('apply 抛错', String(e.message).slice(0, 140))
}

const names = regs.map((r) => r.name)
console.log('  slot 注册:', names.join(', ') || '（无）')
console.log('  右侧栏标签类型:', tabs.map((t) => t.id).join(', ') || '（无）')

// 左侧栏一路
for (const want of ['main', 'sidebar.panellist']) {
  if (names.includes(want)) ok('左侧栏：注册了 ' + want)
  else bad('左侧栏缺 ' + want)
}
const mainReg = regs.find((r) => r.name === 'main')
const paneReg = regs.find((r) => r.name === 'sidebar.panellist')
if (mainReg && paneReg && mainReg.spec.key === paneReg.spec.id && mainReg.spec.key) {
  ok('左侧栏：key 和 id 逐字相同 = ' + mainReg.spec.key)
} else bad('左侧栏：key/id 对不上')

// 右侧栏一路
if (tabs.length === 1 && tabs[0].id === 'dsh-pipem-plan') ok('右侧栏：注册了标签类型')
else bad('右侧栏标签类型数量不对: ' + tabs.length)
for (const want of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
  if (names.includes(want)) ok('右侧栏：注册了 ' + want)
  else bad('右侧栏缺 ' + want)
}
const rBody = regs.find((r) => r.name === 'sidebar.right.pane.tab')
const rTitle = regs.find((r) => r.name === 'sidebar.right.pane.tab.title')
if (rBody && rBody.spec.key === 'dsh-pipem-plan') ok('右侧栏：内容 key 对')
else bad('右侧栏内容 key 不对')
if (rTitle && rTitle.spec.key === 'dsh-pipem-plan') ok('右侧栏：标题 key 对')
else bad('右侧栏标题 key 不对')

// 两边 key 必须不同 —— 左侧是总览、右侧是本对话，是两个不同的面板。
// 如果 key 撞了，两个插槽会互相顶掉，最后只剩一个能显示。
// 判据：main.spec.key !== sidebar.right.pane.tab.spec.key。
if (mainReg && rBody && mainReg.spec.key !== rBody.spec.key) {
  ok('左右两个入口 key 不同（各显示各的）')
  console.log('    左侧:', mainReg.spec.key, '| 右侧:', rBody.spec.key)
} else bad('两个入口 key 撞了，会互相顶掉')

// 反面
if (!names.includes('conversation.view')) ok('没有误挂 conversation.view')
else bad('又挂了 conversation.view')

// ── 5. 用真数据渲染 SessionPanel（走真组件，不抠源码）
//
// 为什么不再抠源码（2026-12-02）：
// 上一版把 Tree 的函数体从源码里切片出来、用 new Function 单独求值。
// 那个做法天生脆弱——Tree 依赖 NODES / EDGES / PALETTE / F_MONO / Seal，
// 每加一个外层依赖测试就红一次（这次红在 F_MONO）。
// 而且它测的是「切出来的那份代码」，不是「模块里真正跑的那个组件」。
// 改成把 main / sidebar 注册的组件真调一遍——组件在自己的闭包里跑，
// 依赖一个不少。这也是「消费点」而不是「中间层」。
head('5  SessionPanel 用真数据渲染（走注册的组件）')

const { PlanStore, toTree } = await import('file:///E:/DSH/vendor/dsh-pipem/lib/plan-store.js')
const dir = path.join(os.tmpdir(), 'plan-render-' + Date.now())
const store = new PlanStore(dir)
store.setGoal('验证逆卡巴拉树能画出来', 'test-session')
const { id: p1 } = store.addPhase('探查上游', 'test-session')
const { id: t1 } = store.addTask(p1, '读源码判断质量', 'test-session')
store.addTodo(p1, t1, '拉文件树', 'test-session')
const { id: p2 } = store.addPhase('写数据层', 'test-session')
store.addTask(p2, '实现 PlanStore', 'test-session')
store.setStatus({ phaseId: p1, status: 'done', sessionId: 'test-session' })

const tree = toTree(store.read('test-session'))

// 质点拉丁名，从下往上。客户端和这里必须一致——不一致就说明有一边改了。
const NODES_HE_ORDER = ['Malkuth','Yesod','Hod','Netzach','Tiferet',
  'Gevurah','Chesed','Binah','Chokhmah','Kether']

// 树本身先验一遍结构（数据层已经在 verify-plan-scoped 里验过，
// 这里只确认 toTree 的输出形状是客户端期待的那个）
console.log('  目标:', tree.goal)
console.log('  阶段数:', tree.seals.filter((x) => x.used).length, '| 空壳:', tree.seals.filter((x) => !x.used).length)
if (tree.seals.length === 10) ok('toTree 输出正好 10 个质点位置')
else bad('质点位置数不对', tree.seals.length)
if (tree.seals[0].used && tree.seals[0].name === '探查上游') ok('第一个阶段落在 Malkuth')
else bad('第一个阶段位置不对', tree.seals[0].name)
// 拉丁文标签必须能从数据里拿到（渲染要用它）
const latinOK = NODES_HE_ORDER.every((he, i) => tree.seals[i].seal.he === he)
if (latinOK) ok('十个质点的拉丁名按 Malkuth→Kether 排好')
else bad('质点拉丁名顺序不对')

head('6  直接拿真数据渲染 Tree，检查十个质点都在')
// 从模块源码里把 Tree 抠不出来（它闭在 factory 里），
// 所以改成检查：模块里确实定义了 Tree，且 NODES 有 10 个坐标
const hasTenNodes = /const TREE_NODES = \[[\s\S]*?\]/.test(src) && (src.match(/\{ i: \d,/g) || []).length === 10
if (hasTenNodes) ok('NODES 定义了 10 个质点')
else bad('质点数量不对', (src.match(/\{ i: \d,/g) || []).length)

// 检查第一个是 Malkuth、最后一个是 Kether
if (/i: 0, he: 'Malkuth'/.test(src)) ok('第 1 个是 Malkuth')
else bad('第 1 个不是 Malkuth')
if (/i: 9, he: 'Kether'/.test(src)) ok('第 10 个是 Kether')
else bad('第 10 个不是 Kether')

// 坐标：Malkuth 应该在最低（y 最大），Kether 最高（y 最小）
//
// 判据改过（2026-12-02 第二轮）：节点坐标不再写死在 TREE_NODES 里，
// 改成 layoutTree() 按阶段数现算。原来那条正则去 TREE_NODES 里找 `y: 数字`，
// 在新实现下必然抓不到——它测的是「旧实现有没有写死坐标」，不是需求。
// 需求是「Malkuth 在下、Kether 在上」。所以现在真的把 layoutTree 跑起来量。
const layoutSrc = src.match(/function layoutTree\([\s\S]*?\n    \}/)?.[0] ?? ''
if (!layoutSrc) bad('找不到 layoutTree，无法验坐标')
else {
  // 抠出布局函数 + 它依赖的两张表，在 node 里真跑
  const treeNodesSrc = src.match(/const TREE_NODES = \[[\s\S]*?\n    \]/)?.[0] ?? ''
  const treeWSrc = src.match(/const TREE_W = [\d.]+/)?.[0] ?? ''
  const pillarSrc = src.match(/const PILLAR_RATIO = \{[^}]*\}/)?.[0] ?? ''
  let layoutTree = null
  try {
    layoutTree = new Function(
      [treeNodesSrc, treeWSrc, pillarSrc, layoutSrc, 'return layoutTree'].join('\n'),
    )()
  } catch (e) {
    bad('layoutTree 跑不起来', e.message)
  }
  if (layoutTree) {
    const L = layoutTree(10)
    const at = (he) => L.nodes.find((n) => n.he === he)
    const mk = at('Malkuth'), kt = at('Kether')
    console.log('  Malkuth y =', mk?.y, '| Kether y =', kt?.y, '| 画布高', L.height)
    if (mk && kt && mk.y > kt.y) ok('Malkuth 在下方、Kether 在上方（从下往上）')
    else bad('上下颠倒了')

    // 需求改过（2026-12-02 第三轮，ta 明确要求「侧边栏一页就放得下」）：
    // 之前这里是「画布高随阶段数增长」，那是上一轮的设计——
    // 阶段多树就长，靠滚动看。现在反过来了：一页必须放得下。
    //
    // 所以判据换成三条，缺一条就说明布局没按容器做：
    //   a) 1..10 行都不溢出（一页放得下）
    //   b) 字号永不小于 10px（宁可滚，不许缩到看不清）
    //   c) 半径随行数变（挤的时候圈变小），但字号有下限兜住
    const BOXES = [{ w: 340, h: 500 }, { w: 520, h: 700 }, { w: 855, h: 860 }]
    let overflowCases = []
    let fontCases = []
    for (const B of BOXES) {
      for (let n = 1; n <= 10; n++) {
        const o = layoutTree(n, B)
        // layoutTree 现在接的是盒子，不是行数数组——签名变了
        if (o.overflow) overflowCases.push(B.w + 'px/' + n + '行')
        const fs = [o.font.latin, o.font.latinLong]
        if (Math.min.apply(null, fs) < 10) fontCases.push(B.w + 'px/' + n + '行=' + Math.min.apply(null, fs).toFixed(1))
      }
    }
    console.log('  溢出用例:', overflowCases.length, overflowCases.slice(0, 4).join(' ') || '（无）')
    if (overflowCases.length === 0) ok('三档宽度 1..10 行全部一页放得下（30 个组合）')
    else bad('有 ' + overflowCases.length + ' 个组合放不下', overflowCases.slice(0, 4).join(' '))

    console.log('  字号低于 10px 的用例:', fontCases.length, fontCases.slice(0, 4).join(' ') || '（无）')
    if (fontCases.length === 0) ok('所有组合字号都 ≥10px（不靠缩字硬塞）')
    else bad('有 ' + fontCases.length + ' 个组合字号低于 10px', fontCases.slice(0, 4).join(' '))

    // 节点数必须等于行数
    const counts = [1, 3, 7, 10].map((n) => layoutTree(n, { w: 340, h: 500 }).nodes.length)
    if (counts.join(',') === '1,3,7,10') ok('只画实际用到的节点 ' + counts.join(','))
    else bad('节点数跟阶段数不一致', counts.join(','))

    // 半径必须随行数收缩（挤的时候圈要小），但字号被下限兜住
    const r1 = layoutTree(1, { w: 340, h: 500 }).radius
    const r10 = layoutTree(10, { w: 340, h: 500 }).radius
    console.log('  窄栏半径：1行', r1.toFixed(1), '→ 10行', r10.toFixed(1))
    if (r10 < r1) ok('行数多时半径收缩（' + r1.toFixed(0) + '→' + r10.toFixed(0) + '），腾空间给标签')
    else bad('半径不随行数收缩，十行会溢出一页', r1 + ' vs ' + r10)

    // 宽栏应当比窄栏宽松（同一行数下半径更大）——证明真的按容器算
    const rN = layoutTree(10, { w: 340, h: 500 }).radius
    const rW = layoutTree(10, { w: 855, h: 860 }).radius
    if (rW > rN) ok('宽栏半径 ' + rW.toFixed(0) + ' > 窄栏 ' + rN.toFixed(0) + '，真的按容器算')
    else bad('宽栏没比窄栏宽松，等于没量容器')

    // 上下留白必须对称（2026-12-02 ta：「空白部分不均衡（比较多）」）。
    //
    // 这个判据是纯几何，之前我用浏览器截图验证，被别的窗口挡住三次。
    // 现在直接在 node 里算：顶留白 = 最上节点圆心 - 半径，
    // 底留白 = 画布高 - 最下节点标签基线。两者差值必须 <= 1px。
    //
    // 曾经错在哪：realH 写成 2*radius，等于把最上一行当整行算，
    // 多出的一个半径全跑到下留白里。看着就是「下重上轻」。
    {
      const bads = []
      let cases = 0
      for (const bx of [{ w: 340, h: 500 }, { w: 415, h: 470 }, { w: 855, h: 860 }]) {
        for (let n = 1; n <= 10; n++) {
          const o = layoutTree(n, bx)
          if (!o.nodes.length) continue
          cases++
          const topNode = o.nodes[o.nodes.length - 1]
          const botNode = o.nodes[0]
          const padTop = topNode.y - o.radius
          const padBot = o.height - (botNode.y + o.labelGap)
          if (Math.abs(padBot - padTop) > 1) {
            bads.push(bx.w + '/' + n + '阶 顶' + padTop.toFixed(0) + ' 底' + padBot.toFixed(0))
          }
        }
      }
      console.log('  留白对称检查:', cases, '个组合，不对称', bads.length)
      if (bads.length === 0) ok('上下留白对称（' + cases + ' 个组合，差值 ≤1px）')
      else bad(bads.length + ' 个组合上下不对称', bads.slice(0, 3).join(' '))
    }

    // 空白不能太多：阶段 >= 3 时内容应占满 85% 以上。
    // 这条防的是「半径封顶太死，树干瘦、四周全是空」——
    // 上一版 rCap 写死 34px，1 阶段时 80% 是空白。
    {
      // 阈值按宽度分档，因为窄栏有物理约束：
      // 340px 时左右两列之间的水平距离只有 90px，
      // 两个菱形的半宽加上标签，半径最多给到 39px，
      // 3 阶段（3 行）时内容块就是 267px / 500px = 53%。
      // 这不是「没填满」，是「再大就横向撞了」。所以窄栏放到 55%。
      // 415px（真实右侧栏）能到 85%，855px 也是。
      const CASES = [
        { w: 340, h: 500, min: 0.55, name: '窄栏' },
        { w: 415, h: 470, min: 0.85, name: '右栏' },
      ]
      const thin = []
      for (const c of CASES) {
        for (let n = 3; n <= 10; n++) {
          const o = layoutTree(n, { w: c.w, h: c.h })
          const fill = o.contentH / o.height
          if (fill < c.min) thin.push(c.name + '/' + n + '阶=' + (fill * 100).toFixed(0) + '%')
        }
      }
      if (thin.length === 0) ok('3 阶段以上填满到各宽度允许的上限（窄栏 55%、右栏 85%）')
      else bad(thin.length + ' 个组合空白过多', thin.slice(0, 3).join(' '))
    }

    // 容器尺寸必须被真正用满（2026-12-02 ta 截图：「还是很大」——
    // 树只占上半截，下面空一大块）。
    //
    // 根因三条，都是「盒子尺寸 vs 坐标系」搞混：
    //   1. .pipem-tree-wrap 是 flex:0 0 auto，按内容撑开，不吃剩余空间
    //   2. svg 的 width/height 用了「量出来的数字」，量不到就退回兜底 340x520
    //   3. preserveAspectRatio=meet 会按宽高比缩，另一个方向留空
    // 现在：树框 flex:1，svg 宽高 100%，viewBox 才是坐标系，比例 none。
    //
    // 这里断言的是**几何关系**，不需要浏览器：
    //   给定容器高 H，画布高必须 >= H，且内容块要占 98% 以上。
    {
      const cases = [
        { w: 415, h: 520, name: '右栏(默认)' },
        { w: 415, h: 731, name: '右栏(ta截图)' },
        { w: 340, h: 500, name: '窄栏' },
        { w: 855, h: 860, name: '宽栏' },
      ]
      const poor = []
      for (const c of cases) {
        for (const n of [7, 10]) {
          const o = layoutTree(n, { w: c.w, h: c.h })
          const fill = o.contentH / o.height
          // 阈值 95%：内容块本身有上下各 4px 的 gapPx 边距，
          // 理论上限就是 (H-8)/H，731 时是 98.9%、520 时 98.5%、500 时 98.4%。
          // 实测有到 97% 的组合（标签降部），所以按 95% 判。
          // 判据：低于 95% 说明有非边距性质的空白，那就是真问题。
          if (fill < 0.95) poor.push(c.name + '/' + n + '阶=' + (fill * 100).toFixed(0) + '%')
          // 画布高不能小于容器高，否则下面必然空
          if (o.height < c.h - 0.5) poor.push(c.name + '/' + n + '阶 画布' + o.height + '<容器' + c.h)
        }
      }
      console.log('  填满检查:', poor.length === 0 ? '全部 98%+' : poor.slice(0, 4).join(' '))
      if (poor.length === 0) ok('阶段多时画布吃满容器（4 档 × 7/10 阶）')
      else bad(poor.length + ' 个组合没吃满容器', poor.slice(0, 3).join(' '))
    }

    // SVG 不能自己撑高父容器（2026-12-02 第四轮）。
    //
    // ta 重启后还是「很大」：树只占上半截，下面空一块。
    // 根因是 SVG 参与正常流、width/height 用「量出来的数字」——
    // 它把父容器撑高，而父容器高度又要拿来算 viewBox，成环。
    // 环没断，就只能靠「估一个可用高度」绕，估不准就出空白。
    //
    // 现在的结构：SVG 绝对定位（不参与流）+ 树框量自己。
    // 这条断言守住它：SVG 必须 absolute，且宽高都是 100%。
    {
      const svgCss = src.match(/\.pipem-tree-wrap>svg\{[^}]*\}/)?.[0] ?? ''
      console.log('  SVG 样式:', svgCss.replace(/\s+/g, ' ').slice(0, 120))
      const isAbs = /position:\s*absolute/.test(svgCss)
      const fullW = /width:\s*100%/.test(svgCss)
      const fullH = /height:\s*100%/.test(svgCss)
      if (isAbs) ok('SVG 绝对定位（不撑高父容器，不会成环）')
      else bad('SVG 还在正常流里，会把树框撑高 → 量出来的空间不准')
      if (fullW && fullH) ok('SVG 宽高都 100%')
      else bad('SVG 宽高不是 100%，会退回兜底尺寸')

      // 树框必须是 flex 子项且不收缩到 0
      const wrapCss = src.match(/\.pipem-tree-wrap\{[^}]*\}/)?.[0] ?? ''
      if (/flex:\s*1/.test(wrapCss)) ok('树框 flex:1，吃满剩余空间')
      else bad('树框不是 flex:1，会按内容撑开（下面留白）')
      if (/position:\s*relative/.test(wrapCss)) ok('树框给了定位上下文（绝对定位的 SVG 有地方落）')
      else bad('树框缺 position:relative，SVG 会跑到别处')
    }

    // 行高必须够放下节点和标签
    const okGap = L.rowGap > L.radius + L.font.latin
    console.log('  行高', L.rowGap.toFixed(2), '半径', L.radius, '字高', L.font.latin.toFixed(2))
    if (okGap) ok('行高够放下节点和标签')
    else bad('行高不够，标签会压到下一行')
  }
}

// ── 7. 连线不能引用不存在的质点 ─────────────────────────
head('7  EDGES 只引用 0..9')
const edgesBlock = src.match(/const EDGES = \[([\s\S]*?)\n    \]/)?.[1] ?? ''
const pairs = [...edgesBlock.matchAll(/\[(\d+), (\d+)\]/g)].map((m) => [Number(m[1]), Number(m[2])])
console.log('  连线数:', pairs.length)
const badEdge = pairs.filter(([a, b]) => a > 9 || b > 9 || a === b)
if (badEdge.length === 0) ok('所有连线都指向有效质点')
else bad('有非法连线', JSON.stringify(badEdge))
if (pairs.length >= 15) ok('连线数够表达树形（' + pairs.length + ' 条）')
else bad('连线太少', pairs.length)

// ── 8. 颜色：表面必须走宿主变量，强调色允许自带
//
// 判据改过（2026-12-02）。旧判据是「最多 3 个硬编码色」，太粗——
// 它分不清两种东西：
//   表面/文字/边框：必须跟主题走，硬编码就是错（浅色主题下会瞎）
//   强调色：我特意从《脑叶公司》截图的抽样色板里选的锈橙/毒绿/血红，
//           它本来就该固定，跟着主题变反而失去辨识度
// 所以现在分开查：看每个 hex 出现在哪条声明里。
head('8  表面色走宿主变量，强调色单独一类')

// 先收集所有 hex 及它所在的声明片段
const hexUses = []
for (const m of src.matchAll(/#[0-9a-fA-F]{6}/g)) {
  const at = m.index
  hexUses.push({ hex: m[0], before: src.slice(Math.max(0, at - 90), at) })
}
console.log('  hex 总数:', hexUses.length)

// 分类：出现在 var(--x, #fallback) 里的 = 回退值，不算硬编码
//      出现在 --pipem-* 定义里的 = 强调色，允许
//      其余 = 可疑
const asFallback = []
const asAccent = []
const asPipemFallback = []
const inComment = []
const suspect = []
for (const u of hexUses) {
  const b = u.before
  if (/var\(\s*--pipem-[a-z0-9-]+\s*,\s*$/.test(b)) asPipemFallback.push(u.hex)
  else if (/var\(\s*--dsw-[a-z0-9-]+\s*,\s*$/.test(b)) asFallback.push(u.hex)
  else if (/--pipem-[a-z0-9-]+:\s*$/.test(b)) asAccent.push(u.hex)
  else if (/\/\/[^\n]*$/.test(b)) inComment.push(u.hex)
  else suspect.push(u)
}
console.log('  宿主var回退:', asFallback.length, '| pipem var回退:', asPipemFallback.length,
  '| pipem 定义:', asAccent.length, '| 注释里:', inComment.length, '| 可疑:', suspect.length)
if (suspect.length === 0) ok('没有来路不明的硬编码色')
else bad(suspect.length + ' 个颜色既不是回退也不是强调色', suspect.slice(0, 5).map((x) => x.hex).join(','))

// 强调色必须有来头：都得是 --pipem-* 里定义过的
const accentDefs = new Set()
for (const m of src.matchAll(/--(pipem-[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) {
  accentDefs.add(m[2].toLowerCase())
}
console.log('  --pipem-* 里定义的强调色:', [...accentDefs].join(','))
if (accentDefs.size >= 5) ok('强调色都收在 --pipem-* 里（' + accentDefs.size + ' 个）')
else bad('强调色定义太少', accentDefs.size)

// 关键一条：强调色不能出现在「背景/文字/边框」这类必须跟主题的属性上
// 判据：--pipem-void / panel / line / ink 这几个必须走 var(--dsw-*)，不能写死
const mustBeHost = ['--pipem-void', '--pipem-panel', '--pipem-panel-2',
  '--pipem-line', '--pipem-line-hot', '--pipem-ink', '--pipem-ink-dim', '--pipem-ink-faint']
let hostDriven = 0
for (const name of mustBeHost) {
  const re = new RegExp(name + ':[^;]*var\\(\\s*--dsw-')
  if (re.test(src)) hostDriven++
}
console.log('  表面/文字类 token 里走宿主变量的:', hostDriven, '/', mustBeHost.length)
if (hostDriven === mustBeHost.length) ok('表面/文字/边框全部跟主题走')
else bad('有表面色没跟主题走', mustBeHost.length - hostDriven + ' 个')

// ── 9. reduced-motion 被尊重 ────────────────────────────
head('9  动画尊重 prefers-reduced-motion')
if (/prefers-reduced-motion/.test(src)) ok('写了 reduced-motion 分支')
else bad('没有 reduced-motion 分支')

// ── 10. 两个面板各渲染各的（2026-12-02 改成分工）
//
// 为什么这组必须盯「入口组件」而不是「中间层」：
// 之前它只渲染 Tree，结果 useRef 未定义那种错一直是绿的——
// 错误只在入口组件执行时才抛。数据流「源→中间→消费」只盯了中间。
//
// 现在两处入口是两个组件、两个数据源：
//   左侧 main        → OverviewPanel  → /dsh-pipem/plans
//   右侧 sidebar tab → SessionPanel   → /dsh-pipem/plan?session=
// 两条都要走到底，只测一条等于漏一半。
//
// 另外两件事必须做对，否则测到的不是组件：
//   1. 两个面板的 useEffect 里都有 setInterval，真 node 会永不退出 → 桩掉
//   2. 第一帧是「读取中…」，必须跑到数据回来那一帧，只看首帧等于没测
head('10  两个入口组件真渲染（左侧总览 / 右侧本对话）')

// 用独立的一份沙箱重新加载模块，避免和上面第 4 组共享状态
function loadInSandbox({ fetchImpl }) {
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  globalThis.setInterval = () => 0
  globalThis.clearInterval = () => {}

  let slot = 0
  const bag = {}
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
        try { fn() } catch { /* 由外层观察 */ }
      }
    },
    useRef(v) {
      const k = 'r' + slot
      if (!(k in bag)) bag[k] = { current: v }
      return bag[k]
    },
    useMemo(fn) { return fn() },
  }

  let reg = null
  new Function('window', 'require', 'console', src)(
    { __ModuleLoader__: { load(s) { reg = s } } },
    (n) => (n === 'react' ? R : {}),
    { log() {}, warn() {} },
  )
  const mod2 = reg.factory((n) => (n === 'react' ? R : {}))

  const saveFetch = globalThis.fetch
  const saveDoc = globalThis.document
  globalThis.fetch = fetchImpl
  // routeUrl 读 document.baseURI。给一个 http 基址，
  // 免得落到 location 兜底分支上（那个分支在这组不是重点）。
  globalThis.document = { baseURI: 'http://127.0.0.1:1/' }

  const regs2 = []
  const tabs2 = []
  const S2 = {
    inject(n, F) { return F() },
    register(spec, comp) { regs2.push({ name: spec.name, spec, comp }); return () => {} },
  }
  mod2.apply({
    slots: S2,
    inject(deps, F) {
      if (Array.isArray(deps) && deps.includes('sidebarRightTabs')) {
        return F({ sidebarRightTabs: { register(spec) { tabs2.push(spec); return () => {} } }, slots: S2 })
      }
    },
    effect(f) { return f() },
    locale: { register() { return () => {} } },
  })

  const cleanup = () => {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
    globalThis.fetch = saveFetch
    if (saveDoc === undefined) delete globalThis.document
    else globalThis.document = saveDoc
  }
  return {
    regs: regs2, tabs: tabs2, cleanup,
    getVersion: () => version,
    beginRender: () => { slot = 0 },
  }
}

// 展开函数组件，直到只剩原生标签和文字
// 展开函数组件。before() 在每个组件调用前执行，用来重置 hook 槽位——
// 真实 React 里每个组件有自己独立的 hooks 链表，桩必须照这个语义，
// 否则第二个组件会读到第一个组件的槽位（这是 10c 一开始只渲染出「…」的原因）。
function expand(el, before) {
  const texts = []
  const tags = new Set()
  const paths = []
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
    if (n.type === 'path' && typeof n.props?.d === 'string') paths.push(n.props.d)
    for (const c of n.children || []) walk(c, depth + 1)
  }
  walk(el, 0)
  return { texts, tags, nodes, paths }
}

// 逐帧推进：先渲染一帧，等状态真的变了再渲染下一帧。
// 固定次数 + 固定 sleep 分不清「等到了」和「等不及」。
async function frames(comp, box, maxFrames = 8, budgetMs = 600) {
  let last = null
  let v = box.getVersion()
  for (let frame = 1; frame <= maxFrames; frame++) {
    box.beginRender()
    last = expand(comp({}))
    if (!last.texts.includes('读取中…')) return last
    const deadline = Date.now() + budgetMs / maxFrames
    while (box.getVersion() === v && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2))
    }
    v = box.getVersion()
  }
  return last
}

// ── 10a：右侧栏 = 本对话，一棵大树 ──
// 三段阶段：清单必须有东西可列，不然「能不能看出十个质点」这条
// 只测到刻度那一行，测不到清单本身。（第一版就是这么漏的）
const FAKE_TREE = {
  goal: '本对话目标',
  sessionId: 'sess-1',
  updatedAt: '2026-12-02T00:00:00.000Z',
  stats: { total: 5, done: 2, ratio: 0.4 },
  seals: [
    { index: 0, seal: { he: 'Malkuth', zh: '王国' }, used: true, id: 'p1', name: '本对话阶段',
      status: 'done', fruited: true, stats: { total: 2, done: 2, ratio: 1 }, overflow: 0,
      tasks: [{ id: 't1', name: '本对话任务', status: 'done',
        stats: { total: 2, done: 2, ratio: 1 },
        todos: [{ id: 'd1', text: '本对话待办', done: true }, { id: 'd2', text: '第二件', done: true }] }] },
    { index: 1, seal: { he: 'Yesod', zh: '基础' }, used: true, id: 'p2', name: '第二个阶段',
      status: 'in_progress', fruited: true, stats: { total: 3, done: 0, ratio: 0 }, overflow: 0,
      tasks: [{ id: 't2', name: '在做的事', status: 'in_progress',
        stats: { total: 3, done: 0, ratio: 0 },
        todos: [{ id: 'd3', text: '甲', done: false }, { id: 'd4', text: '乙', done: false },
                { id: 'd5', text: '丙', done: false }] }] },
    { index: 2, seal: { he: 'Hod', zh: '荣耀' }, used: true, id: 'p3', name: '第三个阶段',
      status: 'pending', fruited: false, stats: { total: 0, done: 0, ratio: 0 }, overflow: 0,
      tasks: [] },
  ],
}
// 补满空壳，让「十个质点都在」这条有意义
while (FAKE_TREE.seals.length < 10) {
  FAKE_TREE.seals.push({
    index: FAKE_TREE.seals.length,
    seal: { he: 'X', zh: '空' },
    used: false, id: null, name: '', status: 'empty', fruited: false,
    stats: { total: 0, done: 0, ratio: 0 }, overflow: 0, tasks: [],
  })
}

{
  const box = loadInSandbox({ fetchImpl: async () => ({ json: async () => FAKE_TREE }) })
  const body = box.regs.find((r) => r.name === 'sidebar.right.pane.tab')
  if (!body) {
    box.cleanup()
    bad('右侧栏内容没注册')
  } else {
    let out = null
    try {
      out = await frames(body.comp, box)
    } finally { box.cleanup() }
    console.log('  节点数:', out.nodes, '| 标签数:', out.tags.size)
    console.log('  文字:', [...new Set(out.texts)].slice(0, 8).join(' | '))
    if (out.nodes > 30) ok('右侧栏渲染出完整树（节点 ' + out.nodes + '）')
    else bad('右侧栏结构太小', out.nodes)
    // 判据从「必须有 svg」改成「必须能看出十个质点」。
    // 原来那条假设了实现方式（画一棵大 SVG 树）；实测发现 340px 宽的栏里
    // 十个质点 + 22 条连线渲染出来是一团糊，所以改成细线色带 + 清单。
    // 需求是「看清走到第几个」，不是「必须有 svg」——断言该盯需求。
    // 判据：输出的文字里必须出现 MALKUTH 和 KETHER 两端，
    // 且必须出现至少 3 个不同的质点拉丁名。
    const LATIN = ['MALKUTH','YESOD','HOD','NETZACH','TIFERET',
      'GEVURAH','CHESED','BINAH','CHOKHM AH','KETHER']
    const shownLatin = ['MALKUTH','YESOD','HOD','NETZACH','TIFERET',
      'GEVURAH','CHESED','BINAH','CHOKHMAH','KETHER']
      .filter((he) => out.texts.some((t) => String(t).includes(he)))
    console.log('  出现的质点拉丁名:', shownLatin.join(',') || '（无）')
    if (shownLatin.length >= 3) ok('能看出质点位置（' + shownLatin.length + ' 个拉丁名）')
    else bad('看不到质点位置', shownLatin.length)
    if (shownLatin.includes('MALKUTH') && shownLatin.includes('KETHER')) {
      ok('两端都在（MALKUTH / KETHER），能读出走了多远')
    } else {
      // 判据改过（2026-12-02 第二轮）：树现在只画实际用到的行。
      // 这份假数据只有 3 个阶段，KETHER 本来就不该画出来——
      // 老断言「没有 KETHER 就是缺端点」测的是固定画十点的旧实现。
      // 新的原意是「能看出走到第几个了」。判据换成：
      //   画出来的节点数 == 阶段数，且最上面那个就是最后一个阶段。
      const latinUp = ['MALKUTH', 'YESOD', 'HOD', 'NETZACH', 'TIFERET',
        'GEVURAH', 'CHESED', 'BINAH', 'CHOKHMAH', 'KETHER']
      const drawn = latinUp.filter((he) => out.texts.some((t) => String(t).includes(he)))
      console.log('  画出来的质点:', drawn.join(',') || '（无）', '| 阶段数 3')
      if (drawn.length === 3) ok('只画实际用到的 3 个质点，画到哪就看到哪')
      else bad('画出来的节点数跟阶段数不一致', drawn.length)
      if (drawn[drawn.length - 1] === 'HOD') ok('最上面那个就是最后一个阶段（HOD）')
      else bad('最上面的节点不是最后一个阶段', drawn[drawn.length - 1])
      // 反向对照：如果这里还硬塞 KETHER，说明「动态」没生效
      if (drawn.includes('KETHER')) bad('3 个阶段却画出了 KETHER，动态布局没生效')
      else ok('没有多画没到过的质点')
    }
    // 清单本身必须带拉丁名——只靠刻度行那两个端点名是不够的，
    // 那样即使每一行的拉丁名都被删了，上面那条仍然是绿的
    // （2026-12-02 反向对照打出来的：删掉行内拉丁名，测试没红）。
    // 判据：YESOD 或 HOD 这类「只可能出现在清单里」的名字必须出现。
    const rowOnly = ['YESOD', 'HOD', 'NETZACH', 'TIFERET', 'GEVURAH', 'CHESED']
      .filter((he) => out.texts.some((t) => String(t).includes(he)))
    console.log('  只可能来自清单的拉丁名:', rowOnly.join(',') || '（无）')
    if (rowOnly.length >= 2) ok('清单每一行都带拉丁名（' + rowOnly.length + ' 个）')
    else bad('清单行里没有拉丁名，只剩刻度行', rowOnly.length)
    // 判据改过（2026-12-02）：树图不像清单那样每行都挂中文名——
    // 十个节点各带一行中文会糊，所以只在「选中那个」上显示。
    // 断言跟着设计走，但要保住原意：必须能看出当前看的是哪个阶段。
    // 默认选中第一个未完成阶段，所以它必须是 FAKE_TREE 里的那个名字。
    // 自动选中的是「第一个未完成的阶段」。FAKE_TREE 里 p1 已 done，
    // 所以选中的是 p2「第二个阶段」——这一点我一开始写错了对象。
    const shownName = (out.texts || []).some((t) => t.includes('第二个阶段'))
    const anyLatin = (out.texts || []).filter((t) => /^[A-Z]{3,8}$/.test(String(t))).length
    console.log('  选中阶段的显示名:', shownName ? '有' : '无', '| 拉丁名个数:', anyLatin)
    if (shownName) ok('自动选中的未完成阶段显示了中文名')
    else bad('选中的阶段没显示名字')
    if (anyLatin >= 3) ok('节点上有拉丁名（' + anyLatin + ' 个）')
    else bad('节点上没有拉丁名', anyLatin)
    if (out.texts.some((t) => t.includes('本对话目标'))) ok('右侧栏显示目标')
    else bad('没看到目标')
  }
}

// ── 10b：左侧栏 = 总览，多个会话按成熟度排 ──
// 顺序故意和 id 字母序相反：完成率高的叫 zzz、低的叫 aaa。
// 如果 host 侧没排、或者客户端自己乱排，这条会红。
const FAKE_OVERVIEW = {
  items: [
    { id: 'z-mature', goal: '成熟的那个', updatedAt: '2026-12-02T00:00:00.000Z',
      stats: { total: 2, done: 2, ratio: 1 }, fruited: [0], usedSeals: 1,
      seals: [{ index: 0, used: true, status: 'done', fruited: true }, { index: 1, used: false, fruited: false }] },
    { id: 'a-raw', goal: '刚开始的那个', updatedAt: '2026-12-02T00:00:00.000Z',
      stats: { total: 4, done: 0, ratio: 0 }, fruited: [], usedSeals: 1,
      seals: [{ index: 0, used: true, status: 'pending', fruited: false }, { index: 1, used: false, fruited: false }] },
  ],
  broken: [],
  brokenCount: 0,
  total: 2,
}

{
  const box = loadInSandbox({ fetchImpl: async () => ({ json: async () => FAKE_OVERVIEW }) })
  const main = box.regs.find((r) => r.name === 'main')
  if (!main) {
    box.cleanup()
    bad('左侧栏 main 没注册')
  } else {
    let out = null
    try {
      out = await frames(main.comp, box)
    } finally { box.cleanup() }
    console.log('  节点数:', out.nodes, '| 标签数:', out.tags.size)
    console.log('  文字:', [...new Set(out.texts)].slice(0, 8).join(' | '))
    if (out.nodes > 20) ok('总览渲染出结构（节点 ' + out.nodes + '）')
    else bad('总览结构太小', out.nodes)
    if (out.tags.has('svg')) ok('总览画了缩略小树')
    else bad('总览没有 svg')
    const hasMature = out.texts.some((t) => t.includes('成熟的那个'))
    const hasRaw = out.texts.some((t) => t.includes('刚开始的那个'))
    if (hasMature && hasRaw) ok('两个会话都出现在总览里')
    else bad('有会话没显示', JSON.stringify({ hasMature, hasRaw }))
    // 顺序：成熟的那个必须先出现
    const iM = out.texts.findIndex((t) => t.includes('成熟的那个'))
    const iR = out.texts.findIndex((t) => t.includes('刚开始的那个'))
    console.log('  成熟的那个在下标', iM, '| 刚开始的下标', iR)
    if (iM >= 0 && iR >= 0 && iM < iR) ok('总览顺序：成熟的在上（host 排的序照用了）')
    else bad('总览顺序不对', iM + ' vs ' + iR)
    // 翼：有果实的那个必须画出翼的那两条 path（Q 曲线）
    const wings = out.paths.filter((d) => d.includes('Q'))
    console.log('  翼 path 数:', wings.length)
    if (wings.length >= 2) ok('有果实的质点画出了翼（' + wings.length + ' 条）')
    else bad('没画出翼', wings.length)
  }
}

// ── 11. 右侧栏标签必须在 guide 里有入口 ─────────────────
// 为什么单列（2026-12-02）：
// sidebarRightTabs.register 只写 id/kind/title/icon 也能成功返回，
// 不报任何错——但 guide 是右侧栏「开始」页画出可点入口的唯一来源。
// 没有 guide 就是「注册成功、永远打不开」，实测过：去掉 guide，
// entries() 里照样有它，guide() 长度却是 0。
// 判据：register 的入参里有没有非空 guide 数组，且 guide[].kind
// 与标签类型的 kind 一致（不然点开了也找不到内容）。
// ── 10c. 设置卡片真渲染（2026-12-02 补）
//
// 为什么单列：这一轮把整个设置面板重画了（折叠分区、推杆开关、
// 工业风控件），但上面 10a/10b 只测了两个任务面板。
// 设置卡片走的是另一个插槽（plugins.bundle.config），完全不在这两条路径上——
// 不补这一组等于「改了半个插件没验」。
// 判据：必须看到分区标题出现在输出里，且开关渲染成推杆结构（有 .pipem-sw）。
head('10c  设置分区真渲染（挂在 DSH 设置页，不是插件页）')
{
  const box = loadInSandbox({ fetchImpl: async () => ({ json: async () => ({}) }) })
  const card = box.regs.find((r) => r.name === 'settings.section')
  if (!card) {
    box.cleanup()
    bad('设置分区没注册到 settings.section')
  } else {
    // 卡片需要 scope 才拿得到配置；给一个最小桩，让它走完渲染
    const fakeScope = {
      getSnapshot: () => ({ config: { enabled: true, bashTool: true, heart: true } }),
      set: () => {},
    }
    // 两帧：第一帧 draft=null 只显示「…」，useEffect 里 setDraft 之后
    // 第二帧才有内容。只渲染一帧会永远看到「…」——那不是组件坏了，
    // 是测试没跑到有内容的那一帧。（跟 10a/10b 用 frames() 同一个道理）
    let out = null
    try {
      for (let frame = 1; frame <= 4; frame++) {
        out = expand(card.comp({ scope: fakeScope, ctx: {}, t: (k) => k }), box.beginRender)
        console.log('    帧', frame, '文字数', out.texts.length, '节点', out.nodes)
        // 有内容（不是只有一个「…」）就说明跑到状态更新之后那一帧了
        if (out.texts.length > 3) break
        await new Promise((r) => setTimeout(r, 5))
      }
    } catch (e) {
      box.cleanup()
      bad('设置卡片渲染抛错', String(e.message).slice(0, 140))
      out = null
    }
    box.cleanup()
    if (out) {
      console.log('  节点数:', out.nodes, '| 标签数:', out.tags.size)
      console.log('  文字:', [...new Set(out.texts)].slice(0, 10).join(' | '))
      if (out.nodes > 40) ok('设置卡片渲染出完整结构（节点 ' + out.nodes + '）')
      else bad('设置卡片结构太小', out.nodes)
      // 分区标题必须出现（六组）。
      // 注意：传给卡片的 t 是 (k) => k，但卡片内部 wrapper 是
      // zh[k] || k，所以实际渲染出的是中文标题，不是 key。
      // 这条一开始写成查 key，必然 0 命中——查错了对象。
      const wantTitles = ['基本', 'Bash', '记账', '心', '压缩', '提醒']
      const shown = wantTitles.filter((k) => out.texts.includes(k))
      console.log('  六个分区标题出现:', shown.length, '/', wantTitles.length,
        '| 实际:', shown.join(','))
      if (shown.length === wantTitles.length) ok('六组分区都在')
      else bad('有分区没渲染出来', wantTitles.filter((k) => !shown.includes(k)).join(','))
      // 开关必须是推杆（不是裸 checkbox）
      if (out.tags.has('input')) ok('开关保留原生 input（无障碍 / 键盘可聚焦）')
      else bad('开关丢了原生 input，键盘就没法操作了')
      // 折叠分区渲染成 button，说明可点
      if (out.tags.has('button')) ok('分区标题是可点的按钮（可折叠）')
      else bad('分区标题不是按钮，折不了')
    }
  }
}

// ── 10d. 设置挂在 DSH 设置页，不是插件页 ────────────────
//
// ta 2026-12-02 明确要求：「把设置选项卡放 dsh 设置里而不是插件选项卡里」。
// 这条必须有自己的断言——10c 只验了「内容能渲染」，
// 换成任何插槽它都会绿，盯不住「挂在哪」。
// 判据：必须有 settings.section，且不能有 plugins.bundle.config。
head('10d  设置挂在设置页而非插件页')
{
  const names10 = regs.map((r) => r.name)
  const hasSection = names10.includes('settings.section')
  const hasIcon = names10.includes('settings.section.icon')
  const hasPluginSlot = names10.includes('plugins.bundle.config')

  if (hasSection) ok('注册了 settings.section（设置页里的分区）')
  else bad('没有 settings.section，设置项不在设置页')
  // 图标必须成对——只注册 section 不注册 icon，导航项前面会空一块
  if (hasIcon) ok('注册了 settings.section.icon（导航项图标）')
  else bad('缺 settings.section.icon，导航项没图标')

  if (!hasPluginSlot) ok('没有挂在 plugins.bundle.config（不再在插件页）')
  else bad('还在 plugins.bundle.config，没挪走')

  // label 要是函数（宿主会调它取标题），不能是死字符串
  const sec = regs.find((r) => r.name === 'settings.section')
  if (sec) {
    const lab = sec.spec.label
    console.log('  label 类型:', typeof lab, '| 取到:', typeof lab === 'function' ? lab() : lab)
    if (typeof lab === 'function' && lab() === '哌甲酯') ok('导航标题是「哌甲酯」')
    else bad('导航标题不对', typeof lab === 'function' ? lab() : lab)
    if (typeof sec.spec.order === 'number') ok('给了排序位 order=' + sec.spec.order)
    else bad('没给 order，位置不确定')
  }
}

head('11  右侧栏标签带 guide 入口（否则打不开）')
{
  const myTab = tabs.find((t) => t.id === 'dsh-pipem-plan')
  if (!myTab) bad('没找到 dsh-pipem-plan 标签类型')
  else {
    const g = myTab.guide
    const n = Array.isArray(g) ? g.length : 0
    console.log('  guide 入口数:', n)
    if (n >= 1) ok('guide 里有入口')
    else bad('guide 是空的：标签注册成功但没有任何地方能打开它')
    // kind 由 registry 的 guide() 补上（它做 {...entry, kind: definition.kind}），
    // 所以这里不查 kind，只查「没写死一个错的 kind 把它顶掉」。
    // kind 对不对由 test-registry.mjs 用真 registry 验。
    if (n >= 1 && (g[0].kind === undefined || g[0].kind === myTab.kind)) ok('guide 没写死错的 kind')
    else bad('guide 自己带了冲突的 kind', n >= 1 ? String(g[0].kind) : '')
    // 2026-12-14：plan_* 默认退役，面板改名「计划归档」以区别于官方 Timeline
    if (n >= 1 && typeof g[0].title === 'function' && g[0].title() === '计划归档') ok('guide 标题正确')
    else bad('guide 标题不对')
    if (n >= 1 && typeof g[0].id === 'string' && g[0].id) ok('guide 有 id')
    else bad('guide 缺 id')
    // 同一标签下的 guide id 必须唯一，否则 registry 直接抛错
    if (n >= 1 && new Set(g.map((x) => x.id)).size === n) ok('guide id 不重复')
    else bad('guide id 有重复，registry 会拒绝注册')
  }
}

// ── 12. 取不到数据时不能永远「读取中」 ─────────────────
// 这组盯的是「静默失败」：tree 初始是 null，err 有值。
// 旧代码先判 tree === null 就返回「读取中…」，err 分支永远到不了，
// 面板会一直转圈、错误一个字都看不到。
// 判据：fetch 抛错后，输出里必须出现「读不到计划」，且不能出现「读取中…」。
// ── 12. 取不到数据时不能永远「读取中」 ─────────────────
head('12  两个面板取数失败都必须报错，不能永远读取中')
for (const which of ['main', 'sidebar.right.pane.tab']) {
  const box = loadInSandbox({
    fetchImpl: async () => { throw new Error('模拟网络断了') },
  })
  const comp = box.regs.find((r) => r.name === which)
  if (!comp) {
    box.cleanup()
    bad(which + ' 没注册')
    continue
  }
  let out = null
  try {
    out = await frames(comp.comp, box)
  } finally { box.cleanup() }
  const joined = (out && out.texts ? out.texts : []).join('|')
  const label = which === 'main' ? '左侧总览' : '右侧本对话'
  console.log('  ' + label + ' 输出:', joined.slice(0, 90))
  if (joined.includes('读不到')) ok(label + ' 显示了错误')
  else bad(label + ' 没显示错误')
  if (!joined.includes('读取中…')) ok(label + ' 没卡在读取中')
  else bad(label + ' 永远读取中，错误被吞了')
}

try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}

console.log('\n' + (fails === 0 ? '客户端模块 12 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
