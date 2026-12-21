// 直接验 routeUrl：在 dsh-app:// 页面下，拼出来的地址必须仍然是
// dsh-app://app/... 且不带一层多余的根斜杠。
// 为什么单列：前面那组测试的 document.baseURI 是 http://，前导斜杠在
// http 下照样能发出去，所以那条测不到这个 bug。判据必须在真壳的
// scheme（dsh-app:）下比。
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('    function routeUrl(path) {')
const end = src.indexOf('\n    }', start) + 6
if (start < 0 || end < 6) { console.log('FAIL 抠不到 routeUrl'); process.exit(1) }
const fnSrc = src.slice(start, end)

function build(baseURI, locationObj) {
  const document = { baseURI }
  const location = locationObj
  // eslint-disable-next-line no-new-func
  const f = new Function('document', 'location', fnSrc + '\n return routeUrl')
  return f(document, location)
}

let fails = 0
const ok = (n) => console.log('  \u2713 ' + n)
const bad = (n, got) => { fails++; console.log('  \u2717 ' + n + (got === undefined ? '' : '  → ' + got)) }

console.log('\n== 桌面壳：dsh-app://app/ ==')
{
  const r = build('dsh-app://app/', { href: 'dsh-app://app/', protocol: 'dsh-app:', host: 'app', origin: 'null' })
  const url = r('dsh-pipem/plans')
  console.log('  routeUrl("dsh-pipem/plans") =', url)
  // 关键判据：不能出现 app//（双层斜杠），必须还在 dsh-app://app/ 下
  if (url === 'dsh-app://app/dsh-pipem/plans') ok('地址正确：dsh-app://app/dsh-pipem/plans')
  else bad('地址不对', url)
  if (!url.includes('app//')) ok('没有多余的根斜杠')
  else bad('多了一层根斜杠，壳的转发会 404', url)
}

console.log('\n== 反向代理带目录前缀 ==')
{
  const r = build('https://host/dataops/proxy/3080/', { href: 'https://host/dataops/proxy/3080/' })
  const url = r('dsh-pipem/plan?session=x')
  console.log('  =', url)
  if (url === 'https://host/dataops/proxy/3080/dsh-pipem/plan?session=x') ok('前缀保住了')
  else bad('前缀丢了', url)
}

console.log('\n== 普通 http 页面 ==')
{
  const r = build('http://127.0.0.1:65490/', { href: 'http://127.0.0.1:65490/' })
  const url = r('dsh-pipem/plan')
  console.log('  =', url)
  if (url === 'http://127.0.0.1:65490/dsh-pipem/plan') ok('http 下也对')
  else bad('http 下不对', url)
}

console.log('\n== 传进来带前导斜杠也不能多出一层 ==')
{
  const r = build('dsh-app://app/', { href: 'dsh-app://app/' })
  const url = r('/dsh-pipem/plan')
  console.log('  routeUrl("/dsh-pipem/plan") =', url)
  if (url === 'dsh-app://app/dsh-pipem/plan') ok('前导斜杠被吃掉了')
  else bad('前导斜杠没处理', url)
}

console.log('\n' + (fails === 0 ? 'routeUrl 4 组全过' : fails + ' 条不成立'))
process.exit(fails === 0 ? 0 : 1)
