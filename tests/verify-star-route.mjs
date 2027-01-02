// 记忆星图只读路由验收（2027-01-02）：直接调用真实 installStarMapRoutes 注册的 handler，
// 用假 webServer/req/res 验 owner 限制、ETag/304、HEAD、405、404。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HeartStore } from '../lib/heart-store.js'
import { installStarMapRoutes } from '../lib/index.js'

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : ' \u2192 ' + got)) }
const head = (t) => console.log('\n== ' + t + ' ==')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-star-route-'))
const store = new HeartStore(dir)
store.setLongterm('核心内容', 'init', 's')
const n1 = store.addNote('第一条随手记，用来测详情', 's1')
store.addNote('第二条随手记', 's1')
store.addSummary('一份小结', 's1')

const routes = []
const warns = []
let effectDisposer = null
const fakeWebServer = {
  register(route) { routes.push(route); return () => { route.__disposed = true } },
}
const fakeScope = {
  webServer: fakeWebServer,
  effect(fn) { effectDisposer = fn(); return effectDisposer },
}
const fakeCtx = {
  inject(deps, fn) { if (Array.isArray(deps) && deps.includes('webServer')) return fn(fakeScope) },
  logger: { warn: (m) => warns.push(String(m)), info: () => {} },
}
installStarMapRoutes(fakeCtx, store)

function call(route, { method = 'GET', url = route.path, headers = {} } = {}, peer = { principal: { kind: 'owner' } }) {
  let status = 0, headersOut = {}, body = ''
  const res = {
    writeHead(s, h) { status = s; if (h) Object.assign(headersOut, h) },
    setHeader(k, v) { headersOut[k.toLowerCase()] = v },
    end(b) { if (b !== undefined && b !== null) body = String(b) },
  }
  route.handler({ method, url, headers }, res, peer)
  return { status, headers: headersOut, body }
}

head('1  注册了两条 exact 路由，都要求 auth: required')
console.log('  routes:', routes.map((r) => r.path).join(' | '))
if (routes.length === 2) ok('注册 2 条路由')
else bad('路由数不对', routes.length)
const snap = routes.find((r) => r.path === '/dsh-pipem/star-map')
const nodeRoute = routes.find((r) => r.path === '/dsh-pipem/star-map/node')
if (snap && nodeRoute) ok('快照路由与详情路由都在')
else bad('路由路径不对')
if (routes.every((r) => r.kind === 'exact' && r.auth === 'required')) ok('两条都是 exact + auth required')
else bad('kind/auth 不对', JSON.stringify(routes.map((r) => [r.kind, r.auth])))

head('2  owner 可读快照：只带预览、不带全文；支持 ETag / 304 / HEAD')
const peerOwner = { principal: { kind: 'owner' } }
const r1 = call(snap, {}, peerOwner)
let json = null
try { json = JSON.parse(r1.body) } catch {}
console.log('  GET status:', r1.status, '| bytes:', r1.body.length, '| etag:', r1.headers.etag)
if (r1.status === 200 && json && json.version === 1 && Array.isArray(json.nodes) && json.nodes.length > 0) ok('GET 返回 200 + 合法快照（' + json.nodes.length + ' 节点）')
else bad('GET 快照失败', r1.status)
if (json && json.nodes.every((n) => !('text' in n)) && json.nodes.some((n) => n.preview)) ok('快照只带 preview，不带全文')
else bad('快照夹带全文或没有 preview')
const etag = r1.headers.etag
if (etag && etag.startsWith('"') && etag.endsWith('"')) ok('返回带引号的 ETag')
else bad('ETag 格式不对', etag)
const r304 = call(snap, { headers: { 'if-none-match': etag } }, peerOwner)
if (r304.status === 304 && r304.body === '') ok('If-None-Match 命中 → 304 且无 body')
else bad('条件请求没返回 304', JSON.stringify({ status: r304.status, bodyLen: r304.body.length }))
const rHead = call(snap, { method: 'HEAD' }, peerOwner)
if (rHead.status === 200 && rHead.body === '') ok('HEAD → 200 且无 body')
else bad('HEAD 响应不对', JSON.stringify({ status: rHead.status, bodyLen: rHead.body.length }))
if (call(snap, { method: 'POST' }, peerOwner).status === 405) ok('POST 快照路由 → 405')
else bad('非 GET/HEAD 没被拒')

head('3  详情接口：owner 可读全文、未知 id 404、方法限制')
const rd = call(nodeRoute, { url: '/dsh-pipem/star-map/node?id=' + encodeURIComponent('note:' + n1.id) }, peerOwner)
let djson = null
try { djson = JSON.parse(rd.body) } catch {}
if (rd.status === 200 && djson && djson.node && djson.node.text === n1.text && Array.isArray(djson.related)) ok('GET 详情 → 全文 + 相邻节点')
else bad('详情接口不对', rd.status)
if (call(nodeRoute, { url: '/dsh-pipem/star-map/node?id=note:999999' }, peerOwner).status === 404) ok('未知 id → 404')
else bad('未知 id 没返回 404')
if (call(nodeRoute, { method: 'POST', url: nodeRoute.path }, peerOwner).status === 405) ok('POST 详情路由 → 405')
else bad('详情路由没限制方法')
if (call(nodeRoute, { url: '/dsh-pipem/star-map/node' }, peerOwner).status === 404) ok('缺 id → 404')
else bad('缺 id 不是 404')

head('4  隐私闸门：非 owner 一律 403（快照与详情都挡住）')
for (const peer of [{ principal: { kind: 'guest' } }, { principal: { kind: 'user' } }, {}, null]) {
  const a = call(snap, {}, peer)
  const b = call(nodeRoute, { url: '/dsh-pipem/star-map/node?id=' + encodeURIComponent('note:' + n1.id) }, peer)
  if (a.status === 403 && b.status === 403) ok('peer=' + JSON.stringify(peer) + ' → 403/403')
  else bad('非 owner 被放行', JSON.stringify({ peer, a: a.status, b: b.status }))
}
if (effectDisposer && typeof effectDisposer === 'function') {
  effectDisposer()
  if (routes.every((r) => r.__disposed === true)) ok('dispose 时两条路由都注销')
  else bad('dispose 没注销路由')
} else bad('没有拿到效果清理函数')

head('5  没有 webServer 服务时只告警，不抛错')
{
  const warns2 = []
  let threw = null
  try {
    installStarMapRoutes({
      inject(deps, fn) { return fn({ effect(f) { return f() } }) },
      logger: { warn: (m) => warns2.push(String(m)) },
    }, store)
  } catch (e) { threw = e }
  if (!threw && warns2.some((m) => m.includes('webServer'))) ok('缺 webServer → 告警且不抛错')
  else bad('缺 webServer 处理不对', String(threw && threw.message))
}

try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
console.log('\n' + (fails === 0 ? '记忆星图路由 5 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
