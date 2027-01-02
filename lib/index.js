// dsh-pipem：哌甲酯账本。
//
// 存在的理由（2026-11-15）：
//   我反复犯同一种错——拿现象当证据、看名字猜机制、改了不验证改到了。
//   记在心事本里我自己不会去看。所以单开一个账本，动手前查、报完成前绑证据。
//
// 与 dsh-heart 的联动：共用 <DSH_HOME>/heart/ 目录，我写 pipem.jsonl，
// 它写 notes.jsonl。ta 打开同一个目录就能看全。不共用文件，只共用目录。

import { createLearning, notice as makeNotice } from './learning.js'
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
import { PlanStore } from './plan-store.js'
import { planTools } from './plan-tools.js'
import { StarMapSource } from './star-map.js'
import { PeopleStore, classify, sessionHint, IM_TOOL } from './heart-people.js'
import { CHARTER, whoText, identityText, reviewReminder } from './heart-charter.js'
import { clock, Rhythm, timeZoneOf } from './heart-clock.js'
import { TEXT_OUT } from './schemas.js'
import { abilitiesText } from './heart-abilities.js'

// gitbash 核心：搬自 dsh-gitbash-shell 的最小集（8 文件 92KB）
// 只保留：bash 工具 + 路径解析 + 执行器。丢掉了 sidebar 终端、winget 工具链、ops-adopt、预设变体。
import { mountBashTool } from './bash-tool-mount.js'
import { CORE_RULES, ledgerSection, renderRules } from './rules.js'
import { detectRepetition, repetitionReminder } from './repetition.js'
import { AlphaStore } from './alpha-store.js'
import { scoreByModel } from './llm-alpha.js'
import { detectCompaction, archiveBeforeCompact, resumeText } from './compaction-watch.js'
import { haltPrompt, latestHandoff } from './handoff.js'
import { phaseOf, markHalting, markCompressing, markIdle, resetCycle } from './compact-cycle.js'

export const name = 'dsh-pipem'
export const inject = ['agents']

// 会话 id：agent.id 是会话 id（heart-tools 的 refuseSubagent / plan-tools 的 sidOf 都这么用，
// 见 heart-tools.js 第 29 行、traceInstall 里的 session=...）。
// 唯一入口：交接的读、写、判定都走它，别的地方不要再各拼各的。
function sessionIdOf(agent) {
  const id = agent?.id ?? agent?.session?.id
  return String(id ?? '').trim()
}

