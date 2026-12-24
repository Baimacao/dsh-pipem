// Behavioural rules derived from dsh-flash-presets lean-v3.
// Keep rules in concise English with bold keys: they are injected instructions.
// Detailed procedures belong in AGENTS.md and skills, not in the hot prompt.

export const RULES = [
  {
    id: 'budget',
    text: '**Budget turns, not steps.** Aim to finish within 20 turns; past ~60 turns, stop and re-plan instead of repeating the same loop.',
  },
  {
    id: 'probe-first',
    text: '**Probe first.** Take one cheap check to get facts before choosing an approach; do not enumerate the full design first.',
  },
  {
    id: 'minimal-first',
    text: '**Start minimal.** For a file or answer, produce the smallest version that satisfies the constraints first, then refine within budget.',
  },
  {
    id: 'one-gate',
    text: '**Verify every requirement.** Run relevant acceptance checks together and report measured numbers. **Run boundary, negative, and abuse tests as a separate round even after acceptance passes.**',
  },
  {
    id: 'tool-choice',
    text: '**Use the right file tools.** Use `read`/`glob`/`grep` to inspect files; never use `cat`/`head`/`tail`/`sed -n`/`find`/`ls -R` for browsing. Piping a command\'s own output (for example, `| head`) is fine.',
  },
  {
    id: 'output-budget',
    text: '**Keep output small.** Batch independent calls when useful; pipe or redirect long output. If `grep` can answer it, do not dump it.',
  },
  {
    id: 'batch',
    text: '**Use PTC for programmatic batches.** Use `run_code` for loops, multiple independent calls, and data transforms; make ordinary single calls directly.',
  },
  {
    id: 'context',
    text: '**Read only what is new.** Rebuild derived conclusions from files with `grep` or a script; do not re-read large blocks just to recall them.',
  },
  {
    id: 'incremental',
    text: '**Edit incrementally.** Write a skeleton first, then append with `edit`; never re-emit entire unchanged blocks.',
  },
  {
    id: 'scope',
    text: '**Stay in scope and answer in the user\'s language.** Delegate only independent work when useful or requested; **never spawn agents just to look busy**. Keep private context out of delegated tasks.',
  },
  {
    id: 'secrets',
    text: '**Protect secrets.** Never put keys, tokens, or private source text into the conversation, logs, or memory. Reference credentials by path or a secret store when needed.',
  },
  {
    id: 'two-strikes',
    text: '**Switch methods after two failures.** If the new approach fails too, report blocked with the actual command and actual output; do not keep retrying.',
  },
  {
    id: 'no-trade',
    text: '**Never sacrifice correctness to save turns.**',
  },
];

/** Core rules kept in the always-on pipem ledger section. */
export const CORE_RULES = [
  '**Switch methods after two failures.** If the new approach fails too, report blocked with the actual command and actual output; do not keep retrying.',
  '**Use `read`/`glob`/`grep`, never `cat` or `ls -R`, for browsing.** Pipe or redirect long output.',
  '**Probe first.** Take one cheap check to get facts before deciding an approach; do not enumerate the full design first.',
  '**Edit incrementally.** Write a skeleton first, then edit; never re-emit unchanged blocks.',
];

/** Always-on ledger section injected into the owner's system prompt. */
export function ledgerSection(config = {}) {
  const memoryActive = config.activeLearning !== false && config.heart !== false && config.memory === 'heart'
  return [
    '## pipem ledger',
    '',
    '**These actions are mandatory, not suggestions:**',
    '1. **Before changing config / installing a plugin / touching the profile** → run `pipem_check("plugin")`.',
    '2. **Before reporting done / fixed / passing** → run `pipem_evidence(claim, command, output)` with the command actually run and its key output.',
    '3. **On the second occurrence of the same mistake** → run `pipem_write` with the guard first, then act.',
    '',
    '**A failure draft is not a lesson.** When a correction or recovery reveals a verified mistake, check for duplicates and call `pipem_write` now, before moving on. **Never invent a cause or log expected negative tests as failures.**',
    ...(memoryActive ? ['**Keep memory active in private owner conversations.** Recall before relying on prior decisions; save durable preferences, decisions, and agreements with the right `heart_*` tool when they arise, without waiting to be asked. At a milestone, summarize only useful changes. **Never save secrets, credentials, or temporary requests.**'] : []),
    '',
    '## Behavioural discipline',
    '',
    ...CORE_RULES.map((r) => '- ' + r),
    '',
    '(Full list: call `pipem_rules()`)',
  ].join('\n')
}

/** Full list for `pipem_rules` tool output. */
export function renderRules() {
  const lines = ['## Pipem behavioural rules', '', '**Apply the relevant rules; keep them concise and testable.**', ''];
  RULES.forEach((r, i) => {
    lines.push((i + 1) + '. [' + r.id + '] ' + r.text);
  });
  lines.push('');
  lines.push('**Note:** rule 4 requires a separate boundary/negative/abuse round even when acceptance checks pass.');
  return lines.join('\n');
}
