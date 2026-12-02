// 暴力测试：计划数据会被我频繁写、ta 也可能手改。
// 这里专门喂脏数据、极端值、并发写，看它会不会崩或悄悄丢数据。
const LIB = 'file:///E:/DSH/vendor/dsh-pipem/lib/plan-store.js'
const { PlanStore, statsOf, derivedStatus, toTree, nextId } = await import(LIB + '?t=' + Date.now())
const fs = await import('node:fs')
const os = await import('node:os')
const path = await import('node:path')

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')
const dir = path.join(os.tmpdir(), 'plan-abuse-' + Date.now())

// ── 1. 空值 / 极端输入 ──────────────────────────────────
head('1  空值和极端输入不能崩')
const cases = [
  ['空字符串名', () => { const s = new PlanStore(dir + '/a'); s.addPhase('') }],
  ['纯空格名', () => { const s = new PlanStore(dir + '/a'); s.addPhase('   ') }],
  ['null 名', () => { const s = new PlanStore(dir + '/a'); s.addPhase(null) }],
  ['不存在的阶段', () => { const s = new PlanStore(dir + '/a'); s.addTask('p999', 'x') }],
  // 超长名字：2026-12-02 起必须被拒（输入上限）。
  // 这条判据改过：原来要求「10 万字符也要能存」，那正是审计查出来的漏洞
  // ——实测会原样落盘 100KB。现在的要求变成「必须明确拒绝，且进程不崩」。
  // 意图没变：极端输入下不能出事。
  ['超长名字 10 万字符（应被拒）', () => { const s = new PlanStore(dir + '/long'); s.addPhase('长'.repeat(100000)) }, 'reject'],
  ['名字里带 JSON 特殊字符', () => { const s = new PlanStore(dir + '/esc'); s.addPhase('引号"反斜杠\\换行\n制表\t') }],
  ['名字里带 emoji', () => { const s = new PlanStore(dir + '/emo'); s.addPhase('🎯目标🔥') }],
]
for (const c of cases) {
  const label = c[0]
  const fn = c[1]
  // 第三项是期望：'reject' 必须抛，不给就是必须能存
  const wantReject = c[2] === 'reject'
  try {
    fn()
    if (wantReject) bad(label + ' 应该被拒绝，却接受了')
    else if (label.includes('特殊') || label.includes('emoji')) ok(label + ' 能存')
    else ok(label + ' 能存')
  } catch (e) {
    // 期望语义：
    //   wantReject（超长）  → 拒绝才对
    //   特殊/emoji       → 必须能存
    //   其余（空名/纯空格/null/不存在的阶段）→ 本来就该拒绝
    const shouldReject = wantReject || !(label.includes('特殊') || label.includes('emoji'))
    if (shouldReject) ok(label + '，拒绝了：' + e.message.slice(0, 34))
    else bad(label + ' 不该被拒：' + e.message.slice(0, 40))
  }
}

// 超长名字不能被存（2026-12-02 起）。这里的「好结果」是磁盘上没留东西。
const longStore = new PlanStore(dir + '/long')
const longPhases = longStore.read().phases
if (longPhases.length === 0) ok('超长名字没有落盘')
else bad('超长名字还是落盘了', longPhases[0]?.name?.length)
// 特殊字符往返
const escStore = new PlanStore(dir + '/esc')
const escName = escStore.read().phases[0]?.name
// 尺子修正了两次，记下来别再犯：
//   第一次：拿读回来的值和「原文的转义形式」比。JSON.stringify 出来的 \" \\ \n 是编码不是数据。
//   第二次：期望末尾的 \t 原样保留——但名字首尾空白本来就该 trim，那是设计不是 bug。
// 现在分成两条规则分别测：中间的字符一个都不能丢；首尾空白必须被去掉。
const ESC_WANT = '引号"反斜杠\\换行\n制表'   // 末尾没有 \t，因为 trim 会去掉
console.log('  中间特殊字符 原文:', JSON.stringify(ESC_WANT))
console.log('  中间特殊字符 读回:', JSON.stringify(escName))
if (escName === ESC_WANT) ok('中间的特殊字符一个没丢')
else bad('中间特殊字符被改了', JSON.stringify(escName))

// 首尾空白该被去掉（这是规则，不是缺陷）
const trimStore = new PlanStore(dir + '/trim')
trimStore.addPhase('  前后有空格\t\n  ')
const trimmed = trimStore.read().phases[0].name
if (trimmed === '前后有空格') ok('首尾空白被 trim 掉了（规则）')
else bad('trim 行为变了: ' + JSON.stringify(trimmed))

