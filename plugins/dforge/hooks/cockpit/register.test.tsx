import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { clockText } from './view.mjs'

// The engine beneath the cockpit. Paths are compared without a drive letter
// and with forward slashes: on Windows the kit hands hooks `C:\repo\…`.
const norm = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '').replace(/\/+$/, '')
const NOW = Date.parse('2026-12-15T12:04:31.000Z')

type File = { text: string; mtimeMs: number }
type World = {
  files: Record<string, File>
  dirs: Set<string>
  tokens?: number
  window: number
  compactAt?: number
  limits: { kind: string; percentUsed: number }[]
  stored: Record<string, unknown>
  sessionId: string
  sessionRoot: string
  isPlaced: boolean
  isPaneUp: boolean
  calls: string[]
  toasts: string[]
  failList: Set<string>
  failRead: Set<string>
  clock: { advance: (ms: number) => Promise<void> }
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
- 2026-12-11 phase 2: column order comes from the table config — one source of truth
- 2026-12-11 phase 2: CSV dialect RFC 4180 with CRLF — Excel opens it unchanged
- 2026-12-11 phase 2: dates as ISO 8601 UTC — sortable
- 2026-12-12 phase 3: the writer flushes every 1000 rows — memory stays flat on the 2M-row sample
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

**Plan:** docs/plans/2026-12-10-export-csv.md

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
const BUILT = (text: string): string => text.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)')
const OTHER = (title: string) => `# ${title}\n\n**Asked:** 1. One thing.\n**Approved:** 2026-12-01\n\n## Phases\n\n### Phase 1: Only (done)\n### Phase 2: Last\n`
const D1 = 'docs/plans/2026-12-10-export-csv.md'
const NOTE = 'docs/plans/2026-12-10-export-csv.handoff.md'
const REPORT = 'docs/plans/2026-12-10-export-csv.verify.md'
const LOG_ROWS = [
  '2026-12-11 phase 2: CSV dialect RFC 4180 with CRLF —',
  '  Excel opens it unchanged',
  '2026-12-11 phase 2: dates as ISO 8601 UTC — sortable',
  '2026-12-12 phase 3: the writer flushes every 1000',
  '  rows — memory stays flat on the 2M-row sample',
]
const NOTE_ROWS = ['…/2026-12-10-export-csv.handoff.md', 'Next: Phase 3: write the streaming writer test', '2 done and checked · 1 not verified · ✗ 1 gap']

