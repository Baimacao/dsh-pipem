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
    this.file = path.join(heartDir, 'plan.json')
    // 内存里的最近一次读到的东西，供「读-改-写」用
    this._cache = undefined
    this._cacheMtime = 0
  }

  ensure() {
    fs.mkdirSync(this.dir, { recursive: true })
  }

  /**
   * 读。文件不存在就是空计划——这不是错误，第一次用本来就没文件。
   * 文件坏了要抛，不能静默返回空：静默返回空会把用户已有的计划覆盖掉。
   */
  read() {
    if (!fs.existsSync(this.file)) {
      this._cache = emptyPlan()
      this._cacheMtime = 0
      return this._cache
    }
    const st = fs.statSync(this.file)
    // mtime 变了就重读，让「ta 在外部改了文件」能被看见
    if (this._cache !== undefined && st.mtimeMs === this._cacheMtime) return this._cache
    const raw = fs.readFileSync(this.file, 'utf8')
    let obj
    try {
      obj = JSON.parse(raw)
    } catch (e) {
      throw new Error(
        `plan.json 不是合法 JSON（${e.message}）。没有覆盖它——请手工修好或删掉重建。`
      )
    }
    // 兼容：只给了 phases 没给 goal 也算能读
    const plan = {
      goal: typeof obj?.goal === 'string' ? obj.goal : '',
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
    this._cache = plan
    this._cacheMtime = st.mtimeMs
    return plan
  }

  /**
   * 写。一次写盘，不留半更新。
   * 先写临时文件再 rename——这样写到一半崩了也不会把原文件截断成半截。
   */
  write(plan) {
    this.ensure()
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
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, this.file)
    this._cache = out
    this._cacheMtime = fs.statSync(this.file).mtimeMs
    return out
  }

  // ── 改：每个改动都走 read → 改 → write，不持有跨调用状态 ──

  setGoal(goal) {
    const plan = this.read()
    plan.goal = String(goal ?? '').trim()
    return this.write(plan)
  }

  addPhase(name) {
    const plan = this.read()
    const n = String(name ?? '').trim()
    if (!n) throw new Error('阶段名不能为空')
    const id = nextId(plan.phases, 'p')
    plan.phases.push({ id, name: n, status: 'pending', tasks: [] })
    return { plan: this.write(plan), id }
  }

  addTask(phaseId, name) {
    const plan = this.read()
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)
    const n = String(name ?? '').trim()
    if (!n) throw new Error('任务名不能为空')
    const id = nextId(ph.tasks, 't')
    ph.tasks.push({ id, name: n, status: 'pending', todos: [] })
    return { plan: this.write(plan), id }
  }

  addTodo(phaseId, taskId, text) {
    const plan = this.read()
    const ph = plan.phases.find((p) => p.id === phaseId)
    if (!ph) throw new Error(`没有这个阶段：${phaseId}`)
    const t = ph.tasks.find((x) => x.id === taskId)
    if (!t) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)
    const n = String(text ?? '').trim()
    if (!n) throw new Error('待办内容不能为空')
    const id = nextId(t.todos, 'd')
    t.todos.push({ id, text: n, done: false })
    return { plan: this.write(plan), id }
  }

  /**
   * 改状态。target 可以是 phase / task / todo。
   * todo 只有 done 两态，用 checked 表达。
   */
  setStatus({ phaseId, taskId, todoId, status, checked }) {
    const plan = this.read()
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
      return this.write(plan)
    }

    const t = ph.tasks.find((x) => x.id === taskId)
    if (!t) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)

    if (!todoId) {
      checkStatus(status, '任务')
      t.status = status
      if (status === 'done') {
        for (const d of t.todos ?? []) d.done = true
      }
      return this.write(plan)
    }

    const d = (t.todos ?? []).find((x) => x.id === todoId)
    if (!d) throw new Error(`任务 ${taskId} 里没有待办 ${todoId}`)
    if (typeof checked === 'boolean') d.done = checked
    else if (status === 'done') d.done = true
    else if (status === 'pending') d.done = false
    else throw new Error('待办只能 done / pending 两态，没有中间态')
    return this.write(plan)
  }

  removeNode({ phaseId, taskId, todoId }) {
    const plan = this.read()
    const i = plan.phases.findIndex((p) => p.id === phaseId)
    if (i < 0) throw new Error(`没有这个阶段：${phaseId}`)
    if (!taskId) {
      plan.phases.splice(i, 1)
      return this.write(plan)
    }
    const ph = plan.phases[i]
    const j = ph.tasks.findIndex((x) => x.id === taskId)
    if (j < 0) throw new Error(`阶段 ${phaseId} 里没有任务 ${taskId}`)
    if (!todoId) {
      ph.tasks.splice(j, 1)
      return this.write(plan)
    }
    const t = ph.tasks[j]
    const k = (t.todos ?? []).findIndex((x) => x.id === todoId)
    if (k < 0) throw new Error(`任务 ${taskId} 里没有待办 ${todoId}`)
    t.todos.splice(k, 1)
    return this.write(plan)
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
