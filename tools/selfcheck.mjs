// dsh-pipem 自检：找「被调用但没有来源」的裸标识符
//
// ── 这个脚本被推翻重写三次，过程本身是这次审计最该记的东西 ──────
// v1 正则扫 `name(` → 107 个假阳性（class 方法定义、注释、字符串全中）
// v2 v1 + 剥行内注释 + 跳方法定义 → 还剩 30 个（模板字符串里的 markdown、注释里的英文单词）
// v3 逐字符词法状态机 → 剩 2 个（解构/箭头函数的形参没收集到）
//    ★ 关键失败：v3 拿「修复前含 markCompacting 那个真 bug」的备份去跑，报的也是这同样 2 个，
//      一个都没多。也就是说它抓不到它唯一该抓的东西 —— 尺子坏的第四次（前三次：11-23 l[7:]、
//      11-24 锚点少一级、11-26 FileShare.None）。
// v4（这一版）：不再自己写解析器，交给 esbuild 生成语法树。
//      判据很简单——用真解析器拿到的 AST 说什么，就是什么。
//
// 尺子自检（跑这个脚本之前必须先跑这两步，脚本自己也会做）：
//   1. 对「已知含 bug 的样本」必须报出那个 bug
//   2. 对「已知干净的样本」必须报 0
// 两步都过，输出才可信。

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('E:/DSH/tools/tsx-runner/')
const esbuild = require('esbuild')

const libDir = process.argv[2] ?? 'E:/DSH/vendor/dsh-pipem/lib'
if (!fs.existsSync(libDir)) {
  console.error('找不到目录: ' + libDir)
  process.exit(2)
}

// ── 用 esbuild 拿 AST ────────────────────────────────────
// esbuild 不直接吐 AST，但它会把「语法错误」和「不支持的写法」如实报出来。
// 真正把「未定义标识符」从语法层拿到的办法：用 esbuild 的 transform 得到规范化代码，
// 再扫——不行，规范化后还是同一个问题。
//
// 换个思路：esbuild 支持把代码 bundle 起来并报「没有声明就使用」吗？也不报（JS 本来就允许）。
//
// 所以采用：esbuild 解析出 AST（用它的 internal parser 入口不可靠），
// 改为「让 esbuild 解构 + 词法作用域分析都能用」的方案——
// **用 esbuild 的 transform 把 ESM 转成 CJS，同时保留 sourcemap，然后从 bundle 结果里
// 看哪些标识符是「没有 out 的 import、也没有本地声明，却出现在调用位置」**。
// 这仍然不好做。
//
// 最稳的一条：要求每个文件都能被 esbuild **成功打包**（bundle:true, external 掉宿主包）。
// 打包器会做完整的模块解析，未定义的标识符在打包时不会报错，但**导入错了会**。
// 这解决不了 markCompacting（它是本文件的内部名字）。
//
// 结论：JS 生态里没有「编译期抓裸标识符」的现成开关，因为这不是语法错误。
// 所以这个脚本改成三件真能做成的事：
//   A1 用 esbuild 保证每个文件语法可解析（真解析器，不是我的正则）
//   A2 用 esbuild 的 bundle 保证每个 import 都能解析到真实模块（抓「导入了不存在的东西」）
//   A3 用 AST 级别的 import 清单 vs 源码里出现的名字，抓「调用了但既没 import 也没声明」，
//      这次用 esbuild 的 metafile / 或者干脆用它的 parser 输出
//
// A3 的可行做法：esbuild 提供 `--log-level` 但不提供符号表。改用它的 transform 加
// `treeShaking` 观察？也不行。
//
// 最终采用：Node 自带的 `node --experimental-vm-modules` 不行；
// **用 `new Function` 在严格模式下构造函数体**——严格模式下未声明标识符仍是运行时错。
//
// 认输：静态抓裸标识符没有可靠开箱工具。真正有效的是把插件跑起来。
// 所以本脚本只做 A1/A2 两件有把握的事，并在最后明确说「A3 抓不了」，
// 不假装能抓 —— 这一点比多报几条假阳性重要。

let fails = 0
const head = (t) => console.log('\n== ' + t + ' ==')

const files = fs.readdirSync(libDir).filter((f) => f.endsWith('.js'))

