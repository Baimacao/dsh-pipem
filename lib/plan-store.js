// plan-store.js —— 任务计划的数据层：目标 / 阶段 / 任务 / 待办四层。
//
// 设计写在 docs/PLAN-DESIGN.md，这里只说实现上的取舍。
//
// 三条硬规矩（都来自上游踩过的坑，见 DESIGN 第七节）：
//   1. status 只有四个值，封闭集合。加第五个 = 所有判断分支都要跟着改。
//   2. 完成率永远现算，不存字段。存了迟早和明细对不上。
//   3. 读写都不留半更新状态：先在内存里组装完，再一次性写盘。

import fs from 'node:fs'
import path from 'node:path'

/** 状态封闭集合。顺序有意义：pending < in_progress < blocked < done 不是严格递增，
 *  但分档时按「未开始 / 在做 / 卡住 / 做完」理解即可。 */
export const STATUSES = ['pending', 'in_progress', 'blocked', 'done']

/** 阶段最多几个质点。超过就并到最后一个。 */
export const MAX_SEALS = 10

/**
 * 输入上限（2026-12-02 审计加）。
 *
 * 为什么必须有：实测过没有上限时的样子——
 *   10 万字符的目标原样落盘，文件 100KB；
 *   再加 5 万字符的阶段名，150KB；
 *   循环加 301 个阶段，全部照收。
 * 计划是给人看的，不是数据仓库。一个人不会写 10 万字的阶段名，
 * 那多半是程序写错了或者上下文串了。这时候该拒绝，不是照存。
 *
 * 判据：超限必须抛出说明白的错误，不能静默截断——
 * 静默截断会让人以为写进去了。
 */
export const LIMITS = {
  goal: 500,        // 一句话目标，500 字足够
  phaseName: 120,   // 阶段名
  taskName: 120,    // 任务名
  todoText: 300,    // 待办
  phases: 60,       // 阶段数（10 个质点 + 溢出，60 已经很宽）
  tasksPerPhase: 40,
  todosPerTask: 30,
}

/** 按上限校验一段文字。超了就抛，不截断。 */
export function checkText(value, max, label) {
  const t = String(value ?? '')
  if (t.length > max) {
    throw new Error(`${label}太长了（${t.length} 字，上限 ${max}）。计划是给人看的，请说短一点。`)
  }
  return t
}

/** 十个质点，从下往上。第一个位置 = 第一个阶段。 */
export const SEALS = [
  { he: 'Malkuth', zh: '王国' },
  { he: 'Yesod', zh: '基础' },
  { he: 'Hod', zh: '荣耀' },
  { he: 'Netzach', zh: '胜利' },
  { he: 'Tiferet', zh: '美丽' },
  { he: 'Gevurah', zh: '严厉' },
  { he: 'Chesed', zh: '慈悲' },
  { he: 'Binah', zh: '理解' },
  { he: 'Chokhmah', zh: '智慧' },
  { he: 'Kether', zh: '王冠' },
]

/** 空计划的形状。 */
export function emptyPlan() {
  return { goal: '', phases: [], updatedAt: new Date().toISOString() }
}

/** 生成一个父节点内唯一的 id。只看已有节点，不维护全局计数器（那是第二个状态源）。 */
export function nextId(list, prefix) {
  const used = new Set((list ?? []).map((x) => String(x?.id ?? '')))
  for (let i = 1; i <= used.size + 1; i++) {
    const id = prefix + i
    if (!used.has(id)) return id
  }
  return prefix + (used.size + 1)
}

function checkStatus(s, where) {
  if (!STATUSES.includes(s)) {
    throw new Error(`${where} 的 status 只能是 ${STATUSES.join(' / ')}，收到「${s}」`)
  }
  return s
}

/**
 * 现算统计。不读任何缓存字段。
 * @returns {{total:number, done:number, blocked:number, inProgress:number, pending:number, ratio:number}}
 */
export function statsOf(node) {
  const out = { total: 0, done: 0, blocked: 0, inProgress: 0, pending: 0, ratio: 0 }
  const walkTodos = (task) => {
    const todos = Array.isArray(task?.todos) ? task.todos : []
    // 一个任务如果没写待办，就按它自己的 status 算一件
    if (todos.length === 0) {
      out.total += 1
      if (task.status === 'done') out.done += 1
      else if (task.status === 'blocked') out.blocked += 1
      else if (task.status === 'in_progress') out.inProgress += 1
      else out.pending += 1
      return
    }
    for (const d of todos) {
      out.total += 1
      if (d.done) out.done += 1
      else if (d.blocked) out.blocked += 1
      else out.pending += 1
    }
  }
  for (const ph of node?.phases ?? []) {
    for (const t of ph?.tasks ?? []) walkTodos(t)
  }
  // 阶段本身也可能被标 blocked，那个不计入件数，只影响阶段颜色
  out.ratio = out.total === 0 ? 0 : out.done / out.total
  return out
}

