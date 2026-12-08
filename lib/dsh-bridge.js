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
 *   阶段 → 一条，状态看它自己（有明细时看是不是全做完了）
 *   任务 → 缩进一级的项，内容前加阶段名做前缀
 *   待办 → 不再缩进（DSH 的 todo 是平铺列表，没有层级）
 *
 * 为什么把阶段名放进 content：DSH 的 todo 是平铺的，
 * 不写来源就分不清「这条属于哪个阶段」，清单会变成一堆散句。
 *
 * ── 2026-12-07 修两个实测出来的 bug ──
 *
 * bug 1：两个阶段同名时整批被拒。
 *   原生 todo 校验 `duplicate content`，而两个阶段都叫「修 bug」很正常。
 *   之前拼出来的 content 是 `修 bug` 和 `修 bug`，宿主直接抛错，
 *   syncTodos 把异常 catch 掉只返回 ok:false——
 *   计划本身写进去了，只有原生待办静默没更新。
 *   现在同名时补上序号：`修 bug (1)` / `修 bug (2)`。
 *   判据：任意 plan 的映射结果里，content 必须两两不同。
 *
 * bug 2：任务级的 in_progress 丢了。
 *   之前只处理阶段和待办两层，任务层整层跳过。
 *   一个正在做的任务，映射出来是 pending。
 *   现在任务有自己的行（有明细时它当分组标题，没明细时它自己就是一条），
 *   状态取任务自己的。
 *
 * 还有一个刻意的选择：待办的状态只认 done，不认 in_progress。
 * 待办是最小勾选项，只有勾上/没勾两态——这是 plan 的设计，
 * 硬给它编一个 in_progress 会让两边对不上。
 */