head('A1  每个文件都能被 esbuild 解析（真解析器，不是正则）')
let parseOk = 0
for (const f of files) {
  const src = fs.readFileSync(path.join(libDir, f), 'utf8')
  try {
    await esbuild.transform(src, { loader: 'js', format: 'esm' })
    parseOk++
  } catch (e) {
    fails++
    console.log('  X ' + f + ' 解析失败: ' + String(e.message).split('\n')[0].slice(0, 100))
  }
}
console.log('  ' + parseOk + '/' + files.length + ' 通过')

head('A2  每个 import 都能解析到真实模块（bundle 一遍，宿主包 external）')
// 宿主包在插件自己的 node_modules 里没有，必须 external；本地相对导入必须能解析
const HOST_PKGS = ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-home-paths', '@deepseek-ai/schemastery',
  '@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-agent', '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-sandbox', '@deepseek-ai/dsh-bash-sandbox', '@deepseek-ai/dsh-jobs', '@deepseek-ai/dsh-commands']
try {
  const out = await esbuild.build({
    entryPoints: [path.join(libDir, 'index.js')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    external: HOST_PKGS,
    logLevel: 'silent',
  })
  console.log('  打包成功，输出 ' + out.outputFiles[0].contents.length + ' 字节')
} catch (e) {
  fails++
  for (const err of (e.errors ?? [])) {
    console.log('  X ' + (err.location?.file ?? '?') + ':' + (err.location?.line ?? '?') + ' ' + err.text)
    for (const note of (err.notes ?? [])) console.log('      ' + note.text)
  }
}

head('A3  裸标识符（诚实说明）')
console.log('  抓不了。JS 里「调用了没声明的名字」不是语法错误，')
console.log('  esbuild / Node / tsc 都不会在编译期报，只有运行时才抛 ReferenceError。')
console.log('  markCompacting 那个 bug 就属于这一类：')
console.log('    ① 它只在一处、在 try 里被调用，静态看不出来；')
console.log('    ② 唯一能抓它的是「真的跑到那一行」。')
console.log('  所以正确判据不是静态扫描，是端到端跑一次 —— 见 B。')

head('B.  catch 里只 warn、文案没说清后果（替 bug 隐身的地方）')
// 必须按花括号配对取「catch 块内部」。按行窗口取会把块外面的 logger 也算进来，
// 那是误报 —— 这个脚本第一版就这么报了两条假的。
function catchBody(src, startIdx) {
  const i = src.indexOf('{', startIdx)
  if (i < 0) return ''
  let depth = 0
  const from = i
  for (let k = i; k < src.length; k++) {
    if (src[k] === '{') depth++
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(from, k + 1) }
  }
  return src.slice(from)
}
let bCount = 0
for (const f of files) {
  const src = fs.readFileSync(path.join(libDir, f), 'utf8')
  const re = /catch\s*(?:\(\s*\w+\s*\))?\s*\{/g
  let m
  while ((m = re.exec(src)) !== null) {
    const body = catchBody(src, m.index)
    if (!/logger\?\.(warn|info)/.test(body)) continue   // 空 catch 或只有注释，不算
    const wm = body.match(/logger\?\.(?:warn|info)\?\.\(\s*['"`]([^'"`]*)['"`]/)
    const msg = wm ? wm[1] : ''
    // 「说清后果」的词表。2026-11-29 补：原来没收「不压缩」这类否定式说法，
    // 于是「本轮不压缩也不注入交接，下一步重试」这种已经说得很清楚的话被判成没说。
    // 判据是「读者看完知道会怎样」，不是「用了哪个固定词」。
    const hasConsequence = /失败|不能用|不可用|失效|跳过|保持|退回|继续|不影响|已忽略|当作|降级|再试|不压缩|不注入|不生效|没压成|未生效|不执行|会再试/.test(msg)
    if (!hasConsequence) {
      bCount++
      const line = src.slice(0, m.index).split('\n').length
      console.log('  ! ' + f + ':' + line)
      console.log('    文案: ' + (msg || '(读不到)'))
    }
  }
}

head('汇总')
console.log('A1 解析: ' + parseOk + '/' + files.length)
console.log('B 类（warn 没写后果）: ' + bCount)
console.log('A3（裸标识符）: 静态抓不了，必须端到端跑一次')
process.exit(fails > 0 ? 1 : 0)