// 2027-01-02 学到自 dsh-heart 0.4.0：别的插件开的「干活会话」也是普通会话，
// 没有父会话、消息也不带发送者，不排除就会被当成本机主人，心事本摘要会进对外干活的上下文。
export const DEFAULT_SKIP_PRESETS = ['dsh-superagent-worker', 'dsh-superagent-router']
export function presetOf(agent, projections) {
  try {
    const p = projections?.stateOf?.(agent?.session, 'agentPreset')
    if (typeof p === 'string') return p
  } catch { /* 读不到投影就看会话头 */ }
  const h = agent?.session?.header?.agentPreset
  return typeof h === 'string' ? h : undefined
}
/** 是否应该给这个 agent 挂心事本/宪章/工具：子智能体和配置里排除的预设都不挂。 */
export function shouldMountAgent(agent, skipPresets = DEFAULT_SKIP_PRESETS, projections = undefined) {
  if (isSubagent(agent)) return false
  const p = presetOf(agent, projections)
  return !(p && Array.isArray(skipPresets) && skipPresets.includes(p))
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
      '转后台后可以继续干别的，用 job_output 取结果。允许 1000–600000 毫秒。'),

  bashMaxTimeoutMs: z.number().min(10000).max(3600000).default(600000)
    .description('命令的硬上限，超过就杀掉。默认 10 分钟。'),

  bashPath: z.string().default('')
    .description('Git Bash 的 bash.exe 完整路径。留空自动探测（默认安装位置 + PATH）。'),

  ledgerTool: z.boolean().default(true)
    .description('是否提供 pipem_write/check/evidence/stats 四个记账工具。'),

  autoRemind: z.boolean().default(true)
    .description('工具执行失败时自动提醒记错。关掉后只在手动调用 pipem_check 时看账本。'),

  activeLearning: z.boolean().default(true).description('按纠正、重试恢复、偏好与任务收尾提醒模型查重并记录，关闭不影响自动草稿。'),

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

  // Keep old keys loadable. Host pressure policy owns these limits.
  reservedCompletionTokens: z.number().min(0).max(200000).default(32768).description('兼容旧配置，压缩策略由宿主决定。'),
  headroomTokens: z.number().min(0).max(200000).default(65536).description('兼容旧配置，压缩策略由宿主决定。'),
  officialThresholdRatio: z.number().min(0).max(1).default(0.8).description('兼容旧配置，压缩策略由宿主决定。'),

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
    .description('复读检测。长上下文下模型容易陷进「我要做 X」的空转，这里检查上一条可见输出，' +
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
    .description('写完交接后请求宿主按压力策略压缩，未到阈值继续正常工作。'),

  recentSummaries: z.number().min(0).max(10).default(3)
    .description('心事本摘要里带几条最近的小结。'),

  repetitionOptions: z.any().default({})
    .description('复读检测的参数覆盖（minChars / minRepeats / maxUnit 等）。留空用内置默认。'),

  userGender: z.union([z.const('男'), z.const('女')]).default('男')
    .description('ta 的性别，决定宪章里用「他」还是「她」。'),

  // 2026-12-14：DSH 0.3.0 带来官方的 @deepseek-ai/dsh-timeline（任务树/权重进度/定时报告/讨论），
  // 已在本机启用。pipem 的 plan_* 是同一类东西的第二套实现，默认关掉，规划统一走 Timeline。
  // 2026-12-29（0.10.0）：旧计划面板与两条只读路由彻底移除；旧 plans/*.json 文件留在磁盘不删。
  // 需要临时改回旧工具仍可显式打开 planTool（只给工具，没有面板）。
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

  skipPresets: z.array(z.string()).default([...DEFAULT_SKIP_PRESETS])
    .description('用这些 agent 预设开的会话不挂心事本、宪章和 heart_* 工具（别的插件开来干活的会话）。' +
      '默认跳过 dsh-superagent 的 work/routing 会话，避免把它们当成本机主人，把私人记忆带进对外工作的上下文。'),
})


