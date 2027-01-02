// 记忆星图客户端引擎验收（2027-01-02）：不依赖真浏览器也能验证 rAF 启停、销毁、渲染调用。
// 真实像素级观感另由浏览器预览验证（tests 之外的本地预览）；这里守住：不抛错、能停、不泄漏监听。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { HeartStore } from '../lib/heart-store.js'
import { StarMapSource } from '../lib/star-map.js'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
let registered = null
const logs = []
const doc = {
  baseURI: 'http://127.0.0.1:1/',
  visibilityState: 'visible',
  listeners: {},
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn) },
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((x) => x !== fn) },
  getElementById() { return null },
  createElement() { return makeCanvas() },
}
function makeCtx() {
  const c = { __calls: {} }
  for (const name of ['setTransform', 'clearRect', 'drawImage', 'save', 'restore', 'beginPath', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'setLineDash', 'closePath']) {
    c[name] = function () { c.__calls[name] = (c.__calls[name] || 0) + 1 }
  }
  c.createRadialGradient = function () { return { addColorStop() {} } }
  return c
}
const created = []
function makeCanvas() {
  const ctx = makeCtx()
  const canvas = {
    width: 0, height: 0, style: {}, __ctx: ctx, __listeners: {},
    classList: { add() {}, remove() {} },
    getContext() { return ctx },
    getBoundingClientRect() { return { width: 420, height: 300, left: 0, top: 0 } },
    addEventListener(type, fn) { (canvas.__listeners[type] = canvas.__listeners[type] || []).push(fn) },
    removeEventListener(type, fn) { canvas.__listeners[type] = (canvas.__listeners[type] || []).filter((x) => x !== fn) },
    setPointerCapture() {}, releasePointerCapture() {},
  }
  created.push(canvas)
  return canvas
}
let rafCb = null
let rafSeq = 0
let cancelCount = 0
let roDisconnected = 0, ioDisconnected = 0
globalThis.document = doc
globalThis.window = {
  devicePixelRatio: 1,
  addEventListener() {}, removeEventListener() {},
  matchMedia() { return { matches: false } },
}
globalThis.ResizeObserver = class {
  constructor(cb) { this.cb = cb }
  observe() { this.cb([]) }
  disconnect() { roDisconnected++ }
}
globalThis.IntersectionObserver = class {
  constructor(cb) { this.cb = cb }
  observe() { this.cb([{ isIntersecting: true }]) }
  disconnect() { ioDisconnected++ }
}
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return ++rafSeq }
globalThis.cancelAnimationFrame = () => { rafCb = null; cancelCount++ }

// 最小 React 桩（只够 factory 执行，不渲染组件）
const fakeReact = {
  createElement(...args) { return { args } },
  useState(v) { return [typeof v === 'function' ? v() : v, () => {}] },
  useEffect() {}, useRef(v) { return { current: v } },
}
try {
  new Function('window', 'require', 'console', src)(
    Object.assign({}, globalThis.window, { __ModuleLoader__: { load(spec) { registered = spec } } }),
    (n) => (n === 'react' ? fakeReact : {}),
    { log() {}, warn() {} },
  )
  const mod = registered.factory((n) => (n === 'react' ? fakeReact : {}))
  globalThis.__mod = mod
} catch (e) {
  console.log('factory failed:', String(e && e.stack || e))
  process.exit(1)
}

const star = globalThis.__mod.__star
head('1  模块导出与路由地址（dsh-app / 反代子路径 / http）')
if (star && typeof star.createStarRenderer === 'function' && typeof star.routeUrl === 'function') ok('__star 导出渲染器与 routeUrl')
else bad('__star 导出缺失')
if (star && star.STAR_KEY === 'dsh-pipem-star' && star.STAR_ROUTE === 'dsh-pipem/star-map') ok('key / route 正确')
else bad('key 或 route 不对')
{
  const oldBase = doc.baseURI
  doc.baseURI = 'dsh-app://app/'
  if (star.routeUrl('dsh-pipem/star-map') === 'dsh-app://app/dsh-pipem/star-map') ok('dsh-app:// 页面下拼出正确地址')
  else bad('dsh-app 地址不对', star.routeUrl('dsh-pipem/star-map'))
  doc.baseURI = 'https://host.example/proxy/abc/'
  if (star.routeUrl('/dsh-pipem/star-map') === 'https://host.example/proxy/abc/dsh-pipem/star-map') ok('反代子路径下不丢前缀')
  else bad('反代路径不对', star.routeUrl('/dsh-pipem/star-map'))
  doc.baseURI = 'http://127.0.0.1:1234/'
  if (star.routeUrl('dsh-pipem/star-map/node?id=x') === 'http://127.0.0.1:1234/dsh-pipem/star-map/node?id=x') ok('http 本地路径正确')
  else bad('http 地址不对', star.routeUrl('dsh-pipem/star-map/node?id=x'))
  doc.baseURI = oldBase
}
if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(star.formatStarTime('2027-01-02T02:00:00Z'))) ok('formatStarTime 输出本地 YYYY-MM-DD HH:mm')
else bad('formatStarTime 格式不对', star.formatStarTime('2027-01-02T02:00:00Z'))

head('2  样式已包含星图（上次的教训：写了 CSS 没注入等于没写）')
if (src.includes('.pipem-star{') && src.includes('.pipem-star-canvas{') && src.includes('#07090f')) ok('ensureStyles 里的样式包含星图根/画布/深空底色')
else bad('星图样式缺失')
if (src.includes('ensureStyles') && src.includes("createStarRenderer(canvas")) ok('组件挂载时调用 ensureStyles 并创建渲染器')
else bad('样式/渲染器挂载缺失')
if (src.includes('visibilitychange') && src.includes('IntersectionObserver') && src.includes('ResizeObserver')) ok('有页面可见性 / 视口 / 尺寸监听（性能与自适应）')
else bad('缺性能监听')
if (src.includes("matchMedia('(prefers-reduced-motion: reduce)')")) ok('尊重 prefers-reduced-motion')
else bad('没尊重减少动效')

