// 2026-12-30 审计的回归测试。
//
// 本轮修的真实问题（都是「代码在，行为不对」）：
//   1. pipem_check 的标签：store.check() 分组没有 costs 字段，renderList 却按
//      `(g.costs || []).filter(c => c !== 'seed').length` 判 [预置]/[反复 xN] →
//      真实账本 327 组全被标成 [预置]，[反复] 永远不出现。
//   2. 系统提示的 abilities 段：index.js 给 abilitiesText 传了不存在的 proactive='normal'，
//      PROACTIVE_TEXT/REVIEW_TEXT 都取到 undefined 被静默过滤 → 复盘指引整段缺失。
//   3. 「ta 常在的钟点」：Rhythm.note() 全文零调用，rhythm.json 自 2026-11-15 起不动。
//   4. 设置面板还显示已废弃的 warnAtRatio（带过时的提示文案）。
//   5. 账本 id 用 items.length + 1：中途有坏行被跳过后新 id 会和已有 id 撞。
//
// 落盘、进程内配置都走临时目录，不碰真实 <DSH_HOME>/heart。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

let pass = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const head = (t) => console.log('\n== ' + t + ' ==')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-audit-'))
process.env.DSH_HOME = root
process.env.PIPEM_E2E_HOME = root

const { PipemStore } = await import('../lib/store.js')
const { renderList } = await import('../lib/lessons.js')
const { HeartStore } = await import('../lib/heart-store.js')

