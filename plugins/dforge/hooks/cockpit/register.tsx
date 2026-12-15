import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { CockpitContext, CockpitField, CockpitLimit, CockpitOptions, CockpitShown, CockpitSnapshot, CockpitView } from '../../types'
import { findReport, isFinished, isPlan, parseHandoff, parsePlan, parseReport, planOrder } from './model.mjs'
import type { PlanEntry } from './model.mjs'
import { DEFAULTS, ESCAPE_FOCUS, OPEN_AT_START, cleanFolder, escapeStep, optionsFrom, toggleCard } from './settings.mjs'
import {
  CARDS,
  NARROW,
  TITLES,
  clockText,
  contextCardV1 as contextCard,
  emptyPlanCard,
  handoffCard,
  logCard,
  phasesCard,
  planCard,
  switcherText,
  unreadPlanCard,
  verifyCardV1 as verifyCard,
  wrap,
} from './view.mjs'

// The cockpit: a read-only pane over the plan in hand. It lists and reads the
// plans folder and asks the session for its usage; it writes no file and runs
// no process.

type Run = { text: string; color?: string; bold?: boolean; dim?: boolean }
type Card = { key: string; title: string; color: string; headline: Run[]; rows: Run[][] }

const PANE = 'dforge-cockpit'
const COMMAND = 'dforge:cockpit'
const COLUMNS = 56
const POLL_MS = 1000
const AUTO = ['docs/plans', 'docs/dforge/plans', 'plans']
// The desktop's card fill, a faint gray that lifts a card off the pane.
const FILL = '#8080800f'
const ACCENT = 'permission'

const viewAtom = atom({ plugin: 'dforge', key: 'view' } as const, 'cards' as CockpitView)
const CLOSED: CockpitField = { isOpen: false, draft: '', refused: null }
const fieldAtom = atom({ plugin: 'dforge', key: 'field' } as const, CLOSED)
const planAtom = atom({ plugin: 'dforge', key: 'plan' } as const, null as string | null)
// Bump the tag when the snapshot's fields change: a reload keeps the old value.
const snapshotAtom = atom({ plugin: 'dforge', key: 'snapshot' } as const, null as CockpitSnapshot | null, { shape: 'snapshot-2' })
const contextAtom = atom({ plugin: 'dforge', key: 'context' } as const, null as CockpitContext | null)
const limitsAtom = atom({ plugin: 'dforge', key: 'limits' } as const, [] as CockpitLimit[])
const optionsAtom = atom({ plugin: 'dforge', key: 'options' } as const, { ...DEFAULTS } as CockpitOptions)

let timer: { cancel: () => void } | null = null
let sessionId = ''
// Whether the pane was placed at the last tick: a pane placed late is read as on open.
let wasPlaced = false
let root = ''
// What the folder looked like at the last reading, so an unchanged one is not reread.
let signature = ''
// Each file's text by path, kept while its mtime holds.
const texts = new Map<string, { mtimeMs: number; text: string }>()

const slash = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')
const isAbsolute = (path: string) => /^([A-Za-z]:)?\//.test(slash(path))
const under = (folder: string) => (isAbsolute(folder) ? slash(folder) : `${root}/${slash(folder)}`)

async function loadOptions($: any): Promise<CockpitOptions> {
  const stored: Record<string, unknown> = {}
  for (const key of ['cards', 'limits', 'openAtStart', 'collapsed']) stored[key] = await $.store.get(key)
  const options = optionsFrom(stored)
  await update($, optionsAtom, () => options)
  return options
}

async function storedMap($: any, key: string): Promise<Record<string, string>> {
  const value = await $.store.get(key)
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {}
}

// The repository root: the nearest folder at or above the session's root that
// holds .git, else the session's root.
async function findRoot($: any): Promise<string> {
  const start = slash(await $.session.root())
  for (let dir = start; ; ) {
    if (await $.fs.exists(`${dir}/.git`).catch(() => false)) return dir
    const parent = dir.replace(/\/[^/]*$/, '')
    if (parent === dir || parent === '' || /^[A-Za-z]:$/.test(dir)) return start
    dir = parent
  }
}

async function textOf($: any, path: string, mtimeMs: number): Promise<string> {
  const kept = texts.get(path)
  if (kept !== undefined && kept.mtimeMs === mtimeMs) return kept.text
  const text = await $.fs.read(path)
  texts.set(path, { mtimeMs, text })
  return text
}

