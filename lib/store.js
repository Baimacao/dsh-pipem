// dsh-pipem：哌甲酯账本。放在 <DSH_HOME>/heart/ 下，和心事本同一个目录。
//
// pipem.jsonl   { id, at, what, why, guard, scope, cost }
//               只追加，不改写。和 heart 的 notes.jsonl 同一个风格。
//
// scope 分类：shell | code | verify | reading | plugin
//   shell   命令行、引号转义、编码
//   code    代码本身写错
//   verify  验证方法错（拿现象当证据）
//   reading 读需求读错（把"修复X的bug"读成"要X"）
//   plugin  插件装改卸

import fs from 'node:fs'
import path from 'node:path'

export const SCOPES = ['shell', 'code', 'verify', 'reading', 'plugin']

// 新记录的 id 取「现有最大 id + 1」，不是 items.length + 1：
// 账本是只追加的，但手改坏过一行后 all() 会把它跳过、items 变短——
// 再按 length+1 算就可能和已存在的 id 撞上（归档草稿是按 id 认的，会认错条）。
function nextId(items) {
  let max = 0
  for (const it of items) {
    const n = Number(it?.id)
    if (Number.isFinite(n) && n > max) max = n
  }
  return max + 1
}

export class PipemStore {
  constructor(home) {
    this.dir = home
    this.file = path.join(this.dir, 'pipem.jsonl')
  }

  ensure() {
    fs.mkdirSync(this.dir, { recursive: true })
  }

  /** 读全部哌甲酯。损坏的行跳过并计数，不静默吞掉。 */
  all() {
    if (!fs.existsSync(this.file)) return { items: [], bad: 0 }
    const text = fs.readFileSync(this.file, 'utf8')
    const items = []
    let bad = 0
    for (const line of text.split('\n')) {
      const t = line.trim()
      if (!t) continue
      try {
        const o = JSON.parse(t)
        if (o && typeof o.what === 'string') items.push(o)
      } catch { bad += 1 }
    }
    return { items, bad }
  }

  /** 追加一条。返回写进去的记录。
   *  校验失败一律抛错，不静默兜底——空 guard 等于没记，错分类等于记错地方。 */
  add({ what, why, guard, scope, cost }) {
    const w = String(what || '').trim()
    const y = String(why || '').trim()
    const g = String(guard || '').trim()
    if (!w) throw new Error('pipem_write: what 不能为空——错在哪个具体动作上')
    if (!y) throw new Error('pipem_write: why 不能为空——要写根因，不写表面现象')
    if (!g) throw new Error('pipem_write: guard 不能为空——没有判据的哌甲酯下次用不上')
    if (!SCOPES.includes(scope)) {
      throw new Error(`pipem_write: scope 只能是 ${SCOPES.join(' / ')}，收到"${scope}"`)
    }
    this.ensure()
    const { items } = this.all()
    const rec = {
      id: nextId(items),
      at: new Date().toISOString(),
      what: w,
      why: y,
      guard: g,
      scope,
      cost: String(cost || '').trim(),
    }
    fs.appendFileSync(this.file, JSON.stringify(rec) + '\n', 'utf8')
    return rec
  }

  /**
   * 记一条自动草稿：工具失败时由钩子写入，不需要模型主动调。
   * 只填 what 和 scope，why/guard 留空并标 draft——事后补，或者永久保持草稿。
   * @returns {{id:number, duplicate:boolean}}
   */
  addDraft({ what, scope, tool, args }) {
    const w = String(what || '').trim()
    if (!w) throw new Error('addDraft: what 不能为空')
    if (!SCOPES.includes(scope)) throw new Error('addDraft: scope 无效 ' + scope)

    this.ensure()
    const { items } = this.all()

    // 同一条错误 10 分钟内不重复记（工具重试时很容易连出几条一样的）
    const tenMinAgo = Date.now() - 10 * 60_000
    const dup = items.find((r) => {
      if (r.draft !== true) return false
      if (r.tool !== tool) return false
      if (r.what !== w) return false
      const at = Date.parse(r.at ?? '')
      return Number.isFinite(at) && at >= tenMinAgo
    })
    if (dup) return { id: dup.id, duplicate: true }

    const rec = {
      id: nextId(items),
      at: new Date().toISOString(),
      what: w,
      why: '',
      guard: '',
      scope,
      draft: true,
      tool: tool ?? '',
      args: args ?? '',
    }
    fs.appendFileSync(this.file, JSON.stringify(rec) + '\n', 'utf8')
    return { id: rec.id, duplicate: false }
  }

  /** 按分类取 guard，出现次数多的排前面。 */
  check(scope) {
    const { items, bad } = this.all()
    // 草稿（guard 为空）不参与"动手前查"——它们还没有判据，看了也用不上。
    // 但也别藏起来：单独计数返回，让我知道有多少条待补。
    const ready = items.filter((x) => !x.draft && String(x.guard || '').trim() !== '')
    const pool = scope ? ready.filter(x => x.scope === scope) : ready
    // 按 what 的第一个短语归并，统计同形态出现次数
    const groups = new Map()
    for (const it of pool) {
      const key = it.scope + '|' + it.guard
      const g = groups.get(key) || { guard: it.guard, scope: it.scope, count: 0, latest: '', whats: [], costs: [] }
      g.count += 1
      g.costs.push(it.cost ?? '')
      if (it.at > g.latest) g.latest = it.at
      if (g.whats.length < 3) g.whats.push(it.what)
      groups.set(key, g)
    }
    const list = [...groups.values()].sort((a, b) => b.count - a.count || (b.latest > a.latest ? 1 : b.latest < a.latest ? -1 : 0))
    // 已归档的不算「待补」——它们已经提炼成 guard 了
    const archived = this.archivedIds()
    const pending = items.filter((x) => x.draft === true && !archived.has(x.id)).length
    return { list, total: pool.length, bad, pending }
  }

