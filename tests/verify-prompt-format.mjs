// Guard the injected instruction format: English imperative text with bold keys.
// Stored user data and configurable names are data and are not tested for language.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CHARTER, INTRO, COMPACTION_REMINDER, identityText, whoText, reviewReminder } from '../lib/heart-charter.js'
import { abilitiesText, detect } from '../lib/heart-abilities.js'
import { RULES, CORE_RULES, ledgerSection, renderRules } from '../lib/rules.js'
import { repetitionReminder } from '../lib/repetition.js'
import { haltPrompt, writeHandoff } from '../lib/handoff.js'
import { resumeText } from '../lib/compaction-watch.js'
import { HeartStore } from '../lib/heart-store.js'
import { createLearning } from '../lib/learning.js'

let count = 0
const CJK = /[\u3400-\u9fff]/
const BOLD = /\*\*[^*\n]+\*\*/

function check(label, value) {
  assert.ok(typeof value === 'string' && value.trim().length > 0, `${label}: empty injected prompt`)
  assert.equal(CJK.test(value), false, `${label}: contains CJK text`)
  assert.ok(BOLD.test(value), `${label}: no bold key`)
  count++
  console.log('  ✓ ' + label)
}

check('charter', CHARTER)
check('plugin intro', INTRO)
check('compaction reminder', COMPACTION_REMINDER)
check('identity default', identityText({}))
check('identity configured', identityText({ name: 'Jingzai', callUser: 'Bai', userGender: '男' }))
check('identity female', identityText({ userGender: '女' }))
for (const state of [
  { who: 'ta', watched: true, channel: 'qq', key: 'qq:1' },
  { who: 'ta', paired: true, channel: 'qq', key: 'qq:1' },
  { who: 'ta', group: true, channel: 'qq', key: 'group:qq:1' },
  { who: 'guest', channel: 'qq', key: 'qq:2' },
  { who: 'guest', group: true, channel: 'qq', key: 'group:qq:1', taHere: true },
  { who: 'unsure', group: true, channel: 'qq', key: 'group:qq:1' },
  { who: 'unsure', channel: 'qq', key: 'qq:1' },
]) check('whoText ' + state.who + (state.group ? ' group' : state.watched ? ' watched' : ''), whoText(state))
check('review reminder', reviewReminder(24))

assert.equal(detect(['memory_save'], { memory: 'auto' }).memory, 'memory')
assert.equal(detect(['mnemon_runtime_memory'], { memory: 'auto' }).memory, 'mnemon')
assert.equal(detect([], { memory: 'auto' }).memory, 'heart')
for (const memory of ['heart', 'memory', 'mnemon']) {
  for (const proactive of ['proactive', 'schedule', 'none']) {
    for (const fork of [false, true]) {
      check(`abilities ${memory}/${proactive}/fork=${fork}`, abilitiesText(
        { memory, proactive, fork, others: memory === 'heart' ? ['memory', 'mnemon'] : [], im: true, bili: true },
        { biliIds: ['123'] },
      ))
    }
  }
}

