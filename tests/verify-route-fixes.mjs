// 验路由修复：不复制逻辑，直接调真实实现。
//
// 为什么重写（2026-12-02）：第一版审计脚本把 index.js 里的路由逻辑
// 抄了一份来测，结果代码修好之后脚本还在报旧问题——
// 测的是抄本，不是真身。这跟「检查没看到东西结论却是绿的」是同一个形状，
// 只是反过来：**看到了旧东西，结论却是红的**。
// 现在改成从源码里把 json / publicError / 迁移标记这几段抽出来求值，
// 抽不到就直接 FAIL（不能静默跳过）。
import fs from 'node:fs'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, d) => { fails++; console.log('  \u2717 ' + n + (d === undefined ? '' : '  → ' + d)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const src = fs.readFileSync('E:/DSH/vendor/dsh-pipem/lib/index.js', 'utf8')

// ── 抽取真实的 helper 片段 ──
function slice(startMark, endMark, label) {
  const i = src.indexOf(startMark)
  if (i < 0) { bad('抽不到 ' + label, startMark.slice(0, 40)); return null }
  const j = src.indexOf(endMark, i)
  if (j < 0) { bad('抽不到 ' + label + ' 的结尾'); return null }
  return src.slice(i, j)
}

const jsonSrc = slice('const json = (request, body, status', '// 错误信息脱敏', 'json helper')
const pubSrc = slice('const publicError = (error) =>', 'const readOnly', 'publicError')

head('1  能抽出真实实现的片段')
if (jsonSrc) ok('json helper 抽到了（' + jsonSrc.length + ' 字节）')
if (pubSrc) ok('publicError 抽到了（' + pubSrc.length + ' 字节）')
if (!jsonSrc || !pubSrc) {
  console.log('\n抽不到就不测——不能让「没扫到」变成「没问题」')
  process.exit(1)
}

const factory = new Function(jsonSrc + '\n' + pubSrc + '\nreturn { json, publicError }')
const { json, publicError } = factory()

head('2  HEAD 不返回 body')
{
  const rHead = json({ method: 'HEAD' }, { a: 1 })
  const rGet = json({ method: 'GET' }, { a: 1 })
  const headBody = rHead.body
  console.log('  HEAD body:', headBody === null ? 'null' : typeof headBody)
  console.log('  GET body:', rGet.body)
  if (headBody === null) ok('HEAD 的 body 是 null')
  else bad('HEAD 还返回 body', String(headBody).slice(0, 40))
  // Response.body 是 ReadableStream，不是字符串——要读出来才能比对。
  // 第一版直接 typeof 判断，结果永远拿到 [object ReadableStream]。
  const text = rGet.body === null ? '' : await new Response(rGet.body).text()
  console.log('  GET body 读出来:', text)
  if (text.includes('"a"')) ok('GET 正常返回 JSON')
  else bad('GET 返回不对', text)
}

head('3  错误信息脱敏')
{
  const cases = [
    ['Windows 绝对路径', "EACCES: permission denied, open 'E:/secret/path/plan.json'"],
    ['反斜杠路径', 'ENOENT: no such file, open E:\\Users\\x\\plan.json'],
    ['Unix 路径', 'ENOENT: no such file or directory, open /home/user/deep/plan.json'],
    ['普通错误', 'JSON 解析失败'],
  ]
  for (const [name, msg] of cases) {
    const out = publicError(new Error(msg))
    const leaked = /[A-Za-z]:[\\/]|(?:^|[\s'"])\/(?:[\w.-]+\/){2,}/.test(out)
    console.log(`  ${name}: ${out}`)
    if (name === '普通错误' ? out === msg : !leaked) {
      if (name === '普通错误') ok('普通错误原样保留（不该把有用信息也洗掉）')
    } else {
      bad(name + ' 没洗干净', out)
    }
  }
}

head('4  超长错误被截断')
{
  const out = publicError(new Error('x'.repeat(500)))
  console.log('  500 字错误 →', out.length, '字')
  if (out.length <= 210) ok('超长错误被截断到 200 字（' + out.length + '）')
  else bad('没截断', out.length)
}

head('5  迁移只跑一次（从源码找标记变量）')
{
  const hasFlag = /let legacyMigrationDone = false/.test(src)
  const hasGuard = /if \(legacyMigrationDone\) return/.test(src)
  const hasSetter = /legacyMigrationDone = true/.test(src)
  console.log('  标记变量:', hasFlag, '| 前置判断:', hasGuard, '| 置位:', hasSetter)
  if (hasFlag && hasGuard && hasSetter) ok('有「跑过就不再跑」的三件套')
  else bad('迁移保护不完整')
  // 处理函数里必须是调 ensureLegacyMigrated，不是直接调 migrateLegacy
  const routeBody = src.slice(src.indexOf("path: '/dsh-pipem/plans'"), src.indexOf('return () => {', src.indexOf("path: '/dsh-pipem/plans'")))
  const callsDirect = /planStore\.migrateLegacy\(/.test(routeBody)
  const callsWrapped = /ensureLegacyMigrated\(\)/.test(routeBody)
  console.log('  /plans 处理函数里：直接调 migrateLegacy =', callsDirect, '| 调包装 =', callsWrapped)
  if (!callsDirect && callsWrapped) ok('/plans 走的是只跑一次的包装')
  else bad('/plans 还在每次请求直接迁移')
}

head('6  路由里的 json() 都传了 request')
{
  // 找所有 "json(" 调用，除了定义那一行，都必须带 request 作第一个参数
  const lines = src.split('\n')
  let badCalls = 0
  let checked = 0
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k]
    if (!/\bjson\(/.test(line)) continue
    if (/const json = /.test(line)) continue
    if (line.trim().startsWith('*') || line.trim().startsWith('//')) continue
    checked++
    if (!/json\(\s*request/.test(line)) {
      badCalls++
      console.log('    没传 request:', line.trim().slice(0, 80))
    }
  }
  console.log('  检查了', checked, '处 json( 调用 | 没传 request 的:', badCalls)
  if (checked === 0) bad('一处都没有？说明没扫到，是尺子坏了')
  else if (badCalls === 0) ok('全部带 request（HEAD 判据才生效）')
  else bad(badCalls + ' 处没传 request')
}

console.log('\n' + (fails === 0 ? '路由修复 6 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
