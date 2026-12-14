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

- 2026-12-11 phase 2: dates as ISO 8601 UTC — sortable
`
const OTHER = (title: string) => `# ${title}\n\n**Asked:** 1. One thing.\n**Approved:** 2026-12-01\n\n## Phases\n\n### Phase 1: Only (done)\n### Phase 2: Last\n`
const D1 = 'docs/plans/2026-12-10-export-csv.md'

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

// Starts a session with the cockpit's default (open at start), at the given width.
async function opened($: any, surface: 'terminal' | 'desktop' = 'terminal', columns = 56) {
  await $.session.start({ ...START, surface })
  return $.ui.mount({ ...PANE(columns), surface })
}

for (const surface of SURFACES) {
  test(`S2 on ${surface}: the Plan, Phases and Context cards of D1, framed in their colours`, async ($, on) => {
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
    const colors: Record<string, string> = { plan: 'yellow', phases: 'magenta', context: 'cyan' }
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
}

test('S1b: a folder set in settings that holds no plan is named', async ($, on) => {
  const w = world(on, { files: { 'docs/specs/plans/readme.md': '# Read me\n' } })
  w.stored.folders = { '/repo': 'docs/specs/plans' }
  const pane = await opened($)
  expect(await rows(pane, 'plan')).toEqual(['No dforge plan in docs/specs/plans (set in', 'Settings).'])
})

test('the plans folder is found under the repository root from a session started in a subfolder', async ($, on) => {
  const w = world(on, { sessionRoot: '/repo/packages/web' })
  w.dirs.add('/repo/packages/web')
  const pane = await opened($)
  expect(await rows(pane, 'plan')).toContain(D1)
})

test('S2u: an unmarked plan claims no progress', async ($, on) => {
  world(on, { files: { [D1]: PLAN_TEXT.replace(/ \(done\)/g, '') } })
  const pane = await opened($)
  expect(await headline(pane, 'phases')).toBe('4 · progress not recorded')
  expect((await rows(pane, 'phases')).at(-1)).toBe('Sessions: 1: phases 1-2 · 2: phases 3-4 · 3: Verify')
})

test('S3: past the line the Context card turns yellow', async ($, on) => {
  world(on, { tokens: 560_000 })
  const pane = await opened($)
  expect(await headline(pane, 'context')).toBe('56% of 1M · past line')
  expect((await pane.find({ key: 'context' }))?.props.borderColor).toBe('yellow')
})

test('the compaction point is marked from the breakdown', async ($, on) => {
  const w = world(on, { compactAt: 650_000 })
  const pane = await opened($)
  expect((await rows(pane, 'context'))[0]?.indexOf('◆')).toBe(34)
  expect(w.calls).toContain('usage breakdown')
})

test('S5: all phases built names Verify next', async ($, on) => {
  world(on, { files: { [D1]: PLAN_TEXT.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)') } })
  const pane = await opened($)
  expect(await headline(pane, 'phases')).toBe('4 of 4 · all built')
  expect((await rows(pane, 'phases')).at(-1)).toBe('All phases built · next: Verify (session 3)')
})

test('S7: an older plan with no Phases heading, not approved', async ($, on) => {
  world(on, { files: { 'docs/plans/2026-11-02-importer.md': '# Migrate the importer\n\n**Asked:** 1. Move it. 2. Keep the old route.\n**Panel:** <filled after the panel>\n**Approved:** <filled at approval>\n\n## Milestone 1: Queue\n' } })
  const pane = await opened($)
  expect(await headline(pane, 'plan')).toBe('not approved')
  expect(await rows(pane, 'plan')).toEqual(['Migrate the importer', 'docs/plans/2026-11-02-importer.md', '2 asks · panel not run', '✗ No "## Phases" heading: phases not shown.'])
  expect(await headline(pane, 'phases')).toBe('?')
})

test('S8: a folder that can no longer be read keeps the last reading, marked stale', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.failList.add('/repo/docs/plans')
  await w.clock.advance(1000)
  expect((await pane.find({ key: 'header-read' }))?.text).toBe('stale')
  expect(await headline(pane, 'plan')).toBe('could not read')
  expect(await rows(pane, 'plan')).toEqual([`✗ ${D1}: not found`, `Showing the reading from ${clockText(NOW)}.`])
})

test('S9: the worst case at 40 columns, the second of three plans', async ($, on) => {
  const title = 'Rework the importer so that large uploads stream to the queue in batches and never block the web tier'
  const phases = Array.from({ length: 11 }, (_, i) => `### Phase ${i + 1}: Step ${i + 1}${i < 5 ? ' (done)' : ''}`).join('\n')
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
  const pane = await opened($, 'terminal', 40)
  expect((await pane.find({ key: 'header-switcher' }))?.text).toBe(' 2 of 3 ')
  expect((await pane.find({ key: 'plan-previous' }))?.props.hotkey).toBe('[')
  expect((await pane.find({ key: 'plan-next' }))?.props.hotkey).toBe(']')
  expect((await pane.find({ key: 'header-read' }))?.text).toBe(clockText(NOW, true))
  expect(await rows(pane, 'plan')).toEqual(['Rework the importer so that large u…', '…/2026-12-01-importer-rework.md', '14 asks · panel: 6 confirmed and fi…'])
  expect(await headline(pane, 'phases')).toBe('5 of 11')
  expect((await rows(pane, 'phases')).slice(-2)).toEqual(['+2 before · +2 after', 'Session 3 of 5: phases 5-7'])
  expect((await rows(pane, 'context')).slice(1, 3)).toEqual(['380k of 1M · line 500k (50%)', '120k to the line'])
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
  // A's file changes, which keeps it first in the order: B stays shown.
  w.files['/repo/docs/plans/a.md'] = { text: OTHER('Plan A'), mtimeMs: NOW + 500 }
  await w.clock.advance(1000)
  expect((await rows(pane, 'plan'))[0]).toBe('Plan B')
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