export function toDshTodos(plan) {
  const out = []
  const statusMap = {
    done: 'completed',
    blocked: 'in_progress',   // DSH 没有 blocked，卡住的按「还在弄」算，不假装完成
    in_progress: 'in_progress',
    pending: 'pending',
  }
  // content 去重：宿主拒绝重复内容，而重名在真实计划里很常见。
  // 用「已出现次数」加序号，第一次出现保持原名（不打扰正常情况）。
  const seen = new Map()
  const unique = (raw) => {
    const base = String(raw ?? '').trim()
    if (!base) return ''
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n === 0 ? base : base + ' (' + (n + 1) + ')'
  }

  for (const ph of plan?.phases ?? []) {
    if (!ph || typeof ph !== 'object' || !ph.id) continue
    const name = String(ph.name ?? '').trim()
    if (!name) continue
    const tasks = Array.isArray(ph.tasks) ? ph.tasks : []
    const todoCount = tasks.reduce((n, t) => n + (Array.isArray(t?.todos) ? t.todos.length : 0), 0)

    if (todoCount === 0 && tasks.length === 0) {
      // 没有明细的阶段：就一条，状态按它自己的
      out.push({
        content: unique(name),
        status: statusMap[ph.status] ?? 'pending',
      })
      continue
    }

    // 有明细：阶段那条按「全部做完没有」判定。
    // 防御 null/非对象：plan 文件是可以手改的，写进一个 null 不该让整条链路崩。
    const allDone = tasks.length > 0 && tasks.every((t) => {
      if (!t || typeof t !== 'object') return true   // 坏数据当作"没有内容"，不算未完成
      const ds = Array.isArray(t.todos) ? t.todos : []
      if (ds.length === 0) return t.status === 'done'
      return ds.every((d) => d && d.done)
    })
    //
    // 这里**不看阶段自己的 status**。理由：阶段标了 done、但下面还有没勾的待办，
    // 那是状态和明细打架。明细才是证据，标签不是。
    // 之前的写法是 `allDone ? 'completed' : statusMap[ph.status]`——
    // 后半段又回去信标签，于是出现「阶段 completed / 它的待办 pending」这种自相矛盾的清单。
    //
    // 但「卡住」要保住：阶段自己标 blocked 时，即使没全做完也要显示 in_progress
    // （DSH 没有 blocked），不能因为保守就把它降级成 pending——
    // 那等于把「这条路走不通」这件事藏起来。
    // 有明细的阶段是**目录**，不是一条工作。
    //
    // 所以它只表达「这组做完没有」：全做完 → completed，否则 → pending。
    // 不给 in_progress —— 否则「阶段 / 任务 / 待办」三条同时 in_progress，
    // 一条工作被数了三次，清单被同一个「正在做」占满。
    // 真正在做的信号由最底层的待办和「没有明细的任务」表达，那才是可执行的那一层。
    out.push({
      content: unique(name),
      status: allDone ? 'completed' : 'pending',
    })

    for (const t of tasks) {
      if (!t || typeof t !== 'object') continue
      const tname = String(t.name ?? '').trim()
      if (!tname) continue
      const ds = Array.isArray(t?.todos) ? t.todos : []
      const prefix = name + ' / ' + tname

      if (ds.length === 0) {
        // 没有待办的任务：它自己就是一条，状态取任务的
        out.push({
          content: unique(prefix),
          status: statusMap[t.status] ?? 'pending',
        })
        continue
      }

      // 有待办的任务：任务自己也要出现一条，否则「任务正在进行中」
      // 这件事在宿主侧看不出来（bug 2）。
      //
      // 但它只是**分组标题**，不是一条可执行的任务，所以状态要保守：
      //   全部待办都勾了 → completed
      //   否则            → pending
      // 为什么不给 in_progress：那会让「阶段 + 任务 + 它下面某条待办」
      // 三条同时 in_progress，清单被同一个「正在做」占满，
      // 而且任务的状态和它待办的状态会自相矛盾
      // （任务 completed 但待办 pending——那是撒谎）。
      // 真正的 in_progress 只由**没有明细的任务**和**阶段**来表达。
      // 同样当目录：只表达「这组待办勾完没有」，不占 in_progress。
      const taskDone = ds.every((d) => d.done)
      out.push({
        content: unique(prefix),
        status: taskDone ? 'completed' : 'pending',
      })
      // 待办是**最底层可执行的那一层**，所以它才有资格报 in_progress。
      //
      // 规则：勾了 → completed；没勾但所属任务/阶段正在进行中 → in_progress；
      // 其余 → pending。
      // 这样「正在做」这件事只出现在真正能做的那一条上，
      // 不会出现「阶段、任务、待办三条一起说 in_progress」的重复计数。
      const workActive = t.status === 'in_progress' || ph.status === 'in_progress'
      for (const d of ds) {
        if (!d || typeof d !== 'object') continue
        const text = String(d.text ?? '').trim()
        if (!text) continue
        out.push({
          content: unique(prefix + ' / ' + text),
          status: d.done ? 'completed' : (workActive ? 'in_progress' : 'pending'),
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

/**
 * 从会话事件里读出原生 todo 的当前状态（2026-12-08 加）。
 *
 * 为什么读事件而不是读 projection：projection 是宿主的内部注册表，
 * 没有公开的读法。而 `todo/write` 事件是 append 进去的，能直接翻。
 * 取最后一次就是当前值（原生 todo 是整体替换，last-write-wins）。
 *
 * 为什么要读它：三套任务系统各说各话——plan 面板显示 29 条，
 * 原生 todo 可能因为「每轮开头清空」已经空了。用户看到两个地方
 * 显示不同数量，会以为其中一个坏了。让 plan_view 把两边的数一起报出来，
 * 差异就变成可见的事实，而不是隐形的困惑。
 *
 * @param {object} session agent.session
 * @returns {{count:number, items:Array, at:number|null}|null} 读不到返回 null
 */
export function readHostTodos(session) {
  try {
    if (!session || typeof session.snapshotEvents !== 'function') return null
    const events = session.snapshotEvents()
    if (!Array.isArray(events)) return null
    // 从后往前找最后一次 todo/write
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]
      if (ev && ev.type === 'todo/write' && ev.data && Array.isArray(ev.data.todos)) {
        const items = ev.data.todos
        return {
          count: items.length,
          items: items.map((t) => ({ content: String(t?.content ?? ''), status: String(t?.status ?? '') })),
          at: typeof ev.seq === 'number' ? ev.seq : (typeof ev.at === 'number' ? ev.at : null),
        }
      }
    }
    // 一条都没有：不是"读不到"，是"确实没有"。这两个要分开。
    return { count: 0, items: [], at: null }
  } catch {
    return null
  }
}

/**
 * 读原生 goal 的当前状态。
 *
 * 和 readHostGoalState 的区别：那个是拿 plan 的 goal 去比对，
 * 这个只负责把宿主那边的原始状态取出来。
 *
 * @param {object} ctx 插件 ctx（要 ctx.goals 和 agent）
 * @param {object} agent 当前 agent
 * @returns {{id:string, objective:string, phase:string, rounds:number, maxRounds:number}|null}
 */
export function readNativeGoal(ctx, agent) {
  try {
    const goals = ctx && ctx.get ? ctx.get('goals') : null
    if (!goals || typeof goals.get !== 'function') return null
    const g = goals.get(agent)
    if (!g) return null
    return {
      id: String(g.id ?? ''),
      objective: String(g.objective ?? ''),
      phase: String(g.phase ?? ''),
      rounds: Number(g.roundsStarted ?? 0),
      maxRounds: Number(g.maxGoalRounds ?? 0),
    }
  } catch {
    return null
  }
}

/**
 * 把三套任务系统的状态拼成一段给人看的说明。
 *
 * 这是「合并」的可行形态：不合并数据，但让它们在同一个视图里互相交代。
 * 用户看到的是「plan 有多少、原生待办有多少、goal 在什么阶段」，
 * 差异一目了然，不用自己猜为什么两个地方数字不一样。
 *
 * @returns {string} 空字符串表示三套都读不到（那就什么都不说）
 */
export function describeSystems(plan, hostTodos, nativeGoal) {
  const lines = []
  // phases 可能是任何东西（plan 文件能手改），先归一成数组再算。
  const phases = Array.isArray(plan?.phases) ? plan.phases : []
  const planTodos = phases.reduce((n, ph) => {
    if (!ph || typeof ph !== 'object') return n
    const tasks = Array.isArray(ph.tasks) ? ph.tasks : []
    return n + tasks.reduce((m, t) => m + (Array.isArray(t?.todos) ? t.todos.length : 0), 0)
  }, 0)
  const planPhases = phases.length

  if (planPhases > 0 || planTodos > 0) {
    lines.push(`- plan：${planPhases} 个阶段 / ${planTodos} 条待办（跨会话持久）`)
  }

  if (hostTodos === null) {
    lines.push('- 原生待办：读不到（没有 session）')
  } else if (hostTodos.count === 0) {
    lines.push('- 原生待办：空（它每轮开头会自动清空，这是设计如此）')
  } else {
    lines.push(`- 原生待办：${hostTodos.count} 条（本轮临时清单）`)
  }

  if (nativeGoal) {
    const r = nativeGoal.maxRounds > 0 ? `${nativeGoal.rounds}/${nativeGoal.maxRounds}` : String(nativeGoal.rounds)
    lines.push(`- goal：${nativeGoal.phase}，第 ${r} 轮（自动续跑）`)
    // 目标文字不一致要说出来，这是真的漂移
    const planGoal = String(plan?.goal ?? '').trim()
    if (planGoal && nativeGoal.objective && planGoal !== nativeGoal.objective) {
      lines.push('  ⚠ plan 的目标和 goal 的目标不是同一句话')
    }
  }

  if (lines.length === 0) return ''
  return '\n\n── 三套任务系统的当前状态 ──\n' + lines.join('\n') +
    '\n（一轮几步用原生 todo，自动跑完用 goal，项目进度用 plan。别混着用。）'
}