function world(on: any, given: Partial<Omit<World, 'files'>> & { files?: Record<string, string | File> } = {}): World {
  const files: Record<string, File> = {}
  for (const [path, value] of Object.entries(given.files ?? { [D1]: PLAN_TEXT })) files[`/repo/${path}`] = typeof value === 'string' ? { text: value, mtimeMs: NOW - 60_000 } : value
  const w: World = {
    dirs: new Set(['/repo', '/repo/.git']),
    window: 1_000_000,
    limits: [{ kind: 'five_hour', percentUsed: 22 }, { kind: 'seven_day', percentUsed: 41 }],
    stored: {},
    sessionId: 's1',
    sessionRoot: '/repo',
    isPlaced: true,
    isPaneUp: false,
    calls: [],
    toasts: [],
    failList: new Set(),
    failRead: new Set(),
    ...given,
    files,
    clock: mock.clock(on, { now: NOW }),
  } as World
  if (!('tokens' in given)) w.tokens = 380_000
  for (const path of Object.keys(files)) for (let dir = path.replace(/\/[^/]*$/, ''); dir.length > 0; dir = dir.replace(/\/[^/]*$/, '')) w.dirs.add(dir)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', (_: unknown, e: any) => ({ text: e.answer }))
  on('session.root', () => ({ value: w.sessionRoot }))
  on('session.id', () => ({ value: w.sessionId }))
  on('session.usage', (_: unknown, e: any) => {
    w.calls.push(e?.breakdown ? 'usage breakdown' : 'usage')
    const context: any = { window: w.window, ...(w.tokens === undefined ? {} : { tokens: w.tokens }) }
    if (e?.breakdown) context.breakdown = { categories: [], isAutoCompactEnabled: w.compactAt !== undefined, autoCompactThreshold: w.compactAt }
    return { value: { startedAt: NOW - 3_600_000, context, rateLimits: w.limits } }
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
const run = (args = ''): CommandRunInput => ({ command: 'dforge:cockpit', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })
const PANE = (columns = 56) =>
  ({
    plugin: 'dforge',
    component: 'Pane',
    requestId: 'dforge-cockpit',
    props: { title: 'dforge', isFocused: false, bodyColumns: columns, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  }) as const
const SURFACES = ['terminal', 'desktop'] as const

async function rows(pane: any, key: string): Promise<string[]> {
  const out: string[] = []
  for (let i = 0; ; i += 1) {
    const row = await pane.find({ key: `${key}-row-${i}` })
    if (row === undefined) return out
    out.push(row.text)
  }
}
const headline = async (pane: any, key: string) => (await pane.find({ key: `${key}-headline` }))?.text
// Every drawn card: a rounded frame, filled on the desktop only.
async function framed(pane: any, surface: string) {
  for (const key of ['plan', 'phases', 'handoff', 'verify', 'log', 'context']) {
    const card = await pane.find({ key })
    if (card === undefined) continue
    expect(card.props.borderStyle).toBe('round')
    expect(card.props.backgroundColor).toBe(surface === 'desktop' ? '#8080800f' : undefined)
  }
}

// Starts a session with the cockpit's default (open at start), at the given width.
async function opened($: any, surface: 'terminal' | 'desktop' = 'terminal', columns = 56) {
  await $.session.start({ ...START, surface })
  return $.ui.mount({ ...PANE(columns), surface })
}

for (const surface of SURFACES) {
  test(`S2 on ${surface}: the six cards of D1, framed in their colours`, async ($, on) => {
    world(on)
    const pane = await opened($, surface)
    expect((await pane.find({ key: 'header-switcher' }))?.text).toBe('plan 1 of 1')
    expect((await pane.find({ key: 'header-read' }))?.text).toBe(clockText(NOW))
    expect(await headline(pane, 'plan')).toBe('approved 2026-12-10')
    expect(await rows(pane, 'plan')).toEqual(['Export orders to CSV', D1, '6 asks · panel: 3 confirmed and fixed, 1 refuted'])
    expect(await headline(pane, 'phases')).toBe('2 of 4')
    expect(await rows(pane, 'phases')).toEqual(['✓ 1 Parse the order query', '✓ 2 Column mapping', '▸ 3 Streaming writer', '· 4 Download button', 'Session 2 of 3: phases 3-4, then Verify'])
    expect(await headline(pane, 'context')).toBe('38% of 1M')
    expect(await rows(pane, 'context')).toEqual([
      '████████████████████······┃·························',
      '380k of 1M · line 500k (50%) · 120k to the line',
      '5h limit 22% · weekly 41%',
    ])
    expect(await headline(pane, 'handoff')).toBe('no note')
    expect(await rows(pane, 'handoff')).toEqual(['Hand off after phase 4 (the session break).'])
    expect(await headline(pane, 'verify')).toBe('not run')
    expect(await rows(pane, 'verify')).toEqual(['No report next to the plan yet.'])
    expect(await headline(pane, 'log')).toBe('5 entries · last 3')
    expect(await rows(pane, 'log')).toEqual(LOG_ROWS)
    const colors: Record<string, string> = { plan: 'yellow', phases: 'magenta', handoff: 'blue', verify: 'green', log: 'gray', context: 'cyan' }
    for (const [key, color] of Object.entries(colors)) {
      expect((await pane.find({ key }))?.props).toMatchObject({ borderStyle: 'round', borderColor: color })
      expect((await pane.find({ key }))?.props.backgroundColor).toBe(surface === 'desktop' ? '#8080800f' : undefined)
    }
  })

  test(`S1 on ${surface}: no plan, no context reading yet`, async ($, on) => {
    world(on, { files: {}, tokens: undefined })
    const pane = await opened($, surface)
    expect((await pane.find({ key: 'header-switcher' }))?.text).toBe('no plan')
    expect(await rows(pane, 'plan')).toEqual(['No dforge plan in docs/plans, docs/dforge/plans or', 'plans.', 'dforge:planning writes one; Settings can name', 'another folder.'])
    expect(await headline(pane, 'context')).toBe('no reading yet')
    expect(await pane.find({ key: 'phases' })).toBeUndefined()
  })

  test(`S13 on ${surface}: D2 at 380k, every card with a note under the line`, async ($, on) => {
    world(on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'plan')).toBe('approved 2026-12-10')
    expect(await headline(pane, 'phases')).toBe('2 of 4')
    expect(await headline(pane, 'handoff')).toBe('note 2 · 2026-12-12')
    expect(await rows(pane, 'handoff')).toEqual(NOTE_ROWS)
    expect(await headline(pane, 'verify')).toBe('not run')
    expect(await rows(pane, 'log')).toEqual(LOG_ROWS)
    expect(await headline(pane, 'context')).toBe('38% of 1M')
    for (const key of ['plan', 'phases', 'handoff', 'verify', 'log', 'context']) {
      expect((await pane.find({ key }))?.props.borderStyle).toBe('round')
      expect((await pane.find({ key }))?.props.backgroundColor).toBe(surface === 'desktop' ? '#8080800f' : undefined)
    }
  })
}

for (const surface of SURFACES) {
  test(`S1b: a folder set in settings that holds no plan is named on ${surface}`, async ($, on) => {
    const w = world(on, { files: { 'docs/specs/plans/readme.md': '# Read me\n' } })
    w.stored.folders = { '/repo': 'docs/specs/plans' }
    const pane = await opened($, surface)
    expect(await rows(pane, 'plan')).toEqual(['No dforge plan in docs/specs/plans (set in', 'Settings).'])
    await framed(pane, surface)
  })

  test(`S2u: an unmarked plan claims no progress on ${surface}`, async ($, on) => {
    world(on, { files: { [D1]: PLAN_TEXT.replace(/ \(done\)/g, '') } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'phases')).toBe('4 · progress not recorded')
    expect(await rows(pane, 'phases')).toEqual(['· 1 Parse the order query', '· 2 Column mapping', '· 3 Streaming writer', '· 4 Download button', 'Sessions: 1: phases 1-2 · 2: phases 3-4 · 3: Verify'])
    await framed(pane, surface)
  })

  test(`S3: past the line the Context card turns yellow on ${surface}`, async ($, on) => {
    world(on, { tokens: 560_000 })
    const pane = await opened($, surface)
    expect(await headline(pane, 'context')).toBe('56% of 1M · past line')
    expect(await rows(pane, 'context')).toEqual(['██████████████████████████┃██·······················', '560k of 1M · line 500k (50%) · 60k past the line', '5h limit 22% · weekly 41%'])
    expect((await pane.find({ key: 'context' }))?.props.borderColor).toBe('yellow')
    expect(await headline(pane, 'handoff')).toBe('due · no note')
    expect(await rows(pane, 'handoff')).toEqual(['Hand off at the end of phase 3: past the line.', 'Commit the phase, then run dforge:handoff.'])
    await framed(pane, surface)
  })

  test(`S3: past the line with a note, the due line leads and the note follows on ${surface}`, async ($, on) => {
    world(on, { tokens: 560_000, files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'handoff')).toBe('due · note 2 · 2026-12-12')
    expect(await rows(pane, 'handoff')).toEqual(['Hand off at the end of phase 3: past the line.', 'Commit the phase, then run dforge:handoff.', ...NOTE_ROWS])
    expect((await pane.find({ key: 'handoff' }))?.props.borderColor).toBe('blue')
    await framed(pane, surface)
  })

  test(`S3: the due line appears when a turn takes the context past the line on ${surface}`, async ($, on) => {
    const w = world(on)
    const pane = await opened($, surface)
    expect(await headline(pane, 'handoff')).toBe('no note')
    w.tokens = 520_000
    await $.turn.complete(TURN)
    expect(await headline(pane, 'handoff')).toBe('due · no note')
    await framed(pane, surface)
  })

  test(`S4: a note written while the pane is open shows within a second on ${surface}`, async ($, on) => {
    const w = world(on)
    const pane = await opened($, surface)
    w.files[`/repo/${NOTE}`] = { text: NOTE_TEXT, mtimeMs: NOW + 1 }
    await w.clock.advance(1000)
    expect(await headline(pane, 'handoff')).toBe('note 2 · 2026-12-12')
    expect(await rows(pane, 'handoff')).toEqual(NOTE_ROWS)
    await framed(pane, surface)
  })

  test(`S5: all phases built names Verify next on ${surface}`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT) } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'phases')).toBe('4 of 4 · all built')
    expect(await rows(pane, 'phases')).toEqual(['✓ 1 Parse the order query', '✓ 2 Column mapping', '✓ 3 Streaming writer', '✓ 4 Download button', 'All phases built · next: Verify (session 3)'])
    expect(await headline(pane, 'handoff')).toBe('no note')
    expect(await rows(pane, 'handoff')).toEqual(['Next: run dforge:verifying (session 3).'])
    expect(await headline(pane, 'verify')).toBe('not run')
    expect(await rows(pane, 'verify')).toEqual(['No report next to the plan yet.'])
    await framed(pane, surface)
  })

  test(`S6: the report next to the plan, with a gap on ${surface}`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: REPORT_TEXT } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'verify')).toBe('4 of 6 checked')
    expect(await rows(pane, 'verify')).toEqual([
      '…/2026-12-10-export-csv.verify.md',
      '✓ 4 done and checked',
      '? 1 not verified: 5 Excel opens the file',
      '✗ 1 gap: 6 Export over 1M rows',
      'Gates 3 of 3 pass',
    ])
    await framed(pane, surface)
  })

  test(`S6: a report under another name is found by its heading and Plan line on ${surface}`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT), 'docs/plans/2026-12-14-report.md': REPORT_TEXT } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'verify')).toBe('4 of 6 checked')
    expect((await rows(pane, 'verify'))[0]).toBe('…/2026-12-14-report.md')
    await framed(pane, surface)
  })

  test(`S7: an older plan with no Phases heading, not approved on ${surface}`, async ($, on) => {
    world(on, { files: { 'docs/plans/2026-11-02-importer.md': '# Migrate the importer\n\n**Asked:** 1. Move it. 2. Keep the old route.\n**Panel:** <filled after the panel>\n**Approved:** <filled at approval>\n\n## Milestone 1: Queue\n' } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'plan')).toBe('not approved')
    expect(await rows(pane, 'plan')).toEqual(['Migrate the importer', 'docs/plans/2026-11-02-importer.md', '2 asks · panel not run', '✗ No "## Phases" heading: phases not shown.'])
    expect(await headline(pane, 'phases')).toBe('?')
    expect(await headline(pane, 'log')).toBe('?')
    expect(await rows(pane, 'log')).toEqual(['No ## Log heading.'])
    await framed(pane, surface)
  })

  test(`S7: a Log holding only the placeholder is empty on ${surface}`, async ($, on) => {
    world(on, { files: { 'docs/plans/2026-11-02-importer.md': '# Migrate the importer\n\n**Asked:** 1. Move it.\n\n## Log\n\n<one line per decision made during the build: date, phase, decision, reason>\n' } })
    const pane = await opened($, surface)
    expect(await headline(pane, 'log')).toBe('empty')
    expect(await rows(pane, 'log')).toEqual(['No decisions logged yet.'])
    await framed(pane, surface)
  })

  test(`S8: a folder that can no longer be read keeps the last reading, marked stale on ${surface}`, async ($, on) => {
    const w = world(on)
    const pane = await opened($, surface)
    w.failList.add('/repo/docs/plans')
    await w.clock.advance(1000)
    expect((await pane.find({ key: 'header-read' }))?.text).toBe('stale')
    expect(await headline(pane, 'plan')).toBe('could not read')
    expect(await rows(pane, 'plan')).toEqual([`✗ ${D1}: not found`, `Showing the reading from ${clockText(NOW)}.`])
    await framed(pane, surface)
  })

  test(`S8: a shown plan that can no longer be read keeps its last reading, marked stale on ${surface}`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, 'docs/plans/2026-12-01-other.md': { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
    const pane = await opened($, surface)
    expect((await rows(pane, 'plan'))[0]).toBe('Export orders to CSV')
    w.files[`/repo/${D1}`] = { text: PLAN_TEXT, mtimeMs: NOW + 1 }
    w.failRead.add(`/repo/${D1}`)
    await w.clock.advance(1000)
    expect((await pane.find({ key: 'header-read' }))?.text).toBe('stale')
    expect(await headline(pane, 'plan')).toBe('could not read')
    expect(await rows(pane, 'plan')).toEqual([`✗ ${D1}: unreadable`, `Showing the reading from ${clockText(NOW)}.`])
    await framed(pane, surface)
  })

  test(`S9: the worst case at 40 columns, the second of three plans on ${surface}`, async ($, on) => {
    const title = 'Rework the importer so that large uploads stream to the queue in batches and never block the web tier'
    const names = ['Schema', 'Reader', 'Batch the inserts', 'Retry policy for the remote store that handles every transient failure', 'Dead-letter queue', 'Metrics', 'Backfill command', 'Docs', 'Remove the old importer', 'Load test', 'Cut over']
    const phases = names.map((name, i) => `### Phase ${i + 1}: ${name}${i < 5 ? ' (done)' : ''}`).join('\n')
    const rework = `# ${title}\n\n**Asked:** ${Array.from({ length: 14 }, (_, i) => `${i + 1}. Item ${i + 1}.`).join(' ')}\n**Panel:** a; judge opus; 6 confirmed and fixed, 2 refuted\n**Approved:** 2026-12-02\n\n## Phases\n\n${phases}\n\n## Sessions\n\nSession 1: phases 1-2 · Session 2: phases 3-4 · Session 3: phases 5-7 · Session 4: phases 8-11 · Session 5: Verify\n`
    const w = world(on, {
      files: {
        'docs/plans/2026-12-01-importer-rework.md': { text: rework, mtimeMs: NOW - 1000 },
        'docs/plans/2026-11-20-in-flight.md': { text: OTHER('In flight'), mtimeMs: NOW - 9000 },
        'docs/plans/2026-11-20-in-flight.handoff.md': { text: '# In flight handoff 1 — 2026-11-21\n', mtimeMs: NOW - 8000 },
        'docs/plans/2026-11-01-old.md': { text: OTHER('Old'), mtimeMs: NOW - 99_000 },
      },
    })
    w.stored.plans = { '/repo': 'docs/plans/2026-12-01-importer-rework.md' }
    const pane = await opened($, surface, 40)
    expect((await pane.find({ key: 'header-switcher' }))?.text).toBe(' 2 of 3 ')
    expect((await pane.find({ key: 'plan-previous' }))?.props.hotkey).toBe('[')
    expect((await pane.find({ key: 'plan-next' }))?.props.hotkey).toBe(']')
    expect((await pane.find({ key: 'header-read' }))?.text).toBe(clockText(NOW, true))
    expect(await rows(pane, 'plan')).toEqual(['Rework the importer so that large u…', '…/2026-12-01-importer-rework.md', '14 asks · panel: 6 confirmed and fi…'])
    expect(await headline(pane, 'plan')).toBe('approved 2026-12-02')
    expect(await headline(pane, 'phases')).toBe('5 of 11')
    expect(await rows(pane, 'phases')).toEqual([
      '✓ 3 Batch the inserts',
      '✓ 4 Retry policy for the remote sto…',
      '✓ 5 Dead-letter queue',
      '▸ 6 Metrics',
      '· 7 Backfill command',
      '· 8 Docs',
      '· 9 Remove the old importer',
      '+2 before · +2 after',
      'Session 3 of 5: phases 5-7',
    ])
    expect(await headline(pane, 'context')).toBe('38% of 1M')
    expect(await rows(pane, 'context')).toEqual(['██████████████····┃·················', '380k of 1M · line 500k (50%)', '120k to the line', '5h limit 22% · weekly 41%'])
    await framed(pane, surface)
  })
}

