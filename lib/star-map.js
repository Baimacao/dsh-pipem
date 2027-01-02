// star-map.js —— 记忆星图的数据层。
//
// 只读 <DSH_HOME>/heart/ 里已经存在的心事本，不改任何记录。输出两份：
//   buildStarMap(store)  → 完整快照（含全文，只给 host 用）
//   toPublicSnapshot(map) → 给浏览器的轻量快照（去掉全文，只留预览）
//
// 视觉编码是真实关系，不是随机摆点：
//   · 核心 = 长期笔记；内圈 = 自述 / 分寸 / 约定 / 小结 / 复盘（各有轨道）
//   · 外圈星云 = 随手记，按「会话」聚成星座；没有会话的旧笔记按 ISO 周归档
//   · 同一星座内按 id（时间）顺序连成线；小结的 covers/extends 边也只来自真实字段
// 坐标归一化到 [-1, 1]，布局是确定性的：同一条记录每次都在同一颗星上。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { scoreImportance } from './importance.js'
import { PROMISE_TYPE, PROMISE_STATUS, TACT_LEVEL, stamp } from './heart-store.js'

export const STAR_MAP_VERSION = 1
export const PREVIEW_CHARS = 180
export const STAR_FILES = [
  'notes.jsonl', 'summaries.jsonl', 'promises.jsonl', 'tact.jsonl', 'review.jsonl',
  'longterm.md', 'self.md', 'self-with-ta.md',
]

const TAU = Math.PI * 2
const GOLDEN_ANGLE = 2.399963229728653

// 轨道半径（归一化坐标，1 = 画布短边的一半的可视比例）
export const STAR_RINGS = {
  self: 0.17,
  tact: 0.24,
  promise: 0.325,
  summary: 0.445,
  summaryLater: 0.475,
  review: 0.512,
  noteMin: 0.60,
  noteSpan: 0.25,
}

function clean(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').trim()
}

/** 列表和浮层里用的一行预览；全文只在 detail 接口里给。 */
export function previewOf(text, max = PREVIEW_CHARS) {
  const flat = clean(text).replace(/\s+/g, ' ')
  if (flat.length <= max) return flat
  return flat.slice(0, Math.max(0, max - 1)) + '…'
}

function hashStr(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function isoWeek(at) {
  const d = new Date(at ?? '')
  if (Number.isNaN(d.getTime())) return 'unknown'
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7)
  return String(date.getUTCFullYear()) + '-W' + String(week).padStart(2, '0')
}

function shortSession(id) {
  const s = String(id ?? '')
  return s.length > 18 ? s.slice(0, 8) + '…' + s.slice(-6) : s
}

function polar(r, angle) {
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r }
}

function clamp01(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return 0.5
  return Math.max(0, Math.min(1, v))
}

function atOf(v) {
  return typeof v === 'string' && v ? v : null
}

function sortById(list) {
  return [...list].sort((a, b) => (Number(a.num) - Number(b.num)) || String(a.id).localeCompare(String(b.id)))
}

function addGroupPositions(notes, groups) {
  const ordered = [...groups].sort((a, b) =>
    String(a.firstAt ?? '').localeCompare(String(b.firstAt ?? '')) || a.key.localeCompare(b.key))
  const G = Math.max(1, ordered.length)
  ordered.forEach((g, gi) => {
    const angle = -Math.PI * 0.72 + gi * GOLDEN_ANGLE
    const anchorR = STAR_RINGS.noteMin + STAR_RINGS.noteSpan * Math.sqrt((gi + 0.5) / G)
    const a = polar(anchorR, angle)
    const count = Math.max(1, g.notes.length)
    // 大星座给小星留出呼吸空间；再叠一点确定性抖动，避免 sunflower 排成规则的蜂窝球。
    const cr = Math.min(0.105, 0.03 + 0.016 * Math.sqrt(count))
    const phase = (hashStr(g.key) % 360) * Math.PI / 180
    const tilt = ((hashStr(g.key + ':tilt') % 360) * Math.PI) / 180
    const squash = 0.82 + (hashStr(g.key + ':squash') % 100) / 400
    const ct = Math.cos(tilt), st = Math.sin(tilt)
    g.notes.sort((p, q) => (Number(p.num) - Number(q.num)) || String(p.at ?? '').localeCompare(String(q.at ?? '')))
    g.notes.forEach((n, i) => {
      const j1 = (hashStr(n.id + ':ang') % 1000) / 1000 - 0.5
      const j2 = (hashStr(n.id + ':rad') % 1000) / 1000
      const ang = phase + i * GOLDEN_ANGLE + j1 * 1.1
      const rr = cr * Math.sqrt((i + 0.35 + j2 * 0.65) / count)
      const lx = Math.cos(ang) * rr * 1.08
      const ly = Math.sin(ang) * rr * squash
      let x = a.x + lx * ct - ly * st
      let y = a.y + lx * st + ly * ct
      const d = Math.hypot(x, y)
      if (d > 0.968) { x *= 0.968 / d; y *= 0.968 / d }
      n.x = x
      n.y = y
      n.group = gi
      n.groupLabel = g.label
    })
    g.index = gi
  })
  return ordered
}