type Listing = { folder: string; files: { name: string; mtimeMs: number }[] }

async function listFolder($: any, folder: string): Promise<Listing> {
  const entries = await $.fs.list(under(folder))
  const files = entries.filter((one: any) => one.kind === 'file').map((one: any) => ({ name: one.name, mtimeMs: one.mtimeMs }))
  return { folder, files }
}

async function plansIn($: any, listing: Listing): Promise<{ names: string[]; heads: Record<string, string>; failed: Set<string> }> {
  const heads: Record<string, string> = {}
  const failed = new Set<string>()
  for (const file of listing.files.filter(one => one.name.endsWith('.md'))) {
    heads[file.name] = await textOf($, `${under(listing.folder)}/${file.name}`, file.mtimeMs).catch(() => {
      failed.add(file.name)
      return ''
    })
  }
  return { names: Object.keys(heads).filter(name => isPlan(name, heads[name] ?? '')), heads, failed }
}

/** Reads the plans folder and the shown plan's files into the snapshot. */
async function readFiles($: any, isForced = false): Promise<void> {
  if (root === '') root = await findRoot($)
  // A stored folder that fails its check reads as auto (D8).
  const stored = (await storedMap($, 'folders'))[root]
  const set = typeof stored === 'string' ? (cleanFolder(stored) ?? undefined) : undefined
  const candidates = set ? [set] : AUTO
  const before = await read($, snapshotAtom)
  let found: { listing: Listing; names: string[]; heads: Record<string, string>; failed: Set<string> } | null = null
  let isUnreadable = false

  for (const folder of candidates) {
    try {
      const listing = await listFolder($, folder)
      const { names, heads, failed } = await plansIn($, listing)
      const wasShownHere = before?.shown != null && before.folders[0] === folder && failed.has(before.shown.path.split('/').pop()!)
      if (names.length > 0 || set || wasShownHere) {
        found = { listing, names, heads, failed }
        break
      }
    } catch {
      if (set || before?.folders[0] === folder) isUnreadable = true
    }
  }

  const now = await $.clock.now()
  if (found === null) {
    // A folder that held the shown plan and can no longer be read keeps its last reading.
    if (isUnreadable && before?.shown) {
      await update($, snapshotAtom, () => ({ ...before, isStale: true, shown: { ...before.shown!, error: 'not found' } }))
      return
    }
    signature = ''
    await update($, snapshotAtom, () => ({ folders: set ? [set] : AUTO, isSet: Boolean(set), plans: [], finished: [], shown: null, readAt: now, isStale: false }))
    return
  }

  const { listing, names, heads, failed } = found
  const sign = JSON.stringify(listing.files)
  const chosen = await read($, planAtom)
  // An unchanged folder is not reread; the header still shows this listing's time (UX-4).
  if (!isForced && sign === signature && before !== null && !before.isStale && before.shown?.path === (chosen ?? before.shown?.path)) {
    if (before.readAt !== now) await update($, snapshotAtom, () => ({ ...before, readAt: now }))
    return
  }
  signature = sign

  const byName = new Map(listing.files.map(one => [one.name, one]))
  const entries: PlanEntry[] = names.map(name => {
    const note = byName.get(name.replace(/\.md$/, '.handoff.md'))
    const reportName = findReport(name, [...byName.keys()], heads)
    const report = reportName === null ? null : { finished: isFinished(parseReport(heads[reportName] ?? '')) }
    return { path: `${listing.folder}/${name}`, mtimeMs: byName.get(name)!.mtimeMs, ...(note ? { noteMtimeMs: note.mtimeMs } : {}), report }
  })
  const plans = planOrder(entries)
  // The shown plan, listed but no longer readable, keeps its place: it is drawn stale (S8).
  const lost = before?.shown?.path
  if (lost !== undefined && before!.folders[0] === listing.folder && failed.has(lost.split('/').pop()!) && !plans.includes(lost)) {
    plans.splice(Math.min(Math.max(0, before!.plans.indexOf(lost)), plans.length), 0, lost)
  }
  const finished = entries.filter(one => one.report?.finished).map(one => one.path)
  const started = (await storedMap($, 'plans'))[root]
  const path = [chosen, started].find(one => one && plans.includes(one)) ?? plans[0]
  // A folder the person set that holds no plan (S1b).
  if (path === undefined) {
    await update($, snapshotAtom, () => ({ folders: [listing.folder], isSet: Boolean(set), plans: [], finished: [], shown: null, readAt: now, isStale: false }))
    return
  }
  const name = path.split('/').pop()!
  const folderPath = under(listing.folder)
  let shown: CockpitShown

  try {
    const plan = parsePlan(await textOf($, `${folderPath}/${name}`, byName.get(name)!.mtimeMs))
    const noteName = name.replace(/\.md$/, '.handoff.md')
    const note = byName.has(noteName) ? parseHandoff(await textOf($, `${folderPath}/${noteName}`, byName.get(noteName)!.mtimeMs).catch(() => '')) : null
    const reportName = findReport(name, [...byName.keys()], heads)
    let report = null
    if (reportName !== null) {
      report = await textOf($, `${folderPath}/${reportName}`, byName.get(reportName)!.mtimeMs).then(parseReport, () => ({ error: 'could not read' }))
    }
    shown = { path, plan, error: null, note, report, reportPath: reportName === null ? null : `${listing.folder}/${reportName}` }
  } catch {
    const last = before?.shown?.path === path ? (before?.shown ?? null) : null
    shown = { path, plan: last?.plan ?? null, error: 'unreadable', note: last?.note ?? null, report: last?.report ?? null, reportPath: last?.reportPath ?? null }
  }

  await update($, snapshotAtom, () => ({ folders: [listing.folder], isSet: Boolean(set), plans, finished, shown, readAt: shown.error === null ? now : (before?.readAt ?? now), isStale: shown.error !== null }))
}

