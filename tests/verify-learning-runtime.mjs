import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-runtime-'))
process.env.PIPEM_E2E_HOME = process.env.DSH_HOME = root
const { apply, Config } = await import('../lib/index.js')
const { HeartStore } = await import('../lib/heart-store.js')
const { PipemStore } = await import('../lib/store.js')
const { PlanStore } = await import('../lib/plan-store.js')
const { phaseOf } = await import('../lib/compact-cycle.js')
const { latestHandoff } = await import('../lib/handoff.js')
const dir = path.join(root, 'heart')
const owner = () => 'session-' + randomUUID()
const user = text => ({ role:'user', id:randomUUID(), source:{kind:'user'}, content:[{type:'text', text}] })
let count = 0
function ok(value, label) { assert.ok(value,label); count++; console.log(' ✓ '+label) }
const text = d => d.messages.map(m=>m.content[0].text).join('\n')
async function host(config={}) {
  const events = {}, warnings = [], routes = new Map()
  let used = 10, attempts = 0, scores = 0, disposed = 0
  const services = { agents:{list:()=>[]},tokenMeter:{measure:()=>({totalTokens:used,contextWindow:100})},
    llm:{async *stream(){scores++; yield {type:'text-delta',text:'0.91'}}},
    compaction:{async compactIfNeeded(a, trigger, signal){assert.equal(trigger,'pressure');assert.ok(signal);attempts++;return null}},
    webServer:{register(r){routes.set(r.path,r.resource);return ()=>routes.delete(r.path)}} }
  const ctx={on(k,f){(events[k]??=[]).push(f)},get:k=>services[k],logger:{warn:x=>warnings.push(x)},inject(_,f){f(this)},effect(f){this.cleanup=f()}}
  await apply(ctx,Config({bashTool:false,reviewHours:0,autoCheckEvery:1,...config}))
  async function agent(id=owner(), header={}) {
    const tools = new Map(), sections = new Map(), nodes = Array.from({length:100},(_,i)=>i)
    const c={tools:{register:t=>tools.set(t.name,t)},systemPrompt:{section:x=>sections.set(x.name,x),context:x=>sections.set(x.name,x)}}
    const a={id,options:{provider:'mock',model:'mock'},session:{header,surface:{nodes}},ctx:{inject(_,f){f(c);return {dispose(){disposed++}}},get:k=>services[k]},tools,
      section:k=>{const v=sections.get(k.startsWith('raw:')?k.slice(4):'dsh-pipem:'+k);return typeof v?.text==='function'?v.text():v?.text??''}}
    await events['agent/created'][0]({agent:a});return a
  }
  const step=(a,messages=[],next=async()=>({kind:'enter',messages,startsRequestSeries:true}))=>events['agent/pre-step'][0]({agent:a,messages,signal:new AbortController().signal},next)
  const post=(a,name,error,args={},value={})=>events['tools/post-execute'][0]({agent:a,name,arguments:args},error?{isError:true,error:{message:error},content:[]}:{isError:false,value},async()=>({kind:'accept'}))
  return {events,agent,step,post,routes,warnings,services,pressure:x=>{used=x},calls:()=>({attempts,scores,disposed})}
}
try {
  const promptFormat=(value,label)=>{assert.equal(/[\u3400-\u9fff]/.test(value),false,label+' contains CJK');assert.ok(/\*\*[^*\n]+\*\*/.test(value),label+' lacks bold key')}
  const book = new HeartStore(dir), store = new PipemStore(dir)
  const id=owner();book.addNote('shared_xyz',id);book.addSummary('summary_xyz',id);book.addNote('# Handoff - A_ONLY',id);book.addNote('normal_pending',id)
  book.setSelf('with_ta','PRIVATE','fixture',id)
  for(const n of [0,1,2,27,28,80,6000]) ok(book.digest(n,0).length<=n,'digest bound '+n)
  ok(!book.digest(6000,0).includes('summary_xyz') && book.digest().includes('summary_xyz'),'zero summaries vs positive')
  ok(!book.digest().includes('A_ONLY') && book.digest().includes('normal_pending') && !book.recall('A_ONLY').some(x=>x.text.includes('A_ONLY')),'handoff excluded, ordinary note retained')
  ok(latestHandoff(dir,id)?.text.includes('A_ONLY') && !latestHandoff(dir,owner()),'dedicated handoff scoped')
  const keys=[];book.setAlphaStore({get:(f,id)=>{keys.push([f,id]);return .987}})
  const hits=book.recall('xyz');ok(hits.length===2 && keys.length===1 && hits.filter(x=>x.alpha===.987).length===1,'same id, different sources and model scores')
  for(let i=0;i<2;i++) store.add({what:'fixture',why:'fixture',guard:'guard sentinel',scope:'code'})
  const h=await host({llmAlpha:true,repetitionOptions:{minChars:100}}),a=await h.agent(),b=await h.agent()
  const guest=await h.agent('qqb-p-123'),group=await h.agent('qqb-g-123'),child=await h.agent(owner(),{origin:'subagent'})
  for(const k of ['raw:dsh-pipem','charter','identity','abilities','now','self','digest']) promptFormat(a.section(k),'section '+k)
  ok(a.section('self').includes('PRIVATE') && !b.section('digest').includes('A_ONLY'),'owner contexts use filtered digest')
  ok([guest,group].every(x=>!x.section('self')&&!x.section('digest')) && !child.tools.size,'no private context for guests, groups or subagents')
  const pref=user('以后默认用简体中文')
  const prefDecision=await h.step(a,[pref]);const prefText=text(prefDecision);promptFormat(prefDecision.messages.at(-1).content[0].text,'preference notice')
  ok(prefText.includes('heart_recall'),'preference prompts recall and write')
  ok(!text(await h.step(a,[pref])).includes('heart_recall'),'replayed user message deduplicated')
  ok(!text(await h.step(b,[])).includes('heart_recall'),'independent session')
  for(let i=0;i<3;i++) await h.post(a,'read')
  ok(text(await h.step(a)).includes('No successful memory write yet'),'one bounded follow-up')
  ok(!text(await h.step(a)).includes('No successful memory write yet'),'no repeated follow-up')
  await h.step(a,[user('我偏好短句')]);await h.post(a,'heart_note',null,{text:'短句'})
  for(let i=0;i<3;i++) await h.post(a,'read')
  ok(!text(await h.step(a)).includes('No successful memory write yet'),'successful write suppresses follow-up')
  ok(text(await h.step(a,[user('你又漏了一页')])).includes('pipem_write'),'user correction')
  await h.step(a,[user('别记，我喜欢临时的样式')]);ok(!(await h.post(a,'read','ENOENT')).additionalContexts,'explicit opt-out')
  await h.step(a,[user('继续')]);const r=await h.post(a,'read','ENOENT SENTINEL',{path:'SENTINEL'})
  promptFormat(r.additionalContexts[0].content[0].text,'failure notice')
  ok(r.additionalContexts.length===1 && !JSON.stringify(store.all().items).includes('SENTINEL'),'first failure, draft omits raw data')
  await h.post(a,'read','ENOENT SENTINEL');ok(text(await h.step(a)).includes('Similar error again in the same tool'),'repeated mistake during cooldown')
  await h.post(a,'pipem_write',null,{scope:'code'});await h.post(a,'edit','TypeError');await h.post(a,'edit')
  ok(text(await h.step(a)).includes('same problem'),'recovery requests verification')
  for(let i=0;i<6;i++) await h.post(a,'read')
  await h.post(a,'timeline_pull',null,{}, {next:'done'});ok(text(await h.step(a)).includes('heart_summary'),'milestone summary')
  const stats=await a.tools.get('pipem_stats').execute({}, {agent:a});ok(stats.text.includes('记错 1，记忆写入 1'),'successful calls counted separately')
  const pair=await a.tools.get('heart_people').execute({action:'pair'},{agent:a});const code=pair.text.split('：')[1].split('（')[0]
  await h.step(group,[user(code)]);await h.step(guest,[user('quote '+code)]);ok(!guest.section('self')&&!group.section('self'),'group and quoted codes ignored')
  await h.step(guest,[user(code)]);ok(guest.section('self').includes('PRIVATE'),'exact private pairing invalidates cached identity')
  await a.tools.get('heart_people').execute({action:'unbind',key:'qq:123'},{agent:a});await h.step(guest,[user(code)])
  ok(!guest.section('self'),'unbind and consumed code cannot rebind')
  const visits=await a.tools.get('heart_people').execute({action:'list'},{agent:a});ok(visits.text.includes('qq:123')&&!visits.text.includes(code),'visit metadata only')
  h.pressure(90);const input=user('继续工作');const halt=await h.step(b,[input]);const haltText=halt.messages.at(-1).content[0].text;promptFormat(haltText,'halt notice');ok(halt.messages[0]===input && halt.startsRequestSeries && halt.messages.at(-1).source.summary==='强制停手·写交接','halt wins and preserves input')
  book.addNote('# Handoff - B_ONLY',b.id);await h.step(b);ok(phaseOf(b)==='compressing' && h.calls().attempts===1,'pressure request once')
  b.session.surface.nodes.length=5;const resume=text(await h.step(b));promptFormat(resume,'resume notice');ok(phaseOf(b)==='idle' && resume.includes('B_ONLY')&&!resume.includes('A_ONLY'),'external compaction resets cycle')
  ok((await h.step(b)).messages.at(-1).source.summary==='强制停手·写交接','second cycle')
  let n=0;await assert.rejects(h.step(b,[],async()=>{n++;throw Error('next failure')}),/next failure/);ok(n===1,'next called once on exception')
  h.pressure(0);a.session.eventAt=()=>({type:'assistant/message',data:{message:{content:[{type:'text',text:'abc!'.repeat(30)}]}}})
  const repeatNotice=(await h.step(a)).messages.at(-1);promptFormat(repeatNotice.content[0].text,'repetition notice');ok(repeatNotice.source.summary==='复读提醒','visible output threshold override')
  await new Promise(resolve=>setImmediate(resolve));ok(h.calls().scores>0 && !h.warnings.length,'background scores ordinary notes without exceptions')
  const {AlphaStore}=await import('../lib/alpha-store.js')
  const alpha=new AlphaStore(dir)
  ok(alpha.get('notes.jsonl',1)===.91 && alpha.get('notes.jsonl',2)===undefined,'score persisted for ordinary note, not handoff')
  const {scoreByModel}=await import('../lib/llm-alpha.js')
  const before=h.calls().scores
  ok(await scoreByModel({get:()=>h.services.llm},{},'no route')===null && h.calls().scores===before,'missing route skips model call')
  const plans=new PlanStore(dir);fs.writeFileSync(plans.fileLegacy,JSON.stringify({goal:'old',phases:[]}))
  const get=h.routes.get('/dsh-pipem/plans');const data=await (await get({method:'GET'})).json();const head=await get({method:'HEAD'})
  ok(data.items.some(x=>x.id==='_legacy') && !(await head.text())&&!fs.existsSync(plans.fileOf('_legacy')),'GET/HEAD show legacy without migration')
  for(const mode of ['off','digest']) {
    const g=await host({memory:mode}),x=await g.agent();ok(!x.tools.has('heart_note') && Boolean(x.section('digest'))===(mode==='digest') && !text(await g.step(x,[pref])).includes('heart_recall'),'memory '+mode)
  }
  const off=await host({activeLearning:false,autoRemind:false}),x=await off.agent();await off.post(x,'write','EACCES');ok(!text(await off.step(x,[pref])).includes('heart_recall') && store.all().items.some(z=>z.tool==='write'),'autoLog independent from proactive reminders')
  await h.events['agent/disposed'][0]({agent:a});ok(h.calls().disposed===1,'agent disposal')
  console.log('runtime checks='+count)
} finally {
  if(path.dirname(root)===os.tmpdir() && path.basename(root).startsWith('pipem-runtime-')) fs.rmSync(root,{recursive:true,force:true})
}
