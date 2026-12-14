// plan-store 的验收。每一步都先喂已知答案的样本，再看它算对没有。
const LIB = 'file:///E:/DSH/vendor/dsh-pipem/lib/plan-store.js'
const {
  PlanStore, STATUSES, SEALS, MAX_SEALS,
  statsOf, phaseStats, derivedStatus, nextId, toTree, emptyPlan,
} = await import(LIB + '?t=' + Date.now())

const fs = await import('node:fs')
const os = await import('node:os')
const path = await import('node:path')

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const dir = path.join(os.tmpdir(), 'plan-test-' + Date.now())
const store = new PlanStore(dir)

// ── 1. 状态集合是封闭的 ──────────────────────────────────
head('1  状态只有四个值，多一个就拒绝')
console.log('  STATUSES =', STATUSES.join(', '))
if (eq(STATUSES, ['pending', 'in_progress', 'blocked', 'done'])) ok('四个值，顺序对')
else bad('集合变了')

store.setGoal('测试目标')
const { id: p1 } = store.addPhase('第一阶段')
try {
  store.setStatus({ phaseId: p1, status: 'almost-done' })
  bad('非法状态居然被接受了')
} catch (e) {
  ok('非法状态被拒绝：' + e.message.slice(0, 40))
}

// ── 2. 待办只有两态 ──────────────────────────────────────
head('2  待办只有 done / pending，没有中间态')
const { id: t1 } = store.addTask(p1, '第一个任务')
const { id: d1 } = store.addTodo(p1, t1, '第一件要做的事')
try {
  store.setStatus({ phaseId: p1, taskId: t1, todoId: d1, status: 'in_progress' })
  bad('待办居然接受了中间态')
} catch (e) {
  ok('待办拒绝中间态：' + e.message.slice(0, 40))
}

// ── 3. 完成率现算，不存字段 ─────────────────────────────
head('3  完成率是算出来的，不是存出来的')
// 已知答案的样本：3 件里 2 件完成 = 2/3
const sample = { phases: [{ tasks: [
  { status: 'done', todos: [{ done: true }, { done: true }] },
  { status: 'pending', todos: [{ done: false }] },
] }] }
const s3 = statsOf(sample)
console.log('  样本: 2 件 done + 1 件未完成 →', JSON.stringify(s3))
if (s3.total === 3 && s3.done === 2 && Math.abs(s3.ratio - 2 / 3) < 1e-9) ok('分母分子都对，比例 2/3')
else bad('算错了', JSON.stringify(s3))

// 没有待办的任务按 1 件算
const s3b = statsOf({ phases: [{ tasks: [{ status: 'done', todos: [] }, { status: 'pending' }] }] })
console.log('  样本: 两个没写待办的任务 →', JSON.stringify(s3b))
if (s3b.total === 2 && s3b.done === 1) ok('空待办的任务按 1 件算')
else bad('空待办处理错了', JSON.stringify(s3b))

// 空计划
const s3c = statsOf(emptyPlan())
if (s3c.total === 0 && s3c.ratio === 0) ok('空计划 ratio = 0，不除零')
else bad('空计划出错', JSON.stringify(s3c))

// ── 4. 状态推导 ─────────────────────────────────────────
head('4  父节点状态由子节点推出来')
const cases = [
  [{ tasks: [{ status: 'done', todos: [{ done: true }] }] }, 'done', '全做完'],
  [{ tasks: [{ status: 'pending', todos: [{ done: false }] }] }, 'pending', '一件没动'],
  [{ tasks: [{ status: 'done', todos: [{ done: true }] }, { status: 'pending', todos: [{ done: false }] }] }, 'in_progress', '做了一半'],
  [{ tasks: [{ status: 'blocked', todos: [{ done: false, blocked: true }] }] }, 'blocked', '有卡住的'],
]
for (const [node, want, label] of cases) {
  const got = derivedStatus(node)
  if (got === want) ok(label + ' → ' + got)
  else bad(label + ' 期望 ' + want + ' 得到 ' + got)
}

// ── 5. id 在父节点内唯一，不靠全局计数器 ────────────────
head('5  id 只看父节点，不维护全局计数器')
console.log('  空列表 →', nextId([], 'p'))
console.log('  有 p1 →', nextId([{ id: 'p1' }], 'p'))
console.log('  有 p1,p3 →', nextId([{ id: 'p1' }, { id: 'p3' }], 'p'), '（取第一个空位 p2，不复用 p3 之后）')
if (nextId([], 'p') === 'p1' && nextId([{ id: 'p1' }], 'p') === 'p2') ok('基本分配对')
else bad('分配错了')

// ── 6. 读写往返 ─────────────────────────────────────────
head('6  写进去再读出来，内容一致')
const before = store.read()
const after = new PlanStore(dir).read()   // 新实例，走真实文件
if (eq(before.phases, after.phases) && before.goal === after.goal) ok('往返一致')
else bad('往返丢了东西')

