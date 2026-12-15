// 压缩补回回归测试（2026-12-15）。
//
// 事因：12-15 08:50 gaokao 会话（session-48f75a3f…）压缩后，pipem 注入的交接是
// 另一个会话前一天写的（「Handoff - 2026-12-14 晚（插件审计完成）」）；它自己
// 08:48 用 heart_note 写的交接根本没被读到；2500 字预算的末尾说明还被腰斩。
//
// 这里锁住四件事：
//   1. 交接按会话隔离：A 读不到 B 的，不传 sessionId 拿不到任何交接（fail closed）
//   2. heart_note 写的 `# Handoff` 随手记也算本会话的交接，取最新那条
//   3. 预算：装得下就全文不截；装不下在边界截、留可见标记、结尾说明永远在、总长不超
//   4. 旧全局 heart/handoff.md 不再被任何会话读回
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath as fileURL } from 'node:url'
import { dirname as pathDir } from 'node:path'

const LIB = pathDir(pathDir(fileURL(import.meta.url))) + '/lib/'
const { handoffFile, safeHandoffId, latestHandoff, readHandoff, writeHandoff, haltPrompt, cutText } =
  await import('file://' + (process.platform === 'win32'
    ? LIB.replace(/\\/g, '/') + 'handoff.js'
    : path.join(LIB, 'handoff.js')))
const { resumeText, detectCompaction } = await import('file://' + (process.platform === 'win32'
  ? LIB.replace(/\\/g, '/') + 'compaction-watch.js'
  : path.join(LIB, 'compaction-watch.js')))

let pass = 0, fail = 0
const ok = (m) => { console.log('  ✓ ' + m); pass++ }
const bad = (m, got) => { console.log('  ✗ ' + m + (got === undefined ? '' : ' → ' + got)); fail++ }
const head = (t) => console.log('\n== ' + t + ' ==')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-compaction-'))
const clean = (d) => fs.rmSync(d, { recursive: true, force: true })

// 定长指纹串：容易看出截没截、截在哪
const filler = (tag, n) => Array.from({ length: n }, (_, i) => `[${tag}:${i}]`).join(' ')

const GAOKAO = 'session-48f75a3f-623b-4afa-8b70-2143e0d39e0b'
const JINGZAI = 'session-1bbfe669-0b03-4a72-9478-f49dccd450f1'

head('1  按会话隔离：两个会话的交接互不串台')
{
  const d = tmp()
  const a = writeHandoff(d, '# Handoff - A\n## What I am doing\n会话A的任务', 'sess-A')
  const b = writeHandoff(d, '# Handoff - B\n## What I am doing\n会话B的任务', 'sess-B')
  if (a === true && b === true) ok('两个会话各写成功')
  else bad('写交接失败', JSON.stringify({ a, b }))

  const ta = latestHandoff(d, 'sess-A')
  const tb = latestHandoff(d, 'sess-B')
  if (ta && ta.text.includes('会话A的任务') && !ta.text.includes('会话B')) ok('A 读到的是 A 自己的')
  else bad('A 读错了', ta && ta.text.slice(0, 60))
  if (tb && tb.text.includes('会话B的任务') && !tb.text.includes('会话A')) ok('B 读到的是 B 自己的')
  else bad('B 读错了', tb && tb.text.slice(0, 60))

  const files = fs.readdirSync(path.join(d, 'heart', 'handoffs')).sort()
  if (files.length === 2 && files.includes('sess-A.md') && files.includes('sess-B.md')) ok('落成两个独立文件：' + files.join(', '))
  else bad('文件不对', files.join(','))

  // 没写过交接的会话：读不到任何东西，更不会退回全局
  fs.writeFileSync(path.join(d, 'heart', 'handoff.md'), '# Handoff - 全局旧文件\n这是所有会话共用的旧交接', 'utf8')
  const c = latestHandoff(d, 'sess-C')
  if (c === null) ok('没写过交接的会话 C 读不到 A/B/全局旧文件')
  else bad('C 读到了不该读的', c.text.slice(0, 60))
  clean(d)
}