head('3  真实快照驱动渲染器：建画布、画一帧、筛选/选中不抛错')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-star-client-'))
try {
  const store = new HeartStore(dir)
  store.setLongterm('核心长期笔记', 'init', 's')
  store.setSelf('me', '我', 'init', 's')
  store.addNote('第一条随手记', 's1')
  store.addNote('第二条随手记', 's1')
  store.addSummary('一份小结', 's1')
  store.addPromise('rule', '一个约定', undefined, 's1')
  store.addReview('复盘', 's1')
  const { snapshot } = new StarMapSource(store).snapshot()
  const canvas = makeCanvas()
  const tip = { style: {} }
  let pick = null, hover = null
  const r = star.createStarRenderer(canvas, { tooltipEl: tip, onPick: (id) => { pick = id }, onHoverChange: (n) => { hover = n } })
  r.setMotion(false)
  r.setData(snapshot)
  let m = r.getMetrics()
  console.log('  metrics:', JSON.stringify({ w: m.w, h: m.h, nodes: m.nodes, edges: m.edges, running: m.running }))
  if (m.w === 420 && m.h === 300 && m.dpr === 1) ok('按 canvas 的 CSS 尺寸初始化（420×300，dpr 1）')
  else bad('画布尺寸不对', JSON.stringify(m))
  if (m.nodes === snapshot.nodes.length && m.edges === snapshot.edges.length) ok('节点/边数量与快照一致（' + m.nodes + '/' + m.edges + '）')
  else bad('渲染器数据量不对')
  const draws0 = canvas.__ctx.__calls.drawImage || 0
  if (draws0 > 0 && m.running === false) ok('动效关闭时只画一帧并停住（drawImage=' + draws0 + '，rAF 未跑）')
  else bad('静帧模式没有画或没停', JSON.stringify({ draws0, running: m.running }))
  r.setFilter('promise', '')
  m = r.getMetrics()
  if (m.matchCount === 1) ok('筛选 promise 后 matchCount=1')
  else bad('筛选后 matchCount 不对', m.matchCount)
  r.setFilter('all', '第二条')
  m = r.getMetrics()
  if (m.matchCount === 1) ok('搜索「第二条」命中 1 条（只在 note + title/preview 中找）')
  else bad('搜索命中数不对', m.matchCount)
  r.setSelected('note:2')
  r.focusNode('note:2'); r.zoomBy(1.2); r.resetView()
  r.setFilter('all', '')
  r.setSelected(null)
  ok('筛选/搜索/选中/聚焦/缩放/复位均未抛错')

  head('4  rAF 生命周期：动效开启才跑，隐藏/离屏/断开/销毁都会停')
  const beforeRaf = rafSeq
  r.setMotion(true)
  m = r.getMetrics()
  if (m.running === true && rafCb) ok('动效开启后启动 rAF 循环')
  else bad('动效开启没有启动 rAF')
  const t0 = globalThis.performance.now()
  rafCb(t0 + 16)
  m = r.getMetrics()
  if (m.time > 0 && rafCb) ok('帧推进后 time 增长（' + m.time.toFixed(3) + 's），并继续预约下一帧')
  else bad('帧没有推进', JSON.stringify(m))
  // 页面隐藏
  doc.visibilityState = 'hidden'
  for (const fn of (doc.listeners.visibilitychange || [])) fn()
  m = r.getMetrics()
  if (m.running === false) ok('visibilitychange hidden → rAF 停止')
  else bad('页面隐藏后 rAF 仍在跑')
  doc.visibilityState = 'visible'
  for (const fn of (doc.listeners.visibilitychange || [])) fn()
  m = r.getMetrics()
  if (m.running === true) ok('回到页面 → 恢复 rAF')
  else bad('回到页面没有恢复')
  // 销毁
  const cancelBefore = cancelCount
  r.destroy()
  m = r.getMetrics()
  const leftListeners = Object.keys(canvas.__listeners).filter((k) => (canvas.__listeners[k] || []).length > 0)
  console.log('  destroy 后残余画布监听:', leftListeners.join(',') || '（无）', '| cancel 调用:', cancelCount - cancelBefore, '| RO/IO 断开:', roDisconnected + '/' + ioDisconnected)
  if (m.running === false && cancelCount > cancelBefore) ok('destroy 停掉 rAF 并调用 cancelAnimationFrame')
  else bad('destroy 没停 rAF')
  if (leftListeners.length === 0) ok('destroy 解绑全部画布事件监听')
  else bad('destroy 后还有监听', leftListeners.join(','))
  if (roDisconnected >= 1 && ioDisconnected >= 1) ok('destroy 断开 ResizeObserver / IntersectionObserver')
  else bad('观察器没断开', roDisconnected + '/' + ioDisconnected)
  if ((doc.listeners.visibilitychange || []).length === 0) ok('destroy 解绑 document visibilitychange')
  else bad('document 监听还在')
  let threw = null
  try { r.setData(snapshot); r.setFilter('note', 'x'); r.setMotion(true); r.destroy() } catch (e) { threw = e }
  if (!threw) ok('销毁后再调用 API 不抛错（幂等）')
  else bad('销毁后调用抛错', String(threw.message || threw))
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
}

console.log('\n' + (fails === 0 ? '记忆星图客户端 4 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
