import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

// The approved mockups as data (docs/dforge/plans/2026-12-15-dforge-cockpit-look.mockgen
// writes it): every card, header and settings row of C1–C11 and T1–T4 at 56 and 40.
import MOCK from './mockups.fixture.mjs'
import { PALETTES, paint } from './palette.mjs'

// The engine beneath the cockpit. Paths are compared without a drive letter
// and with forward slashes: on Windows the kit hands hooks `C:\repo\…`, and
// elsewhere a Windows folder (C7's) comes under the working one, `/cwd/D:/work/…`.
const norm = (path: string) => path.replace(/\\/g, '/').replace(/^(.*\/)?[A-Za-z]:(?=\/|$)/, '').replace(/\/+$/, '')
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0)
const FOLDER = 'docs/dforge/plans'
const FILL = '#8080800f'

type File = { text: string; mtimeMs: number }
type Limit = { kind: string; percentUsed: number; resetsAt?: string }
type World = {
  files: Record<string, File>
  dirs: Set<string>
  tokens?: number
  window: number
  compactAt?: number
  limits: Limit[]
  env: Record<string, string>
  model: string | null
  settings: Record<string, unknown>
  remoteControl?: string
  theme: string
  repo: unknown
  detect: unknown
  status: unknown
  failVcs: boolean
  stored: Record<string, unknown>
  sessionId: string
  sessionRoot: string
  isPlaced: boolean
  isPaneUp: boolean
  calls: string[]
  /** The folder each `vcs.detect` asked of. */
  vcsPaths: string[]
  toasts: string[]
  failList: Set<string>
  failRead: Set<string>
  failUsage: boolean
  /** While set, `vcs.detect` answers only once it resolves. */
  hold: Promise<void> | null
  clock: { advance: (ms: number) => Promise<void> }
  /** What the mod told the model: the text of each row it appended, oldest first. */
  said: () => string[]
  /** What each request of `turn.step` reports it cost. */
  usage: Record<string, number> | null
  /** Every write of the token counts, with how long it lasts. */
  tokenSets: { value: unknown; lasts: unknown }[]
  /** How many rows the mod had appended as each request went out. */
  saidAtRequest: number[]
  /** Every write of the handoff state, with how long it lasts. */
  sets: { value: unknown; lasts: unknown }[]
  /** The session refuses the mod's appends. */
  denyAppend: boolean
  /** A hook beneath skips every compaction. */
  skipCompact: boolean
}

const PLAN_TEXT = `# Export orders to CSV

**Asked:** 1. Export the filtered orders to CSV. 2. Keep the column order of the table. 3. Dates sort as text. 4. A download button on the orders page. 5. Excel opens the file. 6. Exports of over 1M rows.
**Panel:** requirements, design, feasibility, verification, ui; judge opus; 3 confirmed and fixed, 1 refuted
**Approved:** 2026-12-10

## Phases

### Phase 1: Parse the order query (done)
### Phase 2: Column mapping (done)
### Phase 3: Streaming writer
### Phase 4: Download button

## Sessions

Session 1: phases 1-2 · Session 2: phases 3-4 · Session 3: Verify — each ends with a handoff note

## Log

- 2026-12-11 phase 1: the query keeps its server-side filter — no second filter path
`
const NOTE_TEXT = `# Export orders to CSV handoff 2 — 2026-12-12

## Done and checked

- Phase 1: the query test passes.
- Phase 2: the columns test passes.

## Not verified

- Excel on macOS opens the file.

## Gaps against the ask

- Asked 6: exports over 1M rows are not streamed yet.

## Next

1. Phase 3: write the streaming writer test
`
const REPORT_TEXT = `# Verification: Export orders to CSV

**Plan:** ${FOLDER}/2026-12-10-export-csv.md

## Asked items

| # | Asked | Result | Evidence |
|---|---|---|---|
| 1 | Export the filtered orders to CSV | done and checked | a |
| 2 | Keep the column order of the table | done and checked | b |
| 3 | Dates sort as text | done and checked | c |
| 4 | A download button on the orders page | done and checked | d |
| 5 | Excel opens the file | not verified | e |
| 6 | Export over 1M rows | gap | f |

## Gates

| Gate | Command | Result | Time |
|---|---|---|---|
| Unit | npm test | pass | 41 s |
| E2E | npm run e2e | pass | 180 s |
| Lint | npm run lint | pass | 12 s |
`
const FINISHED_REPORT = REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |')
const FAILED_GATE = REPORT_TEXT.replace('| Lint | npm run lint | pass |', '| Lint | npm run lint | fail |')
const BUILT = (text: string): string => text.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)')
const UNMARKED = PLAN_TEXT.replace(/ \(done\)/g, '')
const OTHER = (title: string) => `# ${title}\n\n**Asked:** 1. One thing.\n**Approved:** 2026-12-01\n\n## Phases\n\n### Phase 1: Only (done)\n### Phase 2: Last\n`
const OLDER = '# Migrate the importer\n\n**Asked:** 1. Move it. 2. Keep the old route.\n**Panel:** <filled after the panel>\n**Approved:** <filled at approval>\n\n## Milestone 1: Queue\n'
const REWORK_NAMES = ['Schema', 'Reader', 'Batch the inserts', 'Retry policy for the remote store that handles every transient failure', 'Dead-letter queue', 'Metrics', 'Backfill command', 'Docs', 'Remove the old importer', 'Load test', 'Cut over']
const REWORK = `# Rework the importer so that large uploads stream to the queue in batches and never block the web tier

**Asked:** ${Array.from({ length: 14 }, (_, i) => `${i + 1}. Item ${i + 1}.`).join(' ')}
**Panel:** a; judge opus; 6 confirmed and fixed, 2 refuted
**Approved:** 2026-12-02

## Phases

${REWORK_NAMES.map((name, i) => `### Phase ${i + 1}: ${name}${i < 5 ? ' (done)' : ''}`).join('\n')}

## Sessions

Session 1: phases 1-2 · Session 2: phases 3-4 · Session 3: phases 5-7 · Session 4: phases 8-11 · Session 5: Verify
`
const THIRTY = PLAN_TEXT.replace('# Export orders to CSV', '# A long migration')
  .replace(/## Phases[\s\S]*?## Sessions/, `## Phases\n\n${Array.from({ length: 30 }, (_, i) => `### Phase ${i + 1}: Step ${i + 1}${i < 12 ? ' (done)' : ''}`).join('\n')}\n\n## Sessions`)
  .replace(/Session 1: phases 1-2 .*/, 'Session 1: phases 1-3 · Session 2: phases 4-7 · Session 3: phases 8-11 · Session 4: phases 12-15 · Session 5: phases 16-19 · Session 6: phases 20-23 · Session 7: phases 24-27 · Session 8: phases 28-30 · Session 9: Verify')

const D1 = `${FOLDER}/2026-12-10-export-csv.md`
const NOTE = `${FOLDER}/2026-12-10-export-csv.handoff.md`
const REPORT = `${FOLDER}/2026-12-10-export-csv.verify.md`
const SECOND = `${FOLDER}/2026-12-01-other.md`

