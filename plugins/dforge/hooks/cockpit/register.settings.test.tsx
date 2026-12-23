// The settings and the pages behind them (plan 2026-12-23-0010-cockpit-layout, D17, D18).
import { expect, test } from 'claude-code/testing'
import { MECHANISMS, SWITCHES } from './settings.mjs'
import type { Given, World } from './register.fixture'
import {
  setOptions, optionsSet, world, START, TURN, sessionStart, turnEnd, run, PANE, SURFACES, WIDTHS, rowText, headline, label, opened, start, toggleFetch,
  expectSettings, inSettings, inAutomatic, fetchSwitch, pageTitle, budgetRows, budgetOf, always, asks, BEHIND_MAIN, D1, DONE, DUE, ITEMS, UNMARKED, ITEM_FILE, LONG, MINUTE,
  NOW, PIECE_PLAN, PIECE_TEXT, READY, actsOf, awayWords, answered, attended, buildsPhase, closedSession, closes, cockpitOf, crossesAgainTo, edits, endsRun, endsWith, fullAt, handButtons,
  handRow, judges, mainStep, noted, onPiece, opens, passes, prompts, put, record, remindOwn, remindPlain, says, set_stepNo, shell, started, stepNo,
  stopInside, told, tooBig, turn, waitsFor, wakeUps, wakeWords, working,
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
      const page = async (key: string) => inAutomatic(pane, () => expectSettings(pane, surface, key, columns))
      if (columns === WIDTHS[0]) await toggleFetch(pane)
      await pane.press({ key: 'pane-settings' })
      await page('D1F')
      await pane.press({ key: 'card-repo' })
      await page('D1F2')
      await pane.press({ key: 'card-repo' })
      await pane.press({ key: 'settings-back' })
      await pane.press({ key: 'repo-title' })
      await pane.press({ key: 'pane-settings' })
      await inAutomatic(pane, async () => expect((await rowText(pane, 'settings')).at(-1)!.trim()).toBe('paused: Repo is folded'))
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
      await inAutomatic(pane, () => expectSettings(pane, surface, 'S1c', columns))
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
    Object.assign(w, { tokens: 200_000, compactAt: 400_000 })
    await turnEnd($, TURN)
    const pane = await $.ui.mount({ ...PANE(), surface })
    await pane.press({ key: 'pane-settings' })
    expect(await budgetRows(pane)).toEqual(['35%', '350k of 1M, compaction at 40%'])
    await inAutomatic(pane, () => expectSettings(pane, surface, 'S1d', WIDTHS[0]!))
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
      // The app has no signs of a Nerd Font (plan 2026-12-23-0011-cockpit-desktop, D8).
      expect((await pane.find({ key: 'context-title' }))!.text).toBe(`▾ ${surface === 'desktop' && set === 'nerd' ? '🧠' : sign} Context`)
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

// ---- What each switch does, and when each thing last came (D19, D20) ----

/** Switches as another session of the owner's leaves them in the settings file, a moment later. */
async function turns(w: World, switches: Record<string, boolean>) {
  await w.clock.advance(1000)
  setOptions(w, switches)
}
/** Whether the project's file has a time of each. */
const has = async (w: World, ...keys: string[]) => {
  const acts = await actsOf(w)
  return keys.map(key => key in acts)
}
const OFF_NOTE = "dforge: the owner turned the handoff at the budget off: hand off for the size of the context only when the cockpit tells you to, and not where the plan's Sessions line breaks. After the last phase, or when the work stops, hand off as before."

test('handOff: off, a session on a plan hears once that the budget is off, and nothing at its line nor at the end of a phase; on again, both', async ($, on) => {
  const w = await onPiece($, on, { options: { budget: 35, handOff: false } })
  expect((await buildsPhase($, w, 3, 40_000, 60_000)).context).toEqual([])
  w.tokens = 71_000
  for (let n = 0; n < 2; n += 1) await mainStep($)
  expect([w.said(), await has(w, 'handOff')]).toEqual([[OFF_NOTE], [false]])
  await turns(w, { handOff: true })
  await crossesAgainTo($, w, 71_000)
  expect([w.said().slice(1), await has(w, 'handOff')]).toEqual([[noted(35, '70k'), remindOwn('71k', '70k')], [true]])
  await crossesAgainTo($, w, 40_000)
  expect((await buildsPhase($, w, 4, 40_000, 60_000)).context).toEqual([tooBig('60k', '20k', '70k')])
})

test('handOffInside: off, a session far past the line hears the words of the line alone; on, it stops inside the phase', async ($, on) => {
  const w = await onPiece($, on, { options: { budget: 35, handOffInside: false } })
  await buildsPhase($, w, 3, 40_000, 41_000)
  await crossesAgainTo($, w, 91_000)
  await mainStep($)
  expect([w.said(), await has(w, 'handOff', 'handOffInside')]).toEqual([[noted(35, '70k'), remindOwn('91k', '70k')], [true, false]])
  await turns(w, { handOffInside: true })
  await mainStep($)
  expect([w.said().slice(2), await has(w, 'handOffInside')]).toEqual([[stopInside('91k', '70k')], [true]])
})

test('offerHandoff: off, a session on no plan hears nothing past the budget and Context has no words and no button, while its figure still warns; on, all three', async ($, on) => {
  const { w, pane } = await attended($, on, { plan: null, files: { [D1]: UNMARKED }, options: { offerHandoff: false } })
  const seen = async () => {
    await mainStep($)
    await w.clock.advance(1000)
    return [w.said(), [...(await handRow(pane)), ...(await handButtons(pane))], await has(w, 'offerHandoff')]
  }
  expect(await seen()).toEqual([[], [], [false]])
  expect((await pane.find({ key: 'context' })).text).toContain('560k of 500k')
  await turns(w, { offerHandoff: true })
  // The button stands for the words where there is one.
  expect(await seen()).toEqual([[remindPlain('560k', '500k', DUE)], ['Hand off'], [true]])
})

for (const isOn of [true, false]) {
  test(`keepWarm, turned ${isOn ? 'on' : 'off'} in the file by another session while nothing is shown here: ${isOn ? 'one wake-up' : 'none'}`, LONG, async ($, on) => {
    const w = await waitsFor($, on, { options: { keepWarm: !isOn } })
    await turns(w, { keepWarm: isOn })
    await passes(w, 6 * MINUTE)
    expect([wakeUps(w), await has(w, 'keepWarm')]).toEqual([isOn ? [wakeWords(5, '1 shell')] : [], [isOn]])
  })

  test(`away ${isOn ? 'on' : 'off'}: a question in the chat ${isOn ? 'is handed off before the cache expires' : 'stands until the owner answers'}`, LONG, async ($, on) => {
    const w = await working($, on, { options: { away: isOn } })
    await endsWith($, 'Comma or semicolon?')
    await passes(w, 6 * MINUTE)
    expect([wakeUps(w), await has(w, 'away')]).toEqual([isOn ? [awayWords(5)] : [], [isOn]])
  })

  test(`away ${isOn ? 'on' : 'off'}: a question in a dialog ${isOn ? 'is closed before the cache expires' : 'stays open'}`, async ($, on) => {
    const w = await working($, on, { options: { away: isOn } })
    const call = await opens($, w)
    await passes(w, 3 * MINUTE)
    expect([call.result, await has(w, 'away')]).toEqual([isOn ? { deny: awayWords(2, true) } : undefined, [isOn]])
  })

  test(`holdShell ${isOn ? 'on' : 'off'}: a long shell of the main agent ${isOn ? 'is held to two minutes' : 'goes as asked'}; that of a judge is held either way`, async ($, on) => {
    const w = await closedSession($, on, { shellAnswer: DONE, mode: 'default', options: { holdShell: isOn } })
    await shell($)
    expect([w.ran.map(one => one.timeout), await has(w, 'holdShell')]).toEqual([[isOn ? 120_000 : 600_000], [isOn]])
    await judges($, w)
    expect((await shell($, { agentId: 'j' })).deny).toBeDefined()
    expect(await has(w, 'judgeReads')).toEqual([true])
  })

  test(`carryOn ${isOn ? 'on' : 'off'}: at a limit a run ${isOn ? 'waits for the reset and goes on' : 'stops, is told, and waits for Go on'}`, async ($, on) => {
    const w = await started($, on, { options: { carryOn: isOn } })
    fullAt(w, 'five_hour', 2 * MINUTE)
    await turn($, w, '', 'error')
    expect([record(w).state, record(w).kind, record(w).auto, w.notices.length]).toEqual(['stopped', 'limit', isOn ? true : undefined, isOn ? 0 : 1])
    await passes(w, 4 * MINUTE)
    expect([record(w).state, w.clears, await has(w, 'carryOn')]).toEqual([isOn ? 'running' : 'stopped', isOn ? 2 : 1, [isOn]])
  })

  test(`carryOn ${isOn ? 'on' : 'off'}: after an error of the API a run ${isOn ? 'tries again' : 'stops'}`, async ($, on) => {
    const w = await started($, on, { options: { carryOn: isOn } })
    await turn($, w, '', 'error')
    await passes(w, 2 * MINUTE)
    expect([record(w).state, record(w).why, w.prompts.length, await has(w, 'carryOn')]).toEqual(isOn ? ['running', undefined, 2, [true]] : ['stopped', 'alone', 1, [false]])
  })

  test(`land ${isOn ? 'on' : 'off'}: after a clean report the branch ${isOn ? 'lands' : 'is kept, and the start says so before'}`, async ($, on) => {
    const w = await endsRun($, on, { options: { land: isOn } })
    const said = w.terms.some(one => one.startsWith(`this run lands nothing by itself as things stand: ${LAND_OFF}.`))
    expect([closes(w).length, told(w).why, said, await has(w, 'land')]).toEqual(isOn ? [1, undefined, false, [true]] : [0, LAND_OFF, true, [false]])
  })
}
const LAND_OFF = 'landing is turned off in Settings'

test('carryOn: turned off while a run waits for its limit, it is told as a stop, and so is the reset that it does not go on at', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 3 * MINUTE)
  await turn($, w, '', 'error')
  expect([record(w).auto, w.notices]).toEqual([true, []])
  await turns(w, { carryOn: false })
  await passes(w, 5 * MINUTE)
  expect([record(w).state, record(w).kind, record(w).auto, w.clears]).toEqual(['stopped', 'limit', undefined, 1])
  expect(w.notices).toEqual(['dforge auto run stopped: 5-hour limit reached, resets in 2m · go on with /dforge:cockpit run', 'The 5-hour limit has reset: go on with /dforge:cockpit run'])
})