/**
 * 四项度量（2026-12-02 加）。
 *
 * ta 的要求：节点上要显示完成度、完成可信度、实现难度、耦合关系。
 * 他明确选了「从现有数据推算」——不新增要我手填的字段。
 * 这个选择是对的：手填的分数会过期、会骗人，推算的至少和明细一致。
 *
 * 每项都给出「怎么算的」和「数据不足时是什么」，
 * 因为一个没法解释来历的数字，看起来再专业也是装饰。
 */

/**
 * 完成度。和 statsOf().ratio 同一个来源，这里只是给树图用的紧凑版。
 * 数据不足（total=0）→ 0，并且 completenessKnown=false，
 * 让 UI 能区分「真 0%」和「没数据」。
 */
export function completionOf(phase) {
  const st = phaseStats(phase)
  if (st.total === 0) return { value: 0, known: false, done: 0, total: 0 }
  return { value: st.done / st.total, known: true, done: st.done, total: st.total }
}

/**
 * 完成可信度（0-1）。回答的是「这个完成度有多可信」。
 *
 * 三项扣分，每一项都有明确理由：
 *   1. 空阶段标 done：没有任何可验收的明细，却说做完了 → 最不可信
 *   2. 有 blocked：卡住的东西通常意味着「标完成的部分可能建立在不牢的基础上」
 *   3. 没有待办只有任务：任务状态是人手工标的，没有勾选项做证据
 * 外加：明细越多越可信（4 个待办比 1 个待办可靠）。
 *
 * 判据：一个 total=0 却标 done 的阶段，可信度必须明显低于
 * 一个有 5 条待办且全勾完的阶段。这一条会写成测试。
 */
export function confidenceOf(phase) {
  const st = phaseStats(phase)
  const reasons = []
  let score = 1

  if (st.total === 0) {
    // 没有明细：如果还标了 done，那是纯声称
    if (phase?.status === 'done') {
      reasons.push('标为完成但没有任何待办可验收')
      score = 0.2
    } else {
      reasons.push('没有待办，无法判断')
      score = 0.35
    }
    return { value: score, reasons, known: false }
  }

  if (st.blocked > 0) {
    // 扣分按「卡住占比」而不是绝对条数（2026-12-02 调）：
    // 原来 1 项卡住只扣 0.12，实测一个 3 条明细卡 1 条的阶段还有 88% 可信度——
    // 那不对。卡住的东西意味着这条路走不通，它的「已完成」很可能是死路。
    // 现在按占比扣，最少扣 0.3：只要有一项卡住，可信度就不该高于 70%。
    const ratio = st.blocked / st.total
    const penalty = Math.max(0.3, Math.min(0.6, ratio * 0.8))
    score -= penalty
    reasons.push(`${st.blocked}/${st.total} 项卡住，已完成的部分可能站不稳`)
  }

  // 明细太少：样本量不足
  if (st.total === 1) {
    score -= 0.15
    reasons.push('只有 1 条明细，样本太少')
  } else if (st.total === 2) {
    score -= 0.06
  }

  // 全勾完但一条验证记录都没有：这是「声称完成」的典型形态
  if (st.done === st.total && st.total >= 2) {
    // 全完成本身不扣分（那是好事），但提醒「可信度来自明细数量」
    if (st.total <= 2) {
      score -= 0.05
      reasons.push('全部完成但明细只有 ' + st.total + ' 条')
    }
  }

  score = Math.max(0.05, Math.min(1, score))
  if (reasons.length === 0) reasons.push('明细充足，未见异常')
  return { value: score, reasons, known: true }
}

/**
 * 实现难度（0-1，越高越难）。回答的是「这一步有多重」。
 *
 * 从结构推算，不从主观判断：
 *   明细数量（活多不多）+ 卡住的项（已经碰壁说明有硬骨头）
 *   + 是否被别的阶段依赖（下游多 = 影响面大 = 更重）
 * 为什么不用「我估计这一步难」：那是我拍脑袋，改天想法变了数字就变了。
 * 结构数据不会。
 */
export function difficultyOf(phase, plan) {
  const st = phaseStats(phase)
  const reasons = []
  let score = 0

  // 明细数量：每 4 条算 0.2，封顶 0.6
  const volume = Math.min(0.6, (st.total / 4) * 0.2)
  if (st.total > 0) {
    score += volume
    reasons.push(st.total + ' 条明细')
  }

  // 卡住：每项 +0.15，封顶 0.4
  if (st.blocked > 0) {
    score += Math.min(0.4, st.blocked * 0.15)
    reasons.push(st.blocked + ' 项已碰壁')
  }

  // 被依赖：每有一个下游 +0.1，封顶 0.3
  const downstream = countDependents(phase?.id, plan)
  if (downstream > 0) {
    score += Math.min(0.3, downstream * 0.1)
    reasons.push(downstream + ' 个阶段依赖它')
  }

  score = Math.max(0, Math.min(1, score))
  if (reasons.length === 0) reasons.push('没有明细')
  return { value: score, reasons, known: st.total > 0 }
}

