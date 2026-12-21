// Run explicitly with the Desktop Electron executable in ELECTRON_RUN_AS_NODE mode.
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
assert.ok(process.versions.electron && process.env.DSH_INSTALL_DIR, 'Desktop runtime required')
const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
const installed = pathToFileURL(join(process.env.DSH_PROFILE_DIR,'node_modules/dsh-pipem/lib/')).href
const source = new URL('../lib/',import.meta.url).href
const routed = new Set()
registerHooks({resolve(s,c,next){
  if (s.startsWith('../lib/') && c.parentURL?.endsWith('/verify-learning-runtime.mjs')) return next(installed+s.slice(7),c)
  if (s.startsWith(source)) return next(installed+s.slice(source.length),c)
  if (s.startsWith('@deepseek-ai/') && c.parentURL?.startsWith(installed)) {
    routed.add(s)
    return {shortCircuit:true,url:pathToFileURL(host.resolve(s)).href}
  }
  return next(s,c)
}})
const mod = await import(installed+'index.js')
assert.equal(mod.Config({}).activeLearning,true)
assert.equal(mod.Config({}).llmAlpha,false)
assert.throws(()=>mod.Config({bashTimeoutMs:0}))
console.log('Desktop',process.versions.electron,'host modules', [...routed])
await import('./verify-learning-runtime.mjs')
