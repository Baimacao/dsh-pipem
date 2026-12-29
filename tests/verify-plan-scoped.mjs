// 数据层：分会话隔离、safeId、果实标记、迁移、会话间不串台。
// 0.10.0 起归档总览（listAll / compareMaturity / toSummary）已移除，
// 原来测排序与总览的 6 组一并删除——被删掉的功能不该还留着绿色的测试。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { PlanStore, toTree, MAX_SEALS } =
  await import('../lib/plan-store.js')

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'planscope-'))

head('1  会话隔离：两个会话互不覆盖')
{
  const d = tmp()
  const s = new PlanStore(d)
  s.setGoal('会话A的目标', 'sess-A')
  s.addPhase('A阶段', 'sess-A')
  s.setGoal('会话B的目标', 'sess-B')
  s.addPhase('B阶段', 'sess-B')
  const a = s.read('sess-A')
  const b = s.read('sess-B')
  if (a.goal === '会话A的目标') ok('A 的目标没被 B 覆盖')
  else bad('A 被覆盖了', a.goal)
  if (b.goal === '会话B的目标') ok('B 的目标正确')
  else bad('B 不对', b.goal)
  if (a.phases.length === 1 && b.phases.length === 1) ok('两边各有 1 个阶段')
  else bad('阶段数不对', a.phases.length + '/' + b.phases.length)
  const files = fs.readdirSync(path.join(d, 'plans')).filter((f) => f.endsWith('.json'))
  if (files.length === 2) ok('落成两个独立文件')
  else bad('文件数不对', files.join(','))
  fs.rmSync(d, { recursive: true, force: true })
}

head('2  safeId 不能让任何 id 跑出目录')
{
  const cases = ['../../etc/passwd', 'a/b', 'a\\b', '', '   ', '..', 'ok-id_123', 'C:/x', 'a.b', '会话中文']
  let escaped = 0
  const dir = tmp()
  const s = new PlanStore(dir)
  for (const c of cases) {
    const f = s.fileOf(c)
    const rel = path.relative(path.join(dir, 'plans'), f)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      escaped++
      console.log('    跑出去了:', JSON.stringify(c), '→', rel)
    }
  }
  console.log('  用例数:', cases.length, '| 跑出去:', escaped)
  if (escaped === 0) ok('10 个恶意 id 全部没跑出目录')
  else bad('有 id 跑出目录', escaped)
  const k1 = s.fileOf('会话中文')
  const k2 = s.fileOf('会话中文')
  if (k1 === k2) ok('中文 id 清洗后稳定')
  else bad('中文 id 不稳定')
  fs.rmSync(dir, { recursive: true, force: true })
}

head('3  果实标记：done>0 才有（plan_view 还在用）')
{
  const d = tmp()
  const s = new PlanStore(d)
  s.setGoal('果实测试', 'fx')
  const p1 = s.addPhase('有果实', 'fx').id
  const t1 = s.addTask(p1, '任务1', 'fx').id
  s.addTodo(p1, t1, '待办1', 'fx')
  s.addTodo(p1, t1, '待办2', 'fx')
  const p2 = s.addPhase('没果实', 'fx').id
  const t2 = s.addTask(p2, '任务2', 'fx').id
  s.addTodo(p2, t2, '待办3', 'fx')
  s.setStatus({ phaseId: p1, taskId: t1, todoId: 'd1', checked: true, sessionId: 'fx' })

  const tree = toTree(s.read('fx'))
  const seal0 = tree.seals[0]
  const seal1 = tree.seals[1]
  console.log('  阶段0 ' + seal0.stats.done + '/' + seal0.stats.total + ' fruited=' + seal0.fruited)
  console.log('  阶段1 ' + seal1.stats.done + '/' + seal1.stats.total + ' fruited=' + seal1.fruited)
  if (seal0.fruited === true) ok('做了一件 → 有果实')
  else bad('有完成却没标果实')
  if (seal1.fruited === false) ok('一件没做 → 没果实')
  else bad('没完成却标了果实')
  const shell = tree.seals[MAX_SEALS - 1]
  if (shell.used === false && shell.fruited === false) ok('空壳位置没有果实')
  else bad('空壳标错了', JSON.stringify({ used: shell.used, fruited: shell.fruited }))
  fs.rmSync(d, { recursive: true, force: true })
}

head('4  迁移：老 plan.json 只搬一次，不覆盖已有')
{
  const d = tmp()
  const s = new PlanStore(d)
  fs.writeFileSync(
    path.join(d, 'plan.json'),
    JSON.stringify({ goal: '老目标', phases: [{ id: 'p1', name: '老阶段', status: 'pending', tasks: [] }] }),
    'utf8',
  )
  const did = s.migrateLegacy('first')
  if (did === true) ok('第一次迁移成功')
  else bad('第一次迁移没做')
  const got = s.read('first')
  if (got.goal === '老目标' && got.phases.length === 1) ok('内容搬过来了')
  else bad('内容不对', JSON.stringify(got.goal))

  s.setGoal('我改过的', 'first')
  const did2 = s.migrateLegacy('first')
  const after = s.read('first')
  if (did2 === false && after.goal === '我改过的') ok('第二次不迁移，也不覆盖')
  else bad('第二次把数据弄坏了', JSON.stringify({ did2, goal: after.goal }))

  fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify({ goal: '', phases: [] }), 'utf8')
  const did3 = s.migrateLegacy('brand-new')
  if (did3 === false) ok('空计划不迁移')
  else bad('空计划也被迁了')
  fs.rmSync(d, { recursive: true, force: true })
}

head('5  会话之间改状态不串台')
{
  const d = tmp()
  const s = new PlanStore(d)
  for (const sid of ['X', 'Y']) {
    s.setGoal(sid, sid)
    const p = s.addPhase('阶段', sid).id
    const t = s.addTask(p, '任务', sid).id
    s.addTodo(p, t, '唯一待办', sid)
  }
  s.setStatus({ phaseId: 'p1', taskId: 't1', todoId: 'd1', checked: true, sessionId: 'X' })
  const x = s.read('X')
  const y = s.read('Y')
  const xDone = x.phases[0].tasks[0].todos[0].done
  const yDone = y.phases[0].tasks[0].todos[0].done
  console.log('  X 的待办 done =', xDone, '| Y 的 =', yDone)
  if (xDone === true && yDone === false) ok('勾 X 不影响 Y')
  else bad('串台了', JSON.stringify({ xDone, yDone }))
  fs.rmSync(d, { recursive: true, force: true })
}

console.log('\n' + (fails === 0 ? '分会话数据层 5 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
