import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On, RenderElement, SessionMessage } from 'claude-code'

// Acceptance tests for the hand-off-only auto run in dagents (statement A15 of
// 2026-12-07-auto-run-handoff-only-design.md), the cockpit statements (the script statements are in
// tests/dagents/auto-run-handoff-only.acceptance.test.mjs). They reach the
// cockpit only through the engine's events: the auto-run state file it reads,
// the scripts/auto-run calls it makes, the commands it runs and the prompts it
// submits. The script is simulated by its documented behaviour: `rebind` moves
// the run to the session it names and leaves a resume pending, `resumed`
// settles it; every other subcommand exits as the test sets it.

const ROOT = '/home/me/code/shop'
const CWD = `${ROOT}/web`
const START = { cwd: CWD, surface: 'terminal', isInteractive: true } as never
const SUMMARY: SessionMessage = { role: 'user', text: 'Summary.', toolUses: [] }
const AUTO = `${ROOT}/.dagents/sdd/auto-run.json`
const SENTINEL = (stage: string) => `Stage done.\n\nAuto run: ${stage}`

type World = {
  prompts: string[]
  compacts: string[]
  commands: string[]
  sessionId: string
  /** Exit codes by auto-run verb; a verb not listed exits 0. */
  exits: Record<string, number>
  /** Every scripts/auto-run call: the directory it ran in, the words after the session, the exit code. */
  calls: { dir: string; words: string[]; exit: number }[]
  autoFile: { text: string }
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

const stateOf = (w: World) => JSON.parse(w.autoFile.text) as Record<string, unknown>

function world(on: On, w: World) {
  mock.env(on, { HOME: '/home/me' })
  const clock = mock.clock(on, { now: 1_000_000 })
  const result = (exitCode: number, stdout = '') => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', (_$, e) => e as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 284_000, window: 650_000 }, rateLimits: [], cost: { usd: 1.5 } } }))
  on('settings.read', () => ({ value: { effortLevel: 'xhigh' } }))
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
    return { messages: e.messages ?? [SUMMARY] }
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
    if (e.path === AUTO) return { value: w.autoFile.text }
    if (e.path === '/home/me/.claude.json') {
      return { value: JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com', displayName: 'Me', organizationName: 'Acme', organizationRole: 'admin', billingType: 'stripe_subscription' } }) }
    }
    throw new Error('ENOENT')
  })
  on('fs.stat', (_$, e) => {
    if (e.path === AUTO) return { value: { kind: 'file', size: w.autoFile.text.length, mtimeMs: 0, isLink: false } }
    throw new Error('ENOENT')
  })
  on('fs.list', () => {
    throw new Error('ENOENT')
  })
  on('fs.write', () => ({ value: undefined }))
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '{"id":"m1"}' } }))
  on('session.append', (_$, e, next) => next(e))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_$, e) => {
    const argv = e.argv
    const script = argv.findIndex(word => word.endsWith('/scripts/auto-run'))
    if (script > 0) {
      const dir = argv[script - 1]!
      const words = argv.slice(script + 3)
      const verb = words[0] ?? ''
      const exit = w.exits[verb] ?? 0
      w.calls.push({ dir, words, exit })
      if (exit !== 0) return result(exit)
      const state = stateOf(w)
      if (verb === 'rebind') Object.assign(state, { session: words[2], pending: 'resume', rebind: false })
      if (verb === 'resumed' && state.pending === 'resume') state.pending = null
      w.autoFile.text = JSON.stringify(state)
      return result(0)
    }
    const text = argv.join(' ')
    if (text === 'node --version') return result(0, 'v24.18.0\n')
    const toplevel = /^git -C (.+) rev-parse --show-toplevel$/.exec(text)
    if (toplevel !== null) return result(0, `${toplevel[1]}\n`)
    if (text === 'git rev-parse --show-toplevel') return result(0, `${ROOT}\n`)
    if (text.startsWith('git rev-parse')) return result(0, `${ROOT}/.git\n`)
    return result(0, '# branch.oid abc1234def\n# branch.head main\n')
  })
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    if (e.component === 'PromptHint') return h(Text, {}, e.props.tail ?? '') as RenderElement
    return h(Box, { key: 'engine' }) as RenderElement
  })
  return clock
}

const fresh = (state: { text: string }, exits: Record<string, number> = {}): World => ({
  prompts: [],
  compacts: [],
  commands: [],
  sessionId: 'sess-1',
  exits,
  calls: [],
  autoFile: state,
})

/** Lets timers at the current instant fire and their work finish. */
async function settle(clock: ReturnType<typeof world>) {
  for (let i = 0; i < 10; i++) await clock.advance(1)
}

const answer = ($: Parameters<TestBody>[0], text: string) =>
  $.turn.complete({ answer: text, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as never)

describe('auto-run-handoff-only: a cleared session resumes the run from every phase (A9)', () => {
  for (const phase of ['spec', 'plan', 'execute', 'final', 'finish']) {
    test(`A9: a turn ending on the clearing line clears, rebinds and resumes in every phase (${phase})`, async ($, on) => {
      const w = fresh(runState({ phase, plan: phase === 'spec' ? null : 'docs/plan.md', pending: 'clear', rebind: true, resumePrompt: 'P' }))
      const clock = world(on, w)
      await $.session.start(START)
      await answer($, SENTINEL('clearing'))
      await settle(clock)
      expect(w.commands).toEqual(['clear'])
      expect(w.calls.map(call => call.words.join(' ')).filter(words => /^(rebind|resumed)\b/.test(words))).toEqual(['rebind --to sess-2 --run legacy', 'resumed'])
      expect(w.calls.every(call => call.dir === ROOT)).toBe(true)
      expect(w.prompts).toEqual(['P'])
      expect(stateOf(w).session).toBe('sess-2')
      expect(stateOf(w).pending).toBeNull()
    })
  }
})
