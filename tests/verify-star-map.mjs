// 记忆星图数据层验收（2027-01-02，0.11.0）。
// 判据来自需求：真实心事本 → 确定的星图（不虚构节点/关系），布局稳定、可缓存、只给浏览器预览。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HeartStore } from '../lib/heart-store.js'
import {
  buildStarMap, toPublicSnapshot, nodeDetail, StarMapSource,
  STAR_RINGS, PREVIEW_CHARS, STAR_FILES,
} from '../lib/star-map.js'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')
const tmpdir = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-star-' + tag + '-'))

// ── 用真实 HeartStore 写一份带关系的样本 ──
const dir = tmpdir('fixture')
const linkedFile = path.join(dir, 'linked-user.md')
fs.writeFileSync(linkedFile, '# user\n\n第一位外部记忆。\n\n第二位外部记忆。\n', 'utf8')
const store = new HeartStore(dir, () => [linkedFile])
store.setLongterm('关于 ta 的长期笔记第一段。\n\n第二段。' + '这是一段故意写长的文字，用来验证星图预览会截断而不是把整篇长期笔记塞进快照。'.repeat(6), '初始', 's1')
store.setSelf('me', '我是鲸仔。', '初始', 's1')
store.setSelf('with_ta', '和 ta 的相处。', '初始', 's1')
const n1 = store.addNote('第一条随手记，同一会话的起点', 's1')
const n2 = store.addNote('第二条随手记，同一会话的后继', 's1')
const n3 = store.addNote('另一个会话的随手记', 's2')
const n4 = store.addNote('没有 session 的旧笔记', undefined)
store.addNote('# Handoff - 2027-01-01\n交接内容不该进入星图', 's1')
const sum1 = store.addSummary('第一份小结，覆盖前面的随手记', 's1')
const sum2 = store.addSummary('对第一份小结的新理解', 's1', sum1.id)
const p1 = store.addPromise('rule', '一直算数的约定', '2027-02-01', 's1')
const p2 = store.addPromise('habit', '已经做到的约定', undefined, 's1')
store.updatePromise(p2.id, 'done', '做到了', 's1')
const p3 = store.addPromise('joke', '不作数的梗', undefined, 's1')
store.updatePromise(p3.id, 'dropped', '不玩了', 's1')
const t1 = store.addTact('某话题', 'light', '因为……', 's1')
store.addTactNote(t1.id, 'ta 接受这个分寸', 's1')
store.addReview('这次复盘看到了变化', 's1')
const src = new StarMapSource(store)
const map = src._sync().map
const snap = src.snapshot().snapshot
const node = (id) => map.nodes.find((x) => x.id === id)

head('1  节点来自真实心事本，五类以上都在')
console.log('  stats:', JSON.stringify(map.stats))
const want = { longterm: 1, self: 2, tact: 1, promise: 3, summary: 2, review: 1, note: 4, linked: 3 }
for (const k of Object.keys(want)) {
  if (map.stats[k] === want[k]) ok(k + ' = ' + want[k])
  else bad(k + ' 数量不对，应为 ' + want[k], map.stats[k])
}
if (node('note:' + n1.id) && node('note:' + n1.id).text === n1.text) ok('随手记正文来自 HeartStore')
else bad('随手记正文丢失')
if (map.nodes.some((x) => /交接内容/.test(x.text))) bad('Handoff 交接混进了星图')
else ok('Handoff 交接被 HeartStore.notes() 过滤，不进星图')
if (map.nodes.some((x) => x.id === 'longterm') && node('longterm').x === 0 && node('longterm').y === 0) ok('长期笔记固定在星图核心 (0,0)')
else bad('长期笔记没有固定在核心')

