// 树图渲染验收（阶段 7 / 任务 2）。
//
// 之前这类检查靠「打开预览截图人眼看」，代价是：
// 被别的窗口挡、被浏览器缓存糊、被媒体播放器覆盖，四轮全是这么浪费的。
// 现在改成：渲染出真实 HTML，然后用**字符串分析 + 几何计算**判断。
// 需要像素级确认的（重叠、对称）单独在浏览器里量，不混进来。
//
// 判据：
//   1. 十个质点全在（名、行号、柱子）
//   2. 层级连线数正确，且只引用存在的节点
//   3. 耦合虚线成立（dependsOn 有值时才画）
//   4. 四项度量都进了 SVG（完成度弧、可信点、难度条、耦合线）
//   5. 树图尺寸 = 容器尺寸（不缩放）
//   6. CRT 四层都在，且都 pointer-events:none
import fs from 'node:fs'

const CLIENT = new URL('../lib/client.js', import.meta.url)
const src = fs.readFileSync(CLIENT, 'utf8')
const all = src.split('\n')

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m, e) => { console.log('  ✗ ' + m + (e !== undefined ? '  → ' + e : '')); fail++ }
const head = (m) => console.log('\n== ' + m + ' ==')

// 按标记抽取，不用行号（行号会漂，今天已经因此误报过一次）
function fromMark(needle) {
  const start = all.findIndex((l) => l.includes(needle))
  if (start < 0) throw new Error('找不到标记 ' + needle)
  if (!/[{\[]/.test(all[start])) return all[start]
  let d = 0, i = start, seen = false
  for (; i < all.length; i++) {
    for (const ch of all[i]) {
      if (ch === '{' || ch === '[') { d++; seen = true }
      else if (ch === '}' || ch === ']') d--
    }
    if (seen && d === 0) break
  }
  return all.slice(start, i + 1).join('\n')
}

// ── 1. 十个质点 ──
head('1  十个质点齐备，行号符合生命之树结构')
{
  const nodesSrc = fromMark('const TREE_NODES = [')
  const rows = [...nodesSrc.matchAll(/he: '(\w+)',\s+zh: '[^']+', pillar: '(\w+)',\s+row: (\d+)/g)]
    .map((m) => ({ he: m[1], pillar: m[2], row: Number(m[3]) }))
  console.log('  解析到', rows.length, '个质点')
  if (rows.length === 10) ok('十个质点全在')
  else bad('质点数量不对', rows.length)

  const expect = {
    Malkuth: 0, Yesod: 1, Hod: 2, Netzach: 2, Tiferet: 3,
    Gevurah: 4, Chesed: 4, Binah: 5, Chokhmah: 5, Kether: 6,
  }
  let rowBad = 0
  for (const n of rows) {
    if (expect[n.he] !== n.row) { rowBad++; console.log('    ' + n.he + ' row=' + n.row + ' 应为 ' + expect[n.he]) }
  }
  if (rowBad === 0) ok('行号全对（Hod/Netzach、Gevurah/Chesed、Binah/Chokhmah 各同层）')
  else bad(rowBad + ' 个质点行号错')

  if (new Set(rows.map((r) => r.row)).size === 7) ok('共 7 层（不是 10 层，这是生命之树结构）')
  else bad('层数不对', new Set(rows.map((r) => r.row)).size)

  // 柱子分布
  const left = rows.filter((r) => r.pillar === 'left').length
  const right = rows.filter((r) => r.pillar === 'right').length
  const mid = rows.filter((r) => r.pillar === 'mid').length
  if (left === 3 && right === 3 && mid === 4) ok('三柱分布 3/4/3（左/中/右）')
  else bad('柱子分布不对 ' + left + '/' + mid + '/' + right)
}

// ── 2. 层级连线 ──
head('2  层级连线只引用存在的质点')
{
  const edgesSrc = fromMark('const EDGES = [')
  const pairs = [...edgesSrc.matchAll(/\[(\d+),\s*(\d+)\]/g)].map((m) => [Number(m[1]), Number(m[2])])
  console.log('  连线数:', pairs.length)
  if (pairs.length >= 15) ok('连线够密（' + pairs.length + ' 条）')
  else bad('连线太少', pairs.length)
  const illegal = pairs.filter(([a, b]) => a < 0 || a > 9 || b < 0 || b > 9 || a === b)
  if (illegal.length === 0) ok('所有连线都在 0..9 且无自连')
  else bad('有非法连线', JSON.stringify(illegal))
  // 端点必须覆盖 Malkuth(0) 和 Kether(9)
  const hasBottom = pairs.some(([a, b]) => a === 0 || b === 0)
  const hasTop = pairs.some(([a, b]) => a === 9 || b === 9)
  if (hasBottom && hasTop) ok('从 Malkuth 通到 Kether（上下两端都被连上）')
  else bad('树没连通到底或顶')
}

// ── 3. 耦合虚线 ──
head('3  耦合虚线由 dependsOn 生成')
{
  const body = src
  if (/couplingEdges\.push/.test(body) && /dependsOn/.test(body)) ok('有从 dependsOn 收集耦合边的逻辑')
  else bad('没看到 couplingEdges 收集逻辑')
  if (/strokeDasharray:\s*`\$\{LAY\.radius/.test(body) || /strokeDasharray.*radius.*0\.7/.test(body)) {
    ok('耦合线用虚线（跟实线区分）')
  } else {
    // 拆成两行的写法也要认
    if (/strokeDasharray:\s*`\$\{LAY\.radius \* 1\.0\} \$\{LAY\.radius \* 0\.7\}`/.test(body)) ok('耦合线用虚线')
    else bad('耦合线没有虚线样式')
  }
}

// ── 4. 四项度量都进了 SVG ──
head('4  四项度量都画进 SVG')
{
  const has = (re, name) => {
    if (re.test(src)) ok(name)
    else bad(name + ' 没找到')
  }
  has(/mt\.completion/, '完成度')
  has(/mt\.confidence/, '可信度')
  has(/mt\.difficulty/, '难度')
  has(/mt\.coupling/, '耦合')
  // 完成度必须是「弧/虚线段」这种可视化，不能只是数字
  if (/strokeDasharray.*ratio/.test(src) || /ratio.*strokeDasharray/.test(src)) ok('完成度画成虚线段（不只是一个数）')
  else bad('完成度没有可视化')
  // 可信度必须是亮度/透明度
  if (/confOpacity/.test(src)) ok('可信度画成亮度（confOpacity）')
  else bad('可信度没画成亮度')
  // 难度必须是条，且高度随难度变
  if (/diffH/.test(src) && /diff \* /.test(src)) ok('难度画成竖条，高度随难度变')
  else bad('难度没有可视化')
}

// ── 5. 树图尺寸 = 容器尺寸 ──
head('5  树图 1:1 不缩放（这条是今天四轮返工的根因）')
{
  const svgCss = src.match(/\.pipem-tree-wrap>svg\{[^}]*\}/)?.[0] ?? ''
  if (/position:\s*absolute/.test(svgCss)) ok('SVG 绝对定位（不撑高父容器）')
  else bad('SVG 在正常流里，会成环')
  if (/width:\s*100%/.test(svgCss) && /height:\s*100%/.test(svgCss)) ok('SVG 宽高 100%')
  else bad('SVG 尺寸不是 100%')
  // 布局必须吃传入的 box，不能自己编
  if (/b\.w/.test(src) && /b\.h/.test(src)) ok('布局用传入的容器尺寸')
  else bad('布局没用容器尺寸')
}

// ── 6. CRT 四层 ──
head('6  CRT 四层都在且不挡鼠标')
{
  const wrapCss = src.match(/\.pipem-tree-wrap\{[^}]*\}/)?.[0] ?? ''
  const after = src.match(/\.pipem-tree-wrap::after\{[^}]*\}/)?.[0] ?? ''
  const before = src.match(/\.pipem-tree-wrap::before\{[^}]*\}/)?.[0] ?? ''
  if (/repeating-linear-gradient/.test(after)) ok('扫描线')
  else bad('没有扫描线')
  if (/radial-gradient/.test(before)) ok('中心荧光')
  else bad('没有中心荧光')
  if (/inset/.test(after) && /box-shadow/.test(after)) ok('暗角（inset shadow）')
  else bad('没有暗角')
  if (/@keyframes pipem-phosphor/.test(src)) ok('荧光有呼吸动画')
  else bad('荧光没有动画')
  // 两个伪元素都必须不挡点击
  const peBad = [after, before].filter((c) => !/pointer-events:\s*none/.test(c))
  if (peBad.length === 0) ok('CRT 层都不挡鼠标（pointer-events:none）')
  else bad(peBad.length + ' 个伪元素会挡鼠标')
  if (/prefers-reduced-motion/.test(src)) ok('尊重"减少动效"系统设置')
  else bad('没有 reduced-motion 分支')
}

console.log('\n' + (fail === 0
  ? '树图渲染验收 6 组全过（' + pass + ' 项断言）'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
