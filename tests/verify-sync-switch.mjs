// 同步开关：plan 要不要把阶段/任务/待办写进 DSH 原生待办。
//
// 默认必须是关的。理由（详见 docs/TASK-SYSTEMS.md）：
// 原生待办是**整体替换 + 每轮开头清空**，而 plan 是持久的。
// 两边都开时，用一次 plan 就会把手写的待办静默顶掉。
//
// 判据只有一条：session.append 被调用了几次。
// 不看返回值文本——之前我按文本判（"已同步 0 条"），
// 而 skipped 和「空计划」输出一模一样，于是「默认关」这条永远通过，
// 反向对照也测不出来。
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'
import { pathToFileURL as pathURL } from 'node:url'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href

const { planTools } = await import(asUrl('lib/plan-tools.js'))

// 造一个最小 store：只实现 plan 工具会用到的方法。
// 注意 plan_goal 用的是 setGoal 而不是 goal——
// 第一版测试写错名字，异常在到达 syncTodos 之前就抛了、被 textOut 吞掉，
// 于是断言永远通过。这里两个都留着，写清楚为什么。
function makeStore() {
  let plan = { goal: '', phases: [], updatedAt: new Date().toISOString() }
  return {
    read: () => plan,
    write: (p) => { plan = p; return plan },
    withLock: async (_sid, fn) => fn(),
    setGoal: (g) => { plan.goal = g; return plan },
    goal: (g) => { plan.goal = g; return plan },
    addPhase: (n) => {
      const ph = { id: 'p1', name: n, status: 'pending', tasks: [], dependsOn: [] }
      plan.phases.push(ph)
      return ph
    },
  }
}

function run(opts) {
  const store = makeStore()
  const appended = []
  const exec = { agent: { id: 's1', session: { append(t, p) { appended.push({ t, p }) } } } }
  return { tools: planTools(store, opts), exec, appended }
}

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

head('1  开关三态')
for (const [label, opts, expect] of [
  ['不传 options（默认）', undefined, 0],
  ['显式 false', { syncToTodo: false }, 0],
  ['显式 true', { syncToTodo: true }, 1],
]) {
  const { tools, exec, appended } = run(opts)
  const phase = tools.find((t) => t.name === 'plan_phase')
  await phase.execute({ name: '阶段一' }, exec)
  const n = appended.filter((a) => a.t === 'todo/write').length
  if (n === expect) ok(label + ' → append ' + n + ' 次')
  else bad(label + ' → append ' + n + ' 次，应为 ' + expect)
}

head('2  打开时写入的形状能被原生 todo 接受')
{
  const { tools, exec, appended } = run({ syncToTodo: true })
  const phase = tools.find((t) => t.name === 'plan_phase')
  await phase.execute({ name: '阶段一' }, exec)
  const write = appended.find((a) => a.t === 'todo/write')
  if (!write) bad('没有写入')
  else {
    const items = write.p && write.p.todos
    if (!Array.isArray(items)) bad('payload 不是 { todos: [...] }')
    else {
      ok('payload 形状正确（' + items.length + ' 条）')
      // 原生 todo 的三条硬约束
      const contents = items.map((x) => x.content)
      if (contents.every((c) => typeof c === 'string' && c.trim().length > 0)) ok('每条 content 非空')
      else bad('有空的 content')
      if (new Set(contents).size === contents.length) ok('content 两两不同（宿主会拒重复）')
      else bad('content 有重复，宿主会抛 duplicate content')
      const legal = new Set(['pending', 'in_progress', 'completed'])
      if (items.every((x) => legal.has(x.status))) ok('status 都是宿主认的三档')
      else bad('有非法 status：' + items.map((x) => x.status).join(','))
    }
  }
}

head('3  关掉时不碰 session')
{
  const { tools, exec, appended } = run()
  for (const t of ['plan_goal', 'plan_phase']) {
    const tool = tools.find((x) => x.name === t)
    if (!tool) continue
    await tool.execute(t === 'plan_goal' ? { goal: 'g' } : { name: 'p' }, exec)
  }
  const n = appended.length
  if (n === 0) ok('连续调两个工具，session 一次都没被写')
  else bad('关了还写了 ' + n + ' 次')
}

console.log('\n' + (fail === 0
  ? '同步开关 3 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