// ── 7. 坏文件不能静默返回空 ─────────────────────────────
head('7  plan.json 坏了要抛错，不能静默返回空计划')
fs.writeFileSync(path.join(dir, 'plans', '_default.json'), '{ 这不是 JSON', 'utf8')
const store2 = new PlanStore(dir)
try {
  store2.read()
  bad('坏文件居然被静默吞了——会覆盖用户数据')
} catch (e) {
  ok('抛错并说明没覆盖：' + e.message.slice(0, 50))
  if (/没有覆盖/.test(e.message)) ok('错误信息里说清了「没有覆盖」')
  else bad('没说清有没有覆盖')
}
// 恢复
fs.unlinkSync(path.join(dir, 'plans', '_default.json'))

// ── 8. 十个质点位置永远满 ───────────────────────────────
head('8  toTree 永远吐出 10 个位置，没用的是空壳')
const s8 = new PlanStore(path.join(dir, 'b')).read()
s8.goal = '测试'
s8.phases = []
const store8 = new PlanStore(path.join(dir, 'b'))
store8.write(s8)
const { id: pa } = store8.addPhase('只有一个阶段')
const tree = toTree(store8.read())
console.log('  seals 数量:', tree.seals.length, '| 有用到的:', tree.seals.filter((x) => x.used).length)
if (tree.seals.length === MAX_SEALS) ok('给了 ' + MAX_SEALS + ' 个位置')
else bad('位置数不对', tree.seals.length)
if (tree.seals.filter((x) => x.used).length === 1) ok('只有 1 个有用，其余是空壳')
else bad('空壳数量不对')
if (tree.seals[0].seal.he === 'Malkuth') ok('第 1 个位置是 Malkuth（从下往上）')
else bad('第一个质点错了', tree.seals[0].seal.he)
if (tree.seals[9].seal.he === 'Kether') ok('第 10 个位置是 Kether')
else bad('最后一个质点错了', tree.seals[9].seal.he)

// ── 9. 超过 10 个阶段时最后一个吸收 ─────────────────────
head('9  超过 10 个阶段，第 10 个位置吸收多余的')
const store9 = new PlanStore(path.join(dir, 'c'))
for (let i = 0; i < 13; i++) store9.addPhase('阶段' + (i + 1))
const tree9 = toTree(store9.read())
const last = tree9.seals[9]
console.log('  13 个阶段 → 位置数', tree9.seals.length, '| 第 10 个 overflow =', last.overflow)
if (tree9.seals.length === MAX_SEALS && last.overflow === 4) ok('吸收了 4 个（13 - 10 + 1）')
else bad('吸收数不对', last.overflow)

// ── 10. 标记阶段完成会收尾下面的任务 ─────────────────────
head('10  阶段标 done，下面的任务和待办一并收尾')
const store10 = new PlanStore(path.join(dir, 'd'))
const { id: p10 } = store10.addPhase('要收尾的阶段')
const { id: t10 } = store10.addTask(p10, '任务')
store10.addTodo(p10, t10, '待办A')
store10.addTodo(p10, t10, '待办B')
store10.setStatus({ phaseId: p10, status: 'done' })
const after10 = store10.read()
const todos10 = after10.phases[0].tasks[0].todos
console.log('  待办状态:', todos10.map((d) => d.done).join(','))
if (todos10.every((d) => d.done)) ok('全部收尾了')
else bad('有漏的')

// ── 11. 删除 ────────────────────────────────────────────
head('11  删除节点')
const store11 = new PlanStore(path.join(dir, 'e'))
const { id: p11 } = store11.addPhase('删我')
store11.removeNode({ phaseId: p11 })
if (store11.read().phases.length === 0) ok('阶段删掉了')
else bad('没删掉')

// ── 12. 空计划连续读两次必须是同一个值 ──────────────────
// 2026-12-14 加。以前文件不存在时每次都 new 一个 emptyPlan()，
// updatedAt 跟着当前时间变，于是「读之前/读之后一样」的断言会偶发失败
// （verify-subagent-guard 5 次里挂 2 次）。空计划只有一个固定答案。
head('12  空计划读两次相等（同一次运行内）')
{
  const store12 = new PlanStore(path.join(dir, 'empty-cache'))
  const a = JSON.stringify(store12.read('nobody'))
  await new Promise((r) => setTimeout(r, 5))
  const b = JSON.stringify(store12.read('nobody'))
  if (a === b) ok('两次读同一个空会话，结果逐字节相同')
  else bad('空计划每次读不一样（updatedAt 在漂）', a + ' vs ' + b)
  // 另一个空会话自己也要稳定（各有各的空计划，互不干扰）
  const c1 = JSON.stringify(store12.read('another'))
  await new Promise((r) => setTimeout(r, 5))
  const c2 = JSON.stringify(store12.read('another'))
  if (c1 === c2) ok('另一个空会话两次读也相等')
  else bad('另一个空会话在漂')
  // 上面那次写读不能污染第一个会话
  if (JSON.stringify(store12.read('nobody')) === a) ok('读别的会话没改到 nobody')
  else bad('读别的会话污染了 nobody')
}

// 清理
try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}

console.log('\n' + (fails === 0 ? '数据层 12 组验收全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