/**
 * 从 HeartStore 构造完整星图。
 * @param {object} store HeartStore（需有 notes/summaries/promises/tacts/self/longterm/readJsonl/linkedItems）
 * @param {{now?: string}} [opts]
 */
export function buildStarMap(store, opts = {}) {
  const generatedAt = opts.now ?? new Date().toISOString()
  const nodes = []
  const edges = []
  const seen = new Set()
  const push = (n) => {
    if (!n || !n.id || seen.has(n.id)) return null
    seen.add(n.id)
    nodes.push(n)
    return n
  }

  // ── 长期笔记：核心星 ──
  const longtermText = clean(store.longterm?.())
  if (longtermText) {
    push({
      id: 'longterm', kind: 'longterm', num: 0, title: '长期笔记',
      at: null, weight: 1, text: longtermText, x: 0, y: 0,
      state: 'core', meta: { chars: longtermText.length },
    })
  }

  // ── 自述：一对双星 ──
  const selfParts = [
    { part: 'me', title: '自述 · 我是谁', text: clean(store.self?.('me')) },
    { part: 'with_ta', title: '自述 · 和 ta 相处', text: clean(store.self?.('with_ta')) },
  ].filter((p) => p.text)
  selfParts.forEach((p, i) => {
    const angle = selfParts.length === 1
      ? -Math.PI / 2
      : -Math.PI / 2 + (i === 0 ? -0.19 : 0.19)
    const pos = polar(STAR_RINGS.self, angle)
    push({
      id: 'self:' + p.part, kind: 'self', num: i + 1, title: p.title,
      at: null, weight: 0.95, text: p.text, x: pos.x, y: pos.y,
      state: p.part, meta: { part: p.part, chars: p.text.length },
    })
  })
  if (seen.has('self:me') && seen.has('self:with_ta')) {
    edges.push({ from: 'self:me', to: 'self:with_ta', kind: 'twin' })
  }

  // ── 分寸：内圈底部的小三角 ──
  let tactNodes = []
  try {
    tactNodes = sortById((store.tacts?.() ?? []).map((r) => ({
      num: r.id, id: 'tact:' + r.id, kind: 'tact', title: '分寸 #' + r.id, at: atOf(r.at), weight: 0.72,
      state: r.level,
      text: `话题：${r.topic}\n处理：${TACT_LEVEL[r.level] ?? r.level}`
        + (r.why ? `\n为什么：${r.why}` : '')
        + ((r.notes ?? []).length ? '\n\n提起之后的反应：\n' + r.notes.map((n) => `· ${stamp(n.at)} ${n.text}`).join('\n') : ''),
      meta: { topic: r.topic, level: r.level, replaces: r.replaces ?? null, reactions: (r.notes ?? []).length },
    })))
  } catch { /* 文件坏了不影响其余星体 */ }
  tactNodes.forEach((n, i) => {
    let angle
    if (tactNodes.length === 1) angle = Math.PI / 2
    else if (tactNodes.length <= 5) {
      const step = 0.32
      angle = Math.PI / 2 + (i - (tactNodes.length - 1) / 2) * step
    } else angle = -Math.PI / 2 + (i / tactNodes.length) * TAU
    const pos = polar(STAR_RINGS.tact, angle)
    n.x = pos.x; n.y = pos.y
    push(n)
  })

  // ── 约定：完整一圈；状态来自真实的最后一次 update ──
  let promiseNodes = []
  try {
    promiseNodes = sortById((store.promises?.() ?? []).map((p) => {
      const status = p.status === 'done' || p.status === 'dropped' ? p.status : 'active'
      const tail = (p.updates ?? []).map((u) => `· ${stamp(u.at)} ${PROMISE_STATUS[u.status] ?? u.status}${u.note ? '：' + u.note : ''}`).join('\n')
      return {
        num: p.id, id: 'promise:' + p.id, kind: 'promise', title: `约定 #${p.id} · ${PROMISE_TYPE[p.type] ?? p.type}`,
        at: atOf(p.at), weight: status === 'active' ? 0.93 : status === 'done' ? 0.56 : 0.36,
        state: status,
        text: `[${PROMISE_TYPE[p.type] ?? p.type}] ${p.text}`
          + (p.due ? `\n到期：${p.due}` : '')
          + (tail ? '\n\n后来的记录：\n' + tail : ''),
        meta: { type: p.type, due: p.due ?? null, status, updates: (p.updates ?? []).length },
      }
    }))
  } catch { /* 跳过 */ }
  promiseNodes.forEach((n, i) => {
    const angle = -Math.PI / 2 + (i / Math.max(1, promiseNodes.length)) * TAU
    const pos = polar(STAR_RINGS.promise, angle)
    n.x = pos.x; n.y = pos.y
    push(n)
  })

  // ── 小结：第二圈信标；upTo 指到对应随手记，of 指到旧小结 ──
  let summaryNodes = []
  try {
    summaryNodes = sortById((store.summaries?.() ?? []).map((s) => {
      const later = s.of !== undefined
      return {
        num: s.id, id: 'summary:' + s.id, kind: 'summary',
        title: (later ? '新理解 #' : '小结 #') + s.id,
        at: atOf(s.at), weight: later ? 0.68 : 0.84,
        state: later ? 'later' : 'regular',
        text: clean(s.text),
        meta: { of: s.of ?? null, upTo: s.upTo ?? null },
      }
    }))
  } catch { /* 跳过 */ }
  summaryNodes.forEach((n, i) => {
    const angle = -Math.PI / 2 + 0.10 + (i / Math.max(1, summaryNodes.length)) * TAU
    const r = n.state === 'later' ? STAR_RINGS.summaryLater : STAR_RINGS.summary
    const pos = polar(r, angle)
    n.x = pos.x; n.y = pos.y
    push(n)
  })
  const summaryById = new Map(summaryNodes.map((n) => [n.num, n.id]))
  for (const n of summaryNodes) {
    if (n.state === 'later') {
      const target = summaryById.get(n.meta.of)
      if (target) edges.push({ from: n.id, to: target, kind: 'extends' })
    } else if (n.meta.upTo !== null && n.meta.upTo !== undefined) {
      // 先记下，等 notes 建完再统一过滤：只保留真实存在的星
      edges.push({ from: n.id, to: 'note:' + n.meta.upTo, kind: 'covers' })
    }
  }

  // ── 复盘：外圈时间刻度 ──
  let reviewNodes = []
  try {
    reviewNodes = (store.readJsonl?.('review.jsonl') ?? []).filter((r) => r && r.id !== undefined && clean(r.text)).map((r) => ({
      num: r.id, id: 'review:' + r.id, kind: 'review', title: '复盘 #' + r.id,
      at: atOf(r.at), weight: 0.42, text: clean(r.text), state: 'log',
      meta: { session: r.session ?? null },
    }))
  } catch { /* 跳过 */ }
  reviewNodes.sort((a, b) => Number(a.num) - Number(b.num))
  reviewNodes.forEach((n, i) => {
    const angle = -Math.PI / 2 + (i / Math.max(1, reviewNodes.length)) * TAU
    const pos = polar(STAR_RINGS.review, angle)
    n.x = pos.x; n.y = pos.y
    push(n)
  })

  // ── 随手记：按会话/周聚成星座，顺序连线 ──
  let rawNotes = []
  try { rawNotes = store.notes?.() ?? [] } catch { rawNotes = [] }
  const groups = new Map()
  for (const r of rawNotes) {
    if (!r || r.id === undefined) continue
    const text = clean(r.text)
    if (!text) continue
    const session = typeof r.session === 'string' && r.session.trim() ? r.session.trim() : ''
    const week = isoWeek(r.at)
    const key = session ? 'session:' + session : 'week:' + week
    if (!groups.has(key)) {
      groups.set(key, {
        key, session,
        label: session ? '会话 · ' + shortSession(session) : '无会话 · ' + week,
        firstAt: atOf(r.at), notes: [],
      })
    }
    const g = groups.get(key)
    if (atOf(r.at) && (!g.firstAt || String(r.at) < String(g.firstAt))) g.firstAt = atOf(r.at)
    const weight = Number.isFinite(Number(r.alpha)) ? clamp01(r.alpha) : clamp01(scoreImportance(text))
    g.notes.push({
      id: 'note:' + r.id, kind: 'note', num: r.id, title: '随手记 #' + r.id,
      at: atOf(r.at), weight, state: 'star', text, session: session || null,
      meta: { alpha: weight, chars: text.length, week: session ? null : week },
    })
  }
  const orderedGroups = addGroupPositions([], [...groups.values()])
  for (const g of orderedGroups) {
    const sorted = g.notes.slice().sort((a, b) => Number(a.num) - Number(b.num))
    for (const n of sorted) push(n)
    for (let i = 1; i < sorted.length; i++) {
      edges.push({ from: sorted[i - 1].id, to: sorted[i].id, kind: 'thread', group: g.index })
    }
  }

  // ── 别的记忆插件的个人层（只读）──
  let linked = []
  try { linked = store.linkedItems?.() ?? [] } catch { linked = [] }
  linked.forEach((it, i) => {
    const text = clean(it.text)
    if (!text) return
    const id = 'linked:' + String(it.id ?? i)
    push({
      id, kind: 'linked', num: i + 1, title: '个人记忆 · ' + String(it.id ?? i).split(':')[0],
      at: null, weight: 0.5, text, state: 'external',
      x: Math.cos(i * GOLDEN_ANGLE) * 0.07, y: Math.sin(i * GOLDEN_ANGLE) * 0.07,
      meta: { source: 'linked' },
    })
  })

  // 去掉指向不存在节点的边（例如 upTo 指向被过滤掉的 handoff 或已删记录）
  const validIds = new Set(nodes.map((n) => n.id))
  const cleanEdges = []
  const edgeSeen = new Set()
  for (const e of edges) {
    if (!validIds.has(e.from) || !validIds.has(e.to) || e.from === e.to) continue
    const k = e.from + '→' + e.to + ':' + e.kind
    if (edgeSeen.has(k)) continue
    edgeSeen.add(k)
    cleanEdges.push(e)
  }

  const stats = {}
  let minAt = ''
  let maxAt = ''
  for (const n of nodes) {
    stats[n.kind] = (stats[n.kind] || 0) + 1
    if (n.at) {
      if (!minAt || n.at < minAt) minAt = n.at
      if (!maxAt || n.at > maxAt) maxAt = n.at
    }
  }
  stats.total = nodes.length

  return {
    version: STAR_MAP_VERSION,
    generatedAt,
    updatedAt: maxAt || generatedAt,
    stats,
    range: { from: minAt || null, to: maxAt || null },
    nodes,
    edges: cleanEdges,
  }
}

