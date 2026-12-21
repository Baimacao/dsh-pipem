// Per agent: idle → halting → compressing → idle. No manual maintenance inside a running step.
/** 每个 agent 的循环状态。 */
const cycles = new WeakMap()

function stateOf(agent) {
  let s = cycles.get(agent)
  if (s === undefined) {
    s = { phase: "idle", halts: 0, compacts: 0 }
    cycles.set(agent, s)
  }
  return s
}

/** 当前阶段。 */
export function phaseOf(agent) {
  return stateOf(agent).phase
}

/** 进到「已提醒停手」阶段。 */
export function markHalting(agent) {
  const s = stateOf(agent)
  s.phase = "halting"
  s.halts += 1
  return s
}

/** 进到「压缩中」阶段。 */
export function markCompressing(agent) {
  const s = stateOf(agent)
  s.phase = "compressing"
  return s
}

/** 回到 idle。 */
export function markIdle(agent) {
  const s = stateOf(agent)
  s.phase = "idle"
  // halts 必须清零：否则压缩后又涨上来时 isFirstHalt 永远 false，
  // 一轮会话就只能停手一次。compacts 保留用来统计。
  s.halts = 0
  s.compacts += 1
  return s
}

/** 是不是第一次到这个阈值（避免每轮都提醒）。 */
export function isFirstHalt(agent) {
  return stateOf(agent).halts === 0
}

/** 统计。 */
export function cycleStats(agent) {
  const s = stateOf(agent)
  return { ...s }
}

export function resetCycle(agent) {
  const s = stateOf(agent)
  s.phase = 'idle'; s.halts = 0
}
