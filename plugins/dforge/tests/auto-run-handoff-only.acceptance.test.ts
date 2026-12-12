import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On, RenderElement } from 'claude-code'

// Acceptance tests for docs/dforge/specs/2026-12-07-auto-run-handoff-only-design.md,
// the cockpit statements (the script statements are in
// tests/dforge/auto-run-handoff-only.acceptance.test.mjs). They reach the
// cockpit only through the engine's events: the files it reads (the session's
// run binding, the auto-run state file), the scripts/auto-run calls it makes,
// the commands it runs and the prompts it submits. The script is simulated by
// its documented behaviour: `rebind` moves the run to the session it names and
// leaves a resume pending, `resumed` settles it, `compacted` only counts, and
// `failure` answers 5 once it has stopped the run.

const HOME = '/home/me'
const ROOT = '/home/me/code/shop'
const CWD = `${ROOT}/web`
const START_IN = (cwd: string) => ({ cwd, surface: 'terminal', isInteractive: true }) as never
const BINDING = (id: string) => `${HOME}/.claude/dforge/sessions/run/${id}.json`
const AUTO = `${ROOT}/.dforge/sdd/auto-run.json`
const SENTINEL = (stage: string) => `Stage done.\n\nAuto run: ${stage}`
const SUMMARY = { role: 'user', text: 'Summary.', toolUses: [] } as never
const PANE = {
  plugin: 'dforge',
  component: 'Pane',
  requestId: 'dforge',
  props: { title: 'Cockpit', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  surface: 'terminal',
} as never
// The cockpit's own periods: a failed stage's retry, the watchdog's tick and the idle time it calls a stall.
const AUTO_RETRY_MS = 5_000
const WATCHDOG_MS = 60_000
const STALL_MS = 180_000

type World = {
  tokens: number
  window: number
  sessionId: string
  files: Record<string, { text: string }>
  /** Every row appended to the session. */
  rows: { type: string; text: string }[]
  prompts: string[]
  commands: string[]
  compacts: string[]
  /** Every scripts/auto-run call: the directory it ran in, the words after the script, the exit code. */
  calls: { dir: string; words: string[]; exit: number }[]
  /** The exits of the next `resumed` calls, in order; 0 once they are used up. */
  resumedExits: number[]
  /** What `failure` answers: 0, or 5 when it stops the run. */
  failureExit: number
}

const runState = (fields: Record<string, unknown> = {}) => ({
  text: JSON.stringify({
    active: true,
    session: 'sess-1',
    phase: 'execute',
    pending: null,
    plan: 'docs/plan.md',
    compactions: 0,
    resumes: 0,
    failures: 0,
    rebind: false,
    setupDue: false,
    stopped: null,
    resumePrompt: null,
    launch: null,
    ...fields,
  }),
})

const binding = (primary: string) => ({ text: JSON.stringify({ primary, nonce: 'n-1', at: 1 }) })
const stateOf = (w: World) => JSON.parse(w.files[AUTO]!.text) as Record<string, unknown>

function world(on: On, w: World) {
  mock.env(on, { HOME })
  const clock = mock.clock(on, { now: 1_000_000 })
  const result = (exitCode: number, stdout = '') => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', (_$, e) => e as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: w.tokens, window: w.window }, rateLimits: [], cost: { usd: 1.5 } } }))
  on('settings.read', () => ({ value: { effortLevel: 'xhigh', autoCompactWindow: 800_000 } }))
  on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'agent-1' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$, e) => {
    w.prompts.push(e.text)
    return { text: e.text }
  })
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('session.detach', (_$, e) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('config.list', () => ({ value: [] }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.close', () => ({ value: undefined }) as never)
  on('ui.panes', () => ({ value: [] }))
  on('session.compact', (_$, e) => {
    w.compacts.push(String(e.trigger))
    return { messages: e.messages ?? [{ role: 'user', text: 'Summary.', toolUses: [] }] }
  })
  on('command.run', (_$, e) => {
    w.commands.push(e.args === '' ? e.command : `${e.command} ${e.args}`)
    if (e.command === 'clear') w.sessionId = 'sess-2'
    return { text: '' } as never
  })
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('session.id', () => ({ value: w.sessionId }))
  on('session.cwd', () => ({ value: CWD }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('session.model', () => ({ value: 'claude-opus-5-5[1m]' }))
  on('fs.read', (_$, e) => {
    const file = w.files[e.path]
    if (file !== undefined) return { value: file.text }
    if (e.path === `${HOME}/.claude.json`) {
      return { value: JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com', displayName: 'Me', organizationName: 'Acme', organizationRole: 'admin', billingType: 'stripe_subscription' } }) }
    }
    throw new Error('ENOENT')
  })
  on('fs.stat', (_$, e) => {
    const file = w.files[e.path]
    if (file !== undefined) return { value: { kind: 'file', size: file.text.length, mtimeMs: 2_000_000, isLink: false } }
    if (e.path === ROOT || e.path === CWD) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
    throw new Error('ENOENT')
  })
  on('fs.list', (_$, e) => {
    const prefix = `${e.path.replace(/\/$/, '')}/`
    const names = new Set<string>()
    for (const path of Object.keys(w.files)) if (path.startsWith(prefix)) names.add(path.slice(prefix.length).split('/')[0]!)
    if (names.size === 0) throw new Error('ENOENT')
    return { value: [...names].map(name => ({ name, kind: w.files[`${prefix}${name}`] !== undefined ? 'file' : 'dir' })) } as never
  })
  on('fs.write', (_$, e) => {
    w.files[e.path] = { text: e.text }
    return { value: undefined }
  })
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '{"id":"m1"}' } }))
  on('session.append', (_$, e, next) => {
    const message = (e as { message?: { type?: string; content?: { type: string; text?: string }[] } }).message
    w.rows.push({ type: message?.type ?? '', text: message?.content?.map(part => part.text ?? '').join('') ?? '' })
    return next(e)
  })
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_$, e) => {
    const argv = e.argv
    const script = argv.findIndex(word => word.endsWith('/scripts/auto-run'))
    if (script > 0) {
      const dir = argv[script - 1]!
      const words = argv.slice(script + 1)
      const verb = words[2] ?? ''
      const finish = (exit: number, stdout = '') => {
        w.calls.push({ dir, words: words.slice(2), exit })
        return result(exit, stdout)
      }
      if (!(AUTO in w.files)) return finish(3)
      const state = stateOf(w)
      const save = () => {
        w.files[AUTO] = { text: JSON.stringify(state) }
      }
      if (verb === 'rebind') {
        Object.assign(state, { session: words[4], pending: 'resume', rebind: false })
        w.files[BINDING(String(words[4]))] = binding(ROOT)
        save()
        return finish(0)
      }
      if (verb === 'resumed') {
        const exit = w.resumedExits.shift() ?? 0
        if (exit !== 0) return finish(exit)
        if (state.pending === 'resume') state.pending = null
        save()
        return finish(0)
      }
      if (verb === 'compacted') {
        state.compactions = Number(state.compactions) + 1
        save()
        return finish(0)
      }
      if (verb === 'failure') {
        if (w.failureExit === 5) Object.assign(state, { active: false, pending: null, stopped: `2 failures: ${String(words[4])}` })
        save()
        return finish(w.failureExit)
      }
      return finish(0)
    }
    const text = argv.join(' ')
    if (text === 'node --version') return result(0, 'v24.18.0\n')
    if (/^git (-C .+ )?rev-parse --show-toplevel$/.test(text)) return result(0, `${ROOT}\n`)
    if (/^git (-C .+ )?rev-parse/.test(text)) return result(0, `${ROOT}/.git\n`)
    if (text.startsWith('git ')) return result(0, '# branch.oid abc1234def\n# branch.head main\n')
    return result(0, '')
  })
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    if (e.component === 'PromptHint') return h(Text, {}, e.props.tail ?? '') as RenderElement
    return h(Box, { key: 'engine' }) as RenderElement
  })
  return clock
}

