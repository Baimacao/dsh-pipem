// plan-tools.js —— 任务计划的 6 个工具。
//
// 设计取舍：
//   1. 工具名用 plan_ 前缀，和 pipem_ / heart_ 分开，一眼能看出这是"做事"不是"记错"也不
//      是"相处"。
//   2. 每个工具都返回「改动之后的完整树摘要」，不是只回一句"成功了"。
//      为什么：我只回"改好了"的话，下一步做判断还得再读一次文件；
//      而把这棵树顺带带回来，我就能直接看结构对不对。代价是每次多几十个字符。
//   3. 子智能体不给这些工具——计划和目标只对主会话有意义，子会话有自己的任务描述。

import { defineTool } from '@deepseek-ai/dsh-tools'
import { TEXT_OUT } from './schemas.js'
import { PlanStore, toTree, STATUSES, MAX_SEALS } from './plan-store.js'
import { isSubagent } from './heart-tools.js'
import { toDshTodos, readHostTodos, readNativeGoal, describeSystems } from './dsh-bridge.js'

/** 把树压成一段人能读也够我判断的文本。 */
function renderTree(tree) {
  const lines = []
  lines.push('目标：' + (tree.goal || '（还没设）'))
  const s = tree.stats
  lines.push(`进度：${s.done}/${s.total} 件` + (s.blocked ? `，${s.blocked} 件卡住` : ''))
  const used = tree.seals.filter((x) => x.used)
  if (used.length === 0) {
    lines.push('（还没有阶段）')
    return lines.join('\n')
  }
  lines.push('')
  // 从王冠往下显示，因为读的人关心"离目标还有多远"
  for (let i = MAX_SEALS - 1; i >= 0; i--) {
    const seal = tree.seals[i]
    if (!seal.used) continue
    const st = seal.stats
    const mark =
      seal.status === 'done' ? '✓' :
      seal.status === 'blocked' ? '!' :
      seal.status === 'in_progress' ? '▶' : '·'
    const extra = seal.overflow > 0 ? `（另含 ${seal.overflow} 个阶段）` : ''
    lines.push(`${String(i + 1).padStart(2)} ${mark} [${seal.seal.he}/${seal.seal.zh}] ${seal.name}  ${st.done}/${st.total}${extra}`)
    for (const t of seal.tasks) {
      const tm =
        t.status === 'done' ? '✓' :
        t.status === 'blocked' ? '!' :
        t.status === 'in_progress' ? '▶' : '·'
      lines.push(`      ${tm} ${t.name}  ${t.stats.done}/${t.stats.total}`)
      for (const d of t.todos) {
        lines.push(`          ${d.done ? '[x]' : '[ ]'} ${d.text}`)
      }
    }
  }
  return lines.join('\n')
}

function textOut(fn) {
  return {
    output: { schema: TEXT_OUT, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      try {
        return { text: await fn(args, exec) }
      } catch (e) {
        // 出错要它自己说出来，不静默返回空
        return { text: '出错了：' + String(e?.message ?? e) }
      }
    },
  }
}

/**
 * 带子智能体守卫的工具包装。
 * 守卫放在 execute 最外层，先判身份再干活——这样任何工具都漏不了。
 */
function guarded(tool, toolName) {
  const inner = tool.execute
  return Object.assign({}, tool, {
    async execute(args, exec) {
      try {
        if (exec && exec.agent && isSubagent(exec.agent)) {
          return {
            text: `plan 工具只属于主智能体，子智能体不能改计划。（${toolName} 未执行）` +
              '你有自己的任务描述，按那个做就行。',
          }
        }
      } catch { /* 判身份失败就放行 */ }
      return inner(args, exec)
    },
  })
}

/**
 * @param {PlanStore} store
 * @returns {object[]} 工具定义数组
 */