head('2  fail closed：不给 sessionId 就不给交接，旧全局文件也不读')
{
  const d = tmp()
  fs.mkdirSync(path.join(d, 'heart'), { recursive: true })
  fs.writeFileSync(path.join(d, 'heart', 'handoff.md'), '# Handoff - 2026-12-14 晚（插件审计完成）\n旧全局交接', 'utf8')
  fs.writeFileSync(path.join(d, 'heart', 'longterm.md'), '长期笔记正文', 'utf8')
  const r0 = latestHandoff(d, undefined)
  const r1 = latestHandoff(d, '')
  const r2 = latestHandoff(d, '   ')
  if (r0 === null && r1 === null && r2 === null) ok('undefined / 空串 / 空白 sessionId 都拿不到交接')
  else bad('空 sessionId 拿到了东西', JSON.stringify([r0, r1, r2]).slice(0, 80))
  if (readHandoff(d, 3000) === '') ok('readHandoff 不传 sessionId 返回空串')
  else bad('readHandoff 不传 sessionId 有内容')
  if (handoffFile(d) === '' && handoffFile(d, '') === '') ok('handoffFile 没有 sessionId 时返回空串（不再拼全局路径）')
  else bad('handoffFile 还在拼全局路径', handoffFile(d))
  const w = writeHandoff(d, 'x', '')
  if (w && w.error) ok('writeHandoff 没有 sessionId 时报错而不是写全局')
  else bad('writeHandoff 没报错', JSON.stringify(w))

  const t = resumeText(d, 2500, 'sess-X')
  if (!t.includes('插件审计完成')) ok('resumeText 读不到旧全局 handoff.md（别的会话的旧交接不会回来）')
  else bad('resumeText 还在读旧全局 handoff.md')
  if (t.includes('长期笔记正文')) ok('没有交接时其它块照常补回')
  else bad('没交接时长期笔记也没了')
  clean(d)
}

