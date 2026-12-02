// dsh-bridge.js —— 把 plan 的目标与待办映射到 DSH 自己的 goal 与 todo。
//
// 为什么要有这层（2026-12-02 ta 的要求）：
// plan 是我自己的计划文件，DSH 的 goal/todo 是宿主原生的会话级数据。
// 两边各记一份会漂移：我在 plan 里说做完了，DSH 的任务面板还挂着，
// 或者反过来。ta 要的是「同一个东西，两处都能看到」。
//
// 映射原则（三条，都有具体理由）：
//   1. plan 是唯一的真相来源。DSH 那边只做投影，不回写。
//      理由：plan 有阶段/依赖/度量，DSH 的 goal 只有一个 objective，
//      它装不下这些。让它当真相源会丢数据。
//   2. 映射失败不能影响 plan 本身的写入。DSH 的 API 是外部服务，
//      它挂了不该让 plan_goal 失败。
//      ——但也不能静默：失败要记下来，返回文本里说一句。
//   3. 只在数据真的变了的时候同步，避免每次 plan_view 都往会话里塞事件。

/**
 * 把 plan 的阶段/任务/待办摊平成 DSH todo 需要的形状。
 * DSH 的 todo 项是 { content, status }，status 是 'pending' | 'in_progress' | 'completed'。
 *
 * 映射规则：
 *   阶段 → 一条 completed 项（做完的） / in_progress（在做的） / pending
 *   任务 → 缩进一级的项，内容前加阶段名做前缀
 *   待办 → 不再缩进（DSH 的 todo 是平铺列表，没有层级）
 *
 * 为什么把阶段名放进 content：DSH 的 todo 是平铺的，
 * 不写来源就分不清「这条属于哪个阶段」，清单会变成一堆散句。
 */
export function toDshTodos(plan) {
  const out = []
  const statusMap = {
    done: 'completed',
    blocked: 'in_progress',   // DSH 没有 blocked，卡住的按「还在弄」算，不假装完成
    in_progress: 'in_progress',
    pending: 'pending',
  }
  for (const ph of plan?.phases ?? []) {
    if (!ph?.id) continue
    const name = String(ph.name ?? '').trim()
    if (!name) continue
    const tasks = Array.isArray(ph.tasks) ? ph.tasks : []
    const todos = tasks.reduce((n, t) => n + (Array.isArray(t?.todos) ? t.todos.length : 0), 0)

    if (todos === 0 && tasks.length === 0) {
      // 没有明细的阶段：就一条，状态按它自己的
      out.push({
        content: name,
        status: statusMap[ph.status] ?? 'pending',
      })
      continue
    }

    // 有明细：阶段 + 明细一起进去，阶段那条按「全部做完没有」判定
    const allDone = tasks.length > 0 && tasks.every((t) => {
      const ds = Array.isArray(t?.todos) ? t.todos : []
      if (ds.length === 0) return t.status === 'done'
      return ds.every((d) => d.done)
    })
    out.push({
      content: name,
      status: allDone ? 'completed' : (statusMap[ph.status] ?? 'pending'),
    })

    for (const t of tasks) {
      const tname = String(t?.name ?? '').trim()
      if (!tname) continue
      const ds = Array.isArray(t?.todos) ? t.todos : []
      if (ds.length === 0) {
        out.push({ content: name + ' / ' + tname, status: statusMap[t.status] ?? 'pending' })
        continue
      }
      for (const d of ds) {
        const text = String(d?.text ?? '').trim()
        if (!text) continue
        out.push({
          content: name + ' / ' + tname + ' / ' + text,
          status: d.done ? 'completed' : 'pending',
        })
      }
    }
  }
  return out
}

/**
 * goal 的映射规则。
 *
 * 重要限制（2026-12-02 查源码确认）：
 *   ctx.goals.create / edit / complete 都先过 requireDirectHuman——
 *   必须是「人类直接输入的回合」，否则直接 reject。
 *   所以我不能在 plan_goal 里替 ta 建 goal。硬做只会拿到一个异常。
 *
 * 因此映射是**单向只读**的：plan 这边读 DSH 当前的 goal，
 * 把它的 state 反映到 plan 的视图里（比如「宿主那边这个目标已经完成了」），
 * 而不是反过来写。
 *
 * 那 plan 的目标怎么「映射到 DSH」？
 *   靠 todo。todo 没有人类回合的限制（它是 session.append），
 *   阶段/任务/待办会出现在 DSH 的任务清单里。
 *   goal 那一条写在 plan 的 goal 字段，DSH 侧由 ta 自己用 /goal 建立。
 *   我把这个边界说清楚，不做假装能做到的事。
 *
 * 返回 plan 该知道的宿主状态：
 *   linked      宿主有没有一个对应这个 plan 的 goal
 *   hostPhase   宿主那边它是 active / paused / completed
 *   drift       两边说的目标文字不一致
 */
export function readHostGoalState(plan, currentDshGoal) {
  const objective = String(plan?.goal ?? '').trim()
  if (!currentDshGoal) {
    return { linked: false, hostPhase: null, drift: false, hostObjective: '' }
  }
  const hostObjective = String(currentDshGoal.objective ?? '').trim()
  return {
    linked: true,
    hostPhase: currentDshGoal.phase ?? null,
    hostObjective,
    // 两边文字不一样就是漂移，界面上该提示「宿主那个目标不是这个」
    drift: objective !== '' && hostObjective !== '' && objective !== hostObjective,
  }
}
