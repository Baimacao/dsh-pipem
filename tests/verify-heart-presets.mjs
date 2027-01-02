// 吸收 dsh-heart 0.4.0（2027-01-02）的隐私修复验收：
// superagent 等插件开的干活会话也是普通会话，不排除就会把心事本当成本机主人泄漏进对外上下文。
// 判据：默认跳过 worker/router 两个预设；子智能体仍跳过；普通会话照常挂；
// 投影里切换过预设时以投影为准；源码在 agent-preset/selected 时重新判断挂/卸。
import fs from 'node:fs'
import { Config, shouldMountAgent, presetOf, DEFAULT_SKIP_PRESETS } from '../lib/index.js'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : ' \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

head('1  Config 默认值与自定义')
const def = Config({})
console.log('  skipPresets 默认:', JSON.stringify(def.skipPresets))
if (Array.isArray(def.skipPresets) && def.skipPresets.includes('dsh-superagent-worker') && def.skipPresets.includes('dsh-superagent-router')) ok('默认跳过 worker / router 两个预设')
else bad('默认 skipPresets 不对', JSON.stringify(def.skipPresets))
if (def.skipPresets.length === DEFAULT_SKIP_PRESETS.length) ok('默认列表长度 = ' + DEFAULT_SKIP_PRESETS.length)
else bad('默认列表长度不对')
const custom = Config({ skipPresets: ['my-worker'] })
if (Array.isArray(custom.skipPresets) && custom.skipPresets.length === 1 && custom.skipPresets[0] === 'my-worker') ok('显式 skipPresets 可覆盖默认')
else bad('自定义 skipPresets 不生效', JSON.stringify(custom.skipPresets))

head('2  挂载判定：普通会话挂，子智能体/干活预设不挂')
const mk = (extra) => ({ id: 'session-test', session: { header: {} }, ...extra })
const normal = { id: 'session-normal', session: { header: {} } }
const worker = { id: 'session-worker', session: { header: { agentPreset: 'dsh-superagent-worker' } } }
const router = { id: 'session-router', session: { header: { agentPreset: 'dsh-superagent-router' } } }
const other = { id: 'session-other', session: { header: { agentPreset: 'standard' } } }
const sub = { id: 'session-sub', session: { header: { origin: 'subagent' } } }
if (shouldMountAgent(normal) === true) ok('普通本机会话照常挂心事本')
else bad('普通会话被误排除')
if (shouldMountAgent(other) === true) ok('其它预设（standard）照常挂')
else bad('非排除预设被误排除')
if (shouldMountAgent(worker) === false) ok('agentPreset = dsh-superagent-worker 不挂')
else bad('superagent worker 没有被排除')
if (shouldMountAgent(router) === false) ok('agentPreset = dsh-superagent-router 不挂')
else bad('superagent router 没有被排除')
if (shouldMountAgent(sub) === false) ok('子智能体仍不挂')
else bad('子智能体被挂上了')
if (shouldMountAgent(worker, ['custom-only']) === true) ok('自定义 skipPresets 后旧默认不再生效（配置是权威）')
else bad('自定义 skipPresets 没有覆盖默认')
if (shouldMountAgent({ session: { header: { agentPreset: 'custom-only' } } }, ['custom-only']) === false) ok('自定义排除预设生效')
else bad('自定义排除预设没生效')

head('3  会话切换预设：投影优先于会话头')
const projections = { stateOf: (_session, key) => (key === 'agentPreset' ? 'dsh-superagent-worker' : undefined) }
const switched = { id: 'session-sw', session: { header: { agentPreset: 'standard' } } }
if (presetOf(switched, projections) === 'dsh-superagent-worker') ok('presetOf 优先读 sessionProjections')
else bad('presetOf 没优先读投影')
if (shouldMountAgent(switched, DEFAULT_SKIP_PRESETS, projections) === false) ok('网页预设被换回 superagent-worker 时不再挂心事本')
else bad('投影显示 worker 却仍挂心事本')
const switchedBack = { id: 'session-sw2', session: { header: { agentPreset: 'dsh-superagent-worker' } } }
if (shouldMountAgent(switchedBack, DEFAULT_SKIP_PRESETS, { stateOf: () => 'standard' }) === true) ok('切回普通预设时重新允许挂载')
else bad('切回普通预设后没有恢复')
const badProj = { stateOf() { throw new Error('no projection') } }
if (presetOf(other, badProj) === 'standard') ok('投影读取异常时回退到会话头')
else bad('投影异常回退失败')

head('4  源码接线：预设变更事件会挂/卸')
const src = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
if (src.includes("ctx.on('agent-preset/selected'") && src.includes('shouldMountAgent(agent, skipPresets')) ok('agent-preset/selected 监听已接入 install 判定')
else bad('预设变更监听缺失')
if (src.includes('const skipPresets = Array.isArray(config.skipPresets)') && src.includes('DEFAULT_SKIP_PRESETS')) ok('配置的 skipPresets 真正参与判定')
else bad('skipPresets 配置没有参与判定')

console.log('\n' + (fails === 0 ? '心事本预设隐私 4 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
