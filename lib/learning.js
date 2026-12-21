// Event-driven reflection: collect signals, ask once, acknowledge successful writes.
// Only short-lived counters and fingerprints live here. No message or tool arguments are persisted.
import { randomUUID, createHash } from 'node:crypto'

export function notice(summary, text) {
  return { id: 'pipem-' + randomUUID(), role: 'user', content: [{ type: 'text', text }],
    source: { kind: 'dsh-pipem', form: 'notice', summary } }
}

const fingerprint = text => createHash('sha256').update(text).digest('hex').slice(0, 16)
const lifetime = 10 * 60_000
const correction = /你又|你漏了|你搞错|说错了|你弄错|还是不对|又犯|没修好|上次就|你之前说|you (?:missed|forgot|got .* wrong)/i
const preference = /请记住|记一下|记得以后|以后.{0,16}(?:都|别|不要|改用|默认|请|用)|我(?:更?喜欢|偏好|不喜欢|习惯|希望你)|叫我|我们约好|说好了|from now on|remember (?:that|my)|i prefer/i
const noRecord = /不要记|别记|不用记|不要保存|别保存|不许记|仅限本次|这次就好|do not (?:save|remember)|don't (?:save|remember)|密码|密钥|令牌|验证码|配对码|api[_ -]?key|password|secret|token\s*[:=]/i
const previous = /还记得|上次怎么|之前.{0,10}(?:约好|说过|怎么)|do you remember/i
const privateWrites = new Set(['heart_note','heart_summary','heart_self','heart_longterm','heart_tact','heart_promise'])

export function createLearning(config, now = Date.now) {
  const sessions = new WeakMap()
  function state(agent) {
    let s = sessions.get(agent)
    if (!s) {
      s = { failures: new Map(), seen: new Set(), successes: 0, outstanding: new Map(), counts: { prompts: 0, followups: 0, lessons: 0, memories: 0, recalls: 0 }, pending: new Map(), quiet: false }
      sessions.set(agent, s)
    }
    return s
  }
  function offer(s, key, text) {
    if (!s.outstanding.has(key)) s.pending.set(key, { text, at: now() })
  }
  const ledger = config.ledgerTool !== false && config.autoRemind !== false
  const enabled = config.activeLearning !== false
  function result(agent, name, failed, detail, args) {
    const s = state(agent)
    for (const [key, f] of s.failures) if (now() - f.at >= lifetime) s.failures.delete(key)
    if (name.startsWith('pipem_') || name.startsWith('heart_')) {
      if (!failed && name === 'pipem_write') {
        s.pending.delete('lesson'); s.outstanding.delete('lesson'); s.counts.lessons++
        for (const [key, f] of s.failures) if (f.scope === args?.scope) s.failures.delete(key)
      }
      if (!failed && privateWrites.has(name) && !(name === 'heart_note' && /^\s*#\s*Handoff\b/i.test(args?.text))) {
        s.outstanding.delete('memory'); s.counts.memories++
        s.pending.delete('memory'); s.pending.delete('summary'); s.successes = 0
      }
      if (!failed && name === 'heart_recall') { s.pending.delete('recall'); s.counts.recalls++ }
      return false
    }
    if (!failed) {
      for (const item of s.outstanding.values()) item.actions++
      if (enabled && ledger && !s.quiet && [...s.failures.values()].some(f => f.name === name && !f.asked)) {
        for (const f of s.failures.values()) if (f.name === name) f.asked = true
        offer(s, 'lesson', '之前失败的工具有一次成功。先核对是否同一问题；若已证实自己的失误和根因，现在用 pipem_write 写现象、根因、下次能执行的检查。草稿不算正式经验。无关成功、预期负例或外部故障跳过。')
      }
      if (enabled && !s.quiet && name === 'timeline_pull' && s.successes >= 6 && detail?.done) {
        offer(s, 'summary', '任务收尾：若有值得跨会话保留的新决定、约定或经验，先查重，再用 heart_summary 或 heart_note 简记；无新增就跳过。')
        s.successes = 0
      } else if (!name.startsWith('timeline_')) s.successes++
      return false
    }
    const key = fingerprint(name + ':' + detail.scope + ':' + detail.reason.replace(/\d+/g, '#').slice(0, 180))
    const f = s.failures.get(key)
    if (!f) {
      if (s.failures.size >= 32) s.failures.delete(s.failures.keys().next().value)
      s.failures.set(key, { name, scope: detail.scope, at: now(), count: 1 })
      return true
    }
    if (++f.count === 2 && enabled && ledger && !s.quiet) {
      f.asked = true
      offer(s, 'lesson', '同一工具的相似错误再次出现。先用 pipem_check 查已有判据，换方法；确认根因后立即 pipem_write。不要把预期负例当成失误。')
    }
    return false
  }
  function step(agent, payload, memory) {
    const s = state(agent)
    for (const [k, item] of s.outstanding) if (now() - item.at >= lifetime) s.outstanding.delete(k)
    for (const m of payload.messages ?? []) {
      if (m.role !== 'user' || m.source?.kind !== 'user') continue
      const text = (m.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
      if (!text || /^<system-reminder>|^# Handoff/.test(text)) continue
      const key = m.id ?? fingerprint(text)
      if (s.seen.has(key)) continue
      if (s.seen.size >= 64) s.seen.delete(s.seen.values().next().value)
      s.seen.add(key)
      s.outstanding.clear()
      s.quiet = noRecord.test(text)
      if (s.quiet) { s.pending.clear(); s.successes = 0; s.failures.clear(); continue }
      if (!enabled || text.length > 2000 || text.includes("```")) continue
      if (ledger && correction.test(text)) offer(s, 'lesson', '用户在纠正结果。先核对事实，若确有自己的失误，查重后用 pipem_write 记可复用判据；不确定就不要编根因。')
      if (memory && preference.test(text)) offer(s, 'memory', '用户可能明确了长期偏好或约定。现在用 heart_recall 查重；确有新增再用 heart_note，明确约定用 heart_promise，交流偏好用 heart_self。只记本人明确表达的要点，不记隐私凭据、临时指令和推断。')
      else if (memory && previous.test(text)) offer(s, 'recall', '先用 heart_recall 查用户提到的往事，再依据命中记录回答；查不到就说不确定。')
    }
    if (!enabled || s.quiet) return
    const texts = []
    for (const [key, item] of s.outstanding) {
      if (item.actions < 3) continue
      s.outstanding.delete(key)
      if (key === 'lesson' ? ledger : memory) {
        texts.push(key === 'lesson' ? '还未看到 pipem_write 成功。如已有证据且是新教训，收尾前补记；已查重、无需记录则略过。' : '还未看到记忆写入成功。仅在确认是新偏好或约定时补记，已存在则略过。')
        s.counts.followups++
      }
    }
    for (const [key, item] of s.pending) {
      s.pending.delete(key)
      if ((key === 'lesson' ? ledger : memory) && now() - item.at < lifetime) {
        texts.push(item.text); s.counts.prompts++
        if (key === 'lesson' || key === 'memory') s.outstanding.set(key, { at: now(), actions: 0 })
      }
    }
    if (texts.length) return notice('主动复盘', texts.join('\n'))
  }
  return { step, result, stats: agent => ({ ...state(agent).counts }), forget: agent => sessions.delete(agent), quiet: agent => state(agent).quiet }
}