test('the plans folder is found under the repository root from a session started in a subfolder', async ($, on) => {
  const w = world(on, { sessionRoot: '/repo/packages/web' })
  w.dirs.add('/repo/packages/web')
  const pane = await opened($)
  expect(await rows(pane, 'plan')).toContain(D1)
})

test('the compaction point is marked from the breakdown', async ($, on) => {
  const w = world(on, { compactAt: 650_000 })
  const pane = await opened($)
  expect((await rows(pane, 'context'))[0]?.indexOf('◆')).toBe(34)
  expect(w.calls).toContain('usage breakdown')
})

test('a report that cannot be parsed reads could not read, not not run', async ($, on) => {
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: '# Verification: Export orders to CSV\n\nNo table yet.\n' } })
  const pane = await opened($)
  expect(await headline(pane, 'verify')).toBe('could not read')
})

test('UX-1: the command opens with focus, closes, answers its usage, and says when it waits', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await $.session.start(START)
  expect((await $.command.run(run('nonsense'))).text).toBe('Usage: /dforge:cockpit [settings]')
  expect((await $.command.run(run())).text).toBe('Cockpit opened.')
  expect(w.calls).toContain('open dforge-cockpit focus')
  expect((await $.command.run(run())).text).toBe('Cockpit closed.')
  w.isPlaced = false
  expect((await $.command.run(run())).text).toBe('Cockpit waiting: the terminal is too narrow')
})