const HOME = '/home/dev'
const ACCOUNT_FILE = `${HOME}/.claude.json`
const ACCOUNT = JSON.stringify({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Max', billingType: 'stripe_subscription' } })
const LIMITS: Limit[] = [
  { kind: 'seven_day', percentUsed: 41, resetsAt: new Date(NOW + 421_200_000).toISOString() },
  { kind: 'five_hour', percentUsed: 22, resetsAt: new Date(NOW + 9_900_000).toISOString() },
]
const REMOTE = 'https://github.com/acme/orders.git'
const SESSION_REPO = { root: '/repo', remote: REMOTE, internal: false, name: null }
const detect = (over: Record<string, unknown> = {}) => ({ vcs: 'git', root: '/repo', mainRoot: null, revision: 'a1b2c3d4e5f60718', branch: 'feat/export-csv', defaultBranch: 'main', remote: REMOTE, ...over })
const status = (counts: Record<string, number>, unpublished: number) => ({
  changes: Object.entries(counts).flatMap(([state, n]) => Array.from({ length: n }, (_, i) => ({ path: `${state}-${i}`, state }))),
  unpublished,
})
const DIRTY = status({ modified: 2, added: 1, untracked: 1 }, 3)
const CLEAN = status({}, 0)

type Given = Partial<Omit<World, 'files'>> & { files?: Record<string, string | File> }

function world(on: any, given: Given = {}): World {
  const files: Record<string, File> = {}
  const fileOf = (value: string | File): File => (typeof value === 'string' ? { text: value, mtimeMs: NOW - 60_000 } : value)
  for (const [path, value] of Object.entries(given.files ?? { [D1]: PLAN_TEXT })) files[path.startsWith('/') ? norm(path) : `/repo/${path}`] = fileOf(value)
  if (!(ACCOUNT_FILE in files) && !('env' in given)) files[ACCOUNT_FILE] = fileOf(ACCOUNT)
  const w: World = {
    dirs: new Set(['/repo', '/repo/.git']),
    window: 1_000_000,
    limits: LIMITS,
    env: { HOME, CLAUDE_CONFIG_DIR: '' },
    model: 'claude-opus-5-5[1m]',
    settings: { effortLevel: 'high' },
    remoteControl: 'true',
    theme: 'dark',
    repo: SESSION_REPO,
    detect: detect(),
    status: DIRTY,
    failVcs: false,
    stored: {},
    sessionId: 's1',
    sessionRoot: '/repo',
    isPlaced: true,
    isPaneUp: false,
    calls: [],
    vcsPaths: [],
    toasts: [],
    failList: new Set(),
    failRead: new Set(),
    failUsage: false,
    hold: null,
    sets: [],
    usage: null,
    tokenSets: [],
    saidAtRequest: [],
    denyAppend: false,
    skipCompact: false,
    ...given,
    files,
    clock: mock.clock(on, { now: NOW }),
  } as World
  if (!('tokens' in given)) w.tokens = 380_000
  clock = w.clock
  for (const path of Object.keys(files)) for (let dir = path.replace(/\/[^/]*$/, ''); dir.length > 0; dir = dir.replace(/\/[^/]*$/, '')) w.dirs.add(dir)
  // The host's CLAUDE_CONFIG_DIR must not reach the mod: it would move the account file.
  mock.env(on, w.env)
  const session = mock.session(on)
  w.said = () => session.appended().filter((row: any) => row.origin.kind === 'plugin').map((row: any) => row.message.content.map((block: any) => block.text).join(''))
  on('session.append', { door: 'note' }, (_: unknown, e: any, next: any) => (w.denyAppend ? { deny: 'refused by the test' } : next(e)))
  on('state.set', { plugin: 'dforge', key: 'handoff' }, (_: unknown, e: any, next: any) => {
    w.sets.push({ value: e.value, lasts: e.lasts })
    return next(e)
  })
  on('state.set', { plugin: 'dforge', key: 'tokens' }, (_: unknown, e: any, next: any) => {
    w.tokenSets.push({ value: e.value, lasts: e.lasts })
    return next(e)
  })
  // A compaction leaves a summary; a precompute's is kept for the next one.
  on('session.compact', () => (w.skipCompact ? { skip: 'skipped by the test' } : { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', (_: unknown, e: any) => ({ text: e.answer }))
  on('turn.step', async function* (_: unknown, e: any) {
    w.saidAtRequest.push(w.said().length)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], usage: w.usage }
  })
  on('session.attach', (_: unknown, e: any) => ({ clientId: e.clientId }))
  on('session.detach', (_: unknown, e: any) => ({ clientId: e.clientId }))
  on('session.root', () => ({ value: w.sessionRoot }))
  on('session.id', () => ({ value: w.sessionId }))
  on('session.model', () => {
    if (w.model === null) throw new Error('no model yet')
    return { value: w.model }
  })
  on('settings.read', () => ({ value: w.settings }))
  on('config.list', () => ({ value: w.remoteControl === undefined ? [] : [{ key: 'theme', label: 'Theme', kind: 'choice', value: w.theme, provider: { kind: 'engine' }, isLocked: false }, { key: 'remoteControl', label: 'Remote Control', kind: 'choice', value: w.remoteControl, provider: { kind: 'engine' }, isLocked: false }] }))
  on('session.usage', (_: unknown, e: any) => {
    w.calls.push(e?.breakdown ? 'usage breakdown' : 'usage')
    if (w.failUsage) throw new Error('no usage')
    const context: any = { window: w.window, ...(w.tokens === undefined ? {} : { tokens: w.tokens }) }
    if (e?.breakdown) context.breakdown = { categories: [], isAutoCompactEnabled: w.compactAt !== undefined, autoCompactThreshold: w.compactAt }
    return { value: { startedAt: NOW - 3_600_000, context, rateLimits: w.limits } }
  })
  on('session.repo', () => {
    w.calls.push('session.repo')
    return { value: w.repo }
  })
  on('vcs.detect', async (_: unknown, e: any) => {
    w.calls.push('vcs.detect')
    w.vcsPaths.push(norm(e.path))
    const answer = w.detect
    if (w.hold !== null) await w.hold
    if (w.failVcs) throw new Error('git failed')
    return answer
  })
  on('vcs.status', () => {
    w.calls.push('vcs.status')
    if (w.failVcs) throw new Error('git failed')
    return w.status
  })
  on('fs.exists', (_: unknown, e: any) => {
    w.calls.push(`exists ${norm(e.path)}`)
    return { value: w.dirs.has(norm(e.path)) || norm(e.path) in w.files }
  })
  on('fs.list', (_: unknown, e: any) => {
    const dir = norm(e.path)
    w.calls.push(`list ${dir}`)
    if (!w.dirs.has(dir) || w.failList.has(dir)) throw new Error('ENOENT')
    const names = new Map<string, any>()
    for (const [path, file] of Object.entries(w.files)) {
      if (!path.startsWith(`${dir}/`)) continue
      const rest = path.slice(dir.length + 1)
      const name = rest.split('/')[0]!
      names.set(name, rest.includes('/') ? { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false } : { name, kind: 'file', size: file.text.length, mtimeMs: file.mtimeMs, isLink: false })
    }
    return { value: [...names.values()] }
  })
  on('fs.read', (_: unknown, e: any) => {
    const path = norm(e.path)
    w.calls.push(`read ${path}`)
    if (!(path in w.files)) throw new Error('ENOENT')
    if (w.failRead.has(path)) throw new Error('EACCES')
    return { value: w.files[path]!.text }
  })
  on('fs.write', (_: unknown, e: any) => {
    w.calls.push(`write ${norm(e.path)}`)
    return { value: undefined }
  })
  on('process.run', (_: unknown, e: any) => {
    w.calls.push(`process ${e.argv.join(' ')}`)
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  })
  on('store.get', (_: unknown, e: any) => ({ value: w.stored[e.key] }))
  on('store.set', (_: unknown, e: any) => {
    w.stored[e.key] = e.value
    return { value: undefined }
  })
  on('store.delete', (_: unknown, e: any) => {
    delete w.stored[e.key]
    return { value: undefined }
  })
  on('ui.focus', { plugin: '*' }, (_: unknown, e: any) => {
    w.calls.push(`focus ${e.key ?? e.element}`)
    return { value: {} }
  })
  on('ui.open', (_: unknown, e: any) => {
    w.calls.push(`open ${e.id}${e.focus ? ' focus' : ''}`)
    w.isPaneUp = true
    return { value: w.isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'the terminal is too narrow' } }
  })
  on('ui.close', (_: unknown, e: any) => {
    w.calls.push(`close ${e.id}`)
    w.isPaneUp = false
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: w.isPaneUp ? [{ id: 'dforge-cockpit', title: 'dforge', isShown: true, isFocused: false, isPlaced: w.isPlaced }] : [] }))
  on('ui.toast', (_: unknown, e: any) => {
    w.toasts.push(typeof e === 'string' ? e : e.text)
    return { value: undefined }
  })
  return w
}

const START = { cwd: '/repo', surface: 'terminal', isInteractive: true } as const
const TURN = { answer: 'done', durationMs: 1, isAborted: false, reason: 'answer', turnId: 't1' } as const
const STEP = { turnId: 't2', index: 0, model: 'claude-fable-5-2', effort: 'max', messageCount: 3 } as const
// A step's hooks run as its stream is read: read it to the end.
async function stepTurn($: any, input: Record<string, unknown>) {
  const stream = $.turn.step(input)
  for await (const _ of stream);
  return stream.result
}
// The hooks start their readings from a timer and do not wait (D7): the clock lets them run.
let clock: World['clock']
async function sessionStart($: any, input: Record<string, unknown>) {
  await $.session.start(input)
  await clock.advance(0)
}
async function turnEnd($: any, input: Record<string, unknown>) {
  await $.turn.complete(input)
  await clock.advance(0)
}
const run = (args = ''): CommandRunInput => ({ command: 'dforge:cockpit', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })
const PANE = (columns = 56) =>
  ({
    plugin: 'dforge',
    component: 'Pane',
    requestId: 'dforge-cockpit',
    props: { title: 'dforge', isFocused: false, bodyColumns: columns, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  }) as const
type Surface = 'terminal' | 'desktop'
const SURFACES = ['terminal', 'desktop'] as const
const WIDTHS = [56, 40] as const

// ---- Reading the drawn tree as runs, in the mockups' classes ----

// A run's look as the mockups name it, its colours as the dark palette paints them.
const real = (look: string) =>
  look
    .split(' ')
    .map(one => (one === 'd' || one === 'bold' ? one : one.startsWith('on:') ? `on:${paint(PALETTES.dark, one.slice(3))}` : paint(PALETTES.dark, one)))
    .join(' ')
type Style = { color?: string; dim?: boolean; bold?: boolean; on?: string }
type Cell = [string, string]
type Item = Cell | { button: string; runs: Cell[] | null }
const classOf = (style: Style) => [style.dim ? 'd' : (style.color ?? ''), style.bold ? 'bold' : '', style.on ? `on:${style.on}` : ''].filter(Boolean).join(' ')

function childrenOf(node: any): unknown[] {
  const kids = node.children ?? node.props?.children
  return kids === undefined || kids === null ? [] : Array.isArray(kids) ? kids.flat(Infinity) : [kids]
}

function styleOf(node: any, style: Style): Style {
  if (node.type !== 'Text') return style
  const props = node.props ?? {}
  return { color: props.color ?? style.color, dim: props.dimColor ?? style.dim, bold: props.bold ?? style.bold, on: props.backgroundColor ?? style.on }
}

/** Every string a node draws, with the class its Texts give it. */
function runsIn(node: any, style: Style = {}, out: Cell[] = []): Cell[] {
  if (typeof node === 'string' || typeof node === 'number') {
    if (String(node) !== '') out.push([String(node), classOf(style)])
    return out
  }
  if (node === null || typeof node !== 'object') return out
  const inner = styleOf(node, style)
  for (const child of childrenOf(node)) runsIn(child, inner, out)
  return out
}

/** A settings row's runs and buttons: a Button is its label and, when it draws children, their runs. */
function itemsIn(node: any, style: Style = {}, out: Item[] = []): Item[] {
  if (typeof node === 'string' || typeof node === 'number') {
    if (String(node) !== '') out.push([String(node), classOf(style)])
    return out
  }
  if (node === null || typeof node !== 'object') return out
  if (node.type === 'Button') {
    const runs = childrenOf(node).flatMap(child => runsIn(child))
    out.push({ button: String(node.props?.label), runs: runs.length > 0 ? runs : null })
    return out
  }
  const inner = styleOf(node, style)
  for (const child of childrenOf(node)) itemsIn(child, inner, out)
  return out
}

// Cells of one class joined into one run, so where a run splits does not count.
// The ellipsis of a cut row compares by its glyph alone: the mockups draw it in
// the cut run's colour, runsCut dims it.
function merged(pairs: Cell[]): Cell[] {
  const out: Cell[] = []
  for (const [text, look] of pairs) {
    for (const char of text) {
      const cls = char === '…' ? '…' : look
      const last = out[out.length - 1]
      if (last && last[1] === cls) last[0] += char
      else out.push([char, cls])
    }
  }
  return out
}

// A settings row as words with their classes: layout spaces do not count, text and colour do.
function words(items: Item[]): unknown[] {
  return items.flatMap((item): unknown[] =>
    Array.isArray(item)
      ? item[0].split(/\s+/).filter(Boolean).map(word => [word, item[1]])
      : [{ button: item.button, runs: item.runs === null ? null : words(item.runs) }],
  )
}

const KEYS: Record<string, string> = { Account: 'account', Context: 'context', Plans: 'plans', Repo: 'repo' }
const CARD_KEYS = Object.values(KEYS)

async function rowsOf(pane: any, key: string): Promise<Cell[][]> {
  const out: Cell[][] = []
  for (let i = 0; ; i += 1) {
    const row = await pane.find({ key: `${key}-row-${i}` })
    if (row === undefined) return out
    out.push(runsIn(row))
  }
}
const rowText = async (pane: any, key: string) => (await rowsOf(pane, key)).map(row => row.map(([text]) => text).join(''))
const headline = async (pane: any, key: string) => {
  const found = await pane.find({ key: `${key}-headline` })
  return found === undefined ? undefined : runsIn(found).map(([text]) => text).join('')
}
const label = async (pane: any, key: string) => (await pane.find({ key }))?.props.label
const place = async (pane: any) => ((await pane.find({ key: 'header-switcher' }))?.text ?? '').trim()

/** One card of the pane against its mockup: frame, title, headline and every row, text and colour. */
async function expectCard(pane: any, surface: Surface, mock: any, where: string) {
  const key = KEYS[mock.title]!
  const box = await pane.find({ key })
  expect({ where, card: mock.title, drawn: box !== undefined }).toEqual({ where, card: mock.title, drawn: true })
  const color = box.props.borderColor as string
  expect({ where, card: mock.title, frame: box.props.borderStyle, color, fill: box.props.backgroundColor }).toEqual({
    where,
    card: mock.title,
    frame: 'round',
    color: paint(PALETTES.dark, mock.color),
    fill: surface === 'desktop' ? FILL : undefined,
  })
  const found = await pane.find({ key: `${key}-headline` })
  expect({ where, card: mock.title, title: await label(pane, `${key}-title`), chip: runsIn((await pane.find({ key: `${key}-title` })) ?? {}), headline: merged(found === undefined ? [] : runsIn(found)) }).toEqual({
    where,
    card: mock.title,
    title: `${mock.collapsed ? '▸' : '▾'} ${mock.title}`,
    chip: [[mock.collapsed ? '▸ ' : '▾ ', paint(PALETTES.dark, mock.color)], [` ${mock.icon} ${mock.title} `, `${PALETTES.dark.ink} bold on:${paint(PALETTES.dark, mock.color)}`]],
    headline: merged(mock.head.map(([text, look]: Cell): Cell => [text, real(look)])),
  })
  const rows = (await rowsOf(pane, key)).map(merged)
  expect({ where, card: mock.title, rows }).toEqual({ where, card: mock.title, rows: mock.collapsed ? [] : mock.rows.map((row: Cell[]) => merged(row.map(([text, look]): Cell => [text, real(look)]))) })
}

/** The header against the mockup's: the place, and the arrows with more than one plan. */
async function expectHeader(pane: any, mock: any, where: string) {
  const arrows = (await pane.find({ key: 'plan-previous' })) !== undefined && (await pane.find({ key: 'plan-next' })) !== undefined
  expect({ where, place: await place(pane), arrows }).toEqual({ where, place: mock.place, arrows: mock.arrows })
}

/** No state draws a time (A5). */
async function expectNoClock(pane: any, where: string) {
  const text = JSON.stringify(await pane.drawn())
  expect({ where, clock: /\d\d:\d\d/.test(text) }).toEqual({ where, clock: false })
}

async function opened($: any, surface: Surface = 'terminal', columns = 56) {
  await sessionStart($, { ...START, surface })
  return $.ui.mount({ ...PANE(columns), surface })
}

/**
 * A state of the mockups, drawn by the mod at 56 and at 40: `cards` picks the
 * mockup's cards this pane draws (by index), the rest come from other worlds.
 */
async function expectState($: any, surface: Surface, key: string, pick: (cards: any[]) => any[] = cards => cards, act?: (pane: any) => Promise<void>) {
  for (const columns of WIDTHS) {
    const mock = MOCK[key]![String(columns)]!
    const pane = await $.ui.mount({ ...PANE(columns), surface })
    if (act !== undefined && columns === WIDTHS[0]) await act(pane)
    const where = `${key}@${columns} ${surface}`
    const header = mock.find((one: any) => one.kind === 'header')
    if (header !== undefined) await expectHeader(pane, header, where)
    for (const card of pick(mock.filter((one: any) => one.kind === 'card'))) await expectCard(pane, surface, card, where)
    await expectNoClock(pane, where)
    await pane.unmount()
  }
}

const start = async ($: any, surface: Surface) => sessionStart($, { ...START, surface })

// ---- C1–C11: the cards view against the mockups ----

for (const surface of SURFACES) {
  test(`C1 on ${surface}: no plan, before the first reply`, async ($, on) => {
    world(on, { files: {}, tokens: undefined, limits: [], detect: detect({ branch: 'main' }), status: CLEAN })
    await start($, surface)
    await expectState($, surface, 'C1')
  })

  test(`C2 on ${surface}: building, at 380k with a 50% budget, every card open`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
    await start($, surface)
    w.usage = { input_tokens: 10_000, cache_read_input_tokens: 4_050_000, cache_creation_input_tokens: 140_000, output_tokens: 58_000 }
    await stepTurn($, { ...STEP, model: 'claude-opus-5-5[1m]', effort: 'high' })
    await expectState($, surface, 'C2')
  })

  test(`C3 on ${surface}: past a 40% budget, compaction at 65%`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, tokens: 450_000, compactAt: 650_000 })
    w.stored.budget = 40
    await start($, surface)
    await expectState($, surface, 'C3')
  })

  test(`C3u on ${surface}: past the budget with an unmarked plan and a note`, async ($, on) => {
    world(on, { files: { [D1]: UNMARKED, [NOTE]: NOTE_TEXT }, tokens: 560_000 })
    await start($, surface)
    await expectState($, surface, 'C3u')
  })

  test(`C3b on ${surface}: past the budget, all built and no report`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT) }, tokens: 560_000 })
    await start($, surface)
    await expectState($, surface, 'C3b')
  })

  test(`C3n on ${surface}: past the budget with no plan in flight, no due line`, async ($, on) => {
    world(on, { files: { [D1]: UNMARKED }, tokens: 560_000 })
    await start($, surface)
    await expectState($, surface, 'C3n')
  })

  test(`C3w on ${surface}: a 200k window, the budget set above compaction is held under it`, async ($, on) => {
    const w = world(on, { tokens: 120_000, window: 200_000, compactAt: 160_000 })
    w.stored.budget = 90
    await start($, surface)
    await expectState($, surface, 'C3w')
  })

  test(`C4 on ${surface}: all built, verified with a gap and a failed gate`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: FAILED_GATE } })
    await start($, surface)
    await expectState($, surface, 'C4')
  })

  test(`C5 on ${surface}: an unmarked plan, then an older one with no phases`, async ($, on) => {
    const w = world(on, { files: { [D1]: UNMARKED, [`${FOLDER}/2026-11-02-importer.md`]: { text: OLDER, mtimeMs: NOW - 99_000 } } })
    await start($, surface)
    await expectState($, surface, 'C5', cards => [cards[0]])
    w.stored.plans = { '/repo': `${FOLDER}/2026-11-02-importer.md` }
    w.sessionId = 's2'
    await w.clock.advance(1000)
    await expectState($, surface, 'C5', cards => [cards[1]])
  })

  test(`C6 on ${surface}: the shown plan cannot be read, the error leads its last reading`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
    await start($, surface)
    w.files[`/repo/${D1}`] = { text: PLAN_TEXT, mtimeMs: NOW + 1 }
    w.failRead.add(`/repo/${D1}`)
    await w.clock.advance(1000)
    await expectState($, surface, 'C6')
  })

  test(`C7 on ${surface}: no claude.ai login with a gateway spend limit`, async ($, on) => {
    world(on, {
      env: { HOME, CLAUDE_CONFIG_DIR: 'D:\\work\\.claude-api\\' },
      files: { [D1]: PLAN_TEXT, '/work/.claude-api/.claude.json': JSON.stringify({ numStartups: 3 }) },
      model: 'claude-sonnet-5-5',
      settings: { effortLevel: 'medium' },
      remoteControl: 'false',
      limits: [{ kind: 'spend_limit', percentUsed: 64 }],
    })
    await start($, surface)
    await expectState($, surface, 'C7', cards => [cards[0]])
  })

  test(`C7 on ${surface}: a phone attached, the model not known yet, no limits after a reply`, async ($, on) => {
    world(on, {
      files: { [D1]: PLAN_TEXT, [ACCOUNT_FILE]: JSON.stringify({ oauthAccount: { emailAddress: 'a.very.long.address.for.the.worst.case@example-company.com', planDisplayName: 'Claude Team' } }) },
      model: null,
      settings: {},
      remoteControl: 'false',
      limits: [],
    })
    await start($, surface)
    await $.session.attach({ surface: 'mobile', clientId: 'mobile:1' })
    await turnEnd($, TURN)
    await expectState($, surface, 'C7', cards => [cards[1]])
  })

  test(`C7 on ${surface}: no account file read`, async ($, on) => {
    world(on, { env: { HOME, CLAUDE_CONFIG_DIR: '' }, model: null, settings: {}, remoteControl: undefined, limits: [] })
    await start($, surface)
    await expectState($, surface, 'C7', cards => [cards[2]])
  })

  test(`C8 on ${surface}: clean on main, then a detached head with a conflict`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: 'main' }), status: CLEAN })
    await start($, surface)
    await expectState($, surface, 'C8', cards => [cards[0]])
    w.detect = detect({ branch: null })
    w.status = status({ conflict: 1, modified: 3 }, 0)
    await w.clock.advance(5000)
    await expectState($, surface, 'C8', cards => [cards[1]])
  })

  test(`C8 on ${surface}: a failed read keeps the last reading, stale`, async ($, on) => {
    const w = world(on)
    await start($, surface)
    w.failVcs = true
    await w.clock.advance(5000)
    await expectState($, surface, 'C8', cards => [cards[2]])
  })

  test(`C8 on ${surface}: reading, before the status answers`, async ($, on) => {
    world(on, { failVcs: true })
    await start($, surface)
    await expectState($, surface, 'C8', cards => [cards[3]])
  })

  test(`C8 on ${surface}: not a repository, then an untrusted workspace`, async ($, on) => {
    const w = world(on, { repo: null, detect: null, status: null })
    await start($, surface)
    await expectState($, surface, 'C8', cards => [cards[4]])
    // Outside the trusted workspace the engine still finds the copy, but keeps its status.
    w.repo = SESSION_REPO
    w.detect = detect()
    w.status = { unknown: 'untrusted workspace' }
    await w.clock.advance(5000)
    await expectState($, surface, 'C8', cards => [cards[5]])
  })

  test(`C9 on ${surface}: collapsed cards keep their title and headline; a finished plan has ✓`, async ($, on) => {
    const w = world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: FINISHED_REPORT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
    w.stored.collapsed = ['account', 'repo']
    w.stored.plans = { '/repo': D1 }
    await start($, surface)
    await expectState($, surface, 'C9')
  })

  test(`C10 on ${surface}: the worst case, a long title, 11 phases, a long branch`, async ($, on) => {
    const w = world(on, {
      files: {
        [`${FOLDER}/2026-12-01-importer-rework.md`]: { text: REWORK, mtimeMs: NOW - 1000 },
        [`${FOLDER}/2026-11-20-in-flight.md`]: { text: OTHER('In flight'), mtimeMs: NOW - 9000 },
        [`${FOLDER}/2026-11-20-in-flight.handoff.md`]: { text: '# In flight handoff 1 — 2026-11-21\n', mtimeMs: NOW - 8000 },
        [`${FOLDER}/2026-11-01-old.md`]: { text: OTHER('Old'), mtimeMs: NOW - 99_000 },
      },
      detect: detect({ branch: 'feature/a-very-long-branch-name-for-the-importer-rework' }),
      status: status({ modified: 128, untracked: 4 }, 12),
    })
    w.stored.plans = { '/repo': `${FOLDER}/2026-12-01-importer-rework.md` }
    await start($, surface)
    await expectState($, surface, 'C10')
  })

  test(`C10b on ${surface}: many phases`, async ($, on) => {
    world(on, { files: { [D1]: THIRTY } })
    await start($, surface)
    await expectState($, surface, 'C10b', cards => cards.filter(card => card.title === 'Plans'))
  })

  test(`C11 on ${surface}: plans left in docs/plans are named`, async ($, on) => {
    world(on, {
      files: {
        'docs/plans/2026-11-01-a.md': OTHER('A'),
        'docs/plans/2026-11-02-b.md': OTHER('B'),
        'docs/plans/2026-11-03-c.md': OTHER('C'),
        'docs/plans/2026-11-03-c.handoff.md': '# C handoff 1 — 2026-11-04\n',
        'docs/plans/readme.md': '# Not a plan\n',
      },
    })
    await start($, surface)
    await expectState($, surface, 'C11')
  })
}

