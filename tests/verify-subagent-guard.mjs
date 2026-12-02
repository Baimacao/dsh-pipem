// 路径相对本文件解析：仓库搬家、换盘都能跑。
// 原来是硬编码 E:/DSH/vendor/dsh-pipem，只能在那一台那一个目录下工作。
// 用 pathToFileURL 是因为 Windows 上 file:// 后面必须跟规范的盘符路径。
import { pathToFileURL as pathURL } from 'node:url'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'
const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const asUrl = (rel) => pathURL(pathResolve(PKG, rel)).href
// 验子智能体守卫：真调工具，看子智能体是否被拒、主智能体是否照常。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { PlanStore } = await import(asUrl('lib/plan-store.js'))
const { planTools } = await import(asUrl('lib/plan-tools.js'))

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, d) => { fails++; console.log('  \u2717 ' + n + (d === undefined ? '' : '  → ' + d)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'))
const store = new PlanStore(dir)
const tools = planTools(store)
const byName = new Map(tools.map((t) => [t.name, t]))

// 造三种身份
const mainAgent = { id: 'session-main', session: { header: { origin: 'root' } }, options: {} }
const subAgent = { id: 'session-sub', session: { header: { origin: 'subagent' } }, options: {} }
const deepAgent = { id: 'session-deep', session: { header: { delegationDepth: 2 } }, options: {} }
const noAgent = undefined

head('1  工具数量与名字')
{
  console.log('  注册的工具:', tools.map((t) => t.name).join(', '))
  if (tools.length === 7) ok('七件工具都在')
  else bad('工具数不对', tools.length)
  const need = ['plan_view', 'plan_goal', 'plan_phase', 'plan_task', 'plan_todo', 'plan_status']
  const missing = need.filter((n) => !byName.has(n))
  if (missing.length === 0) ok('名字齐全')
  else bad('缺工具', missing.join(','))
}

head('2  主智能体：照常能用')
{
  const r = await byName.get('plan_goal').execute({ goal: '主智能体设的目标' }, { agent: mainAgent })
  console.log('  返回:', String(r.text).slice(0, 60))
  const saved = store.read('session-main').goal
  if (saved === '主智能体设的目标') ok('主智能体写入成功')
  else bad('主智能体没写进去', saved)
  if (!String(r.text).includes('只属于主智能体')) ok('没有误伤主智能体')
  else bad('主智能体被守卫拦了')
}

head('3  子智能体：必须被拒且不写入')
{
  const before = JSON.stringify(store.read('session-sub'))
  const r = await byName.get('plan_goal').execute({ goal: '子智能体想改' }, { agent: subAgent })
  const after = JSON.stringify(store.read('session-sub'))
  const msg = String(r.text)
  console.log('  返回:', msg.slice(0, 80))
  if (msg.includes('只属于主智能体')) ok('返回了拒绝说明')
  else bad('没有拒绝说明', msg.slice(0, 60))
  if (before === after) ok('没有产生任何写入')
  else bad('子智能体写进去了')
}

head('4  深度委派也算子智能体')
{
  const r = await byName.get('plan_goal').execute({ goal: '深层的想改' }, { agent: deepAgent })
  const msg = String(r.text)
  console.log('  返回:', msg.slice(0, 60))
  if (msg.includes('只属于主智能体')) ok('delegationDepth>0 被认成子智能体')
  else bad('深层委派漏过去了')
  if (store.read('session-deep').goal === '') ok('深层委派也没写进去')
  else bad('深层写了', store.read('session-deep').goal)
}

head('5  七件工具全部都有守卫（不能漏）')
{
  let leaked = 0
  const writes = [
    ['plan_goal', { goal: 'x' }],
    ['plan_phase', { name: 'x' }],
    ['plan_task', { phaseId: 'p1', name: 'x' }],
    ['plan_todo', { phaseId: 'p1', taskId: 't1', text: 'x' }],
    ['plan_status', { phaseId: 'p1', status: 'done' }],
    // plan_link 是 2026-12-02 新加的，也必须被守住——
    // 它改的是耦合关系，子智能体改它会把主会话的树画歪
    ['plan_link', { phaseId: 'p1', targetId: 'p2', mode: 'add' }],
  ]
  for (const [name, args] of writes) {
    const r = await byName.get(name).execute(args, { agent: subAgent })
    const blocked = String(r.text).includes('只属于主智能体')
    console.log(`  ${name}: ${blocked ? '拦住' : '放过'}`)
    if (!blocked) leaked++
  }
  if (leaked === 0) ok('六个写工具全部拦住（含 plan_link）')
  else bad(leaked + ' 个写工具漏了')

  // 读工具也该拦：子智能体不该看到主会话的计划结构
  const rv = await byName.get('plan_view').execute({}, { agent: subAgent })
  const rvBlocked = String(rv.text).includes('只属于主智能体')
  console.log('  plan_view:', rvBlocked ? '拦住' : '放过')
  if (rvBlocked) ok('读工具也拦')
  else bad('plan_view 没拦')
}

head('6  没有 agent 时放行（不因守卫把工具锁死）')
{
  const r = await byName.get('plan_goal').execute({ goal: '无身份' }, { agent: noAgent })
  console.log('  返回:', String(r.text).slice(0, 40))
  if (!String(r.text).includes('只属于主智能体')) ok('无身份时放行')
  else bad('无身份时被拦', String(r.text).slice(0, 40))
}

head('7  守卫不影响正常报错')
{
  // 主智能体调用一个不存在的阶段，应该拿到「没有这个阶段」而不是守卫文案
  const r = await byName.get('plan_task').execute({ phaseId: 'nope', name: 'x' }, { agent: mainAgent })
  const msg = String(r.text)
  console.log('  返回:', msg.slice(0, 60))
  if (msg.includes('没有这个阶段')) ok('业务错误正常抛出')
  else bad('业务错误被吞了', msg.slice(0, 60))
}

fs.rmSync(dir, { recursive: true, force: true })
console.log('\n' + (fails === 0 ? '子智能体守卫 7 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