test('UX-1: a pane opened at start and still waiting for room is not closed by the command', async ($, on) => {
  const w = world(on, { isPlaced: false })
  await $.session.start(START)
  expect(w.calls).toContain('open dforge-cockpit')
  expect((await $.command.run(run())).text).toBe('Cockpit waiting: the terminal is too narrow')
  expect(w.calls).toContain('open dforge-cockpit focus')
  expect(w.calls.some(call => call.startsWith('close '))).toBe(false)
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit waiting: the terminal is too narrow')
})

test('UX-9: a pane that waited and is then placed reads the files and the context', async ($, on) => {
  const w = world(on, { isPlaced: false })
  await $.session.start(START)
  expect(w.calls.filter(call => /^(list|read) |^usage/.test(call))).toEqual([])
  w.isPlaced = true
  await w.clock.advance(1000)
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect((await rows(pane, 'plan'))[0]).toBe('Export orders to CSV')
  expect(await headline(pane, 'context')).toBe('38% of 1M')
})

test('UX-3: a plan whose report has no not-verified or gap row reads ✓ in the switcher', async ($, on) => {
  const finished = REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |')
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: finished, 'docs/plans/2026-12-01-other.md': { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  const pane = await opened($)
  expect((await rows(pane, 'plan'))[0]).toBe('Other plan')
  expect((await pane.find({ key: 'header-switcher' }))?.text).toBe(' 1 of 2 ')
  await pane.press({ key: 'plan-next' })
  expect((await rows(pane, 'plan'))[0]).toBe('Export orders to CSV')
  expect((await pane.find({ key: 'header-switcher' }))?.text).toBe(' 2 of 2 ✓ ')
})

test('UX-4: the header shows the time of the last listing, before and after a step', async ($, on) => {
  const w = world(on, { files: { 'docs/plans/a.md': { text: OTHER('Plan A'), mtimeMs: NOW - 1000 }, 'docs/plans/b.md': { text: OTHER('Plan B'), mtimeMs: NOW - 2000 } } })
  const pane = await opened($)
  await w.clock.advance(1000)
  expect((await pane.find({ key: 'header-read' }))?.text).toBe(clockText(NOW + 1000))
  await pane.press({ key: 'plan-next' })
  await w.clock.advance(1000)
  expect((await pane.find({ key: 'header-read' }))?.text).toBe(clockText(NOW + 2000))
})

test('UX-2: a card title collapses and opens the card, and the set is stored', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'phases-title' })
  expect(await rows(pane, 'phases')).toEqual([])
  expect(w.stored.collapsed).toEqual(['phases'])
  expect((await pane.find({ key: 'phases-title' }))?.props.label).toBe('▸ Phases')
  await pane.press({ key: 'phases-title' })
  expect((await rows(pane, 'phases')).length).toBe(5)
  expect(w.stored.collapsed).toEqual([])
})