// ---- T1, T3, T4: the settings view against the mockups ----

/** The settings rows against a mockup's, as words with their classes; the desktop draws ◉ and ○. */
async function expectSettings(pane: any, surface: Surface, key: string, columns: number) {
  const mock = MOCK[key]![String(columns)]!.find((one: any) => one.kind === 'settings')
  const glyphs = (text: string) => (surface === 'desktop' ? text.replace('(•)', '◉').replace('( )', '○') : text)
  const want = mock.rows.map((row: any[]) =>
    words(row.map((item: any): Item => (Array.isArray(item) ? [glyphs(item[0]), real(item[1])] : { button: glyphs(item.button), runs: item.runs === null ? null : item.runs.map((one: Cell) => [glyphs(one[0]), real(one[1])]) }))),
  )
  const got: unknown[] = []
  for (let i = 0; ; i += 1) {
    const row = await pane.find({ key: `settings-row-${i}` })
    if (row === undefined) break
    got.push(words(itemsIn(row)))
  }
  const where = `${key}@${columns} ${surface}`
  expect({ where, rows: got }).toEqual({ where, rows: want })
  for (const card of CARD_KEYS) expect({ where, card, drawn: (await pane.find({ key: card })) !== undefined }).toEqual({ where, card, drawn: false })
  await expectNoClock(pane, where)
}