const fresh = (run: { text: string }, fields: Partial<World> = {}): World => ({
  tokens: 100_000,
  window: 1_000_000,
  sessionId: 'sess-1',
  files: { [AUTO]: run, [BINDING('sess-1')]: binding(ROOT) },
  rows: [],
  prompts: [],
  commands: [],
  compacts: [],
  calls: [],
  resumedExits: [],
  failureExit: 0,
  ...fields,
})
const said = (w: World) => w.calls.map(call => call.words.join(' '))
const callsOf = (w: World, verb: string) => w.calls.filter(call => call.words[0] === verb)

async function settle(clock: ReturnType<typeof world>) {
  for (let i = 0; i < 10; i++) await clock.advance(1)
}

const answer = ($: Parameters<TestBody>[0], text: string) =>
  $.turn.complete({ answer: text, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as never)
// A cockpit started in a session: the first tick reads the binding.
async function begin($: Parameters<TestBody>[0], on: On, w: World) {
  const clock = world(on, w)
  await $.session.start(START_IN(CWD))
  await settle(clock)
  await clock.advance(5_000)
  return clock
}

describe('auto-run-handoff-only: a cleared session resumes the run from every phase (A9)', () => {
  for (const phase of ['spec', 'plan', 'execute', 'final', 'finish']) {
    test(`A9: a turn ending on the clearing line clears, rebinds and resumes in every phase (${phase})`, async ($, on) => {
      const w = fresh(runState({ phase, plan: phase === 'spec' ? null : 'docs/plan.md', pending: 'clear', rebind: true, resumePrompt: 'P' }))
      const clock = await begin($, on, w)
      await answer($, SENTINEL('clearing'))
      await settle(clock)
      expect(w.commands).toEqual(['clear'])
      expect(w.calls.map(call => call.words.join(' ')).filter(words => /^(rebind|resumed)\b/.test(words))).toEqual(['rebind --to sess-2 --run legacy', 'resumed'])
      expect(w.prompts).toEqual(['P'])
      expect(stateOf(w).session).toBe('sess-2')
    })
  }
})

describe('auto-run-handoff-only: a compaction is booked and nothing follows it (A7, A8)', () => {
  for (const pending of [null, 'clear', 'switch', 'resume'])
    for (const trigger of ['auto', 'manual', 'pane'] as const)
      test(`A7: every compaction of a run's session is booked whatever is pending (pending ${pending ?? 'none'}, ${trigger})`, async ($, on) => {
        const w = fresh(runState({ pending }))
        const clock = await begin($, on, w)
        if (trigger === 'pane') {
          const ui = await $.ui.mount(PANE)
          await ui.press({ key: 'pane-compact' })
        } else await $.session.compact({ trigger, messages: [SUMMARY] })
        await settle(clock)
        expect(callsOf(w, 'compacted')).toHaveLength(1)
        expect(stateOf(w).pending).toBe(pending)
        const made = w.calls.length
        await clock.advance(AUTO_RETRY_MS)
        await settle(clock)
        expect(w.calls).toHaveLength(made)
        expect(w.compacts).toHaveLength(1)
        expect(w.prompts).toEqual([])
        expect(w.commands).toEqual([])
      })

  for (const pending of [null, 'compact'])
    test(`A8: a turn ending on the compacting line arms nothing (pending ${pending ?? 'none'})`, async ($, on) => {
      const w = fresh(runState({ pending }))
      const clock = await begin($, on, w)
      await answer($, SENTINEL('compacting'))
      await settle(clock)
      await clock.advance(AUTO_RETRY_MS)
      await settle(clock)
      expect(w.compacts).toEqual([])
      expect(w.prompts).toEqual([])
      expect(callsOf(w, 'compacted')).toEqual([])
    })

  for (const pending of [null, 'compact'])
    test(`A8: no prompt follows a booked compaction (pending ${pending ?? 'none'})`, async ($, on) => {
      const w = fresh(runState({ pending }))
      const clock = await begin($, on, w)
      await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
      await settle(clock)
      await clock.advance(60_000)
      await settle(clock)
      expect(callsOf(w, 'compacted')).toHaveLength(1)
      expect(w.prompts).toEqual([])
    })
})

describe('auto-run-handoff-only: a state file from before the change (A12)', () => {
  for (const pending of ['compact', 'after-compact', 'handoff'])
    test(`A12: a stale pending schedules no stage and the pane line prints (${pending})`, async ($, on) => {
      const w = fresh(runState({ pending, regime: 'high' }))
      const clock = await begin($, on, w)
      const ui = await $.ui.mount(PANE)
      await settle(clock)
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 0 compactions · 0 resumes/ })).toBeDefined()
      for (const stage of ['compacting', 'clearing', 'switching']) {
        await answer($, SENTINEL(stage))
        await settle(clock)
      }
      await clock.advance(AUTO_RETRY_MS)
      await settle(clock)
      expect(w.compacts).toEqual([])
      expect(w.commands).toEqual([])
      expect(w.prompts).toEqual([])
      // The watchdog's idle check reads no stage in the old value: the run is
      // an idle one with nothing pending, which only the stall prompt answers.
      await clock.advance(STALL_MS + WATCHDOG_MS)
      await settle(clock)
      expect(w.compacts).toEqual([])
      expect(w.commands).toEqual([])
      expect(callsOf(w, 'stalled')).toHaveLength(1)
      expect(w.prompts).toEqual([expect.stringMatching(/^The auto run stalled: /)])
    })
})

