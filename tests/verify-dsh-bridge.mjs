// 路径相对本文件解析：仓库搬家、换盘都能跑。
// 原来是硬编码 E:/DSH/vendor/dsh-pipem，只能在那一台那一个目录下工作。
// 用 pathToFileURL 是因为 Windows 上 file:// 后面必须跟规范的盘符路径。
import { pathToFileURL as pathURL } from 'node:url'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'
const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href
// 验 plan → DSH todo 的映射：真调工具，看 session.append 收到什么。
// 不读代码猜，把收到的参数打出来。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { PlanStore } = await import(asUrl('lib/plan-store.js'))
const { planTools } = await import(asUrl('lib/plan-tools.js'))
const { toDshTodos, readHostGoalState } = await import(asUrl('lib/dsh-bridge.js'))

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, d) => { fails++; console.log('  \u2717 ' + n + (d === undefined ? '' : '  → ' + d)) }
const head = (t) => console.log('\n== ' + t + ' ==')

// 假的 agent + session，把 append 收到的东西记下来
function makeExec(sessionId = 'sess-main') {
  const appended = []
  const agent = {
    id: sessionId,
    session: {
      header: { origin: 'root' },
      append(type, payload) { appended.push({ type, payload }) },
    },
    options: {},
  }
  return { exec: { agent }, appended }
}

head('1  toDshTodos 的映射规则')
{
  const plan = {
    phases: [
      { id: 'p1', name: '阶段甲', status: 'done', tasks: [
        { id: 't1', name: '任务一', status: 'done', todos: [
          { id: 'd1', text: '甲', done: true },
          { id: 'd2', text: '乙', done: true },
        ]},
      ]},
      { id: 'p2', name: '阶段乙', status: 'in_progress', tasks: [
        { id: 't2', name: '任务二', status: 'in_progress', todos: [
          { id: 'd3', text: '丙', done: true },
          { id: 'd4', text: '丁', done: false },
        ]},
      ]},
      { id: 'p3', name: '空阶段', status: 'pending', tasks: [] },
    ],
  }
  const todos = toDshTodos(plan)
  console.log('  摊出', todos.length, '条：')
  for (const t of todos) console.log('   ', (t.status + '').padEnd(12), t.content)

  if (todos.length === 7) ok('数量对（3 阶段 + 2 任务层? 实际按明细摊）')
  else console.log('  数量:', todos.length)

  // 阶段甲全做完 → completed
  const a = todos.find((t) => t.content === '阶段甲')
  if (a && a.status === 'completed') ok('全做完的阶段 → completed')
  else bad('阶段甲状态不对', a?.status)

  // 阶段乙有明细 → 它是**目录**，只表达"这组做完没有"，不占 in_progress。
  //
  // 判据改过（2026-12-07）。原来断言「有未完成的阶段 → in_progress」，
  // 但那样会让「阶段 / 任务 / 待办」三层同时报 in_progress，
  // 一条工作被数三次，清单被同一个「正在做」占满。
  // 现在 in_progress 只由最底层可执行的待办表达。
  const b = todos.find((t) => t.content === '阶段乙')
  if (b && b.status === 'pending') ok('有明细的阶段当目录，不占 in_progress（pending）')
  else bad('阶段乙状态不对', b?.status)

  // 真正在做的，是阶段乙下面那条没勾的待办
  const working = todos.find((t) => t.content.includes('丁'))
  if (working && working.status === 'in_progress') ok('正在做的待办 → in_progress（最底层才报）')
  else bad('待办没报 in_progress', working?.status)

  // 全清单里 in_progress 只能有一条（一条工作数一次）
  const nActive = todos.filter((t) => t.status === 'in_progress').length
  if (nActive === 1) ok('整份清单只有 1 条 in_progress（不重复计数）')
  else bad('in_progress 数量不对', nActive)

  // 空阶段 → pending
  const c = todos.find((t) => t.content === '空阶段')
  if (c && c.status === 'pending') ok('空阶段 → pending')
  else bad('空阶段状态不对', c?.status)

  // 明细带来源前缀（否则平铺清单分不清归属）
  const withPrefix = todos.filter((t) => t.content.includes(' / '))
  console.log('  带来源前缀的:', withPrefix.length)
  if (withPrefix.length > 0) ok('明细带「阶段 / 任务 / 待办」前缀')
  else bad('明细没带前缀')

  // 已完成的明细 → completed
  const doneTodo = todos.find((t) => t.content.endsWith('/ 甲'))
  if (doneTodo && doneTodo.status === 'completed') ok('勾上的待办 → completed')
  else bad('勾上的待办状态不对', doneTodo?.status)

  // blocked 不能假装完成
  const blockedPlan = { phases: [{ id: 'x', name: '卡住的', status: 'blocked', tasks: [] }] }
  const bt = toDshTodos(blockedPlan)
  if (bt[0] && bt[0].status === 'in_progress') ok('blocked → in_progress（不假装完成）')
  else bad('blocked 映射不对', bt[0]?.status)
}

