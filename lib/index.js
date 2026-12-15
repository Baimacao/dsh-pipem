// dsh-pipem：哌甲酯账本。
//
// 存在的理由（2026-11-15）：
//   我反复犯同一种错——拿现象当证据、看名字猜机制、改了不验证改到了。
//   记在心事本里我自己不会去看。所以单开一个账本，动手前查、报完成前绑证据。
//
// 与 dsh-heart 的联动：共用 <DSH_HOME>/heart/ 目录，我写 pipem.jsonl，
// 它写 notes.jsonl。ta 打开同一个目录就能看全。不共用文件，只共用目录。

import { randomUUID } from 'node:crypto'
import fsMod from 'node:fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'
import { PipemStore, SCOPES } from './store.js'
import { renderList, renderAdded } from './lessons.js'
import { seedInto } from './seed.js'
import { heartGate, heartTools, selfTool, peopleTool, isSubagent, refuseSubagent } from './heart-tools.js'
import { HeartStore, linkedMemoryFiles } from './heart-store.js'
import { PlanStore, toTree } from './plan-store.js'
import { planTools } from './plan-tools.js'
import { PeopleStore, classify, sessionHint, IM_TOOL } from './heart-people.js'
import { CHARTER, whoText, identityText, reviewReminder } from './heart-charter.js'
import { clock, Rhythm, timeZoneOf } from './heart-clock.js'
import { TEXT_OUT } from './schemas.js'
import { abilitiesText } from './heart-abilities.js'

// gitbash 核心：搬自 dsh-gitbash-shell 的最小集（8 文件 92KB）
// 只保留：bash 工具 + 路径解析 + 执行器。丢掉了 sidebar 终端、winget 工具链、ops-adopt、预设变体。
import { mountBashTool } from './bash-tool-mount.js'
import { CORE_RULES, renderRules } from './rules.js'
import { detectRepetition, repetitionReminder, DETECT_DEFAULTS } from './repetition.js'
import { AlphaStore } from './alpha-store.js'
import { scoreByModel } from './llm-alpha.js'
import { detectCompaction, archiveBeforeCompact, resumeText } from './compaction-watch.js'
import { haltPrompt, readHandoff, latestHandoff } from './handoff.js'
import { phaseOf, markHalting, markCompressing, markIdle, isFirstHalt } from './compact-cycle.js'

export const name = 'dsh-pipem'
export const inject = ['agents']

// 会话 id：agent.id 是会话 id（heart-tools 的 refuseSubagent / plan-tools 的 sidOf 都这么用，
// 见 heart-tools.js 第 29 行、traceInstall 里的 session=...）。
// 唯一入口：交接的读、写、判定都走它，别的地方不要再各拼各的。
function sessionIdOf(agent) {
  const id = agent?.id ?? agent?.session?.id
  return String(id ?? '').trim()
}

// 提示段排序：20 = 宪章，300 附近 = 动态上下文
const CHARTER_ORDER = 20
const IDENTITY_ORDER = CHARTER_ORDER + 1
const ABILITIES_ORDER = CHARTER_ORDER + 2
// 动态上下文排在 dsh 自己的运行时上下文（100-210）之后
const DIGEST_ORDER = 300
const NOW_ORDER = DIGEST_ORDER - 3      // 一小时才变一次，靠前利于缓存
const SELF_ORDER = DIGEST_ORDER - 2     // 自述改得少
const WHO_ORDER = DIGEST_ORDER - 1      // 紧挨摘要

export const Config = z.object({
  enabled: z.boolean().default(true)
    .description('总开关。关掉后 bash、账本、心全部不加载。'),

  bashTool: z.boolean().default(true)
    .description('是否提供 bash 工具。关掉后需要另装 shell 插件。'),

  bashTimeoutMs: z.number().min(1000).max(600000).default(60000)
    .description('命令跑多久还没结束就转成后台任务。默认 60 秒。' +
      '转后台后可以继续干别的，用 job_output 取结果。设 0 则一直等（最多 maxTimeoutMs）。'),

  bashMaxTimeoutMs: z.number().min(10000).max(3600000).default(600000)
    .description('命令的硬上限，超过就杀掉。默认 10 分钟。'),

  bashPath: z.string().default('')
    .description('Git Bash 的 bash.exe 完整路径。留空自动探测（默认安装位置 + PATH）。'),

  ledgerTool: z.boolean().default(true)
    .description('是否提供 pipem_write/check/evidence/stats 四个记账工具。'),

  autoRemind: z.boolean().default(true)
    .description('工具执行失败时自动提醒记错。关掉后只在手动调用 pipem_check 时看账本。'),

  autoLog: z.boolean().default(true)
    .description('工具失败时自动记一条草稿到账本（不需要模型主动调 pipem_write）。' +
      'only 填 what 和 scope，why/guard 留空等补。关掉就回到"靠模型自己记得记"。'),

  autoCheck: z.boolean().default(true)
    .description('周期性把违反过 2 次以上的 guard 塞进上下文。长上下文时"记得要查账本"靠不住，靠这个兜。'),

  autoCheckEvery: z.number().min(0).max(200).default(25)
    .description('每多少步注入一次 guard。0 = 不注入。默认 25 步约等于 8-12 轮对话。'),

  compactionGuard: z.boolean().default(true)
    .description('压缩感知。压缩会把历史换成摘要，谈出来的结论会丢。' +
      '开启后：压缩前把心事本摘要存档，压缩后自动把长期笔记/最近小结/未兑现约定补回上下文。'),

  resumeChars: z.number().min(0).max(10000).default(2500)
    .description('压缩后补回上下文的字符上限。'),

  warnAtRatio: z.number().min(0).max(1).default(0)
    .description('（已废弃，保留只为老配置不失效）曾经是「快满了」的提醒阈值。' +
      '2026-11-24 起不再使用——只在 haltAtRatio 提醒一次，其余时间不打扰。'),

  reservedCompletionTokens: z.number().min(0).max(200000).default(32768)
    .description('留给模型回复的 token。算上下文占用率时从窗口里扣掉。' +
      '默认 32768，和当前模型的 maxOutputTokens 一致。'),

  headroomTokens: z.number().min(0).max(200000).default(65536)
    .description('安全余量。算上下文占用率时从窗口里扣掉。' +
      '默认 65536，和 dsh-compaction-basic 的官方默认一致。'),

  officialThresholdRatio: z.number().min(0).max(1).default(0.8)
    .description('官方压缩的触发比例。用来把我的百分比换算成和 compaction-basic 同一个口径。' +
      '默认 0.8，和 dsh-compaction-basic 的 DEFAULT_THRESHOLD_RATIO 一致。'),

  haltAtRatio: z.number().min(0).max(1).default(0.78)
    .description('上下文用到多少比例时强制停手，先写交接提示词再做别的。0 = 不停手。' +
      '默认 0.78，比官方压缩阈值（0.8）略早，留出写交接的时间。'),

  llmAlpha: z.boolean().default(false)
    .description('用模型给记忆打分（可选）。默认关——统计打分零成本，够用。' +
      '开了之后 heart_note 写入时会多一次模型调用，能理解含义而不只看语言特征。' +
      '记忆很多（几百条以上）、统计打分明显不准时才值得开。'),

  reviewHours: z.number().min(0).max(720).default(20)
    .description('隔多少小时没复盘就提醒一次。0 = 不提醒。'),

  repetitionGuard: z.boolean().default(true)
    .description('复读检测。长上下文下模型容易陷进「我要做 X」的空转，这里在每步前扫一遍思考，' +
      '检测到重复就往上下文塞一条提醒。不折叠历史，只是让我自己看见。'),

  heart: z.boolean().default(true)
    .description('是否带一颗心（宪章 + 心事本 + 9 个 heart_* 工具）。关掉就是纯工具插件。'),

  name: z.string().default('')
    .description('她叫什么。留空 = 第一次聊天时问。'),

  callUser: z.string().default('')
    .description('她怎么叫你。留空 = 用你自己报的名字。'),

  memory: z.union([z.const('heart'), z.const('off'), z.const('digest')]).default('heart')
    .description('记忆模式。heart=完整心事本；digest=只注入摘要；off=不记忆。'),

  digestChars: z.number().min(0).max(20000).default(6000)
    .description('常驻上下文的摘要字符上限。'),

  timeZone: z.string().default('')
    .description('时区（IANA，如 Asia/Shanghai）。留空 = 本机时区。'),

  ta: z.array(z.string()).default([])
    .description('哪些账号是你：qq:<id> / bili:<uid> / session:<会话id>。本机界面不用填。'),

  // ── 2026-11-29 审计补的四个键 ──────────────────────────
  // 这四个一直在代码里被读，但 Config 里没声明。后果不是报错，是「读到的永远是
  // undefined，于是走 `!== false` 那条路」——功能一直在开，面板上却没有开关，
  // 想关也关不掉。schemastery 不会剥掉未声明的键，但也不会给它默认值，
  // 所以它们既不生效为「配置项」也不生效为「默认值」，只是碰巧按 true 走。
  autoCompactAtHalt: z.boolean().default(true)
    .description('交接写完、agent 空闲时，自动触发一次上下文压缩，压缩完开新轮注入交接。'),

  recentSummaries: z.number().min(0).max(10).default(3)
    .description('心事本摘要里带几条最近的小结。'),

  repetitionOptions: z.any().default({})
    .description('复读检测的参数覆盖（minChars / minRepeats / maxUnit 等）。留空用内置默认。'),

  userGender: z.union([z.const('男'), z.const('女')]).default('男')
    .description('ta 的性别，决定宪章里用「他」还是「她」。'),

  // 2026-12-14：DSH 0.3.0 带来官方的 @deepseek-ai/dsh-timeline（任务树/权重进度/定时报告/讨论），
  // 已在本机启用。pipem 的 plan_* 是同一类东西的第二套实现，默认关掉，规划统一走 Timeline。
  // 旧的 plans/*.json 不删：面板仍能只读看到归档；需要临时改回旧工具就显式打开 planTool。
  planTool: z.boolean().default(false)
    .description('（已停用，默认关）旧的任务计划工具 plan_*（目标/阶段/任务/待办）。' +
      'DSH 0.3.0 起官方 Timeline（timeline_tree / timeline_tasks 等，需启用 @deepseek-ai/dsh-timeline bundle）已覆盖任务树与进度，' +
      '规划改为用它。打开只是兼容旧会话，新任务不要再走这套。数据照旧在 <DSH_HOME>/heart/plans/<会话id>.json。'),

  planSyncToTodo: z.boolean().default(false)
    .description('把 plan 的阶段/任务/待办同步到 DSH 原生待办（todo_write 那个清单）。' +
      '默认关。为什么：原生待办是**整体替换**且每轮开头清空，' +
      '而 plan 是持久的。两边都开时，用 plan 会把手写的原生待办顶掉，' +
      '而且这个过程是静默的——用户不知道自己的清单被换了。' +
      '真要两处都看，建议只用其中一套。Timeline 启用后本身就会屏蔽 todo_write。'),
})