describe("auto-run-handoff-only: the pane's run line (A13)", () => {
  test("A13: the pane's run line has no regime", async ($, on) => {
    const w = fresh(runState({ phase: 'final', compactions: 1, resumes: 2, totals: { resumes: 2 } }))
    const clock = await begin($, on, w)
    const ui = await $.ui.mount(PANE)
    await settle(clock)
    expect(await ui.find({ type: 'Text', text: /Auto run · final · 1 compaction · 2 resumes/ })).toBeDefined()
  })

  test("the pane's run line counts every resume, not the cap's count", async ($, on) => {
    const w = fresh(runState({ phase: 'execute', compactions: 3, resumes: 0, totals: { resumes: 7 } }))
    const clock = await begin($, on, w)
    const ui = await $.ui.mount(PANE)
    await settle(clock)
    expect(await ui.find({ type: 'Text', text: /Auto run · execute · 3 compactions · 7 resumes/ })).toBeDefined()
  })
})

describe('auto-run-handoff-only: the resume is confirmed (Cockpit stages)', () => {
  const CONFIRM = 'failure --reason the cockpit could not confirm the resume: exit 1'
  const confirming = (w: World) => said(w).filter(words => /^(failure|resumed)\b/.test(words))

  test('a failed resumed call is retried without a second prompt', async ($, on) => {
    const w = fresh(runState({ pending: 'clear', rebind: true, resumePrompt: 'P' }), { resumedExits: [1] })
    const clock = await begin($, on, w)
    await answer($, SENTINEL('clearing'))
    await settle(clock)
    expect(confirming(w)).toEqual(['resumed', CONFIRM])
    await clock.advance(AUTO_RETRY_MS)
    await settle(clock)
    expect(confirming(w)).toEqual(['resumed', CONFIRM, 'resumed'])
    expect(w.prompts).toEqual(['P'])
    expect(w.commands).toEqual(['clear'])
    expect(stateOf(w).pending).toBe(null)
  })

  for (const [label, fields] of [['settled', { pending: null }], ['stopped', { active: false, pending: null, stopped: 'owner pressed Stop auto' }]] as const)
    test(`a failed resumed call is not made again once the run is ${label}`, async ($, on) => {
      const w = fresh(runState({ pending: 'clear', rebind: true, resumePrompt: 'P' }), { resumedExits: [1] })
      const clock = await begin($, on, w)
      await answer($, SENTINEL('clearing'))
      await settle(clock)
      w.files[AUTO] = { text: JSON.stringify({ ...stateOf(w), ...fields }) }
      await clock.advance(AUTO_RETRY_MS)
      await settle(clock)
      expect(confirming(w)).toEqual(['resumed', CONFIRM])
      expect(callsOf(w, 'stop')).toEqual([])
      expect(w.prompts).toEqual(['P'])
    })

  test('a failed resumed call whose failure stops the run is not called again', async ($, on) => {
    const w = fresh(runState({ pending: 'clear', rebind: true, resumePrompt: 'P' }), { resumedExits: [1], failureExit: 5 })
    const clock = await begin($, on, w)
    await answer($, SENTINEL('clearing'))
    await settle(clock)
    await clock.advance(AUTO_RETRY_MS)
    await settle(clock)
    expect(confirming(w)).toEqual(['resumed', CONFIRM])
    expect(w.prompts).toEqual(['P', expect.stringMatching(/^The auto run stopped: 2 failures: the cockpit could not confirm the resume: exit 1\./)])
    expect(stateOf(w).active).toBe(false)
  })
})