async function readContext($: any, withBreakdown = false): Promise<void> {
  const figures = await $.session.usage()
  const before = await read($, contextAtom)
  let compactAt = before?.compactAt ?? null
  if (withBreakdown) {
    try {
      const detail = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
      if (detail !== undefined) compactAt = detail.isAutoCompactEnabled ? (detail.autoCompactThreshold ?? null) : null
    } catch {
      // No breakdown on this host: the meter shows the line alone.
    }
  }
  const context: CockpitContext = { ...(typeof figures.context.tokens === 'number' ? { tokens: figures.context.tokens } : {}), window: figures.context.window, compactAt }
  if (JSON.stringify(before) !== JSON.stringify(context)) await update($, contextAtom, () => context)
  const limits: CockpitLimit[] = (figures.rateLimits ?? []).map((one: any) => ({ kind: one.kind, percent: one.percentUsed }))
  if (JSON.stringify(await read($, limitsAtom)) !== JSON.stringify(limits)) await update($, limitsAtom, () => limits)
}

async function isPlaced($: any): Promise<boolean> {
  return (await $.ui.panes()).some((pane: any) => pane.id === PANE && pane.isPlaced)
}

// A session switch (/clear, /resume) empties the mod's state without a
// session.start: everything is read again when the session id changes.
async function checkSession($: any): Promise<boolean> {
  const id = await $.session.id()
  if (id === sessionId) return false
  sessionId = id
  signature = ''
  root = ''
  texts.clear()
  await loadOptions($)
  return true
}

async function tick($: any): Promise<void> {
  if (!(await isPlaced($))) {
    wasPlaced = false
    return
  }
  // A new session, or a pane that was waiting and is now placed, is read in full.
  const isFresh = (await checkSession($)) || !wasPlaced
  wasPlaced = true
  await readFiles($, isFresh)
  if (isFresh) await readContext($, true)
}

async function refreshNow($: any): Promise<string> {
  const before = JSON.stringify((await read($, snapshotAtom))?.shown ?? null)
  await readFiles($, true)
  await readContext($, true)
  const after = (await read($, snapshotAtom))?.shown ?? null
  if (JSON.stringify(after) === before) return 'Reread: no change'
  return `Reread: ${after === null ? 'no plan' : after.path.split('/').pop()} changed`
}

async function openPane($: any, isAsked: boolean): Promise<{ isPlaced: boolean; reason?: string }> {
  const opened = await $.ui.open({ id: PANE, title: 'dforge', columns: COLUMNS, ...(isAsked ? { focus: true } : {}) })
  if (opened.isPlaced) {
    wasPlaced = true
    await checkSession($)
    await readFiles($, true)
    await readContext($, true)
  }
  return opened
}

