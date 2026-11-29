// compaction-watch.js —— 压缩前存档 + 压缩后自动重查
//
// 为什么需要：压缩把历史换成摘要，谈出来的结论会丢。
// 数据（作者实测）：一个会话 12 次压缩，污染能清掉，但"我们说好用 A 不用 B"这类共识没了。
//
// 我的做法：
//   压缩前 —— 把当前的关键上下文存一份到 <DSH_HOME>/heart/compaction-archive.jsonl
//   压缩后 —— 自动把长期笔记和最近的结论塞回上下文（因为摘要里不一定有）
//
// 检测方式：session.surface.nodes 的长度变化。压缩会遮蔽节点，长度会突然变小。

import fs from 'node:fs'
import path from 'node:path'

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

/** 压缩后要重新塞回上下文的东西（比 digest 更凝练）。 */
export function resumeText(home, maxChars = 2500) {
  try {
    // 调用方传的可能是 DSH_HOME，也可能已经是 heart 目录。
    // 用 basename 判断，避免出现 heart/heart 这种双拼。
    const dir = path.basename(home) === 'heart' ? home : path.join(home, 'heart')

    // 预算怎么分（2026-11-29 修）：四段各占一个固定权重，加起来是 100%。
    // 以前写成 handoff 0.6 + longterm 0.5 = 1.1，两份都够长时加起来超过 maxChars，
    // 末尾 slice 直接把「未兑现约定」和结尾说明整段切掉——实测 2500 长度里
    // 后两块一次都没出现过。
    // 现在：先扣掉结尾说明的长度，剩下的按权重切，每段都是硬上限，
    // 谁也不许吃掉别人的份额。
    const tail = '\n(Context was just compacted. The above are the conclusions compaction tends to lose; for anything earlier use heart_recall.)'
    const room = Math.max(0, maxChars - tail.length)
    // 权重：交接最该先看，给最多；长期笔记次之；小结和约定各留一点位置。
    const W = { handoff: 0.45, longterm: 0.30, recent: 0.15, promises: 0.10 }
    const capOf = (k) => Math.floor(room * W[k])
    const lines = []

    const take = (text, cap) => String(text ?? '').slice(0, Math.max(0, cap))

    // 0. 交接 —— 压缩前自己写的，最该先看
    //    这一条是 haltAtRatio（默认 78%）强制停手时写的，专门为「压缩后的自己」准备。
    //    优先级最高：它是压缩前最后写的东西，比长期笔记还该先看。
    const ho = path.join(dir, 'handoff.md')
    if (fs.existsSync(ho)) {
      try {
        const st = fs.statSync(ho)
        const fresh = Date.now() - st.mtimeMs < 7 * 86400_000
        if (fresh) {
          const text = fs.readFileSync(ho, 'utf8').trim()
          if (text) {
            const body = take(text, capOf('handoff'))
            if (body) lines.push('# Restored after compaction: the handoff you wrote before it (read this first)\n' + body)
          }
        }
      } catch { /* 读不了就算了，不能因为交接文件坏了让整段补回失效 */ }
    }

    // 1. 长期笔记 —— 这是压缩最容易丢的
    const lt = path.join(dir, 'longterm.md')
    if (fs.existsSync(lt)) {
      const t = fs.readFileSync(lt, 'utf8').trim()
      if (t) {
        const body = take(t, capOf('longterm'))
        if (body) lines.push('# Restored after compaction: the long-term note\n' + body)
      }
    }

    // 2. 最近的小结标题（不塞全文）
    const sums = path.join(dir, 'summaries.jsonl')
    if (fs.existsSync(sums) && capOf('recent') > 40) {
      const arr = fs.readFileSync(sums, 'utf8').split('\n').filter(Boolean)
        .map((l) => { try { return JSON.parse(l) } catch { return null } })
        .filter(Boolean)
      const recent = arr.slice(-4)
      if (recent.length) {
        const head = '# Restored after compaction: what was done recently'
        let used = head.length + 1
        const kept = []
        for (const s of recent) {
          const line = '- ' + String(s.text ?? '').split('\n')[0].slice(0, 120)
          if (used + line.length + 1 > capOf('recent')) break
          kept.push(line)
          used += line.length + 1
        }
        if (kept.length) lines.push(head + '\n' + kept.join('\n'))
      }
    }

    // 3. 还没兑现的约定
    //    判据要同时看「本条没有 status」和「没有别的 update 把它标成 done/dropped」——
    //    约定本的设计是更新另起一条、原来那条留着，只看 status 会把已兑现的算成没兑现。
    const pr = path.join(dir, 'promises.jsonl')
    if (fs.existsSync(pr) && capOf('promises') > 40) {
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
        const head = '# Restored after compaction: agreements not yet kept'
        let used = head.length + 1
        const kept = []
        for (const p of open.slice(0, 5)) {
          const line = '- ' + String(p.text ?? '').slice(0, 100)
          if (used + line.length + 1 > capOf('promises')) break
          kept.push(line)
          used += line.length + 1
        }
        if (kept.length) lines.push(head + '\n' + kept.join('\n'))
      }
    }

    if (lines.length === 0) return ''
    // 结尾说明是最后一句，必须留得住——它告诉读到的我「为什么上下文变短了」，
    // 没这句会以为自己漏读了。长度已经在上面预扣，这里直接拼，再兜一次上限。
    return (lines.join('\n') + tail).slice(0, maxChars)
  } catch {
    return ''
  }
}
