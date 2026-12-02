// 上下留白对称性检查，纯 node，不需要浏览器、不需要截图。
//
// 为什么要这个（2026-12-02）：ta 说「面板空白部分不均衡」。
// 我前面用浏览器 + 截图验证，被别的窗口挡住三次，每次都要人肉看屏。
// 而这个判据本质是纯几何：顶留白 == 底留白。用 node 算就够了。
// 判据：三档宽度 × 1..10 阶段，|顶 - 底| <= 1px。
import fs from 'node:fs'

const SRC = new URL('../lib/client.js', import.meta.url).pathname.replace(/^\//, '')
const src = fs.readFileSync(SRC, 'utf8')
const all = src.split('\n')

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

const code = [
  fromMark('const TREE_NODES = ['),
  fromMark('const PILLAR_RATIO ='),
  fromMark('function layoutTree('),
  'return layoutTree',
].join('\n')
const layoutTree = new Function(code)()

const BOXES = [
  { w: 340, h: 500, name: '窄栏' },
  { w: 415, h: 470, name: '实际(右侧栏)' },
  { w: 855, h: 860, name: '宽栏' },
]

let checked = 0
const fails = []
for (const B of BOXES) {
  for (let n = 1; n <= 10; n++) {
    const L = layoutTree(n, B)
    if (!L.nodes.length) continue
    const top = L.nodes[L.nodes.length - 1]
    const bot = L.nodes[0]
    const padTop = top.y - L.radius
    const padBot = L.height - (bot.y + L.labelGap)
    checked++
    const diff = Math.abs(padBot - padTop)
    if (diff > 1) fails.push(`${B.name} ${n}阶段 顶${padTop.toFixed(1)} 底${padBot.toFixed(1)} 差${diff.toFixed(1)}`)
  }
}

console.log(`检查 ${checked} 个组合（3 档宽度 × 1..10 阶段）`)
if (fails.length === 0) {
  console.log('✓ 上下留白全部对称（差值 ≤ 1px）')
} else {
  console.log(`✗ ${fails.length} 个组合不对称：`)
  fails.slice(0, 8).forEach((f) => console.log('   ' + f))
}
// 顺带报一下每档的极端值，便于人眼看范围
for (const B of BOXES) {
  const L1 = layoutTree(1, B), L10 = layoutTree(10, B)
  const p1 = (L1.nodes[0].y - L1.radius).toFixed(0)
  const p10 = (L10.nodes[10 - 1] ? L10.nodes[L10.nodes.length - 1].y - L10.radius : 0).toFixed(0)
  console.log(`   ${B.name}: 1阶段顶留白 ${p1}px, 10阶段顶留白 ${p10}px`)
}
process.exit(fails.length === 0 ? 0 : 1)
