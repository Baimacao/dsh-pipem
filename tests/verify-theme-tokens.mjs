// 断言：代码里出现的每个 --dsw-* 变量，都必须是宿主真的定义过的。
//
// 为什么要有这条（2026-12-02）：
// 我写了 9 处 --dsw-alias-state-error，宿主真正叫 --dsw-alias-state-error-primary。
// 因为每处都带了回退色 var(--x, #f14c4c)，浏览器解析失败就用回退值，
// 看不出任何异常——只是主题切了不会变。这种错肉眼永远发现不了，
// 必须靠对表。
//
// 对照源（权威）：app.asar 里 dsh-client-ui-theme/lib/client.js，
// 那里定义全部 alias 变量（实测 138 个）。
// 不用 cordis_inspect 的 Theme 表——那张表只列了一部分，
// label-tertiary 在表里没有但宿主确实有，拿它当唯一依据会误报。
//
// 两个数必须分开报：扫了几个变量、几个不在表里。
// 命中 0 且候选 0 是尺子坏（没扫到东西），不是干净。
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const CLIENT = new URL('../lib/client.js', import.meta.url)
// 权威表来源：优先用显式给的探针文件，其次从当前 DSH 的 app.asar 里直接读
// dsh-client-ui-theme/lib/client.js（DSH 0.4.0-rc.1 起 _dl/asar-probe 不再固定存在）。
const THEME_SRC = process.env.PIPEM_THEME_SRC || 'E:/DSH/_dl/asar-probe/theme.js'
const TOKENS_JSON = process.env.PIPEM_TOKENS_JSON || 'E:/DSH/_dl/asar-probe/tokens-authoritative.json'

function appAsarPath() {
  if (process.env.DSH_APP_ASAR && fs.existsSync(process.env.DSH_APP_ASAR)) return process.env.DSH_APP_ASAR
  const inst = process.env.DSH_INSTALL_DIR || ''
  const m = inst.match(/^(.*?\.asar)(?:[\/]|$)/i)
  if (m && fs.existsSync(m[1])) return m[1]
  for (const c of ['E:/DSH/Desktop/resources/app.asar']) if (fs.existsSync(c)) return c
  return ''
}

// 只读 asar 头 + 单个条目，不把 240MB 整包读进内存
function readAsarEntry(asar, suffix) {
  const fd = fs.openSync(asar, 'r')
  try {
    const head = Buffer.alloc(16)
    fs.readSync(fd, head, 0, 16, 0)
    const headerSize = head.readUInt32LE(4)
    const strLen = head.readUInt32LE(12)
    const hb = Buffer.alloc(strLen)
    fs.readSync(fd, hb, 0, strLen, 16)
    const header = JSON.parse(hb.toString('utf8'))
    let found = null
    const walk = (node, prefix) => {
      for (const [k, v] of Object.entries(node.files || {})) {
        if (found) return
        const p = prefix + '/' + k
        if (v.files) walk(v, p)
        else if (p.endsWith(suffix)) found = v
      }
    }
    walk(header, '')
    if (!found) return null
    const buf = Buffer.alloc(found.size)
    fs.readSync(fd, buf, 0, found.size, 8 + headerSize + Number(found.offset))
    return buf
  } finally { fs.closeSync(fd) }
}

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

// ── 1. 拿到权威表 ────────────────────────────────────────
head('1  权威 token 表来源可用')

let authoritative = null
if (fs.existsSync(TOKENS_JSON)) {
  authoritative = new Set(JSON.parse(fs.readFileSync(TOKENS_JSON, 'utf8')))
  ok('读到缓存的 token 表（' + authoritative.size + ' 个）')
} else if (fs.existsSync(THEME_SRC)) {
  const s = fs.readFileSync(THEME_SRC, 'utf8')
  authoritative = new Set(s.match(/--dsw-alias-[a-z0-9-]+/g) || [])
  ok('从 theme.js 现扫（' + authoritative.size + ' 个）')
} else {
  const asar = appAsarPath()
  const data = asar ? readAsarEntry(asar, '/node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js') : null
  if (data) {
    const s = data.toString('utf8')
    authoritative = new Set(s.match(/--dsw-alias-[a-z0-9-]+/g) || [])
    ok('从当前 DSH 的 app.asar 现扫 theme client.js（' + authoritative.size + ' 个）')
  } else {
    bad('拿不到权威表：没有 ' + TOKENS_JSON + ' / ' + THEME_SRC + '，' +
      (asar ? 'app.asar 里也找不到 theme client.js' : '也找不到 app.asar'))
  }
}

