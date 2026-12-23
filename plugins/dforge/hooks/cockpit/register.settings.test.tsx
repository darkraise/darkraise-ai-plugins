// The settings and the pages behind them (plan 2026-12-23-0010-cockpit-layout, D17, D18).
import { expect, test } from 'claude-code/testing'
import {
  setOptions, optionsSet, world, START, TURN, sessionStart, turnEnd, run, PANE, SURFACES, WIDTHS, rowText, headline, label, opened, start, toggleFetch,
  expectSettings, inSettings, inAutomatic, fetchSwitch, pageTitle, budgetRows, budgetOf, always, asks,
} from './register.fixture'

// ---- The pages against the pictures ----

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
    setOptions(w, { budget: 20, hidden: ['repo'] })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      await pane.press({ key: 'budget-lower' })
      expect(w.toasts.at(-1)).toBe('20% is the least')
      expect(optionsSet(w).budget).toBe(20)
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

/** A picture of the page Automatic as it is until each switch acts: the others have none and are always on, and no time is kept (phase 7b takes this out). */
const unwired = (rows: any[][]) =>
  rows
    .filter(row => !/^ +last: /.test(row[0]?.[0] ?? ''))
    .map(row => (row[0]?.runs && !row[0].button.startsWith('Fetch') ? [...row[0].runs, row[1], ['always', 'green']] : row))
const AT_35 = { budget: 35 }

for (const surface of SURFACES) {
  test(`T5 on ${surface}: the budget held under compaction, with no home folder`, async ($, on) => {
    world(on, { env: {}, compactAt: 800_000 })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      for (let i = columns === WIDTHS[0] ? 0 : 8; i < 8; i += 1) await pane.press({ key: 'budget-raise' })
      await expectSettings(pane, surface, 'T5', columns)
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
  })

  test(`D1F, D1F2 on ${surface}: fetching on; paused while Repo is hidden, or folded`, async ($, on) => {
    const w = world(on, { options: AT_35 })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      const page = async (key: string) => inAutomatic(pane, () => expectSettings(pane, surface, key, columns, 'settings', unwired))
      if (columns === WIDTHS[0]) await toggleFetch(pane)
      await pane.press({ key: 'pane-settings' })
      await page('D1F')
      await pane.press({ key: 'card-repo' })
      await page('D1F2')
      await pane.press({ key: 'card-repo' })
      await pane.press({ key: 'settings-back' })
      await pane.press({ key: 'repo-title' })
      await pane.press({ key: 'pane-settings' })
      await inAutomatic(pane, async () => expect((await rowText(pane, 'settings')).at(-1)).toBe('  paused: Repo is folded'))
      await pane.press({ key: 'settings-back' })
      await pane.press({ key: 'repo-title' })
      await pane.unmount()
    }
    expect(optionsSet(w)).toEqual({ ...AT_35, fetch: true, hidden: [], collapsed: [] })
  })

  test(`S1c, S1d on ${surface}: the budget's lines before the first reply, and none inside a phase where compaction comes first`, async ($, on) => {
    const w = world(on, { options: AT_35, tokens: undefined, limits: [], compactAt: 970_000 })
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      // What the host says of the window is not this session's yet: 970k of 1M here, and a compaction at 40% of it after the reply (RM-27).
      if (columns === WIDTHS[0]) expect(await budgetRows(pane)).toEqual(['35%', ''])
      await inAutomatic(pane, () => expectSettings(pane, surface, 'S1c', columns, 'settings', unwired))
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
    Object.assign(w, { tokens: 200_000, compactAt: 400_000 })
    await turnEnd($, TURN)
    const pane = await $.ui.mount({ ...PANE(), surface })
    await pane.press({ key: 'pane-settings' })
    expect(await budgetRows(pane)).toEqual(['35%', '350k of 1M, compaction at 40%'])
    await inAutomatic(pane, () => expectSettings(pane, surface, 'S1d', WIDTHS[0]!, 'settings', unwired))
  })

  test(`S2 on ${surface}: a set of icons is picked, stored, and drawn at once, in the cards too`, async ($, on) => {
    const w = world(on)
    await start($, surface)
    const pane = await $.ui.mount({ ...PANE(), surface })
    await pane.press({ key: 'pane-settings' })
    for (const [set, key, name, sign] of [['nerd', 'S2 nerd', 'Nerd Font', '\uf0e4'], ['plain', 'S2 plain', 'Plain shapes', '◔'], ['picture', 'S2', 'Picture icons', '🧠']] as const) {
      await pane.press({ key: 'settings-icons' })
      await pane.press({ key: `icons-${set}` })
      await expectSettings(pane, surface, key, WIDTHS[0]!)
      expect(optionsSet(w).icons).toBe(set)
      await pane.press({ key: 'settings-back' })
      expect((await rowText(pane, 'settings')).find(row => row.startsWith('Icons'))).toContain(name)
      await pane.press({ key: 'settings-back' })
      expect(await label(pane, 'context-title')).toBe('▾ Context')
      expect((await pane.find({ key: 'context-title' }))!.text).toBe(`▾ ${sign} Context`)
      await pane.press({ key: 'pane-settings' })
    }
  })
}