/** 有多少阶段声明依赖 phaseId。 */
export function countDependents(phaseId, plan) {
  if (!phaseId) return 0
  let n = 0
  for (const ph of plan?.phases ?? []) {
    if (ph?.id === phaseId) continue
    if (Array.isArray(ph?.dependsOn) && ph.dependsOn.includes(phaseId)) n++
  }
  return n
}

/**
 * 一个阶段的全部度量，打包给树图用。
 * 一次算完，避免 UI 那边各算各的算出不一致。
 */
export function metricsOf(phase, plan) {
  const completion = completionOf(phase)
  const confidence = confidenceOf(phase)
  const difficulty = difficultyOf(phase, plan)
  const st = phaseStats(phase)
  return {
    completion,
    confidence,
    difficulty,
    // 耦合数：出边的（依赖谁）+ 入边的（谁依赖它）
    coupling: {
      dependsOn: Array.isArray(phase?.dependsOn) ? phase.dependsOn.slice() : [],
      dependents: (plan?.phases ?? [])
        .filter((x) => Array.isArray(x?.dependsOn) && x.dependsOn.includes(phase?.id))
        .map((x) => x.id),
    },
    counts: { done: st.done, total: st.total, blocked: st.blocked, pending: st.pending },
  }
}

/**
 * 整理依赖列表（2026-12-02 加）。
 *
 * 三条都要做，每条都有具体后果：
 *   1. 去掉自己 → 自环会让树图画出一条指向自己的线，而且难度计算里
 *      「被依赖」会把自己算进去
 *   2. 去掉不存在的 id → 否则树会画出通向虚空的线
 *   3. 去重 → 同一个依赖写两次，连线画两次，视觉上以为是两条
 * 环检测单独做（见 wouldCycle）：它需要看整条链，不是单点判断。
 */
export function normalizeDeps(input, plan, selfId) {
  if (input === undefined || input === null) return []
  const arr = Array.isArray(input) ? input : [input]
  const ids = new Set((plan?.phases ?? []).map((p) => p?.id).filter(Boolean))
  const out = []
  for (const raw of arr) {
    const id = String(raw ?? '').trim()
    if (!id || id === selfId) continue          // 自环直接丢
    if (!ids.has(id)) continue                   // 幽灵依赖直接丢
    if (out.includes(id)) continue               // 去重
    out.push(id)
  }
  // 加完再看会不会成环，成了就整个拒绝（不是悄悄丢掉那一条）
  for (const id of out) {
    if (wouldCycle(plan, selfId, id)) {
      throw new Error(
        `加不成：${selfId} 依赖 ${id} 会形成环（${id} 已经直接或间接依赖 ${selfId}）。` +
        '耦合必须是单向的，不然树画不出来也推不出进度。'
      )
    }
  }
  return out
}

/**
 * 判断「from 依赖 to」会不会成环。
 * 做法：从 to 出发顺着 dependsOn 往上走，如果能走到 from，就成了环。
 * 用 visited 防死循环——脏数据里可能已经有环了。
 */
export function wouldCycle(plan, from, to) {
  if (!from || !to) return false
  if (from === to) return true
  const byId = new Map((plan?.phases ?? []).map((p) => [p?.id, p]))
  const seen = new Set()
  const stack = [to]
  while (stack.length > 0) {
    const cur = stack.pop()
    if (cur === from) return true
    if (seen.has(cur)) continue
    seen.add(cur)
    const node = byId.get(cur)
    for (const next of node?.dependsOn ?? []) stack.push(next)
  }
  return false
}

/** 一个阶段的完成率（按它自己的任务和待办算）。 */
export function phaseStats(phase) {
  const fake = { phases: [phase] }
  return statsOf(fake)
}

/** 由子节点反推父节点状态：全 done → done；有 blocked → blocked；有动过的 → in_progress。 */
export function derivedStatus(node) {
  const s = statsOf({ phases: [node] })
  // 没有条目时沿用 node.status，但只沿用合法的值。
  // 为什么不是直接返回 'pending'（第一版这么改，会回归）：
  // 空阶段可以是「这一步不用做」——setStatus 显式标了 done，那是用户的决定，
  // 立刻把它打回 pending 等于吞掉这个决定。
  // 所以要防的只是「非法值一路活到下游」，办法是白名单，不是砍掉这个分支。
  // 判据：沿用之前先问这个值合不合法，合法才沿用。
  if (s.total === 0) {
    return STATUSES.includes(node?.status) ? node.status : 'pending'
  }
  if (s.done === s.total) return 'done'
  if (s.blocked > 0) return 'blocked'
  if (s.done > 0 || s.inProgress > 0) return 'in_progress'
  return 'pending'
}

