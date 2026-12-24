// handoff.js —— 上下文到 78% 时强制停下，写交接提示词。
//
// 为什么需要：压缩会丢掉「谈出来的结论」——任务状态、试过的路、为什么这么选。
// 光提醒「快满了，记一下」不够，模型会当成建议，继续干手上的活。
// 所以要写成命令：**现在停手**，先写交接，再继续。
//
// 两档：
//   75%（warnAtRatio）  提醒，可以继续
//   78%（haltAtRatio）  强制停：先停手 → 写交接 → 再往下走
//
// 交接按会话隔离，写到 <DSH_HOME>/heart/handoffs/<sessionId>.md；
// 用 heart_note 写的、以 `# Handoff` 开头的随手记也算本会话的交接。
// 压缩后由 compaction-watch 用同一个 sessionId 读回来。
//
// 2026-12-15 之前只有一份全局 <DSH_HOME>/heart/handoff.md，所有会话共写共读：
// 12-15 早上 gaokao 会话压缩后读到了另一个会话（插件审计）留下的交接。
// 现在会话读交接必须带 sessionId，不带就返回空——宁可没有，也不能把别人的交接当自己的。
// 旧的全局文件保留在磁盘上，但不再被任何会话读回。

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const HANDOFF_DIR = 'handoffs'
const MAX_AGE_MS = 7 * 86400_000
// 一眼认出这是交接：开头是 Markdown 标题 `# Handoff`（允许前导空白）。
const HANDOFF_HEAD = /^\s*#\s*Handoff\b/i
export const isHandoffText = text => typeof text === 'string' && HANDOFF_HEAD.test(text)

// 用数组拼接而不是模板字符串：正文里有反引号（`heart_note`），
// 嵌在模板字符串里会提前结束字符串。这个坑我自己在 AGENTS.md 里写过。
const HALT_PROMPT = [
  '## **Pipem · hard stop**',
  '**Context is at %RATIO%% full.** Without preparation now, compaction will take the important parts with it.',
  '',
  '**Stop the current work and do exactly one thing first:** write what you will need into the handoff.',
  '',
  '**This handoff belongs to this session only** (`%SESSION%`). Write it in either of these two ways — both are read back after compaction:',
  '',
  '- **Call `heart_note` once**, with the whole handoff as `text`, starting with `# Handoff - %DATE%`. **Keep it under 4000 characters.**',
  '- **Or write the same Markdown directly to `%FILE%`.**',
  '',
  '**Do NOT write to the old shared `<DSH_HOME>/heart/handoff.md`.** It is no longer read back. **Another session\'s handoff is not yours, and yours is not theirs.**',
  '',
  '**Use this shape; skip any section you have nothing for:**',
  '',
  '```',
  '# Handoff - %DATE%',
  '',
  '## What I am doing',
  '(one line: what this is and how far it got)',
  '',
  '## Next step',
  '(what to do after compaction, as concretely as possible: which file, which command)',
  '',
  '## Dead ends',
  '(approaches already tried and proven useless, so they are not walked again)',
  '',
  '## Agreed',
  '(decisions, agreements, judgments reached with ta during this stretch)',
  '',
  '## Traps',
  '(what bit you this time and is easy to hit again)',
  '```',
  '',
  'After writing it, **continue the current request**. **The host decides when to compact; never discard new input.**',
  'If ta is waiting for an answer, **give the answer first, then write the handoff** — do not leave them waiting.',
].join('\n')

/** 调用方传的可能是 DSH_HOME，也可能已经是 heart 目录。用 basename 判断，避免 heart/heart 双拼。 */
function dirOf(home) {
  const h = String(home ?? '').trim()
  if (!h) return ''
  return path.basename(h) === 'heart' ? h : path.join(h, 'heart')
}

/**
 * 生成强制停手的提示文案。
 * @param {number} ratio  当前占用比例（0-1）
 * @param {string} date   今天日期
 * @param {{sessionId?: string, heartDir?: string, home?: string}} [opts]
 *        sessionId 给定时，直接写文件的路径按会话隔离；heartDir/home 用来算绝对路径。
 */
export function haltPrompt(ratio, date, opts = {}) {
  const sid = String(opts.sessionId ?? '').trim()
  const dir = dirOf(opts.heartDir ?? opts.home ?? '')
  const day = date ?? new Date().toISOString().slice(0, 10)
  const file = sid && dir ? handoffFile(dir, sid).replace(/\\/g, '/') : ''
  const shownFile = file || ('<DSH_HOME>/heart/' + HANDOFF_DIR + '/' + (sid ? safeHandoffId(sid) : '<sessionId>') + '.md')
  return HALT_PROMPT
    .replaceAll('%RATIO%', () => String(Math.round(ratio * 100)))
    .replaceAll('%DATE%', () => day)
    .replaceAll('%SESSION%', () => sid || '(unknown)')
    .replaceAll('%FILE%', () => shownFile)
}

/**
 * 会话 id → 文件名片段。只保留 [A-Za-z0-9_-]；
 * 如果原 id 里有被替换掉的字符或超长，补一段哈希，避免两个不同的 id 撞到同一个文件。
 * 空 id 返回空串：没有会话就没有交接文件。
 * 判据：任何 id 经过这里都不会产生 `..` 或路径分隔符。
 */
export function safeHandoffId(sessionId) {
  const s = String(sessionId ?? '').trim()
  if (!s) return ''
  const cleaned = s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120)
  if (cleaned === s) return cleaned
  const tag = createHash('sha256').update(s).digest('hex').slice(0, 12)
  return (cleaned.slice(0, 96) || 'session') + '-' + tag
}

