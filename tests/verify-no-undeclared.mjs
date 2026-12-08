// 未声明标识符检查。
//
// 为什么需要这个（2026-12-07 的事故）：
// 我加 planSyncToTodo 开关时写成了 cfg.planSyncToTodo，
// 而整个文件根本没有 cfg 这个变量（只有 config）。
// 这一行抛 ReferenceError → 整个 agent.ctx.inject 回调中断 →
// **所有按会话装的工具全部丢失**：pipem_* / plan_* / heart_* 一起没了。
// 只有挂在插件级的 bash 还在。
//
// 表现出来是：「插件 enabled、bash 能用、但工具表里一个都没有」。
// 复盘时看到 bash 正常，一度以为插件是好的——部分能用不等于整体能用。
//
// 插件里原本那段自检只扫 agent/pre-step 一小段、suspects 是硬编码的 8 个名字，
// 所以完全没抓到 cfg。这里改成扫整份源码、声明自动提取。
//
// 判据：可疑列表必须为空。误报靠「剥掉注释和字符串」消除，不靠白名单硬压。
import fs from 'node:fs'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

// 剥掉注释和字符串字面量。
//
// 关键：**先剥字符串，再剥注释**。反过来会出错——
// 源码里有 `src.indexOf('// ── 周期性注入 guard', ...)` 这种字符串，
// 里面的 `//` 会被行尾注释正则当成注释起点，从那里一路截到行尾，
// 后面的引号配对全乱，整份文件从那里开始被当成字符串吞掉。
// 我第一次就是反着写的，输出从 1515 行塌成 403 行，
// 而检测结果还「看起来在工作」（报了 4 个残留），特别有欺骗性。
//
// 用一个状态机一次走完，遇到字符串就整段跳过，遇到注释就整段跳过。
function stripCommentsAndStrings(src) {
  let out = ''
  let i = 0
  const n = src.length

  while (i < n) {
    const ch = src[i]

    // 块注释
    if (ch === '/' && src[i + 1] === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }

    // 行注释
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
      out += ' '
      continue
    }

    // 模板串（含 ${} 嵌套）
    if (ch === '`') {
      i++
      let depth = 0
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') { depth++; i += 2; continue }
        if (src[i] === '}' && depth > 0) { depth--; i++; continue }
        if (src[i] === '`' && depth === 0) { i++; break }
        i++
      }
      out += '""'
      continue
    }

    // 单/双引号串
    if (ch === "'" || ch === '"') {
      const q = ch
      i++
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === q) { i++; break }
        i++
      }
      out += '""'
      continue
    }

    out += ch
    i++
  }
  return out
}

const BUILTINS = new Set([
  'process', 'console', 'JSON', 'Math', 'Date', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'Promise', 'Map', 'Set', 'WeakMap', 'Error', 'TypeError', 'RangeError', 'RegExp', 'Symbol', 'Buffer',
  'require', 'module', 'exports', 'globalThis', 'window', 'document', 'URL', 'fetch',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'structuredClone',
  'parseInt', 'parseFloat', 'isNaN', 'encodeURIComponent', 'decodeURIComponent',
  'AbortController', 'TextEncoder', 'TextDecoder', 'crypto', 'performance', 'queueMicrotask',
])