/** 给浏览器的轻量快照：去掉全文，只给预览；全文走 detail 接口。 */
export function toPublicSnapshot(map) {
  return {
    version: map.version,
    generatedAt: map.generatedAt,
    updatedAt: map.updatedAt,
    stats: map.stats,
    range: map.range,
    nodes: map.nodes.map((n) => {
      const { text, ...rest } = n
      return { ...rest, preview: previewOf(text) }
    }),
    edges: map.edges,
  }
}

/** 单个节点的全文详情 + 与它直接相连的邻居（最多 12 条）。 */
export function nodeDetail(map, id) {
  const node = map.nodes.find((n) => n.id === id)
  if (!node) return null
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const related = []
  const seen = new Set()
  for (const e of map.edges) {
    let otherId = null
    let via = null
    if (e.from === id) { otherId = e.to; via = e.kind }
    else if (e.to === id) { otherId = e.from; via = e.kind }
    if (!otherId || seen.has(otherId)) continue
    const other = byId.get(otherId)
    if (!other) continue
    seen.add(otherId)
    related.push({
      id: other.id, kind: other.kind, title: other.title, preview: previewOf(other.text, 120),
      at: other.at, via, direction: e.from === id ? 'out' : 'in',
    })
    if (related.length >= 12) break
  }
  return { node: { ...node, preview: previewOf(node.text) }, related }
}