head('2  真调工具：session.append 收到 todo/write')
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'))
  const store = new PlanStore(d)
  // 显式打开同步开关（2026-12-07 起默认关）。
  // 理由见 docs/TASK-SYSTEMS.md：原生待办是整体替换 + 每轮清空，
  // 两边都开时 plan 会静默顶掉手写的待办。
  const tools = new Map(planTools(store, { syncToTodo: true }).map((t) => [t.name, t]))
  const { exec, appended } = makeExec()

  await tools.get('plan_goal').execute({ goal: '映射测试目标' }, exec)
  await tools.get('plan_phase').execute({ name: '第一阶段' }, exec)
  await tools.get('plan_task').execute({ phaseId: 'p1', name: '做点事' }, exec)
  await tools.get('plan_todo').execute({ phaseId: 'p1', taskId: 't1', text: '第一件' }, exec)
  await tools.get('plan_status').execute({ phaseId: 'p1', taskId: 't1', todoId: 'd1', checked: true }, exec)

  console.log('  append 被调用', appended.length, '次')
  const writes = appended.filter((a) => a.type === 'todo/write')
  console.log('  其中 todo/write:', writes.length, '次')
  if (writes.length >= 4) ok('每次改动都同步了')
  else bad('同步次数太少', writes.length)

  const last = writes[writes.length - 1]
  console.log('  最后一次同步的 todos:')
  for (const t of last.payload.todos) console.log('   ', t.status.padEnd(12), t.content)

  // 最后一次必须反映「第一件已勾上」
  const ticked = last.payload.todos.find((t) => t.content.endsWith('/ 第一件'))
  if (ticked && ticked.status === 'completed') ok('同步的是改动之后的数据（第一件已 completed）')
  else bad('同步的是旧数据', ticked?.status)

  // 检查它确实反映 plan 的当前状态
  const planNow = store.read('sess-main')
  const fromPlan = toDshTodos(planNow)
  const same = fromPlan.length === last.payload.todos.length &&
    fromPlan.every((t, i) => t.content === last.payload.todos[i].content &&
                              t.status === last.payload.todos[i].status)
  if (same) ok('同步内容和 plan 当前状态完全一致')
  else bad('同步内容和 plan 不一致', fromPlan.length + ' vs ' + last.payload.todos.length)

  fs.rmSync(d, { recursive: true, force: true })
}

head('3  没有 session 时不能崩，要说清楚')
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-'))
  const store = new PlanStore(d)
  // 显式打开同步开关（2026-12-07 起默认关）。
  // 理由见 docs/TASK-SYSTEMS.md：原生待办是整体替换 + 每轮清空，
  // 两边都开时 plan 会静默顶掉手写的待办。
  const tools = new Map(planTools(store, { syncToTodo: true }).map((t) => [t.name, t]))
  // 只给 agent.id，没有 session
  const exec = { agent: { id: 'no-session', options: {} } }
  const r = await tools.get('plan_goal').execute({ goal: '没 session 也要能写' }, exec)
  const msg = String(r.text)
  console.log('  返回:', msg.slice(0, 100).replace(/\n/g, ' '))
  if (msg.includes('目标已设为')) ok('plan 本身写成功了')
  else bad('plan 没写成功')
  if (msg.includes('没同步上')) ok('说了「没同步上」而不是假装成功')
  else bad('静默吞了同步失败')

  fs.rmSync(d, { recursive: true, force: true })
}

head('4  readHostGoalState：只读，反映宿主状态')
{
  const plan = { goal: '我的目标' }
  const none = readHostGoalState(plan, undefined)
  if (none.linked === false) ok('宿主没 goal → linked=false')
  else bad('linked 不对')

  const same = readHostGoalState(plan, { objective: '我的目标', phase: 'active' })
  if (same.linked && !same.drift) ok('目标一致 → 无漂移')
  else bad('漂移判断不对', JSON.stringify(same))

  const diff = readHostGoalState(plan, { objective: '宿主那边写的另一个目标', phase: 'active' })
  if (diff.drift === true) ok('目标不一致 → 检出漂移')
  else bad('没检出漂移')
}

head('5  子智能体拿不到同步（守卫在同步之前）')
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sub-'))
  const store = new PlanStore(d)
  // 显式打开同步开关（2026-12-07 起默认关）。
  // 理由见 docs/TASK-SYSTEMS.md：原生待办是整体替换 + 每轮清空，
  // 两边都开时 plan 会静默顶掉手写的待办。
  const tools = new Map(planTools(store, { syncToTodo: true }).map((t) => [t.name, t]))
  const appended = []
  const agent = {
    id: 'sub-1',
    session: { header: { origin: 'subagent' }, append(t, p) { appended.push(t) } },
    options: {},
  }
  await tools.get('plan_goal').execute({ goal: '子智能体想写' }, { agent })
  console.log('  子智能体 append 次数:', appended.length)
  if (appended.length === 0) ok('子智能体没有触发任何同步')
  else bad('子智能体触发了同步', appended.length)
  fs.rmSync(d, { recursive: true, force: true })
}

console.log('\n' + (fails === 0 ? 'DSH 映射 5 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