for (const surface of SURFACES) {
  test(`T1 on ${surface}: settings at rest, the compaction point beside the budget`, async ($, on) => {
    world(on, { compactAt: 650_000 })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      await expectSettings(pane, surface, 'T1', columns)
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
  })

  test(`T3 on ${surface}: the budget at its least, Repo hidden; lower at 20% toasts why`, async ($, on) => {
    const w = world(on)
    Object.assign(w.stored, { budget: 20, hidden: ['repo'] })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      await pane.press({ key: 'budget-lower' })
      expect(w.toasts.at(-1)).toBe('20% is the least')
      expect(w.stored.budget).toBe(20)
      await expectSettings(pane, surface, 'T3', columns)
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
  })

  test(`T4 on ${surface}: Reset options asks first`, async ($, on) => {
    world(on)
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      await pane.press({ key: 'options-reset' })
      await expectSettings(pane, surface, 'T4', columns)
      await pane.press({ key: 'reset-keep' })
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
  })
}

// ---- The cards ----

test('cards order: Account, Context, Plans, Repo; a hidden one is skipped', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const order = async () => (await pane.findAll({ type: 'Box' })).map((one: any) => one.key).filter((key: string | undefined) => key !== undefined && CARD_KEYS.includes(key))
  expect(await order()).toEqual(['account', 'context', 'plans', 'repo'])
  await pane.press({ key: 'pane-settings' })
  expect(await pane.find({ key: 'card-verify' })).toBeUndefined()
  await pane.press({ key: 'card-account' })
  expect(w.stored.hidden).toEqual(['account'])
  await pane.press({ key: 'settings-back' })
  expect(await order()).toEqual(['context', 'plans', 'repo'])
})

test('the palette follows the theme /config names, light or dark', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const frame = async () => (await pane.find({ key: 'repo' }))?.props.borderColor
  expect(await frame()).toBe(PALETTES.dark.blue)
  w.theme = 'light'
  await pane.press({ key: 'pane-refresh' })
  expect(await frame()).toBe(PALETTES.light.blue)
})