head('2  关系边只来自真实字段（同会话相邻 / covers / extends / twin）')
const ek = {}
for (const e of map.edges) ek[e.kind] = (ek[e.kind] || 0) + 1
console.log('  edges:', JSON.stringify(ek))
if (ek.thread === 1) ok('同一会话两条随手记产生 1 条相邻连线')
else bad('thread 边数不对', ek.thread)
if (ek.covers === 1) ok('小结 upTo 覆盖到真实随手记（1 条 covers）')
else bad('covers 边数不对', ek.covers)
if (ek.extends === 1) ok('新理解的 of 指向旧小结（1 条 extends）')
else bad('extends 边数不对', ek.extends)
if (ek.twin === 1) ok('自述双星产生 1 条 twin 边')
else bad('twin 边数不对', ek.twin)
const cover = map.edges.find((e) => e.kind === 'covers')
if (cover && cover.from === 'summary:' + sum1.id && cover.to === 'note:' + n4.id) ok('covers 指向真实存在的随手记 #' + n4.id)
else bad('covers 没有指向真实节点', JSON.stringify(cover))
const ext = map.edges.find((e) => e.kind === 'extends')
if (ext && ext.from === 'summary:' + sum2.id && ext.to === 'summary:' + sum1.id) ok('extends 指向被追加理解的小结')
else bad('extends 不对', JSON.stringify(ext))

head('3  确定性与布局边界：同一份数据每次都落同一颗星')
const mapB = buildStarMap(store, { now: 'fixed' })
let samePos = 0, badPos = 0, maxR = 0
for (const n of map.nodes) {
  const b = mapB.nodes.find((x) => x.id === n.id)
  if (b && b.x === n.x && b.y === n.y) samePos++
  if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) badPos++
  maxR = Math.max(maxR, Math.hypot(n.x, n.y))
}
console.log('  位置相同:', samePos + '/' + map.nodes.length, '| 非有限坐标:', badPos, '| 最大半径:', maxR.toFixed(3))
if (samePos === map.nodes.length) ok('两次构建全部坐标一致（确定性布局）')
else bad('布局不稳定', samePos + '/' + map.nodes.length)
if (badPos === 0) ok('没有 NaN / Infinity 坐标')
else bad('有坏坐标', badPos)
if (maxR <= 0.99) ok('全部节点落在画布半径内（' + maxR.toFixed(3) + ' ≤ 0.99）')
else bad('有节点跑出画布', maxR)
const notes = map.nodes.filter((n) => n.kind === 'note')
const sameSession = notes.filter((n) => n.session === 's1')
if (sameSession.length === 2 && sameSession[0].group === sameSession[1].group && /^会话 · /.test(sameSession[0].groupLabel)) ok('同一会话的随手记聚合到一个星座')
else bad('会话星座聚合失败', JSON.stringify(sameSession.map((n) => [n.group, n.groupLabel])))
const weekNote = notes.find((n) => n.id === 'note:' + n4.id)
if (weekNote && /^无会话 · \d{4}-W\d{2}$/.test(weekNote.groupLabel)) ok('无 session 的旧笔记按 ISO 周归组（' + weekNote.groupLabel + '）')
else bad('无 session 的旧笔记没有按周归组', weekNote && weekNote.groupLabel)
if (new Set(notes.map((n) => n.group)).size >= 3) ok('s1 / s2 / 无会话分属不同星座（' + new Set(notes.map((n) => n.group)).size + ' 个）')
else bad('不同会话被挤进同一星座')

head('4  状态与详情：承诺状态、分寸反应、全文按需取')
const pDone = node('promise:' + p2.id), pDrop = node('promise:' + p3.id), pActive = node('promise:' + p1.id)
if (pDone.state === 'done' && pDrop.state === 'dropped' && pActive.state === 'active') ok('约定状态区分 active / done / dropped')
else bad('约定状态不对', JSON.stringify([pActive.state, pDone.state, pDrop.state]))
if (pDone.text.indexOf('做到了') >= 0 && pDone.meta.updates === 1) ok('约定的追加更新进入详情文本与元数据')
else bad('约定更新丢失')
const tact = node('tact:' + t1.id)
if (tact && tact.text.indexOf('轻轻带过') >= 0 && tact.text.indexOf('ta 接受这个分寸') >= 0 && tact.meta.reactions === 1) ok('分寸带处理方式和 ta 的反应')
else bad('分寸内容不完整')
const d = nodeDetail(map, 'note:' + n1.id)
if (d && d.node.text === n1.text && d.related.some((r) => r.id === 'note:' + n2.id && r.via === 'thread')) ok('详情接口给出全文，并列出同星座相邻节点')
else bad('详情接口不对', d && JSON.stringify(d.related))
if (nodeDetail(map, 'note:不存在') === null) ok('未知 id 返回 null（路由可回 404）')
else bad('未知 id 没有返回 null')
if (map.nodes.every((n) => typeof n.preview !== 'string')) ok('完整快照保留全文（preview 在 public 快照才生成）')
else bad('完整快照形状不对')

