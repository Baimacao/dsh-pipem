// plan_* 工具端到端：真的把工具跑起来，不是只看文件语法。
// 需要桩掉 @deepseek-ai/dsh-tools 的 defineTool（宿主注入，本地没有）。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// 先给 defineTool 做桩，放进一个临时的 node_modules
const stubRoot = path.join(os.tmpdir(), 'plan-tools-stub-' + Date.now())
const scope = path.join(stubRoot, 'node_modules', '@deepseek-ai', 'dsh-tools')
fs.mkdirSync(scope, { recursive: true })
fs.writeFileSync(path.join(scope, 'package.json'), JSON.stringify({
  name: '@deepseek-ai/dsh-tools', type: 'module', main: 'index.mjs', exports: './index.mjs',
}))
fs.writeFileSync(path.join(scope, 'index.mjs'), 'export function defineTool(d) { return d }\n')

// 也把 schemas.js 依赖的东西拉进来（它只导出常量，应该没问题）
const { PlanStore, toTree } = await import('file:///E:/DSH/vendor/dsh-pipem/lib/plan-store.js')
const { planTools } = await import('file:///E:/DSH/vendor/dsh-pipem/lib/plan-tools.js' + '?t=' + Date.now())

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const dir = path.join(os.tmpdir(), 'plan-tools-test-' + Date.now())
const store = new PlanStore(dir)
const tools = planTools(store)
const byName = new Map(tools.map((t) => [t.name, t]))

// ── 1. 六个工具都在，名字对 ─────────────────────────────
head('1  六个工具都注册了')
const want = ['plan_view', 'plan_goal', 'plan_phase', 'plan_task', 'plan_todo', 'plan_status']
console.log('  实际:', tools.map((t) => t.name).join(', '))
if (want.every((n) => byName.has(n))) ok('六个都在')
else bad('缺: ' + want.filter((n) => !byName.has(n)).join(','))

// ── 2. 每个工具都有 description 和 parameters ───────────
head('2  每个工具都有描述和参数表（缺了模型不知道为什么用）')
let missing = 0
for (const t of tools) {
  if (!t.description || t.description.length < 10) { bad(t.name + ' 没有描述'); missing++ }
  if (!t.parameters) { bad(t.name + ' 没有 parameters'); missing++ }
}
if (missing === 0) ok('六个都有描述和参数')

// ── 3. plan_goal ────────────────────────────────────────
head('3  plan_goal 设目标')
const r3 = await byName.get('plan_goal').execute({ goal: '把任务计划做出来' }, {})
console.log('  返回前两行:', r3.text.split('\n').slice(0, 2).join(' / '))
if (store.read().goal === '把任务计划做出来') ok('目标写进去了')
else bad('目标没写进去')

// ── 4. plan_phase ───────────────────────────────────────
head('4  plan_phase 加阶段')
const r4 = await byName.get('plan_phase').execute({ name: '探查上游' }, {})
const phases = store.read().phases
if (phases.length === 1 && phases[0].name === '探查上游') ok('阶段加进去了，id=' + phases[0].id)
else bad('阶段没加对')
// 返回里应该带上整棵树
if (/探查上游/.test(r4.text) && /Malkuth/.test(r4.text)) ok('返回值里带了树（含质点名）')
else bad('返回值没带树')

// ── 5. plan_task / plan_todo ────────────────────────────
head('5  plan_task 和 plan_todo')
await byName.get('plan_task').execute({ phaseId: 'p1', name: '读源码判断质量' }, {})
await byName.get('plan_todo').execute({ phaseId: 'p1', taskId: 't1', text: '拉文件树' }, {})
const t = store.read().phases[0].tasks[0]
if (t && t.name === '读源码判断质量') ok('任务加进去了')
else bad('任务没加进去')
if (t.todos.length === 1 && t.todos[0].text === '拉文件树') ok('待办加进去了')
else bad('待办没加进去')

// ── 6. plan_status 勾待办 ───────────────────────────────
head('6  plan_status 勾待办')
await byName.get('plan_status').execute({ phaseId: 'p1', taskId: 't1', todoId: 'd1', checked: true }, {})
if (store.read().phases[0].tasks[0].todos[0].done === true) ok('待办勾上了')
else bad('待办没勾上')
// 取消
await byName.get('plan_status').execute({ phaseId: 'p1', taskId: 't1', todoId: 'd1', checked: false }, {})
if (store.read().phases[0].tasks[0].todos[0].done === false) ok('能取消勾选')
else bad('取消失败')

// ── 7. 非法状态要被工具自己说出来 ───────────────────────
head('7  非法状态：工具不抛异常，要把错误写在返回文本里')
const r7 = await byName.get('plan_status').execute({ phaseId: 'p1', status: '做完了' }, {})
console.log('  返回:', r7.text.split('\n')[0])
if (/出错/.test(r7.text) && /pending|in_progress|blocked|done/.test(r7.text)) ok('错误说清了，还告诉合法值')
else bad('错误没写清', r7.text.slice(0, 80))

// ── 8. 不存在的 id 也要说清楚 ───────────────────────────
head('8  不存在的阶段 id')
const r8 = await byName.get('plan_task').execute({ phaseId: 'p999', name: 'x' }, {})
if (/出错/.test(r8.text) && /p999/.test(r8.text)) ok('说了是哪个 id 不存在')
else bad('没说清', r8.text.slice(0, 80))

// ── 9. plan_view 能看到全部四层 ─────────────────────────
head('9  plan_view 的输出包含四层')
const r9 = await byName.get('plan_view').execute({}, {})
console.log('  ---- 输出 ----')
console.log(r9.text.split('\n').map((l) => '  | ' + l).join('\n'))
const hasAll = /目标/.test(r9.text) && /进度/.test(r9.text) && /探查上游/.test(r9.text) && /读源码判断质量/.test(r9.text) && /拉文件树/.test(r9.text)
if (hasAll) ok('目标/进度/阶段/任务/待办全在')
else bad('有层没显示')

// ── 10. 从下往上的顺序对（第 1 个阶段 = Malkuth）────────
head('10  十质点顺序：第 1 个阶段在最下')
const r10 = await byName.get('plan_view').execute({}, {})
const sealLine = r10.text.split('\n').find((l) => l.includes('探查上游'))
console.log('  阶段那一行:', sealLine?.trim())
if (sealLine && /\[Malkuth\/王国\]/.test(sealLine)) ok('第 1 个阶段对上了 Malkuth')
else bad('质点对应错了')

// ── 11. 阶段标 done 会收尾下面的 ────────────────────────
head('11  阶段标 done，下面的待办一并收尾')
await byName.get('plan_status').execute({ phaseId: 'p1', status: 'done' }, {})
const p11 = store.read().phases[0]
console.log('  阶段状态:', p11.status, '| 待办:', p11.tasks[0].todos.map((d) => d.done).join(','))
if (p11.status === 'done' && p11.tasks[0].todos.every((d) => d.done)) ok('收尾了')
else bad('没收尾')

try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
try { fs.rmSync(stubRoot, { recursive: true, force: true }) } catch {}

console.log('\n' + (fails === 0 ? '工具层 11 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