// ── 2. 脏数据 ───────────────────────────────────────────
head('2  文件里的脏数据要被收正，不能流到下游')
const dirty = {
  goal: 123,                          // 不是字符串
  phases: [
    { id: 'p1', name: 'A', status: '乱写的状态', tasks: [] },
    { id: 'p2', tasks: null },        // 没有 name，tasks 是 null
    null,                              // 整个是 null
    { id: 'p4', name: 'D', status: 'done' },   // 没有 tasks 字段
  ],
  updatedAt: 999,                      // 不是字符串
}
fs.mkdirSync(dir + '/dirty/plans', { recursive: true })
fs.writeFileSync(dir + '/dirty/plans/_default.json', JSON.stringify(dirty), 'utf8')
try {
  const s = new PlanStore(dir + '/dirty')
  const p = s.read()
  console.log('  goal =', JSON.stringify(p.goal), '| phases 数 =', p.phases.length)
  if (p.goal === '' ) ok('非字符串 goal 收成空串')
  else bad('goal 没被收正', p.goal)
  if (p.phases[0].status === 'pending') ok('非法状态被推成合法值：' + p.phases[0].status)
  else bad('非法状态没处理', p.phases[0].status)
  // 脏数据下算统计不能崩
  const st = statsOf(p)
  ok('脏数据下 statsOf 没崩：' + JSON.stringify(st))
  // 脏数据下画树不能崩
  const tr = toTree(p)
  ok('脏数据下 toTree 没崩，seals = ' + tr.seals.length)
} catch (e) {
  bad('脏数据直接让读崩了', e.message.slice(0, 60))
}

// ── 3. 并发写：同一个文件反复写，不留半截 ───────────────
head('3  连续快速写 200 次，文件永远是完整 JSON')
const concDir = dir + '/conc'
const cs = new PlanStore(concDir)
let broken = 0
for (let i = 0; i < 200; i++) {
  try {
    cs.setGoal('第' + i + '次')
    const raw = fs.readFileSync(path.join(concDir, 'plans', '_default.json'), 'utf8')
    JSON.parse(raw)   // 每次写完立刻验一次能不能解析
  } catch (e) {
    broken++
  }
}
if (broken === 0) ok('200 次写，每次读回来都是合法 JSON')
else bad(broken + ' 次写坏了')

// ── 4. 中途崩溃不截断原文件 ─────────────────────────────
head('4  写到一半失败，原文件不能被截断')
const crDir = dir + '/crash'
const cr = new PlanStore(crDir)
cr.setGoal('原始内容')
const before = fs.readFileSync(path.join(crDir, 'plans', '_default.json'), 'utf8')
// 模拟：写 .tmp 成功但 rename 前抛错（这里直接看 .tmp 是不是独立文件）
fs.writeFileSync(path.join(crDir, 'plans', '_default.json.tmp'), '{ 半截', 'utf8')
const stillOk = JSON.parse(fs.readFileSync(path.join(crDir, 'plans', '_default.json'), 'utf8')).goal
if (stillOk === '原始内容') ok('残留的 .tmp 不会影响原文件')
else bad('原文件被影响了')
// 下次正常写应该能覆盖掉脏的 .tmp
cr.setGoal('新内容')
if (JSON.parse(fs.readFileSync(path.join(crDir, 'plans', '_default.json'), 'utf8')).goal === '新内容') ok('脏 .tmp 被正常覆盖')
else bad('脏 .tmp 挡住了写入')

// ── 5. 大量节点 ─────────────────────────────────────────
head('5  撑到上限：阶段数封顶后必须明确拒绝')
// 判据改过（2026-12-02）：原来测「1000 个阶段都存下」，
// 那是输入上限之前的假设，而正是审计要修的漏洞之一。
// 现在的意图变成两件事：① 能在上限内正常增删；② 撞上限时明确抛错不静默。
const big = new PlanStore(dir + '/big')
const t0 = Date.now()
let added = 0
let rejected = 0
for (let i = 0; i < 1000; i++) {
  try { big.addPhase('阶段' + i); added++ } catch { rejected++; break }
}
const t1 = Date.now()
const bigPlan = big.read()
console.log('  存下阶段数:', bigPlan.phases.length, '| 被拒:', rejected > 0 ? '是' : '否', '| 耗时', t1 - t0, 'ms')
if (bigPlan.phases.length === added) ok('加进去的都存下了（' + added + ' 个）')
else bad('有阶段丢了', added + ' vs ' + bigPlan.phases.length)
if (rejected > 0) ok('撞上限时明确拒绝，没有静默截断')
else bad('1000 个全收下了，上限没生效')
const bigTree = toTree(bigPlan)
if (bigTree.seals.length === 10 && bigTree.seals[9].overflow > 0) ok('画树时正确吸收到 10 个位置（overflow=' + bigTree.seals[9].overflow + '）')
else bad('大树没吸收好')