export function planTools(store, options) {
  // syncToTodo 默认关（2026-12-07 定的）。
  // 理由见 docs/TASK-SYSTEMS.md：原生待办是整体替换 + 每轮清空，
  // 两边都开时 plan 会静默顶掉手写的待办。
  const syncToTodo = options && options.syncToTodo === true
  // ctx 用来读原生 goal（ctx.get('goals')）。
  // 不传也能跑，只是 systemsNote 里 goal 那一行会缺——读不到就不说。
  const ctx = (options && options.ctx) || null
  // 会话 id：工具是在某个会话里被调用的，计划就该写进那个会话。
  // exec.agent.id 是会话 id（heart-tools 已经这么用）。
  // 拿不到就落到 _default，不让工具因此报错——写不进去比不知写哪更糟。
  const sidOf = (exec) => {
    try {
      const id = exec && exec.agent && exec.agent.id
      return typeof id === 'string' && id ? id : '_default'
    } catch {
      return '_default'
    }
  }

  /**
   * 子智能体不该改计划（2026-12-02 审计加）。
   *
   * 为什么：子智能体有自己的任务描述，它跑来 plan_phase / plan_todo
   * 会把主会话的计划写乱——而且它不知道整体目标是什么，
   * 加进去的东西主会话根本不认。计划是主智能体的东西。
   *
   * 处理方式不是抛错，是回一句说明并拒绝执行：
   * 抛错会让子智能体以为工具坏了、反复重试；说明白它就去做自己的事。
   * 判据：子智能体调用必须不产生任何写入，且返回文本里说清原因。
   */
  /**
   * 把 plan 的阶段/任务/待办同步到 DSH 的 todo（2026-12-02 ta 的要求）。
   *
   * 为什么只做 todo 不做 goal：goal 的 create/edit 要人类直接回合
   * （requireDirectHuman），我在工具里替 ta 建 goal 会直接 reject。
   * todo 走 session.append('todo/write')，没有这个限制。
   *
   * 为什么失败不能抛：todo 是宿主侧的事，它挂了不该让 plan 写不进去。
   * 但也不能静默——返回值里带上失败信息，让调用的人知道我这次没同步上。
   */
  const syncTodos = (exec, plan) => {
    // 关掉时直接返回，不碰 session。注意返回 ok:true 而不是 ok:false——
    // 「没开这个功能」不是失败，不该在工具输出里报错。
    if (!syncToTodo) return { ok: true, count: 0, skipped: true }
    try {
      const agent = exec && exec.agent
      const session = agent && agent.session
      if (!session || typeof session.append !== 'function') {
        return { ok: false, why: '当前执行没有 session，无法写 DSH todo' }
      }
      const todos = toDshTodos(plan)
      if (todos.length === 0) return { ok: true, count: 0 }
      session.append('todo/write', { todos })
      return { ok: true, count: todos.length }
    } catch (e) {
      return { ok: false, why: String(e?.message ?? e) }
    }
  }

  /** 把同步结果写成一句话，附在工具输出后面。失败要说出来，不能假装成功。 */
  const syncNote = (r) => {
    if (!r) return ''
    if (r.ok) return `

已同步 ${r.count} 条到 DSH 待办`
    return `

（DSH 待办没同步上：${r.why}）`
  }

  const subagentGuard = (exec, toolName) => {
    try {
      if (exec && exec.agent && isSubagent(exec.agent)) {
        return `plan 工具只属于主智能体，子智能体不能改计划。` +
          `（${toolName} 未执行）你有自己的任务描述，按那个做就行。`
      }
    } catch { /* 判身份失败就放行，不因守卫把工具锁死 */ }
    return null
  }
  // show 只管 plan 自己的树。三套系统的对照另开一个函数，
  // 因为 plan_view 要它、其他工具不一定需要（多读一次 session 事件）。
  const show = (exec) => renderTree(toTree(store.read(sidOf(exec))))

  // 三套任务系统的当前状态（2026-12-08 加）。
  // 为什么要报：plan 面板显示 29 条、原生待办可能因为每轮清空而空了，
  // 用户看到两个地方数字不一样，会以为其中一个坏了。
  // 把三个数一起摆出来，差异就是可见的事实，不用猜。
  const systemsNote = (exec, plan) => {
    try {
      const session = exec && exec.agent && exec.agent.session
      const host = readHostTodos(session)
      const goal = readNativeGoal(ctx, exec && exec.agent)
      return describeSystems(plan, host, goal)
    } catch {
      return ''   // 读不到就什么都不说，不能让 plan_view 因此失败
    }
  }

  const view = defineTool({
    name: 'plan_view',
    description:
      '看当前任务计划：目标、阶段（十个质点位置）、每个阶段下的任务和待办、以及完成率。' +
      '动手前先看这个，别凭记忆以为做到哪了。' + 
      '末尾还会报出原生待办和 goal 的当前状态——三套系统各自记什么，一眼看清。',
    parameters: {},
    ...textOut(async (args, exec) => {
      const plan = store.read(sidOf(exec))
      // 树 + 三套系统的对照。对照读不到就为空串，不影响树本身。
      return show(exec) + systemsNote(exec, plan)
    }),
  })

  const setGoal = defineTool({
    name: 'plan_goal',
    description:
      '设这次的目标。一句话说清"要达成什么"，不是"要做什么"。' +
      '目标是整棵树的顶端（Kether），后面的阶段都是往它走的台阶。',
    parameters: {
      goal: { type: 'string', required: true, description: '一句话的目标' },
    },
    ...textOut(async (args, exec) => {
      store.setGoal(args.goal, sidOf(exec))
      const sync = syncTodos(exec, store.read(sidOf(exec)))
      return '目标已设为：「' + String(args.goal).trim() + '」\n\n' + show(exec) + syncNote(sync)
    }),
  })

  const addPhase = defineTool({
    name: 'plan_phase',
    description:
      '加一个阶段。阶段对应逆卡巴拉树上的一个质点，从下往上排（第 1 个阶段在最下面）。' +
      '超过 10 个阶段时，第 10 个位置会把多出来的合并显示，数据不丢。' +
      '阶段应该是一个能独立验收的里程碑，不是零碎的活。',
    parameters: {
      name: { type: 'string', required: true, description: '阶段名，例如「探查与定方案」' },
      dependsOn: {
        type: 'string',
        description:
          '可选：这一步依赖哪个阶段（填阶段 id，多个用逗号分隔）。' +
          '依赖会画成耦合连线，也会算进难度。只能单向依赖，成环会被拒绝。',
      },
    },
    ...textOut(async (args, exec) => {
      const deps = args.dependsOn
        ? String(args.dependsOn).split(/[,，\s]+/).filter(Boolean)
        : undefined
      const { id } = store.addPhase(args.name, sidOf(exec), deps)
      const extra = deps && deps.length > 0 ? `（依赖 ${deps.join(', ')}）` : ''
      const sync = syncTodos(exec, store.read(sidOf(exec)))
      return `加了阶段 ${id}「${String(args.name).trim()}」${extra}\n\n` + show(exec) + syncNote(sync)
    }),
  })

  /**
   * 改耦合关系。ta 要求树上能看出「不同任务之间的耦合」，
   * 光有阶段还不够——得能说清谁挡着谁。
   * 这个工具是那条连线唯一的写入入口，所以环检测都走它。
   */
  const linkPhases = defineTool({
    name: 'plan_link',
    description:
      '改阶段之间的耦合关系：让某个阶段依赖另一个阶段。' +
      'mode：add 加一条 / remove 删一条 / set 全量替换。' +
      '依赖是单向的，成环会被拒绝（环会让树画不出来，也推不出进度）。' +
      '什么时候用：这一步必须等另一步做完才能开始时。' +
      '不是「相关」就加——只有「挡着」才叫依赖。',
    parameters: {
      phaseId: { type: 'string', required: true, description: '要改的阶段 id' },
      targetId: {
        type: 'string',
        description: '依赖的目标阶段 id（add / remove 时必填；set 时给全部，逗号分隔）',
      },
      mode: {
        type: 'string',
        description: 'add / remove / set，默认 add',
      },
    },
    ...textOut(async (args, exec) => {
      const mode = String(args.mode || 'add').trim()
      const sid = sidOf(exec)
      const plan = store.linkPhases({
        phaseId: args.phaseId,
        targetId: mode === 'set' && typeof args.targetId === 'string'
          ? String(args.targetId).split(/[,，\s]+/).filter(Boolean)
          : args.targetId,
        mode,
        sessionId: sid,
      })
      const ph = plan.phases.find((x) => x.id === args.phaseId)
      const deps = ph?.dependsOn ?? []
      const line = deps.length > 0
        ? `${args.phaseId} 现在依赖：${deps.join(', ')}`
        : `${args.phaseId} 现在不依赖任何阶段`
      return `改好了。${line}\n\n` + show(exec)
    }),
  })

  const addTask = defineTool({
    name: 'plan_task',
    description:
      '在一个阶段下加任务。任务是可以一次做完的具体活；做完它这个阶段就往前一步。',
    parameters: {
      phaseId: { type: 'string', required: true, description: '阶段 id，比如 p1（看 plan_view 的输出）' },
      name: { type: 'string', required: true, description: '任务名' },
    },
    ...textOut(async (args, exec) => {
      const { id } = store.addTask(args.phaseId, args.name, sidOf(exec))
      const sync = syncTodos(exec, store.read(sidOf(exec)))
      return `在 ${args.phaseId} 下加了任务 ${id}「${String(args.name).trim()}」\n\n` + show(exec) + syncNote(sync)
    }),
  })

  const addTodo = defineTool({
    name: 'plan_todo',
    description:
      '在任务下加待办。待办是最小勾选项，只有"做了/没做"两态，没有中间态。' +
      '一个任务最多加几条就够——待办太长说明该拆成两个任务了。',
    parameters: {
      phaseId: { type: 'string', required: true, description: '阶段 id' },
      taskId: { type: 'string', required: true, description: '任务 id' },
      text: { type: 'string', required: true, description: '待办内容，一句话' },
    },
    ...textOut(async (args, exec) => {
      const { id } = store.addTodo(args.phaseId, args.taskId, args.text, sidOf(exec))
      const sync = syncTodos(exec, store.read(sidOf(exec)))
      return `加了待办 ${id}「${String(args.text).trim()}」\n\n` + show(exec) + syncNote(sync)
    }),
  })

  const setStatus = defineTool({
    name: 'plan_status',
    description:
      '改状态。可以是阶段 / 任务 / 待办任一层。' +
      `状态只有四个值：${STATUSES.join(' / ')}。待办只有勾上/没勾。` +
      '阶段标 done 会把它下面的任务和待办一并收尾——标之前确认真的都做完了。',
    parameters: {
      phaseId: { type: 'string', required: true, description: '阶段 id' },
      taskId: { type: 'string', description: '任务 id（不给就是改阶段本身）' },
      todoId: { type: 'string', description: '待办 id（给了 taskId 才能给这个）' },
      status: { type: 'string', description: `阶段或任务用：${STATUSES.join(' / ')}` },
      checked: { type: 'boolean', description: '待办用：true 勾上 / false 取消' },
    },
    ...textOut(async (args, exec) => {
      const plan = store.setStatus({
        phaseId: args.phaseId,
        taskId: args.taskId,
        todoId: args.todoId,
        status: args.status,
        checked: args.checked,
        sessionId: sidOf(exec),
      })
      const where = args.todoId ? `待办 ${args.todoId}` : args.taskId ? `任务 ${args.taskId}` : `阶段 ${args.phaseId}`
      const what = args.todoId ? (args.checked ? '勾上了' : '取消勾选了') : `状态改成 ${args.status}`
      const sync = syncTodos(exec, plan)
      return `${where} ${what}\n\n` + renderTree(toTree(plan)) + syncNote(sync)
    }),
  })

  return [view, setGoal, addPhase, addTask, addTodo, setStatus, linkPhases]
    .map((t) => guarded(t, t.name))
}