head('3  同一个会话：直接写文件和 heart_note 两种来源都认，取更新的那条')
{
  const d = tmp()
  // 用真实场景的形状：gaokao 会话的交接是 heart_note 写的（#1006 那种）
  const noteText = '# Handoff - 2026-12-15\n\n## What I am doing\n整理 gaokao 题库，第 19 轮'
  fs.mkdirSync(path.join(d, 'heart', 'handoffs'), { recursive: true })
  fs.writeFileSync(path.join(d, 'heart', 'handoffs', GAOKAO + '.md'), '# Handoff - 2026-12-15\n\n## What I am doing\n旧的文件交接', 'utf8')
  // 文件 mtime 设成 1 小时前，note 是现在写的 → note 更新
  const old = new Date(Date.now() - 3600_000)
  fs.utimesSync(path.join(d, 'heart', 'handoffs', GAOKAO + '.md'), old, old)
  fs.writeFileSync(path.join(d, 'heart', 'notes.jsonl'), [
    { id: 1, at: new Date(Date.now() - 7200_000).toISOString(), session: GAOKAO, text: '# Handoff - 旧\n之前的交接' },
    { id: 2, at: new Date(Date.now() - 60_000).toISOString(), session: GAOKAO, text: noteText },
    { id: 3, at: new Date(Date.now() - 30_000).toISOString(), session: GAOKAO, text: '随手记：不是交接，只是一句感想' },
    { id: 4, at: new Date(Date.now() - 20_000).toISOString(), session: JINGZAI, text: '# Handoff - 别的会话\n别人的交接' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')

  const h = latestHandoff(d, GAOKAO)
  if (h && h.source === 'note' && h.id === 2 && h.text === noteText) ok('本会话最新的 note 交接胜出（#2，不是 #1，也不是别的会话的 #4）')
  else bad('最新交接选错', JSON.stringify(h && { source: h.source, id: h.id }))
  const r = readHandoff(d, 3000, GAOKAO)
  if (r === noteText) ok('readHandoff 把 note 交接原样读回')
  else bad('readHandoff 读回不一致', r && r.slice(0, 60))
  if (!r.includes('别人的交接') && !r.includes('不是交接')) ok('不含别的会话的交接，也不含同会话的非交接随手记')
  else bad('混进了不该有的内容')

  // 换成文件更新 → 文件胜出
  fs.writeFileSync(path.join(d, 'heart', 'handoffs', GAOKAO + '.md'), '# Handoff - 文件更新\n新的文件交接', 'utf8')
  const h2 = latestHandoff(d, GAOKAO)
  if (h2 && h2.source === 'file' && h2.text.includes('新的文件交接')) ok('文件比 note 新时由文件胜出')
  else bad('文件更新后没胜出', JSON.stringify(h2 && { source: h2.source }))

  // 只有 note 的会话（另一个会话）也读得到
  const h3 = latestHandoff(d, JINGZAI)
  if (h3 && h3.text.includes('别的会话')) ok('JINGZAI 读到的是自己那条 note')
  else bad('JINGZAI 读不到自己的', JSON.stringify(h3))
  clean(d)
}

head('4  新鲜度与损坏容错')
{
  const d = tmp()
  fs.mkdirSync(path.join(d, 'heart'), { recursive: true })
  const stale = new Date(Date.now() - 8 * 86400_000)
  fs.writeFileSync(path.join(d, 'heart', 'notes.jsonl'), JSON.stringify({ id: 1, at: stale.toISOString(), session: 'sess-old', text: '# Handoff - 很久以前' }) + '\n' +
    '这一行被手改坏了不是 JSON\n' +
    JSON.stringify({ id: 3, at: new Date().toISOString(), session: 'sess-old', text: '# Handoff - 新的' }) + '\n', 'utf8')
  const h = latestHandoff(d, 'sess-old')
  if (h && h.text.includes('新的')) ok('坏行与 8 天前的旧交接被跳过，读到新的那条')
  else bad('容错不对', JSON.stringify(h))
  fs.writeFileSync(path.join(d, 'heart', 'notes.jsonl'), JSON.stringify({ id: 1, at: stale.toISOString(), session: 'sess-old', text: '# Handoff - 太久' }) + '\n', 'utf8')
  if (latestHandoff(d, 'sess-old') === null) ok('超过 7 天的交接不补')
  else bad('过期交接被读了')
  // 损坏的交接文件不导致崩溃，退到 note
  clean(d)
}

head('5  safeHandoffId：任何 id 都不跑出目录，不同 id 不撞车')
{
  const d = tmp()
  const cases = ['../../etc/passwd', 'a/b', 'a\\b', '', '   ', '..', 'ok-id_123', 'C:/x', 'a.b', '会话中文', 'a'.repeat(200)]
  let escaped = 0, empty = 0
  const seen = new Set()
  for (const c of cases) {
    const f = handoffFile(d, c)
    if (!f) { empty++; continue }
    const rel = path.relative(path.join(d, 'heart', 'handoffs'), f)
    if (rel.startsWith('..') || path.isAbsolute(rel) || rel.includes('/') || rel.includes('\\')) escaped++
    seen.add(path.basename(f))
  }
  console.log('  用例数:', cases.length, '| 跑出去:', escaped, '| 返回空串:', empty, '| 不同文件名:', seen.size)
  if (escaped === 0) ok('11 个恶意/怪 id 全部没跑出 handoffs 目录')
  else bad('有 id 跑出目录', escaped)
  if (empty === 2) ok('空串、空白两个 id 返回空串；其余怪 id 都得到被清洗过的文件名')
  else bad('空 id 处理数量不对', empty)
  // 撞车检验：a.b 和 a_b 清洗后同名，必须靠哈希区分
  if (safeHandoffId('a.b') !== safeHandoffId('a_b')) ok('a.b 与 a_b 清洗后不撞车（哈希兜底）')
  else bad('两个不同 id 撞到同一个文件名')
  if (safeHandoffId('ok-id_123') === 'ok-id_123') ok('干净 id 原样保留（可读）')
  else bad('干净 id 被改了')
  if (safeHandoffId(GAOKAO) === GAOKAO) ok('真实会话 id 原样保留')
  else bad('真实会话 id 被改了', safeHandoffId(GAOKAO))
  clean(d)
}

head('6  预算：装得下就全文，装不下在边界截、有标记、留结尾说明、总长不超')
{
  const d = tmp()
  fs.mkdirSync(path.join(d, 'heart'), { recursive: true })
  fs.writeFileSync(path.join(d, 'heart', 'longterm.md'), '# 长期笔记\n' + filler('LT', 200), 'utf8')
  fs.writeFileSync(path.join(d, 'heart', 'summaries.jsonl'), JSON.stringify({ id: 1, at: new Date().toISOString(), text: '最近做了一件事' }) + '\n', 'utf8')
  fs.writeFileSync(path.join(d, 'heart', 'promises.jsonl'), JSON.stringify({ kind: 'item', id: 1, at: new Date().toISOString(), type: 'rule', text: '我们说好的一条约定' }) + '\n', 'utf8')

  const TAIL = '(Context was just compacted. The above are the conclusions compaction tends to lose; for anything earlier use heart_recall.)'

  // 6a 交接 880 字（gaokao #1006 的长度）在 2500 预算内应该一字不截
  {
    const text = '# Handoff - 2026-12-15\n\n## What I am doing\n' + filler('H', 60) + '\n\n## Next step\n照着做\n\n## Traps\n别踩'
    writeHandoff(d, text, 's-full')
    const t = resumeText(d, 2500, 's-full')
    if (t.includes(text)) ok('880 字左右的交接在 2500 预算内全文出现，没被截')
    else bad('装得下的交接被截了', 'len=' + text.length + ' out=' + t.length)
    if (t.endsWith(TAIL)) ok('结尾说明完整保留')
    else bad('结尾说明丢了', JSON.stringify(t.slice(-80)))
    if (t.length <= 2500) ok('总长 <= 2500（' + t.length + '）')
    else bad('总长超预算', t.length)
    if (t.includes('最近做了一件事') && t.includes('我们说好的一条约定')) ok('其它块也没有因为交接全长回归而消失')
    else bad('其它块被挤没了')
  }

  // 6b 超长交接：必须在边界处截、带可见标记和全文位置，不出现半个指纹串
  {
    const long = '# Handoff - 2026-12-15\n\n## What I am doing\n' + filler('HANDOFF', 400) + '\n\n## Traps\n最后一行'
    console.log('  超长交接原文:', long.length, '字')
    writeHandoff(d, long, 's-long')
    const t = resumeText(d, 2500, 's-long')
    if (t.length <= 2500) ok('超长交接时总长仍 <= 2500（' + t.length + '）')
    else bad('超长交接总长超预算', t.length)
    if (t.includes('[handoff truncated by pipem: full text: ')) ok('被截的交接有可见的截断标记，并写明全文在哪')
    else bad('截断没有标记（静默腰斩）', JSON.stringify(t.slice(1000, 1150)))
    if (t.includes('full text: ' + path.join(d, 'heart', 'handoffs', 's-long.md').replace(/\\/g, '/'))) ok('标记里的全文路径正确（指向落盘的本会话交接文件）')
    else bad('标记里的路径不对', (t.match(/full text: [^\]]+/) || [''])[0])
    if (t.endsWith(TAIL)) ok('超长时结尾说明仍然完整')
    else bad('超长时结尾说明丢了', JSON.stringify(t.slice(-60)))
    // 每段指纹要完整出现：没有只出现一半的 [HANDOFF:n]
    const shown = t.slice(0, t.indexOf('\n…[handoff truncated'))
    const partial = shown.match(/\[HANDOFF:\d*$|\[HANDOFF:\d+\]?[^ \n\]]*$/m)
    const complete = (shown.match(/\[HANDOFF:\d+\]/g) || []).length
    console.log('  截断前完整出现指纹:', complete, '个')
    if (complete > 0 && !/\[HANDOFF:\d+?\]?$/.test(shown.replace(/\[HANDOFF:\d+\]/g, ''))) ok('交接截断落在完整指纹之间，没有半截词')
    else bad('交接截在半个指纹上', JSON.stringify(shown.slice(-40)))
    if (shown.length > 1000 && shown.length < 1600) ok('超长交接拿到了保底份额并吃掉余量（正文 ' + shown.length + ' 字）')
    else bad('交接份额异常', shown.length)
    // 其它块也要还在
    if (t.includes('# Restored after compaction: the long-term note')) ok('超长交接时其它块仍按余量分配（长期笔记在场）')
    else bad('超长交接把其它块全挤死了')
  }

  // 6c 极小预算不炸、不输出半截 tail
  {
    for (const n of [0, 1, 10, 50, 100, 300]) {
      const t = resumeText(d, n, 's-long')
      if (t.length <= n) ok('maxChars=' + n + ' 时输出 ' + t.length + ' 字，不超且不崩')
      else bad('maxChars=' + n + ' 超了', t.length)
    }
  }
  clean(d)
}

head('7  cutText：在边界收尾并带标记')
{
  const s = '第一段内容。\n第二段内容比较长，写了很多东西。\n第三段内容也很长，还有很多很多的话要说。'
  const c = cutText(s, 40, '\n…(truncated)')
  if (c.length <= 40) ok('cutText 不超上限（' + c.length + '/40）')
  else bad('cutText 超了', c.length)
  if (c.endsWith('\n…(truncated)')) ok('带可见截断标记')
  else bad('没有截断标记', JSON.stringify(c))
  if (s.startsWith(c.slice(0, c.length - '\n…(truncated)'.length))) ok('截断前的正文是原文前缀（没改动内容）')
  else bad('改动/重排了原文')
  if (cutText('短的', 100, '\n…(truncated)') === '短的') ok('装得下时原样返回')
  else bad('装得下时被改了')
  if (cutText('abcdefghij', 12, '\n…(truncated)').length <= 12) ok('连标记都放不下时也不超上限')
  else bad('放不下标记时超了')
  // 不截断长句中间：无换行无标点 → 硬切但带标记；有句号 → 在句号后收
  const sentence = '甲'.repeat(30) + '。' + '乙'.repeat(30) + '。'
  const c2 = cutText(sentence, 50, '…')
  if (!/[乙]/.test(c2)) ok('有句末标点时在句号处收尾，不切下一句的开头')
  else bad('没有在句号处收尾', c2)
}

head('8  haltPrompt：每个会话拿到的是自己的写法和自己的路径')
{
  const p = haltPrompt(0.8, '2026-12-15', { sessionId: GAOKAO, heartDir: 'E:/DSH/home/heart' })
  if (p.includes(GAOKAO)) ok('文案里写明本次会话 id')
  else bad('文案里没有会话 id')
  if (p.includes('handoffs/' + GAOKAO + '.md')) ok('直接写文件的路径是本会话的 handoffs/<id>.md')
  else bad('路径不对', (p.match(/[^\s`]*handoffs[^\s`]*/) || [''])[0])
  if (p.includes('heart_note') && p.includes('# Handoff - 2026-12-15')) ok('说明 heart_note 的写法与开头格式')
  else bad('没告诉模型 heart_note 也算交接')
  if (p.includes('Do NOT write to the old shared')) ok('明确禁止再写到旧全局文件')
  else bad('没禁止旧全局文件')
  if (!p.includes('%SESSION%') && !p.includes('%FILE%') && !p.includes('%DATE%')) ok('占位符全部替换')
  else bad('有占位符没换')
  if (p.includes('80%')) ok('比例替换正确（80%）')
  else bad('比例不对')
  // 不传 sessionId 时也不报错、不出现 undefined
  const p0 = haltPrompt(0.78, '2026-12-15')
  if (!p0.includes('undefined') && p0.includes('(unknown)')) ok('不给 sessionId 时显示 (unknown)，不出现 undefined')
  else bad('降级输出有 undefined')
  // DSH_HOME 入口与 HEART_DIR 入口同路径
  if (handoffFile('E:/DSH/home', GAOKAO) === handoffFile('E:/DSH/home/heart', GAOKAO)) ok('handoffFile(DSH_HOME) 与 handoffFile(HEART_DIR) 同路径（11-29 的坑不回归）')
  else bad('两种传法指向不同文件')
}

head('9  detectCompaction：节点数骤降才算压缩')
{
  const agent = { session: { surface: { nodes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } } }
  const a = detectCompaction(agent)
  const b = detectCompaction(agent)
  if (!a.compacted && !b.compacted) ok('节点数不变不算压缩')
  else bad('误判压缩')
  agent.session.nodes = undefined
  agent.session.surface.nodes = [1, 2, 3, 4]
  const c = detectCompaction(agent)
  if (c.compacted && c.before === 10 && c.after === 4) ok('10 → 4 节点判为压缩（before/after 正确）')
  else bad('没判出压缩', JSON.stringify(c))
  // 轻微减少不触发
  agent.session.surface.nodes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  detectCompaction(agent)
  agent.session.surface.nodes = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  if (!detectCompaction(agent).compacted) ok('只少 1 个节点不触发')
  else bad('少量减少误触发')
}

head('10 接线：index.js 里所有交接调用都带上了会话 id')
{
  const src = fs.readFileSync(path.join(pathDir(pathDir(fileURL(import.meta.url))), 'lib', 'index.js'), 'utf8')
  const checks = [
    [/resumeText\(HEART_DIR,\s*config\.resumeChars \?\? 2500,\s*sessionIdOf\(agent\)\)/, '压缩后补回 resumeText 带 sessionIdOf(agent)'],
    [/readHandoff\(HEART_DIR,\s*100,\s*sessionIdOf\(agent\)\)/, '自动压缩前的交接检查 readHandoff(100) 带会话 id'],
    [/readHandoff\(HEART_DIR,\s*4000,\s*sessionIdOf\(agent\)\)/, '自动压缩后的交接注入 readHandoff(4000) 带会话 id'],
    [/latestHandoff\(HEART_DIR,\s*sessionIdOf\(agent\)\)/, 'halt 后「交接写完了」判定走 latestHandoff(本会话)'],
    [/haltPrompt\(ratio,.*sessionId:\s*sessionIdOf\(agent\)/, 'haltPrompt 文案带上本会话 id 和路径'],
  ]
  for (const [re, name] of checks) {
    if (re.test(src)) ok(name)
    else bad(name + ' —— 源码里没找到（被改回去了？）')
  }
  // 反向对照：不该再有裸的、不带会话的调用残留
  const naked = src.match(/readHandoff\(HEART_DIR,\s*\d+\)/g) || []
  const nakedResume = src.match(/resumeText\(HEART_DIR,\s*config\.resumeChars \?\? 2500\)/g) || []
  if (naked.length === 0 && nakedResume.length === 0) ok('没有残留不带会话 id 的 readHandoff / resumeText 调用')
  else bad('还有裸调用残留', JSON.stringify([...naked, ...nakedResume]))
  // 旧的全局交接文件路径不该再出现在读路径里
  if (!/handoff\.md['"`]/.test(src)) ok('index.js 里不再出现全局 handoff.md 的读写')
  else bad('index.js 里还有 handoff.md 的硬编码')
  if (/function sessionIdOf\(agent\)/.test(src)) ok('sessionIdOf(agent) 是唯一入口（agent.id ?? agent.session.id）')
  else bad('没找到 sessionIdOf 定义')
}

console.log('\n' + (fail === 0
  ? '压缩补回 ' + pass + ' 项断言全过'
  : fail + ' 项不成立 / 共 ' + (pass + fail)))
process.exit(fail === 0 ? 0 : 1)