test('A2: no Log card, toggle or wording', async ($, on) => {
  world(on)
  const pane = await opened($)
  expect(JSON.stringify(await pane.drawn())).not.toMatch(/\bLog\b/)
  await pane.press({ key: 'pane-settings' })
  expect(await pane.find({ key: 'card-log' })).toBeUndefined()
  expect(JSON.stringify(await pane.drawn())).not.toMatch(/\bLog\b/)
})

test('the header has the switcher, Settings and Refresh, and no clock', async ($, on) => {
  world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  const pane = await opened($)
  expect(await place(pane)).toBe('1 of 2')
  expect((await pane.find({ key: 'plan-previous' }))?.props.hotkey).toBe('[')
  expect((await pane.find({ key: 'plan-next' }))?.props.hotkey).toBe(']')
  expect((await pane.find({ key: 'pane-settings' }))?.props).toMatchObject({ label: 'Settings', hotkey: 's' })
  expect((await pane.find({ key: 'pane-refresh' }))?.props).toMatchObject({ label: 'Refresh', hotkey: 'r' })
  expect(await pane.find({ key: 'header-read' })).toBeUndefined()
  await pane.unmount()
  const narrow = await $.ui.mount({ ...PANE(40), surface: 'terminal' })
  expect(await label(narrow, 'pane-settings')).toBe('s')
  expect(await label(narrow, 'pane-refresh')).toBe('r')
})

test('the plans folder is docs/dforge/plans under the repository root, from a session started in a subfolder', async ($, on) => {
  const w = world(on, { sessionRoot: '/repo/packages/web' })
  w.dirs.add('/repo/packages/web')
  const pane = await opened($)
  expect(await rowText(pane, 'plans')).toContain(D1)
})

test('A8: a stored plans folder changes nothing', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, 'docs/specs/2026-12-01-specs.md': OTHER('Specs plan') } })
  w.stored.folders = { '/repo': 'docs/specs' }
  const pane = await opened($)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  expect(w.calls.some(call => call === 'list /repo/docs/specs')).toBe(false)
  await pane.press({ key: 'pane-settings' })
  expect(await pane.find({ type: 'Input' })).toBeUndefined()
  expect(await pane.find({ key: 'folder-change' })).toBeUndefined()
})

test('the old stored keys are ignored, the new ones checked', async ($, on) => {
  const w = world(on)
  Object.assign(w.stored, { cards: ['plan', 'context'], folders: { '/repo': 'docs/specs' }, budget: 33, collapsed: ['plan', 'log', 'verify', 'repo'], limits: 'yes', openAtStart: 'sometimes', hidden: ['log', 'verify'] })
  const pane = await opened($)
  for (const key of CARD_KEYS) expect(await pane.find({ key })).toBeDefined()
  expect((await rowText(pane, 'context'))[1]).toBe('380k / 1M  ┃ handoff 500k  120k left')
  expect(await label(pane, 'repo-title')).toBe('▸ Repo')
  expect(await label(pane, 'plans-title')).toBe('▾ Plans')
  expect((await rowText(pane, 'account')).some(row => row.startsWith('5h'))).toBe(true)
  expect(w.calls).toContain('open dforge-cockpit')
})

test('control characters from a plan, a note, the account and git are stripped', async ($, on) => {
  const evil = '\u001b[2J\u202E'
  world(on, {
    files: {
      [D1]: PLAN_TEXT.replace('# Export orders to CSV', `# Export${evil} orders`),
      [NOTE]: NOTE_TEXT.replace('1. Phase 3: write', `1. Phase 3:${evil} write`),
      [ACCOUNT_FILE]: JSON.stringify({ oauthAccount: { emailAddress: `dev${evil}@example.com`, planDisplayName: `Max${evil}` } }),
    },
    detect: detect({ branch: `main\u001b]0;title\u0007${evil}` }),
  })
  const pane = await opened($)
  const drawn = runsIn(await pane.drawn())
    .map(([text]) => text)
    .join('\n')
  expect(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(drawn)).toBe(false)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders')
  expect(await headline(pane, 'account')).toBe('Max')
  expect((await rowText(pane, 'repo'))[1]).toMatch(/^▸ main  /)
})

test('UX-10: control characters in a plan title never reach the model', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000, files: { [D1]: PLAN_TEXT.replace('# Export orders to CSV', '# Export\u001b[2J\u202E orders to CSV') } })
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV)])
})

test('a report that cannot be parsed says so in Plans', async ($, on) => {
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: '# Verification: Export orders to CSV\n\nNo table yet.\n' } })
  const pane = await opened($)
  expect(await headline(pane, 'plans')).toBe('report unreadable')
  expect((await rowText(pane, 'plans')).at(-1)).toBe('× No "## Asked items" table')
})

test('a report under another name is found by its heading and Plan line', async ($, on) => {
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [`${FOLDER}/2026-12-14-report.md`]: REPORT_TEXT } })
  const pane = await opened($)
  expect(await headline(pane, 'plans')).toBe('4 of 6 checked')
  expect(await rowText(pane, 'plans')).toContain('…/2026-12-14-report.md')
})

test('a folder that can no longer be read keeps the last reading, stale', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.failList.add(`/repo/${FOLDER}`)
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('stale · could not read')
  expect((await rowText(pane, 'plans'))[0]).toBe('× …/2026-12-10-export-csv.md: not found')
  expect((await rowText(pane, 'plans'))[2]).toBe('Export orders to CSV')
})

// ---- Account readers ----

test('Account: the model and effort follow each main-loop step, not a subagent', async ($, on) => {
  world(on)
  const pane = await opened($)
  expect((await rowText(pane, 'account'))[1]).toBe('λ Opus 5.5  ▲ high effort')
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  expect((await rowText(pane, 'account'))[1]).toBe('λ Opus 5.5  ▲ high effort')
  await stepTurn($, STEP)
  expect((await rowText(pane, 'account'))[1]).toBe('λ Fable 5.2  ▲ max effort')
})

test('Account: Remote Control follows attach and detach', async ($, on) => {
  world(on, { remoteControl: 'false' })
  const pane = await opened($)
  expect((await rowText(pane, 'account'))[2]).toBe('◎ remote not connected  ⌂ ~/.claude')
  await $.session.attach({ surface: 'mobile', clientId: 'mobile:1' })
  expect((await rowText(pane, 'account'))[2]).toBe('◉ remote connected phone  ⌂ ~/.claude')
  await $.session.detach({ surface: 'mobile', clientId: 'mobile:1', reason: 'detach' })
  expect((await rowText(pane, 'account'))[2]).toBe('◎ remote not connected  ⌂ ~/.claude')
})

test('Account: the limits read "after the first reply" until a turn ends, then "no usage limits"', async ($, on) => {
  world(on, { limits: [] })
  const pane = await opened($)
  expect((await rowText(pane, 'account')).at(-1)).toBe('◷ limits after the first reply')
  await turnEnd($, TURN)
  expect((await rowText(pane, 'account')).at(-1)).toBe('◷ no usage limits on this account')
})

test('Account: an interrupted or failed turn is not a reply', async ($, on) => {
  world(on, { limits: [] })
  const pane = await opened($)
  await turnEnd($, { ...TURN, isAborted: true, reason: 'aborted' })
  expect((await rowText(pane, 'account')).at(-1)).toBe('◷ limits after the first reply')
  await turnEnd($, { ...TURN, reason: 'error' })
  expect((await rowText(pane, 'account')).at(-1)).toBe('◷ limits after the first reply')
  await turnEnd($, TURN)
  expect((await rowText(pane, 'account')).at(-1)).toBe('◷ no usage limits on this account')
})

test('Account: Refresh takes a model chosen since, and keeps the last step\'s effort while the model holds', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await stepTurn($, { ...STEP, model: 'claude-opus-5-5', effort: 'max' })
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[1]).toBe('λ Opus 5.5  ▲ max effort')
  // The session spells the same model with its window: nothing changed.
  expect(w.toasts.at(-1)).toBe('Reread: no change')
  w.model = 'claude-sonnet-5-5'
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[1]).toBe('λ Sonnet 5.5  ▲ high effort')
})

test('D6: an account, a context or a note that cannot be reread keeps its reading, stale', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const pane = await opened($)
  const account = await rowText(pane, 'account')
  const context = await rowText(pane, 'context')
  const plans = await rowText(pane, 'plans')
  w.failRead.add(ACCOUNT_FILE)
  w.failUsage = true
  w.failRead.add(`/repo/${NOTE}`)
  w.files[`/repo/${NOTE}`] = { text: NOTE_TEXT, mtimeMs: NOW + 1 }
  await pane.press({ key: 'pane-refresh' })
  expect(await headline(pane, 'account')).toBe('stale · Claude Max')
  expect(await rowText(pane, 'account')).toEqual(account)
  expect(await headline(pane, 'context')).toBe('stale · 38% of 1M')
  expect(await rowText(pane, 'context')).toEqual(context)
  expect(await headline(pane, 'plans')).toBe('stale · 2 of 4 phases')
  expect(await rowText(pane, 'plans')).toEqual(plans)
  w.failRead.clear()
  w.failUsage = false
  await pane.press({ key: 'pane-refresh' })
  expect(await headline(pane, 'account')).toBe('Claude Max')
  expect(await headline(pane, 'context')).toBe('38% of 1M')
  expect(await headline(pane, 'plans')).toBe('2 of 4 phases · approved 2026-12-10')
})

// ---- UX-9: the readings ----

