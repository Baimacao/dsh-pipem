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
        offer(s, 'lesson', '**Recovery check:** A tool that failed earlier succeeded. First verify this is the same problem. **If a mistake of yours and its root cause are now established, call `pipem_write`** with the observed action, the cause, and a check you can run next time. **A draft is not a formal lesson.** Skip unrelated successes, expected negative tests, and external failures.')
      }
      if (enabled && !s.quiet && name === 'timeline_pull' && s.successes >= 6 && detail?.done) {
        offer(s, 'summary', '**Task wrap-up:** If there is a new decision, agreement, or lesson worth keeping across sessions, **deduplicate first**, then briefly record it with `heart_summary` or `heart_note`. **Skip if there is nothing new.**')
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
      offer(s, 'lesson', '**Similar error again in the same tool.** Run `pipem_check` for existing lessons first, then change method. **Once the root cause is confirmed, call `pipem_write` now.** Do not count expected negative tests as mistakes.')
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
      if (ledger && correction.test(text)) offer(s, 'lesson', '**The user is correcting the result.** Check the facts first. If you confirm a mistake of your own, deduplicate and use `pipem_write` to record a reusable guard. **Do not invent a root cause when unsure.**')
      if (memory && preference.test(text)) offer(s, 'memory', '**The user may have stated a lasting preference or agreement.** Use `heart_recall` to deduplicate now; if there is genuinely something new, use `heart_note`, `heart_promise` for explicit agreements, or `heart_self` for communication preferences. **Record only the point the user explicitly stated — never private credentials, temporary instructions, or inferred facts.**')
      else if (memory && previous.test(text)) offer(s, 'recall', '**Use `heart_recall` for the past event the user mentions before answering.** Base the answer on matching records; if nothing matches, say you are not sure.')
    }
    if (!enabled || s.quiet) return
    const texts = []
    for (const [key, item] of s.outstanding) {
      if (item.actions < 3) continue
      s.outstanding.delete(key)
      if (key === 'lesson' ? ledger : memory) {
        texts.push(key === 'lesson' ? '**No successful `pipem_write` yet.** If the evidence establishes a new lesson, record it before wrapping up; skip if you already checked and nothing should be recorded.' : '**No successful memory write yet.** Add it only if this is genuinely a new preference or agreement; skip if it is already stored.')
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
