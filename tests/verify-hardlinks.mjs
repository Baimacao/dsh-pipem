// 检查 profile 和 vendor 的硬链接有没有断。
//
// 为什么必须查（2026-12-08 的事故）：
// DSH 加载的是 `home/profiles/desktop/node_modules/dsh-pipem/lib/*`，
// 而我在 `vendor/dsh-pipem/lib/*` 上改代码。两者本该是**文件级硬链接**（同 inode）。
// 但 DSH 的 write/edit 走「写临时文件 + rename」，**rename 会静默断开硬链接**：
// vendor 那份 inode 变了、profile 那份没动，等于只改了一边，还看不出来。
//
// 那次的后果：我修好了 vendor 里的 cfg bug，但 profile 还是旧的，
// 于是 plan_view / pipem_check / heart_* 全部 unknown tool——
// 因为旧版那一行抛 ReferenceError，整个 inject 回调中断。
// 而我以为已经修好了，因为测试全绿（测试 import 的是 vendor 那份）。
//
// 判据：逐文件比 inode，必须全部相同。
// 修复：rm -f <profile> && ln <vendor> <profile>
import fs from 'node:fs'

import {fileURLToPath} from 'node:url'
const VENDOR = fileURLToPath(new URL('../lib', import.meta.url))
const PROFILE = process.env.PIPEM_PROFILE_LIB ?? (process.env.DSH_HOME ? process.env.DSH_HOME + '/profiles/desktop/node_modules/dsh-pipem/lib' : '')

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m) => { console.log('  ✗ ' + m); fail++ }

if (!fs.existsSync(PROFILE)) {
  console.log('  · profile 不存在，跳过（这个 profile 没装 dsh-pipem）')
  process.exit(0)
}

const files = fs.readdirSync(VENDOR).filter((f) => f.endsWith('.js')).sort()
console.log('检查 ' + files.length + ' 个文件\n')

const broken = []
for (const f of files) {
  const v = fs.statSync(VENDOR + '/' + f)
  const p = PROFILE + '/' + f
  if (!fs.existsSync(p)) {
    broken.push({ f, why: 'profile 缺这个文件' })
    continue
  }
  const q = fs.statSync(p)
  if (v.ino !== q.ino) {
    broken.push({ f, why: 'inode 不同（vendor=' + v.ino + ' profile=' + q.ino + '）' })
  } else if (v.size !== q.size) {
    // 同 inode 但大小不同不可能，除非读的瞬间被改，保险起见也报
    broken.push({ f, why: '大小不同 ' + v.size + ' vs ' + q.size })
  }
}

// 反向检查：profile 里有没有 vendor 没有的文件（残留）
const extra = fs.readdirSync(PROFILE)
  .filter((f) => f.endsWith('.js') && !files.includes(f))

if (broken.length === 0) ok('全部 ' + files.length + ' 个文件同 inode')
else {
  for (const b of broken) bad(b.f + ' → ' + b.why)
  console.log('\n  修复：')
  for (const b of broken) {
    console.log('    rm -f "' + PROFILE + '/' + b.f + '" && ln "' + VENDOR + '/' + b.f + '" "' + PROFILE + '/' + b.f + '"')
  }
}

if (extra.length > 0) {
  console.log('\n  profile 里有 vendor 没有的文件（可能是旧版本残留）：')
  for (const f of extra) console.log('    ' + f)
}

console.log('\n' + (fail === 0
  ? '硬链接检查全过（' + pass + ' 项）'
  : fail + ' 个文件断链 —— DSH 加载的是 profile 那份，不修就等于没改'))
process.exit(fail === 0 ? 0 : 1)