test('UX-3: the plans step in order, the shown one is held by path through a reorder, and a removed one falls back', async ($, on) => {
  const w = world(on, {
    files: {
      'docs/plans/a.md': { text: OTHER('Plan A'), mtimeMs: NOW - 1000 },
      'docs/plans/b.md': { text: OTHER('Plan B'), mtimeMs: NOW - 2000 },
    },
  })
  const pane = await opened($)
  expect((await rows(pane, 'plan'))[0]).toBe('Plan A')
  await pane.press({ key: 'plan-next' })
  expect((await rows(pane, 'plan'))[0]).toBe('Plan B')
  expect(w.stored.plans).toEqual({ '/repo': 'docs/plans/b.md' })
  // B's file changes, which moves it first in the order: B stays shown, now 1 of 2.
  w.files['/repo/docs/plans/b.md'] = { text: OTHER('Plan B'), mtimeMs: NOW + 500 }
  await w.clock.advance(1000)
  expect((await rows(pane, 'plan'))[0]).toBe('Plan B')
  expect((await pane.find({ key: 'header-switcher' }))?.text).toBe(' 1 of 2 ')
  delete w.files['/repo/docs/plans/b.md']
  await w.clock.advance(1000)
  expect((await rows(pane, 'plan'))[0]).toBe('Plan A')
  expect((await pane.find({ key: 'header-switcher' }))?.text).toBe('plan 1 of 1')
})