async function step($: any, by: 1 | -1): Promise<void> {
  const snapshot = await read($, snapshotAtom)
  if (!snapshot || snapshot.plans.length < 2) return
  const at = Math.max(0, snapshot.plans.indexOf(snapshot.shown?.path ?? ''))
  const next = snapshot.plans[(at + by + snapshot.plans.length) % snapshot.plans.length]
  await update($, planAtom, () => next)
  await $.store.set('plans', { ...(await storedMap($, 'plans')), [root]: next })
  await readFiles($, true)
}

async function toggleCollapsed($: any, key: string): Promise<void> {
  const options = await read($, optionsAtom)
  const collapsed = options.collapsed.includes(key) ? options.collapsed.filter(one => one !== key) : [...options.collapsed, key]
  await $.store.set('collapsed', collapsed)
  await update($, optionsAtom, now => ({ ...now, collapsed }))
}

const OPTION_KEYS = ['cards', 'limits', 'openAtStart', 'collapsed'] as const
const OPEN_LABELS: Record<string, string> = { never: 'Never', 'with-plan': 'With a plan', always: 'Always' }
const RESET_QUESTION = "Reset every option, and this repository's plans folder, to the defaults?"

async function setOption<K extends keyof CockpitOptions>($: any, key: K, value: CockpitOptions[K]): Promise<void> {
  await $.store.set(key, value)
  await update($, optionsAtom, now => ({ ...now, [key]: value }))
}

async function showView($: any, view: CockpitView): Promise<void> {
  await update($, fieldAtom, () => CLOSED)
  await update($, viewAtom, () => view)
}

// Back to the cards, the focus on the button that left them (UX-4).
async function backToCards($: any): Promise<void> {
  await showView($, 'cards')
  await $.ui.focus({ requestId: PANE, key: 'pane-settings' }).catch(() => undefined)
}

async function toggleCardShown($: any, key: string): Promise<void> {
  const cards = toggleCard((await read($, optionsAtom)).cards, key)
  if (cards === null) {
    await $.ui.toast('Keep one card shown')
    return
  }
  await setOption($, 'cards', cards)
}

async function setFolder($: any, folder: string | null): Promise<void> {
  if (root === '') root = await findRoot($)
  const { [root]: _, ...others } = await storedMap($, 'folders')
  await $.store.set('folders', folder === null ? others : { ...others, [root]: folder })
  await update($, fieldAtom, () => CLOSED)
  await readFiles($, true)
}

// Enter in the folder field: a folder that can be listed is saved, nothing typed is auto, anything else,
// a file included, is refused (UX-7).
async function submitFolder($: any, text: string): Promise<void> {
  const folder = cleanFolder(text)
  if (root === '') root = await findRoot($)
  if (folder !== null && !(await $.fs.list(under(folder)).then(() => true, () => false))) {
    await update($, fieldAtom, () => ({ isOpen: true, draft: text, refused: folder }))
    return
  }
  await setFolder($, folder)
}

async function resetOptions($: any): Promise<void> {
  for (const key of OPTION_KEYS) await $.store.delete(key)
  await update($, optionsAtom, () => ({ ...DEFAULTS, cards: [...DEFAULTS.cards], collapsed: [] }))
  await showView($, 'settings')
  await setFolder($, null)
}

function drawRuns(table: any, key: string, runs: Run[]) {
  const { Text } = table
  return runs.map((one, index) => (
    <Text key={`${key}-${index}`} color={one.color} bold={one.bold} dimColor={one.dim}>
      {one.text}
    </Text>
  ))
}

// A rounded frame in the card's colour: its title button and headline on the
// first row, its rows below, each already cut to the frame by the view.
function drawCard(table: any, card: Card, isCollapsed: boolean, onToggle: () => unknown) {
  const { Box, Button, Text } = table
  const label = `${isCollapsed ? '▸' : '▾'} ${card.title}`
  return (
    <Box key={card.key} flexDirection="column" borderStyle="round" borderColor={card.color} backgroundColor={table.isDesktop ? FILL : undefined} paddingX={1}>
      <Box key={`${card.key}-head`} flexDirection="row" justifyContent="space-between">
        <Button key={`${card.key}-title`} label={label} plain hover={{ bold: true }} onPress={onToggle}>
          <Text color={card.color} bold>
            {label}
          </Text>
        </Button>
        <Box key={`${card.key}-headline`}>
          <Text wrap="truncate-end">{drawRuns(table, `${card.key}-headline`, card.headline)}</Text>
        </Box>
      </Box>
      {!isCollapsed &&
        card.rows.map((row, index) => (
          <Box key={`${card.key}-row-${index}`}>
            <Text wrap="truncate-end">{drawRuns(table, `${card.key}-row-${index}`, row)}</Text>
          </Box>
        ))}
    </Box>
  )
}