for (const r of RULES) check('rule ' + r.id, r.text)
for (const r of CORE_RULES) check('core rule', r)
check('ledger section', ledgerSection({}))
check('ledger section no memory', ledgerSection({ activeLearning: false }))
check('full rules', renderRules())
check('halt prompt', haltPrompt(0.8, '2026-12-24', { sessionId: 'sess-en', heartDir: 'C:/example/heart' }))
check('repetition single', repetitionReminder({ reason: 'single-unit-repeat', detail: { unit: 'again', count: 30, share: 0.7 } }))
check('repetition short rotation', repetitionReminder({ reason: 'short-rotation', detail: { shortShare: 0.6, top5Share: 0.7, topUnits: ['a×3', 'b×2'] } }))

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pipem-prompt-format-'))
try {
  const dir = path.join(root, 'heart')
  const book = new HeartStore(dir)
  check('empty digest', book.digest())
  book.addNote('Remember the blue notebook.', 'sess-en')
  book.addSummary('Finished the audit with passing checks.', 'sess-en')
  book.addSummary('A firmer view now, backed by evidence.', 'sess-en', 1)
  book.setLongterm('Long-term note: keep replies brief and testable.', 'test', 'sess-en')
  book.addPromise('rule', 'Always bind claims to command output.', '2026-12-25', 'sess-en')
  book.updatePromise(1, 'note', 'Verified on the current run.', 'sess-en')
  book.addTact('how to discuss a mistake', 'light', 'test', 'sess-en')
  book.addTactNote(1, 'ta accepted the correction.', 'sess-en')
  book.setSelf('me', 'I speak plainly and check facts first.', 'test', 'sess-en')
  book.setSelf('with_ta', 'Keep replies short and warm.', 'test', 'sess-en')
  book.addNote('Pending note after the summary.', 'sess-en')
  const digest = book.digest(6000, 3, '2026-12-24')
  check('heart digest', digest)
  for (const heading of ['# **My heart notebook**', '## **Long-term notes**', '## **Recent summaries**', '## **Agreements, habits, and inside jokes (still active)**', '## **How readily to bring something up**', '## **Notes not yet summarized**']) {
    assert.ok(digest.includes(heading), 'missing English heading: ' + heading)
    count++
    console.log('  ✓ digest heading: ' + heading)
  }
  check('self text', book.selfText(true))
  writeHandoff(dir, '# Handoff - 2026-12-24\n\n## What I am doing\nFinish the prompt review.', 'sess-en')
  fs.writeFileSync(path.join(dir, 'longterm.md'), 'Keep the long-term note.', 'utf8')
  fs.writeFileSync(path.join(dir, 'summaries.jsonl'), JSON.stringify({ id: 1, at: new Date().toISOString(), text: 'Recent summary text', upTo: 0 }) + '\n', 'utf8')
  fs.writeFileSync(path.join(dir, 'promises.jsonl'), JSON.stringify({ kind: 'item', id: 1, at: new Date().toISOString(), type: 'rule', text: 'Open agreement text' }) + '\n', 'utf8')
  const resumed = resumeText(dir, 2500, 'sess-en')
  check('compaction resume', resumed)
  assert.ok(resumed.includes('**Context was just compacted.**'))
  count++
  console.log('  ✓ resume tail')
  assert.ok(resumed.includes('# Restored after compaction: **the long-term note**'))
  count++
  console.log('  ✓ resume long-term heading')

  const learning = createLearning({})
  const user = (id, text) => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
  const prompt = (a, messages, memory = true) => learning.step(a, { messages }, memory)?.content?.[0]?.text ?? ''
  const a = {}
  check('learning preference', prompt(a, [user('1', 'from now on I prefer short replies')]))
  // follow-up after three non-tool actions and no memory write
  for (let i = 0; i < 3; i++) learning.result(a, 'read', false, {}, {})
  check('learning follow-up', prompt(a, []))
  const b = {}
  check('learning correction', prompt(b, [user('2', 'you missed the final page')]))
  const c = {}
  check('learning recall', prompt(c, [user('3', 'do you remember our agreement?')]))
  const d = {}
  learning.result(d, 'edit', true, { scope: 'code', reason: 'boom' }, {})
  learning.result(d, 'edit', false, {}, {})
  check('learning recovery', prompt(d, []))
  const e = {}
  learning.result(e, 'edit', true, { scope: 'code', reason: 'ENOENT' }, {})
  learning.result(e, 'edit', true, { scope: 'code', reason: 'ENOENT' }, {})
  check('learning repeat', prompt(e, []))
  const f = {}
  for (let i = 0; i < 6; i++) learning.result(f, 'read', false, {}, {})
  learning.result(f, 'timeline_pull', false, { done: true }, {})
  check('learning milestone', prompt(f, []))
  const g = {}
  prompt(g, [user('4', 'please remember my preference')])
  learning.result(g, 'read', false, {}, {})
  learning.result(g, 'read', false, {}, {})
  learning.result(g, 'read', false, {}, {})
  check('learning lesson follow-up', prompt(g, []) || (() => { throw new Error('missing lesson follow-up') })())
  console.log(`prompt format checks=${count}`)
} finally {
  if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('pipem-prompt-format-')) fs.rmSync(root, { recursive: true, force: true })
}