  /** 已归档的草稿 id 集合。 */
  archivedIds() {
    const dir = path.dirname(this.file)
    const p = path.join(dir, 'drafts-archived.jsonl')
    const ids = new Set()
    try {
      for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
        if (!line) continue
        const rec = JSON.parse(line)
        for (const id of rec.ids ?? []) ids.add(id)
      }
    } catch { /* 没归档文件就是空集 */ }
    return ids
  }

  /**
   * 草稿统计：按错误形态聚簇，方便看出来哪些该提炼成 guard。
   * 不写文件，纯读。
   */
  draftStats() {
    const { items } = this.all()
    const archived = this.archivedIds()
    const drafts = items.filter((x) => x.draft === true && !archived.has(x.id))
    const clusters = new Map()
    for (const d of drafts) {
      const w = String(d.what || '')
      let key = 'other'
      // 顺序有讲究：先判最具体的，再判泛的。
      // 2026-12-13 补：原来 other 里堆了 219 条（占一半），聚类等于没聚。
      // 按真实 what 文本补了 5 类，other 降到能看清的程度。
      if (/old_string/.test(w)) key = 'edit:old_string'
      else if (/Unterminated template|Invalid or unexpected token/.test(w)) key = 'js:模板串被截断'
      else if (/Expression expected|Expected a semicolon|Expected ','|Unexpected token|SyntaxError/.test(w)) key = 'js:语法错'
      else if (/is not defined/.test(w)) key = 'js:变量未定义'
      else if (/Cannot read propert/.test(w)) key = 'js:undefined-prop'
      else if (/Cannot find (module|package)/.test(w)) key = 'js:no-module'
      else if (/Command failed/.test(w)) key = 'shell:命令非零退出'
      else if (/timeout|timed out/.test(w)) key = 'shell:timeout'
      else if (/ENOENT/.test(w)) key = 'shell:enoent'
      else if (/aborted|settled/.test(w)) key = 'aborted'
      else if (/频率超限|rate limit/i.test(w)) key = '限流'
      else if (/该会话不可用/.test(w)) key = 'qq:会话不可用'
      else if (/MCP error -32602|Input validation error/.test(w)) key = 'mcp:参数校验失败'
      else if (/invalid-output/.test(w)) key = 'js:输出不是合法 JSON'
      else if (/grep search failed/.test(w)) key = 'grep:搜索失败'
      else if (/fs-quality-fetch|could not fetch/.test(w)) key = '抓取失败'
      const cur = clusters.get(key) ?? { key, count: 0, tools: new Set(), sample: w }
      cur.count += 1
      cur.tools.add(d.tool ?? '?')
      clusters.set(key, cur)
    }
    return {
      total: drafts.length,
      clusters: [...clusters.values()]
        .map((c) => ({ key: c.key, count: c.count, tools: [...c.tools], sample: c.sample.slice(0, 120) }))
        .sort((a, b) => b.count - a.count),
    }
  }

  /**
   * 把某类草稿标成已归档（写进 drafts-archived.jsonl，从活跃列表移除）。
   * 归档不是删除——原文还在，只是不再算「待补」。
   * @returns {{archived:number}}
   */
  archiveDrafts(matcher) {
    const { items } = this.all()
    const draftList = items.filter((x) => x.draft === true)
    const match = new RegExp(matcher)
    const hit = draftList.filter((d) => match.test(String(d.what || '')))
    if (hit.length === 0) return { archived: 0 }
    this.ensure()
    const rec = {
      at: new Date().toISOString(),
      count: hit.length,
      matcher: String(matcher),
      ids: hit.map((d) => d.id),
    }
    // this.file 是字符串（pipem.jsonl 的完整路径），不是方法。
    // 要拼别的文件名得用 path.dirname 取目录。
    const dir = path.dirname(this.file)
    fs.appendFileSync(path.join(dir, 'drafts-archived.jsonl'), JSON.stringify(rec) + '\n', 'utf8')
    return { archived: hit.length, ids: hit.map((d) => d.id) }
  }

  /** 统计：哪类错最多、同一 guard 出现几次。 */
  stats() {
    const { items, bad } = this.all()
    const byScope = {}
    for (const it of items) byScope[it.scope] = (byScope[it.scope] || 0) + 1
    const repeated = [...this.check().list].filter(g => g.count >= 2)
    // 草稿单独算。2026-12-13 加：原来 stats 只看非草稿，于是 454 条待补草稿
    // 完全不可见，输出还是「没有反复犯的错」——假绿。draftStats 早就写好了，
    // 但没有任何工具调用它，等于死代码。这里接上。
    const drafts = this.draftStats()
    return { total: items.length, bad, byScope, repeated, drafts }
  }
}