export class PlanStore {
  /** @param {string} heartDir `<DSH_HOME>/heart` */
  constructor(heartDir) {
    this.dir = heartDir
    // 按会话分文件（2026-12-02）：
    //   以前只有一个 plan.json，所有会话共用一份，谁后写谁覆盖——
    //   左侧栏要「全 DSH 总览」就必然踩到这个。
    //   现在一个会话一个文件：<heart>/plans/<safeId>.json
    //   目录而不是文件，因为总览要一次列出所有会话的计划。
    this.dirPlans = path.join(heartDir, 'plans')
    // 老文件：迁移来源，也是「还没有会话信息时」的兜底
    this.fileLegacy = path.join(heartDir, 'plan.json')
    // 内存缓存：key 是文件路径，不是单个 plan——多会话各自有缓存
    this._cache = new Map()
    this._cacheMtime = new Map()
    // 写锁：按文件路径排队（2026-12-02 审计加）。
    // 为什么需要：read-modify-write 之间没有互斥时，
    // 两次改动交错会丢一次——实测过，A 改的和 B 改的都读到同一份，
    // 然后 B 写下去，A 的改动静默消失，谁都不知道。
    // 这是 Node 单线程也躲不掉的，因为「读」到「写」中间有 await 机会。
    this._locks = new Map()
  }

  /**
   * 拿某个会话文件的锁，跑完 fn 再放。
   * 用 promise 链做排队：后来的挂在前面那条链的尾巴上。
   * 判据：同一会话并发调用 N 次，N 次改动必须全部落地，一次都不丢。
   */
  async withLock(sessionId, fn) {
    const key = this.fileOf(sessionId)
    const prev = this._locks.get(key) || Promise.resolve()
    let release
    const held = new Promise((r) => { release = r })
    const tail = prev.then(() => held)
    this._locks.set(key, tail)
    try {
      await prev
      return await fn()
    } finally {
      release()
      // 链尾没人等了就把 key 删掉，免得 map 无限长
      if (this._locks.get(key) === tail) this._locks.delete(key)
    }
  }