/** 某个会话的交接文件路径。没给 sessionId 返回空串——不再有全局交接这回事。
 *  2026-11-29 审计：index.js 传进来的是 HEART_DIR（已经带一层 heart），
 *  以前这里又拼一次 heart，去读了 heart/heart/handoff.md。
 *  判据：handoffFile(DSH_HOME, sid) 和 handoffFile(HEART_DIR, sid) 必须指向同一个文件。 */
export function handoffFile(home, sessionId) {
  const dir = dirOf(home)
  const sid = safeHandoffId(sessionId)
  if (!dir || !sid) return ''
  return path.join(dir, HANDOFF_DIR, sid + '.md')
}

/**
 * 按字符上限裁一段文本。宁可少给几个字，也要在换行或句末收尾，并留下可见的截断标记，
 * 不把一行 / 一句话切成两半、更不静默地切掉。
 */
export function cutText(text, limit, marker = '\n…(truncated)') {
  const s = String(text ?? '')
  const n = Math.floor(Number(limit))
  if (!Number.isFinite(n) || n <= 0) return ''
  if (s.length <= n) return s
  const m = String(marker ?? '')
  // 连省略标记都放不下：只能硬切，但不留半截标记
  if (n <= m.length + 8) return s.slice(0, n)
  const end = n - m.length
  let cut = s.slice(0, end)
  // 尽量在已有的边界处收尾，别把一行 / 一句话 / 一个词切成两半：
  // 换行 > 句末标点 > 空白（英文词界）> 逗号顿号。都找不到才硬切（仍带标记）。
  const floor = Math.floor(end * 0.6)
  const nl = cut.lastIndexOf('\n')
  if (nl >= floor) {
    cut = cut.slice(0, nl)
  } else {
    const punct = Math.max(
      cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf(';'),
      cut.lastIndexOf('.'), cut.lastIndexOf('！'), cut.lastIndexOf('？'),
    )
    if (punct >= floor) cut = cut.slice(0, punct + 1)
    else {
      const ws = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\t'), cut.lastIndexOf('，'), cut.lastIndexOf(','))
      if (ws >= floor) cut = cut.slice(0, ws)
    }
  }
  return cut.replace(/[ \t\r\n]+$/, '') + m
}

export function handoffMarker(h) {
  // 路径统一用正斜杠展示（Windows 上 path.join 给的是反斜杠，写进上下文容易乱）
  const where = h.source === 'file'
    ? 'full text: ' + String(h.file ?? '').replace(/\\/g, '/')
    : 'full text: note #' + h.id + ' in notes.jsonl'
  return '\n…[handoff truncated by pipem: ' + where + ']'
}

/**
 * 本会话最新的交接。两个来源，谁的时间更新用谁：
 *   1. <heart>/handoffs/<sessionId>.md                    —— 直接写文件
 *   2. <heart>/notes.jsonl 里 session 精确匹配、text 以 `# Handoff` 开头的最后一条 —— heart_note 写的
 * 超过 7 天的不要。返回 { text, at, source, session, file? , id? } 或 null。
 * sessionId 为空直接返回 null（fail closed）。
 */
export function latestHandoff(home, sessionId) {
  try {
    const dir = dirOf(home)
    const sid = String(sessionId ?? '').trim()
    if (!dir || !sid) return null
    const now = Date.now()
    let best = null

    // 1) 本会话的交接文件
    const p = handoffFile(dir, sid)
    try {
      if (p && fs.existsSync(p)) {
        const st = fs.statSync(p)
        if (now - st.mtimeMs <= MAX_AGE_MS) {
          const text = fs.readFileSync(p, 'utf8').trim()
          if (text) best = { text, at: st.mtimeMs, source: 'file', file: p, session: sid }
        }
      }
    } catch { /* 文件坏了看随手记那条路，不能因为一个文件坏了让整段补回失效 */ }

    // 2) 本会话用 heart_note 写的交接
    try {
      const notesFile = path.join(dir, 'notes.jsonl')
      if (fs.existsSync(notesFile)) {
        for (const line of fs.readFileSync(notesFile, 'utf8').split('\n')) {
          if (!line.trim()) continue
          let r
          try { r = JSON.parse(line) } catch { continue }   // 手改坏的一行跳过
          if (!r || r.session !== sid) continue
          if (!isHandoffText(r.text)) continue
          const at = Date.parse(r.at)
          if (!Number.isFinite(at) || now - at > MAX_AGE_MS) continue
          if (!best || at > best.at) {
            best = { text: r.text.trim(), at, source: 'note', id: r.id, session: sid }
          }
        }
      }
    } catch { /* 读不了就算了 */ }
    return best
  } catch {
    return null
  }
}

/**
 * 读本会话的交接（压缩后补回用）。maxChars 以内的正文原样返回；超了才在边界处截并加标记。
 * @returns {string} 交接内容，没有则空串
 */
export function readHandoff(home, maxChars = 3000, sessionId) {
  try {
    const h = latestHandoff(home, sessionId)
    if (!h) return ''
    const limit = Math.floor(Number(maxChars))
    if (!Number.isFinite(limit) || limit <= 0) return ''
    if (h.text.length <= limit) return h.text
    return cutText(h.text, limit, handoffMarker(h))
  } catch {
    return ''
  }
}

/** 写本会话的交接（直接写文件时用；heart_note 那条路走 notes.jsonl）。 */
export function writeHandoff(home, text, sessionId) {
  try {
    const p = handoffFile(home, sessionId)
    if (!p) return { error: 'sessionId required: handoff is per session' }
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, String(text ?? ''), 'utf8')
    return true
  } catch (e) {
    return { error: String(e) }
  }
}