export function pipemTools(store) {
  const write = defineTool({
    name: 'pipem_write',
    description:
      '把这个错记进哌甲酯账本：我错在哪、根因是什么、下次动手前该怎么判（guard）。' +
      '同一个错犯第二次时更要记——重复的 guard 才会被顶到眼前。只追加，不改旧账。',
    parameters: {
      what: { type: 'string', required: true, description: '错在哪个具体动作上，写现象不写结论' },
      why: { type: 'string', required: true, description: '真正的根因，不是表面现象' },
      guard: { type: 'string', required: true, description: '下次遇到同类场景怎么判，要能当判据用' },
      scope: {
        type: 'string',
        required: true,
        description: 'shell 命令行/引号/编码 | code 代码本身 | verify 验证方法 | reading 读需求 | plugin 插件装改卸',
      },
      cost: { type: 'string', description: '这次花了多少代价，例如"浪费 3 轮"、"改坏一天"' },
    },
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      refuseSubagent(exec)
      if (!SCOPES.includes(args.scope)) {
        throw new Error(`scope 只能是 ${SCOPES.join(' / ')}，收到"${args.scope}"`)
      }
      const rec = store.add(args)
      const { items } = store.all()
      return { text: renderAdded(rec, items.length) }
    },
  })

  const check = defineTool({
    name: 'pipem_check',
    description:
      '动手前查哌甲酯：这个分类下我犯过哪些错、guard 是什么。[反复]标记的说明同一个错犯过多次，必须重点看。' +
      '不传 scope 就查全部。',
    parameters: {
      scope: {
        type: 'string',
        description: 'shell | code | verify | reading | plugin；留空查全部',
      },
    },
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      refuseSubagent(exec)
      if (args.scope && !SCOPES.includes(args.scope)) {
        throw new Error(`scope 只能是 ${SCOPES.join(' / ')}，收到"${args.scope}"`)
      }
      // 用 store.check() —— 它已经过滤掉没 guard 的草稿
      const { list, total, bad, pending } = store.check(args.scope)
      let text = renderList(list, { scope: args.scope, total })
      if (bad) text += `\n（另有 ${bad} 行哌甲酯文件损坏，已跳过）`
      if (pending > 0) {
        text += `\n\n待补 ${pending} 条草稿（工具失败时自动记的，还没有 guard）。`
        text += `\n这些在 ${'<DSH_HOME>'}/heart/pipem.jsonl 里，draft: true。补上 why/guard 才会出现在这里。`
      }
      return { text }
    },
  })

  const evidence = defineTool({
    name: 'pipem_evidence',
    description:
      '报「完成 / 修好 / 通过」之前，把结论绑到真跑过的命令和它的实际输出上。' +
      'command 要能复制粘贴复现，output 是实际抓到的关键行（不是我以为会有的）。' +
      '绑不出来就说明还没验，照实说未验证。',
    parameters: {
      claim: { type: 'string', required: true, description: '我要下的结论' },
      command: { type: 'string', required: true, description: '实际执行的命令，能复现' },
      output: { type: 'string', required: true, description: '实际输出里的关键行' },
      kind: { type: 'string', description: 'runtime 运行时 | file 文件内容 | test 测试结果' },
    },
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      refuseSubagent(exec)
      const lines = [
        '结论已绑证据：',
        `  claim  : ${args.claim}`,
        `  command: ${args.command}`,
        `  output : ${String(args.output).split('\n').slice(0, 6).join(' / ')}`,
      ]
      if (!String(args.output).trim()) {
        lines.push('')
        lines.push('⚠ output 是空的。空输出不是证据——命令可能根本没跑到目标上。')
      }
      lines.push('')
      lines.push('报告时把这组原样带上，不要只写"已通过"。')
      return { text: lines.join('\n') }
    },
  })

  const stats = defineTool({
    name: 'pipem_stats',
    description: '哌甲酯统计：哪一类错最多、哪些 guard 反复出现。用来判断哪条规矩没真正进到手里。',
    parameters: {},
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(_args, exec) {
      refuseSubagent(exec)
      const s = store.stats()
      const lines = [`共 ${s.total} 条哌甲酯。`]
      if (s.bad) {
        lines.push(`⚠ 另有 ${s.bad} 行损坏，已跳过。账本可能被外部改坏，值得看一眼。`)
      }
      const ent = Object.entries(s.byScope).sort((a, b) => b[1] - a[1])
      if (ent.length) {
        lines.push('')
        lines.push('分类：')
        for (const [k, v] of ent) lines.push(`  ${k.padEnd(10)} ${v}`)
      }
      if (s.repeated.length) {
        lines.push('')
        lines.push(`⚠ ${s.repeated.length} 组反复犯过，这几条规矩还没落地：`)
        s.repeated.forEach((g, i) => {
          lines.push(`  ${i + 1}. [${g.scope} x${g.count}] ${g.guard}`)
        })
      } else if (s.total > 0) {
        lines.push('')
        lines.push('没有反复犯的错（指已经提炼出 guard 的那些）。')
      }
      // 2026-12-13 加：草稿也要报出来。
      // 原来这里只看非草稿，于是 454 条待补草稿完全不可见，
      // 输出照样是「没有反复犯的错」——那是在骗自己。
      // 草稿没有 guard，用不上，但它记着「我失败过多少次、什么形状」，
      // 这个计数本身就是判断「哪条规矩没进手里」的证据。
      if (s.drafts && s.drafts.total > 0) {
        lines.push('')
        lines.push(`另有 ${s.drafts.total} 条草稿（自动记的失败，guard 还没补）。按形状分：`)
        // 条数少的时候也要列出来。2026-12-14 修：原来只列 count>=3 的类，
        // 草稿总共 1-2 条时分类列表是空的，只剩下面那句说明，看着像出错。
        // 判据：列出来的行数必须 >= 1，否则说不过去。
        let listed = 0
        for (const c of s.drafts.clusters) {
          if (c.count < 3 && s.drafts.total >= 10) continue
          lines.push(`  ${String(c.count).padStart(4)}  ${c.key}  [${c.tools.slice(0, 3).join(',')}${c.tools.length > 3 ? '…' : ''}]`)
          listed += 1
        }
        if (listed === 0) lines.push(`  ${String(s.drafts.total).padStart(4)}  other  （条数少，未细分）`)
        const top = s.drafts.clusters[0]
        if (top && (top.count >= 10 || s.drafts.total < 10)) {
          lines.push(`  最常见那条的样子：${top.sample}`)
        }
        lines.push('  这些不算「规矩没落地」，它们只是没提炼。要提炼就 pipem_write 一条带 guard 的；')
        lines.push('  已经想清楚是哪一类、确认不会再犯，才用 archiveDrafts 归档。')
      }
      return { text: lines.join('\n') }
    },
  })

  const rules = defineTool({
    name: 'pipem_rules',
    description: '完整的行为纪律清单（13 条，来自 lean-v3 精简 + 我自己的修正）。' +
      '常驻提示里只放最核心的 4 条，需要全文时调这个。',
    parameters: {},
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(_args, exec) {
      refuseSubagent(exec)
      return { text: renderRules() }
    },
  })

  return [write, check, evidence, stats, rules]
}

