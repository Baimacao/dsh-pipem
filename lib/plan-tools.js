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
export function planTools(store) {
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
  const subagentGuard = (exec, toolName) => {
    try {
      if (exec && exec.agent && isSubagent(exec.agent)) {
        return `plan 工具只属于主智能体，子智能体不能改计划。` +
          `（${toolName} 未执行）你有自己的任务描述，按那个做就行。`
      }
    } catch { /* 判身份失败就放行，不因守卫把工具锁死 */ }
    return null
  }
  const show = (exec) => renderTree(toTree(store.read(sidOf(exec))))

  const view = defineTool({
    name: 'plan_view',
    description:
      '看当前任务计划：目标、阶段（十个质点位置）、每个阶段下的任务和待办、以及完成率。' +
      '动手前先看这个，别凭记忆以为做到哪了。',
    parameters: {},
    ...textOut(async (args, exec) => show(exec)),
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
      return '目标已设为：「' + String(args.goal).trim() + '」\n\n' + show(exec)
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
    },
    ...textOut(async (args, exec) => {
      const { id } = store.addPhase(args.name, sidOf(exec))
      return `加了阶段 ${id}「${String(args.name).trim()}」\n\n` + show(exec)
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
      return `在 ${args.phaseId} 下加了任务 ${id}「${String(args.name).trim()}」\n\n` + show(exec)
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
      return `加了待办 ${id}「${String(args.text).trim()}」\n\n` + show(exec)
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
      return `${where} ${what}\n\n` + renderTree(toTree(plan))
    }),
  })

  return [view, setGoal, addPhase, addTask, addTodo, setStatus]
    .map((t) => guarded(t, t.name))
}
