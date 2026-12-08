// 验证 install 的 traceInstall 真的落盘。
//
// 为什么不跑完整 apply：apply 依赖一堆宿主服务（dshHomePath、agents、tools…），
// 在测试环境里凑不齐，会在跑到 install 之前就抛。
// 所以直接从源码里把 traceInstall 那段抠出来单独跑——
// 这跟 install 里执行的是同一段代码，只是宿主环境换成了测试的。
//
// 判据：写进去的内容必须带时间戳和原始消息，不是空行。
import fs from 'node:fs'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir, resolve as pathResolve } from 'node:path'

const PKG = pathResolve(pathDir(fileURL(import.meta.url)), '..')
const SRC = fs.readFileSync(pathResolve(PKG, 'lib/index.js'), 'utf8')

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

// 从源码抠出 traceInstall 的实现（从 `const traceInstall` 到它的收尾 `}`）
const start = SRC.indexOf('const traceInstall = (msg) => {')
if (start < 0) {
  console.log('  ✗ 源码里找不到 traceInstall —— 这个 trace 被删了？')
  process.exit(1)
}
let depth = 0, i = SRC.indexOf('{', start), end = -1
for (; i < SRC.length; i++) {
  if (SRC[i] === '{') depth++
  else if (SRC[i] === '}') { depth--; if (depth === 0) { end = i + 1; break } }
}
const fnSrc = SRC.slice(start, end)
console.log('  抠出 ' + fnSrc.split('\n').length + ' 行')

// install 里同时有 OK 和 FAIL 两条调用，这里把两种都验一遍
// （只验 trace 本身，不验 install 的 catch 分支——那个要看 install 全文）
if (!/traceInstall\('OK/.test(SRC)) bad('没有 OK 那行调用')
else ok('源码里有 OK 调用点')
if (!/traceInstall\('FAIL/.test(SRC)) bad('没有 FAIL 那行调用')
else ok('源码里有 FAIL 调用点')

head('1  traceInstall 写到 DSH_HOME/heart/pipem-install.log')
{
  const TMP = pathResolve(PKG, '.tmp-trace-test')
  fs.rmSync(TMP, { recursive: true, force: true })
  fs.mkdirSync(TMP, { recursive: true })
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = TMP

  // 这是 install 里的同一段代码，只是补上了它引用的 fsMod
  const fsMod = fs
  const traceInstall = new Function('fsMod', 'process', fnSrc + '; return traceInstall')(fsMod, process)

  traceInstall('OK session=abc 工具已全部注册')
  traceInstall('FAIL session=xyz 模拟注册失败')

  const LOG = TMP + '/heart/pipem-install.log'
  if (!fs.existsSync(LOG)) {
    bad('日志文件没生成：' + LOG)
  } else {
    const c = fs.readFileSync(LOG, 'utf8')
    const lines = c.trim().split('\n')
    if (lines.length === 2) ok('写了两行（一次 OK、一次 FAIL）')
    else bad('行数不对：' + lines.length)
    // 每行必须是「ISO 时间戳 空格 消息」
    const re = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z \S/
    if (lines.every((l) => re.test(l))) ok('每行都带 ISO 时间戳')
    else bad('格式不对：' + lines[0])
    if (c.includes('session=abc')) ok('OK 那行带了 session id')
    else bad('OK 行丢了 session id')
    if (c.includes('模拟注册失败')) ok('FAIL 那行带了真实错误信息')
    else bad('FAIL 行丢了错误信息')
  }

  // 清理
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
  if (old === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = old
}

head('2  trace 自己失败也不许影响主流程')
{
  const old = process.env.DSH_HOME
  // 指向一个不可能建的路径
  process.env.DSH_HOME = 'Z:/definitely/not/a/real/drive'
  const fsMod = fs
  const traceInstall = new Function('fsMod', 'process', fnSrc + '; return traceInstall')(fsMod, process)
  let threw = false
  try { traceInstall('OK x') } catch { threw = true }
  if (!threw) ok('写不进去也不抛（主流程不受影响）')
  else bad('trace 写失败把主流程带崩了')
  if (old === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = old
}

console.log('\n' + (fail === 0
  ? 'install trace 2 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
