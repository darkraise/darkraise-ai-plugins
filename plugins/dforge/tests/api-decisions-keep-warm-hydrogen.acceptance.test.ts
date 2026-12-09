import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On, RenderElement } from 'claude-code'

// Acceptance test for docs/dforge/specs/2026-11-14-api-decisions-keep-warm-hydrogen-design.md
// A22: no keep-warm prompt while the session waits on the person. It reaches the cockpit only
// through the engine's events, simulated by their documented behaviour. The spec's other
// keep-warm statements (A21 to A24) are proved by the keep-warm block of cockpit-shells.test.ts.

const START = { cwd: '/home/me/code/shop/web', surface: 'terminal', isInteractive: true } as never
const CONFIG = '/home/me/.dforge/config.json'
const MIN = 60_000
const KEEP_WARM =
  'Keep-warm: background work is still running and the prompt cache is about to expire. Reply with the single line `Still waiting.` and end the turn. Start nothing and call no tool.'
const SHELL = { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7k2' }, text: 'Running in the background' }

type World = {
  prompts: string[]
  fetches: { url: string; body: Record<string, unknown> }[]
  config: Record<string, unknown>
  files: Record<string, string>
}

function world(on: On, w: World) {
  mock.env(on, { HOME: '/home/me' })
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', (_$, e) => e as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 50_000, window: 650_000 }, rateLimits: [], cost: { usd: 1.5 } } }))
  on('settings.read', () => ({ value: { effortLevel: 'xhigh' } }))
  on('tool.call', (_$, e) => (e.tool === 'Bash' ? SHELL : { result: 'ok', text: 'ok' }) as never)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'agent-1' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$, e) => {
    w.prompts.push(e.text)
    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('session.detach', (_$, e) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('config.list', () => ({ value: [] }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.close', () => ({ value: undefined }) as never)
  on('ui.panes', () => ({ value: [] }))
  on('session.compact', (_$, e) => ({ messages: e.messages ?? [] }))
  on('command.run', () => ({ text: '' }) as never)
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('session.cwd', () => ({ value: '/home/me/code/shop/web' }))
  on('session.repo', () => ({ value: { root: '/home/me/code/shop', remote: null, internal: false, name: null } }))
  on('session.model', () => ({ value: 'claude-opus-5-5[1m]' }))
  const allFiles = () => ({ ...w.files, [CONFIG]: JSON.stringify(w.config) })
  on('fs.exists', (_$, e) => ({ value: e.path in allFiles() }))
  on('fs.read', (_$, e) => {
    const text = (allFiles() as Record<string, string | undefined>)[e.path]
    if (text !== undefined) return { value: text }
    if (e.path === '/home/me/.claude.json') {
      return { value: JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com', displayName: 'Me', organizationName: 'Acme', organizationRole: 'admin', billingType: 'stripe_subscription' } }) }
    }
    throw new Error('ENOENT')
  })
  on('fs.stat', (_$, e) => {
    const text = (allFiles() as Record<string, string | undefined>)[e.path]
    if (text === undefined) throw new Error('ENOENT')
    return { value: { kind: 'file', size: text.length, mtimeMs: 0, isLink: false } }
  })
  on('fs.list', () => {
    throw new Error('ENOENT')
  })
  on('fs.write', () => ({ value: undefined }))
  on('http.fetch', (_$, e) => {
    w.fetches.push({ url: e.url, body: JSON.parse(String(e.init?.body ?? '{}')) as Record<string, unknown> })
    return { value: { status: 200, ok: true, headers: {}, text: '{"id":"m1"}' } }
  })
  on('session.append', (_$, e, next) => next(e))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_$, e) => {
    const argv = e.argv.join(' ')
    const result = (exitCode: number, stdout = '') => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (argv.includes('/scripts/auto-run ')) return result(0)
    if (argv === 'node --version') return result(0, 'v24.18.0\n')
    const toplevel = /^git -C (.+) rev-parse --show-toplevel$/.exec(argv)
    if (toplevel !== null) return result(0, `${toplevel[1]}\n`)
    if (argv === 'git rev-parse --show-toplevel') return result(0, '/home/me/code/shop\n')
    if (argv.startsWith('git rev-parse')) return result(0, '/home/me/code/shop/.git\n')
    return result(0, '# branch.oid abc1234def\n# branch.head main\n')
  })
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    if (e.component === 'PromptHint') return h(Text, {}, e.props.tail ?? '') as RenderElement
    return h(Box, { key: 'engine' }) as RenderElement
  })
  return clock
}

const fresh = (config: Record<string, unknown>): World => ({ prompts: [], fetches: [], config, files: {} })
const keepWarmsOf = (w: World) => w.prompts.filter(one => one === KEEP_WARM)

// A turn that sends a command to the background and ends with the command still running.
async function beginWaiting($: Parameters<TestBody>[0], command = 'npm test') {
  await $.session.start(START)
  await $.turn.start({ text: 'run it', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command, run_in_background: true } as never)
  await $.turn.complete({ answer: 'Started it.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
}

describe('api-decisions-keep-warm-hydrogen: keep-warm', () => {
  test('A22: no keep-warm prompt while the session waits on the person', { timeoutMs: 30_000 }, async ($, on) => {
    const w = fresh({ keepWarm: 50 })
    on('tool.check', (_$, e, next) => (e.tool_use_id === 'toolu_9' ? { decision: 'ask' } : next(e)))
    const clock = world(on, w)
    await beginWaiting($)
    await $.turn.start({ text: 'list the files', turnId: 't2' })
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9' })
    await clock.advance(100 * MIN)
    expect(keepWarmsOf(w)).toHaveLength(0)
    await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9' } as never)
    await $.turn.complete({ answer: 'Listed.', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await clock.advance(51 * MIN)
    expect(keepWarmsOf(w)).toHaveLength(1)
  })
})