test('carryOn: turned off in the minute before an error is tried again, nothing is', async ($, on) => {
  const w = await started($, on)
  await turn($, w, '', 'error')
  expect(record(w).state).toBe('running')
  await turns(w, { carryOn: false })
  await passes(w, 2 * MINUTE)
  expect([record(w).state, record(w).why, w.prompts.length]).toEqual(['stopped', 'alone', 1])
})

test('land: turned off while the run was on, its branch stays where it is, and turning it on again lands nothing', async ($, on) => {
  const w = await endsRun($, on, { act: one => setOptions(one, { land: false }) })
  expect([closes(w), told(w).why]).toEqual([[], LAND_OFF])
  await turns(w, { land: true })
  await passes(w, 2 * MINUTE)
  expect(closes(w)).toEqual([])
})

const NO_ITEM = 'The owner turned deferring off, whatever a file of a skill says of it: no step becomes an item.'
test('defer: off, the prompts of a run and the refusals in it say to stop there; turned on or off meanwhile its session hears it once at its next step', async ($, on) => {
  const w = await started($, on, { options: { defer: false } })
  expect([prompts(w)[0]!.includes(NO_ITEM), prompts(w)[0]!.includes('deferred.md')]).toEqual([true, false])
  await says($, w, 'busy')
  await mainStep($)
  const refused = async () => (await $.tool.call({ tool: 'AskUserQuestion', tool_use_id: `q${set_stepNo(stepNo + 1)}`, questions: [{ question: 'Comma?', header: 'Delimiter', multiSelect: false, options: [] }] } as any)) as any
  expect((await refused()).deny).toContain('Deferring is turned off: where this says to defer, end the run there with')
  expect(w.said()).toEqual([])
  await turns(w, { defer: true })
  for (let n = 0; n < 2; n += 1) await mainStep($)
  expect(w.said()).toEqual([expect.stringMatching(/^dforge: the owner turned deferring on again\. What only the owner can settle is deferred/)])
  expect((await refused()).deny).not.toContain('Deferring is turned off')
  await edits($, w, ITEM_FILE, ITEMS)
  await turns(w, { defer: false })
  await mainStep($)
  expect(w.said().slice(1)).toEqual([expect.stringMatching(/^dforge: The owner turned deferring off/)])
  expect(await has(w, 'defer', 'noQuestions', 'waits')).toEqual([true, true, true])
})