// Window 1,000,000, autoCompactWindow 800,000 and handoffTokens 300,000: the
// task budget is 300,000, hard 375,000 and the final-phase limit 680,000.
const CONFIG = `${HOME}/.dforge/config.json`
const RUN_NOTE = (tokens: string, limit: string) =>
  `dforge: budget: ${tokens} of ${limit} — handoff. Finish the step in hand, record it, then hand off as reference/auto-run.md §Clears says.`
const ATTENDED_NOTE =
  'dforge: budget: 300k of 300k — handoff. Finish the task in flight through its completion line, then hand off with the dforge handoff skill. Start no new task.'
const PLAN_OF_FIVE = `# Plan\n\n${[1, 2, 3, 4, 5].map(n => `### Task ${n}: Step ${n}\n`).join('\n')}`
const ledgerOf = (done: number) =>
  [
    '# SDD ledger — plan: docs/plans/p.md',
    ...Array.from({ length: done }, (_, i) => `Task ${i + 1}: complete (commits a..b, unreviewed) — done: x; verified: y; remaining: none; discovered: none; assumptions: none`),
  ].join('\n')
const notes = (w: World) => w.rows.filter(row => row.type === 'user' && row.text.startsWith('dforge: budget:')).map(row => row.text)
const bash = ($: Parameters<TestBody>[0]) => $.tool.call({ tool: 'Bash', command: 'ls' })
const at = async ($: Parameters<TestBody>[0], w: World, tokens: number) => {
  w.tokens = tokens
  await bash($)
}
const k = (tokens: number) => `${tokens / 1000}k`
// Fast mode, as reference/fast-mode.md says it is entered: a `Process: fast` line
// the main session writes after the current prompt.
const goFast = async ($: Parameters<TestBody>[0]) => {
  await $.turn.start({ text: 'Fix the typo in the README.', turnId: 'fast-1' })
  await $.session.append({ message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: 'Process: fast — a one-line fix' }] }, door: 'response', origin: { kind: 'model' }, uuid: 'fm-1' } as never)
}
const budgeted = (run: { text: string } | null, config: Record<string, unknown> = {}, files: Record<string, { text: string }> = {}): World => {
  const w = fresh(run ?? runState())
  if (run === null) w.files = {}
  Object.assign(w.files, files, { [CONFIG]: { text: JSON.stringify({ handoffTokens: 300_000, ...config }) } })
  return w
}
// Two of five tasks left: the plan's tail.
const TAIL_FILES = { [`${ROOT}/.dforge/sdd/p/progress.md`]: { text: ledgerOf(3) }, [`${ROOT}/docs/plans/p.md`]: { text: PLAN_OF_FIVE } }

