// 路径相对本文件解析：仓库搬家、换盘都能跑。
// 原来是硬编码 E:/DSH/vendor/dsh-pipem，只能在那一台那一个目录下工作。
// 用 pathToFileURL 是因为 Windows 上 file:// 后面必须跟规范的盘符路径。
import { pathToFileURL as pathURL } from 'node:url'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'
const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href
// 数据层度量校验（阶段 7 / 任务 1）。
//
// 四项度量都是「从现有数据推算」，不接受手填 —— ta 2026-12-02 明确定的。
// 所以每条都要能说清「凭什么算出来的」，而且必须单调：
// 明细扎实的比空壳可信；卡住的比没卡的可信度低。
//
// 签名（读源码确认过，不猜）：
//   completionOf(phase)          → { value, known, done, total }
//   confidenceOf(phase)          → { value, reasons, known }
//   difficultyOf(phase, plan)    → { value, ... }
//   countDependents(phaseId, plan) → number
//   normalizeDeps(input, plan, selfId) → string[]
//   wouldCycle(plan, from, to)   → boolean
//   metricsOf(phase, plan)       → { completion, confidence, difficulty, coupling }
const {
  completionOf, confidenceOf, difficultyOf, countDependents,
  normalizeDeps, wouldCycle, metricsOf, emptyPlan,
} = await import(asUrl('lib/plan-store.js'))

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m, extra) => { console.log('  ✗ ' + m + (extra !== undefined ? '  → ' + extra : '')); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')
const v = (x) => (x && typeof x.value === 'number' ? x.value : NaN)

const phase = (o) => ({ id: 'p1', name: 'x', status: 'pending', dependsOn: [], tasks: [], ...o })
// statsOf 只在**待办**上认 blocked（d.blocked），任务上的 status:'blocked'
// 在有明细时是不看的 —— 这是有意的：统计看明细，不看标签。
// 所以造测试数据必须在待办级别标 blocked。
// todos 里的元素可以是 true/false，也可以是 { done, blocked }。
const task = (status, todos) => ({
  id: 't1', name: 't', status,
  todos: todos.map((t, i) => {
    if (typeof t === 'object') return { id: 'd' + i, text: 'd' + i, ...t }
    return { id: 'd' + i, text: 'd' + i, done: t }
  }),
})

// ── 1. 完成度 ──
head('1  completionOf 按明细算，不信任状态标签')
{
  if (v(completionOf(phase({ tasks: [] }))) === 0) ok('没有明细 → 0')
  else bad('没有明细不是 0', v(completionOf(phase({ tasks: [] }))))

  const half = v(completionOf(phase({ tasks: [task('done', [true, false])] })))
  if (Math.abs(half - 0.5) < 1e-9) ok('1/2 完成 → 0.5')
  else bad('1/2 算错', half)

  const full = v(completionOf(phase({ tasks: [task('done', [true, true])] })))
  if (full === 1) ok('全完成 → 1')
  else bad('全完成算错', full)

  // 关键：状态标 done 但明细全空，必须仍然是 0
  const lying = v(completionOf(phase({ status: 'done', tasks: [task('done', [false, false])] })))
  if (lying === 0) ok('状态标 done 但明细全空 → 完成度 0（不信标签）')
  else bad('信了状态标签', lying)

  // known 标志：空阶段应该标 known:false，让上层知道"这不是真的 0%"
  const c0 = completionOf(phase({ tasks: [] }))
  if (c0.known === false) ok('没有明细时 known=false（0% 是"不知道"不是"没做"）')
  else bad('空阶段没有标 known=false', JSON.stringify(c0))
}

// ── 2. 可信度 ──
head('2  confidenceOf 对可疑信号扣分且单调')
{
  const solid = v(confidenceOf(phase({ status: 'done', tasks: [task('done', [true, true, true, true, true])] })))
  if (solid >= 0.95) ok('5 条明细全勾完 → 高可信 ' + solid.toFixed(2))
  else bad('扎实的反而不可信', solid)

  const emptyDone = v(confidenceOf(phase({ status: 'done', tasks: [] })))
  if (emptyDone <= 0.3) ok('空阶段标 done → 低可信 ' + emptyDone.toFixed(2))
  else bad('空阶段标 done 也可信', emptyDone)

  if (emptyDone < solid) ok('空壳 ' + emptyDone.toFixed(2) + ' < 扎实 ' + solid.toFixed(2) + '（判据成立）')
  else bad('空壳不比扎实差，度量没有意义')

  const blocked = v(confidenceOf(phase({
    status: 'blocked',
    tasks: [task('blocked', [{ done: false, blocked: true }]), task('pending', [false]), task('pending', [false])],
  })))
  const same = v(confidenceOf(phase({ tasks: [task('pending', [false]), task('pending', [false]), task('pending', [false])] })))
  if (blocked < same) ok('卡住 ' + blocked.toFixed(2) + ' < 没卡 ' + same.toFixed(2))
  else bad('卡住不扣分', blocked + ' vs ' + same)

  // 只要有一项卡住，可信度不该高于 70%
  if (blocked <= 0.7) ok('有卡住时可信度压到 70% 以下（' + (blocked * 100).toFixed(0) + '%）')
  else bad('卡住了还可信 ' + (blocked * 100).toFixed(0) + '%')

  const one = v(confidenceOf(phase({ status: 'done', tasks: [task('done', [true])] })))
  const many = v(confidenceOf(phase({ status: 'done', tasks: [task('done', [true, true, true, true])] })))
  if (many >= one) ok('同是完成，明细多的不比少的差（' + one.toFixed(2) + ' ≤ ' + many.toFixed(2) + '）')
  else bad('明细多反而更不可信', one + ' vs ' + many)

  for (const x of [emptyDone, solid, blocked]) {
    if (x >= 0 && x <= 1) continue
    bad('可信度越界', x)
  }
  ok('可信度全部落在 [0,1]')

  const r = confidenceOf(phase({ status: 'done', tasks: [] }))
  if (Array.isArray(r.reasons) && r.reasons.length > 0) ok('带 reasons 解释凭什么（' + r.reasons.length + ' 条）')
  else bad('没有 reasons，等于给个说不清的数')
}

// ── 3. 难度 ──
head('3  difficultyOf 随规模/卡住上升')
{
  const small = v(difficultyOf(phase({ tasks: [task('pending', [false])] }), emptyPlan()))
  const big = v(difficultyOf(phase({ tasks: [1,2,3,4,5,6].map(() => task('pending', [false, false])) }), emptyPlan()))
  if (big > small) ok('明细多的更难（' + small.toFixed(2) + ' < ' + big.toFixed(2) + '）')
  else bad('规模不影响难度', small + ' vs ' + big)

  const blockedP = v(difficultyOf(phase({
    status: 'blocked',
    tasks: [task('blocked', [{ done: false, blocked: true }]), task('blocked', [{ done: false, blocked: true }])],
  }), emptyPlan()))
  const normalP = v(difficultyOf(phase({ tasks: [task('pending', [false]), task('pending', [false])] }), emptyPlan()))
  if (blockedP > normalP) ok('卡住的更难（' + normalP.toFixed(2) + ' < ' + blockedP.toFixed(2) + '）')
  else bad('卡住不增加难度', blockedP + ' vs ' + normalP)

  const d = v(difficultyOf(phase({ tasks: [] }), emptyPlan()))
  if (d >= 0 && d <= 1) ok('难度在 [0,1] 内（' + d.toFixed(2) + '）')
  else bad('难度越界', d)
}

// ── 4. 被依赖数 ──
head('4  countDependents 只数真的依赖它的')
{
  const plan = { goal: 'g', phases: [phase({ id: 'p1' }), phase({ id: 'p2' }), phase({ id: 'p3' })] }
  plan.phases[1].dependsOn = ['p1']
  plan.phases[2].dependsOn = ['p1']
  if (countDependents('p1', plan) === 2) ok('p1 被两个阶段依赖 → 2')
  else bad('被依赖数算错', countDependents('p1', plan))
  if (countDependents('p3', plan) === 0) ok('无人依赖 → 0')
  else bad('无人依赖却不是 0', countDependents('p3', plan))
  plan.phases[2].dependsOn = ['p1', 'pX']
  if (countDependents('p1', plan) === 2) ok('引用不存在的 id 不影响计数')
  else bad('幽灵依赖被计入', countDependents('p1', plan))
}

// ── 5. normalizeDeps ──
head('5  normalizeDeps 去自环、去重、去幽灵')
{
  const plan = { goal: 'g', phases: [phase({ id: 'p1' }), phase({ id: 'p2' })] }
  const r = normalizeDeps(['p1', 'p1', 'p2', 'pX'], plan, 'p1')
  if (!r.includes('p1')) ok('自环被去掉')
  else bad('自环还在', JSON.stringify(r))
  if (r.filter((x) => x === 'p2').length === 1) ok('p2 去重后只一次')
  else bad('重复没去掉', JSON.stringify(r))
  if (!r.includes('pX')) ok('不存在的 id 被丢掉')
  else bad('幽灵依赖留下了', JSON.stringify(r))
  const e = normalizeDeps(undefined, plan, 'p1')
  if (Array.isArray(e) && e.length === 0) ok('undefined → 空数组')
  else bad('undefined 没兜住', JSON.stringify(e))
}

// ── 6. wouldCycle ──
head('6  wouldCycle 挡住成环')
{
  const plan = { goal: 'g', phases: [phase({ id: 'p1' }), phase({ id: 'p2' }), phase({ id: 'p3' })] }
  plan.phases[1].dependsOn = ['p1']   // p2→p1
  plan.phases[2].dependsOn = ['p2']   // p3→p2
  if (wouldCycle(plan, 'p1', 'p3')) ok('p1 依赖 p3 会成环（p1→p3→p2→p1），被挡')
  else bad('成环没挡住')
  if (!wouldCycle(plan, 'p3', 'p1')) ok('p3 依赖 p1 不成环，放行')
  else bad('正常依赖被误判')
  // p3 已经依赖 p2，再让 p2 依赖 p3 就是双向环，应该挡住。
  // 我一开始把这条期望写成「不成环」，是我的测试错了，不是代码错了。
  if (wouldCycle(plan, 'p2', 'p3')) ok('p2 依赖 p3 与已有的 p3→p2 成双向环，被挡')
  else bad('双向环没挡住')
}

// ── 7. metricsOf ──
head('7  metricsOf 四项齐备')
{
  const m = metricsOf(phase({
    status: 'blocked',
    tasks: [task('blocked', [{ done: false, blocked: true }])],
  }), emptyPlan())
  for (const k of ['completion', 'confidence', 'difficulty']) {
    if (m && m[k] && typeof m[k].value === 'number') ok(k + ' 有数值 ' + m[k].value.toFixed(2))
    else bad(k + ' 缺失')
  }
  // coupling 不是 {value} 形状：它是 { dependsOn: [], dependents: n }，
  // 因为「耦合」本来就不是 0-1 的标量。我按标量断言是错的。
  if (m && m.coupling && Array.isArray(m.coupling.dependsOn)) {
    ok('coupling 是 {dependsOn, dependents} 结构（' +
       m.coupling.dependsOn.length + ' 条依赖 / ' + (m.coupling.dependents || 0) + ' 个被依赖）')
  } else bad('coupling 结构不对', JSON.stringify(m && m.coupling))
}

console.log('\n' + (fail === 0
  ? '数据层度量校验 7 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
