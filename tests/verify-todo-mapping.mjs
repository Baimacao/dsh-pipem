// plan → DSH 原生待办 的映射约束。
//
// 这些约束不是我想出来的，是**实测撞出来的**（2026-12-07）：
//   1. 两个阶段同名 → 宿主抛 duplicate content，整批被拒
//   2. 任务级 in_progress → 映射成 pending，正在做的事看不见
//   3. 阶段标 done 但待办没勾 → 映射说 completed，跟明细自相矛盾
//
// 每条都配一条能变红的断言。变红的方式写在注释里，
// 换人接手时照着改坏一次就能确认这把尺子还灵。
import { fileURLToPath as fileURL, pathToFileURL as pathURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href

const { toDshTodos } = await import(asUrl('lib/dsh-bridge.js'))

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

// 原生 todo 的校验，照抄 dsh-tool-todo 的实现（allowParallelInProgress=true 时放宽）
function nativeAccepts(items, allowParallel) {
  const seen = new Set()
  let active = 0
  for (const it of items) {
    const c = String(it.content ?? '').trim()
    if (!c) throw new Error('empty content')
    if (seen.has(c)) throw new Error('duplicate content ' + JSON.stringify(c))
    seen.add(c)
    if (it.status === 'in_progress') active++
  }
  if (!allowParallel && active > 1) throw new Error('at most one in_progress (got ' + active + ')')
  return true
}

const P = (phases) => ({ goal: 'g', phases })

// ── 1. 重名 ──
// 改坏方式：把 unique() 改成直接返回 base → 这条立刻红
head('1  重名阶段必须被区分开（宿主会拒重复）')
{
  const t = toDshTodos(P([
    { id: 'p1', name: '修 bug', status: 'pending', tasks: [] },
    { id: 'p2', name: '修 bug', status: 'pending', tasks: [] },
  ]))
  const c = t.map((x) => x.content)
  if (new Set(c).size === c.length) ok('两个同名阶段产出不同 content（' + c.join(' | ') + '）')
  else bad('content 仍有重复：' + c.join(' | '))
  try {
    nativeAccepts(t, true)
    ok('宿主校验通过')
  } catch (e) {
    bad('宿主会拒绝：' + e.message)
  }
}

// ── 2. 一条工作只数一次 ──
// 改坏方式：让阶段或任务层也报 in_progress → 这条红（数变成 3）
head('2  in_progress 只出现在最底层，一条工作只数一次')
{
  const t = toDshTodos(P([{
    id: 'p1', name: 'A', status: 'in_progress', tasks: [
      { id: 't1', name: 'x', status: 'in_progress', todos: [{ id: 'd1', text: 't', done: false }] },
    ],
  }]))
  const n = t.filter((x) => x.status === 'in_progress').length
  if (n === 1) ok('整份清单只有 1 条 in_progress')
  else bad('in_progress 重复计数：' + n + ' 条')
  // 而且必须是那条待办，不是目录
  const active = t.find((x) => x.status === 'in_progress')
  if (active && active.content.endsWith('/ t')) ok('报 in_progress 的是最底层待办')
  else bad('报 in_progress 的不是待办：' + (active && active.content))
}

// ── 3. 目录层不许撒谎 ──
// 改坏方式：状态回落到 statusMap[ph.status] → 这条红（会报 completed）
head('3  阶段标 done 但明细没勾 → 不报 completed')
{
  const t = toDshTodos(P([{
    id: 'p1', name: 'C', status: 'done', tasks: [
      { id: 't1', name: 'z', status: 'done', todos: [{ id: 'd1', text: '没做', done: false }] },
    ],
  }]))
  const dir = t.find((x) => x.content === 'C')
  if (dir && dir.status !== 'completed') ok('目录不报 completed（实际 ' + dir.status + '）')
  else bad('信了标签，明细没勾却报 completed')
  const leaf = t.find((x) => x.content.endsWith('/ 没做'))
  if (leaf && leaf.status === 'pending') ok('那条没勾的待办仍是 pending')
  else bad('没勾的待办状态不对：' + (leaf && leaf.status))
}

// ── 4. 真做完要报 completed ──
head('4  全做完时每一层都报 completed')
{
  const t = toDshTodos(P([{
    id: 'p1', name: 'D', status: 'done', tasks: [
      { id: 't1', name: 'w', status: 'done', todos: [{ id: 'd1', text: '做了', done: true }] },
    ],
  }]))
  if (t.every((x) => x.status === 'completed')) ok('每层都是 completed')
  else bad('还有非 completed：' + t.map((x) => x.status).join(','))
}

// ── 5. 边界 ──
head('5  空计划与脏数据不炸')
{
  const e = toDshTodos(P([]))
  if (Array.isArray(e) && e.length === 0) ok('空计划 → 空数组')
  else bad('空计划异常')
  // plan 文件是可以手改的，写进 null 不该让整条链路崩
  let dirty = null
  try {
    dirty = toDshTodos({ goal: 'g', phases: [null, { id: 'p1', name: '', tasks: null }, { id: 'p2', name: 'X', tasks: [null, { name: '' }] }] })
    ok('脏数据不抛异常（产出 ' + dirty.length + ' 条）')
  } catch (err) {
    bad('脏数据炸了：' + err.message)
  }
}

// ── 6. 映射结果必须能被宿主接受（整体验收）──
head('6  任意合法 plan 的映射都能过宿主校验')
{
  const cases = [
    P([]),
    P([{ id: 'p1', name: 'A', status: 'done', tasks: [] }]),
    P([{ id: 'p1', name: '同名', status: 'pending', tasks: [] },
       { id: 'p2', name: '同名', status: 'pending', tasks: [] },
       { id: 'p3', name: '同名', status: 'pending', tasks: [] }]),
    P([{ id: 'p1', name: 'A', status: 'in_progress', tasks: [
      { id: 't1', name: 'x', status: 'in_progress', todos: [
        { id: 'd1', text: 't', done: false }, { id: 'd2', text: 't', done: true }] },
    ]}]),
  ]
  let n = 0
  for (const c of cases) {
    try { nativeAccepts(toDshTodos(c), true); n++ }
    catch (e) { bad('第 ' + (cases.indexOf(c) + 1) + ' 个用例被拒：' + e.message) }
  }
  if (n === cases.length) ok(cases.length + ' 个用例全部通过宿主校验')
}

console.log('\n' + (fail === 0
  ? '映射约束 6 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