function scan(src) {
  const clean = stripCommentsAndStrings(src)
  const declared = new Set()
  const addName = (n) => {
    const t = String(n ?? '').trim()
    if (/^[A-Za-z_$][\w$]*$/.test(t)) declared.add(t)
  }

  for (const m of clean.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) addName(m[1])
  for (const m of clean.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) addName(part.split(':').pop().replace(/=.*/, ''))
  }
  for (const m of clean.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)/g)) addName(m[1])
  for (const m of clean.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) addName(m[1])
  for (const m of clean.matchAll(/\bimport\s+\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) addName(part.split(/\s+as\s+/).pop())
  }
  for (const m of clean.matchAll(/\bimport\s+([A-Za-z_$][\w$]*)\s+from/g)) addName(m[1])
  // 带括号的箭头函数参数
  for (const m of clean.matchAll(/\(([^()]*)\)\s*=>/g)) {
    for (const part of m[1].split(',')) addName(part.split('=')[0])
  }
  // 单参数箭头函数
  for (const m of clean.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*=>/g)) addName(m[1])
  // catch
  for (const m of clean.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) addName(m[1])
  // for-of / for-in
  for (const m of clean.matchAll(/\bfor\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) addName(m[1])
  // 普通函数声明参数
  for (const m of clean.matchAll(/function\s+[A-Za-z_$][\w$]*\s*\(([^)]*)\)/g)) {
    for (const part of m[1].split(',')) addName(part.split('=')[0])
  }
  // 对象方法简写：`name(args) {` —— 工具定义里的 execute/parameters 都是这种
  for (const m of clean.matchAll(/(?:^|[\s,{])(?:async\s+)?[A-Za-z_$][\w$]*\s*\(([^()]*)\)\s*\{/g)) {
    for (const part of m[1].split(',')) addName(part.split('=')[0])
  }

  const suspicious = new Map()
  for (const m of clean.matchAll(/(?<![.\w$])([a-z][A-Za-z0-9_$]{1,5})\.([A-Za-z_$][\w$]*)/g)) {
    const id = m[1]
    if (declared.has(id) || BUILTINS.has(id)) continue
    if (!suspicious.has(id)) suspicious.set(id, new Set())
    suspicious.get(id).add(m[2])
  }
  return { declared, suspicious }
}

head('1  index.js 里不能有未声明的标识符')
{
  const src = fs.readFileSync(pathResolve(PKG, 'lib/index.js'), 'utf8')
  const { declared, suspicious } = scan(src)
  console.log('  声明了', declared.size, '个标识符；可疑', suspicious.size, '个')
  if (suspicious.size === 0) ok('没有未声明的成员访问')
  else for (const [id, members] of suspicious) bad('未声明: ' + id + '.' + [...members].join(' / '))
  // 尺子自证：解析出来的声明数不能太少，否则说明扫描器根本没跑
  if (declared.size > 50) ok('声明解析正常（' + declared.size + ' 个）')
  else bad('声明数只有 ' + declared.size + '，扫描器坏了')
}

head('2  已知事故必须能被抓出来（校准）')
{
  // 把真实事故塞进一段假代码，扫描器必须报它。
  // 这是「喂已知样本」：命中 0 且候选 0 是尺子坏。
  const sample = [
    'const config = {}',
    'export async function apply(ctx, config = {}) {',
    '  for (const tool of planTools(store, { syncToTodo: cfg.planSyncToTodo === true })) c.tools.register(tool)',
    '}',
  ].join('\n')
  const { suspicious } = scan(sample)
  if (suspicious.has('cfg')) ok('能抓到 cfg.planSyncToTodo（校准通过）')
  else bad('抓不到已知事故，扫描器坏了')
}

head('3  正常代码不许误报')
{
  const sample = [
    "import { readFileSync } from 'node:fs'",
    'const config = { planSyncToTodo: false }',
    'export function apply(ctx, config = {}) {',
    '  const planStore = makeStore()',
    '  ctx.logger.info("x")',
    '  if (config.planSyncToTodo === true) {',
    '    for (const tool of planTools(planStore, { syncToTodo: true })) ctx.tools.register(tool)',
    '  }',
    '  const t = `a ${config.x} b`',
    '  return planStore',
    '}',
  ].join('\n')
  const { suspicious } = scan(sample)
  const noise = [...suspicious.keys()].filter((k) => !['planTools', 'makeStore'].includes(k))
  if (noise.length === 0) ok('干净代码零误报')
  else bad('误报：' + noise.join(', '))
}

head('4  注释和字符串里的文件名不算变量')
{
  const sample = [
    '// 它写 notes.jsonl，也读 trace.jsonl',
    "const p = 'bash.exe'",
    'const q = "probe.jsonl"',
    'const r = `plan.json 和 alpha.js`',
    'const real = 1',
  ].join('\n')
  const { suspicious } = scan(sample)
  if (suspicious.size === 0) ok('注释/字符串里的 xxx.js、xxx.jsonl 都被剥掉了')
  else bad('误报：' + [...suspicious.keys()].join(', '))
}

console.log('\n' + (fail === 0
  ? '未声明标识符检查 4 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