test('UX-4: Refresh rereads now and says what changed', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  expect((await pane.find({ key: 'pane-refresh' }))?.props.hotkey).toBe('r')
  await pane.press({ key: 'pane-refresh' })
  expect(w.toasts.at(-1)).toBe('Reread: no change')
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('### Phase 3: Streaming writer', '### Phase 3: Streaming writer (done)'), mtimeMs: NOW + 1 }
  await pane.press({ key: 'pane-refresh' })
  expect(w.toasts.at(-1)).toBe('Reread: 2026-12-10-export-csv.md changed')
})

test('UX-9: a change shows within a second, and context is read at a turn end', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('### Phase 3: Streaming writer', '### Phase 3: Streaming writer (done)'), mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect(await headline(pane, 'phases')).toBe('3 of 4')
  w.tokens = 420_000
  await $.turn.complete(TURN)
  expect(await headline(pane, 'context')).toBe('42% of 1M')
})

test('UX-9: nothing is read while the pane is closed', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await $.session.start(START)
  await w.clock.advance(5000)
  await $.turn.complete(TURN)
  expect(w.calls.filter(call => /^(list|read|exists) |^usage/.test(call))).toEqual([])
})

test('UX-9: a session switch rereads everything', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('Export orders to CSV', 'Export orders to TSV'), mtimeMs: NOW - 60_000 }
  w.sessionId = 's2'
  await w.clock.advance(1000)
  expect((await rows(pane, 'plan'))[0]).toBe('Export orders to TSV')
})

test('open at start: Always opens unasked, Never does not, With a plan only when one is found', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  expect(w.calls).toContain('open dforge-cockpit')
  expect(w.calls).not.toContain('open dforge-cockpit focus')
})

test('open at start: With a plan reads the folder once and opens only when a plan is there', async ($, on) => {
  const w = world(on, { files: {} })
  w.stored.openAtStart = 'with-plan'
  await $.session.start(START)
  expect(w.calls.some(call => call.startsWith('open '))).toBe(false)
  const listed = w.calls.filter(call => call.startsWith('list ')).length
  await w.clock.advance(5000)
  expect(w.calls.filter(call => call.startsWith('list ')).length).toBe(listed)
})

test('open at start: With a plan opens when the folder holds one', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'with-plan'
  await $.session.start(START)
  expect(w.calls).toContain('open dforge-cockpit')
})

test('the cockpit writes no file and runs no process', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  await pane.press({ key: 'phases-title' })
  await w.clock.advance(5000)
  await $.turn.complete(TURN)
  await $.command.run(run())
  expect(w.calls.filter(call => call.startsWith('write ') || call.startsWith('process '))).toEqual([])
})

// The settings view: opened from the cards by its button.
async function inSettings($: any, surface: 'terminal' | 'desktop' = 'terminal', columns = 56) {
  const pane = await opened($, surface, columns)
  await pane.press({ key: 'pane-settings' })
  return pane
}
const label = async (pane: any, key: string) => (await pane.find({ key }))?.props.label

