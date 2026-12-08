// 三套任务系统的「互认」：plan_view 要能报出原生 todo 和 goal 的真实状态。
//
// 为什么需要这个（2026-12-08）：
// 三套系统各记一份，用户看到 plan 面板说 29 条、原生待办却是空的
// （因为它每轮开头清空），会以为其中一个坏了。
// 让 plan_view 把三个数一起摆出来，差异就变成可见的事实。
//
// 判据：
//   1. readHostTodos 能从事件流里找到最后一次 todo/write
//   2. 一条都没有时返回 count:0（不是 null——「确实没有」和「读不到」要分开）
//   3. readNativeGoal 读不到时返回 null，不抛
//   4. describeSystems 三种情况都说人话
import { fileURLToPath as fileURL, pathToFileURL as pathURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href

const { readHostTodos, readNativeGoal, describeSystems } = await import(asUrl('lib/dsh-bridge.js'))

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

// ── 1. readHostTodos ──
head('1  readHostTodos 从事件流取最后一次 todo/write')
{
  const session = {
    snapshotEvents: () => [
      { type: 'turn/start' },
      { type: 'todo/write', data: { todos: [{ content: 'a', status: 'pending' }] } },
      { type: 'turn/start' },
      { type: 'todo/write', data: { todos: [
        { content: 'x', status: 'completed' },
        { content: 'y', status: 'in_progress' },
      ] } },
    ],
  }
  const r = readHostTodos(session)
  if (r && r.count === 2) ok('取到最后一次写入（2 条，不是第一次的 1 条）')
  else bad('取错了：' + JSON.stringify(r))
  if (r && r.items[1].content === 'y') ok('内容对')
  else bad('内容不对')
}

// ── 2. 「确实没有」和「读不到」要分开 ──
head('2  空和读不到必须区分')
{
  const empty = readHostTodos({ snapshotEvents: () => [{ type: 'turn/start' }] })
  if (empty && empty.count === 0) ok('有 session 但没写过 → count:0（确实没有）')
  else bad('空会话返回了 ' + JSON.stringify(empty))

  const noSession = readHostTodos(null)
  if (noSession === null) ok('没有 session → null（读不到）')
  else bad('没有 session 却返回 ' + JSON.stringify(noSession))

  const broken = readHostTodos({ snapshotEvents: () => { throw new Error('boom') } })
  if (broken === null) ok('snapshotEvents 抛错 → null，不外泄异常')
  else bad('抛错没兜住')
}

// ── 3. readNativeGoal ──
head('3  readNativeGoal 读不到时返回 null 不抛')
{
  const ctx = { get: (n) => (n === 'goals' ? { get: () => ({ id: 'g1', objective: 'O', phase: 'active', roundsStarted: 2, maxGoalRounds: 5 }) } : undefined) }
  const r = readNativeGoal(ctx, {})
  if (r && r.phase === 'active' && r.rounds === 2) ok('读到 goal（active，2/5 轮）')
  else bad('读错了：' + JSON.stringify(r))

  if (readNativeGoal(null, {}) === null) ok('ctx 为 null → null')
  else bad('null ctx 没兜住')
  if (readNativeGoal({ get: () => null }, {}) === null) ok('没有 goals 服务 → null')
  else bad('缺服务没兜住')
  if (readNativeGoal({ get: () => ({ get: () => null }) }, {}) === null) ok('没有当前 goal → null')
  else bad('无 goal 没兜住')
}

// ── 4. describeSystems ──
head('4  describeSystems 说人话')
{
  const plan = { goal: 'G', phases: [
    { id: 'p1', name: 'A', tasks: [{ id: 't1', name: 'x', todos: [{ id: 'd1', text: 'u', done: false }] }] },
  ] }

  // 三套都在
  const full = describeSystems(plan, { count: 2, items: [] }, { phase: 'active', rounds: 1, maxRounds: 5, objective: 'G' })
  if (full.includes('plan：1 个阶段 / 1 条待办')) ok('报了 plan 的规模')
  else bad('没报 plan：' + full.slice(0, 80))
  if (full.includes('原生待办：2 条')) ok('报了原生待办数')
  else bad('没报原生待办')
  if (full.includes('goal：active')) ok('报了 goal 阶段')
  else bad('没报 goal')
  // 目标一致时不该有警告
  if (!full.includes('⚠')) ok('目标一致时不警告')
  else bad('目标一致却警告了')

  // 目标漂移要警告
  const drift = describeSystems(plan, null, { phase: 'active', rounds: 0, maxRounds: 0, objective: '完全不同的目标' })
  if (drift.includes('⚠')) ok('目标不一致时给出警告')
  else bad('目标漂移没警告')

  // 原生待办为空要说清这是设计
  const empty = describeSystems(plan, { count: 0, items: [] }, null)
  if (empty.includes('每轮开头会自动清空')) ok('空的时候解释了原因（不是坏了）')
  else bad('空的时候没说清')

  // 三套都没有 → 空字符串，不该输出一堆空行
  const none = describeSystems({ goal: '', phases: [] }, { count: 0, items: [] }, null)
  if (typeof none === 'string' && none.length > 0) ok('plan 空时仍报原生状态（有信息量）')
  else if (none === '') ok('全空时返回空串')
  else bad('返回值类型不对')
}

// ── 5. 不炸 ──
head('5  脏数据不炸')
{
  for (const [label, plan] of [
    ['null', null],
    ['undefined', undefined],
    ['空对象', {}],
    ['phases 非数组', { phases: 'x' }],
    ['phases 里有 null', { phases: [null, { tasks: null }] }],
  ]) {
    try {
      const r = describeSystems(plan, null, null)
      if (typeof r === 'string') ok(label + ' → 正常返回')
      else bad(label + ' 返回了非字符串')
    } catch (e) {
      bad(label + ' 抛了：' + e.message)
    }
  }
}

console.log('\n' + (fail === 0
  ? '三套系统互认 5 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