try {
  // ── 1. pipem_check 的 [预置] / [反复 xN] 标签 ─────────────────────────
  head('1  renderList 标签按 cost 判 [预置]，真实重复才是 [反复 xN]')
  {
    const dir = path.join(root, 'ledger-1')
    const s = new PipemStore(dir)
    s.add({ what: 'w1', why: 'y', guard: 'G_SEED_ONLY', scope: 'code', cost: 'seed' })
    s.add({ what: 'w2', why: 'y', guard: 'G_ONCE', scope: 'code' })
    s.add({ what: 'w3', why: 'y', guard: 'G_TWICE', scope: 'code' })
    s.add({ what: 'w4', why: 'y', guard: 'G_TWICE', scope: 'code' })
    const r = s.check('code')
    const twice = r.list.find((g) => g.guard === 'G_TWICE')
    assert.ok(Array.isArray(twice.costs), 'group 必须带 costs 数组')
    assert.equal(twice.costs.length, 2)
    const text = renderList(r.list, { scope: 'code', total: r.total })
    assert.match(text, /\(code\) \[反复 x2\]\n   guard: G_TWICE/)
    assert.match(text, /\(code\) \[预置\]\n   guard: G_SEED_ONLY/)
    assert.ok(!/\[预置\]\n   guard: G_ONCE/.test(text), '真实记录不该被标 [预置]')
    assert.ok(!/\[预置\]\n   guard: G_TWICE/.test(text), '真实重复不该被标 [预置]')
    assert.match(text, /⚠ 其中 1 组反复犯过/)
    ok('seed-only → [预置]；真实重复 → [反复 x2] 并触发警告；单条真实不标 [预置]')

    // 负向对照：喂旧形状（没有 costs）给 renderList，仍会误标 [预置] —— 说明
    // 这条断言确实卡在「分组有没有带上 cost」上，不是靠别的东西通过。
    const oldShape = r.list.map((g) => ({ ...g, costs: undefined }))
    const oldText = renderList(oldShape, { scope: 'code', total: r.total })
    assert.ok(/\(code\) \[预置\]\n   guard: G_ONCE/.test(oldText))
    ok('负向对照：缺 costs 的旧形状会误标 [预置]（断言能变红）')
  }

  // ── 2. index.js 的 abilities 段真的含复盘指引 ────────────────────────
  head('2 系统提示的 abilities 段含 Review（proactive 值必须合法）')
  {
    const { apply, Config } = await import('../lib/index.js')
    const events = {}
    const warnings = []
    const services = { agents: { list: () => [] } }
    const ctx = {
      on(k, f) { (events[k] ??= []).push(f) },
      get: (k) => services[k],
      logger: { warn: (x) => warnings.push(x), info() {} },
      inject(_, f) { f(this) },
      effect(f) { return f() },
    }
    await apply(ctx, Config({ bashTool: false, reviewHours: 0, autoCheckEvery: 0 }))
    const makeAgent = (id, header = {}) => {
      const tools = new Map(); const sections = new Map()
      const c = {
        tools: { register: (t) => tools.set(t.name, t) },
        systemPrompt: { section: (x) => sections.set(x.name, x), context: (x) => sections.set(x.name, x) },
      }
      return { id, options: {}, session: { header, surface: { nodes: [] } }, tools, sections,
        ctx: { inject(_, f) { f(c); return { dispose() {} } }, get: (k) => services[k] } }
    }
    const ownerId = 'session-' + randomUUID()
    const owner = makeAgent(ownerId)
    await events['agent/created'][0]({ agent: owner })
    const abilities = owner.sections.get('dsh-pipem:abilities')?.text ?? ''
    assert.ok(abilities.length > 0)
    assert.ok(abilities.includes('# Review'), 'abilities 必须带头条 # Review')
    assert.ok(abilities.includes('Review once a day') || abilities.includes('Review roughly once a day'))
    assert.ok(!abilities.includes('undefined'))
    ok('owner 会话的 dsh-pipem:abilities 含 # Review 复盘指引')

    // 负向对照：直接传旧的 'normal' 键，filter(Boolean) 会把段落整个吞掉
    const { abilitiesText } = await import('../lib/heart-abilities.js')
    const bad = abilitiesText({ memory: 'heart', proactive: 'normal', fork: false, others: [], im: false, bili: false }, { biliIds: [] })
    assert.ok(!bad.includes('# Review'))
    ok('负向对照：proactive=normal（旧值）没有 # Review（断言的判别力来自这里）')

    // ── 3. rhythm.note 恢复：owner 新高消息记钟点，去重、客人不记 ────────
    head('3 「ta 常在的钟点」：owner 新消息才记录，重放不重复记，客人不记')
    const msg = (id, text) => ({ role: 'user', id, source: { kind: 'user' }, content: [{ type: 'text', text }] })
    const step = (agent, messages) => events['agent/pre-step'][0](
      { agent, messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages, startsRequestSeries: true }),
    )
    const rhythmFile = path.join(root, 'heart', 'rhythm.json')
    const sumRhythm = () => {
      if (!fs.existsSync(rhythmFile)) return 0
      const v = JSON.parse(fs.readFileSync(rhythmFile, 'utf8'))
      return Object.values(v.days).reduce((n, arr) => n + arr.reduce((x, y) => x + y, 0), 0)
    }
    const m1 = msg('m-1', 'hello')
    await step(owner, [m1])
    assert.equal(sumRhythm(), 1, '第一条 owner 用户消息应写入 rhythm.json')
    ok('owner 第一条新消息后 rhythm.json 出现，计数 0→1')
    await step(owner, [m1])
    assert.equal(sumRhythm(), 1, '同一条消息重放不得重复计数')
    ok('同一条消息重放，计数仍为 1（去重有效）')
    await step(owner, [msg('m-2', 'again')])
    assert.equal(sumRhythm(), 2, '第二条新消息应再记一次')
    ok('第二条新消息，计数 1→2')

    const guest = makeAgent('qqb-p-900000001')
    await events['agent/created'][0]({ agent: guest })
    await step(guest, [msg('g-1', 'hi from guest')])
    assert.equal(sumRhythm(), 2, '客人消息不计入 ta 的作息')
    ok('客人（qqb-p-…）的消息不计入 ta 的作息')
  }

  // ── 4. 设置面板不再显示已废弃的 warnAtRatio ──────────────────────────
  head('4 设置面板去掉了废弃的 warnAtRatio 行，Config 仍保留该键')
  {
    const client = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
    const index = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
    assert.ok(!client.includes("sw('warnAtRatio')"), 'UI 中不应再有 warnAtRatio 开关行')
    assert.ok(!client.includes("'warnAtRatio.hint'"), 'UI 中不应再有 warnAtRatio 的旧提示')
    assert.ok(!client.includes('必须大于提醒阈值'), 'haltAtRatio 提示不应再引用已废弃的提醒阈值')
    assert.ok(/warnAtRatio:\s*z\.number/.test(index), 'Config 必须保留 warnAtRatio 键（老配置兼容）')
    ok('面板移除 warnAtRatio 行与旧提示；Config 键仍在')
  }

  // ── 5. 账本 id 不因坏行撞号 ──────────────────────────────────────────
  head('5 账本 id 用 max(id)+1：中间有坏行时不撞已有 id')
  {
    const dir = path.join(root, 'ledger-2')
    const s = new PipemStore(dir); s.ensure()
    fs.writeFileSync(s.file, [
      JSON.stringify({ id: 1, at: '2026-12-01T00:00:00.000Z', what: 'a', why: 'y', guard: 'g1', scope: 'code', cost: '' }),
      '{not json',
      JSON.stringify({ id: 3, at: '2026-12-02T00:00:00.000Z', what: 'b', why: 'y', guard: 'g3', scope: 'code', cost: '' }),
    ].join('\n') + '\n', 'utf8')
    const rec = s.add({ what: 'c', why: 'y', guard: 'g-new', scope: 'code' })
    assert.equal(rec.id, 4, '新 id 必须是 4（旧实现 items.length+1=3 会撞 id 3）')
    const bad = s.all().bad
    assert.equal(bad, 1)
    ok('坏行存在时新记录 id=4（不撞已有的 3）')

    const book = new HeartStore(path.join(root, 'heart-2'))
    fs.mkdirSync(path.join(root, 'heart-2'), { recursive: true })
    fs.writeFileSync(path.join(root, 'heart-2', 'notes.jsonl'), [
      JSON.stringify({ id: 1, at: '2026-12-01T00:00:00.000Z', text: 'a', session: 's' }),
      '{broken',
      JSON.stringify({ id: 3, at: '2026-12-02T00:00:00.000Z', text: 'b', session: 's' }),
    ].join('\n') + '\n', 'utf8')
    const n = book.addNote('c', 's')
    assert.equal(n.id, 4, '随手记新 id 也应是 4')
    ok('心事本坏行后新随手记 id=4（不撞 3）')
  }

  // ── 6. npm 打包完整性：防 Windows 大 inode 精度碰撞把文件当成硬链接 ──
  // 2026-12-30 发布 0.10.1 时实遇：edit 后的 index.js / store.js 拿到两个相邻的
  // 64 位 inode（…212 / …211），各自又与 profile 硬链接（nlink=2）。node-tar 用
  // JS number 比较 inode，>2^53 的相邻值被舍成同一个 double，于是 tar 把 store.js
  // 记成「指向 index.js 的 hardlink 0 字节条目」。npm pack --dry-run --json 会如实
  // 报出 store.js 的 size=0。这里逐文件核对打包清单里的大小 == 磁盘大小。
  head('6 npm pack：lib 下每个 .js 都是独立正文件（不是 0 字节硬链接）')
  {
    const pkgRoot = fileURLToPath(new URL('..', import.meta.url))
    const out = execFileSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['pack', '--dry-run', '--json'],
      { cwd: pkgRoot, encoding: 'utf8', timeout: 90000, shell: process.platform === 'win32' },
    )
    const pack = JSON.parse(out)[0]
    const files = new Map(pack.files.map((f) => [f.path, f.size]))
    let checked = 0
    for (const [rel, size] of files) {
      if (!/^lib\/.+\.js$/.test(rel)) continue
      const actual = fs.statSync(path.join(pkgRoot, ...rel.split('/'))).size
      assert.equal(size, actual, `打包后 ${rel} 大小 ${size} ≠ 磁盘 ${actual}（被当成硬链接/截断）`)
      checked++
    }
    assert.ok(checked >= 26, `只核对到 ${checked} 个 lib/*.js，清单不完整`)
    ok(`npm pack 里 ${checked} 个 lib/*.js 大小全部与磁盘一致（store.js 不是 0 字节硬链接）`)
  }

  console.log('\n' + (pass > 0 ? `审计回归 ${pass} 项全过` : '没有断言跑起来'))
  if (pass === 0) process.exit(1)
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