for (const surface of SURFACES) {
  test(`S10 and S14 on ${surface}: settings at rest, Log hidden, the folder auto`, async ($, on) => {
    const w = world(on)
    w.stored.cards = ['plan', 'phases', 'handoff', 'verify', 'context']
    const pane = await inSettings($, surface)
    expect((await pane.find({ key: 'settings-title' }))?.text).toBe('dforge · settings')
    expect(await pane.find({ key: 'plan' })).toBeUndefined()
    expect((await pane.find({ key: 'settings-back' }))?.props.hotkey).toBe('b')
    expect(await label(pane, 'card-plan')).toBe('✓ Plan')
    expect(await label(pane, 'card-log')).toBe('· Log')
    expect(await label(pane, 'option-limits')).toBe('✓ shown in Context')
    const [on_, off] = surface === 'desktop' ? ['◉', '○'] : ['(•)', '( )']
    expect(await label(pane, 'open-always')).toBe(`${on_} Always`)
    expect(await label(pane, 'open-never')).toBe(`${off} Never`)
    expect(await label(pane, 'open-with-plan')).toBe(`${off} With a plan`)
    expect((await pane.find({ key: 'folder-value' }))?.text).toBe('auto: docs/plans')
    expect(await label(pane, 'folder-change')).toBe('Change')
    expect(await pane.find({ key: 'folder-auto' })).toBeUndefined()
    expect((await pane.find({ key: 'options-reset' }))?.props.hotkey).toBe('o')
  })
}

test('S10n: at 40 columns the card toggles go two to a row', async ($, on) => {
  world(on)
  const wide = await inSettings($)
  expect(await wide.find({ key: 'settings-cards-1' })).toBeDefined()
  expect(await wide.find({ key: 'settings-cards-2' })).toBeUndefined()
  await wide.unmount()
  const narrow = await $.ui.mount({ ...PANE(40), surface: 'terminal' })
  expect(await narrow.find({ key: 'settings-cards-2' })).toBeDefined()
  expect((await narrow.find({ key: 'settings-folder-label' }))?.text).toBe('Plans folder')
})

// Where the focus lands is not asserted here: CI's pinned CLI (2.1.345) has no
// hook that hears another plugin's $.ui.focus ("no implementation for ui.focus").
// The verification report checks it in a real session, Back and Escape alike.
test('UX-4: Settings opens the view, and Back returns to the cards', async ($, on) => {
  world(on)
  const pane = await opened($)
  expect((await pane.find({ key: 'pane-settings' }))?.props.hotkey).toBe('s')
  await pane.press({ key: 'pane-settings' })
  expect(await pane.find({ key: 'plan' })).toBeUndefined()
  await pane.press({ key: 'settings-back' })
  expect(await headline(pane, 'plan')).toBe('approved 2026-12-10')
})

test('UX-1: /dforge:cockpit settings opens the pane on settings, or switches an open one', async ($, on) => {
  const w = world(on)
  w.stored.openAtStart = 'never'
  await $.session.start(START)
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit opened.')
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe('dforge · settings')
  await pane.press({ key: 'settings-back' })
  expect((await $.command.run(run('settings'))).text).toBe('Cockpit opened.')
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe('dforge · settings')
  expect(w.isPaneUp).toBe(true)
})

test('UX-5: a card toggle hides the card at once, and the last one stays', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-log' })
  expect(w.stored.cards).toEqual(['plan', 'phases', 'handoff', 'verify', 'context'])
  expect(await label(pane, 'card-log')).toBe('· Log')
  await pane.press({ key: 'settings-back' })
  expect(await pane.find({ key: 'log' })).toBeUndefined()
  expect(await headline(pane, 'verify')).toBe('not run')
  await pane.press({ key: 'pane-settings' })
  for (const key of ['plan', 'phases', 'handoff', 'verify']) await pane.press({ key: `card-${key}` })
  expect(w.stored.cards).toEqual(['context'])
  await pane.press({ key: 'card-context' })
  expect(w.toasts.at(-1)).toBe('Keep one card shown')
  expect(w.stored.cards).toEqual(['context'])
})

test('UX-5: the limits toggle takes the limits row out of Context', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'option-limits' })
  expect(w.stored.limits).toBe(false)
  expect(await label(pane, 'option-limits')).toBe('· shown in Context')
  await pane.press({ key: 'settings-back' })
  expect(await rows(pane, 'context')).toEqual(['████████████████████······┃·························', '380k of 1M · line 500k (50%) · 120k to the line'])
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
  await $.session.start(START)
  expect(w.calls.some(call => call.startsWith('open '))).toBe(false)
})