  /**
   * 会话 id → 文件名。会话 id 里有 `-` 和字母数字，但为了绝对安全
   * （它可能来自 IM 通道、带斜杠或点），只保留 [A-Za-z0-9_-]。
   * 空 id 视为「没有会话」，落到 _default。
   * 判据：任何 id 经过这里都不会产生 `..` 或路径分隔符。
   */
  static safeId(sessionId) {
    const s = String(sessionId ?? '').trim()
    if (!s) return '_default'
    const cleaned = s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120)
    return cleaned || '_default'
  }

  /** 某个会话的计划文件路径。 */
  fileOf(sessionId) {
    return path.join(this.dirPlans, PlanStore.safeId(sessionId) + '.json')
  }

  ensure() {
    fs.mkdirSync(this.dirPlans, { recursive: true })
  }

  /**
   * 老版单文件迁移。只在目标文件还不存在时做一次，不覆盖任何现有计划。
   * 为什么不做成「每次启动跑一遍」：那样老文件删了之后重复迁移没有必要，
   * 而如果用户已经在新文件里写了自己的计划，反复迁移会把它盖掉。
   * 判据：目标已存在就完全不动。
   */
  migrateLegacy(targetSessionId) {
    try {
      if (!fs.existsSync(this.fileLegacy)) return false
      this.ensure()
      const dst = this.fileOf(targetSessionId)
      if (fs.existsSync(dst)) return false
      const raw = fs.readFileSync(this.fileLegacy, 'utf8')
      const obj = JSON.parse(raw)
      // 空计划不值得迁移，留着只会让总览里多一个空条目
      const hasContent = String(obj?.goal ?? '').trim() !== '' ||
        (Array.isArray(obj?.phases) && obj.phases.length > 0)
      if (!hasContent) return false
      fs.writeFileSync(dst, JSON.stringify(obj, null, 2) + '\n', 'utf8')
      return true
    } catch {
      // 迁移失败不能影响正常使用：老文件继续躺在那里，新会话照常能写
      return false
    }
  }

  /**
   * 读。文件不存在就是空计划——这不是错误，第一次用本来就没文件。
   * 文件坏了要抛，不能静默返回空：静默返回空会把用户已有的计划覆盖掉。
   */
  read(sessionId) {
    let file = this.fileOf(sessionId)
    if (sessionId === '_legacy' && !fs.existsSync(file)) file = this.fileLegacy
    if (!fs.existsSync(file)) {
      // 文件还不存在时也要走缓存：每次调 emptyPlan() 都会生成新的 updatedAt，
      // 于是同一个空计划连续读两次结果不相等——子智能体守卫测试就是这样偶发失败的
      // （2026-12-14 实测 5 次里挂 2 次：before 和 after 的 JSON 差在 updatedAt）。
      // 空计划只有一份，读到的应当始终是同一个值。
      if (this._cache.has(file) && this._cacheMtime.get(file) === 0) return this._cache.get(file)
      const blank = emptyPlan()
      this._cache.set(file, blank)
      this._cacheMtime.set(file, 0)
      return blank
    }
    const st = fs.statSync(file)
    // mtime 变了就重读，让「ta 在外部改了文件」能被看见
    if (this._cache.has(file) && st.mtimeMs === this._cacheMtime.get(file)) return this._cache.get(file)
    const raw = fs.readFileSync(file, 'utf8')
    let obj
    try {
      obj = JSON.parse(raw)
    } catch (e) {
      throw new Error(
        `${path.basename(file)} 不是合法 JSON（${e.message}）。没有覆盖它——请手工修好或删掉重建。`
      )
    }
    // 兼容：只给了 phases 没给 goal 也算能读
    const plan = {
      // 读的时候不能抛：手改的文件超过上限也要能打开，
      // 否则一个 10 万字的 goal 会让整份计划打不开。
      // 写入路径（setGoal）才该拒绝——那里是程序在写，该管住。
      // 读路径的职责是「尽量读出来」，所以这里截断而不是报错。
      goal: typeof obj?.goal === 'string'
        ? obj.goal.slice(0, LIMITS.goal)
        : '',
      phases: Array.isArray(obj?.phases) ? obj.phases : [],
      updatedAt: typeof obj?.updatedAt === 'string' ? obj.updatedAt : new Date(0).toISOString(),
    }
    // 把脏数据收拾干净再往下走。
    // 为什么必须在这里做（2026-12-01 暴力测试查出来的）：
    // 只要文件里有一个 null 阶段，`ph.status` 就读属性崩，整个计划打不开。
    // 而 ta 手改文件时漏一个字段是很正常的事——那种时候应该能打开、能看，
    // 坏的那条单独标记，不是整份作废。
    // 判据：任何单条数据坏掉，都不能让整份计划读不出来。
    plan.phases = plan.phases
      .filter((ph) => ph !== null && typeof ph === 'object')
      .map((ph) => {
        const tasks = Array.isArray(ph.tasks) ? ph.tasks : []
        return {
          id: typeof ph.id === 'string' && ph.id ? ph.id : '',
          name: typeof ph.name === 'string' ? ph.name : '',
          status: typeof ph.status === 'string' ? ph.status : '',
          // 依赖：手改坏的情况也要能读。这里不做环检测（读路径要宽容），
          // 只保证是字符串数组、去掉自己和重复。环由写入路径拦住。
          ...(Array.isArray(ph.dependsOn)
            ? {
                dependsOn: [...new Set(
                  ph.dependsOn
                    .filter((x) => typeof x === 'string' && x && x !== ph.id)
                )],
              }
            : {}),
          tasks: tasks
            .filter((t) => t !== null && typeof t === 'object')
            .map((t) => ({
              id: typeof t.id === 'string' && t.id ? t.id : '',
              name: typeof t.name === 'string' ? t.name : '',
              status: typeof t.status === 'string' ? t.status : '',
              todos: (Array.isArray(t.todos) ? t.todos : [])
                .filter((d) => d !== null && typeof d === 'object')
                .map((d) => ({
                  id: typeof d.id === 'string' && d.id ? d.id : '',
                  text: typeof d.text === 'string' ? d.text : '',
                  done: Boolean(d.done),
                  ...(d.blocked ? { blocked: true } : {}),
                })),
            })),
        }
      })
      // 没有 name 也没有 id 的阶段是纯垃圾，留着只会让图上一个空壳占位
      .filter((ph) => ph.name || ph.id)
    // 缺 id 的补一个，否则后续 setStatus 找不到它
    for (const ph of plan.phases) {
      if (!ph.id) ph.id = 'p' + (plan.phases.indexOf(ph) + 1)
      for (const t of ph.tasks) {
        if (!t.id) t.id = 't' + (ph.tasks.indexOf(t) + 1)
        for (const d of t.todos) {
          if (!d.id) d.id = 'd' + (t.todos.indexOf(d) + 1)
        }
      }
    }
    // 读的时候把非法 status 收正，不让脏数据流到下游
    for (const ph of plan.phases) {
      if (!STATUSES.includes(ph.status)) ph.status = derivedStatus(ph)
      for (const t of ph.tasks ?? []) {
        if (!STATUSES.includes(t.status)) t.status = derivedStatus(t)
      }
    }
    this._cache.set(file, plan)
    this._cacheMtime.set(file, st.mtimeMs)
    return plan
  }

  /**
   * 写。一次写盘，不留半更新。
   * 先写临时文件再 rename——这样写到一半崩了也不会把原文件截断成半截。
   */
  write(plan, sessionId) {
    this.ensure()
    const file = this.fileOf(sessionId)
    const out = {
      goal: String(plan?.goal ?? ''),
      phases: Array.isArray(plan?.phases) ? plan.phases : [],
      updatedAt: new Date().toISOString(),
    }
    // 写之前把状态再收一遍：derived 的值可能和明细不一致
    for (const ph of out.phases) {
      for (const t of ph.tasks ?? []) {
        t.status = derivedStatus(t)
      }
      ph.status = derivedStatus(ph)
    }
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
    this._cache.set(file, out)
    this._cacheMtime.set(file, fs.statSync(file).mtimeMs)
    return out
  }

  // ── 改：每个改动都走 read → 改 → write，不持有跨调用状态 ──

  setGoal(goal, sessionId) {
    const plan = this.read(sessionId)
    plan.goal = checkText(String(goal ?? '').trim(), LIMITS.goal, '目标').trim()
    return this.write(plan, sessionId)
  }

  addPhase(name, sessionId, dependsOn) {
    const plan = this.read(sessionId)
    const n = checkText(String(name ?? '').trim(), LIMITS.phaseName, '阶段名').trim()
    if (!n) throw new Error('阶段名不能为空')
    if (plan.phases.length >= LIMITS.phases) {
      throw new Error(`阶段已经 ${plan.phases.length} 个了（上限 ${LIMITS.phases}）。真需要更多，先合并掉几个。`)
    }
    const id = nextId(plan.phases, 'p')
    const ph = { id, name: n, status: 'pending', tasks: [] }
    // 耦合：这个阶段依赖谁。只在给了有效 id 时才写字段，
    // 免得每个阶段都挂着空数组，落盘变噪音。
    const deps = normalizeDeps(dependsOn, plan, id)
    if (deps.length > 0) ph.dependsOn = deps
    plan.phases.push(ph)
    return { plan: this.write(plan, sessionId), id }
  }

  /**
   * 改耦合关系（2026-12-02 加）。
   * mode: 'set' 全量替换 / 'add' 追加 / 'remove' 移除。
   * 判据：任何会造成环的操作都必须拒绝并说清是哪一环。
   */
  linkPhases({ phaseId, targetId, mode = 'add', sessionId }) {
    const plan = this.read(sessionId)
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)
    if (mode !== 'set' && !targetId) throw new Error('add / remove 必须给 targetId')

    let deps = Array.isArray(ph.dependsOn) ? ph.dependsOn.slice() : []
    if (mode === 'set') {
      deps = normalizeDeps(targetId, plan, phaseId)
    } else if (mode === 'add') {
      deps = normalizeDeps([...deps, targetId], plan, phaseId)
    } else if (mode === 'remove') {
      deps = deps.filter((x) => x !== targetId)
    } else {
      throw new Error(`mode 只能是 set / add / remove，收到「${mode}」`)
    }

    if (deps.length > 0) ph.dependsOn = deps
    else delete ph.dependsOn
    return this.write(plan, sessionId)
  }

  addTask(phaseId, name, sessionId) {
    const plan = this.read(sessionId)
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)
    const n = checkText(String(name ?? '').trim(), LIMITS.taskName, '任务名').trim()
    if (!n) throw new Error('任务名不能为空')
    if ((ph.tasks ?? []).length >= LIMITS.tasksPerPhase) {
      throw new Error(`这个阶段已经 ${ph.tasks.length} 个任务了（上限 ${LIMITS.tasksPerPhase}）。`)
    }
    const id = nextId(ph.tasks, 't')
    ph.tasks.push({ id, name: n, status: 'pending', todos: [] })
    return { plan: this.write(plan, sessionId), id }
  }

  addTodo(phaseId, taskId, text, sessionId) {
    const plan = this.read(sessionId)
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)
    const t = ph.tasks.find((x) => x.id === taskId)
    if (!t) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)
    const n = checkText(String(text ?? '').trim(), LIMITS.todoText, '待办').trim()
    if (!n) throw new Error('待办内容不能为空')
    if ((t.todos ?? []).length >= LIMITS.todosPerTask) {
      throw new Error(`这个任务已经 ${t.todos.length} 条待办了（上限 ${LIMITS.todosPerTask}）。待办太长说明该拆成两个任务。`)
    }
    const id = nextId(t.todos, 'd')
    t.todos.push({ id, text: n, done: false })
    return { plan: this.write(plan, sessionId), id }
  }

  /**
   * 改状态。target 可以是 phase / task / todo。
   * todo 只有 done 两态，用 checked 表达。
   */
  setStatus({ phaseId, taskId, todoId, status, checked, sessionId }) {
    const plan = this.read(sessionId)
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)

    if (!taskId) {
      checkStatus(status, '阶段')
      ph.status = status
      // 手工标 done 的阶段，把下面的任务一并收尾，避免「阶段完成了任务还挂着」
      if (status === 'done') {
        for (const t of ph.tasks ?? []) {
          for (const d of t.todos ?? []) d.done = true
        }
      }
      return this.write(plan, sessionId)
    }

    const t = ph.tasks.find((x) => x.id === taskId)
    if (!t) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)

    if (!todoId) {
      checkStatus(status, '任务')
      t.status = status
      if (status === 'done') {
        for (const d of t.todos ?? []) d.done = true
      }
      return this.write(plan, sessionId)
    }

    const d = (t.todos ?? []).find((x) => x.id === todoId)
    if (!d) throw new Error(`任务 ${taskId} 里没有待办 ${todoId}`)
    if (typeof checked === 'boolean') d.done = checked
    else if (status === 'done') d.done = true
    else if (status === 'pending') d.done = false
    else throw new Error('待办只能 done / pending 两态，没有中间态')
    return this.write(plan, sessionId)
  }

  removeNode({ phaseId, taskId, todoId, sessionId }) {
    const plan = this.read(sessionId)
    const i = plan.phases.findIndex((p) => p.id === phaseId)
    if (i < 0) throw new Error(`没有这个阶段：${phaseId}`)
    if (!taskId) {
      plan.phases.splice(i, 1)
      return this.write(plan, sessionId)
    }
    const ph = plan.phases[i]
    const j = ph.tasks.findIndex((x) => x.id === taskId)
    if (j < 0) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)
    if (!todoId) {
      ph.tasks.splice(j, 1)
      return this.write(plan, sessionId)
    }
    const t = ph.tasks[j]
    const k = (t.todos ?? []).findIndex((x) => x.id === todoId)
    if (k < 0) throw new Error(`任务 ${taskId} 里没有待办 ${todoId}`)
    t.todos.splice(k, 1)
    return this.write(plan, sessionId)
  }

  /**
   * 列出所有会话的计划摘要，按成熟度排好。
   *
   * 为什么在 store 里做而不是在路由里：路由只管 HTTP，聚合和排序是数据层的事。
   * 放在这里，测试可以直接调，不用起一个服务。
   *
   * 三种情况必须分清（判据：每一条都要能说出为什么在里面/不在里面）：
   *   1. 目录不存在 —— 没有过任何计划，返回空数组，不是错误
   *   2. 某个文件坏了 —— 跳过它并记下来，不能让一个坏文件毁掉整个总览
   *   3. 空计划（没目标也没阶段）—— 不进总览，否则面板全是空条目
   */
  listAll() {
    const out = []
    const broken = []
    let names = []
    try {
      if (fs.existsSync(this.dirPlans)) names = fs.readdirSync(this.dirPlans)
      if (!names.includes('_legacy.json') && fs.existsSync(this.fileLegacy)) names.push('_legacy.json')
    } catch (e) {
      return { items: out, broken: [{ id: '', error: String(e?.message ?? e) }] }
    }
    for (const name of names) {
      // 只认 .json，跳过 .tmp（写到一半的临时文件）和其他东西
      if (!name.endsWith('.json')) continue
      const sessionId = name.slice(0, -5)
      let plan
      try {
        plan = this.read(sessionId)
      } catch (e) {
        // 坏文件单独记，不影响别的
        broken.push({ id: sessionId, error: String(e?.message ?? e) })
        continue
      }
      const hasContent = String(plan?.goal ?? '').trim() !== '' || (plan?.phases ?? []).length > 0
      if (!hasContent) continue
      out.push(toSummary(sessionId, plan))
    }
    out.sort(compareMaturity)
    return { items: out, broken }
  }
}

