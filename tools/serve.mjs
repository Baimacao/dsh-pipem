// 本地预览服务器。
//
// 直接 file:// 打开不行：检查页要 fetch /client.js，file 协议下是跨源。
// 所以给一个最小的静态服务器，根目录是包的根（client.js 在 lib/ 下，
// 检查页用 /lib/client.js 取）。
//
// 用独立端口 + cache-control:no-store。上一轮踩过：8777 上还挂着旧进程，
// 它服务的也是旧文件，我盯着旧页面调了三轮，以为改动没生效。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const PORT = Number(process.env.PIPEM_PORT || 8791)

const TYPES = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.mjs': 'text/javascript;charset=utf-8', '.json': 'application/json;charset=utf-8' }

http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0])
  // 先找包根，再找 tools/（检查页、预览产物都在 tools 下）
  // 顺序：tools/ 优先（页面都在这），再落回包根（lib/client.js 在这）
  const candidates = [
    path.join(HERE, url),
    path.join(ROOT, url),
  ]
  for (const file of candidates) {
    const rel = path.relative(ROOT, file)
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue
    try {
      const body = fs.readFileSync(file)
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
      })
      res.end(body)
      return
    } catch (e) { /* 下一个 */ }
  }
  res.writeHead(404, { 'content-type': 'text/plain;charset=utf-8' })
  res.end('not found: ' + url)
}).listen(PORT, '127.0.0.1', () => {
  console.log('预览: http://127.0.0.1:' + PORT + '/preview.html')
  console.log('检查: http://127.0.0.1:' + PORT + '/check-layout.html')
})