test('the page Automatic: each switch is pressed off and on again, and none of the rows under Safety has one', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await inAutomatic(pane, async () => {
    for (const key of SWITCHES) {
      const was = key !== 'fetch'
      const set: unknown[] = []
      for (let n = 0; n < 2; n += 1) {
        await pane.press({ key: `option-${key}` })
        set.push(optionsSet(w)[key])
      }
      expect({ key, set }).toEqual({ key, set: [!was, was] })
    }
    const safety = MECHANISMS.filter((one: any) => one.isAlways).flatMap((one: any) => one.rows)
    expect(safety.length).toBe(10)
    for (const { key } of safety) expect({ key, found: await pane.find({ key: `option-${key}` }) }).toEqual({ key, found: undefined })
  })
})

const at = (hour: number, minute: number, day = 15) => new Date(2026, 11, day, hour, minute).getTime()
const LAST = {
  handOff: at(11, 20), keepWarm: at(14, 5), away: at(23, 10, 14), carryOn: at(9, 0), defer: at(12, 41), holdShell: at(14, 31),
  checkPlan: at(10, 2), judgeReads: at(10, 15),
}
for (const surface of SURFACES) {
  test(`S1 on ${surface}: the times that stand in the project's file, whichever session left them`, async ($, on) => {
    const w = world(on, { options: AT_35 })
    put(w, cockpitOf(), JSON.stringify({ acted: { ...LAST, land: 'soon' } }))
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      await inAutomatic(pane, () => expectSettings(pane, surface, 'S1', columns))
      await pane.press({ key: 'settings-back' })
      await pane.unmount()
    }
  })
}