describe("auto-run-handoff-only: the run's handoff note (A11)", () => {
  for (const [phase, limit] of [
    ['execute', 300_000],
    ['plan', 375_000],
    ['spec', 375_000],
    ['finish', 375_000],
  ] as const)
    test(`A11: a run gets one handoff note at the limit of its phase's line (${phase})`, async ($, on) => {
      const w = budgeted(runState({ phase, plan: phase === 'spec' ? null : 'docs/plan.md' }))
      await begin($, on, w)
      await at($, w, limit - 1)
      expect(notes(w)).toEqual([])
      await at($, w, limit)
      expect(notes(w)).toEqual([RUN_NOTE(k(limit), k(limit))])
      await at($, w, limit + 20_000)
      await bash($)
      expect(notes(w)).toHaveLength(1)
      await at($, w, limit - 1)
      await at($, w, limit)
      expect(notes(w)).toEqual([RUN_NOTE(k(limit), k(limit)), RUN_NOTE(k(limit), k(limit))])
    })

  for (const phase of ['plan', 'spec'] as const)
    test(`A11: plan and spec get no note while the plan line says ok (${phase})`, async ($, on) => {
      const w = budgeted(runState({ phase, plan: phase === 'spec' ? null : 'docs/plan.md' }))
      await begin($, on, w)
      await at($, w, 360_000)
      await bash($)
      expect(notes(w)).toEqual([])
      expect(callsOf(w, 'due')).toEqual([])
    })

  for (const [name, fields, files] of [
    ['the final phase', { phase: 'final', plan: 'docs/plans/p.md' }, {}],
    ['execute with two tasks left', { phase: 'execute', plan: 'docs/plans/p.md' }, TAIL_FILES],
  ] as const)
    test(`A11: the tail and the final phase get the hard note once (${name})`, async ($, on) => {
      const w = budgeted(runState(fields), {}, files)
      await begin($, on, w)
      await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
      await at($, w, 360_000)
      expect(notes(w)).toEqual([])
      await at($, w, 375_000)
      expect(notes(w)).toEqual([RUN_NOTE('375k', '375k')])
      await at($, w, 380_000)
      await bash($)
      expect(notes(w)).toHaveLength(1)
    })

  for (const [name, config, enter] of [
    ['fast mode', {}, 'fast'],
    ['nudgeModel off', { nudgeModel: false }, 'plan'],
    ['no dforge skill run', {}, 'none'],
  ] as const)
    test(`A11: the note is sent in any mode (${name})`, async ($, on) => {
      const w = budgeted(runState(), config)
      await begin($, on, w)
      if (enter === 'plan') await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
      if (enter === 'fast') {
        await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
        await goFast($)
      }
      await at($, w, 300_000)
      expect(notes(w)).toEqual([RUN_NOTE('300k', '300k')])
    })

  for (const phase of ['spec', 'plan', 'execute', 'final', 'finish'])
    test(`A11: no note names a compaction and no due call is made (${phase})`, async ($, on) => {
      const w = budgeted(runState({ phase, plan: phase === 'spec' ? null : 'docs/plan.md' }))
      await begin($, on, w)
      for (const tokens of [290_000, 300_000, 360_000, 375_000, 380_000, 700_000]) await at($, w, tokens)
      expect(notes(w).length).toBeGreaterThanOrEqual(1)
      expect(notes(w).filter(text => /compact/i.test(text))).toEqual([])
      expect(callsOf(w, 'due')).toEqual([])
    })
})

describe("auto-run-handoff-only: an attended session's notes (A14)", () => {
  test("A14: an attended session's notes are unchanged", async ($, on) => {
    const w = budgeted(null)
    await begin($, on, w)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await at($, w, 299_999)
    expect(notes(w)).toEqual([])
    await at($, w, 300_000)
    expect(notes(w)).toEqual([ATTENDED_NOTE])
  })

  test('A14: an attended session in fast mode gets no note', async ($, on) => {
    const w = budgeted(null)
    await begin($, on, w)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    await goFast($)
    await at($, w, 300_000)
    await bash($)
    expect(notes(w)).toEqual([])
  })
})