const moved = (w: World, to: string) => {
  w.dirs.add(to).add(`${to}/.git`)
  w.files[`${to}/${FOLDER}/2026-12-11-moved.md`] = { text: OTHER('Moved plan'), mtimeMs: NOW }
  for (const dir of ['docs', 'docs/dforge', FOLDER]) w.dirs.add(`${to}/${dir}`)
  w.sessionRoot = to
}

test('a root moved within the session (/cd, a worktree) is followed within a second, plans and repository', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  moved(w, '/wt')
  w.detect = detect({ root: '/wt', branch: 'moved' })
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Moved plan')
  expect(w.vcsPaths.at(-1)).toBe('/wt')
  expect((await rowText(pane, 'repo'))[1]).toMatch(/^▸ moved  /)
})

test('a root moved to a folder with no plan drops the old plan, and one within the repository changes nothing', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.dirs.add('/repo/packages')
  w.sessionRoot = '/repo/packages'
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  w.dirs.add('/empty')
  w.sessionRoot = '/empty'
  w.detect = null
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('none')
  expect(await headline(pane, 'repo')).toBe('none')
})

test('a repository answer about a root the session has left is dropped', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const detects = w.vcsPaths.length
  let release = () => {}
  w.hold = new Promise<void>(resolve => {
    release = resolve
  })
  const refreshed = pane.press({ key: 'pane-refresh' })
  for (let i = 0; i < 200 && w.vcsPaths.length === detects; i += 1) await pane.find({ key: 'header' })
  expect(w.vcsPaths.at(-1)).toBe('/repo')
  moved(w, '/wt')
  w.detect = detect({ root: '/wt', branch: 'moved' })
  const ticked = w.clock.advance(1000)
  for (let i = 0; i < 200 && (await rowText(pane, 'plans'))[0] !== 'Moved plan'; i += 1);
  w.hold = null
  release()
  await refreshed
  await ticked
  expect(await pane.find({ key: 'repo' })).toBe(undefined)
  await w.clock.advance(1000)
  expect((await rowText(pane, 'repo'))[1]).toMatch(/^▸ moved  /)
})

test('UX-10: with the pane closed the reminder names the plans of the root the session moved to', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  await mainStep($)
  moved(w, '/wt')
  w.tokens = 300_000
  await mainStep($)
  w.tokens = 560_000
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV), remind('560k', '500k', 'Moved plan')])
})

test('UX-9: a plan file is read again only when its mtime changes, in the pane and at a step', async ($, on) => {
  const w = world(on, { tokens: 560_000, files: { [D1]: UNMARKED } })
  const reads = () => w.calls.filter(call => call === `read /repo/${D1}`).length
  await opened($)
  expect(reads()).toBe(1)
  await w.clock.advance(3000)
  await mainStep($)
  await mainStep($)
  expect(reads()).toBe(1)
  w.files[`/repo/${D1}`] = { text: UNMARKED, mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect(reads()).toBe(2)
})

test('P1: a file that could not be read is read again the next second, its time unchanged', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  w.failRead.add(`/repo/${SECOND}`)
  const pane = await opened($)
  expect(await place(pane)).toBe('plan 1 of 1')
  w.failRead.clear()
  await w.clock.advance(1000)
  expect(await place(pane)).toBe('1 of 2')
})

test('P2: a repository that is slow to read is read less often, 20 times what its last read took', async ($, on) => {
  const w = world(on)
  await opened($)
  const reads = () => w.calls.filter(call => call === 'vcs.detect').length
  let release = () => {}
  w.hold = new Promise(resolve => {
    release = resolve
  })
  await w.clock.advance(5000)
  expect(reads()).toBe(2)
  await w.clock.advance(1000)
  release()
  w.hold = null
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
  await w.clock.advance(18_000)
  expect(reads()).toBe(2)
  await w.clock.advance(2000)
  expect(reads()).toBe(3)
  await w.clock.advance(5000)
  expect(reads()).toBe(4)
})

test('D7: a turn\'s end and a session\'s start answer while the repository is still being read', async ($, on) => {
  const w = world(on)
  let release = () => {}
  w.hold = new Promise<void>(resolve => {
    release = resolve
  })
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  const isDone = async (work: Promise<unknown>) => {
    let done = false
    void work.then(() => (done = true))
    for (let i = 0; i < 200 && !done; i += 1) await pane.find({ key: 'header' })
    return done
  }
  const started = $.session.start(START)
  const hasStarted = await isDone(started)
  const reading = w.clock.advance(0)
  for (let i = 0; i < 200 && w.vcsPaths.length === 0; i += 1) await pane.find({ key: 'header' })
  const ended = $.turn.complete(TURN)
  const hasEnded = await isDone(ended)
  // Asked while the read was held; let everything go before judging, so a failure leaves nothing behind.
  const asked = w.vcsPaths.length
  w.hold = null
  release()
  await Promise.all([started, ended, reading])
  await w.clock.advance(0)
  expect({ hasStarted, asked, hasEnded }).toEqual({ hasStarted: true, asked: 1, hasEnded: true })
  expect((await rowText(pane, 'repo'))[0]).toBe('⬢ acme/orders')
})

test('D8: a request does not wait for what the cockpit does beside it', async ($, on) => {
  const w = world(on, { tokens: 560_000 })
  await sessionStart($, START)
  await mainStep($)
  expect(w.saidAtRequest).toEqual([0])
  expect(w.said().length).toBe(1)
})

test('UX-9: a second repository read waits for the one in flight', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const count = (name: string) => w.calls.filter(call => call === name).length
  const detects = count('vcs.detect')
  const breakdowns = count('usage breakdown')
  let release = () => {}
  w.hold = new Promise<void>(resolve => {
    release = resolve
  })
  const refreshed = pane.press({ key: 'pane-refresh' })
  for (let i = 0; i < 200 && count('vcs.detect') === detects; i += 1) await pane.find({ key: 'header' })
  const completed = turnEnd($, TURN)
  for (let i = 0; i < 200 && count('usage breakdown') < breakdowns + 2; i += 1) await pane.find({ key: 'header' })
  for (let i = 0; i < 20; i += 1) await pane.find({ key: 'header' })
  expect(count('usage breakdown')).toBe(breakdowns + 2)
  expect(count('vcs.detect')).toBe(detects + 1)
  w.hold = null
  release()
  await refreshed
  await completed
  expect(count('vcs.detect')).toBe(detects + 1)
})

test('UX-9: while placed, the folder each second, the repository every 5 s and at a turn end, the account once', async ($, on) => {
  const w = world(on)
  await opened($)
  const count = (pattern: RegExp) => w.calls.filter(call => pattern.test(call)).length
  const lists = count(/^list \/repo\/docs\/dforge\/plans$/)
  const repo = count(/^vcs\.status$/)
  expect(repo).toBe(1)
  expect(count(/\.claude\.json$/)).toBe(1)
  await w.clock.advance(4000)
  expect(count(/^list \/repo\/docs\/dforge\/plans$/)).toBe(lists + 4)
  expect(count(/^vcs\.status$/)).toBe(1)
  await w.clock.advance(1000)
  expect(count(/^vcs\.status$/)).toBe(2)
  await turnEnd($, TURN)
  expect(count(/^vcs\.status$/)).toBe(3)
  await w.clock.advance(10_000)
  expect(count(/\.claude\.json$/)).toBe(1)
  expect(count(/^process |^write /)).toBe(0)
})

test('UX-9: the time to a reset and the elapsed marks are redrawn each minute', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  expect(await rowText(pane, 'account')).toContain('    ◷ 2h45m  on pace')
  await w.clock.advance(60_000)
  expect(await rowText(pane, 'account')).toContain('    ◷ 2h44m  on pace')
})

test('UX-9: a change shows within a second, and the context is read at a turn end', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('### Phase 3: Streaming writer', '### Phase 3: Streaming writer (done)'), mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('3 of 4 phases · approved 2026-12-10')
  w.tokens = 420_000
  await turnEnd($, TURN)
  expect(await headline(pane, 'context')).toBe('42% of 1M')
})

test('UX-9: while the pane is closed only a main-loop step reads, the context alone', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await sessionStart($, START)
  await w.clock.advance(6000)
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  await stepTurn($, STEP)
  await turnEnd($, TURN)
  expect(w.calls.filter(call => /^(list|read|exists) |^usage|^vcs\.|^session\.repo/.test(call))).toEqual(['usage'])
})

test('UX-9: a pane that waited and is then placed reads everything', async ($, on) => {
  const w = world(on, { isPlaced: false })
  await sessionStart($, START)
  expect(w.calls.filter(call => /^(list|read) |^usage|^vcs\./.test(call))).toEqual([])
  w.isPlaced = true
  await w.clock.advance(1000)
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  expect(await headline(pane, 'context')).toBe('38% of 1M')
  expect(await headline(pane, 'repo')).toBe('● dirty')
  expect(await headline(pane, 'account')).toBe('Claude Max')
})