// The settings view (S10–S12, S14): the cockpit's own options, each stored at once.
async function drawSettings($: any, table: any, columns: number) {
  const { Box, Button, Input, Text } = table
  const isNarrow = columns < NARROW
  const options = await read($, optionsAtom)
  const field = await read($, fieldAtom)
  const snapshot = await read($, snapshotAtom)
  const header = (
    <Box key="settings-header" flexDirection="row" justifyContent="space-between">
      <Box key="settings-title">
        <Text color={ACCENT} bold>
          dforge · settings
        </Text>
      </Box>
      <Button key="settings-back" label="Back" hotkey="b" plain onPress={() => backToCards($)} />
    </Box>
  )

  if ((await read($, viewAtom)) === 'reset') {
    return (
      <Box flexDirection="column">
        {header}
        {wrap(RESET_QUESTION, columns - 4).map((row, index) => (
          <Box key={`reset-row-${index}`}>
            <Text>{row}</Text>
          </Box>
        ))}
        <Box key="reset-buttons" flexDirection="row" columnGap={2}>
          <Button key="reset-confirm" label="Reset options" onPress={() => resetOptions($)}>
            <Text color="red">Reset options</Text>
          </Button>
          <Button key="reset-keep" label="Keep them" hotkey="k" onPress={() => showView($, 'settings')} />
        </Box>
      </Box>
    )
  }

  const indent = isNarrow ? 2 : 15
  const heading = (key: string, text: string) => (
    <Box key={key} width={isNarrow ? undefined : indent}>
      <Text bold>{text}</Text>
    </Box>
  )
  const toggle = (key: string, isOn: boolean, text: string, onPress: () => unknown) => (
    <Button key={key} label={`${isOn ? '✓' : '·'} ${text}`} plain onPress={onPress}>
      <Text color={isOn ? 'green' : undefined} dimColor={!isOn}>
        {isOn ? '✓ ' : '· '}
      </Text>
      <Text dimColor={!isOn}>{text}</Text>
    </Button>
  )
  const perRow = isNarrow ? 2 : 3
  const cardRows: string[][] = []
  for (let i = 0; i < CARDS.length; i += perRow) cardRows.push(CARDS.slice(i, i + perRow))
  const [on, off] = table.isDesktop ? ['◉', '○'] : ['(•)', '( )']
  const radios = OPEN_AT_START.map(value => {
    const isOn = options.openAtStart === value
    return (
      <Button key={`open-${value}`} label={`${isOn ? on : off} ${OPEN_LABELS[value]}`} plain onPress={() => setOption($, 'openAtStart', value as CockpitOptions['openAtStart'])}>
        <Text color={isOn ? ACCENT : undefined} dimColor={!isOn}>{`${isOn ? on : off} `}</Text>
        <Text>{OPEN_LABELS[value]}</Text>
      </Button>
    )
  })
  const limits = toggle('option-limits', options.limits, 'shown in Context', () => setOption($, 'limits', !options.limits))

  const isSet = snapshot?.isSet ?? false
  const folderText = isSet ? snapshot!.folders[0]! : snapshot !== null && snapshot.plans.length > 0 ? `auto: ${snapshot.folders[0]}` : 'auto: no plan found'
  const folderControls = field.isOpen
    ? [
        <Input key="folder-input" value={field.draft} autoFocus submitLabel="save" onSubmit={(text: string) => submitFolder($, text)} />,
        <Button key="folder-cancel" label="Cancel" plain dimColor onPress={() => update($, fieldAtom, () => CLOSED)} />,
      ]
    : [
        <Box key="folder-value">
          <Text>{folderText}</Text>
        </Box>,
        <Button key="folder-change" label="Change" plain onPress={() => update($, fieldAtom, () => ({ isOpen: true, draft: isSet ? folderText : '', refused: null }))} />,
        ...(isSet ? [<Button key="folder-auto" label="Auto" plain dimColor onPress={() => setFolder($, null)} />] : []),
      ]
  const hint = field.isOpen ? (
    <Box key="folder-hint" paddingLeft={indent}>
      {field.refused === null ? (
        <Text dimColor>Enter saves · relative to the repository root</Text>
      ) : (
        <Text color="red">{`✗ ${field.refused}: no such folder`}</Text>
      )}
    </Box>
  ) : null

  return (
    <Box flexDirection="column">
      {header}
      <Box key="settings-gap">
        <Text> </Text>
      </Box>
      {heading('settings-cards-label', 'Cards shown')}
      {cardRows.map((keys, index) => (
        <Box key={`settings-cards-${index}`} flexDirection="row" paddingLeft={2}>
          {keys.map(key => (
            <Box key={`card-${key}-cell`} width={12}>
              {toggle(`card-${key}`, options.cards.includes(key), TITLES[key]!, () => toggleCardShown($, key))}
            </Box>
          ))}
        </Box>
      ))}
      {isNarrow
        ? [
            heading('settings-limits-label', 'Usage limits'),
            <Box key="settings-limits" paddingLeft={2}>
              {limits}
            </Box>,
            heading('settings-open-label', 'Open at start'),
            ...radios.map((radio, index) => (
              <Box key={`settings-open-${index}`} paddingLeft={2}>
                {radio}
              </Box>
            )),
            heading('settings-folder-label', 'Plans folder'),
            <Box key="settings-folder" flexDirection="row" paddingLeft={2} columnGap={2}>
              {folderControls}
            </Box>,
          ]
        : [
            <Box key="settings-limits" flexDirection="row">
              {heading('settings-limits-label', 'Usage limits')}
              {limits}
            </Box>,
            <Box key="settings-open" flexDirection="row">
              {heading('settings-open-label', 'Open at start')}
              <Box key="settings-open-choices" flexDirection="row" columnGap={2}>
                {radios}
              </Box>
            </Box>,
            <Box key="settings-folder" flexDirection="row">
              {heading('settings-folder-label', 'Plans folder')}
              <Box key="settings-folder-controls" flexDirection="row" columnGap={2}>
                {folderControls}
              </Box>
            </Box>,
          ]}
      {hint}
      <Box key="settings-gap-end">
        <Text> </Text>
      </Box>
      <Box key="settings-reset" flexDirection="row" justifyContent="flex-end">
        <Button key="options-reset" label="Reset options" hotkey="o" plain onPress={() => showView($, 'reset')} />
      </Box>
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    sessionId = ''
    wasPlaced = false
    await checkSession($)
    // A session starts on the cards, whatever view the last one left.
    await showView($, 'cards')
    const options = await read($, optionsAtom)

    if (options.openAtStart === 'always') {
      await openPane($, false).catch(() => undefined)
    } else if (options.openAtStart === 'with-plan') {
      // The one reading made while the pane is closed: is there a plan to show?
      await readFiles($, true).catch(() => undefined)
      if (((await read($, snapshotAtom))?.plans.length ?? 0) > 0) await openPane($, false).catch(() => undefined)
    }

    timer?.cancel()
    timer = $.clock.every(POLL_MS, () => tick($).catch(() => undefined))
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const completed = await next(e)
    if (e.agentId === undefined && (await isPlaced($))) await readContext($, true).catch(() => undefined)
    return completed
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined && (await isPlaced($))) await readContext($).catch(() => undefined)
    return yield* next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const args = (e.args ?? '').trim()
    if (args === 'settings') {
      await showView($, 'settings')
      // A pane waiting for room is not open to the person: asking places it.
      if (await isPlaced($)) return { text: 'Cockpit opened.' }
      const opened = await openPane($, true)
      return { text: opened.isPlaced ? 'Cockpit opened.' : `Cockpit waiting: ${opened.reason ?? 'no surface placed it'}` }
    }
    if (args !== '') return { text: 'Usage: /dforge:cockpit [settings]' }

    if (await isPlaced($)) {
      await $.ui.close({ id: PANE })
      return { text: 'Cockpit closed.' }
    }

    await showView($, 'cards')
    const opened = await openPane($, true)
    return { text: opened.isPlaced ? 'Cockpit opened.' : `Cockpit waiting: ${opened.reason ?? 'no surface placed it'}` }
  }).catch(($, e, next) => next(e))

  // Escape steps back: out of the folder field, out of the Reset question, out of the settings.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'escape' }, async ($, e, next) => {
    const step = escapeStep(await read($, viewAtom), (await read($, fieldAtom)).isOpen)
    if (step === null) return next(e)
    if (step === 'close-field') await update($, fieldAtom, () => CLOSED)
    else if (step === 'settings') await showView($, 'settings')
    else await showView($, 'cards')
    // Escape hands the keys back to the prompt even when taken: an open asked
    // from this hook takes them again, then the ring lands where the step left (UX-4).
    await $.ui.open({ id: PANE, title: 'dforge', columns: COLUMNS, focus: true }).catch(() => undefined)
    await $.ui.focus({ requestId: PANE, key: ESCAPE_FOCUS[step] }).catch(() => undefined)
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const columns = e.props.bodyColumns
    const elements = $.ui.resolve(e) as any
    const table = { ...elements, isDesktop: e.surface === 'desktop' }
    const { Box, Button, Text } = table
    if ((await read($, viewAtom)) !== 'cards') return drawSettings($, table, columns)
    const width = Math.max(10, columns - 4)
    const isNarrow = columns < NARROW
    const snapshot = await read($, snapshotAtom)
    const options = await read($, optionsAtom)
    const shown = snapshot?.shown ?? null
    const count = snapshot?.plans.length ?? 0
    const at = shown === null ? 0 : Math.max(0, snapshot!.plans.indexOf(shown.path))
    const isShownFinished = shown !== null && (snapshot!.finished ?? []).includes(shown.path)
    const readAt = snapshot === null ? '' : snapshot.isStale ? 'stale' : clockText(snapshot.readAt, isNarrow)
    const readable = shown?.plan && shown.error === null ? shown.plan : null
    const context = await read($, contextAtom)

    const built: Record<string, Card | null> = {
      plan:
        snapshot === null
          ? null
          : shown === null
            ? emptyPlanCard({ folders: snapshot.folders, isSet: snapshot.isSet }, width)
            : shown.error !== null || shown.plan === null
              ? unreadPlanCard({ path: shown.path, why: shown.error ?? 'unreadable', readAt: clockText(snapshot.readAt) }, width)
              : planCard({ plan: shown.plan, path: shown.path }, width),
      phases: readable ? phasesCard({ plan: readable }, width) : null,
      handoff: readable ? handoffCard({ plan: readable, note: shown!.note, notePath: shown!.path.replace(/\.md$/, '.handoff.md'), context }, width) : null,
      verify: readable ? verifyCard({ report: shown!.report, reportPath: shown!.reportPath }, width) : null,
      log: readable ? logCard({ plan: readable }, width) : null,
      context: contextCard({ context, limits: await read($, limitsAtom), showLimits: options.limits }, width),
    }
    const cards = options.cards.map(key => built[key]).filter((card): card is Card => card !== null && card !== undefined)

    return (
      <Box flexDirection="column">
        <Box key="header" flexDirection="row" justifyContent="space-between">
          <Box key="header-left" flexDirection="row">
            <Box key="header-name">
              <Text color={ACCENT} bold>
                {'dforge '}
              </Text>
            </Box>
            {count > 1 && <Button key="plan-previous" label="◂" hotkey="[" plain onPress={() => step($, -1)} />}
            <Box key="header-switcher">
              <Text dimColor>{count > 1 ? ` ${switcherText(at, count, isShownFinished)} ` : switcherText(at, count, isShownFinished)}</Text>
            </Box>
            {count > 1 && <Button key="plan-next" label="▸" hotkey="]" plain onPress={() => step($, 1)} />}
          </Box>
          <Box key="header-right" flexDirection="row" columnGap={1}>
            <Box key="header-read">
              <Text dimColor>{readAt}</Text>
            </Box>
            <Button key="pane-settings" label={isNarrow ? 's' : 'Settings'} hotkey="s" plain onPress={() => showView($, 'settings')} />
            <Button key="pane-refresh" label={isNarrow ? 'r' : 'Refresh'} hotkey="r" plain onPress={async () => $.ui.toast(await refreshNow($))} />
          </Box>
        </Box>
        {cards.map(card => drawCard(table, card, options.collapsed.includes(card.key), () => toggleCollapsed($, card.key)))}
      </Box>
    )
  })
}