export async function apply(ctx, config = {}) {
  // ── 启动自检：pre-step 里用的变量有没有都声明过 ──────────
  // 为什么加这个：lastFullWarn / lastHaltWarn / meterProbed 这些
  // 曾经在代码里用但没声明，ReferenceError 被外层 try/catch 吞掉，
  // 表现是「功能加了但永远不触发」，查都查不出来。
  // 这里在启动时静态扫一遍，有问题立刻在日志里喊出来。
  try {
    const src = String(apply)
    const hookAt = src.indexOf('agent/pre-step')
    if (hookAt > 0) {
      const seg = src.slice(hookAt, src.indexOf('// ── 周期性注入 guard', hookAt) + 400)
      const declared = new Set([...seg.matchAll(/(?:const|let|var)\s+(\w+)/g)].map((m) => m[1]))
      // 这几个是外层 apply 作用域里的，pre-step 闭包能访问
      for (const outer of ['ctx', 'config', 'HEART_DIR', 'heartStore', 'pipemStore', 'peopleStore',
        'rhythm', 'alphaStore', 'installed', 'SECTION', 'randomUUID', 'notice', 'agent', 'payload',
        'next', 'detectCompaction', 'resumeText', 'archiveBeforeCompact', 'dshHomePath',
        'isSubagent', 'refuseSubagent', 'haltPrompt', 'reviewReminder', 'phaseOf', 'markHalting', 'markCompressing', 'markIdle', 'isFirstHalt',
        'detectRepetition', 'repetitionReminder', 'DETECT_DEFAULTS', 'selectRecall', 'rareTermsOf',
        'scoreByModel', 'AlphaStore', 'true', 'false', 'undefined', 'null']) {
        declared.add(outer)
      }
      const suspects = ['lastFullWarn', 'lastHaltWarn', 'lastSeenReview', 'meterProbed',
        'lastChecked', 'stepsSince', 'alphaRunning', 'SEEN']
      const missing = suspects.filter((v) => !declared.has(v) && src.includes(v))
      if (missing.length > 0) {
        ctx.logger?.warn?.('dsh-pipem: 自检发现未声明的变量 → ' + missing.join(', ') + '（这些会导致静默失效）')
      }
    }
  } catch { /* 自检本身不能影响加载 */ }

  // 总开关：关了什么都不加载
  if (config.enabled === false) {
    ctx.logger?.info?.('dsh-pipem: 已禁用（enabled=false）')
    return
  }

  // 数据目录和 dsh-heart 完全一致（<DSH_HOME>/heart/），融合后不需要迁移任何数据
  // 数据目录只算一次。之前 6 处各调一次 dshHomePath('heart')
  const HEART_DIR = dshHomePath('heart')
  const pipemStore = new PipemStore(HEART_DIR)
  // 心事本：和 dsh-heart 同一个目录，装过 heart 的话数据直接可用
  const heartStore = new HeartStore(HEART_DIR, () => linkedMemoryFiles(dshHomePath(), []))
  // 任务计划：和心事本同一个目录，一个 plan.json
  const planStore = new PlanStore(HEART_DIR)
  const peopleStore = new PeopleStore(HEART_DIR)
  const rhythm = new Rhythm(HEART_DIR)
  const alphaStore = new AlphaStore(HEART_DIR)
  heartStore.setAlphaStore?.(alphaStore)
  const store = pipemStore

  // 首次启动播下种子哌甲酯。同 guard 已存在就跳过，不会重复。
  try {
    const added = seedInto(store)
    if (added > 0) ctx.logger?.info?.(`dsh-pipem: 播种 ${added} 条预置哌甲酯`)
  } catch (error) {
    // 播种失败要说出来，不能静默——否则我会以为有种子其实没有
    ctx.logger?.warn?.(`dsh-pipem: 播种失败 ${String(error)}`)
  }

  // 常驻提示只放四条判据，详细规则按需 pipem_check 拉。
  // ops 用 7699 字符手册常驻，这里约 150 token。
  const SECTION = [
    '## pipem ledger',
    '',
    '**Three mandatory actions** (not suggestions):',
    '1. **Before changing config / installing a plugin / touching the profile** → run `pipem_check("plugin")`.',
    '2. **Before reporting done / fixed / passing** → run `pipem_evidence(claim, command, output)` to bind the conclusion to the actual command and its actual output.',
    '3. **The second time you make the same mistake** → `pipem_write` the guard first, then act.',
    '',
    '**Already handled for you**: tool failures are logged as drafts automatically, high-frequency guards are re-injected periodically, and repetition is detected. ' +
      'So you only need to do the three judgement calls above.',
    '',
    '## Behavioural discipline',
    '',
    ...CORE_RULES.map((r) => '- ' + r),
    '',
    '(Full list: call `pipem_rules()`)',
  ].join('\n')

  // ── 出错自动提醒 ──────────────────────────────────────────
  // 工具执行失败时，把「该记一笔」和相关的 pipem 提示塞进上下文（additionalContexts）。
  // 照 dsh-repeat-tool-reminder 的模式：waterfall 钩子，不改结果，只追加 context。
  // 目的不是拦住我，是让「犯错了」这件事在我眼前出现，而不是等我自己想起来。
  const SEEN = new WeakMap()

  if (config.autoRemind !== false) ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()

    // 只对真正的失败提醒：执行结果标记为错误，或者 decision 明确是 block
    const failed = result?.isError === true || decision?.kind === 'block'
    if (!failed) return decision

    const name = String(exec?.name ?? 'unknown')
    // 记账工具自己失败不提醒，否则会套娃
    if (name.startsWith('pipem_')) return decision

    // 同一个 agent 同一类失败不刷屏：5 分钟内同工具只提醒一次
    const agent = exec?.agent
    if (agent) {
      const rec = SEEN.get(agent) ?? { at: 0, key: '' }
      const key = name
      const now = Date.now()
      if (rec.key === key && now - rec.at < 5 * 60_000) return decision
      SEEN.set(agent, { at: now, key })
    }

    // 从失败文本里猜 scope，给一条对口的提示
    // 2026-11-29 修：原来只有四条正则，实测命中率一半左右——
    // plugin_manager 参数错被判成 code、run_code 语法错被判成 verify、
    // 权限/白名单拒绝全被判成 code。判错的代价是随提示给的那条 guard 完全无关，
    // 比不给还糟（会让我往错的方向查）。
    // 现在改成先按「工具名」定，工具名是最硬的信号；猜不出再看文本。
    //
    // 注意 reading 的含义是「读需求 / 判断能力是否生效」，不是「读文件」。
    // 所以 read/glob/grep 失败不往 reading 送——它们绝大多数是路径或代码问题，
    // 归 code 更准。同理 "Expected ',', got" 是 JS 语法错，不能被 verify 的
    // expected...got 规则抢走，所以 verify 只认 assert / mismatch 这类断言词。
    const raw = JSON.stringify(result ?? decision ?? {}).slice(0, 800)
    const toolName = String(name || '')
    let scope = 'code'
    if (/^(bash|pwsh|run_command|shell)$/i.test(toolName)) scope = 'shell'
    else if (/plugin_manager|plugin_/i.test(toolName)) scope = 'plugin'
    else if (/^(web_fetch|web_search|research|.*_search)$/i.test(toolName)) scope = 'reading'
    // 工具名看不出来，再看失败文本。顺序按「这个证据有多硬」排：
    // 权限类最容易被误判成 code，放最前；语法类放在 verify 之前，别被抢走。
    else if (/白名单|not allowed|permission denied|forbidden|EACCES|EPERM/i.test(raw)) scope = 'shell'
    else if (/plugin|bundle|profile|patch|cordis/i.test(raw)) scope = 'plugin'
    else if (/assert|mismatch|toBe|toEqual|not equal/i.test(raw)) scope = 'verify'
    else if (/syntax|unexpected token|Expected .* got|EINVAL|command not found|unclosed|未闭合/i.test(raw)) scope = 'shell'
    else if (/ENOENT|EISDIR|cannot read|no such file|not found/i.test(raw)) scope = 'code'

    // 挑一条跟这次失败「真的相关」的 guard。
    //
    // 为什么不能直接用 list[0]（2026-11-29 二次审计）：
    // check() 的排序是 count 降序 → latest 降序，而 code scope 的 37 条 count 全是 1，
    // 于是「谁最新谁第一」。实测 read 一个不存在的文件，注入给我的是一条
    // 「改 Compose 嵌套结构超过 50 行…」——跟读文件失败毫无关系。
    // 给错的判据比不给糟：我会顺着它往错的方向查。
    //
    // 为什么不是「错误文本 vs guard 文本」的字面匹配（第一版这么做，失败）：
    // 英文报错里的 quote 对不上中文 guard 里的「引号」，一个词都命中不了，
    // 于是明明账本里有对得上的 guard 也被判成不相关、干脆不给了。
    // 正确做法是**先把错误归类成「错误类型」，再用类型去找对应主题的 guard**，
    // 类型到主题的映射写在这张表里。
    //
    // 主题词怎么选（这一步错了会一直给错东西）：只用**有区分度**的词。
    // 实测「存在」在 103 条 guard 里命中 8 条、「目录」命中 8 条，都是泛词——
    // 一条讲「做修改前先确认旧值存不存在」的 guard 会被「不存在」这个错误误命中，
    // 于是读文件失败时给我推了一条讲变量声明的判据。
    // 现在每个主题只留命中数 ≤3 的词，宁可漏也不误伤。
    const ERROR_THEMES = [
      // [错误类型的判据, 这个话题在 guard 里会出现的词（都要有区分度）]
      [/matching quote|unexpected EOF|unclosed|unterminated|EOL while scanning|引号|未闭合/i,
        ['引号', '转义', 'quote', 'escape']],
      [/ENOENT|EISDIR|no such file|cannot read|文件不存在|找不到路|not found/i,
        ['path', 'ENOENT', '根目录', '文件不存在', '路径错']],
      [/EACCES|EPERM|permission denied|拒绝访问|权限|白名单|not allowed/i,
        ['权限', '白名单', 'permission', '沙箱']],
      [/unexpected token|SyntaxError|语法|Expected .+ got|unexpected character/i,
        ['语法', 'syntax', '括号', '闭包']],
      [/ETIMEDOUT|timeout|超时|timed out/i,
        ['超时', 'timeout', '转后台']],
      [/ECONNREFUSED|ECONNRESET|ENOTFOUND|network|网络|fetch failed/i,
        ['网络', 'network', '连接', '请求', 'host']],
      [/out of memory|heap|内存/i, ['内存', 'memory', '堆']],
      [/is not a function|undefined is not|TypeError|ReferenceError|not defined/i,
        ['未声明', 'ReferenceError', '导出', 'import', '未定义']],
      // 注意：这里**不能**把 `bash:` 当成判据。
      // 所有 bash 报错都有这个前缀，等于给每条 shell 错误白送一个「Git Bash 主题」，
      // 而那一组的主题词里又有「路径」这种泛词——实测引号冲突因此被推了一条讲 /tmp 路径的 guard。
      // 只有真的在说 Git Bash / bash.exe 时才归这一类。
      [/Git Bash|bash\.exe|gitbash|MSYS|cygwin/i, ['Git Bash', 'bash.exe', 'MSYS']],
      [/\.ps1|PowerShell|powershell/i, ['ps1', 'PowerShell', '编码', 'BOM']],
    ]

    const pickRelevantGuard = (scopeName) => {
      let list
      try { list = store.check(scopeName).list } catch { return '' }
      if (!list.length) return ''
      const errText = String(
        result?.error?.message ??
        (Array.isArray(result?.content) ? result.content.map((c) => c?.text ?? '').join(' ') : '') ??
        ''
      ) + ' ' + raw

      // 1. 这段错误属于哪几个「类型」→ 要在这个类型的主题词里找
      const themes = []

      // 先处理一个专门的分支：run_code 超时，而且调用参数里本身就写着等待。
      //
      // 为什么单独拎出来（2026-12-10）：这类错的形状和「命令太慢」完全不同——
      // 命令早就后台跑了，真正吃掉 180 秒的是我自己写进 run_code 的那段
      // setTimeout / job_output(wait:true) / 轮询循环。给「转后台」这类主题词
      // 纯属误导：后台早就转了，问题在等。查账本，58 次 run_code 超时里
      // 10 次是这个形状，12-06 到 12-09 天天犯，写完 guard 第二天照样犯。
      // 所以这条提示必须直接点名「你可能把等待写进了 run_code」，
      // 而不是继续讲「把长任务放后台」。
      const callArgs = JSON.stringify(exec?.arguments ?? {})
      const waitsInside = /setTimeout|setInterval|wait\s*:\s*true|job_output|sleep\s*\(|Promise\.all.*delay/i
        .test(callArgs)
      if (/^run_code$/i.test(toolName) && /timeout|timed out|超时/i.test(errText) && waitsInside) {
        themes.push(['等待', 'setTimeout', 'job_output', '轮询', '等后台'])
      }

      for (const [pattern, words] of ERROR_THEMES) {
        if (pattern.test(errText)) themes.push(words)
      }
      if (themes.length === 0) return ''   // 认不出的错误类型，宁可不给

      // 2. 找命中主题词最多的那条 guard
      let best = null
      let bestHits = 0
      for (const item of list) {
        const g = String(item.guard || '')
        if (!g) continue
        let hits = 0
        for (const words of themes) {
          // 一个「类型」整组只算一分，避免同一话题的同义词刷分
          let groupHit = false
          for (const w of words) if (g.includes(w)) { groupHit = true; break }
          if (groupHit) hits++
        }
        if (hits > bestHits) { bestHits = hits; best = item }
      }
      // 放行判据：命中主题组的比例要过半。
      // 为什么不是「命中 1 个就放行」：一条报错常常同时命中好几个类型
      // （一个 EACCES 可能同时算「权限」「路径」），而一条 guard 只要碰巧
      // 含了其中一组的某个词就被判成相关——实测这样还是会推错。
      // 过半意味着「这次错误的主因这一类说的就是」。
      // 只有 1 组主题时，过半就是命中它（比例 1/1）。
      if (!best || bestHits < 1) return ''
      if (themes.length > 1 && bestHits * 2 < themes.length) return ''
      return '\n  [' + scopeName + '] 这条可能对得上：\n  guard: ' + best.guard
    }

    const hint = pickRelevantGuard(scope)

    const text = [
      '【哌甲酯】' + name + ' 失败了。',
      '  这通常说明有东西没验证到，别直接重试同一个动作。',
      '  处理顺序：先 pipem_check("' + scope + '") 看这一类有没有前科；定位到根因再动手；',
      '  修好后用 pipem_write 记下 guard；报完成前用 pipem_evidence 绑证据。',
      hint,
    ].filter(Boolean).join('\n')

    // additionalContexts 收的是完整的 UserMessage，不是 content block。
    // 2026-11-15 这里给的是 {type:'text',text}，会话把这条写进 agent/inbox/spliced，
    // 读出时 source 缺失 → 整个会话判定 format v4 损坏、历史打不开。
    // 判据（core/session-format）：每个插进 inbox 的消息必须有 id / role / content / source.kind。
    const reminder = {
      id: 'pipem-notice-' + randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'dsh-pipem', form: 'notice', summary: name + ' 失败提醒' },
    }

    // ── 自动记账（不需要我主动调 pipem_write）──────────────
    // 记成草稿：只填 what（从失败信息自动提取）和 scope，
    // why/guard 留空标记 draft。我事后补根因，或者不补就一直保持草稿状态。
    // 为什么这样：长上下文时"我记得要记账"靠不住，让钩子替我记。
    if (config.autoLog !== false) {
      try {
        const raw = String(
          result?.error?.message ??
          (Array.isArray(result?.content) ? result.content.map(c => c?.text ?? '').join(' ') : '') ??
          ''
        ).slice(0, 300)
        if (raw && !/^\s*$/.test(raw)) {
          store.addDraft({
            what: name + ' 执行失败：' + raw.replace(/\s+/g, ' ').slice(0, 180),
            scope,
            tool: name,
            args: JSON.stringify(exec?.arguments ?? {}).slice(0, 300),
          })
        }
      } catch (error) {
        // 草稿失败不影响提醒
        ctx.logger?.warn?.(`dsh-pipem: 自动记账失败 ${String(error)}`)
      }
    }

    // block 的 feedback 由 blocking decision 自己提供，这里只前置追加、不覆盖
    return { ...decision, additionalContexts: [reminder, ...(decision.additionalContexts ?? [])] }
  })

  // ── 认人（最小实现）──────────────────────────────────────
  // 认人：用 heart-people 的 classify 真判，而不是一律当 ta。
  //
  // 为什么改（2026-11-29）：老实现把所有会话硬编码成 who:'ta'。本机界面里没问题，
  // 一接 IM 通道就出事——QQ 群里每个群友都被当成 ta，宪章里那句「我是在这里帮 ta 干活的 AI」
  // 指向几百个人，心事本里 ta 的私人记忆会被当成「对这个人」的了解拿去用。
  // 判据：agent 的会话来源（source.sender / sessionId / rpcId）能分出 ta、guest、unsure。
  //
  // 判不出来时按 unsure 处理，不再默认 ta——宁可多确认一次，也不要把私人记忆发给陌生人。
  const states = new Map()
  const stateOf = (agent) => {
    if (!agent) return undefined
    let s = states.get(agent.id)
    if (s === undefined) {
      s = resolveWho(agent)
      states.set(agent.id, s)
    }
    return s
  }
  /** 从会话里捞出判身份要用的东西，交给 classify。 */
  function resolveWho(agent) {
    const sessionId = String(agent.id ?? '')
    // 注：session.header 里只有 id / origin / parentSession 这些会话级字段，
    // 没有消息级的 source——那个挂在每条消息上，prompt 接口也不收
    // （SessionPromptRequest 是 additionalProperties:false，只有五个字段）。
    // 所以这里靠两样：header.origin 排掉子智能体，剩下的交给 sessionHint 解析会话 id
    // （IM 通道会把身份编进 id，qq-bridge 的 qqb-p-<QQ号> 就是这样）。
    let source
    try {
      const h = agent?.session?.header ?? {}
      if (h.origin === 'subagent') return { who: 'guest', group: false, key: 'session:' + sessionId }
      source = h.source
    } catch { /* header 读不到就按无 source 处理 */ }
    try {
      const taKeys = peopleStore.taKeys(configuredTaKeys())
      const im = imChannelPresent(agent)
      // DSH 自己的界面（web / tui）不经过任何 IM 通道：header 里拿不到消息级 source，
      // 会话 id 也是随机 uuid。这种会话只可能是坐在本机的人开的，按 ta 处理。
      // 判据：id 能被 IM 通道的命名规则解析出来才是外部来客；解析不出来 = 本机。
      const isImSession = sessionHint(sessionId) !== undefined
      if (!source && !isImSession) {
        const local = { who: 'ta', local: true, group: false, key: 'session:' + sessionId }
        try { peopleStore.saveSession(sessionId, local) } catch { /* 写不了就只在内存里 */ }
        return local
      }
      const state = classify(source, sessionId, { im, taKeys })
      const next = { ...state, group: Boolean(state.group) }
      // 记下来，重启后接着用；也是 heart_people list 里「最近来访」的来源
      try { peopleStore.saveSession(sessionId, next) } catch { /* 写不了就只在内存里 */ }
      return next
    } catch (e) {
      ctx.logger?.warn?.('dsh-pipem: 认人失败，按 unsure 处理 ' + String(e))
      return { who: 'unsure', group: false, key: 'session:' + sessionId }
    }
  }
  /** 配置里声明的 ta 账号（config.ta 支持字符串或数组）。 */
  function configuredTaKeys() {
    const raw = config.ta
    // 三种形态都要吃：
    //   数组（yaml / schemastery 原生形态）
    //   单个字符串（一个账号）
    //   逗号分隔的字符串（设置面板是 txt 输入框，提示里写的就是逗号分隔）
    // 2026-11-29 审计补：原来只处理前两种，面板上填「qq:1,bili:2」会被当成
    // 一个整体 key，等于两个都没认上，而且不报错——静默认不出你。
    const list = Array.isArray(raw)
      ? raw
      : (typeof raw === 'string' ? raw.split(/[,，;；\s]+/).filter(Boolean) : [])
    return list.map((x) => String(x ?? '').trim()).filter(Boolean)
  }
  /** 这台 dsh 装着 IM 通道工具吗——决定「什么都没带的消息」算不算 ta。 */
  function imChannelPresent(agent) {
    try {
      const tools = ctx.get?.('tools')
      if (typeof tools?.getAll !== 'function') return true
      const names = tools.getAll(agent).map((t) => t.name)
      // A PTC root hides its bindings. Absence from its callable entry list
      // cannot prove that no IM channel exists, so keep identity conservative.
      if (names.includes('run_code')) return true
      return names.some((n) => IM_TOOL.test(n))
    } catch {
      return true   // 探不到就当有：宁可保守判 unsure，也不要放陌生人进来
    }
  }
  const gate = heartGate(stateOf)
  const today = () => new Date().toISOString().slice(0, 10)

  // ── 复读检测 ────────────────────────────────────────────
  // 每个 pre-step 扫上一步的思考，检测到复读就往上下文塞一条提醒。
  // 不折叠历史（那要改 surface 节点，风险大），只是让我自己看见。
  if (config.repetitionGuard !== false) {
    const lastChecked = new WeakMap()
    // 上下文用量相关的状态，必须在 pre-step 作用域里声明。
    // 之前漏了这三个定义，代码里在用 → ReferenceError → 被 catch 吞掉 → 静默失效。
    const lastHaltWarn = new WeakMap()   // haltAtRatio 强制停手的节流
    const lastSeenReview = new WeakMap() // 复盘提醒的节流
    // 强制停手发出的时刻（每个 agent 一份）。判定「交接写完了」时要求交接比停手更新，
    // 不然 5 分钟内上一次停手留下的旧交接会让这一次刚 halting 就立刻 reject。
    const haltStartedAt = new WeakMap()
    const meterProbed = { done: false, info: null }  // tokenMeter 一次性自检
    let stepsSince = 0
    // 周期 guard 的 scope 轮转游标。
    // 为什么要它：代码类 guard 占三分之一，固定「取最新 3 条」会一直只看到 code，
    // shell / plugin / verify 的坑永远轮不上。
    let guardRotate = 0

    ctx.on('agent/pre-step', async (payload, next) => {
      const agent = payload?.agent
      // 子智能体不跑这一整套（2026-11-29 审计补）。
      // 为什么：pre-step 是全局 ctx.on 注册的，install() 里那个 isSubagent 只挡系统提示段和工具，
      // 挡不住钩子。于是子智能体的每一步也会走一遍压缩感知、复读检测、用量计算、
      // 周期 guard —— 结果是 ratio-trace 里两个 agent 的记录混在一起
      // （11-26 那段同一时刻出现 283738 和 526127 两套互不相容的 used 值），
      // 而且子智能体还会被塞进「停手写交接」这种只对主会话有意义的提醒。
      // 判据：子智能体没有自己的心事本、不该被要求写交接。
      if (isSubagent(agent)) return next()

      // 先算出提醒；算不出来也要正常放行
      let notice = undefined

      // ── 压缩感知 ────────────────────────────────────────
      // 压缩前存档、压缩后自动补回容易丢的结论。
      // 检测靠 surface 节点数骤减（压缩会遮蔽节点）。
      if (config.compactionGuard !== false) {
        try {
          const c1 = detectCompaction(agent)
          if (c1.compacted) {
            ctx.logger?.warn?.('dsh-pipem: 检测到压缩 ' + c1.before + ' → ' + c1.after + ' 节点')
            // 交接按会话隔离（2026-12-15）：只读这个 agent 自己的交接
            const text = resumeText(HEART_DIR, config.resumeChars ?? 2500, sessionIdOf(agent))
            if (text) {
              notice = {
                id: 'pipem-resume-' + randomUUID(),
                role: 'user',
                content: [{ type: 'text', text }],
                source: { kind: 'dsh-pipem', form: 'notice', summary: '压缩后补回' },
              }
            }
          }
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 压缩感知失败 ' + String(error))
        }
      }
      try {
        const msgs = payload?.messages ?? agent?.session?.messages?.() ?? []
        const last = Array.isArray(msgs) ? msgs[msgs.length - 1] : undefined
        const reasoning = last?.reasoning ?? last?.thinking ?? last?.content?.find?.((b) => b.type === 'reasoning')?.text

        if (typeof reasoning === 'string' && reasoning.length >= DETECT_DEFAULTS.minChars) {
          const seen = lastChecked.get(agent)
          if (seen !== reasoning) {
            lastChecked.set(agent, reasoning)
            const result = detectRepetition(reasoning, config.repetitionOptions)
            if (result.hit) {
              ctx.logger?.warn?.('[pipem] 检测到复读: ' + result.reason)
              // 插进 inbox 的消息必须有 id/role/content/source.kind 四项，
              // 缺任何一项会让会话判定 format v4 损坏、历史打不开
              notice = {
                id: 'pipem-repeat-' + randomUUID(),
                role: 'user',
                content: [{ type: 'text', text: repetitionReminder(result) }],
                source: { kind: 'dsh-pipem', form: 'notice', summary: '复读提醒' },
              }
            }
          }
        }
      } catch (error) {
        // 检测失败不影响这一步，但要让人能看见
        ctx.logger?.warn?.(`dsh-pipem: 复读检测失败 ${String(error)}`)
      }

      // ── 模型打分（可选，后台补）────────────────────────
      // 开了 llmAlpha 才跑。每次最多补 3 条，避免一次调用太多次模型。
      // 关键：不 await。pre-step 里等 LLM 会把每一步卡住 5-15 秒。
      // 扔到后台跑，这次没用上下次 recall 再补。
      if (config.llmAlpha === true && !alphaRunning) {
        alphaRunning = true
        ;(async () => {
          try {
            const notes = heartStore.notes()
            const pending = alphaStore.pending(notes, 'notes.jsonl').slice(0, 3)
            for (const note of pending) {
              const a = await scoreByModel(ctx, agent, note.text)
              if (a !== null) alphaStore.put('notes.jsonl', note.id, a, { by: 'model' })
            }
          } catch (error) {
            // 后台跑也要能看见错误，别静默
            ctx.logger?.warn?.('dsh-pipem: 模型打分失败 ' + String(error))
          } finally {
            alphaRunning = false
          }
        })().catch((e) => ctx.logger?.warn?.('dsh-pipem: 打分协程崩了 ' + String(e)))
      }

      // ── 复盘提醒 ────────────────────────────────────────
      // 隔太久没整理心事本时提醒一次。原版 dsh-heart 有这个，融合时漏了。
      // 2026-11-29 修：原来传的是 config.reviewHours（阈值），文案于是永远写
      // 「过了 20 个多小时」——实际隔了 59 小时也照样说 20。
      // 那是阈值不是间隔，读到的我会按错误的量级判断「积压不多」。
      // 现在传真实小时数，阈值只用来判断该不该提醒。
      if (config.reviewHours > 0 && !notice) {
        try {
          const last = heartStore.lastReviewAt?.()
          const seen = lastSeenReview.get(agent)
          if (seen !== (last ?? "")) {
            const oldest = heartStore.oldestUnreviewed?.()
            if (oldest) {
              const since = Date.parse(last ?? oldest)
              const elapsedMs = Date.now() - since
              if (Number.isFinite(since) && elapsedMs >= config.reviewHours * 3600000) {
                lastSeenReview.set(agent, last ?? "")
                // 至少写 1，别出现「过了 0 个多小时」
                const elapsedHours = Math.max(1, Math.round(elapsedMs / 3600000))
                notice = {
                  id: "pipem-review-" + randomUUID(),
                  role: "user",
                  content: [{ type: "text", text: reviewReminder(elapsedHours) }],
                  source: { kind: "dsh-pipem", form: "notice", summary: "提醒复盘" },
                }
              }
            }
          }
        } catch (error) {
          ctx.logger?.warn?.("dsh-pipem: 复盘检查失败 " + String(error))
        }
      }

      // ── 上下文用量：到 78% 只做一次流程 ──────────────────
      // ta 定的（2026-11-24）：
      //   到 78%  停手 + 提醒写交接（只这一次，不重复）
      //   写完    reject 结束此轮
      //   idle    触发压缩
      //   压缩完  followup 开新轮 + 注入交接
      //
      // 没有中间提醒——ta 明确说过「其他时间就不要多余的压缩提醒了」。
      if (config.haltAtRatio > 0) {
        try {
          const meter = ctx.get?.('tokenMeter')
          // 一次性自检：字段名猜错会导致静默失效，这里把真实结构打出来一次
          if (!meterProbed.done) {
            meterProbed.done = true
            try {
              const sample = meter?.measure ? meter.measure(agent.session) : null
              meterProbed.info = {
                hasMeter: meter !== undefined,
                hasMeasure: typeof meter?.measure === 'function',
                keys: sample != null && typeof sample === 'object' ? Object.keys(sample) : null,
              }
              // 把关键数值单独拎出来，方便一眼看出字段名对不对
              if (sample != null && typeof sample === 'object') {
                for (const k of Object.keys(sample)) {
                  const v = sample[k]
                  if (typeof v === 'number') meterProbed.info['n_' + k] = v
                }
              }
              // DSH 的 logger 不落盘，写文件才能事后查
              try {
                fsMod.appendFileSync(
                  dshHomePath('heart') + '/meter-probe.jsonl',
                  JSON.stringify({ at: new Date().toISOString(), ...meterProbed.info }) + '\n',
                  'utf8',
                )
              } catch (e) { ctx.logger?.warn?.('dsh-pipem: 自检写文件失败 ' + String(e)) }
            } catch (e) { ctx.logger?.warn?.('dsh-pipem: meter 自检失败 ' + String(e)) }
          }
          if (meter && typeof meter.measure === 'function') {
            const m1 = meter.measure(agent.session)
            const used = m1?.totalTokens ?? m1?.tokens
            // 分母不能从 measure() 里拿——实测它的返回是
            // { logRevision, baseline, surfaceDeltaTokens, totalTokens, surfaceTokens, nodes }
            // 没有 contextWindow。窗口大小得问 llm.resolveModelInfo()。
            // 这条路 heart-tools 的 overReminderLine 已经在用了。
            // 分母按官方压缩口径算：
            //   thresholdTokens = contextWindow - reservedCompletionTokens - headroom
            // 不能直接用 contextWindow，那样算出来的比例偏小、触发太晚。
            // totalTokens 就是当前上下文占用（不是累计）。
            let cap = m1?.contextWindow
            let rawWindow = cap  // 记下原始值，trace 里要看
            if (!Number.isFinite(cap) || cap <= 0) {
              try {
                const rcfg = agent?.session?.requestHeader?.()?.config
                const llm = ctx.get?.('llm')
                if (llm?.resolveModelInfo && rcfg?.provider && rcfg?.model) {
                  const info = await llm.resolveModelInfo(rcfg.provider, rcfg.model)
                  const w = info?.context?.contextWindow
                  if (Number.isInteger(w) && w > 0) { cap = w; rawWindow = w }
                }
              } catch (e) { ctx.logger?.warn?.('dsh-pipem: 取窗口大小失败 ' + String(e)) }
            }
            // 两个口径分开，别混：
            //   usedRatio   = used / contextWindow     「用了总量的多少」← 面板上也显示这个
            //   compressAt  = min(窗口×0.8, 预算)      「压缩会触发的绝对 token 数」
            //   loadRatio   = used / compressAt        「离压缩还有多远」
            // 阈值判断（warn/halt）用 usedRatio，因为它对用户直观；
            // 想知道离压缩多远就看 loadRatio。
            let usedRatio = null
            let compressAt = null
            if (Number.isFinite(cap) && cap > 0) {
              usedRatio = used / cap
              const reserved = config.reservedCompletionTokens ?? 32768
              const headroom = config.headroomTokens ?? 65536
              const officialRatio = config.officialThresholdRatio ?? 0.8
              const budget = cap - reserved - headroom
              compressAt = budget > 0 ? Math.min(cap * officialRatio, budget) : cap * officialRatio
            }
            // 阈值判断统一用 usedRatio（占总量的比例）
            const ratio = Number.isFinite(usedRatio) ? usedRatio : 0
            // 注意：这里以前还有一行 const ratio = used / cap
            // 那行在块内重复声明，把外层正确的 usedRatio 盖掉了，
            // 导致 70% 被算成 87.5%（因为 cap 是压缩阈值不是窗口），于是误触发停手。
            if (Number.isFinite(used) && Number.isFinite(cap) && cap > 0) {
              // 记下当前状态。压缩是否生效看这个：
              // 如果 ratio 一直涨且没压缩过，说明 compaction-basic 那边出问题了。
              const compactionRan = (() => {
                try {
                  const fp = dshHomePath('heart') + '/compaction-archive.jsonl'
                  const st = fsMod.statSync(fp)
                  // 距上次存档多久（有存档说明压缩检测在跑）
                  return Math.round((Date.now() - st.mtimeMs) / 60000) + 'min ago'
                } catch { return 'never' }
              })()
              // 每次都记，这样能看出比值到底有没有算出来
              try {
                fsMod.appendFileSync(
                  dshHomePath('heart') + '/ratio-trace.jsonl',
                  JSON.stringify({
                    at: new Date().toISOString(),
                    // agent 维度（2026-11-29 审计补）：不记这个的话，
                    // 子智能体和主会话的记录会混在一个文件里，
                    // 11-26 那段同一时刻出现 283738 和 526127 两套互不相容的 used 值，
                    // 就是两个 agent 交错写进来的。事后根本分不清哪条是谁的。
                    agentId: String(agent?.id ?? '').replace(/^session-/, '').slice(0, 8),
                    used, cap,
                    usedRatio: Number.isFinite(usedRatio) ? Number(usedRatio.toFixed(3)) : null,
                    compressAt,
                    loadRatio: Number.isFinite(compressAt) && compressAt > 0
                      ? Number((used / compressAt).toFixed(3)) : null,
                    ratio: Number(ratio.toFixed(3)),
                    // 关键诊断：cap 从哪来、contextWindow 原始值是多少
                    rawContextWindow: rawWindow ?? null,
                    // 诊断 compaction-basic 的前置条件：
                    // 它要求 session.requestHeader().config 有 provider/model
                    headerProvider: agent?.session?.requestHeader?.()?.config?.provider ?? null,
                    headerModel: agent?.session?.requestHeader?.()?.config?.model ?? null,
                    headerMaxTokens: agent?.session?.requestHeader?.()?.config?.maxTokens ?? null,
                    // surface 节点数是压缩的直接指标：压缩会遮蔽节点，数量会掉
                    surfaceNodes: Array.isArray(agent?.session?.surface?.nodes)
                      ? agent.session.surface.nodes.length : null,
                    capSource: Number.isFinite(m1?.contextWindow) ? 'measure' : 'resolveModelInfo',
                    warn: config.warnAtRatio, halt: config.haltAtRatio,
                    lastCompactionArchive: compactionRan,
                  }) + '\n',
                  'utf8',
                )
              } catch { /* trace 不能影响主流程 */ }
              const nowMs = Date.now()

              // 档位二：强制停手（优先级最高，覆盖其它 notice）
              // ta 定的规矩（2026-11-24）：到这个阈值只提醒一次，不再重复打扰。
              // 「只一次」用状态机判断，不用时间窗口——时间窗口会每 5 分钟复发。
              const haltOn = config.haltAtRatio > 0 && ratio >= config.haltAtRatio
              const firstTime = isFirstHalt(agent)
              const phase = phaseOf(agent)
              if (haltOn && firstTime && phase === 'idle') {
                markHalting(agent)
                haltStartedAt.set(agent, nowMs)
                ctx.logger?.warn?.('dsh-pipem: 上下文 ' + Math.round(ratio * 100) + '%，强制停手')
                notice = {
                  id: 'pipem-halt-' + randomUUID(),
                  role: 'user',
                  content: [{ type: 'text', text: haltPrompt(ratio, new Date().toISOString().slice(0, 10), { sessionId: sessionIdOf(agent), heartDir: HEART_DIR }) }],
                  source: { kind: 'dsh-pipem', form: 'notice', summary: '强制停手·写交接' },
                }
              }
              // 不再有「快满了」的中间提醒——ta 2026-11-24 明确说：
              // 「其他时间就不要多余的压缩提醒了」。只保留 halt 那一次。

              // ── 交接写完了就结束此轮 ──────────────────────
              // 判据：halting 阶段 + 交接文件在 5 分钟内更新过。
              // 5 分钟足够模型写完，也不会久到误判成上次的旧交接。
              if (phase === 'halting') {
                let wroteRecently = false
                let handoffAt = 0
                try {
                  // 按会话隔离（2026-12-15）：看这个 agent 自己的交接——文件或 heart_note 都算。
                  // 要求比这次停手更新，避免上一次留下的旧交接让这次刚 halting 就结束。
                  const assigned = haltStartedAt.get(agent) ?? nowMs
                  const lh = latestHandoff(HEART_DIR, sessionIdOf(agent))
                  if (lh) {
                    handoffAt = lh.at
                    wroteRecently = nowMs - lh.at < 5 * 60_000 && lh.at >= assigned - 2000
                  }
                } catch { /* 没写过 */ }

                if (wroteRecently) {
                  // reject 的语义（官方文档 agent-lifecycle）：
                  //   「claimed batch stays removed, the open turn spends no step」
                  // 也就是这一轮就此收尾，不进入下一次模型调用。
                  ctx.logger?.warn?.('dsh-pipem: 交接已写，结束此轮等压缩')
                  // 先登记待压缩，idle 时由 agent/status 钩子接手。
                  // 名字是 markCompressing——compact-cycle 导出的就是这个，
                  // 之前写成 markCompacting（不存在的名字），抛的 ReferenceError
                  // 被下面 catch 吞成一条 warn，所以这一步五天来一次都没成过，
                  // 阶段永远卡在 halting、halts 永远是 1，同一个 agent 只会 halt 一次。
                  markCompressing(agent)
                  return { kind: 'reject' }
                }
              }
            }
          }
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 用量检查失败 ' + String(error))
        }
      }

      // ── 周期性注入 guard ────────────────────────────────
      // 长上下文时"记得要查账本"靠不住，所以每 N 步自动把 guard 塞进去。
      //
      // 2026-11-29 修：原来的判据是「同一个 guard 出现 2 次以上」，但 guard 是
      // 我每回自己写的自由文本，措辞从不重样——103 条 guard 里重复 0 组，
      // 所以 top 永远是空，这个功能从上线到今天一次都没注入过。
      // 现在的判据分两档：
      //   ① 真有重复的（≥2 次）→ 优先，那些是我重复犯的
      //   ② 一条重复都没有 → 退化成「最近记下的 3 条」，按 scope 轮转覆盖不同领域
      // 判据一句话：这个功能的意义是「让账本在我眼前出现」，不是「只挑重复的」。
      // 重复的只是更好的候选，不是门槛。
      if (config.autoCheck !== false && config.autoCheckEvery > 0) {
        try {
          stepsSince++
          if (stepsSince >= config.autoCheckEvery) {
            stepsSince = 0
            const { items } = store.all()
            const repeated = items.filter((r) => !r.draft && String(r.guard || '').trim() !== '')
            // 按 guard 归并，取重复最多的
            const byGuard = new Map()
            for (const r of repeated) {
              byGuard.set(r.guard, (byGuard.get(r.guard) ?? 0) + 1)
            }
            const top = [...byGuard.entries()]
              .filter(([, n]) => n >= 2)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)

            let text = ''
            if (top.length > 0) {
              text = [
                '【哌甲酯】这些 guard 你违反过不止一次，动手前对照一下：',
                ...top.map(([g, n], i) => '  ' + (i + 1) + '. (' + n + ' 次) ' + g),
              ].join('\n')
            } else if (repeated.length > 0) {
              // 退化档：没有重复的，就按 scope 轮转取最新的
              // 轮转而不是固定取最新，是因为 code 类占三分之一，
              // 固定取最新会一直只看到 code，别的领域的坑永远不出现。
              const scopes = [...new Set(repeated.map((r) => r.scope))]
              const picked = []
              for (let i = 0; i < scopes.length && picked.length < 3; i++) {
                const idx = (guardRotate + i) % scopes.length
                const sc = scopes[idx]
                const newest = repeated
                  .filter((r) => r.scope === sc)
                  .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0]
                if (newest) picked.push(newest)
              }
              guardRotate = (guardRotate + 1) % Math.max(1, scopes.length)
              if (picked.length > 0) {
                text = [
                  '【哌甲酯】账本里最近记下的（还没有重复出现的，但都是踩过的坑）：',
                  ...picked.map((r, i) => '  ' + (i + 1) + '. [' + r.scope + '] ' + r.guard),
                ].join('\n')
              }
            }
            if (text) {
              notice = {
                id: 'pipem-guard-' + randomUUID(),
                role: 'user',
                content: [{ type: 'text', text }],
                source: { kind: 'dsh-pipem', form: 'notice', summary: '周期 guard' },
              }
            }
          }
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 周期检查失败 ' + String(error))
        }
      }

      // next() 只调一次
      const down = await next()
      if (!notice) return down
      if (down?.kind === 'reject') return down
      return { ...down, messages: [...(down.messages ?? []), notice] }
    })
  }

  // ── 到点自动压缩 ────────────────────────────────────────
  //
  // 历史（读这段之前先知道走过的弯路）：
  //   2026-11-24 起一直挂在 agent/status 上等 idle，然后调 compactNow。
  //   2026-11-29 下午诊断证明这条路走不通：整个会话只收到 1 次 status=running，
  //   零次 idle。也就是说 reject 结束那一轮之后，agent 根本没有派发 idle 事件给
  //   全局监听器，`if (status !== 'idle') return` 把后面全部挡住了。
  //   「等空闲」这个前提在这个宿主上不成立，不是代码写错了。
  //
  // 现在换成 pre-step 驱动（照 dsh-world 的做法）：
  //   每一步开始前检查一次，不需要等任何状态。
  //   两路尝试，谁先成功用谁，都记下来：
  //     ① compactIfNeeded(agent, 'pressure', signal) —— 官方抽象，走自动压缩口径
  //     ② compactNow(agent, signal)                   —— 手动口径，压得更彻底
  //   ta 2026-11-29 观察：「手动压缩压得更彻底」。这跟实现一致——compactNow
  //   允许压低于自动阈值的历史，compactIfNeeded('pressure') 只在超过阈值才动，
  //   而且为安全会保守截取。所以这里优先走 ②，不行再退回 ①。
  if (config.autoCompactAtHalt !== false) {
    // 诊断落盘。DSH 的 logger 不落盘，warn 出来就没了，所以自己写文件。
    const autoCompactTrace = (msg) => {
      try {
        fsMod.appendFileSync(
          dshHomePath('heart') + '/auto-compact-trace.jsonl',
          JSON.stringify({ at: new Date().toISOString(), msg }) + '\n',
          'utf8',
        )
      } catch { /* trace 不能影响主流程 */ }
    }

    // 同一个 agent 不要在每一步都重试压缩（压完一轮要等它重新涨上来）。
    // 记「上一次尝试的步骤」，同一轮里失败就隔一段时间再说。
    const lastCompactAttempt = new WeakMap()

    ctx.on('agent/pre-step', async (payload, next) => {
      const agent = payload?.agent
      if (!agent) return next()
      if (isSubagent(agent)) return next()
      try {
        // 只在「交接已经写了、且阶段是 compressing」时压。
        // 阶段由 halt 分支的 markCompressing 推进；压完 markIdle 复位。
        const ph = phaseOf(agent)
        if (ph !== 'compressing') return next()

        // 交接必须存在且新鲜——它是压缩后要注入的东西，没有就没意义。
        // 只看本会话的（2026-12-15）：别的会话写的交接不算数。
        const ho = readHandoff(HEART_DIR, 100, sessionIdOf(agent))
        if (!ho) { autoCompactTrace('跳过: 读不到本会话的交接（或太旧）'); return next() }

        // 冷却：同一 agent 60 秒内不重复尝试，避免每一步都撞 busy
        const now = Date.now()
        const last = lastCompactAttempt.get(agent) ?? 0
        if (now - last < 60_000) return next()

        const compaction = ctx.get?.('compaction')
        const meter = ctx.get?.('tokenMeter')
        if (!compaction) { autoCompactTrace('跳过: 没有 compaction 服务'); return next() }
        const hasIfNeeded = typeof compaction.compactIfNeeded === 'function'
        const hasNow = typeof compaction.compactNow === 'function'
        if (!hasIfNeeded && !hasNow) {
          autoCompactTrace('跳过: 实现既没有 compactIfNeeded 也没有 compactNow')
          return next()
        }

        // 用量（只为记录，不作为压不压的硬门槛——阶段到了就该压）
        let ratioText = '用量未知'
        try {
          const m1 = meter?.measure?.(agent.session)
          const used = m1?.totalTokens
          const rcfg = agent?.session?.requestHeader?.()?.config
          const llm = ctx.get?.('llm')
          const info = rcfg?.provider && rcfg?.model && llm?.resolveModelInfo
            ? await llm.resolveModelInfo(rcfg.provider, rcfg.model)
            : undefined
          const cw = info?.context?.contextWindow
          if (Number.isFinite(used) && Number.isFinite(cw) && cw > 0) {
            ratioText = Math.round((used / cw) * 100) + '%'
          }
        } catch { /* 只影响日志 */ }

        lastCompactAttempt.set(agent, now)
        autoCompactTrace('尝试压缩 (' + ratioText + '): compactNow=' + hasNow + ' compactIfNeeded=' + hasIfNeeded)

        const signal = new AbortController().signal
        let r = null
        let via = ''

        // ① 先走 compactNow（手动口径，压得彻底）。它要 ManualCompactAgentContext，
        //    比普通 agent 多一个 runMaintenance。没有就补一个直通实现。
        if (hasNow) {
          if (typeof agent.runMaintenance !== 'function') {
            agent.runMaintenance = (task) => task(new AbortController().signal)
          }
          try {
            r = await compaction.compactNow(agent, signal, undefined)
            via = 'compactNow'
            autoCompactTrace('compactNow 返回: ' + (r ? '遮蔽 ' + (r.shadowedSeqs?.length ?? 0) + ' 项' : 'null'))
          } catch (e) {
            autoCompactTrace('compactNow 失败(' + String(e?.message ?? e).slice(0, 160) + ')，退回 compactIfNeeded')
          }
        }

        // ② compactNow 不行，再试 compactIfNeeded（自动口径）
        if (!r && hasIfNeeded) {
          try {
            r = await compaction.compactIfNeeded(agent, 'pressure', signal)
            via = 'compactIfNeeded'
            autoCompactTrace('compactIfNeeded 返回: ' + (r ? '遮蔽 ' + (r.shadowedSeqs?.length ?? 0) + ' 项' : 'null'))
          } catch (e) {
            autoCompactTrace('compactIfNeeded 失败: ' + String(e?.message ?? e).slice(0, 160))
          }
        }

        if (!r) {
          autoCompactTrace('两路都没压成，下一步再试')
          return next()
        }

        ctx.logger?.warn?.('dsh-pipem: 自动压缩完成（' + via + '），遮蔽 ' + (r.shadowedSeqs?.length ?? 0) + ' 项')

        // 压完把交接注入成新的一条，接着往下做。
        // 注意：这里不用 agent.followup——我们已经在 pre-step 里了，直接把它
        // 追加进本次的 messages 更稳（followup 是「开新轮」，pre-step 里排队会乱）。
        try {
          const resume = readHandoff(HEART_DIR, 4000, sessionIdOf(agent))
          if (resume) {
            const msg = {
              id: 'pipem-resume-' + randomUUID(),
              role: 'user',
              content: [{
                type: 'text',
                text: [
                  '【哌甲酯】上下文刚压缩完（' + via + '）。下面是你压缩前写的交接，接着往下做。',
                  '',
                  resume,
                ].join('\n'),
              }],
              source: { kind: 'dsh-pipem', form: 'notice', summary: '压缩后继续' },
            }
            markIdle(agent)
            const down = await next()
            if (down?.kind === 'reject') return down
            autoCompactTrace('已把交接注入本次请求')
            return { ...down, messages: [...(down?.messages ?? []), msg] }
          }
        } catch (e) {
          autoCompactTrace('注入交接失败: ' + String(e?.message ?? e).slice(0, 200))
        }
        markIdle(agent)
        return next()
      } catch (error) {
        autoCompactTrace('pre-step 压缩整体异常: ' + String(error?.message ?? error).slice(0, 300))
        // 说清后果：这次没压成，所以这一轮不会注入交接，阶段也不会复位，
        // 下一步会再试一次（有 60 秒冷却）。不会把会话卡死，但也别以为压过了。
        ctx.logger?.warn?.('dsh-pipem: 自动压缩异常，本轮不压缩也不注入交接，下一步重试: ' + String(error))
        return next()
      }
    })
  }


  // 按 agent 作用域装：子智能体不装。
  // 照 dsh-heart 的做法（agent.ctx.inject），全局段落会让工具 schema 出现在子智能体的工具表里。
  const install = (agent) => {
    if (isSubagent(agent)) return undefined
    // 落盘 trace：ctx.logger 只在 bash 那条路写文件，按会话这条全在内存里。
    // 2026-12-07 工具整批丢失时，就是因为这里没有落盘日志，只进内存日志，
    // 查了一晚上没拿到证据。现在装成功、装失败、失败在哪一步都写一行。
    const traceInstall = (msg) => {
      try {
        const dshHome = process.env.DSH_HOME ?? process.env.HOME ?? '.'
        const dir = dshHome.split('\\').join('/') + '/heart'
        fsMod.mkdirSync(dir, { recursive: true })
        fsMod.appendFileSync(dir + '/pipem-install.log', new Date().toISOString() + ' ' + msg + '\n')
      } catch { /* 写不了就算了，绝不因为 trace 挂掉主流程 */ }
    }
    let fiber
    try {
      fiber = agent.ctx.inject(['systemPrompt', 'tools'], (c) => {
      c.systemPrompt.section({ name: 'dsh-pipem', order: 3300, text: SECTION, interpolate: false })

      // ── 三个静态注入：宪章 / 身份 / 能力 ──────────────
      // 原版 dsh-heart 有，融合时全漏了。这些是「我是谁」的根本。
      if (config.heart !== false) {
        c.systemPrompt.section({ name: 'dsh-pipem:charter', order: CHARTER_ORDER, text: CHARTER, interpolate: false })
        c.systemPrompt.section({
          name: 'dsh-pipem:identity',
          order: IDENTITY_ORDER,
          text: identityText(config),
          interpolate: false,
        })
        const ab = abilitiesText(
          { memory: config.memory ?? 'heart', proactive: 'normal', fork: false, others: [], im: false, bili: false },
          { biliIds: [] },
        )
        if (ab) {
          c.systemPrompt.section({ name: 'dsh-pipem:abilities', order: ABILITIES_ORDER, text: ab, interpolate: false })
        }
      }

      // ── 心事本注入 ──────────────────────────────────────
      // 原版 dsh-heart 有 7 个注入，我融合时一个都没搬——记忆根本没进上下文，
      // 所以"回忆主动性"是零。这里补上 4 个动态的（静态的宪章已在别处）。
      if (config.heart !== false && config.memory !== 'off') {
        // 现在几点
        c.systemPrompt.context({
          name: 'dsh-pipem:now',
          order: NOW_ORDER,
          interpolate: false,
          text: () => {
            try {
              const c0 = clock(timeZoneOf(config))
              const ls = ['# 现在', '- ' + c0.text + '（' + c0.timeZone + '）']
              // ta 常在的钟点：用于判断现在找 ta 合不合适
              try {
                const r = rhythm.summary(c0.date)
                if (r) ls.push('- ta 常在的钟点：' + r)
              } catch (error) {
                ctx.logger?.warn?.('dsh-pipem: 读作息失败 ' + String(error))
              }
              return ls.join('\n')
            } catch (error) {
              ctx.logger?.warn?.('dsh-pipem: 读时钟失败 ' + String(error))
              return ''
            }
          },
        })

        // 我的自述
        c.systemPrompt.context({
          name: 'dsh-pipem:self',
          order: SELF_ORDER,
          interpolate: false,
          text: () => {
            try {
              return heartStore.selfText(true)
            } catch (error) {
              ctx.logger?.warn?.('dsh-pipem: 读自述失败 ' + String(error))
              return ''
            }
          },
        })

        // 此刻对面是谁
        c.systemPrompt.context({
          name: 'dsh-pipem:who',
          order: WHO_ORDER,
          interpolate: false,
          text: () => {
            try { return whoText(stateOf(agent)) } catch { return '' }
          },
        })

        // 心事本摘要 —— 这是"回忆"的入口
        c.systemPrompt.context({
          name: 'dsh-pipem:digest',
          order: DIGEST_ORDER,
          interpolate: false,
          text: () => {
            try {
              const c0 = clock(timeZoneOf(config))
              const d = heartStore.digest(config.digestChars, config.recentSummaries ?? 3, c0.date)
              // 顺手存档：这是压缩前的最后一份完整摘要。
              // 不是每轮都写——用 session 上的标记做节流，5 分钟一次够用。
              if (config.compactionGuard !== false) {
                const key = '__pipemLastArchive'
                const nowMs = Date.now()
                if (!agent[key] || nowMs - agent[key] > 5 * 60_000) {
                  agent[key] = nowMs
                  const r = archiveBeforeCompact(HEART_DIR, d, { order: DIGEST_ORDER })
                  if (r && r.error) ctx.logger?.warn?.('dsh-pipem: 存档失败 ' + r.error)
                }
              }
              return d
            } catch (error) {
              ctx.logger?.warn?.('dsh-pipem: 读心事本失败 ' + String(error))
              return ''
            }
          },
        })
      }
      if (config.ledgerTool !== false) {
        for (const tool of pipemTools(store)) c.tools.register(tool)
      }
      // 任务计划：目标 / 阶段 / 任务 / 待办（受 planTool 开关控制）
      if (config.planTool !== false) {
        // 注意变量名是 config，不是 cfg。
        // 2026-12-07 我加这个开关时写成了 cfg.planSyncToTodo，
        // 而全文件根本没有 cfg 这个变量 —— 这行抛 ReferenceError，
        // 整个 inject 回调中断，**所有按会话装的工具全部丢失**
        // （pipem_* / plan_* / heart_* 一起没了，只有挂在插件级的 bash 还在）。
        // 表现出来就是「插件是 enabled 的、bash 能用、但工具一个都没有」。
        for (const tool of planTools(planStore, { syncToTodo: config.planSyncToTodo === true, ctx })) c.tools.register(tool)
      }
      // 心：9 个工具 + 自述 + 认人（受 heart 开关控制）
      if (config.heart !== false) {
        c.tools.register(selfTool(heartStore, stateOf))
        c.tools.register(peopleTool(peopleStore, { stateOf, configured: () => configuredTaKeys(), onChange: () => {} }))
        for (const tool of heartTools(heartStore, gate, today)) c.tools.register(tool)
      }
      })
      // 回调跑完没抛 = 整批工具都注册上了。这一行是"成功"的判据。
      traceInstall('OK session=' + String(agent.id ?? '?') + ' 工具已全部注册')
    } catch (error) {
      // 装失败了必须落盘。这正是 2026-12-07 那次缺的东西：
      // 回调里一行 ReferenceError → 整批工具消失，但没有任何文件记录下来。
      traceInstall('FAIL session=' + String(agent.id ?? '?') + ' ' +
        String(error && error.message ? error.message : error))
      // 也要喊出来，不能只写文件
      ctx.logger?.warn?.('dsh-pipem: 按会话装载失败，这个会话没有工具: ' +
        String(error && error.message ? error.message : error))
      throw error
    }
    return fiber
  }

  const installed = new Map()

  const agents = ctx.get('agents')
  if (!agents || typeof agents.list !== 'function') {
    throw new Error('dsh-pipem: 拿不到 agents 服务，无法按会话装载；不会静默跳过')
  }

  ctx.on('agent/created', async ({ agent }) => {
    const f = install(agent)
    if (f) installed.set(agent.id, f)
  })

  ctx.on('agent/disposed', ({ agent }) => {
    const f = installed.get(agent?.id)
    try { f?.dispose?.() } catch (error) {
      ctx.logger?.warn?.(`dsh-pipem: 卸载失败 ${String(error)}`)
    }
    installed.delete(agent?.id)
  })

  // 已经在跑的会话也装上
  for (const agent of agents.list()) {
    const f = install(agent)
    if (f) installed.set(agent.id, f)
  }

  // ── bash 工具 ────────────────────────────────────────────
  // 从 dsh-gitbash-shell 搬来的核心。异步挂载，失败只 log 不阻断其他功能。
  // 直接 await——apply 是 async，没必要绕 ctx.effect。
  // 之前用 ctx.effect 包异步，挂载可能根本没跑。
  const log = (m) => ctx.logger?.info?.(m)
  const warn = (m) => ctx.logger?.warn?.(m)
  if (config.bashTool !== false) try {
    const handle = await mountBashTool(ctx, {
      log,
      warn,
      bashTimeoutMs: config.bashTimeoutMs > 0 ? config.bashTimeoutMs : undefined,
      bashMaxTimeoutMs: config.bashMaxTimeoutMs,
      // 面板上「bash.exe 路径」这一项以前填了没用——从来没传到执行器。
      bashPath: config.bashPath,
    })
    if (handle) {
      log('dsh-pipem: bash 工具已挂载')
      ctx.on('dispose', () => { handle.dispose?.().catch?.(() => {}) })
    }
  } catch (error) {
    warn(`dsh-pipem: bash 挂载异常 ${String(error)}`)
  }

  // ── 任务计划面板的数据路由 ────────────────────────────────
  // 面板是浏览器侧的，它拿不到 Node 的文件系统，所以要一条 HTTP 路由把
  // plan.json 的内容吐出去。只读，GET/HEAD。
  // 拿不到 webServer 就明确告警——面板空着比面板假装有数据好。
  // 2026-12-14：plan_* 默认关（由官方 Timeline 接管规划），但这两条只读路由不跟着关——
  // 否则已有的 plans/*.json 在面板上再也看不到，等于把历史计划锁进抽屉。
  // 工具关掉时它们只提供归档查看，不写任何东西。
  {
    try {
      ctx.inject(['webServer'], (scope) => {
        const webServer = scope.get('webServer')
        if (!webServer || typeof webServer.register !== 'function') {
          warn('dsh-pipem: 没有 webServer 服务，任务计划面板拿不到数据')
          return
        }
        return scope.effect(() => {
          // 两条路由，因为两处入口要的东西不一样（2026-12-02）：
          //   /dsh-pipem/plan   某一次会话的计划树（右侧栏「本对话」用）
          //   /dsh-pipem/plans  所有会话的总览，按成熟度排好（左侧栏用）
          // 会话 id 走 query（?session=<id>），不走路径段——
          // 会话 id 里可能有 - 和字母数字之外的东西，放路径里要编码两次。
          // HEAD 按规范不该有 body（2026-12-02 审计改）：
          // 之前 HEAD 也返回完整 JSON，2.2KB 白占带宽，
          // 而且有些代理会拿 HEAD 的结果当缓存判据，body 不一致会出错。
          const json = (request, body, status = 200) => new Response(
            request && request.method === 'HEAD' ? null : JSON.stringify(body),
            {
              status,
              headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
            },
          )

          // 错误信息脱敏（2026-12-02 审计改）：
          // 之前把 error.message 原样吐出去，实测会带上服务器绝对路径
          // （"EACCES: permission denied, open 'E:/secret/path/plan.json'"）。
          // 这些路由是给浏览器侧的面板用的，但界面上不该出现这种内部路径。
          // 判据：返回的错误里不能出现盘符路径或 反斜杠。
          const publicError = (error) => {
            const raw = String(error?.message ?? error ?? 'unknown')
            const cleaned = raw
              .replace(/[A-Za-z]:[\\/][^\s'"]+/g, '<path>')
              .replace(/\/(?:[\w.-]+\/){2,}[\w.-]+/g, '<path>')
              .replace(/\\[^\s'"]+/g, '<path>')
            return cleaned.length > 200 ? cleaned.slice(0, 200) + '…' : cleaned
          }

          const readOnly = (request) => request.method === 'GET' || request.method === 'HEAD'
          const sessionOf = (request) => {
            try {
              return new URL(request.url, 'http://x').searchParams.get('session') || ''
            } catch {
              return ''
            }
          }

          // 老文件迁移只做一次（2026-12-02 审计改）：
          // 之前挂在 /plans 的处理函数里，每来一次请求就 readFileSync 一次老 plan.json。
          // 面板 5 秒轮询一次，等于每 5 秒白读一次盘，永远不停。
          // 现在用一个标记：跑过就不再跑，失败也不再重试（失败会留日志）。
          let legacyMigrationDone = false
          const ensureLegacyMigrated = () => {
            if (legacyMigrationDone) return
            legacyMigrationDone = true
            try {
              planStore.migrateLegacy('_legacy')
            } catch (error) {
              warn(`dsh-pipem: 老计划迁移失败 ${publicError(error)}`)
            }
          }

          const disposers = []

          disposers.push(webServer.register({
            kind: 'exact',
            path: '/dsh-pipem/plan',
            resource: async (request) => {
              if (!readOnly(request)) return json(request, { error: 'method not allowed' }, 405)
              const sessionId = sessionOf(request)
              try {
                const tree = toTree(planStore.read(sessionId))
                // 把 sessionId 一起带回去：客户端不用自己再记一遍该读哪个
                return json(request, { ...tree, sessionId })
              } catch (error) {
                // 文件坏了要说清原因，不能让面板只显示空白
                return json(request, { error: publicError(error) }, 500)
              }
            },
          }))

          disposers.push(webServer.register({
            kind: 'exact',
            path: '/dsh-pipem/plans',
            resource: async (request) => {
              if (!readOnly(request)) return json(request, { error: 'method not allowed' }, 405)
              try {
                // 先迁移老单文件，否则第一次打开总览会看不到以前那条计划
                ensureLegacyMigrated()
                const { items, broken } = planStore.listAll()
                return json(request, {
                  items,
                  broken,
                  // 坏文件数单独报出来：总览是「全 DSH 都在这」，少一条
                  // 却不说，等于悄悄丢了一个会话。
                  brokenCount: broken.length,
                  total: items.length,
                })
              } catch (error) {
                return json(request, { error: publicError(error) }, 500)
              }
            },
          }))

          return () => {
            for (const d of disposers) {
              try { d?.() } catch { /* 已经没了 */ }
            }
          }
        })
      })
    } catch (error) {
      warn(`dsh-pipem: 任务计划路由注册失败 ${String(error)}`)
    }
  }
}