test('UX-9: a session switch rereads everything, the account included', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('Export orders to CSV', 'Export orders to TSV'), mtimeMs: NOW - 60_000 }
  w.files[ACCOUNT_FILE] = { text: JSON.stringify({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Pro' } }), mtimeMs: NOW }
  w.sessionId = 's2'
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to TSV')
  expect(await headline(pane, 'account')).toBe('Claude Pro')
})

test('the repository is read one call at a time and never by a process', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  await w.clock.advance(5000)
  await turnEnd($, TURN)
  const vcs = w.calls.filter(call => /^vcs\./.test(call))
  for (let i = 0; i < vcs.length; i += 2) expect([vcs[i], vcs[i + 1]]).toEqual(['vcs.detect', 'vcs.status'])
  expect(w.calls.filter(call => call.startsWith('process '))).toEqual([])
})

// ---- UX-1 to UX-4: the command, collapsing, the switcher, Refresh ----

test('UX-1: the command opens with focus, closes, answers its usage, and says when it waits', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await sessionStart($, START)
  expect((await $.command.run(run('nonsense'))).text).toBe('Usage: /dforge:cockpit [settings]')
  expect((await $.command.run(run())).text).toBe('Cockpit opened.')
  expect(w.calls).toContain('open dforge-cockpit focus')
  expect((await $.command.run(run())).text).toBe('Cockpit closed.')
  w.isPlaced = false
  expect((await $.command.run(run())).text).toBe('Cockpit waiting: the terminal is too narrow')
})

test('UX-1: a pane opened at start and still waiting for room is not closed by the command', async ($, on) => {
  const w = world(on, { isPlaced: false })
  await sessionStart($, START)
  expect(w.calls).toContain('open dforge-cockpit')
  expect((await $.command.run(run())).text).toBe('Cockpit waiting: the terminal is too narrow')
  expect(w.calls.some(call => call.startsWith('close '))).toBe(false)
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit waiting: the terminal is too narrow')
})

test('UX-1: /dforge:cockpit settings opens the pane on settings, or switches an open one', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await sessionStart($, START)
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit opened.')
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe(' dforge · settings ')
  await pane.press({ key: 'settings-back' })
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit opened.')
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe(' dforge · settings ')
  expect(w.isPaneUp).toBe(true)
})

test('UX-2: a card title collapses and opens the card, and the set is stored', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'plans-title' })
  expect(await rowsOf(pane, 'plans')).toEqual([])
  expect(w.stored.collapsed).toEqual(['plans'])
  expect(await label(pane, 'plans-title')).toBe('▸ Plans')
  await pane.press({ key: 'plans-title' })
  expect((await rowsOf(pane, 'plans')).length).toBeGreaterThan(5)
  expect(w.stored.collapsed).toEqual([])
})

test('UX-3: the plans step in order, the shown one is held by path, and a removed one falls back', async ($, on) => {
  const w = world(on, { files: { [`${FOLDER}/a.md`]: { text: OTHER('Plan A'), mtimeMs: NOW - 1000 }, [`${FOLDER}/b.md`]: { text: OTHER('Plan B'), mtimeMs: NOW - 2000 } } })
  const pane = await opened($)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan A')
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan B')
  expect(w.stored.plans).toEqual({ '/repo': `${FOLDER}/b.md` })
  w.files[`/repo/${FOLDER}/b.md`] = { text: OTHER('Plan B'), mtimeMs: NOW + 500 }
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan B')
  expect(await place(pane)).toBe('1 of 2')
  delete w.files[`/repo/${FOLDER}/b.md`]
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan A')
  expect(await place(pane)).toBe('plan 1 of 1')
})

test('UX-4: Refresh toasts at once, then names the cards that changed', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  expect(w.toasts.slice(-2)).toEqual(['Rereading…', 'Reread: no change'])
  w.files[`/repo/${D1}`] = { text: BUILT(PLAN_TEXT), mtimeMs: NOW + 1 }
  w.status = CLEAN
  await pane.press({ key: 'pane-refresh' })
  expect(w.toasts.slice(-2)).toEqual(['Rereading…', 'Reread: Plans, Repo changed'])
  w.files[ACCOUNT_FILE] = { text: JSON.stringify({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Pro' } }), mtimeMs: NOW }
  await pane.press({ key: 'pane-refresh' })
  expect(w.toasts.at(-1)).toBe('Reread: Account changed')
})

test('UX-4: Settings opens the view, and Back returns to the cards', async ($, on) => {
  world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-settings' })
  expect(await pane.find({ key: 'plans' })).toBeUndefined()
  expect((await pane.find({ key: 'settings-back' }))?.props.hotkey).toBe('b')
  await pane.press({ key: 'settings-back' })
  expect(await headline(pane, 'plans')).toBe('2 of 4 phases · approved 2026-12-10')
})

// ---- UX-5 to UX-8: the settings ----

async function inSettings($: any, surface: Surface = 'terminal', columns = 56) {
  const pane = await opened($, surface, columns)
  await pane.press({ key: 'pane-settings' })
  return pane
}

test('UX-5: a card toggle hides the card at once, and the last one stays', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-plans' })
  expect(w.stored.hidden).toEqual(['plans'])
  expect(await label(pane, 'card-plans')).toBe('· Plans')
  for (const key of ['account', 'context']) await pane.press({ key: `card-${key}` })
  expect(w.stored.hidden).toEqual(['account', 'context', 'plans'])
  await pane.press({ key: 'card-repo' })
  expect(w.toasts.at(-1)).toBe('Keep one card shown')
  expect(w.stored.hidden).toEqual(['account', 'context', 'plans'])
  await pane.press({ key: 'settings-back' })
  expect(await pane.find({ key: 'repo' })).toBeDefined()
  expect(await pane.find({ key: 'plans' })).toBeUndefined()
})

test('UX-5: Usage limits takes the limit rows out of Account', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'option-limits' })
  expect(w.stored.limits).toBe(false)
  expect(await label(pane, 'option-limits')).toBe('· shown in Account')
  await pane.press({ key: 'settings-back' })
  expect(await rowText(pane, 'account')).toEqual(['◉ dev@example.com', 'λ Opus 5.5  ▲ high effort', '◎ remote on no device yet  ⌂ ~/.claude'])
})

test('UX-6: Open at start is stored, and the next session follows it', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'open-never' })
  expect(w.stored.openAtStart).toBe('never')
  expect(await label(pane, 'open-never')).toBe('(•) Never')
  expect(await label(pane, 'open-always')).toBe('( ) Always')
  w.calls.length = 0
  w.isPaneUp = false
  w.sessionId = 's2'
  await sessionStart($, START)
  expect(w.calls.some(call => call.startsWith('open '))).toBe(false)
})

test('open at start: With a plan reads the folder once and opens only when a plan is there', async ($, on) => {
  const w = world(on, { files: {} })
  w.stored.openAtStart = 'with-plan'
  await sessionStart($, START)
  expect(w.calls.some(call => call.startsWith('open '))).toBe(false)
  const listed = w.calls.filter(call => call.startsWith('list ')).length
  await w.clock.advance(5000)
  expect(w.calls.filter(call => call.startsWith('list ')).length).toBe(listed)
})

test('open at start: With a plan opens when the folder holds one', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'with-plan'
  await sessionStart($, START)
  expect(w.calls).toContain('open dforge-cockpit')
})

test('UX-7: the budget steps by 5% from 20 to 90, is stored at once, and moves Context', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  expect((await pane.find({ key: 'budget-lower' }))?.props.hotkey).toBe('-')
  expect((await pane.find({ key: 'budget-raise' }))?.props.hotkey).toBe('+')
  await pane.press({ key: 'budget-lower' })
  expect(w.stored.budget).toBe(45)
  expect((await pane.find({ key: 'budget-value' }))?.text.trim()).toBe('45%')
  expect((await pane.find({ key: 'budget-tokens' }))?.text.trim()).toBe('450k of 1M')
  await pane.press({ key: 'settings-back' })
  expect((await rowText(pane, 'context'))[1]).toBe('380k / 1M  ┃ handoff 450k  70k left')
  expect((await rowText(pane, 'context'))[0]?.indexOf('┃')).toBe(Math.floor((45 * 46) / 100))
  await pane.press({ key: 'pane-settings' })
  for (let i = 0; i < 10; i += 1) await pane.press({ key: 'budget-raise' })
  expect(w.stored.budget).toBe(90)
  expect(w.toasts.at(-1)).toBe('90% is the most')
})

test('UX-7: budget presses that overlap each count', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await Promise.all([1, 2, 3].map(() => pane.press({ key: 'budget-lower' })))
  expect(w.stored.budget).toBe(35)
})

test('UX-7: a budget at or past compaction is held one step under it, and the settings say so', async ($, on) => {
  const w = world(on, { tokens: 120_000, window: 200_000, compactAt: 160_000 })
  w.stored.budget = 90
  const pane = await inSettings($)
  expect((await pane.find({ key: 'budget-tokens' }))?.text.trim()).toBe('150k of 200k · compaction 80% · held at 75%')
})

test('UX-8: Reset options asks first; Keep them changes nothing, Reset restores every option and drops the old keys', async ($, on) => {
  const w = world(on)
  Object.assign(w.stored, { hidden: ['repo'], limits: false, openAtStart: 'with-plan', collapsed: ['plans'], budget: 30, cards: ['plan'], folders: { '/repo': 'x' } })
  const pane = await opened($)
  await $.command.run(run('settings'))
  await pane.press({ key: 'options-reset' })
  expect((await pane.find({ key: 'reset-keep' }))?.props.hotkey).toBe('k')
  await pane.press({ key: 'reset-keep' })
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe(' dforge · settings ')
  expect(w.stored.budget).toBe(30)
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  for (const key of ['hidden', 'limits', 'openAtStart', 'collapsed', 'budget', 'cards', 'folders']) expect({ key, value: w.stored[key] }).toEqual({ key, value: undefined })
  expect((await pane.find({ key: 'budget-value' }))?.text.trim()).toBe('50%')
  expect(await label(pane, 'open-always')).toBe('(•) Always')
  await pane.press({ key: 'settings-back' })
  expect(await pane.find({ key: 'repo' })).toBeDefined()
  expect((await rowText(pane, 'context'))[1]).toBe('380k / 1M  ┃ handoff 500k  120k left')
})

