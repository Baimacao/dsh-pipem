// 数据层：分会话隔离、总览聚合、成熟度排序、迁移、果实标记。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { PlanStore, toTree, compareMaturity, MAX_SEALS } =
  await import('file:///E:/DSH/vendor/dsh-pipem/lib/plan-store.js')

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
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

head('3  成熟度排序：完成率高的在上')
{
  const mk = (id, done, total, updated = '2026-01-01T00:00:00.000Z') =>
    ({ id, updatedAt: updated, stats: { ratio: total ? done / total : 0, done, total } })
  const list = [mk('low', 0, 4), mk('high', 3, 4), mk('mid', 1, 4), mk('full', 4, 4)]
  list.sort(compareMaturity)
  const order = list.map((x) => x.id).join(',')
  console.log('  排出来:', order)
  if (order === 'full,high,mid,low') ok('按完成率从高到低')
  else bad('排序不对', order)
}

head('4  排序稳定：同一份数据排十次结果一致')
{
  const mk = (id, done, total, updated) =>
    ({ id, updatedAt: updated, stats: { ratio: total ? done / total : 0, done, total } })
  const base = [
    mk('b', 2, 4, '2026-01-01T00:00:00.000Z'),
    mk('a', 2, 4, '2026-01-01T00:00:00.000Z'),
    mk('c', 1, 2, '2026-01-01T00:00:00.000Z'),
    mk('d', 0, 0, '2026-01-01T00:00:00.000Z'),
  ]
  const first = [...base].sort(compareMaturity).map((x) => x.id).join(',')
  let same = 0
  for (let i = 0; i < 10; i++) {
    if ([...base].sort(compareMaturity).map((x) => x.id).join(',') === first) same++
  }
  console.log('  第一次:', first, '| 十次一致次数:', same)
  if (same === 10) ok('十次全一致（顺序不会抖）')
  else bad('排序不稳定', same + '/10')
}

head('5  同完成率时，摊子大的在前')
{
  const mk = (id, done, total) =>
    ({ id, updatedAt: '2026-01-01T00:00:00.000Z', stats: { ratio: done / total, done, total } })
  // 都是 50%：1/2 和 3/6，按件数 3/6 排前面。
  // id 故意取反（件多的叫 zzz、件少的叫 aaa）：如果 total 那一档失效，
  // 就会退到 id 兜底、把 aaa 排前面——这样这条断言才真的盯得住 total。
  // 判据：把 total 比较删掉，这条必须变红。（2026-12-02 第一次没红，
  // 就是因为 id 字典序碰巧和期望顺序一致，把失效的那档掩盖了。）
  const list = [mk('aaa', 1, 2), mk('zzz', 3, 6)]
  list.sort(compareMaturity)
  const order = list.map((x) => x.id).join(',')
  console.log('  aaa(1/2) vs zzz(3/6) →', order)
  if (order === 'zzz,aaa') ok('3/6 排在 1/2 前面（件多，压过 id 字典序）')
  else bad('同完成率时没按件数排（退到 id 兜底了）', order)

  // 反面：件数相同、完成率相同、updatedAt 也相同 → 必须退到 id 兜底，且稳定
  const tie = [mk('zzz', 1, 2), mk('aaa', 1, 2)]
  const o1 = [...tie].sort(compareMaturity).map((x) => x.id).join(',')
  const o2 = [...tie].sort(compareMaturity).map((x) => x.id).join(',')
  console.log('  全同时 →', o1, '(再排一次:', o2 + ')')
  if (o1 === o2) ok('全同分时顺序仍然稳定')
  else bad('全同分时顺序抖了', o1 + ' vs ' + o2)
}

head('6  果实标记：done>0 才有')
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

head('7  总览：只收有内容的，坏文件不影响别的')
{
  const d = tmp()
  const s = new PlanStore(d)
  s.setGoal('有内容的', 'has')
  s.addPhase('阶段', 'has')
  s.ensure()
  fs.writeFileSync(s.fileOf('empty'), JSON.stringify({ goal: '', phases: [] }), 'utf8')
  fs.writeFileSync(s.fileOf('broken'), '{ 这不是 json', 'utf8')

  const { items, broken } = s.listAll()
  console.log('  收进总览的:', items.map((x) => x.id).join(',') || '（无）')
  console.log('  坏文件:', broken.map((x) => x.id).join(',') || '（无）')
  if (items.length === 1 && items[0].id === 'has') ok('只收了有内容的那个')
  else bad('总览条目不对', JSON.stringify(items.map((x) => x.id)))
  if (!items.some((x) => x.id === 'empty')) ok('空计划没进总览')
  else bad('空计划混进来了')
  if (broken.length === 1 && broken[0].id === 'broken') ok('坏文件被单独记下')
  else bad('坏文件没被记录')
  fs.rmSync(d, { recursive: true, force: true })
}

head('8  总览顺序按成熟度，不是按文件名')
{
  const d = tmp()
  const s = new PlanStore(d)
  for (const pair of [['a-session', false], ['z-session', true]]) {
    const sid = pair[0]
    const doAll = pair[1]
    s.setGoal(sid, sid)
    const p = s.addPhase('阶段', sid).id
    const t = s.addTask(p, '任务', sid).id
    s.addTodo(p, t, '甲', sid)
    s.addTodo(p, t, '乙', sid)
    if (doAll) {
      s.setStatus({ phaseId: p, taskId: t, todoId: 'd1', checked: true, sessionId: sid })
      s.setStatus({ phaseId: p, taskId: t, todoId: 'd2', checked: true, sessionId: sid })
    }
  }
  const { items } = s.listAll()
  const order = items.map((x) => x.id).join(',')
  console.log('  顺序:', order)
  if (order === 'z-session,a-session') ok('全完成的排在半完成的上面')
  else bad('没按成熟度排', order)
  fs.rmSync(d, { recursive: true, force: true })
}

head('9  迁移：老 plan.json 只搬一次，不覆盖已有')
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

head('10  会话之间改状态不串台')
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

head('11  总览的 seals 里也带 fruited（客户端要用）')
{
  const d = tmp()
  const s = new PlanStore(d)
  s.setGoal('g', 'z')
  const p = s.addPhase('阶段', 'z').id
  const t = s.addTask(p, '任务', 'z').id
  s.addTodo(p, t, 'a', 'z')
  s.setStatus({ phaseId: p, taskId: t, todoId: 'd1', checked: true, sessionId: 'z' })
  const { items } = s.listAll()
  const one = items[0]
  const anyFruited = one.seals.some((x) => x.fruited === true)
  console.log('  fruited =', JSON.stringify(one.fruited), '| seals 内有果实 =', anyFruited)
  if (anyFruited) ok('seals 里带 fruited')
  else bad('seals 没有 fruited')
  if (Array.isArray(one.fruited) && one.fruited.includes(0)) ok('fruited 下标列表正确')
  else bad('fruited 列表不对', JSON.stringify(one.fruited))
  fs.rmSync(d, { recursive: true, force: true })
}

console.log('\n' + (fails === 0 ? '分会话数据层 11 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