test('the pages behind the settings: the ring goes to Back, and Back leads to the button that opened them, the Reset question too (RM-3)', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  const [titles, before] = [[] as unknown[], w.calls.length]
  for (const key of ['settings-icons', 'settings-automatic', 'options-reset']) {
    await pane.press({ key })
    titles.push(await pageTitle(pane))
    await pane.press({ key: 'settings-back' })
    titles.push(await pageTitle(pane))
  }
  expect(titles).toEqual(['dforge · settings · icons', 'dforge · settings', 'dforge · settings · automatic', 'dforge · settings', 'dforge · settings', 'dforge · settings'])
  const rings = w.calls.slice(before).filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
  // The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own.
  if (rings.length === 0) return
  expect(rings).toEqual(['settings-back', 'settings-icons', 'settings-back', 'settings-automatic', 'reset-keep', 'options-reset'])
})

// ---- UX-5 to UX-8: each setting ----

test('UX-5: a card toggle hides the card at once, and the last one stays', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-plans' })
  expect(optionsSet(w).hidden).toEqual(['plans'])
  expect(await label(pane, 'card-plans')).toBe('○ Plans')
  for (const key of ['account', 'context', 'agents']) await pane.press({ key: `card-${key}` })
  expect(optionsSet(w).hidden).toEqual(['account', 'context', 'agents', 'plans'])
  await pane.press({ key: 'card-repo' })
  expect(w.toasts.at(-1)).toBe('Keep one card shown')
  expect(optionsSet(w).hidden).toEqual(['account', 'context', 'agents', 'plans'])
  await pane.press({ key: 'settings-back' })
  expect(await pane.find({ key: 'repo' })).toBeDefined()
  expect(await pane.find({ key: 'plans' })).toBeUndefined()
})

test('UX-5: Usage limits takes the limit rows out of Account', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'option-limits' })
  expect(optionsSet(w).limits).toBe(false)
  expect(await label(pane, 'option-limits')).toBe('○ shown in Account')
  await pane.press({ key: 'settings-back' })
  expect(await rowText(pane, 'account')).toEqual(['Opus 5.5   ⚡ high   📡 remote on'])
})

test('UX-6: Open at start is stored, and the next session follows it', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'open-never' })
  expect(optionsSet(w).openAtStart).toBe('never')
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
  setOptions(w, { openAtStart: 'with-plan' })
  await sessionStart($, START)
  expect(w.calls.some(call => call.startsWith('open '))).toBe(false)
  const listed = w.calls.filter(call => call.startsWith('list ')).length
  await w.clock.advance(5000)
  expect(w.calls.filter(call => call.startsWith('list ')).length).toBe(listed)
})

