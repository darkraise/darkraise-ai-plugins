// The world and fixtures the cockpit test files share.
import { mock, test } from 'claude-code/testing'
import type { CommandRunInput, On, RenderElement, RenderSurface, SessionMeasureInput, SessionMessage } from 'claude-code'
import type { ActivityInput, Run } from '../hooks/cockpit/lib'
import type { SettingsFile } from '../hooks/cockpit/config'
import { SCHEMA, settingWritten } from '../hooks/cockpit/config'
export const SURFACES = ['terminal', 'desktop'] as const
export const runsText = (runs: Run[]) => runs.map(one => one.text).join('')
// Every Box's text, its strings joined: a desktop row's left and right halves
// are Boxes of their own, and the engine keeps no key on a Text.
export const boxTexts = async (ui: { findAll: (query: { type: string }) => Promise<{ text: string }[]> }) => (await ui.findAll({ type: 'Box' })).map(one => one.text)
export const BAND = {
  plugin: 'dforge',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 100, scroll: { offset: 0, bodyRows: 3 }, view: {} },
} as const
export const HINT = {
  plugin: 'dforge',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const
export const PANE = {
  plugin: 'dforge',
  component: 'Pane',
  requestId: 'dforge',
  props: { title: 'Cockpit', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
// Where a minimized cockpit draws: above the prompt.
export const minimized = (surface: (typeof SURFACES)[number], viewport = { columns: 120, rows: 40, isFullscreen: false }) => ({ ...BAND, surface, viewport })
export const PORCELAIN = '# branch.oid abc1234def\n# branch.head feat/pane\n# branch.ab +2 -1\n1 .M N... 100644 100644 100644 a b src/a.ts\n? notes.md\n'

// The /context breakdown, as a summary estimate answers it.
export const BREAKDOWN = {
  categories: [
    { name: 'Messages', tokens: 180_000, kind: 'used', color: '', isDeferred: false },
    { name: 'System tools', tokens: 38_000, kind: 'used', color: '', isDeferred: false },
    { name: 'Free space', tokens: 300_000, kind: 'free', color: '', isDeferred: false },
  ],
  isAutoCompactEnabled: true,
  autoCompactThreshold: 604_000,
  totalTokens: 218_000,
} as never
export const INLINE = { ...PANE, props: { ...PANE.props, placement: 'inline', bodyColumns: 100 } } as const
export const MEASURE: SessionMeasureInput = {
  context: { tokens: 284_000, window: 650_000 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 23 },
    { kind: 'seven_day', percentUsed: 61 },
  ],
  cost: { usd: 1.5 },
  changed: ['context', 'rateLimits'],
}

// The person typing /dforge:cockpit at a wide fullscreen terminal.
export const COCKPIT: CommandRunInput = {
  command: 'dforge:cockpit',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
}

// A terminal session starting in the repository.
export const START = { cwd: '/home/me/code/shop/web', surface: 'terminal', isInteractive: true } as never

// Handoff notes as scripts/next-step writes them: a next session to start, or none.
export const RESUMABLE = [
  '# Handoff',
  '',
  '## Next session',
  '',
  '**Status:** Plan `docs/dforge/plans/2026-10-14-band.md`: 3 of 6 tasks complete.',
  '**Next:** Task 4 — wire the band into the pane.',
  '',
  'Launch in `/home/me/code/shop`:',
  '',
  '```',
  'claude --model opus',
  '```',
  '',
  'Paste as the first prompt:',
  '',
  '```',
  'Execute docs/dforge/plans/2026-10-14-band.md.',
  '```',
  '',
  '## State',
  '',
  'Worktree: /home/me/code/shop-wt',
  '',
].join('\n')
export const FINISHED = '# Handoff\n\n## Next session\n\n**Status:** Plan `docs/dforge/plans/x.md` is complete.\n**Next:** Nothing — the plan records no follow-on work.\n'
export const BLOCKED =
  '# Handoff\n\n## Next session\n\n**Status:** Plan `docs/dforge/plans/x.md`: 2 of 5 tasks complete; Task 3 is BLOCKED (needs a key).\n**Next:** Your human partner decides: needs a key.\n'

export const UNFENCED = RESUMABLE.replace('```\nExecute docs/dforge/plans/2026-10-14-band.md.\n```\n', 'Execute the plan.\n')
export const REGISTER = '/home/me/code/shop/docs/dforge/registers/r.md'
/** A `next-step --print --handoff` run that fails: the cockpit falls back on the stored note. */
export const FAILED = { exitCode: 1, stdout: '' }
export function registerPrompt(names: string): string {
  return `Continue the work recorded in ${names}: 1 rows are open (#2 item 2). Rule on the open rows with dforge:brainstorming.`
}
/** A next-step handoff for a finished plan whose register still had rows to rule on. */
export function rulingHandoff(): string {
  return [
    '# Handoff',
    '',
    '## Next session',
    '',
    '**Status:** Plan `docs/dforge/plans/x.md` is complete.',
    '**Next:** Register rows still open (1) in `docs/dforge/registers/r.md`: #2 item 2.',
    '',
    'Paste as the first prompt:',
    '',
    '```',
    registerPrompt('`docs/dforge/registers/r.md`'),
    '```',
    '',
  ].join('\n')
}
/** A register whose rows carry these states, in order. */
export function register(states: string[]): string {
  const rows = states.map((state, i) => `| ${i + 1} | item ${i + 1} | - | - | ${state} | - |`)
  return ['# Register', '', '**Source:** test', '**Covers:** -', '', '| # | Item | Assigned | Acceptance | State | Note |', '|---|---|---|---|---|---|', ...rows, ''].join('\n')
}

// What a compaction leaves: one row standing for the conversation.
export const SUMMARY: SessionMessage = { role: 'user', text: 'Summary.', toolUses: [] }

export const CONFIG = '/home/me/.dforge/config.json'

/** A settings file holding these values, as files for signedIn. */
export function configured(values: Record<string, unknown>): NonNullable<World['files']> {
  return { [CONFIG]: { text: JSON.stringify(values) } }
}

export type World = {
  tokens: number | undefined
  window?: number
  startedAt?: number
  settings?: Record<string, unknown>
  /** What the user's own Claude settings file holds, when it differs from the merged `settings`. */
  userSettings?: Record<string, unknown>
  /** Each dforge-config command the plugin runs, as one line. */
  runs?: string[]
  /** Every command the plugin runs, as one line. */
  processRuns?: string[]
  /** What the workflow guard's standalone check answers; unset, the fallback answer (exit 0). */
  guardOut?: { exitCode: number; stdout: string }
  /** The workflow guard's check cannot start (no node), or outruns its timeout. */
  guardFails?: 'missing' | 'timeout'
  /** dforge-config refuses, as on a Claude settings file it cannot parse. */
  isDforgeConfigRefusing?: boolean
  /** How many claude-restore writes the engine misses, as one landing right after its own save. */
  missedRestores?: number
  /** The session refuses every row the plugin appends. */
  isAppendFailing?: boolean
  /** The engine cannot report the session's usage. */
  isUsageFailing?: boolean
  toasts?: string[]
  notes?: string[]
  env?: Record<string, string>
  /** The API keys dforge-config holds, by budget; undefined, key-status fails. */
  apiKeys?: Record<string, string>
  /** Files the plugin reads, by path, with their modification time. */
  files?: Record<string, { text: string; mtimeMs?: number; kind?: 'file' | 'dir' | 'other'; isLink?: boolean }>
  /** Paths whose stat rejects; the kit drops the code, so the mod sees a rejection with none. */
  statErrors?: Record<string, string>
  /** What the plugin writes, by path. */
  written?: Record<string, string>
  /** The next write to each path lands only once its gate settles, as a write held open would. */
  writeGates?: Record<string, Promise<void>>
  /** Each request the plugin sends through $.http.fetch. */
  prompts?: string[]
  fetches?: { url: string; method: string; body: Record<string, unknown> }[]
  /** Every fetch rejects, its message naming the URL as a host's might. */
  isFetchFailing?: boolean
  /** Every fetch stays unanswered, as on a stalled connection. */
  isFetchHanging?: boolean
  /** Each fetch is answered only once this settles, as over a slow connection. */
  fetchGate?: Promise<void>
  /** The first fetch answers 429 with this body; the next ones succeed. */
  rateLimitBody?: string
  /** How Claude Code answers the pane opening; placed unless said. */
  open?: { isPlaced: true } | { isPlaced: false; reason: string }
  opened?: string[]
  /** The rows each pane open asked for; undefined asks for the full pane. */
  openedRows?: (number | undefined)[]
  /** Each pane the plugin closes, by id. */
  closed?: string[]
  isPaneShut?: boolean
  /** The /config row "Enable Remote Control for all sessions"; absent unless said. */
  remoteControl?: string
  /** What `$.session.surfaces()` answers; the terminal alone unless said. */
  surfaces?: RenderSurface[]
  /** Tools that answer in their own way, by name. */
  tools?: Record<string, () => Promise<{ result: unknown; text: string }> | { result: unknown; text: string }>
  /** ~/.dforge/config.json's values; set, HOME is /home/me and world answers reads of the file. */
  config?: Record<string, unknown>
  /** Every write fails, as on a read-only file system. */
  isReadOnly?: boolean
  /** The session id `$.session.id()` answers; `sess-1` unless said. A /clear sets `sess-2`. */
  sessionId?: string
  /** Each compaction the engine runs, as `<trigger>:<instructions>`. */
  compacts?: string[]
  /** Every compaction is vetoed, as a PreCompact hook would. */
  isCompactVetoed?: boolean
  isCompactRefused?: boolean
  /** Each slash command the plugin runs, as typed. */
  commands?: string[]
  /** Slash commands that refuse to run, by name. */
  refusedCommands?: string[]
  /** How many prompt submissions fail before one goes through. */
  submitFailures?: number
  /** Each scripts/auto-run call, after the script's path. */
  autoRuns?: string[]
  /** The session transcript's text, which the cockpit reads the tail of. */
  transcript?: string
  /** The exit code of an auto-run command, by its command word; 0 unless said. */
  autoRunExits?: Record<string, number>
  /** The auto-run state file the fake script updates, as the real one would. */
  autoFile?: { text: string }
  /** The state file by the directory an auto-run call runs in; set, a call elsewhere updates none. */
  autoFileAt?: Record<string, { text: string }>
  /** What `auto-run cd-prefix` prints; empty unless said. */
  cdPrefixOut?: string
  /** What `auto-run due` answers from: at or past the limit with nothing pending it books a compaction (exit 6); unset, it prints nothing. */
  /** What `darkmem-config.mjs --mode` answers; `missing` rejects as a missing node does. Git porcelain with exit 0 unless said. */
  modeOut?: { exitCode: number; stdout: string; stderr: string } | 'missing' | 'rejects' | 'timeout'
  /** The directory each `--mode` call names. */
  modeRuns?: string[]
  /** The primary checkout `git rev-parse --git-common-dir` points into; the session's repository unless said. */
  primary?: string
  /** The agent ids the spawns get, in turn; `agent-1` once they run out. */
  agentIds?: string[]
  /** `node --version` cannot start, as on a machine without node. */
  isNodeMissing?: boolean
  /** What the session has cost, in dollars; 1.5 unless said. */
  usd?: number
  /** Runs inside each `command.run`, given the command word and its arguments, before it answers. */
  onCommand?: (command: string, args: string) => void
  /** The rate-limit windows `$.session.usage()` answers; none unless said. */
  rateLimits?: { kind: string; percentUsed: number; resetsAt?: string }[]
  /** The name of each command the plugin registers. */
  registered?: string[]
  /** Reading the user settings rejects. */
  isUserSettingsUnreadable?: boolean
  /** How long each compaction takes, in the clock's milliseconds; at once unless said. */
  compactMs?: number
  /** How long each slash command takes, in the clock's milliseconds; at once unless said. */
  commandMs?: number
  /** `git status` outruns its timeout, or cannot start. */
  gitStatusOut?: 'timeout' | 'missing'
  /** `git status` answers only once this settles, as in a large repository. */
  gitGate?: Promise<void>
  /** One gate per `git status`, in turn, each answering what `porcelain` held when it started. */
  gitGates?: Promise<void>[]
  /** What a gated `git status` prints; PORCELAIN unless said. */
  porcelain?: string
  /** `hostname` answers only once this settles. */
  hostGate?: Promise<void>
  /** Each git command the plugin runs, as one line. */
  gitRuns?: string[]
  /** What `git rev-parse --git-common-dir` answers; `<primary>/.git` unless said. */
  commonDir?: string
  /** The session's git dir the worktree probe reads; `commonDir` unless said. */
  gitDir?: string
  /** The session's top level the worktree probe reads; the primary unless said. */
  gitTop?: string
  /** What `git rev-parse --show-superproject-working-tree` prints; empty unless said. */
  superproject?: string
  /** The worktree probe's exit code; 0 unless said. */
  probeExit?: number
  /** What `git worktree list --porcelain` names. */
  worktrees?: string[]
  /** What `git rev-parse --show-toplevel` answers in the session's directory: the work tree it is in; the session repository's unless said. */
  checkout?: string
  /** Runs inside each scripts/auto-run call, given its command word, before the call answers. */
  onAutoRun?: (word: string) => unknown
  /** How many `$.session.id()` calls fail before one answers. */
  sessionIdFailures?: number
  /** Each `$.session.id()` call answers only once this settles. */
  sessionIdGate?: Promise<void>
  /** Runs after each settings read has taken its answer, given the source it named. */
  afterSettingsRead?: (source: string | undefined) => void
  /** The draft the person's prompt box holds; empty unless said. */
  draft?: string
  /** What each `next-step --print --handoff` run answers, in turn: an exit and its output, `timeout`, or `hang` (never settles); once they run out, the named handoff's Next session block as stored. */
  nextStepOuts?: ({ exitCode: number; stdout: string } | 'timeout' | 'hang')[]
  /** The directory each `next-step --print --handoff` run is given. */
  nextStepRuns?: string[]
  /** The handoff each `next-step --print --handoff` run names. */
  nextStepHandoffs?: string[]
  /** The sessions `handoff list` judges live; every other claimant is gone. */
  liveSessions?: string[]
  /** What `handoff list` answers in place of the listing built from `files`. */
  handoffListOut?: { exitCode: number; stdout: string }
}

// The primary checkout every world's repository has.
export const PRIMARY = '/home/me/code/shop'

// What `handoff list [--checkout] DIR` prints for `files`: each handoff under
// DIR's state directory (every checkout's, without --checkout), with its key,
// marker kind, age and the claim the primary's claims directory holds.
export function handoffListing(w: World, argv: readonly string[], now: number): string {
  const dir = argv[argv.length - 1] ?? ''
  const isOne = argv.includes('--checkout')
  const rows: string[] = []
  for (const [path, file] of Object.entries(w.files ?? {})) {
    const match = /^(.*)\/\.dforge\/handoff\/([^/]+)\.md$/.exec(path)
    if (match === null || (file.kind ?? 'file') !== 'file' || (isOne && match[1] !== dir)) continue
    const key = match[2]!
    const kind = /<!-- next-step: .*?\bkind=(\S+)/.exec(file.text)?.[1] ?? 'none'
    const session = /^session=(\S+)/m.exec(w.files?.[`${w.primary ?? PRIMARY}/.dforge/handoff/claims/${key}`]?.text ?? '')?.[1]
    const claim = session === undefined ? 'unclaimed' : `claimed ${session.slice(0, 8)} ${w.liveSessions?.includes(session) ? 'live' : 'gone'}`
    rows.push([path, key, kind, Math.floor((now - (file.mtimeMs ?? 0)) / 1000), claim].join('\t'))
  }
  return rows.map(row => `${row}\n`).join('')
}

// What `next-step --print --handoff FILE` prints for a note it finds current:
// the Next session block of FILE as stored, ending on the marker it read (one
// carrying the file's time when it has none); exit 6 without the block.
export function storedBlock(w: World, handoff: string): { exitCode: number; stdout: string } {
  const found = w.files?.[handoff]
  const lines = found?.text.split('\n') ?? []
  const start = lines.indexOf('## Next session')
  if (found === undefined || start < 0) return { exitCode: 6, stdout: '' }
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  const block = lines.slice(start, end < 0 ? undefined : end)
  while (block.at(-1) === '') block.pop()
  if (!block.some(line => line.startsWith('<!-- next-step: '))) block.push(`<!-- next-step: kind=none subject=- at=${Math.floor((found.mtimeMs ?? 0) / 1000)} -->`)
  return { exitCode: 0, stdout: `${block.join('\n')}\n` }
}

// The engine beneath the plugin: a context of `w.tokens` (read on each call,
// so a test moves it) in a 650k window, every tool call answered, every toast
// and every row the plugin appends recorded in `w.notes`.
/** Records each turn.step request as it reaches the engine: its model, effort and loop. */
export function sentSteps(on: On): { model: string; effort?: unknown; agentId?: string }[] {
  const sent: { model: string; effort?: unknown; agentId?: string }[] = []
  on('turn.step', async function* (_$, e) {
    sent.push({ model: e.model, ...(e.effort === undefined ? {} : { effort: e.effort }), ...(e.agentId === undefined ? {} : { agentId: e.agentId }) })
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null } as never
  })
  return sent
}

/** Reads a streaming call to its end. */
export async function drain(stream: AsyncIterable<unknown>) {
  for await (const _ of stream) void _
}

export function world(on: On, w: World) {
  mock.env(on, { ...(w.config === undefined ? {} : { HOME: '/home/me' }), ...(w.env ?? {}) })
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', (_$, e) => {
    w.registered?.push(e.name)
    return { value: undefined } as never
  })
  on('session.start', (_$, e) => e as never)
  on('session.usage', (_$, e) => {
    if (w.isUsageFailing) throw new Error('usage unavailable')
    return {
      value: {
        startedAt: w.startedAt ?? 0,
        context: {
          tokens: w.tokens,
          window: w.window ?? 650_000,
          ...(e.breakdown === undefined ? {} : { breakdown: BREAKDOWN }),
        },
        rateLimits: w.rateLimits ?? [],
        cost: { usd: w.usd ?? 1.5 },
      },
    }
  })
  on('settings.read', (_$, e) => {
    if (e?.source === 'user' && w.isUserSettingsUnreadable) throw new Error('EACCES: the user settings cannot be read')
    const value = e?.source === 'user' && w.userSettings !== undefined ? w.userSettings : (w.settings ?? {})
    w.afterSettingsRead?.(e?.source)
    return { value }
  })
  on('tool.call', (_$, e) => w.tools?.[String(e.tool)]?.() ?? { result: 'ok', text: 'ok' })
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: w.agentIds?.shift() ?? 'agent-1' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$, e) => {
    if ((w.submitFailures ?? 0) > 0) {
      w.submitFailures = (w.submitFailures ?? 1) - 1
      throw new Error('busy')
    }
    w.prompts?.push(e.text)
    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: w.draft ?? '', cursor: (w.draft ?? '').length } }))
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('session.detach', (_$, e) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: w.surfaces ?? ['terminal'] }))
  on('config.list', () => ({
    value:
      w.remoteControl === undefined
        ? []
        : [{ key: 'remoteControl', label: 'Enable Remote Control for all sessions', kind: 'choice', value: w.remoteControl, provider: { kind: 'engine' }, isLocked: false }],
  }) as never)
  on('ui.open', (_$, e) => {
    w.opened?.push(e.id)
    w.openedRows?.push(e.rows)
    return { value: w.open ?? { isPlaced: true } }
  })
  on('ui.close', (_$, e) => {
    w.closed?.push(e.id)
    return { value: undefined } as never
  })
  on('session.compact', (_$, e) => {
    w.compacts?.push(`${e.trigger}:${(e as { instructions?: string }).instructions ?? ''}`)
    if (w.isCompactRefused) throw new Error('Not enough messages to compact.')
    const done = w.isCompactVetoed ? ({ skip: 'vetoed' } as never) : { messages: e.messages ?? [SUMMARY] }
    return w.compactMs === undefined ? done : clock.sleep(w.compactMs).then(() => done)
  })
  on('command.run', (_$, e) => {
    if (w.refusedCommands?.includes(e.command)) throw new Error(`/${e.command} refused`)
    w.commands?.push(e.args === '' ? `/${e.command}` : `/${e.command} ${e.args}`)
    w.onCommand?.(e.command, e.args)
    if (e.command === 'clear') w.sessionId = 'sess-2'
    if (e.command === 'model' && w.userSettings !== undefined) w.userSettings = { ...w.userSettings, model: e.args }
    if (e.command === 'effort' && w.userSettings !== undefined) {
      w.userSettings = { ...w.userSettings, modelSettings: { ...(w.userSettings.modelSettings as object | undefined), 'claude-sonnet-5-5': { effortLevel: e.args } } }
    }
    return (w.commandMs === undefined ? { text: '' } : clock.sleep(w.commandMs).then(() => ({ text: '' }))) as never
  })
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('process.run', (_$, e) => {
    const argv = e.argv.join(' ')
    w.processRuns?.push(argv)
    if (w.guardFails !== undefined && (e.argv[1] ?? '').endsWith('/scripts/workflow-guard.mjs')) {
      return {
        deny:
          w.guardFails === 'missing'
            ? 'dforge: $.process.run(node) failed to start: ENOENT: Executable not found in $PATH: "node"'
            : 'dforge: $.process.run(node) aborted: still running after 5000ms',
      }
    }
    if (w.guardOut !== undefined && (e.argv[1] ?? '').endsWith('/scripts/workflow-guard.mjs')) {
      return { value: { ...w.guardOut, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'bash' && e.argv[1] === '-c' && (e.argv[5] ?? '').endsWith('/scripts/handoff') && e.argv[6] === 'list') {
      const { exitCode, stdout } = w.handoffListOut ?? { exitCode: 0, stdout: handoffListing(w, e.argv, clock.now()) }
      return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'bash' && e.argv[1] === '-c' && (e.argv[5] ?? '').endsWith('/scripts/next-step')) {
      w.nextStepRuns?.push(e.argv[4] ?? '')
      const handoff = e.argv[e.argv.indexOf('--handoff') + 1] ?? ''
      w.nextStepHandoffs?.push(handoff)
      const out = w.nextStepOuts?.shift()
      if (out === 'hang') return new Promise<never>(() => undefined)
      if (out === 'timeout') return { deny: 'dforge: $.process.run(bash) aborted: still running after 20000ms' }
      const { exitCode, stdout } = out ?? storedBlock(w, handoff)
      return { value: { exitCode, stdout, stderr: exitCode === 0 ? '' : 'next-step: failed\n', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv.includes('tail -c 262144 -- ')) {
      const text = w.transcript
      return { value: { exitCode: text === undefined ? 1 : 0, stdout: text ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const script = '/scripts/auto-run '
    if (argv.includes(script)) {
      const call = argv.slice(argv.indexOf(script) + script.length)
      w.autoRuns?.push(call)
      const words = call.split(' ')
      const word = words[2] ?? ''
      let exitCode = w.autoRunExits?.[word] ?? 0
      let stdout = word === 'cd-prefix' ? (w.cdPrefixOut ?? '') : ''
      const autoFile = w.autoFileAt === undefined ? w.autoFile : w.autoFileAt[e.argv[4] ?? '']
      if (autoFile !== undefined) {
        const state = JSON.parse(autoFile.text) as Record<string, unknown>
        if (exitCode === 0 && word === 'compacted') state.compactions = Number(state.compactions) + 1
        if (exitCode === 0 && word === 'clear') Object.assign(state, { pending: 'clear', rebind: true })
        if (exitCode === 0 && word === 'rebind') Object.assign(state, { session: words[4], pending: 'resume' })
        if (exitCode === 0 && word === 'resumed' && state.pending === 'resume') state.pending = null
        if (exitCode === 0 && word === 'stop') Object.assign(state, { active: false, stopped: call.split(' --reason ')[1] ?? null, pending: null })
        if (exitCode === 5 && word === 'failure') Object.assign(state, { active: false, stopped: 'the cockpit could not clear twice', pending: null })
        if (exitCode === 0 && word === 'stalled') Object.assign(state, { stalls: Number(state.stalls ?? 0) + 1, stalledAt: Math.floor(clock.now() / 1000) })
        if (exitCode === 5 && word === 'stalled') Object.assign(state, { active: false, stopped: '3 stalls without a completed task', pending: null })
        autoFile.text = JSON.stringify(state)
      }
      const answer = { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      const during = w.onAutoRun?.(word)
      return during instanceof Promise ? during.then(() => answer) : answer
    }
    if (argv.includes('/scripts/lib/dforge-config.mjs ')) {
      w.runs?.push(argv)
      const ok = (stdout: string, exitCode = 0, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
      if (e.argv.includes('key-status')) {
        if (w.apiKeys === undefined) return ok('', 1, 'dforge-config: /home/me/.dforge/api-keys.json is not valid JSON; fix or remove it\n')
        const keys = w.apiKeys
        return ok(`${JSON.stringify(Object.fromEntries(['anthropic', 'openai', 'agentrouter'].map(id => [id, keys[id] === undefined ? null : `…${keys[id]!.slice(-4)}`])))}\n`)
      }
      if (e.argv.includes('key-set')) {
        const id = e.argv[e.argv.length - 1]!
        const text = (e.init?.stdin ?? '').trim()
        if (/\s/.test(text)) return ok('', 2, 'dforge-config: not an API key: it holds spaces or control characters, or runs past 4096 characters\n')
        w.apiKeys ??= {}
        if (text === '') delete w.apiKeys[id]
        else w.apiKeys[id] = text
        return ok('')
      }
      const restore = e.argv[e.argv.indexOf('claude-restore') + 1]
      if (e.argv.includes('claude-restore') && !w.isDforgeConfigRefusing && w.userSettings !== undefined) {
        if ((w.missedRestores ?? 0) > 0) w.missedRestores = (w.missedRestores ?? 0) - 1
        else {
          const next: Record<string, unknown> = { ...w.userSettings }
          for (const [key, value] of Object.entries(JSON.parse(restore!) as Record<string, unknown>)) {
            if (value === null) delete next[key]
            else next[key] = value
          }
          w.userSettings = next
        }
      }
      // A dforge-target set rewrites the settings file as the cockpit's own
      // fallback write would, and fails as that write does.
      const at = e.argv.indexOf('set')
      const setKey = at < 0 ? undefined : e.argv[at + 1]
      const setSpec = setKey === undefined ? undefined : SCHEMA[setKey]
      if (setKey !== undefined && setSpec !== undefined && setSpec.target !== 'claude') {
        if (w.isNodeMissing) return { deny: 'dforge: $.process.run(node) failed to start: ENOENT: Executable not found in $PATH: "node"' }
        if (w.isReadOnly) return { value: { exitCode: 1, stdout: '', stderr: 'dforge-config: EROFS: read-only file system\n', isStdoutTruncated: false, isStderrTruncated: false } }
        const text = e.argv[at + 2] ?? ''
        const value = setSpec.type === 'boolean' ? text === 'true' : setSpec.type === 'number' ? Number(text) : text
        const current = w.written?.[CONFIG] ?? w.files?.[CONFIG]?.text ?? (w.config === undefined ? '{}' : JSON.stringify(w.config))
        const next = settingWritten(SCHEMA, JSON.parse(current) as SettingsFile, setKey, value)
        if (w.written !== undefined) w.written[CONFIG] = `${JSON.stringify(next, null, 2)}\n`
        else w.config = next
        if (w.files?.[CONFIG] !== undefined) w.files[CONFIG].text = JSON.stringify(next)
      }
      const stderr = w.isDforgeConfigRefusing ? 'dforge-config: /home/me/.claude/settings.json is not valid JSON; fix or remove it\n' : ''
      return { value: { exitCode: w.isDforgeConfigRefusing ? 1 : 0, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv.includes('/scripts/lib/darkmem-config.mjs ')) {
      w.modeRuns?.push(e.argv[e.argv.length - 1] ?? '')
      if (w.modeOut === 'missing') {
        return clock.advance(5_000).then(() => ({ deny: 'dforge: $.process.run(node) failed to start: ENOENT: Executable not found in $PATH: "node"' }))
      }
      if (w.modeOut === 'rejects') return { deny: 'the engine refused to start the process' }
      if (w.modeOut === 'timeout') return { deny: 'dforge: $.process.run(node) aborted: still running after 5000ms' }
      const out = w.modeOut ?? { exitCode: 0, stdout: PORCELAIN, stderr: '' }
      return { value: { ...out, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv === 'node --version') {
      if (w.isNodeMissing) return { deny: 'dforge: $.process.run(node) failed to start: ENOENT: Executable not found in $PATH: "node"' }
      return { value: { exitCode: 0, stdout: 'v24.18.0\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv.startsWith('git --no-optional-locks') && w.gitStatusOut === 'timeout') return { deny: 'dforge: $.process.run(git) aborted: still running after 3000ms' }
    if (argv.startsWith('git --no-optional-locks') && w.gitStatusOut === 'missing') return { deny: 'dforge: $.process.run(git) failed to start: ENOENT' }
    if (argv.startsWith('git --no-optional-locks') && (w.gitGate !== undefined || (w.gitGates?.length ?? 0) > 0)) {
      w.gitRuns?.push(argv)
      const stdout = w.porcelain ?? PORCELAIN
      return (w.gitGates?.shift() ?? w.gitGate)!.then(() => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    }
    if (argv.startsWith('git ')) w.gitRuns?.push(argv)
    const common = w.commonDir ?? `${w.primary ?? '/home/me/code/shop'}/.git`
    if (argv === 'git rev-parse --path-format=absolute --git-dir --git-common-dir --show-toplevel') {
      const exitCode = w.probeExit ?? 0
      const stdout = exitCode === 0 ? `${w.gitDir ?? common}\n${common}\n${w.gitTop ?? w.primary ?? '/home/me/code/shop'}\n` : ''
      return { value: { exitCode, stdout, stderr: exitCode === 0 ? '' : 'fatal: not a git repository\n', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv === 'git rev-parse --show-superproject-working-tree') {
      return { value: { exitCode: 0, stdout: w.superproject === undefined ? '' : `${w.superproject}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    // A directory is a work tree when the common directory is its .git: a
    // primary checkout is; a submodule's modules directory is not.
    const toplevel = /^git -C (.+) rev-parse --show-toplevel$/.exec(argv)
    if (toplevel !== null) {
      const isTree = `${toplevel[1]}/.git` === common
      return {
        value: {
          exitCode: isTree ? 0 : 128,
          stdout: isTree ? `${toplevel[1]}\n` : '',
          stderr: isTree ? '' : 'fatal: not a git repository (or any of the parent directories): .git\n',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (argv === 'git rev-parse --show-toplevel') {
      return { value: { exitCode: 0, stdout: `${w.checkout ?? '/home/me/code/shop'}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv === 'git worktree list --porcelain') {
      const stdout = (w.worktrees ?? []).map(dir => `worktree ${dir}\nHEAD 1234567\nbranch refs/heads/work\n`).join('\n')
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const stdout = argv === 'hostname' ? 'devbox\n' : argv.startsWith('git rev-parse') ? `${common}\n` : PORCELAIN
    const answer = { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    return argv === 'hostname' && w.hostGate !== undefined ? w.hostGate.then(() => answer) : answer
  })
  on('session.id', () => {
    if ((w.sessionIdFailures ?? 0) > 0) {
      w.sessionIdFailures = (w.sessionIdFailures ?? 1) - 1
      throw new Error('no session id')
    }
    const answer = () => ({ value: w.sessionId ?? 'sess-1' })
    return w.sessionIdGate === undefined ? answer() : w.sessionIdGate.then(answer)
  })
  on('fs.stat', (_$, e) => {
    const code = w.statErrors?.[e.path]
    if (code !== undefined) throw Object.assign(new Error(code), { code })
    const file = w.files?.[e.path]
    if (file === undefined) throw new Error('ENOENT')
    return { value: { kind: file.kind ?? 'file', size: file.text.length, mtimeMs: file.mtimeMs ?? 0, isLink: file.isLink ?? false } }
  })
  on('fs.list', (_$, e) => {
    const prefix = `${e.path}/`
    const names = new Set(
      Object.keys(w.files ?? {})
        .filter(path => path.startsWith(prefix))
        .map(path => path.slice(prefix.length).split('/')[0] ?? ''),
    )
    if (names.size === 0) throw new Error('ENOENT')
    return { value: [...names].map(name => ({ name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.write', (_$, e) => {
    if (w.isReadOnly) throw new Error('EROFS: read-only file system')
    const gate = w.writeGates?.[e.path]
    if (gate !== undefined) {
      delete w.writeGates![e.path]
      return gate.then(() => {
        if (w.written !== undefined) w.written[e.path] = e.text
        return { value: undefined }
      })
    }
    if (w.written !== undefined) w.written[e.path] = e.text
    return { value: undefined }
  })
  on('fs.exists', (_$, e) => ({ value: (w.config !== undefined && e.path === CONFIG) || e.path in (w.written ?? {}) || e.path in (w.files ?? {}) }))
  if (w.config !== undefined) {
    on('fs.read', (_$, e) => {
      if (e.path === CONFIG) return { value: w.written?.[CONFIG] ?? JSON.stringify(w.config) }
      throw new Error('ENOENT')
    })
  }
  on('http.fetch', (_$, e) => {
    const body = e.init?.body ?? '{}'
    if (typeof body !== 'string') throw new Error(`expected a text body for ${e.url}`)
    w.fetches?.push({ url: e.url, method: e.init?.method ?? 'GET', body: JSON.parse(body) as Record<string, unknown> })
    if (w.isFetchFailing) return { deny: `fetch failed for ${e.url}` }
    if (w.isFetchHanging) return new Promise<never>(() => undefined)
    if (w.rateLimitBody !== undefined && w.fetches?.length === 1) return { value: { status: 429, ok: false, headers: {}, text: w.rateLimitBody } }
    const answer = { value: { status: 200, ok: true, headers: {}, text: '{"id":"m1"}' } }
    return w.fetchGate === undefined ? answer : w.fetchGate.then(() => answer)
  })
  on('ui.panes', () => ({ value: w.isPaneShut ? [] : [{ id: 'dforge', title: 'Cockpit', isShown: true, isFocused: false, isPlaced: true }] }))
  on('session.append', (_$, e, next) => {
    if (w.isAppendFailing) return { deny: 'append refused' }
    const part = (e.message as { content?: { text?: string }[] }).content?.[0]
    if (part?.text !== undefined) w.notes?.push(part.text)
    return next(e)
  })
  on('ui.toast', (_$, e) => {
    w.toasts?.push(e.text)
    w.notes?.push(e.text)
    return { value: undefined }
  })
  // What the engine would draw itself where the plugin leaves a site alone.
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    if (e.component === 'PromptHint') return h(Text, {}, e.props.tail ?? '') as RenderElement
    return h(Box, { key: 'engine' }) as RenderElement
  })
  return clock
}

// The host keeps the cockpit's values per session: after the returned call,
// as in the session a /clear or /resume carries the process into, each reads
// as never written until the cockpit writes it again.
export function wipesState(on: On) {
  let kept: Set<string> | null = null
  on('state.get', { plugin: 'dforge' } as never, (async (_$: unknown, e: { key: string }, next: (e: unknown) => Promise<{ value: { version: number } }>) => {
    const held = await next(e)
    return kept !== null && !kept.has(e.key) ? { value: { value: undefined, version: held.value.version } } : held
  }) as never)
  on('state.set', { plugin: 'dforge' } as never, ((_$: unknown, e: { key: string }, next: (e: unknown) => unknown) => {
    kept?.add(e.key)
    return next(e)
  }) as never)
  return () => {
    kept = new Set()
  }
}

// A signed-in account working in a repository under home. In a linked
// worktree the engine names the main working tree as the repository's root.
export const SIGNED_IN = { tokens: 284_000, env: { HOME: '/home/me' }, settings: { effortLevel: 'xhigh' } }
export function signedIn(on: On, files: World['files'] = {}, reads?: string[], repoRoot = '/home/me/code/shop', cwd = () => '/home/me/code/shop/web', model: string | (() => string) = 'claude-opus-5-5[1m]') {
  on('fs.read', (_$, e) => {
    reads?.push(e.path)
    const file = files[e.path]
    if (file !== undefined) return { value: file.text }
    if (e.path === '/home/me/.claude.json') {
      return {
        value: JSON.stringify({
          oauthAccount: {
            emailAddress: 'me@example.com',
            displayName: 'Me',
            organizationName: 'Acme',
            organizationRole: 'admin',
            billingType: 'stripe_subscription',
          },
        }),
      }
    }
    throw new Error('ENOENT')
  })
  on('session.cwd', () => ({ value: cwd() }))
  on('session.repo', () => ({ value: { root: repoRoot, remote: null, internal: false, name: null } }))
  on('session.model', () => ({ value: typeof model === 'string' ? model : model() }))
}


export const WEBHOOK = 'https://discord.com/api/webhooks/123456789012/abcDEF_token-x'
export const IDLE: ActivityInput = { kind: 'idle', since: 0, turnStartedAt: null, step: 0, tool: null, agent: null, detail: null, lastTurnMs: null, endedAt: null, isSent: false }
export const flat = (runs: { text: string }[]) => runs.map(run => run.text).join('')

// An auto run's state file in the primary checkout the world names.
export const AUTO = '/home/me/code/shop/.dforge/sdd/auto-run.json'
export const SENTINEL = 'Task 3: complete.\n\nAuto run: clearing'
export function autoFiles(fields: Record<string, unknown> = {}): NonNullable<World['files']> {
  return {
    [AUTO]: {
      text: JSON.stringify({
        active: true,
        session: 'sess-1',
        phase: 'execute',
        pending: 'clear',
        plan: 'docs/plan.md',
        compactions: 0,
        resumes: 0,
        stopped: null,
        resumePrompt: null,
        launch: null,
        ...fields,
      }),
    },
  }
}
/** Lets timers at the current instant fire and their work finish. */
export async function settle(clock: ReturnType<typeof world>) {
  for (let i = 0; i < 10; i++) await clock.advance(1)
}
export const pendingOf = (files: NonNullable<World['files']>) => (JSON.parse(files[AUTO]!.text) as { pending: unknown }).pending