/**
 * 一个质点「有没有果实」。
 *
 * 定义：这个阶段下面已经有做完的东西（done > 0）。
 * 不是「阶段整个做完了」——一个阶段做了三件里的一件，它也有果实，
 * 只是还没长满。判据是 done 数，不是 ratio：ratio 一样的两个阶段，
 * 一个 1/1、一个 3/3，果实一样多但分量不同，这里只关心「有没有」。
 */
function hasFruit(stats) {
  return (stats?.done ?? 0) > 0
}

/**
 * 成熟度排序。
 *
 * 口径（ta 2026-12-02 定的）：按完成率排，百分比高的在上面。
 * 完成率永远现算，不存字段——存了迟早和明细对不上。
 *
 * 三条同分时的次序，每题都为了「排出来的顺序稳定」：
 *   1. 完成率高的在前
 *   2. 完成率相同看果实数（done 多的在前，做得多更成熟）
 *   3. 还相同看总件数（件多的在前，摊子大）
 *   4. 再相同按 updatedAt 新的在前
 *   5. 最后按 id 字典序，保证顺序不会因为读盘顺序抖动
 * 判据：同一份数据连排十次，结果必须完全一致。
 */
/**
 * 成熟度排序。
 *
 * 口径（ta 2026-12-02 定的）：按完成率排，百分比高的在上面。
 * 完成率永远现算，不存字段——存了迟早和明细对不上。
 *
 * 三条同分时的次序，每题都为了「排出来的顺序稳定」：
 *   1. 完成率高的在前
 *   2. 完成率相同看总件数（件多的在前，摊子大，走得更远）
 *   3. 再相同按 updatedAt 新的在前
 *   4. 最后按 id 字典序，保证顺序不会因为读盘顺序抖动
 *
 * 为什么没有「完成数多的在前」这一档（2026-12-02 反向对照发现的）：
 * ratio 相同就意味着 done/total 相同，于是 done 大 ⇒ total 必然同步变大。
 * 这两级永远给出同一个结果，多那一档是死代码，留着只会让读的人
 * 以为它起作用。判据：删掉这一档，排序结果必须完全不变（已验证）。
 */