test('last: a thing that comes again within a minute is written once, one after it again, and the page that stands follows', async ($, on) => {
  const w = world(on, { shellAnswer: DONE })
  const pane = await inSettings($)
  const [writes, lastOf] = [() => w.calls.filter(one => one === `write ${cockpitOf()}`).length, async () => (await rowText(pane, 'settings')).filter(row => /last: today/.test(row)).length]
  await inAutomatic(pane, async () => {
    const [before, rows] = [writes(), await lastOf()]
    await shell($)
    const first = (await actsOf(w)).holdShell!
    for (let n = 0; n < 2; n += 1) {
      await shell($)
      await w.clock.advance(1000)
    }
    expect([writes() - before, await lastOf() - rows, first >= NOW]).toEqual([1, 1, true])
    await w.clock.advance(MINUTE)
    await shell($)
    expect([(await actsOf(w)).holdShell! - first >= MINUTE, writes() - before]).toEqual([true, 2])
  })
})

test('last: what the owner cannot turn off leaves its time too', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE })
  expect(await has(w, 'waits', 'noPush', 'checkPlan', 'strays')).toEqual([true, false, false, false])
  await says($, w, 'busy')
  await mainStep($)
  await shell($, { command: 'git push', timeout: undefined })
  await edits($, w, PIECE_PLAN, PIECE_TEXT)
  expect(await has(w, 'noPush', 'checkPlan', 'strays')).toEqual([true, true, false])
  await turn($, w, READY)
  expect([record(w).kind, await has(w, 'strays')]).toEqual(['progress', [true]])
})

test('last: a fetch and the note of another budget leave theirs', async ($, on) => {
  const w = world(on, { ...BEHIND_MAIN, options: { budget: 60 } })
  const pane = await opened($)
  await toggleFetch(pane)
  expect([await has(w, 'fetch', 'informs'), w.fetches.length]).toEqual([[true, false], 1])
  await mainStep($)
  expect(await has(w, 'informs')).toEqual([true])
})

test('last: in a project without docs/dforge/ no file is made for it, and the page has this session\'s own', async ($, on) => {
  const w = world(on, { files: {}, shellAnswer: DONE })
  const pane = await inSettings($)
  await shell($)
  await w.clock.advance(1000)
  await inAutomatic(pane, async () => expect((await rowText(pane, 'settings')).filter(row => /last: today/.test(row)).length).toBe(1))
  expect(w.files[cockpitOf()]).toBe(undefined)
})
