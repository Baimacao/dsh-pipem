// compaction-watch.js —— 压缩前存档 + 压缩后自动重查
//
// 为什么需要：压缩把历史换成摘要，谈出来的结论会丢。
// 数据（作者实测）：一个会话 12 次压缩，污染能清掉，但"我们说好用 A 不用 B"这类共识没了。
//
// 我的做法：
//   压缩前 —— 把当前的关键上下文存一份到 <DSH_HOME>/heart/compaction-archive.jsonl
//   压缩后 —— 自动把本会话的交接、长期笔记和最近的结论塞回上下文（因为摘要里不一定有）
//
// 检测方式：session.surface.nodes 的长度变化。压缩会遮蔽节点，长度会突然变小。

import fs from 'node:fs'
import path from 'node:path'
import { latestHandoff, cutText, handoffMarker } from './handoff.js'

/** 每个 agent 上一次看到的 surface 节点数。 */
const lastSize = new WeakMap()

/**
 * 检查这一次 pre-step 之前有没有发生过压缩。
 * @returns {{compacted: boolean, before?: number, after?: number}}
 */
export function detectCompaction(agent) {
  try {
    const nodes = agent?.session?.surface?.nodes
    if (!Array.isArray(nodes)) return { compacted: false }
    const size = nodes.length
    const prev = lastSize.get(agent)
    lastSize.set(agent, size)
    // 节点数突然减少 20% 以上，判定为压缩
    if (prev !== undefined && size < prev * 0.8) {
      return { compacted: true, before: prev, after: size }
    }
    return { compacted: false, after: size }
  } catch {
    return { compacted: false }
  }
}

/**
 * 压缩前存档：把当前心事本的关键部分存一份。
 * 这不是备份历史——历史在会话日志里。存的是"压缩后可能拿不回来的结论"。
 */
export function archiveBeforeCompact(home, digest, extra) {
  try {
    // 调用方传的可能是 DSH_HOME，也可能已经是 heart 目录。
    // 用 basename 判断，避免出现 heart/heart 这种双拼。
    const dir = path.basename(home) === 'heart' ? home : path.join(home, 'heart')
    fs.mkdirSync(dir, { recursive: true })
    const rec = {
      at: new Date().toISOString(),
      kind: 'pre-compaction',
      digest: String(digest ?? '').slice(0, 12000),
      extra: extra ?? null,
    }
    fs.appendFileSync(path.join(dir, 'compaction-archive.jsonl'), JSON.stringify(rec) + '\n', 'utf8')
    return true
  } catch (error) {
    return { error: String(error) }
  }
}

/** 压缩后补回的四块内容的权重（保底份额）。
 *  交接最该先看，给最多；长期笔记次之；小结和约定各留一点位置。
 *  某块用不完的份额会按优先级顺序让给还没装满的块（交接最先拿到）。 */
const BLOCK_WEIGHT = { handoff: 0.45, longterm: 0.30, recent: 0.15, promises: 0.10 }

/** 压缩后要重新塞回上下文的东西（比 digest 更凝练）。
 *
 *  sessionId 必传：交接只读本会话自己的（handoffs/<id>.md，或本会话用 heart_note
 *  写的、以 `# Handoff` 开头的最后一条随手记）。不传 sessionId 时不给交接——
 *  宁可少一段，也不能把别的会话的交接当成自己的。
 *
 *  2026-12-15 重构预算。旧实现的两个毛病：
 *    ① 四块各占固定比例（交接 45% = 约 1060 字），谁用不完就白空着，
 *       一份 2000 字的交接自己永远装不下，被 take() 从中间切断且没有任何标记；
 *    ② 最后一整串再 .slice(0, maxChars)，实际溢出了就连结尾说明都被腰斩。
 *  现在：
 *    ① 先按权重给每块保底份额（不超过它的实际所需），再把余量按优先级
 *       交接 → 长期笔记 → 小结 → 约定 依次补给还没装满的块；
 *    ② 只有补完还不够装的块才截断，截断走 cutText：在换行或句末收尾，
 *       并留可见标记（交接的标记写明全文在哪），绝不在句子中间静默切断；
 *    ③ 结尾说明先扣出来，永远不会被切掉。总长保证 <= maxChars。
 */