export function compareMaturity(a, b) {
  const ra = a?.stats?.ratio ?? 0
  const rb = b?.stats?.ratio ?? 0
  if (rb !== ra) return rb - ra
  const ta = a?.stats?.total ?? 0
  const tb = b?.stats?.total ?? 0
  if (tb !== ta) return tb - ta
  const ua = String(a?.updatedAt ?? '')
  const ub = String(b?.updatedAt ?? '')
  if (ua !== ub) return ua < ub ? 1 : -1
  return String(a?.id ?? '').localeCompare(String(b?.id ?? ''))
}

/**
 * 一个会话的计划摊平成总览里的一条。
 * 不给 phases/tasks 明细——总览只要「这张树长多高了」，点进去才有细节。
 */
export function toSummary(sessionId, plan) {
  const tree = toTree(plan)
  return {
    id: String(sessionId ?? ''),
    goal: tree.goal,
    updatedAt: tree.updatedAt,
    stats: tree.stats,
    // 已结果的质点位置（下标 0-9），客户端据此标翼
    fruited: tree.seals.filter((s) => s.used && hasFruit(s.stats)).map((s) => s.index),
    // 用了几个阶段，让总览能一眼看出这棵树长到哪
    usedSeals: tree.seals.filter((s) => s.used).length,
    seals: tree.seals,
  }
}