head('5  公开快照瘦身：不带全文，预览长度受限；关系不丢')
let leak = 0, longPreview = 0, noPreview = 0
for (const n of snap.nodes) {
  if ('text' in n) leak++
  if (typeof n.preview !== 'string') noPreview++
  else if (n.preview.length > PREVIEW_CHARS) longPreview++
}
console.log('  节点:', snap.nodes.length, '| 携带全文:', leak, '| 预览超长:', longPreview, '| 无预览:', noPreview)
if (leak === 0) ok('公开快照不携带全文')
else bad('公开快照泄漏全文', leak)
if (noPreview === 0 && longPreview === 0) ok('每条节点都有受长度限制的预览（≤ ' + PREVIEW_CHARS + ' 字符）')
else bad('预览不符合约束', JSON.stringify({ noPreview, longPreview }))
if (snap.edges.length === map.edges.length && snap.stats.total === map.nodes.length) ok('公开快照保留边与真实统计')
else bad('公开快照丢了边或统计')
if (snap.nodes.length > 0 && snap.nodes.some((n) => n.preview.length > 0)) ok('预览非空（可见文本由真实数据生成）')
else bad('预览全空')
// 反向对照：不裁剪全文时应当超长，证明 PREVIEW_CHARS 的裁剪真的在工作
const ltPub = snap.nodes.find((x) => x.id === 'longterm')
if (node('longterm').text.length > PREVIEW_CHARS && ltPub && ltPub.preview.length <= PREVIEW_CHARS) ok('长文本确实被裁剪（反向对照：原文 ' + node('longterm').text.length + ' > ' + PREVIEW_CHARS + '）')
else bad('长文本没有被裁剪')

head('6  缓存：文件没变就复用，文件一变 ETag 就失效')
const s2 = new StarMapSource(store)
const a = s2.snapshot(), b = s2.snapshot()
if (a === b || a.snapshot === b.snapshot) ok('同一指纹返回同一个缓存对象（未重建）')
else bad('缓存没有命中')
if (a.etag === b.etag) ok('ETag 稳定：' + a.etag)
else bad('ETag 不稳定')
const n5 = store.addNote('新增一条记录后，星图应更新', 's1')
const c = s2.snapshot()
if (c.etag !== a.etag) ok('写入新笔记后 ETag 变化（缓存自动失效）')
else bad('写入后 ETag 没变')
if (c.snapshot.stats.note === a.snapshot.stats.note + 1) ok('刷新后的快照包含新笔记（' + a.snapshot.stats.note + ' → ' + c.snapshot.stats.note + '）')
else bad('刷新后节点数没变')
if (c.snapshot.edges.some((e) => e.kind === 'thread' && (e.from === 'note:' + n5.id || e.to === 'note:' + n5.id))) ok('新笔记自动接入同会话星座连线')
else bad('新笔记没有接入星座线程')

head('7  空星图与坏输入：不抛错、不编造节点')
{
  const empty = buildStarMap({
    notes: () => [], summaries: () => [], promises: () => [], tacts: () => [],
    self: () => '', longterm: () => '', readJsonl: () => [], linkedItems: () => [],
  })
  const pub = toPublicSnapshot(empty)
  if (empty.nodes.length === 0 && empty.edges.length === 0 && empty.stats.total === 0) ok('空心事本 → 0 节点 0 边（不造假星）')
  else bad('空数据产生了内容', JSON.stringify(empty.stats))
  if (pub.nodes.length === 0 && nodeDetail(empty, 'x') === null) ok('空快照与空详情都安全')
  else bad('空数据接口异常')
}
{
  const weird = buildStarMap({
    notes: () => [{ id: 1, text: '   ', at: 'bad' }, { id: 2, text: '只有文本', at: null }],
    summaries: () => [{ id: 1, text: '小结', of: 99, upTo: 999 }],
    promises: () => [], tacts: () => [], self: () => '', longterm: () => '',
    readJsonl: () => [], linkedItems: () => [],
  })
  let invalid = 0
  for (const n of weird.nodes) if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) invalid++
  if (weird.nodes.length === 2 && invalid === 0) ok('坏时间/空文本被安全处理，不产生坏坐标')
  else bad('坏输入处理不对', JSON.stringify({ nodes: weird.nodes.length, invalid }))
  if (weird.edges.length === 0) ok('指向不存在节点的边被丢弃（不画假关系）')
  else bad('保留了指向不存在节点的边', JSON.stringify(weird.edges))
}

