// 一键跑全套。之前每次都是手写 for 循环、手抄输出，
// 漏跑一个自己也不知道。这里把「跑了哪些、各多少条、最后一条是什么」固定下来。
//
// 判据（ta 2026-12-01 定的）：说「测试通过」必须能说出跑了多少条、最后一条是什么。
// 只说全绿不说数量，不算证据。
import { execFileSync } from 'node:child_process'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir } from 'node:path'

// 用当前 node 可执行文件和脚本自己所在的目录，不硬编码。
// 这样在 E: 盘、C 盘、CI 里都能跑。
const NODE = process.execPath
const DIR = pathDir(fileURL(import.meta.url))

const SUITES = [
  'verify-plan-store.mjs',
  'verify-plan-tools.mjs',
  'verify-plan-scoped.mjs',
  'verify-metrics.mjs',
  'verify-client.mjs',
  'verify-theme-tokens.mjs',
  'verify-subagent-guard.mjs',
  'verify-dsh-bridge.mjs',
  'verify-todo-mapping.mjs',
  'verify-sync-switch.mjs',
  'verify-no-undeclared.mjs',
  'verify-systems-bridge.mjs',
  'verify-hardlinks.mjs',
  'verify-install-trace.mjs',
  'abuse-plan-store.mjs',
  'verify-plan-retired.mjs',
  'verify-compaction-resume.mjs',
  'verify-learning-runtime.mjs',
  'verify-prompt-format.mjs',
  'verify-audit-2026-12-30.mjs',
  'verify-star-map.mjs',
  'verify-star-client.mjs',
  'verify-star-route.mjs',
  'verify-heart-presets.mjs',
]

let failed = 0
const rows = []
for (const f of SUITES) {
  let out = ''
  let code = 0
  try {
    out = execFileSync(NODE, [f], { cwd: DIR, encoding: 'utf8', timeout: 120000 })
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '')
    code = e.status ?? 1
  }
  const lines = out.trim().split('\n').filter(Boolean)
  // 最后一行通常是「N 组全过」或「K 项不成立」——这就是"最后一条是什么"
  const last = lines.length ? lines[lines.length - 1] : '(无输出)'
  // 数断言：带 ✓ / ✗ 的行
  const pass = lines.filter((l) => l.includes('✓')).length
  const failn = lines.filter((l) => l.includes('✗')).length
  if (code !== 0 || failn > 0) failed++
  rows.push({ f, code, pass, failn, last })
}

const w = Math.max(...rows.map((r) => r.f.length))
for (const r of rows) {
  const flag = r.code === 0 && r.failn === 0 ? '✓' : '✗'
  console.log(
    flag + ' ' + r.f.padEnd(w) +
    '  ' + String(r.pass).padStart(3) + ' 项通过' +
    (r.failn ? ' / ' + r.failn + ' 项失败' : '') +
    '   ' + r.last,
  )
}

const totalPass = rows.reduce((a, r) => a + r.pass, 0)
const totalFail = rows.reduce((a, r) => a + r.failn, 0)
console.log('\n共 ' + SUITES.length + ' 个套件，' + totalPass + ' 项断言通过' +
  (totalFail ? '，' + totalFail + ' 项失败' : '') + '，' + failed + ' 个套件不通过')
// 最后一条也说清楚，方便核对不是空跑
console.log('最后一个套件：' + rows[rows.length - 1].f + ' → ' + rows[rows.length - 1].last)
process.exit(failed === 0 ? 0 : 1)