/**
 * 把计划摊平成「十一个质点位置」的渲染模型，给客户端用。
 * 服务端算而不是客户端算：两边算会漂移，而且服务端能保证空壳位置的数量永远是 10。
 */
export function toTree(plan) {
  const phases = Array.isArray(plan?.phases) ? plan.phases : []
  const seals = []
  for (let i = 0; i < MAX_SEALS; i++) {
    const ph = phases[i]
    if (ph) {
      const s = phaseStats(ph)
      seals.push({
        index: i,
        seal: SEALS[i],
        used: true,
        id: ph.id,
        name: ph.name,
        status: derivedStatus(ph),
        stats: s,
        // 有果实 = 这个阶段已经有做完的东西。客户端据此标翼。
        fruited: hasFruit(s),
        // 四项度量（2026-12-02）：完成度 / 可信度 / 难度 / 耦合
        metrics: metricsOf(ph, plan),
        // 第 10 个位置吸收多出来的阶段
        overflow: i === MAX_SEALS - 1 && phases.length > MAX_SEALS
          ? phases.length - MAX_SEALS + 1
          : 0,
        tasks: (ph.tasks ?? []).map((t) => ({
          id: t.id,
          name: t.name,
          status: derivedStatus(t),
          stats: phaseStats({ tasks: [t] }),
          todos: (t.todos ?? []).map((d) => ({ id: d.id, text: d.text, done: Boolean(d.done) })),
        })),
      })
    } else {
      seals.push({
        index: i,
        seal: SEALS[i],
        used: false,
        id: null,
        name: '',
        status: 'empty',
        stats: { total: 0, done: 0, blocked: 0, inProgress: 0, pending: 0, ratio: 0 },
        fruited: false,
        // 空壳也给同样的形状，客户端不用到处判空
        metrics: {
          completion: { value: 0, known: false, done: 0, total: 0 },
          confidence: { value: 0, known: false, reasons: [] },
          difficulty: { value: 0, known: false, reasons: [] },
          coupling: { dependsOn: [], dependents: [] },
          counts: { done: 0, total: 0, blocked: 0, pending: 0 },
        },
        overflow: 0,
        tasks: [],
      })
    }
  }
  return {
    goal: String(plan?.goal ?? ''),
    updatedAt: plan?.updatedAt ?? null,
    stats: statsOf(plan),
    seals,
  }
}
