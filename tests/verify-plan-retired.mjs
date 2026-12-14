// 2026-12-14：DSH 0.3.0 带来官方 @deepseek-ai/dsh-timeline 后，pipem 的 plan_* 默认退役。
// 判据：Config 解析空对象后 planTool 必须是 false（默认不注册那 7 个工具），
// 否则模型会同时看到 Timeline 和 plan_* 两棵活跃的树。
// 同时保留：显式打开 planTool 时代码路径仍在（不是删代码），planSyncToTodo 仍默认关。
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'
import { pathToFileURL as pathURL } from 'node:url'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const { Config } = await import(pathURL(pathResolve(PKG, 'lib/index.js')).href)

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }

const def = Config({})
console.log('  Config({}) → planTool =', def.planTool, '| planSyncToTodo =', def.planSyncToTodo)

if (def.planTool === false) ok('planTool 默认 false：默认不注册 plan_* 工具')
else bad('planTool 默认不是 false：' + def.planTool)

if (def.planSyncToTodo === false) ok('planSyncToTodo 默认 false，不会去碰原生 todo')
else bad('planSyncToTodo 默认不是 false')

const on = Config({ planTool: true })
if (on.planTool === true) ok('显式 planTool:true 仍能打开（旧会话可回退）')
else bad('显式打开失败')

// 反向对照：开关文档里不应再宣传成活跃主功能
const src = (await import('node:fs')).readFileSync(pathResolve(PKG, 'lib/index.js'), 'utf8')
if (/planTool:\s*z\.boolean\(\)\.default\(false\)/.test(src)) ok('源码里默认值确实是 default(false)')
else bad('源码默认值不是 false')

console.log('\n' + (fail === 0 ? '计划工具退役 2 组全过' : fail + ' 条不成立'))
process.exit(fail === 0 ? 0 : 1)
