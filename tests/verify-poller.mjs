// 验 makePoller 的退避与可见性：真跑一段计时，数请求次数。
// 不读代码猜，数实际调用。
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const i = src.indexOf('    function makePoller(')
const j = src.indexOf('    // 路由基址。')
if (i < 0 || j < 0) { console.log('FAIL 抠不到 makePoller'); process.exit(1) }
const fnSrc = src.slice(i, j)

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, d) => { fails++; console.log('  \u2717 ' + n + (d === undefined ? '' : '  → ' + d)) }
const head = (t) => console.log('\n== ' + t + ' ==')

function build(visibility) {
  const doc = {
    visibilityState: visibility,
    listeners: {},
    addEventListener(ev, f) { (this.listeners[ev] = this.listeners[ev] || []).push(f) },
    removeEventListener(ev, f) {
      const a = this.listeners[ev]
      if (a) this.listeners[ev] = a.filter((x) => x !== f)
    },
    fire(ev) { (this.listeners[ev] || []).forEach((f) => f()) },
  }
  // 用真实的 setTimeout，但缩到毫秒级以便快跑
  const f = new Function('document', 'setTimeout', 'clearTimeout',
    fnSrc.replace(/const BASE = 5000/, 'const BASE = 5')
           .replace(/const MAX = 60000/, 'const MAX = 80') +
    '\n return makePoller')
  return { makePoller: f(doc, setTimeout, clearTimeout), doc }
}

head('1  正常情况：成功时按基准间隔轮询')
{
  const { makePoller } = build('visible')
  let calls = 0
  const ctl = makePoller(
    async () => { calls++; return { ok: 1 } },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 60))
  ctl.stop()
  console.log('  60ms 内（基准 5ms）请求:', calls, '次')
  if (calls >= 5 && calls <= 20) ok('成功时正常轮询（不退避）')
  else bad('轮询频率不对', calls)
}

head('2  全失败：必须指数退避，次数明显减少')
{
  const { makePoller } = build('visible')
  let calls = 0
  const ctl = makePoller(
    async () => { calls++; throw new Error('路由挂了') },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 200))
  ctl.stop()
  // 不退避的话 200ms / 5ms = 40 次
  console.log('  200ms 内全失败，请求:', calls, '次（不退避会是 40 次）')
  if (calls < 20) ok('失败时明显退避了（' + calls + ' < 20）')
  else bad('没有退避', calls)
}

head('3  从失败恢复：成功一次就回到基准间隔')
{
  const { makePoller } = build('visible')
  let calls = 0
  let fail = true
  const ctl = makePoller(
    async () => { calls++; if (fail) throw new Error('挂'); return {} },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 60))
  const afterFail = calls
  fail = false
  await new Promise((r) => setTimeout(r, 200))
  const afterOk = calls - afterFail
  ctl.stop()
  console.log('  失败阶段:', afterFail, '次 | 恢复后 200ms:', afterOk, '次')
  if (afterOk > afterFail) ok('恢复后频率回升（' + afterOk + ' > ' + afterFail + '）')
  else bad('恢复后没回到基准', afterOk + ' vs ' + afterFail)
}

head('4  页面隐藏时停表')
{
  const { makePoller, doc } = build('hidden')
  let calls = 0
  const ctl = makePoller(
    async () => { calls++; return {} },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 80))
  ctl.stop()
  console.log('  隐藏状态下 80ms 内请求:', calls, '次')
  if (calls <= 2) ok('隐藏时基本不发请求（' + calls + ' 次）')
  else bad('隐藏时还在轮询', calls)
}

head('5  从隐藏变可见：立刻补一次')
{
  const { makePoller, doc } = build('hidden')
  let calls = 0
  const ctl = makePoller(
    async () => { calls++; return {} },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 40))
  const before = calls
  doc.visibilityState = 'visible'
  doc.fire('visibilitychange')
  await new Promise((r) => setTimeout(r, 30))
  const after = calls - before
  ctl.stop()
  console.log('  变可见前:', before, '次 | 变可见后 30ms:', after, '次')
  if (after >= 1) ok('变可见时补了请求')
  else bad('变可见后没补请求', after)
}

head('6  stop 之后彻底停')
{
  const { makePoller } = build('visible')
  let calls = 0
  const ctl = makePoller(
    async () => { calls++; return {} },
    () => {}, () => {}, () => true,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 30))
  ctl.stop()
  const atStop = calls
  await new Promise((r) => setTimeout(r, 60))
  console.log('  stop 时:', atStop, '次 | stop 后 60ms 新增:', calls - atStop, '次')
  if (calls === atStop) ok('stop 后不再请求')
  else bad('stop 后还在跑', calls - atStop)
}

head('7  卸载后（isAlive 为 false）不再请求')
{
  const { makePoller } = build('visible')
  let calls = 0
  let alive = true
  const ctl = makePoller(
    async () => { calls++; return {} },
    () => {}, () => {}, () => alive,
  )
  ctl.start()
  await new Promise((r) => setTimeout(r, 30))
  alive = false
  const at = calls
  await new Promise((r) => setTimeout(r, 60))
  ctl.stop()
  console.log('  卸载时:', at, '次 | 之后新增:', calls - at, '次')
  if (calls - at <= 1) ok('卸载后最多漏一次在途请求')
  else bad('卸载后还在跑', calls - at)
}

console.log('\n' + (fails === 0 ? 'poller 7 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