test('settings hold after a reload: a new session reads them back', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-repo' })
  await pane.press({ key: 'budget-lower' })
  w.sessionId = 's2'
  await sessionStart($, START)
  await pane.unmount()
  const again = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect(await again.find({ key: 'repo' })).toBeUndefined()
  expect((await rowText(again, 'context'))[1]).toBe('380k / 1M  ┃ handoff 450k  70k left')
})

test('the cockpit writes no file and runs no process', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  await pane.press({ key: 'plans-title' })
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'settings-back' })
  await w.clock.advance(65_000)
  await stepTurn($, STEP)
  await turnEnd($, TURN)
  await $.command.run(run())
  expect(w.calls.filter(call => call.startsWith('write ') || call.startsWith('process '))).toEqual([])
})

// ---- UX-10: the budget reaches the model ----

const remind = (tokens: string, budget: string, plan: string) =>
  `dforge: the context is past the handoff budget (${tokens} of ${budget}). If you are building or verifying ${plan}, finish the phase in hand (or the Verify step), commit it, run dforge:handoff and stop.`
const noted = (percent: number, tokens: string) => `dforge: the handoff budget is ${percent}% of the context window (${tokens}); hand off at a phase end past it.`
const HALF = 'dforge: the handoff budget is back to half the window.'
const CSV = 'Export orders to CSV'
// Each step a turn of its own, as the main loop numbers them.
let stepNo = 0
const mainStep = ($: any) => stepTurn($, { ...STEP, turnId: `m${(stepNo += 1)}` })

async function closedSession($: any, on: any, given: Given = {}) {
  const w = world(on, given)
  w.stored.openAtStart = 'never'
  await sessionStart($, START)
  return w
}

test('UX-10: one reminder above the budget with the pane closed, and none again until a reading at or under it', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, tokens: 560_000 })
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV)])
  const lists = w.calls.filter(call => call.startsWith('list ')).length
  w.tokens = 600_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  // Told: the folder is not listed again.
  expect(w.calls.filter(call => call.startsWith('list ')).length).toBe(lists)
  w.tokens = 500_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  w.tokens = 510_000
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV), remind('510k', '500k', CSV)])
  expect(w.calls.filter(call => /^vcs\.|^session\.repo|^write |^process /.test(call))).toEqual([])
})

test('UX-10: a crossing in a turn\'s last reply reminds at the next turn\'s first step', async ($, on) => {
  const w = await closedSession($, on, { tokens: 400_000 })
  await mainStep($)
  expect(w.said()).toEqual([])
  w.tokens = 560_000
  await turnEnd($, TURN)
  expect(w.said()).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV)])
})

test('UX-10: with no token reading (a fresh or compacted context) nothing, until a reading', async ($, on) => {
  const w = await closedSession($, on, { tokens: undefined })
  await mainStep($)
  expect(w.said()).toEqual([])
  w.tokens = 560_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'a', toolUses: [] }] } as any)
  w.tokens = undefined
  await mainStep($)
  w.tokens = 300_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  w.tokens = 560_000
  await mainStep($)
  expect(w.said().length).toBe(2)
})

test('UX-10: the reminder names one plan, two, or a count past two', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  const again = async () => {
    w.tokens = 300_000
    await mainStep($)
    w.tokens = 560_000
    await mainStep($)
  }
  await mainStep($)
  w.files[`/repo/${SECOND}`] = { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 }
  await again()
  w.files[`/repo/${FOLDER}/2026-11-20-third.md`] = { text: OTHER('Third plan'), mtimeMs: NOW - 99_000 }
  await again()
  expect(w.said()).toEqual([remind('560k', '500k', CSV), remind('560k', '500k', `${CSV} or Other plan`), remind('560k', '500k', 'one of 3 plans in flight')])
})

test('UX-10: a subagent\'s step decides nothing', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  expect(w.said()).toEqual([])
  expect(w.calls.filter(call => call === 'usage')).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV)])
})

test('UX-10: none with no plan in flight, an unapproved plan or a report; one when a plan comes into flight', async ($, on) => {
  const w = await closedSession($, on, {
    tokens: 560_000,
    files: {
      [D1]: UNMARKED,
      [`${FOLDER}/2026-11-02-importer.md`]: { text: OLDER.replace('## Milestone 1: Queue', '## Phases\n\n### Phase 1: Queue (done)'), mtimeMs: NOW - 99_000 },
      [`${FOLDER}/2026-12-05-done.md`]: { text: OTHER('Done plan'), mtimeMs: NOW - 80_000 },
      [`${FOLDER}/2026-12-05-done.verify.md`]: { text: FINISHED_REPORT.replace('2026-12-10-export-csv.md', '2026-12-05-done.md'), mtimeMs: NOW - 70_000 },
    },
  })
  await mainStep($)
  await mainStep($)
  expect(w.said()).toEqual([])
  w.files[`/repo/${NOTE}`] = { text: NOTE_TEXT, mtimeMs: NOW }
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', CSV)])
})

test('UX-10: a budget lowered under the context reminds at the next step; one raised above it re-arms', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await mainStep($)
  expect(w.said()).toEqual([])
  for (let i = 0; i < 3; i += 1) await pane.press({ key: 'budget-lower' })
  expect(w.said()).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([noted(35, '350k'), remind('380k', '350k', CSV)])
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  await pane.press({ key: 'budget-lower' })
  await mainStep($)
  expect(w.said()).toEqual([noted(35, '350k'), remind('380k', '350k', CSV), noted(40, '400k'), noted(35, '350k'), remind('380k', '350k', CSV)])
})

test('UX-10: a refused append is told again at the next step', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  w.stored.budget = 40
  w.denyAppend = true
  await mainStep($)
  expect(w.said()).toEqual([])
  w.denyAppend = false
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), remind('560k', '400k', CSV)])
})

test('UX-10: the note, none at 50%, one with the last value after presses, back to half, and again after a compaction', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  const compact = (input: Record<string, unknown>) => $.session.compact({ messages: [{ role: 'user', text: 'a', toolUses: [] }], ...input } as any)
  await mainStep($)
  expect(w.said()).toEqual([])
  for (let i = 0; i < 3; i += 1) await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k')])
  await pane.press({ key: 'budget-raise' })
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), HALF])
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'budget-lower' })
  await mainStep($)
  expect(w.said().length).toBe(3)
  // A precompute, a skipped compaction and a subagent's compaction forget nothing.
  await compact({ trigger: 'precompute' })
  w.skipCompact = true
  await compact({ trigger: 'manual' }).catch(() => undefined)
  w.skipCompact = false
  await compact({ trigger: 'auto', agentId: 'agent-1' })
  await mainStep($)
  expect(w.said().length).toBe(3)
  await compact({ trigger: 'auto' })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), HALF, noted(40, '400k'), noted(40, '400k')])
})

test('UX-10: a budget stored by another session is used at the next step', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.stored.budget = 40
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k')])
  expect((await rowText(pane, 'context'))[1]).toBe('380k / 1M  ┃ handoff 400k  20k left')
})

test('tokens: every request counts, a subagent\'s too, cached input apart, and the counts last with the transcript', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  expect((await rowText(pane, 'context')).length).toBe(2)
  w.usage = { input_tokens: 100, cache_read_input_tokens: 6000, cache_creation_input_tokens: 1900, output_tokens: 250 }
  await mainStep($)
  expect((await rowText(pane, 'context')).at(-1)).toBe('↓ 8k in  ◈ 75% cached  ↑ 250 out')
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  await Promise.all([stepTurn($, { ...STEP, agentId: 'agent-2' }), stepTurn($, { ...STEP, agentId: 'agent-3' })])
  expect((await rowText(pane, 'context')).at(-1)).toBe('↓ 32k in  ◈ 75% cached  ↑ 1k out')
  w.usage = null
  await mainStep($)
  expect((await rowText(pane, 'context')).at(-1)).toBe('↓ 32k in  ◈ 75% cached  ↑ 1k out')
  expect(w.tokenSets.length).toBeGreaterThanOrEqual(4)
  for (const one of w.tokenSets) expect(one.lasts).toBe('transcript')
})

test('UX-10: a resume brings told and noted back, and every write of them lasts with the transcript', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  w.stored.budget = 40
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), remind('560k', '400k', CSV)])
  w.sessionId = 's2'
  await sessionStart($, START)
  await mainStep($)
  expect(w.said().length).toBe(2)
  w.tokens = 300_000
  await mainStep($)
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'a', toolUses: [] }] } as any)
  await mainStep($)
  expect(w.said().length).toBe(3)
  expect(w.sets.length).toBeGreaterThanOrEqual(3)
  for (const one of w.sets) expect(one.lasts).toBe('transcript')
})