test('S11 and UX-7: a folder that does not exist is refused, one that does is saved and used', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, 'docs/specs/plans/2026-12-01-specs.md': OTHER('Specs plan') } })
  const pane = await inSettings($)
  await pane.press({ key: 'folder-change' })
  expect((await pane.find({ key: 'folder-input' }))?.props.value).toBe('')
  expect((await pane.find({ key: 'folder-hint' }))?.text).toBe('Enter saves · relative to the repository root')
  await pane.input({ key: 'folder-input', text: 'docs/spec/plans' })
  expect((await pane.find({ key: 'folder-hint' }))?.text).toBe('✗ docs/spec/plans: no such folder')
  expect(w.stored.folders).toBeUndefined()
  await pane.input({ key: 'folder-input', text: 'docs\\specs\\plans\\' })
  expect(w.stored.folders).toEqual({ '/repo': 'docs/specs/plans' })
  expect(await pane.find({ key: 'folder-input' })).toBeUndefined()
  expect((await pane.find({ key: 'folder-value' }))?.text).toBe('docs/specs/plans')
  expect(await label(pane, 'folder-auto')).toBe('Auto')
  await pane.press({ key: 'settings-back' })
  expect((await rows(pane, 'plan'))[0]).toBe('Specs plan')
})

test('UX-7: Cancel closes the field unchanged, and Auto clears the folder', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, 'docs/specs/plans/readme.md': '# Read me\n' } })
  w.stored.folders = { '/repo': 'docs/specs/plans' }
  const pane = await inSettings($)
  expect((await pane.find({ key: 'folder-value' }))?.text).toBe('docs/specs/plans')
  await pane.press({ key: 'folder-change' })
  expect((await pane.find({ key: 'folder-input' }))?.props.value).toBe('docs/specs/plans')
  await pane.press({ key: 'folder-cancel' })
  expect(await pane.find({ key: 'folder-input' })).toBeUndefined()
  expect(w.stored.folders).toEqual({ '/repo': 'docs/specs/plans' })
  await pane.press({ key: 'folder-auto' })
  expect(w.stored.folders).toEqual({})
  expect((await pane.find({ key: 'folder-value' }))?.text).toBe('auto: docs/plans')
})

test('UX-7: a file is not a folder, and is refused', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'folder-change' })
  await pane.input({ key: 'folder-input', text: D1 })
  expect((await pane.find({ key: 'folder-hint' }))?.text).toBe(`✗ ${D1}: no such folder`)
  expect(w.stored.folders).toBeUndefined()
})

test('a stored plans folder that fails its check reads as auto', async ($, on) => {
  const w = world(on)
  w.stored.folders = { '/repo': 5 }
  const pane = await opened($)
  expect((await rows(pane, 'plan'))[0]).toBe('Export orders to CSV')
  await pane.press({ key: 'pane-settings' })
  expect((await pane.find({ key: 'folder-value' }))?.text).toBe('auto: docs/plans')
})

test('S12 and UX-8: Reset options asks first; Keep them changes nothing, Reset restores the defaults', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, 'docs/specs/plans/2026-12-01-specs.md': OTHER('Specs plan') } })
  Object.assign(w.stored, { cards: ['plan', 'context'], limits: false, openAtStart: 'with-plan', collapsed: ['plan'], folders: { '/repo': 'docs/specs/plans', '/other': 'x' } })
  const pane = await opened($)
  await $.command.run(run('settings'))
  await pane.press({ key: 'options-reset' })
  expect(await rows(pane, 'reset')).toEqual(["Reset every option, and this repository's plans", 'folder, to the defaults?'])
  expect((await pane.find({ key: 'reset-keep' }))?.props.hotkey).toBe('k')
  await pane.press({ key: 'reset-keep' })
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe('dforge · settings')
  expect(w.stored.limits).toBe(false)
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  for (const key of ['cards', 'limits', 'openAtStart', 'collapsed']) expect(w.stored[key]).toBeUndefined()
  expect(w.stored.folders).toEqual({ '/other': 'x' })
  expect(await label(pane, 'option-limits')).toBe('✓ shown in Context')
  expect(await label(pane, 'open-always')).toBe('(•) Always')
  await pane.press({ key: 'settings-back' })
  expect((await rows(pane, 'plan'))[0]).toBe('Export orders to CSV')
  expect(await rows(pane, 'log')).toEqual(['2026-12-11 phase 2: CSV dialect RFC 4180 with CRLF —', '  Excel opens it unchanged', '2026-12-11 phase 2: dates as ISO 8601 UTC — sortable', '2026-12-12 phase 3: the writer flushes every 1000', '  rows — memory stays flat on the 2M-row sample'])
})

test('settings hold after a reload: a new session reads them back', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-verify' })
  await pane.press({ key: 'option-limits' })
  w.sessionId = 's2'
  await $.session.start(START)
  await pane.unmount()
  const again = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect(await again.find({ key: 'verify' })).toBeUndefined()
  expect((await rows(again, 'context')).length).toBe(2)
})