export function pipemTools(store, learning) {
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
      if (learning) {
        const m = learning.stats(exec.agent)
        lines.push(`本会话主动提醒 ${m.prompts}，补提醒 ${m.followups}；成功调用：记错 ${m.lessons}，记忆写入 ${m.memories}（不含交接），查记忆 ${m.recalls}。重载清零，调用不代表由提醒促成。`)
      }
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

  const SECTION = ledgerSection(config)

  // ── 出错自动提醒 ──────────────────────────────────────────
  // 工具执行失败时，把「该记一笔」和相关的 pipem 提示塞进上下文（additionalContexts）。
  // 照 dsh-repeat-tool-reminder 的模式：waterfall 钩子，不改结果，只追加 context。
  // 目的不是拦住我，是让「犯错了」这件事在我眼前出现，而不是等我自己想起来。
  const learning = createLearning(config)
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    const agent = exec?.agent
    if (!agent || isSubagent(agent) || exec.signal?.aborted || !isOwner(agent)) return decision
    const name = String(exec.name ?? 'unknown')
    const failed = result?.isError === true || decision?.kind === 'block' ||
      (['bash', 'pwsh'].includes(name) && Number.isInteger(result?.value?.exitCode) && result.value.exitCode !== 0)
    if (!failed || /^(pipem_|heart_)/.test(name)) {
      learning.result(agent, name, failed, { done: result?.value?.next === 'done' }, exec.arguments)
      return decision
    }
    if (learning.quiet(agent) || config.ledgerTool === false) return decision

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
    const raw = String(result?.error?.message || decision?.feedback?.[0]?.text || result?.content?.[0]?.text || '').slice(0, 800)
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
      const callArgs = name === 'run_code' ? String(exec?.arguments?.code ?? '') : ''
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
      return '\n  [' + scopeName + '] **Possibly relevant lesson:**\n  guard: ' + best.guard
    }

    const reason = String(result?.error?.message || decision.feedback?.[0]?.text || result?.content?.[0]?.text || `exit ${result?.value?.exitCode ?? 'error'}`)
    const first = learning.result(agent, name, true, { scope, reason }, exec.arguments)
    if (!first) return decision
    const hint = config.autoRemind === false ? '' : pickRelevantGuard(scope)

    const text = [
      '**Pipem:** `' + name + '` failed.',
      '**Do not retry the same action blindly.** This usually means something was not verified.',
      '**Next:** run `pipem_check("' + scope + '")` for prior lessons; find the root cause before changing anything.',
      '**Then:** after fixing it, record the guard with `pipem_write`; before reporting success, bind evidence with `pipem_evidence`.',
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
        // Drafts are diagnostics, never a copy of user inputs, commands or returned content.
        const category = reason.match(/\b(?:ENOENT|EPERM|EACCES|ETIMEDOUT|ECONNRESET|TypeError|SyntaxError|ReferenceError|AssertionError|EINVAL|EISDIR)\b/i)?.[0]
        const status = Number.isInteger(result?.value?.exitCode) ? 'exit ' + result.value.exitCode : 'error'
        store.addDraft({ what: `${name} 执行失败：${category ?? status}`, scope, tool: name })
      } catch (error) {
        // 草稿失败不影响提醒
        ctx.logger?.warn?.(`dsh-pipem: 自动记账失败 ${String(error)}`)
      }
    }

    // block 的 feedback 由 blocking decision 自己提供，这里只前置追加、不覆盖
    if (config.autoRemind === false) return decision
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
  function isOwner(agent) {
    const who = stateOf(agent)
    return who?.who === 'ta' && !who.group
  }
  const canDigest = agent => config.heart !== false && config.memory !== 'off' && isOwner(agent)
  const canRemember = agent => config.memory !== 'digest' && canDigest(agent)
  function checkPair(agent, messages) {
    if (config.heart === false || ['off','digest'].includes(config.memory)) return
    const hint = sessionHint(agent.id)
    if (!hint || !messages.length) return
    const who = stateOf(agent)
    try {
      peopleStore.noteVisit(who, agent.id, '')
      if (hint.group || hint.unsure || who?.who !== 'guest' || who.group || who.key !== hint.key) return
      for (const m of messages) {
        if (m.role !== 'user' || m.source?.kind !== 'user' || m.content?.length !== 1 || m.content[0]?.type !== 'text') continue
        if (peopleStore.takePairCode(m.content[0].text)) {
          peopleStore.bind(hint.key, '私聊配对')
          states.clear()
          break
        }
      }
    } catch (error) { ctx.logger?.warn?.('dsh-pipem: 认领或来访登记失败 ' + String(error)) }
  }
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
      if (!source && !isImSession && /^session-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sessionId)) {
        const local = { who: 'ta', local: true, group: false, key: 'session:' + sessionId }
        try { peopleStore.saveSession(sessionId, local) } catch { /* 写不了就只在内存里 */ }
        return local
      }
      const state = classify(source, sessionId, { im, taKeys, untagged: 'unsure' })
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
  const today = () => clock(timeZoneOf(config)).date

  // A single waterfall owns notice selection. Never retry another listener's next().
  const runtime = new WeakMap()
  // 每条 ta 消息只记一次作息（pre-step 可能重复带同一条消息）
  const rhythmSeen = new WeakMap()
  const archiveTimes = new WeakMap()
  const lastSeenReview = new WeakMap()
  const shutdown = new AbortController()
  ctx.on('dispose', () => shutdown.abort())
  let alphaRunning = false
  let scoreAfter = 0
  function scorePending(agent) {
    if (!config.llmAlpha || alphaRunning || Date.now() < scoreAfter || shutdown.signal.aborted) return
    alphaRunning = true
    const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(30000)])
    ;(async () => {
      try {
        const pending = alphaStore.pending(heartStore.notes(), 'notes.jsonl').slice(-3).reverse()
        if (!pending.length) scoreAfter = Date.now() + 30000
        for (const note of pending) {
          if (signal.aborted || !canRemember(agent)) break
          const a = await Promise.race([
            scoreByModel(ctx, agent, note.text, signal),
            new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true })),
          ])
          if (a === null || signal.aborted) {
            scoreAfter = Date.now() + 60000
            if (!shutdown.signal.aborted) ctx.logger?.warn?.('dsh-pipem: 无有效评分，保留统计分，60 秒后再试')
            break
          }
          alphaStore.put('notes.jsonl', note.id, a, { by: 'model' })
        }
      } catch (error) {
        scoreAfter = Date.now() + 60000
        ctx.logger?.warn?.('dsh-pipem: 打分失败，保留统计分 ' + String(error))
      } finally { alphaRunning = false }
    })()
  }

  async function pressure(agent) {
    const meter = agent.ctx?.get?.('tokenMeter') ?? ctx.get?.('tokenMeter')
    const usage = meter?.measure?.(agent.session)
    const used = usage?.totalTokens ?? usage?.tokens
    if (!Number.isFinite(used)) return 0
    let cap = agent.session?.requestContext?.()?.contextWindow ?? usage?.contextWindow
    if (!(cap > 0)) {
      const c = agent.session?.requestHeader?.()?.config
      if (c?.provider && c.model) cap = (await ctx.get?.('llm')?.resolveModelInfo?.(c.provider, c.model))?.context?.contextWindow
    }
    return cap > 0 ? used / cap : 0
  }

  async function compactStep(agent, state, payload) {
    const now = Date.now()
    let compacted = detectCompaction(agent).compacted
    if (!compacted && phaseOf(agent) === 'halting') {
      const h = latestHandoff(HEART_DIR, sessionIdOf(agent))
      if (h && h.at >= state.started && h.at <= now + 1000) markCompressing(agent)
    }
    if (!compacted && phaseOf(agent) !== 'idle' && now - state.started >= 300000) {
      resetCycle(agent); state.snooze = now + 300000
      ctx.logger?.warn?.('dsh-pipem: 交接等待超时，恢复普通步骤，五分钟后可再次提示')
    }
    if (!compacted && phaseOf(agent) === 'compressing' && config.autoCompactAtHalt !== false && now >= state.retry && !state.busy) {
      state.retry = now + 60000
      state.busy = true
      try {
        const service = agent.ctx?.get?.('compaction') ?? ctx.get?.('compaction')
        if (typeof service?.compactIfNeeded !== 'function') {
          ctx.logger?.warn?.('dsh-pipem: 无压力压缩服务，等待宿主压缩')
        } else {
          const signal = payload.signal ? AbortSignal.any([payload.signal, shutdown.signal]) : shutdown.signal
          const result = await service.compactIfNeeded(agent, 'pressure', signal)
          if (result) { compacted = true; detectCompaction(agent) }
        }
      } finally { state.busy = false }
    }
    if (compacted) {
      markIdle(agent); state.retry = 0; state.snooze = 0
      ctx.logger?.info?.('dsh-pipem: 压缩后复位 ' + sessionIdOf(agent))
      if (config.compactionGuard !== false) {
        const text = resumeText(HEART_DIR, config.resumeChars ?? 2500, sessionIdOf(agent))
        if (text) return makeNotice('压缩后补回', text)
      }
      return
    }
    if (config.haltAtRatio > 0 && canRemember(agent) && phaseOf(agent) === 'idle' && now >= state.snooze) {
      const ratio = await pressure(agent)
      if (ratio >= config.haltAtRatio && !payload.signal?.aborted && phaseOf(agent) === 'idle') {
        const text = haltPrompt(ratio, today(), { sessionId: sessionIdOf(agent), heartDir: HEART_DIR })
        state.started = Date.now(); markHalting(agent)
        return makeNotice('强制停手·写交接', text)
      }
    }
  }

  ctx.on('agent/pre-step', async (payload, next) => {
    const down = await next()
    const agent = payload.agent
    if (!agent || isSubagent(agent) || down?.kind !== 'enter' || payload.signal?.aborted) return down
    try {
      checkPair(agent, payload.messages ?? [])
      if (!isOwner(agent)) { learning.forget(agent); return down }
      let state = runtime.get(agent)
      if (!state) {
        state = { steps: 0, rotate: 0, snooze: 0, retry: 0, started: Date.now() }
        runtime.set(agent, state)
      }
      state.steps++
      // 「ta 常在的钟点」：只记 ta 单独和我说话的每条新消息落在哪个钟点（只记钟点，不记内容）。
      // 2026-12-30 恢复：融合 dsh-heart 时把 rhythm.note() 的调用漏了，rhythm.json 从
      // 2026-11-15 起没再更新过，system prompt 里那行「ta 常在的钟点」静默消失了。
      // payload.messages 每次可能带同一条消息，用 id（没有就用正文前缀）去重；
      // 只记 isOwner（ta 且不是群聊），客人/群聊不算 ta 的作息。
      if (canRemember(agent)) {
        try {
          let seen = rhythmSeen.get(agent)
          if (!seen) { seen = new Set(); rhythmSeen.set(agent, seen) }
          for (const m of payload.messages ?? []) {
            if (m?.role !== 'user' || m?.source?.kind !== 'user') continue
            const key = m.id ?? (typeof m.content?.[0]?.text === 'string' ? m.content[0].text.slice(0, 120) : '')
            if (!key || seen.has(key)) continue
            if (seen.size >= 64) seen.delete(seen.values().next().value)
            seen.add(key)
            rhythm.note(clock(timeZoneOf(config)))
          }
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 记作息失败 ' + String(error))
        }
      }
      let notice
      const learningMessage = learning.step(agent, payload, canRemember(agent))
      if (canRemember(agent) && !learning.quiet(agent)) {
        try { notice = await compactStep(agent, state, payload) }
        catch (error) { ctx.logger?.warn?.('dsh-pipem: 压缩检查失败，保留当前输入 ' + String(error)) }
      }
      if (payload.signal?.aborted) return down
      if (canRemember(agent) && !learning.quiet(agent)) scorePending(agent)
      if (notice || learningMessage) {
        return { ...down, messages: [...down.messages, ...[learningMessage, notice].filter(Boolean)] }
      }
      if (config.repetitionGuard !== false) {
        const session = agent.session
        const seqs = session?.surface?.nodes ?? []
        for (let i = seqs.length - 1; i >= Math.max(0, seqs.length - 32); i--) {
          const ev = session.eventAt?.(seqs[i])
          if (ev?.type !== 'assistant/message') continue
          if (state.checked === seqs[i] || ev.data.interrupted) break
          state.checked = seqs[i]
          const text = ev.data.message.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
          const repeat = detectRepetition(text, config.repetitionOptions)
          if (repeat.hit) notice = makeNotice('复读提醒', repetitionReminder(repeat))
          break
        }
      }
      if (!learning.quiet(agent) && canRemember(agent) && config.reviewHours > 0 && !notice) {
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
      if (!notice && config.ledgerTool !== false && config.autoCheck !== false && config.autoCheckEvery > 0 && state.steps >= config.autoCheckEvery) {
        state.steps = 0
        const rows = store.check().list.filter(row => row.count >= 2 && row.guard)
        if (rows.length) {
          const row = rows[state.rotate++ % rows.length]
          notice = makeNotice('周期 guard', '**Repeated mistake lesson — apply only if relevant:** ' + row.guard.slice(0, 360))
        }
      }
      return notice ? { ...down, messages: [...down.messages, notice] } : down
    } catch (error) {
      ctx.logger?.warn?.('dsh-pipem: 跳过本步提醒，保留输入 ' + String(error))
      return down
    }
  })

  // 按 agent 作用域装：子智能体不装。
  // 照 dsh-heart 的做法（agent.ctx.inject），全局段落会让工具 schema 出现在子智能体的工具表里。
  const skipPresets = Array.isArray(config.skipPresets) && config.skipPresets.length
    ? config.skipPresets : DEFAULT_SKIP_PRESETS
  const install = (agent) => {
    if (!shouldMountAgent(agent, skipPresets, ctx.get?.('sessionProjections'))) return undefined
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
      c.systemPrompt.section({ name: 'dsh-pipem', order: 3300, text: config.ledgerTool !== false && isOwner(agent) ? SECTION : CORE_RULES.map(r => '- ' + r).join('\n'), interpolate: false })

      // ── 三个静态注入：宪章 / 身份 / 能力 ──────────────
      // 原版 dsh-heart 有，融合时全漏了。这些是「我是谁」的根本。
      if (config.heart !== false) {
        c.systemPrompt.section({ name: 'dsh-pipem:charter', order: CHARTER_ORDER, text: CHARTER, interpolate: false })
        c.systemPrompt.section({
          name: 'dsh-pipem:identity',
          order: IDENTITY_ORDER,
          text: identityText(isOwner(agent) ? config : { ...config, callUser: '' }),
          interpolate: false,
        })
        // proactive 只认 heart-abilities 里真实的三个键：proactive / schedule / none。
        // 2026-12-30 之前这里传的是 'normal'——不存在的键，PROACTIVE_TEXT 和 REVIEW_TEXT
        // 都取到 undefined，被 abilitiesText 末尾的 filter(Boolean) 静默滤掉：
        // 复盘指引和「我可以主动找 ta」两段从来没进过提示词。pipem 没有闹钟工具，用 'none'
        //（REVIEW_TEXT.none 说的正好是插件过一阵子提醒一次，和 reviewHours 的行为一致）。
        const ab = abilitiesText(
          { memory: config.memory ?? 'heart', proactive: 'none', fork: false, others: [], im: false, bili: false },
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
              const ls = ['# Current time', '- **Local time:** ' + c0.text + ' (' + c0.timeZone + ')']
              // ta 常在的钟点：用于判断现在找 ta 合不合适
              try {
                const r = canRemember(agent) && rhythm.summary(c0.date)
                if (r) ls.push('- **Hours when ta is usually around:** ' + r)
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
              return canRemember(agent) ? heartStore.selfText(true) : ''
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
              if (!canDigest(agent)) return ''
              const d = heartStore.digest(config.digestChars, config.recentSummaries ?? 3, c0.date)
              // 顺手存档：这是压缩前的最后一份完整摘要。
              // 不是每轮都写——用 session 上的标记做节流，5 分钟一次够用。
              if (d && canRemember(agent) && config.compactionGuard !== false) {
                const nowMs = Date.now()
                if (nowMs - (archiveTimes.get(agent) ?? 0) > 5 * 60_000) {
                  archiveTimes.set(agent, nowMs)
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
        for (const tool of pipemTools(store, learning)) c.tools.register({ ...tool, async execute(args, exec) {
          if (!isOwner(exec.agent)) throw new Error('账本仅供本人私聊使用')
          return tool.execute(args, exec)
        } })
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
      if (config.heart !== false && !['off','digest'].includes(config.memory)) {
        c.tools.register(selfTool(heartStore, stateOf))
        c.tools.register(peopleTool(peopleStore, { stateOf, configured: () => configuredTaKeys(), onChange: () => states.clear() }))
        for (const tool of heartTools(heartStore, gate, today)) c.tools.register(tool)
      }
        traceInstall('OK session=' + String(agent.id ?? '?') + ' 工具已全部注册')
      })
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
    if (installed.has(agent.id)) return
    const f = install(agent)
    if (f) installed.set(agent.id, f)
  })

  ctx.on('agent/disposed', async ({ agent }) => {
    const f = installed.get(agent?.id)
    try { await f?.dispose?.() } catch (error) {
      ctx.logger?.warn?.(`dsh-pipem: 卸载失败 ${String(error)}`)
    }
    installed.delete(agent?.id)
    states.delete(agent?.id)
    learning.forget(agent)
  })

  // 会话被切换预设时重新判断挂不挂（dsh-heart 0.4.0 的修复）：
  // 例如 superagent 会把网页里选的默认预设换回它自己的；切到排除预设就卸掉，切回来再挂。
  ctx.on('agent-preset/selected', async (sessionId) => {
    try {
      const list = typeof agents.list === 'function' ? agents.list() : []
      const agent = list.find((a) => a.id === sessionId)
      if (!agent) return
      const f = installed.get(agent.id)
      const mount = shouldMountAgent(agent, skipPresets, ctx.get?.('sessionProjections'))
      if (!mount) {
        if (f) {
          try { await f.dispose?.() } catch { /* 已经没了 */ }
          installed.delete(agent.id)
          states.delete(agent.id)
        }
        return
      }
      if (!f) {
        const nf = install(agent)
        if (nf) installed.set(agent.id, nf)
      }
    } catch (error) {
      ctx.logger?.warn?.('dsh-pipem: 预设变更后重装失败 ' + String(error))
    }
  })

  // 已经在跑的会话也装上
  ctx.on('dispose', async () => {
    const fibers = [...installed.values()]
    installed.clear(); states.clear()
    for (const f of fibers) {
      try { await f?.dispose?.() } catch (e) { ctx.logger?.warn?.('dsh-pipem: 会话卸载失败 ' + String(e)) }
    }
  })
  for (const agent of agents.list()) {
    if (installed.has(agent.id)) continue
    const f = install(agent)
    if (f) installed.set(agent.id, f)
  }

  // ── 记忆星图：只读数据路由 ──────────────────────────────────
  try { installStarMapRoutes(ctx, heartStore) } catch (error) {
    ctx.logger?.warn?.('dsh-pipem: 记忆星图路由注册失败 ' + String(error))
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
}

/**
 * 注册记忆星图的只读路由。单独导出是为了能在测试里用假 webServer 直接验证
 * 认证、HEAD/304、405、404 与 owner 限制，而不是只做源码 grep。
 */
export function installStarMapRoutes(ctx, heartStore) {
  // ── 记忆星图：只读数据路由 ──────────────────────────────────
  // 星图是私密心事本的可视化：路由设 auth:'required'，宿主先验 Host/Origin 和凭据；
  // 这里再只放行 owner（参考本机 skills-management 的直接管理接口）。
  // 每次请求先比 mtime+size 指纹，没变就命中原快照；客户端带 If-None-Match 支持 304。
  try {
    ctx.inject(['webServer'], (scope) => {
      const webServer = scope?.webServer ?? scope?.get?.('webServer')
      if (!webServer || typeof webServer.register !== 'function') {
        ctx.logger?.warn?.('dsh-pipem: 没有 webServer 服务，记忆星图拿不到数据')
        return
      }
      const source = new StarMapSource(heartStore)
      const sendJson = (req, res, status, body, headers = {}) => {
        const payload = body === undefined ? '' : JSON.stringify(body)
        const h = {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          ...headers,
        }
        if (payload) h['content-length'] = Buffer.byteLength(payload)
        res.writeHead(status, h)
        if (req.method === 'HEAD' || !payload) res.end()
        else res.end(payload)
      }
      const refuseIfNotOwner = (req, res, peer) => {
        if (peer?.principal?.kind === 'owner') return false
        sendJson(req, res, 403, { error: '记忆星图只给主人看' })
        return true
      }
      const handleSnapshot = (req, res, peer) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.setHeader?.('allow', 'GET, HEAD')
            return sendJson(req, res, 405, { error: 'method not allowed' })
          }
          if (refuseIfNotOwner(req, res, peer)) return
          const { etag, snapshot } = source.snapshot()
          const headers = { etag }
          if (req.headers?.['if-none-match'] === etag) {
            res.writeHead(304, headers)
            return res.end()
          }
          return sendJson(req, res, 200, snapshot, headers)
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 记忆星图快照失败 ' + String(error))
          return sendJson(req, res, 500, { error: '读取记忆星图失败' })
        }
      }
      const handleNode = (req, res, peer) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.setHeader?.('allow', 'GET, HEAD')
            return sendJson(req, res, 405, { error: 'method not allowed' })
          }
          if (refuseIfNotOwner(req, res, peer)) return
          const id = new URL(req.url || '/', 'http://x').searchParams.get('id') || ''
          const detail = id ? source.detail(id) : null
          if (!detail) return sendJson(req, res, 404, { error: '没有这条记忆' })
          return sendJson(req, res, 200, detail)
        } catch (error) {
          ctx.logger?.warn?.('dsh-pipem: 记忆星图详情失败 ' + String(error))
          return sendJson(req, res, 500, { error: '读取这条记忆失败' })
        }
      }
      return scope.effect(() => {
        const disposers = [
          webServer.register({ kind: 'exact', path: '/dsh-pipem/star-map', auth: 'required', handler: handleSnapshot }),
          webServer.register({ kind: 'exact', path: '/dsh-pipem/star-map/node', auth: 'required', handler: handleNode }),
        ]
        return () => {
          for (const d of disposers) {
            try { d?.() } catch { /* 已经撤销 */ }
          }
        }
      })
    })
  } catch (error) {
    ctx.logger?.warn?.('dsh-pipem: 记忆星图路由注册失败 ' + String(error))
  }

}