/**
 * 带 mtime+size 指纹缓存的只读数据源：文件没变就不重建星图。
 * files 变化时自动失效，不需要手动清缓存。
 */
export class StarMapSource {
  constructor(store) {
    this.store = store
    this._c = null
  }

  fingerprint() {
    const files = STAR_FILES.map((f) => path.join(this.store.dir, f))
    try {
      if (typeof this.store.linked === 'function') files.push(...(this.store.linked() ?? []))
    } catch { /* 外部记忆目录读不了不影响主盘 */ }
    const parts = []
    for (const f of files) {
      try {
        const st = fs.statSync(f)
        parts.push(f + ':' + st.size + ':' + st.mtimeMs)
      } catch {
        parts.push(f + ':-')
      }
    }
    return parts.join('|')
  }

  _sync() {
    const fp = this.fingerprint()
    if (this._c && this._c.key === fp) return this._c
    const map = buildStarMap(this.store)
    const pub = toPublicSnapshot(map)
    const etag = '"star-' + crypto.createHash('sha256').update(fp).digest('hex').slice(0, 24) + '"'
    this._c = { key: fp, map, pub, etag }
    return this._c
  }

  /** @returns {{etag: string, snapshot: object}} */
  snapshot() {
    const c = this._sync()
    return { etag: c.etag, snapshot: c.pub }
  }

  /** @returns {{node: object, related: Array} | null} */
  detail(id) {
    return nodeDetail(this._sync().map, String(id ?? ''))
  }
}