test('open at start: With a plan opens when the folder holds one', async ($, on) => {
  const w = world(on)
  setOptions(w, { openAtStart: 'with-plan' })
  await sessionStart($, START)
  expect(w.calls).toContain('open dforge-cockpit')
})

test('UX-7: the budget steps by 5% from 20 to 90, is stored at once, and moves Context', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  expect((await pane.find({ key: 'budget-lower' }))?.props.hotkey).toBe('-')
  expect((await pane.find({ key: 'budget-raise' }))?.props.hotkey).toBe('+')
  await pane.press({ key: 'budget-lower' })
  expect(optionsSet(w).budget).toBe(45)
  expect(await budgetRows(pane)).toEqual(['45%', '450k of 1M'])
  await pane.press({ key: 'settings-back' })
  expect(await headline(pane, 'context')).toBe('380k of 450k')
  expect((await rowText(pane, 'context'))[0]?.indexOf('┃')).toBe(Math.floor((45 * 49) / 100))
  await pane.press({ key: 'pane-settings' })
  for (let i = 0; i < 10; i += 1) await pane.press({ key: 'budget-raise' })
  expect(optionsSet(w).budget).toBe(90)
  expect(w.toasts.at(-1)).toBe('90% is the most')
})

test('UX-7: budget presses that overlap each count', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await Promise.all([1, 2, 3].map(() => pane.press({ key: 'budget-lower' })))
  expect(optionsSet(w).budget).toBe(35)
})

test('UX-7: a budget at or past compaction is held one step under it, and the settings say so', async ($, on) => {
  const w = world(on, { tokens: 120_000, window: 200_000, compactAt: 160_000 })
  setOptions(w, { budget: 90 })
  const pane = await inSettings($)
  expect(await budgetRows(pane)).toEqual(['90%', '150k of 200k, held under compaction at 80%'])
})

test('UX-8: Reset options asks first; Keep them changes nothing, Reset restores every option and drops the old keys', async ($, on) => {
  const w = world(on)
  setOptions(w, { hidden: ['repo'], limits: false, openAtStart: 'with-plan', collapsed: ['plans'], budget: 30, cards: ['plan'], folders: { '/repo': 'x' } })
  const pane = await opened($)
  await $.command.run(run('settings'))
  await pane.press({ key: 'options-reset' })
  expect((await pane.find({ key: 'reset-keep' }))?.props.hotkey).toBe('k')
  await pane.press({ key: 'reset-keep' })
  expect(await pageTitle(pane)).toBe('dforge · settings')
  expect(optionsSet(w).budget).toBe(30)
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  expect(optionsSet(w)).toEqual({ reset: true })
  // The page looks the same where every option stood at its default (RM-28).
  expect(w.toasts.at(-1)).toBe('Every option is at its default again.')
  expect(await budgetOf(pane)).toBe('50%')
  expect(await label(pane, 'open-always')).toBe('(•) Always')
  await pane.press({ key: 'settings-back' })
  expect(await pane.find({ key: 'repo' })).toBeDefined()
  expect(await headline(pane, 'context')).toBe('380k of 500k')
})

test('settings hold after a reload: a new session reads them back', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-repo' })
  await pane.press({ key: 'budget-lower' })
  await inAutomatic(pane, () => pane.press({ key: 'option-fetch' }))
  expect(optionsSet(w).fetch).toBe(true)
  w.sessionId = 's2'
  await sessionStart($, START)
  await pane.unmount()
  const again = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect(await again.find({ key: 'repo' })).toBeUndefined()
  await again.press({ key: 'pane-settings' })
  expect(await fetchSwitch(again)).toBe('✓ Fetch from the remote')
  await again.press({ key: 'settings-back' })
  expect(await headline(again, 'context')).toBe('380k of 450k')
})