head('8  压力：1500 条随手记构建 + 公开快照在预算内')
{
  const many = []
  for (let i = 1; i <= 1500; i++) {
    many.push({ id: i, at: new Date(2026, 0, 1, 0, i).toISOString(), session: i % 3 === 0 ? undefined : 'sess-' + (i % 42), text: '压力样本 ' + i + ' ' + '记忆内容'.repeat(12), alpha: (i % 10) / 10 })
  }
  const fake = {
    notes: () => many,
    summaries: () => Array.from({ length: 60 }, (_, i) => ({ id: i + 1, at: new Date(2026, 0, 2, 0, i).toISOString(), text: '小结 ' + i, upTo: 10 + i * 20 })),
    promises: () => Array.from({ length: 24 }, (_, i) => ({ id: i + 1, kind: 'item', type: 'rule', text: '约定 ' + i, at: new Date(2026, 0, 3).toISOString() })),
    tacts: () => [], self: () => 'self', longterm: () => '核心\n\n第二段', readJsonl: () => [], linkedItems: () => [],
  }
  const t0 = performance.now()
  const big = buildStarMap(fake)
  const pub = toPublicSnapshot(big)
  const ms = performance.now() - t0
  let badP = 0
  for (const n of pub.nodes) if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) badP++
  console.log('  1500 notes + 60 summaries + 24 promises → ' + pub.nodes.length + ' nodes / ' + pub.edges.length + ' edges / ' + ms.toFixed(1) + 'ms / ' + Math.round(JSON.stringify(pub).length / 1024) + 'KB')
  if (ms < 1500) ok('构建 + 公开快照耗时 ' + ms.toFixed(1) + 'ms（预算 1500ms）')
  else bad('构建超预算', ms.toFixed(1) + 'ms')
  if (badP === 0) ok('大规模场景没有坏坐标')
  else bad('大规模场景坐标异常', badP)
}

head('9  宿主集成：路由带认证、只让 owner 读、旧归档没有回来')
const hostSrc = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
const clientSrc = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const authCount = (hostSrc.match(/auth:\s*'required'/g) || []).length
if (authCount >= 2 && hostSrc.includes("path: '/dsh-pipem/star-map'") && hostSrc.includes("path: '/dsh-pipem/star-map/node'")) ok('两条星图路由都声明 auth:required')
else bad('路由认证/路径不完整', authCount)
if (hostSrc.includes("peer?.principal?.kind === 'owner'")) ok('路由处理里只放行 owner（私有心事本不开放给客人）')
else bad('缺少 owner 校验')
if (clientSrc.includes("starSlots.inject('main'") && clientSrc.includes("starSlots.inject('sidebar.panellist'") && clientSrc.includes("id: STAR_KEY")) ok('客户端注册了 main + sidebar.panellist（同一个 STAR_KEY）')
else bad('客户端星图插槽注册缺失')
if (!/sidebar\.right\.pane\.tab/.test(clientSrc) && !/dsh-pipem-plan-all/.test(clientSrc)) ok('旧计划归档入口没有跟着回来')
else bad('旧归档入口复现')
const clientCode = clientSrc.split('\n').map((line) => { const i = line.indexOf('//'); return i >= 0 ? line.slice(0, i) : line }).join('\n')
const knownTokens = ['--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary']
const usedTokens = [...new Set(clientCode.match(/--dsw-alias-[a-z0-9-]+/g) || [])]
if (usedTokens.length > 0 && usedTokens.every((v) => knownTokens.includes(v))) ok('星图没有引入新的未验证 --dsw token（扫到 ' + usedTokens.length + ' 个）')
else bad('出现了未知的 --dsw token', usedTokens.filter((v) => !knownTokens.includes(v)).join(','))

// 清理
try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
console.log('\n' + (fails === 0 ? '记忆星图数据层 9 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