export function resumeText(home, maxChars = 2500, sessionId) {
  try {
    // 调用方传的可能是 DSH_HOME，也可能已经是 heart 目录。
    // 用 basename 判断，避免出现 heart/heart 这种双拼。
    const dir = path.basename(home) === 'heart' ? home : path.join(home, 'heart')
    const total = Math.max(0, Math.floor(Number(maxChars) || 0))
    if (total === 0) return ''

    const tail = '\n**Context was just compacted.** The notes above are conclusions compaction tends to lose. **For anything earlier, use `heart_recall`.**'
    // 总预算小到连结尾说明都放不下时就不拼结尾，绝不拼半截
    const keepTail = total > tail.length + 40
    const room = keepTail ? total - tail.length : total

    // ── 收集四块原文（顺序即优先级）──────────────────────
    const blocks = []   // { key, head, body, need }

    // 0. 交接 —— 压缩前自己写的，最该先看。只读本会话的。
    const h = latestHandoff(dir, sessionId)
    if (h && h.text) {
      blocks.push({
        key: 'handoff',
        head: '# Restored after compaction: **the handoff you wrote before it (read this first)**',
        body: h.text,
      })
    }

    // 1. 长期笔记 —— 这是压缩最容易丢的
    try {
      const lt = path.join(dir, 'longterm.md')
      if (fs.existsSync(lt)) {
        const t = fs.readFileSync(lt, 'utf8').trim()
        if (t) blocks.push({ key: 'longterm', head: '# Restored after compaction: **the long-term note**', body: t })
      }
    } catch { /* 一个块坏了不能让整段补回失效 */ }

    // 2. 最近的小结标题（不塞全文）
    try {
      const sums = path.join(dir, 'summaries.jsonl')
      if (fs.existsSync(sums)) {
        const arr = fs.readFileSync(sums, 'utf8').split('\n').filter(Boolean)
          .map((l) => { try { return JSON.parse(l) } catch { return null } })
          .filter(Boolean)
        const lines = []
        for (const s of arr.slice(-4)) {
          const text = String(s.text ?? '').split('\n')[0].slice(0, 120)
          if (text.trim()) lines.push('- ' + text)
        }
        const body = lines.join('\n')
        if (body) blocks.push({ key: 'recent', head: '# Restored after compaction: **what was done recently**', body: body })
      }
    } catch { /* 同上 */ }

    // 3. 还没兑现的约定
    //    判据要同时看「本条没有 status」和「没有别的 update 把它标成 done/dropped」——
    //    约定本的设计是更新另起一条、原来那条留着，只看 status 会把已兑现的算成没兑现。
    try {
      const pr = path.join(dir, 'promises.jsonl')
      if (fs.existsSync(pr)) {
        const arr = fs.readFileSync(pr, 'utf8').split('\n').filter(Boolean)
          .map((l) => { try { return JSON.parse(l) } catch { return null } })
          .filter(Boolean)
        // 后来那些 update 指回哪条、标成什么
        const resolved = new Map()
        for (const r of arr) {
          if (r && r.kind === 'update' && r.of != null) resolved.set(r.of, r.status)
        }
        const open = arr.filter((p) => p.status === undefined
          && !['done', 'dropped'].includes(resolved.get(p.id)))
        if (open.length) {
          const body = open.slice(0, 5).map((p) => '- ' + String(p.text ?? '').slice(0, 100)).join('\n')
          blocks.push({ key: 'promises', head: '# Restored after compaction: **agreements not yet kept**', body })
        }
      }
    } catch { /* 同上 */ }

    if (blocks.length === 0) return ''

    // ── 分配预算 ────────────────────────────────────────
    // 每块实际所需 = 标题 + 换行 + 正文 + 与上一块之间的换行
    for (let i = 0; i < blocks.length; i++) {
      blocks[i].need = blocks[i].head.length + 1 + blocks[i].body.length + (i === 0 ? 0 : 1)
    }
    const alloc = blocks.map((b) => Math.min(b.need, Math.floor(room * BLOCK_WEIGHT[b.key])))
    let left = room - alloc.reduce((a, n) => a + n, 0)

    // 余量按优先级补（交接最先拿到别人用不完的部分）
    for (let i = 0; i < blocks.length && left > 0; i++) {
      const more = Math.min(left, blocks[i].need - alloc[i])
      if (more > 0) { alloc[i] += more; left -= more }
    }

    // 清理：分到的预算连「标题 + 一小段正文（含截断标记）」都放不下的块直接不出，
    // 把它的预算还给还没装满的块（仍按优先级），免得输出空标题或只有半截标记。
    // gone 标记出局的块：预算还回去之后不能再按优先级补给它自己，否则会死循环。
    const MIN_BODY = 24
    const markerOf = (b) => (b.key === 'handoff' ? handoffMarker(h) : '\n…(truncated)')
    const gone = blocks.map(() => false)
    let dropped = true
    while (dropped) {
      dropped = false
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]
        if (gone[i] || alloc[i] <= 0) continue
        if (alloc[i] >= b.need) continue            // 装得下全文，不用检查
        const bodyCap = alloc[i] - b.head.length - 1 - (i === 0 ? 0 : 1)
        if (bodyCap >= MIN_BODY && bodyCap > markerOf(b).length + 4) continue
        left += alloc[i]
        alloc[i] = 0
        gone[i] = true
        dropped = true
      }
      if (dropped && left > 0) {
        for (let i = 0; i < blocks.length && left > 0; i++) {
          if (gone[i]) continue
          const more = Math.min(left, blocks[i].need - alloc[i])
          if (more > 0) { alloc[i] += more; left -= more }
        }
      }
    }

    // ── 组装 ────────────────────────────────────────────
    // alloc[i] 里算进了与上一块之间的换行（need 里那 1 个字符），组装时
    // lines.join('\n') 会自己加上；所以这块的正文上限要把那个换行减掉，
    // 否则四块拼起来正好比预算多出（块数-1）个字符，把结尾说明切掉。
    const lines = []
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]
      if (alloc[i] <= 0) continue
      const bodyCap = alloc[i] - b.head.length - 1 - (i === 0 ? 0 : 1)
      if (bodyCap <= 0) continue
      let body
      if (b.body.length <= bodyCap && alloc[i] >= b.need) body = b.body
      else body = cutText(b.body, bodyCap, markerOf(b))
      if (!body) continue
      lines.push(b.head + '\n' + body)
    }
    if (lines.length === 0) {
      // 极小预算兜底：连一块的标题+正文都放不下时，至少把交接正文按边界截一段给出去，
      // 不带标题。没有交接就照旧返回空串。
      const hb = blocks.find((b) => b.key === 'handoff')
      if (hb && room > 0) {
        const piece = cutText(hb.body, room, handoffMarker(h))
        if (piece) return (piece + (keepTail ? tail : '')).slice(0, total)
      }
      return ''
    }

    // 结尾说明是最后一句，必须留得住——它告诉读到的我「为什么上下文变短了」，
    // 没这句会以为自己漏读了。长度已在上面预扣，这里直接拼。
    // 末尾不再做会切字的 .slice：预算算错时宁可报出来，也不静默切掉结尾。
    const out = lines.join('\n') + (keepTail ? tail : '')
    return out.length <= total ? out : out.slice(0, total)
  } catch {
    return ''
  }
}