// ── 6. 循环引用 / 深嵌套 不会栈溢出 ─────────────────────
head('6  深嵌套不会栈溢出')
const deep = { phases: [{ tasks: [] }] }
// 这里没有真正的递归结构（四层固定），但要确认极度不平衡时也不崩
for (let i = 0; i < 5000; i++) deep.phases[0].tasks.push({ status: 'pending', todos: [] })
try {
  const st = statsOf(deep)
  ok('5000 个任务算统计没崩：total=' + st.total)
} catch (e) {
  bad('深嵌套崩了', e.message.slice(0, 50))
}

// ── 7. 状态推导的边界 ───────────────────────────────────
head('7  derivedStatus 的边界')
const edge = [
  [{ tasks: [] }, 'pending', '没有任务的阶段'],
  [null, 'pending', 'null 节点'],
  [{ tasks: [{ status: 'done', todos: [] }, { status: 'blocked', todos: [] }] }, 'blocked', 'done 和 blocked 混着'],
]
for (const [node, want, label] of edge) {
  let got
  try { got = derivedStatus(node) } catch (e) { got = 'THREW:' + e.message.slice(0, 20) }
  if (got === want) ok(label + ' → ' + got)
  else bad(label + ' 期望 ' + want + ' 得到 ' + got)
}

// ── 8. nextId 在名字重复时也不撞 ────────────────────────
head('8  重复名字不影响 id 分配（id 只看 id，不看名字）')
const dupStore = new PlanStore(dir + '/dup')
dupStore.addPhase('同名')
dupStore.addPhase('同名')
dupStore.addPhase('同名')
const ids = dupStore.read().phases.map((p) => p.id)
console.log('  三个同名阶段的 id:', ids.join(', '))
if (new Set(ids).size === 3) ok('id 不重复')
else bad('id 撞了', ids.join(','))

// ── 9. 回归：空阶段显式标 done 不能被改回 pending ──────
head('9  回归守卫：空阶段手工标 done 要保住')
// 为什么加这条（2026-12-01）：修「非法状态一路流到下游」时，
// 我第一版把 derivedStatus 在「没有任何条目」时直接返回 pending。
// 那会把「这一步不用做、我手工标了完成」的决定吞掉——修一个 bug 造一个更坏的。
// 现在改成白名单：合法的沿用、非法的才改成 pending。两边都要验。
const regStore = new PlanStore(dir + '/reg')
const { id: pReg } = regStore.addPhase('不用做的阶段')
regStore.setStatus({ phaseId: pReg, status: 'done' })
const afterWrites = regStore.read().phases[0].status
if (afterWrites === 'done') ok('空阶段标 done 保住了（没被改回 pending）')
else bad('空阶段标 done 被改回了 ' + afterWrites)

// 同一份数据，从磁盘重读一遍也要保住（不能只在内存里对）
const reread = new PlanStore(dir + '/reg').read().phases[0].status
if (reread === 'done') ok('从磁盘重读也还是 done')
else bad('重读之后变成了 ' + reread)

// 而真正的脏值还是要被纠正
const dirtyStatusStore = new PlanStore(dir + '/dirtyst')
fs.mkdirSync(dir + '/dirtyst/plans', { recursive: true })
fs.writeFileSync(dir + '/dirtyst/plans/_default.json', JSON.stringify({
  goal: 'x', phases: [{ id: 'p1', name: 'A', status: '这不是状态', tasks: [] }],
}), 'utf8')
const fixed = dirtyStatusStore.read().phases[0].status
if (fixed === 'pending') ok('非法状态仍被纠正成 pending')
else bad('非法状态还活着: ' + fixed)

try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}

console.log('\n' + (fails === 0 ? '暴力测试 8 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
