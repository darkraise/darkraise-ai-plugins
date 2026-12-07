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
// leaves a resume pending, `resumed` settles it.

const HOME = '/home/me'
const ROOT = '/home/me/code/shop'
const CWD = `${ROOT}/web`
const START_IN = (cwd: string) => ({ cwd, surface: 'terminal', isInteractive: true }) as never
const BINDING = (id: string) => `${HOME}/.claude/dforge/sessions/run/${id}.json`
const AUTO = `${ROOT}/.dforge/sdd/auto-run.json`
const SENTINEL = (stage: string) => `Stage done.\n\nAuto run: ${stage}`

type World = {
  tokens: number
  window: number
  sessionId: string
  files: Record<string, { text: string }>
  prompts: string[]
  commands: string[]
  compacts: string[]
  /** Every scripts/auto-run call: the directory it ran in, the words after the script, the exit code. */
  calls: { dir: string; words: string[]; exit: number }[]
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
        if (state.pending === 'resume') state.pending = null
        save()
        return finish(0)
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
  prompts: [],
  commands: [],
  compacts: [],
  calls: [],
  ...fields,
})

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