// 尺子自证：表里必须能查到几个我确定存在的名字
if (authoritative) {
  const sanity = ['--dsw-alias-bg-base', '--dsw-alias-label-primary', '--dsw-alias-border-l1']
  const hit = sanity.filter((n) => authoritative.has(n))
  console.log('  尺子自检：抽查 3 个已知变量，命中', hit.length)
  if (hit.length === 3) ok('尺子认得已知的好变量（不是空表）')
  else bad('尺子有问题：连已知变量都查不到', hit.join(','))
}

// ── 2. 扫代码里用到的变量 ────────────────────────────────
head('2  扫 client.js 里用到的 --dsw-* 变量')

const src = fs.readFileSync(CLIENT, 'utf8')
// 只认字符串/代码里的用法：去掉单行注释，避免把注释里的坏名字算进去
const codeOnly = src
  .split('\n')
  .map((line) => {
    const i = line.indexOf('//')
    return i >= 0 ? line.slice(0, i) : line
  })
  .join('\n')

const used = [...new Set(codeOnly.match(/--dsw-[a-z0-9-]+/g) || [])].sort()
console.log('  候选变量数:', used.length)
for (const u of used) console.log('    ', u)

if (used.length === 0) {
  bad('候选数是 0——说明压根没扫到变量，是尺子坏了，不是干净')
  process.exit(1)
}

// ── 3. 逐个对表 ──────────────────────────────────────────
head('3  每个变量都必须在权威表里')

const missing = []
const matched = []
for (const name of used) {
  if (authoritative && authoritative.has(name)) matched.push(name)
  else missing.push(name)
}
console.log('  扫到:', used.length, '| 命中:', matched.length, '| 不在表里:', missing.length)

if (missing.length === 0) ok('全部 ' + used.length + ' 个变量都在宿主 token 表里')
else bad(missing.length + ' 个变量不存在（会静默用回退色，切主题不跟着变）', missing.join(', '))

// ── 4. 特别盯住曾经写错的那两个 ──────────────────────────
head('4  曾经写错的旧名字不能回来')
for (const wrong of ['--dsw-alias-state-error', '--dsw-alias-state-success', '--dsw-alias-bg-elevated']) {
  // 要按「整词」查，不然 --dsw-alias-state-error-primary 会被误判成命中
  const re = new RegExp(wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9-])')
  const found = re.test(codeOnly)
  if (found) bad('旧名字又出现了：' + wrong)
  else ok('没有旧名字 ' + wrong)
}

// ── 5. 回退色不能掩盖错误 ────────────────────────────────
// 这条是为了防止「反正有回退色，写错也看不出来」这种心态再犯。
// 判据：每个 var(--dsw-*) 都必须能在表里查到，否则回退值就是唯一
// 真正生效的东西——那时候它不是回退，是硬编码。
head('5  var() 回退值不能替错变量站岗')
{
  const badFallback = []
  for (const name of used) {
    if (authoritative && !authoritative.has(name)) {
      // 找它带没带回退
      const re = new RegExp('var\\(\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*,')
      if (re.test(codeOnly)) badFallback.push(name)
    }
  }
  if (badFallback.length === 0) ok('没有「查不到但带回退」的变量')
  else bad(badFallback.length + ' 个变量查不到却靠回退值在工作', badFallback.join(', '))
}

// ── 6. 反面自证：喂一个已知坏样本，确认这道检查会红 ──────
// 这是这一组最重要的地方。「命中 0」只有在「喂坏样本会红」的前提下
// 才算真干净——否则可能是正则压根没跑起来。
head('6  反面自证：坏样本必须被抓到')
{
  const sample = 'color: var(--dsw-alias-state-error, #f00);'
  const sampleCode = sample.split('\n').map((l) => {
    const i = l.indexOf('//')
    return i >= 0 ? l.slice(0, i) : l
  }).join('\n')
  const sampleUsed = [...new Set(sampleCode.match(/--dsw-[a-z0-9-]+/g) || [])]
  const sampleMissing = sampleUsed.filter((n) => !authoritative || !authoritative.has(n))
  console.log('  坏样本里的变量:', sampleUsed.join(',') || '（没抽到）')
  console.log('  判定为不在表里:', sampleMissing.length)
  if (sampleMissing.length === 1) ok('坏样本被判定为不在表里（检查有效）')
  else bad('坏样本没被抓到——这条检查形同虚设', sampleMissing.length)
}

// ── 7. 反向自证：好样本必须通过 ──────────────────────────
head('7  正向自证：好样本必须通过')
{
  const good = 'color: var(--dsw-alias-state-error-primary, #f00);'
  const goodUsed = [...new Set(good.match(/--dsw-[a-z0-9-]+/g) || [])]
  const goodMissing = goodUsed.filter((n) => !authoritative || !authoritative.has(n))
  if (goodUsed.length === 1 && goodMissing.length === 0) ok('好样本通过（不会误报）')
  else bad('好样本被误报', goodMissing.join(','))
}

console.log('\n' + (fails === 0 ? 'token 对照 7 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
