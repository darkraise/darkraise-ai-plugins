import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import type { Given, Branch, File, Surface, World } from './register.fixture'
import {
  NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, REPORT_TEXT, FINISHED_REPORT, FAILED_GATE, BUILT, CLOSED, HALF_BUILT, ON_CI, PARALLEL, UNMARKED, OTHER, OLDER,
  REWORK, THIRTY, D1, NOTE, REPORT, SECOND, HOME, ACCOUNT_FILE, SESSION_REPO, detect, status, CLEAN, world, START, TURN, STEP, stepTurn, clock,
  sessionStart, turnEnd, run, PANE, SURFACES, WIDTHS, real, runsIn, words, childrenOf, CARD_KEYS, rowsOf, itemRowsOf, rowText, headline, label, headerText, place, opened,
  expectState, start, onPlan, HOUR, limitsOf, KEPT_EFFORT, closedPlans, spawns, uses, ends, background, leaves, taskEnds, expectSettings, moved, shownTitle,
  inSettings, past, CSV, mainStep, MINUTE, opens, DONE, shellWrites, ownerTypes, NEXT_PROMPT, READY, QUESTION, record, prompts, SETTLE, runSession, says,
  turn, builds, picks, isSentBack, started, answered, asked, AWAY_LINE, CI, changed, askText, named, always, REASON, withChoices, MIDWAY, RUN, paneOf,
  withRun, START_THERE, GONE, makesWorktree, stands, losesWorktree, WHERE, WHERE_ASKED, WORK, PIECE_PLAN, STUDIO, ON, HERE, put, listsOf, buttonsOf,
  manyPieces, sends, HEX, WHERE_NOTE, next, changes, starts, attended, presses, asks, closes, told, setOptions, optionsSet, setRuns, setPicked,
  pickedOf, KEEPS_FETCH, eachSecond, cachedBy, handRow, handButtons, NEXT_START,
} from './register.fixture'


// ---- C1–C11: the cards view against the mockups ----

/** A state past the budget, the session on its plan. */
async function expectPast($: any, surface: Surface, key: string) {
  await start($, surface)
  await onPlan($)
  await turnEnd($, TURN)
  await expectState($, surface, key)
}

for (const surface of SURFACES) {
  test(`C1 on ${surface}: no plan, before the first reply`, async ($, on) => {
    world(on, { files: {}, tokens: undefined, limits: [], detect: detect({ branch: 'main' }), status: CLEAN, git: 'origin/main\t\n', fetchedAt: NOW - 4 * 60_000 })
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
    setOptions(w, { budget: 40 })
    await expectPast($, surface, 'C3')
  })

  test(`C3u on ${surface}: past the budget with an unmarked plan and a note`, async ($, on) => {
    world(on, { files: { [D1]: UNMARKED, [NOTE]: NOTE_TEXT }, tokens: 560_000 })
    await expectPast($, surface, 'C3u')
  })

  test(`C3b on ${surface}: past the budget, all built and no report`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT) }, tokens: 560_000 })
    await expectPast($, surface, 'C3b')
  })

  test(`C3n on ${surface}: past the budget a session on no plan is due a handoff, whatever Plans shows`, async ($, on) => {
    world(on, { files: { [D1]: UNMARKED }, tokens: 560_000 })
    await start($, surface, false)
    await expectState($, surface, 'C3n')
  })

  test(`C3w on ${surface}: a 200k window, the budget set above compaction is held under it`, async ($, on) => {
    const w = world(on, { tokens: 120_000, window: 200_000, compactAt: 160_000 })
    setOptions(w, { budget: 90 })
    await start($, surface)
    w.usage = cachedBy(92)
    await mainStep($)
    await expectState($, surface, 'C3w')
  })

  test(`C4 on ${surface}: all built, verified with a gap and a failed gate`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: FAILED_GATE } })
    await start($, surface)
    await expectState($, surface, 'C4')
  })

  test(`C5 on ${surface}: an unmarked plan, then an older one with no phases`, async ($, on) => {
    const w = world(on, { files: { [D1]: UNMARKED, [NOTE]: NOTE_TEXT, [`${FOLDER}/2026-11-02-importer.md`]: { text: OLDER, mtimeMs: NOW - 99_000 } } })
    await start($, surface)
    await expectState($, surface, 'C5', cards => [cards[0]])
    delete w.files[`/repo/${NOTE}`]
    setPicked(w, { '/repo': `${FOLDER}/2026-11-02-importer.md` })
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
    world(on, { env: { HOME, CLAUDE_CONFIG_DIR: '' }, model: null, settings: {}, failConfig: true, limits: [] })
    await start($, surface)
    await expectState($, surface, 'C7', cards => [cards[2]])
  })

  test(`C8 on ${surface}: clean on main, then a detached head with a conflict`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: 'main' }), status: CLEAN, git: 'origin/main\t\n', fetchedAt: NOW - 4 * 60_000 })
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

  test(`C9 on ${surface}: collapsed cards keep their title and headline`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
    setOptions(w, { collapsed: ['account', 'repo'] })
    setPicked(w, { '/repo': SECOND })
    await start($, surface)
    w.usage = cachedBy(96)
    await mainStep($)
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
      git: 'origin/feature/a-very-long-branch-name-for-the-importer-rework\tahead 12, behind 1043\n',
      fetchedAt: NOW - 12 * 60_000,
    })
    setPicked(w, { '/repo': `${FOLDER}/2026-12-01-importer-rework.md` })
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

for (const surface of SURFACES) {
  test(`B1, B2 on ${surface}: the usage limits at each step, then running out`, async ($, on) => {
    const w = world(on, { settings: {}, failConfig: true })
    await start($, surface)
    for (const [key, at, limits] of [
      ['B1', 0, limitsOf(['five_hour', 49, 2 * HOUR], ['seven_day', 50, 72 * HOUR])],
      ['B1', 1, limitsOf(['five_hour', 74, HOUR], ['seven_day', 75, 48 * HOUR])],
      ['B1', 2, limitsOf(['five_hour', 12, 4 * HOUR], ['seven_day', 89, 24 * HOUR])],
      ['B2', 0, limitsOf(['five_hour', 90, HOUR / 2], ['seven_day', 96, 24 * HOUR])],
      ['B2', 1, limitsOf(['five_hour', 100, (3 * HOUR) / 4], ['seven_day', 41, 96 * HOUR])],
    ] as const) {
      w.limits = limits
      await turnEnd($, TURN)
      await expectState($, surface, key, cards => [cards[at]])
    }
  })

  test(`B3, B4 on ${surface}: the context before, at and past the handoff budget`, async ($, on) => {
    const w = world(on)
    await start($, surface, false)
    await onPlan($)
    for (const [key, at, tokens] of [['B3', 0, 240_000], ['B3', 1, 260_000], ['B3', 2, 380_000], ['B3', 3, 440_000], ['B4', 0, 490_000], ['B4', 1, 560_000]] as const) {
      w.tokens = tokens
      await turnEnd($, TURN)
      await expectState($, surface, key, cards => [cards[at]])
    }
  })

  test(`B5 on ${surface}: a folded card warns in its headline`, async ($, on) => {
    const w = world(on)
    setOptions(w, { collapsed: ['account', 'context'] })
    await start($, surface)
    for (const [at, tokens, percent] of [[0, 380_000, 89], [1, 490_000, 92], [2, 560_000, 92]] as const) {
      w.tokens = tokens
      w.limits = limitsOf(['five_hour', 12, 4 * HOUR], ['seven_day', percent, 24 * HOUR])
      await turnEnd($, TURN)
      await expectState($, surface, 'B5', cards => [cards[at], cards[percent === 89 ? 3 : 4]])
    }
  })
}

test('Account: effort at the start, from modelSettings with no top-level effortLevel, as the owner\'s profiles hold it (D1)', async ($, on) => {
  const w = world(on, { settings: KEPT_EFFORT() })
  const pane = await opened($)
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
  w.settings = { ...KEPT_EFFORT(), effortLevel: 'low' }
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on') // the model's own is the more precise
  await stepTurn($, { ...STEP, model: 'claude-opus-5-5', effort: 'medium' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ medium   📡 remote on') // then the request's
})

for (const surface of SURFACES) {
  test(`P1 on ${surface}: finished phases dim, two marked building, the closed plans not counted`, async ($, on) => {
    world(on, { files: { [`${FOLDER}/2026-12-14-export-formats.md`]: PARALLEL, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 }, ...closedPlans('2026-12-01', '2026-12-02', '2026-12-03') } })
    await start($, surface)
    await expectState($, surface, 'P1')
  })

  test(`P2 on ${surface}: a phase building since before this session`, async ($, on) => {
    world(on, { files: { [D1]: HALF_BUILT, [NOTE]: NOTE_TEXT }, startedAt: NOW })
    await sessionStart($, { ...START, surface })
    await expectState($, surface, surface === 'terminal' ? 'P2r' : 'P2')
  })

  test(`P4 on ${surface}: closed with its report while its run is stopped, then on in another session`, async ($, on) => {
    const w = world(on, { files: { [D1]: CLOSED(BUILT(PLAN_TEXT), '2026-12-14 — accepted with 1 gap'), [REPORT]: FAILED_GATE } })
    // Its last turn still goes on: once that is over the run goes, and its plan with it.
    setRuns(w, { '/repo': { ...RUN, owner: 'theirs', state: 'stopped', kind: 'owner', isTurnOn: true } })
    await start($, surface)
    await expectState($, surface, 'P4')
    setRuns(w, { '/repo': { ...RUN, owner: 'theirs' } })
    await w.clock.advance(1000)
    await expectState($, surface, 'P4c')
  })

  test(`P5 on ${surface}: every plan closed`, async ($, on) => {
    world(on, { files: closedPlans('2026-12-01', '2026-12-02', '2026-12-03') })
    await start($, surface)
    await expectState($, surface, 'P5')
  })

  test(`V1 on ${surface}: a report with a gate left to CI`, async ($, on) => {
    world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: ON_CI } })
    await start($, surface)
    await expectState($, surface, 'V1')
  })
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

// ---- The cards ----

test('cards order: Account, Context, Shells, Agents, Plans, Repo; a hidden one is skipped, and Shells cannot be hidden (plan 2026-12-23-0010-cockpit-layout, D2, Decision 9)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const order = async () => (await pane.findAll({ type: 'Box' })).map((one: any) => one.key).filter((key: string | undefined) => key !== undefined && CARD_KEYS.includes(key))
  expect(await order()).toEqual(['account', 'context', 'plans', 'repo'])
  await spawns($, w, 'a', 'Look')
  expect(await order()).toEqual(['account', 'context', 'agents', 'plans', 'repo'])
  await leaves($, w, [background('b1', 'npm test')])
  await w.clock.advance(1000)
  expect(await order()).toEqual(CARD_KEYS)
  await pane.press({ key: 'pane-settings' })
  for (const key of ['card-verify', 'card-shells']) expect(await pane.find({ key })).toBeUndefined()
  await pane.press({ key: 'card-account' })
  expect(optionsSet(w).hidden).toEqual(['account'])
  await pane.press({ key: 'settings-back' })
  expect(await order()).toEqual(['context', 'shells', 'agents', 'plans', 'repo'])
  // A file that names it, by hand or from a later dforge, hides it no more.
  setOptions(w, { hidden: ['shells'] })
  await w.clock.advance(1000)
  expect(await order()).toEqual(CARD_KEYS)
})

test("what lies below the pane's edge is counted by the host: the cards and every page scroll under their first row, which stays (plan 2026-12-23-0010-cockpit-layout, D8, G3.04)", async ($, on) => {
  const w = await runSession($, on)
  const pane = await paneOf($)
  await w.clock.advance(1000)
  const keysOf = (node: any) => (childrenOf(node) as any[]).map(one => one.props.key)
  /** The rows of what is drawn: the one that stays, those that scroll. */
  const parts = async () => {
    const [stays, scrolls, ...more] = childrenOf(await pane.find({ key: 'page' })) as any[]
    expect([scrolls.props.overflowY, more]).toEqual(['scroll', []])
    return [stays.props.key, ...keysOf(scrolls)]
  }
  expect(await parts()).toEqual(['header', 'context', 'plans'])
  await pane.press({ key: 'pane-settings' })
  expect((await parts()).slice(0, 3)).toEqual(['settings-row-0', 'settings-row-1', 'settings-row-2'])
  await pane.press({ key: 'options-reset' })
  expect(await parts()).toEqual(['settings-row-0', 'settings-row-1', 'settings-row-2', 'settings-row-3'])
  await answered($, 'run')
  expect((await parts()).slice(0, 3)).toEqual(['run-row-0', 'run-row-1', 'run-row-2'])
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
  expect(await pane.find({ key: 'header-read' })).toBeUndefined()
  await pane.unmount()
  const narrow = await $.ui.mount({ ...PANE(40), surface: 'terminal' })
  expect([await place(narrow), await label(narrow, 'pane-settings'), await label(narrow, 'pane-refresh')]).toEqual(['1 of 2', 'Settings', 'Refresh'])
})

test("the header and a page's Back name no key to the host in the terminal, which writes it before the name and broke the row in two; the desktop, which tells a plugin of no key, has them (RM-2, plan 2026-12-23-0010-cockpit-layout, D13)", async ($, on) => {
  world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  await sessionStart($, START)
  const keysOf = async (surface: Surface) => {
    const pane = await $.ui.mount({ ...PANE(), surface })
    const keyOf = async (key: string) => (await pane.find({ key }))!.props.hotkey
    const header = [await keyOf('plan-previous'), await keyOf('plan-next'), await keyOf('pane-settings'), await keyOf('pane-refresh')]
    await pane.press({ key: 'pane-settings' })
    const page = [await keyOf('settings-back'), await keyOf('options-reset')]
    await answered($, 'run')
    const question = await keyOf('run-back')
    await pane.press({ key: 'run-back' })
    await pane.unmount()
    return [...header, ...page, question]
  }
  expect(await keysOf('terminal')).toEqual(Array(7).fill(undefined))
  // Reset options has no key any more, on either.
  expect(await keysOf('desktop')).toEqual(['[', ']', 's', 'r', 'b', undefined, 'b'])
})

test('RM-3: Settings opened by its button, or by the command, has the ring on Back, where a second Enter changes nothing', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const rings = () => w.calls.filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
  // No ring stands in a pane without the keys, and the command was typed in the prompt: it asks for them, the pane open already or not.
  const keysAsked = () => w.calls.filter(one => one === 'open dforge-cockpit focus').length
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'settings-back' })
  const before = keysAsked()
  await $.command.run(run('settings'))
  expect(keysAsked()).toBe(before + 1)
  await pane.press({ key: 'settings-back' })
  w.isPaneUp = false
  await $.command.run(run('settings'))
  expect(keysAsked()).toBe(before + 2)
  // The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own.
  if (rings().length === 0) return
  expect(rings()).toEqual(['settings-back', 'pane-settings', 'settings-back', 'pane-settings', 'settings-back'])
})

test("Back puts the ring on the button that opened the page: the auto run's, or Settings (UX-3, UX-4)", async ($, on) => {
  const w = await runSession($, on)
  const pane = await paneOf($)
  await answered($, 'run')
  await pane.press({ key: 'run-back' })
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'settings-back' })
  const rings = w.calls.filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
  // The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own.
  if (rings.length === 0) return
  expect(rings).toEqual(['run-cancel', 'run-ask', 'settings-back', 'pane-settings'])
})

test('the plans folder is docs/dforge/plans under the repository root, from a session started in a subfolder', async ($, on) => {
  const w = world(on, { sessionRoot: '/repo/packages/web' })
  w.dirs.add('/repo/packages/web')
  const pane = await opened($)
  expect(await shownTitle(pane)).toBe('Export orders to CSV')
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
  setOptions(w, { cards: ['plan', 'context'], folders: { '/repo': 'docs/specs' }, budget: 33, collapsed: ['plan', 'log', 'verify', 'repo'], limits: 'yes', openAtStart: 'sometimes', hidden: ['log', 'verify'] })
  const pane = await opened($)
  await leaves($, w, [background('b1', 'npm test')])
  await w.clock.advance(1000)
  await spawns($, w, 'a', 'Look')
  for (const key of CARD_KEYS) expect(await pane.find({ key })).toBeDefined()
  expect(await headline(pane, 'context')).toBe('380k of 500k')
  expect(await label(pane, 'repo-title')).toBe('▸ acme/orders')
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
  expect((await rowText(pane, 'repo'))[0]).toMatch(/^🌿 main  /)
})

test('a report that cannot be parsed says so in Plans', async ($, on) => {
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: '# Verification: Export orders to CSV\n\nNo table yet.\n' } })
  const pane = await opened($)
  expect(await headline(pane, 'plans')).toBe('report not read')
  const rows = await rowText(pane, 'plans')
  expect(rows.slice(1, 3).map(row => row.trim())).toEqual(['❌ its report cannot be read', 'No "## Asked items" table'])
})

test('a report under another name is found by its heading and Plan line', async ($, on) => {
  world(on, { files: { [D1]: BUILT(PLAN_TEXT), [`${FOLDER}/2026-12-14-report.md`]: REPORT_TEXT } })
  const pane = await opened($)
  expect(await headline(pane, 'plans')).toBe('4 of 6 asks')
})

test('a folder that can no longer be read keeps the last reading, stale', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.failList.add(`/repo/${FOLDER}`)
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('stale')
  expect((await rowText(pane, 'plans')).slice(0, 3).map(row => row.trim())).toEqual(['Export orders to CSV', '❌ plan.md could not be read', 'the last reading:'])
})

// ---- Account readers ----

test('Account: the model and effort follow each main-loop step, not a subagent', async ($, on) => {
  world(on)
  const pane = await opened($)
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
  await stepTurn($, STEP)
  expect((await rowText(pane, 'account'))[0]).toBe('Fable 5.2   ⚡ max   📡 remote on')
  await stepTurn($, { ...STEP, effort: 42 })
  expect((await rowText(pane, 'account'))[0]).toBe('Fable 5.2   ⚡ 42   📡 remote on') // a number as the effort
})

test('Account: remote on with a device attached or the setting on, remote off otherwise, no device named (D8)', async ($, on) => {
  const w = world(on, { remoteControl: 'false' })
  const pane = await opened($)
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote off')
  await $.session.attach({ surface: 'mobile', clientId: 'mobile:1' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
  await $.session.detach({ surface: 'mobile', clientId: 'mobile:1', reason: 'detach' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote off')
  w.remoteControl = 'true'
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
})

test('Account: a device that was attached before this conversation began is seen (plan 2026-12-22-2352-removing-pressing-showing, D7, G3.13)', async ($, on) => {
  const w = world(on, { remoteControl: 'false', clients: [{ id: 'mobile:1', surface: 'mobile' }] })
  const pane = await opened($)
  const remote = async () => (await rowText(pane, 'account'))[0]!.split('   ')[2]
  expect(await remote()).toBe('📡 remote on')
  // A second phone leaves, and the first is still there.
  await $.session.attach({ surface: 'mobile', clientId: 'mobile:2' })
  await $.session.detach({ surface: 'mobile', clientId: 'mobile:2', reason: 'detach' })
  expect(await remote()).toBe('📡 remote on')
  await $.session.detach({ surface: 'mobile', clientId: 'mobile:1', reason: 'detach' })
  expect(await remote()).toBe('📡 remote off')
})

test('Account: with no answer on Remote Control the card has no word of it, and once it answers it has (D7, G3.13)', async ($, on) => {
  const w = world(on, { remoteControl: 'false', failConfig: true })
  const pane = await opened($)
  const remote = async () => (await rowText(pane, 'account'))[0]!.split('   ')[2]
  expect(await remote()).toBeUndefined()
  w.failConfig = false
  await pane.press({ key: 'pane-refresh' })
  expect(await remote()).toBe('📡 remote off')
  w.failConfig = true
  await pane.press({ key: 'pane-refresh' })
  expect(await remote()).toBe('📡 remote off')
})

const loginOf = (emailAddress: string): File => ({ text: JSON.stringify({ oauthAccount: { emailAddress, planDisplayName: 'Claude Max' } }), mtimeMs: NOW })

for (const [when, isDoneFirst, limits, row] of [
  ['once its dialog is done', true, limitsOf(['five_hour', 3, 4 * HOUR]), expect.stringMatching(/ 3%/)],
  ['as its dialog opens', false, [], 'no usage limits on this account'],
] as [string, boolean, World['limits'], unknown][]) {
  test(`Account: after /login, which comes back ${when}, the card is the second account's, with none of the first one's limits (plan 2026-12-22-2352-removing-pressing-showing, D4, G3.12)`, async ($, on) => {
    const signsIn = () => (w.files[ACCOUNT_FILE] = loginOf('second@example.com'))
    on('command.run', { command: 'login' }, () => {
      if (isDoneFirst) signsIn()
      return { text: 'Login successful' }
    })
    const w = world(on, { files: { [D1]: PLAN_TEXT, [ACCOUNT_FILE]: loginOf('first@example.com') }, limits: limitsOf(['five_hour', 97, HOUR]) })
    const pane = await opened($)
    const shown = async () => [await label(pane, 'account-title'), await headline(pane, 'account'), (await rowText(pane, 'account')).slice(1).join(' ')]
    const first = ['▾ first@example.com', '▲ 5h 97% · Max', expect.stringMatching(/ 97%/)]
    expect(await shown()).toEqual(first)
    await $.command.run({ command: 'login', args: '' } as any)
    await w.clock.advance(0)
    expect(await shown()).toEqual(isDoneFirst ? ['▾ second@example.com', 'Max', 'limits after the first reply'] : first)
    signsIn()
    w.limits = limits
    await turnEnd($, TURN)
    expect(await shown()).toEqual(['▾ second@example.com', 'Max', row])
    // Read for that one command, and not at every turn's end from then on.
    const reads = () => w.calls.filter(call => /\.claude\.json$/.test(call)).length
    const before = reads()
    await turnEnd($, TURN)
    expect(reads()).toBe(before)
  })
}

test('Account: another theme or Remote Control turned on in /config shows at once (D4, G3.12)', async ($, on) => {
  on('command.run', { command: 'config' }, () => {
    w.remoteControl = 'true'
    return { text: '' }
  })
  const w = world(on, { remoteControl: 'false' })
  const pane = await opened($)
  await $.command.run({ command: 'config', args: '' } as any)
  await w.clock.advance(0)
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ high   📡 remote on')
})

test('Account: a file that was half written as the pane opened, or at a Refresh, is read again within a minute (D4, G3.20)', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [ACCOUNT_FILE]: '{"oauthAcc' } })
  const pane = await opened($)
  expect(await label(pane, 'account-title')).toBe('▾ Account')
  w.files[ACCOUNT_FILE] = loginOf('first@example.com')
  await w.clock.advance(MINUTE)
  expect(await label(pane, 'account-title')).toBe('▾ first@example.com')
  w.files[ACCOUNT_FILE] = { text: '{"oauthAcc', mtimeMs: NOW }
  await pane.press({ key: 'pane-refresh' })
  expect(await headline(pane, 'account')).toMatch(/^stale · /)
  w.files[ACCOUNT_FILE] = loginOf('second@example.com')
  await w.clock.advance(MINUTE)
  expect([await label(pane, 'account-title'), await headline(pane, 'account')]).toEqual(['▾ second@example.com', 'Max'])
})

test('Account: the limits read "after the first reply" until a turn ends, then "no usage limits"', async ($, on) => {
  world(on, { limits: [] })
  const pane = await opened($)
  expect((await rowText(pane, 'account')).at(-1)).toBe('limits after the first reply')
  await turnEnd($, TURN)
  expect((await rowText(pane, 'account')).at(-1)).toBe('no usage limits on this account')
})

test('Account: an interrupted or failed turn is not a reply', async ($, on) => {
  world(on, { limits: [] })
  const pane = await opened($)
  await turnEnd($, { ...TURN, isAborted: true, reason: 'aborted' })
  expect((await rowText(pane, 'account')).at(-1)).toBe('limits after the first reply')
  await turnEnd($, { ...TURN, reason: 'error' })
  expect((await rowText(pane, 'account')).at(-1)).toBe('limits after the first reply')
  await turnEnd($, TURN)
  expect((await rowText(pane, 'account')).at(-1)).toBe('no usage limits on this account')
})

test('Account: Refresh takes a model chosen since, and keeps the last step\'s effort while the model holds', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await stepTurn($, { ...STEP, model: 'claude-opus-5-5', effort: 'max' })
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[0]).toBe('Opus 5.5   ⚡ max   📡 remote on')
  // The session spells the same model with its window: nothing changed.
  expect(w.toasts.at(-1)).toBe('Reread: no change')
  w.model = 'claude-sonnet-5-5'
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'account'))[0]).toBe('Sonnet 5.5   ⚡ high   📡 remote on')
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
  expect(await headline(pane, 'account')).toBe('stale · Max')
  expect(await rowText(pane, 'account')).toEqual(account)
  expect(await headline(pane, 'context')).toBe('stale · 380k of 500k')
  expect(await rowText(pane, 'context')).toEqual(context)
  expect(await headline(pane, 'plans')).toBe('stale · 2 of 4')
  // The last reading is no text to send: the note has no Resume meanwhile.
  expect(await buttonsOf(pane)).toEqual(['Auto run'])
  expect((await rowText(pane, 'plans')).map(row => row.trim())).toEqual(plans.map(row => row.trim()))
  w.failRead.clear()
  w.failUsage = false
  await pane.press({ key: 'pane-refresh' })
  expect(await headline(pane, 'account')).toBe('Max')
  expect(await headline(pane, 'context')).toBe('380k of 500k')
  expect(await headline(pane, 'plans')).toBe('2 of 4')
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
  expect((await rowText(pane, 'repo'))[0]).toMatch(/^🌿 moved  /)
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
  expect(await place(pane)).toBe('')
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

test('a value of the host that one card cannot take leaves the other cards, their buttons and the settings (plan 2026-12-22-2352-removing-pressing-showing, D7, G3.37)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const cards = async () => [await headline(pane, 'account'), (await rowText(pane, 'plans')).length, await buttonsOf(pane)]
  const [, rows, buttons] = await cards()
  w.limits = [{ percentUsed: 12 } as any]
  await turnEnd($, TURN)
  expect(await cards()).toEqual(['could not be drawn', rows, buttons])
  w.limits = []
  await turnEnd($, TURN)
  expect(await cards()).toEqual(['Max', rows, buttons])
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
  expect(w.calls.filter(call => call.startsWith('write '))).toEqual(KEEPS_FETCH)
  expect(count(/^process (?!git branch --list )/)).toBe(0)
})

test('UX-9: the time to a reset is redrawn each minute', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  expect(await rowText(pane, 'account')).toContain('    2h45m left  on pace')
  await w.clock.advance(60_000)
  expect(await rowText(pane, 'account')).toContain('    2h44m left  on pace')
})

test('Account: a session that stands idle while its five hours end no longer says that they are used up (plan 2026-12-22-2352-removing-pressing-showing, D7, G3.08)', async ($, on) => {
  const w = world(on, { limits: limitsOf(['five_hour', 95, MINUTE], ['seven_day', 41, 96 * HOUR]) })
  const pane = await opened($)
  expect(await headline(pane, 'account')).toBe('▲ 5h 95% · Max')
  await w.clock.advance(MINUTE)
  expect(await headline(pane, 'account')).toBe('Max')
  expect((await rowText(pane, 'account'))[1]).toBe('5h  has reset since the last reply')
  // The next reply names the new window.
  w.limits = limitsOf(['five_hour', 2, 5 * HOUR], ['seven_day', 41, 96 * HOUR])
  await turnEnd($, TURN)
  expect((await rowText(pane, 'account'))[1]).toMatch(/^5h {2}▰▱+ +2%$/)
})

test('UX-9: a change shows within a second, and the context is read at a turn end', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('### Phase 3: Streaming writer', '### Phase 3: Streaming writer (done)'), mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('3 of 4')
  w.tokens = 420_000
  await turnEnd($, TURN)
  expect(await headline(pane, 'context')).toBe('420k of 500k')
})

test('UX-9: while the pane is closed only a start reads the folders, once, for what waits there (B3.58), and a main-loop step the context alone, and at a turn\'s first one whether auto-compaction is on', async ($, on) => {
  const w = world(on)
  setOptions(w, { openAtStart: 'never' })
  await sessionStart($, START)
  await w.clock.advance(6000)
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  await stepTurn($, STEP)
  await stepTurn($, { ...STEP, index: 1 })
  await turnEnd($, TURN)
  expect(w.calls.filter(call => /^(list|read|exists) |^usage|^vcs\.|^session\.repo/.test(call))).toEqual([
    'exists /repo/.git',
    ...['list /repo/docs/dforge/work', 'list /repo/docs/dforge/plans', `read /repo/${D1}`],
    ...['usage', 'usage breakdown', 'usage'],
  ])
})

test('UX-9: a pane that waited and is then placed reads everything', async ($, on) => {
  const w = world(on, { isPlaced: false })
  await sessionStart($, START)
  expect(w.calls.filter(call => /^(list|read) |^usage|^vcs\./.test(call))).toEqual([])
  w.isPlaced = true
  await w.clock.advance(1000)
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  expect(await headline(pane, 'context')).toBe('380k of 500k')
  expect(await headline(pane, 'repo')).toBe('● dirty')
  expect(await headline(pane, 'account')).toBe('Max')
})

test('UX-9: a session switch rereads everything, the account included', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('Export orders to CSV', 'Export orders to TSV'), mtimeMs: NOW - 60_000 }
  w.files[ACCOUNT_FILE] = { text: JSON.stringify({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Pro' } }), mtimeMs: NOW }
  w.sessionId = 's2'
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to TSV')
  expect(await headline(pane, 'account')).toBe('Pro')
})

test('the repository is read one call at a time; git only `branch --list`', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  await w.clock.advance(5000)
  await turnEnd($, TURN)
  const vcs = w.calls.filter(call => /^vcs\./.test(call))
  for (let i = 0; i < vcs.length; i += 2) expect([vcs[i], vcs[i + 1]]).toEqual(['vcs.detect', 'vcs.status'])
  const ran = w.calls.filter(call => call.startsWith('process '))
  expect(ran.length).toBeGreaterThan(0)
  for (const call of ran) expect(call).toBe('process git branch --list feat/export-csv --format=%(upstream:short)%09%(upstream:track,nobracket)')
})

// ---- UX-1 to UX-4: the command, collapsing, the switcher, Refresh ----

test('UX-1: the command opens with focus, closes, answers its usage, and says when it waits', async ($, on) => {
  const w = world(on)
  setOptions(w, { openAtStart: 'never' })
  await sessionStart($, START)
  expect((await $.command.run(run('nonsense'))).text).toBe('Usage: /dforge:cockpit [settings | run [<plan>] | stop | resume | handoff | deferred]')
  expect((await $.command.run(run())).text).toBe('Cockpit opened.')
  expect(w.calls).toContain('open dforge-cockpit focus')
  expect((await $.command.run(run())).text).toBe('Cockpit closed.')
  w.isPlaced = false
  expect((await $.command.run(run())).text).toBe('Cockpit waiting: the terminal is too narrow')
})

test('UX-1: /cockpit is the short form of the command, which the engine runs in the middle of a turn: it takes the same words, says at once what is to be read, and leaves the turn alone', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const words = '[settings | run [<plan>] | stop | resume | handoff | deferred]'
  expect(w.commands).toEqual({ cockpit: { name: 'cockpit', description: expect.any(String), argumentHint: words, immediate: true } })
  await says($, w, 'busy')
  await mainStep($)
  const read = { nonsense: `Usage: /cockpit ${words}`, resume: 'Not resumed: this session is still working.', handoff: 'Not handed off: this session is still working.' }
  const seen = { settings: 'Cockpit opened.', deferred: 'Cockpit opened.', run: 'Cockpit opened.', '': 'Cockpit closed.' }
  for (const [args, said] of Object.entries({ ...read, ...seen })) expect([args, await answered($, args, true)]).toEqual([args, said])
  expect(w.logs).toEqual(Object.values(read))
  await turnEnd($, TURN)
  await says($, w, 'idle')
  await w.clock.advance(5 * SETTLE)
  expect([w.clearCalls, w.prompts, w.killed, record(w)]).toEqual([0, [], [], null])
})

test("UX-1: a /cockpit of another's stays theirs, also one that came since the last start: nothing is said of it, and the long form works", async ($, on) => {
  on('command.run', { command: 'cockpit' }, () => ({ text: 'theirs' }))
  const w = await runSession($, on, { takenNames: ['cockpit'] })
  expect([await answered($, 'stop', true), await answered($, '')]).toEqual(['theirs', 'Cockpit opened.'])
  w.takenNames = []
  await sessionStart($, START)
  expect(await answered($, 'nonsense', true)).toStartWith('Usage: ')
  w.takenNames = ['cockpit']
  await sessionStart($, START)
  expect([await answered($, 'stop', true), w.logs, w.toasts]).toEqual(['theirs', [], []])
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
  setOptions(w, { openAtStart: 'never' })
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
  expect(optionsSet(w).collapsed).toEqual(['plans'])
  expect(await label(pane, 'plans-title')).toBe('▸ Plans')
  await pane.press({ key: 'plans-title' })
  expect((await rowsOf(pane, 'plans')).length).toBeGreaterThan(5)
  expect(optionsSet(w).collapsed).toEqual([])
})

test('UX-3: the plans step in order, the shown one is held by path, and a removed one falls back', async ($, on) => {
  const w = world(on, { files: { [`${FOLDER}/a.md`]: { text: OTHER('Plan A'), mtimeMs: NOW - 1000 }, [`${FOLDER}/b.md`]: { text: OTHER('Plan B'), mtimeMs: NOW - 2000 } } })
  const pane = await opened($)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan A')
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan B')
  expect(pickedOf(w)).toEqual({ '/repo': `${FOLDER}/b.md` })
  w.files[`/repo/${FOLDER}/b.md`] = { text: OTHER('Plan B'), mtimeMs: NOW + 500 }
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan B')
  expect(await place(pane)).toBe('1 of 2')
  delete w.files[`/repo/${FOLDER}/b.md`]
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans'))[0]).toBe('Plan A')
  expect(await place(pane)).toBe('')
})

test("the header's arrows step one plan on and one plan back, round both ends, and from the Deferred list to the plan on show", async ($, on) => {
  const titled = (name: string, age: number) => ({ text: OTHER(`Plan ${name}`), mtimeMs: NOW - age * 1000 })
  world(on, { files: { [`${FOLDER}/a.md`]: titled('A', 1), [`${FOLDER}/b.md`]: titled('B', 2), [`${FOLDER}/c.md`]: titled('C', 3) } })
  const pane = await opened($)
  const after = async (key: string) => {
    await pane.press({ key })
    return `${await place(pane)}: ${(await rowText(pane, 'plans'))[0]}`
  }
  expect([await after('plan-next'), await after('plan-previous'), await after('plan-previous'), await after('plan-next')]).toEqual(['2 of 3: Plan B', '1 of 3: Plan A', '3 of 3: Plan C', '1 of 3: Plan A'])
  await answered($, 'deferred')
  expect(await place(pane)).toBe('3 plans')
  expect(await after('plan-next')).toBe('1 of 3: Plan A')
})

test('a closed plan, by its line or by a clean report, is neither shown nor counted, and there is no way to one', async ($, on) => {
  const w = world(on, {
    files: {
      [`${FOLDER}/a.md`]: { text: OTHER('Plan A'), mtimeMs: NOW - 1000 },
      [`${FOLDER}/b.md`]: { text: OTHER('Plan B'), mtimeMs: NOW - 2000 },
      ...closedPlans('2026-12-01', '2026-12-03'),
      [`${FOLDER}/r.md`]: { text: OTHER('Reported'), mtimeMs: NOW },
      [`${FOLDER}/r.verify.md`]: { text: FINISHED_REPORT, mtimeMs: NOW },
    },
  })
  const pane = await opened($)
  const seen: (string | undefined)[] = []
  for (let i = 0; i < 3; i += 1) {
    seen.push(`${await place(pane)}: ${await shownTitle(pane)}`)
    await pane.press({ key: 'plan-next' })
  }
  expect(seen).toEqual(['1 of 2: Plan A', '2 of 2: Plan B', '1 of 2: Plan A'])
  expect(JSON.stringify(await pane.drawn())).not.toMatch(/closed|open plan/i)
  delete w.files[`/repo/${FOLDER}/a.md`]
  delete w.files[`/repo/${FOLDER}/b.md`]
  await w.clock.advance(1000)
  expect([await place(pane), await rowText(pane, 'plans'), await headline(pane, 'plans')]).toEqual(['', ['Say what you want to build.'], 'none'])
  // One opened again comes back by itself.
  w.files[`/repo/${FOLDER}/closed-1.md`] = { text: OTHER('Closed 1'), mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect([await place(pane), await shownTitle(pane)]).toEqual(['', 'Closed 1'])
})

test("the header names the plugin's version, at both widths, and leaves it out when the manifest cannot be read", async ($, on) => {
  const w = world(on)
  let pane = await opened($)
  const name = async () => /^ dforge ( v\S+)?/.exec(await headerText(pane))?.[0]
  expect(await name()).toBe(' dforge  v6.17.0')
  await pane.unmount()
  pane = await $.ui.mount({ ...PANE(40), surface: 'terminal' })
  expect(await name()).toBe(' dforge  v6.17.0')
  // After an update and a reload, the new one.
  w.manifest = JSON.stringify({ version: '6.18.0' })
  await pane.press({ key: 'pane-refresh' })
  expect(await name()).toBe(' dforge  v6.18.0')
  for (const broken of [null, 'not JSON', '{}', '{"version":7}']) {
    w.manifest = broken
    await pane.press({ key: 'pane-refresh' })
    expect(await name()).toBe(' dforge ')
  }
})

test('UX-4: when the shown plan is closed the next open one takes its place', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  setPicked(w, { '/repo': D1 })
  const pane = await opened($)
  expect(await shownTitle(pane)).toBe('Export orders to CSV')
  w.files[`/repo/${D1}`] = { text: CLOSED(PLAN_TEXT, '2026-12-15 — given up'), mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect([await place(pane), await shownTitle(pane)]).toEqual(['', 'Other plan'])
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
  await pane.press({ key: 'settings-back' })
  expect(await headline(pane, 'plans')).toBe('2 of 4')
})

test('UX-5: a card toggle hides the card at once, and the last one stays', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'card-plans' })
  expect(optionsSet(w).hidden).toEqual(['plans'])
  expect(await label(pane, 'card-plans')).toBe('· Plans')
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
  expect(await label(pane, 'option-limits')).toBe('· shown in Account')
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
  expect((await pane.find({ key: 'budget-value' }))?.text.trim()).toBe('45%')
  expect((await pane.find({ key: 'budget-tokens' }))?.text.trim()).toBe('450k of 1M')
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
  expect((await pane.find({ key: 'budget-tokens' }))?.text.trim()).toBe('150k of 200k · compaction 80% · held at 75%')
})

test('UX-8: Reset options asks first; Keep them changes nothing, Reset restores every option and drops the old keys', async ($, on) => {
  const w = world(on)
  setOptions(w, { hidden: ['repo'], limits: false, openAtStart: 'with-plan', collapsed: ['plans'], budget: 30, cards: ['plan'], folders: { '/repo': 'x' } })
  const pane = await opened($)
  await $.command.run(run('settings'))
  await pane.press({ key: 'options-reset' })
  expect((await pane.find({ key: 'reset-keep' }))?.props.hotkey).toBe('k')
  await pane.press({ key: 'reset-keep' })
  expect((await pane.find({ key: 'settings-title' }))?.text).toBe(' dforge · settings ')
  expect(optionsSet(w).budget).toBe(30)
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  expect(optionsSet(w)).toEqual({ reset: true })
  expect((await pane.find({ key: 'budget-value' }))?.text.trim()).toBe('50%')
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
  await pane.press({ key: 'option-fetch' })
  expect(optionsSet(w).fetch).toBe(true)
  w.sessionId = 's2'
  await sessionStart($, START)
  await pane.unmount()
  const again = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  expect(await again.find({ key: 'repo' })).toBeUndefined()
  await again.press({ key: 'pane-settings' })
  expect(await label(again, 'option-fetch')).toBe('✓ every 15 min')
  await again.press({ key: 'settings-back' })
  expect(await headline(again, 'context')).toBe('380k of 450k')
})

test('tokens: every request counts, a subagent\'s too, cached input apart, and the counts last with the transcript', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const counted = async () => [(await rowText(pane, 'context')).slice(1), w.tokenSets.at(-1)?.value]
  expect(await counted()).toEqual([[], undefined])
  w.usage = { input_tokens: 100, cache_read_input_tokens: 6000, cache_creation_input_tokens: 1900, output_tokens: 250 }
  await mainStep($)
  expect(await counted()).toEqual([['🔥 75% cache hit'], { input: 8000, cached: 6000, output: 250 }])
  w.usage = { ...w.usage, cache_read_input_tokens: 7500, cache_creation_input_tokens: 400 }
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  await Promise.all([stepTurn($, { ...STEP, agentId: 'agent-2' }), stepTurn($, { ...STEP, agentId: 'agent-3' })])
  const inAll = [['🔥 89% cache hit'], { input: 32_000, cached: 28_500, output: 1000 }]
  expect(await counted()).toEqual(inAll)
  w.usage = null
  await mainStep($)
  expect(await counted()).toEqual(inAll)
  expect(w.tokenSets.length).toBeGreaterThanOrEqual(4)
  for (const one of w.tokenSets) expect(one.lasts).toBe('transcript')
})

/** The agents by their type as they are counted: how often each was called, and its tokens. */
const typesIn = (w: World) => w.agentSets.at(-1)?.value.types.map((one: any) => [one.type, one.count, one.input, one.output])

test('agents: none is drawn before one starts, a refused one is none, and the count lasts with the transcript', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await spawns($, w, 'refused', 'No')
  // The engine's own fork: its tokens count once an agent brings the card.
  await uses($, w, 'fork', 1000, 10)
  expect(await pane.find({ key: 'agents' })).toBeUndefined()
  await spawns($, w, 'a', 'Look')
  await uses($, w, 'a', 5000, 50)
  expect([await headline(pane, 'agents'), (await rowText(pane, 'agents')).map(one => one.replace(/[ █]+/g, ' ').trim())]).toEqual(['1 running · 1 call', ['● Look 0s', '', '■ Explore 1']])
  expect(typesIn(w)).toEqual([['other', 0, 1000, 10], ['Explore', 1, 5000, 50]])
  for (const one of w.agentSets) expect(one.lasts).toBe('transcript')
})

test('agents: the age of one that runs goes on every five seconds, and nothing is drawn anew while none does (plan 2026-12-23-0010-cockpit-layout, D2, G3.30)', async ($, on) => {
  const w = world(on)
  let beats = 0
  on('state.set', { plugin: 'dforge', key: 'beat' }, (_: unknown, e: any, next: any) => {
    beats += 1
    return next(e)
  })
  let looks = 0
  on('state.get', { plugin: 'dforge', key: 'beat' }, (_: unknown, e: any, next: any) => {
    looks += 1
    return next(e)
  })
  const pane = await opened($)
  await w.clock.advance(2000)
  const drawn = looks
  await w.clock.advance(13_000)
  expect([beats, looks - drawn]).toEqual([0, 0])
  await spawns($, w, 'a', 'Look')
  const age = async () => /\S+$/.exec((await rowText(pane, 'agents'))[0]!)?.[0]
  const seen = [await age()]
  // In steps that the poll of each second does not rest in.
  for (const ms of [12_000, 16_000, 16_000, 16_000]) {
    await w.clock.advance(ms)
    seen.push(await age())
  }
  // An age is told to the nearest five seconds: it is another every five.
  expect([seen, beats]).toEqual([['0s', '10s', '30s', '45s', '1m00s'], 12])
  await ends($, w, 'a')
  await w.clock.advance(15_000)
  expect(beats).toBe(12)
  // The same of a command in the background.
  await leaves($, w, [background('b1', 'npm test')])
  await w.clock.advance(11_000)
  expect([await rowText(pane, 'shells'), beats > 12]).toEqual([[expect.stringMatching(/^● npm test +10s$/)], true])
  await taskEnds($, 'b1')
  await w.clock.advance(1000)
  const last = beats
  await w.clock.advance(15_000)
  expect(beats).toBe(last)
})

test("agents: one that ended unheard leaves at the next tick, and one woken with no spawn counts by its type", async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await spawns($, w, 'a', 'Look')
  await w.clock.advance(5000)
  expect(await headline(pane, 'agents')).toBe('1 running · 1 call')
  w.agents = [{ ...w.agents[0]!, status: 'killed' }]
  await w.clock.advance(1000)
  expect(await headline(pane, 'agents')).toBe('1 call')
  // With none running the engine is not asked.
  const asked = w.listed
  await w.clock.advance(5000)
  expect(w.listed).toBe(asked)
  w.agents = [{ ...w.agents[0]!, status: 'running' }]
  await uses($, w, 'a', 5000, 50)
  expect([await headline(pane, 'agents'), (await rowText(pane, 'agents')).at(-1), typesIn(w)]).toEqual(['1 running · 1 call', '■ Explore 1', [['Explore', 1, 5000, 50]]])
  // A request that ends after its agent did is still of its type, and starts nothing.
  await ends($, w, 'a')
  await uses($, w, 'a', 1000, 10)
  expect([await headline(pane, 'agents'), (await rowText(pane, 'agents')).at(-1), typesIn(w)]).toEqual(['1 call', '■ Explore 1', [['Explore', 1, 6000, 60]]])
})

test("agents: a resumed one runs again and is one agent, and a workflow's is counted and not drawn", async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await spawns($, w, 'a', 'Look')
  await ends($, w, 'a')
  await spawns($, w, 'a', 'Look', 'Explore', { resume: { agentId: 'a' } })
  expect(await headline(pane, 'agents')).toBe('1 running · 1 call')
  await ends($, w, 'a')
  await spawns($, w, 'w', 'tiny', 'workflow-subagent', { workflow: { runId: 'wf_1', agentIndex: 1 } })
  w.agents = []
  await w.clock.advance(2000)
  expect(await headline(pane, 'agents')).toBe('2 calls')
})

test('no cap: a run past the cap its record keeps relays on, and leaves no prompt row (D4)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE })
  setRuns(w, { '/repo': { ...record(w), cap: 1 } })
  await shellWrites($, w)
  await turn($, w, `Handoff ready: ${NOTE}`)
  expect([record(w).state, record(w).kind, record(w).sessions.length, w.clears, w.said()]).toEqual(['running', undefined, 2, 2, []])
  expect(prompts(w).at(-1)).toBe(NEXT_PROMPT)
})

test('progress: across sessions, through real relays: the counts kept across clears, a mark taken back counted once (D5)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, record(w).phasesDone, record(w).still, w.clears]).toEqual(['running', 2, undefined, 2])
  // A commit and no phase: the session may pass once.
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, record(w).still, w.clears]).toEqual(['running', 1, 3])
  // A done mark taken back: no phase above the record's, which keeps its count; the second in a row stops.
  await turn($, w, READY, 'answer', () => builds(w, UNMARKED))
  const head = (w.detect as any).revision
  expect([record(w).state, record(w).kind, record(w).why, record(w).phasesDone, record(w).head, w.clears]).toEqual(['stopped', 'progress', 'still', 2, head, 3])
  expect(w.line).toBe('dforge auto run stopped: two sessions in a row finished no phase · go on with /dforge:cockpit run')
  // The owner's Go on starts the count again, from the stop's head.
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  // Its note has no head to judge it clean by: the prompt goes on with the reconcile line (D3).
  expect([record(w).state, record(w).still, record(w).why, record(w).head, prompts(w).at(-1)!.split('\n')[0]]).toEqual(['running', undefined, undefined, head, NEXT_START])
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, record(w).still]).toEqual(['running', 1])
})

test('the planning skill is told of the cockpit in the terminal, every dforge skill of the unanswered question where a person is, and no other skill', async ($, on) => {
  const w = world(on)
  const body = { skill: 'dforge:planning', text: 'Plan.', frontmatter: {}, source: 'plugin', pluginName: 'dforge' }
  await sessionStart($, { ...START, surface: 'desktop' })
  expect((await $.skill.prompt(body as any)).text).toBe(`Plan.\n\n${AWAY_LINE}`)
  await sessionStart($, { ...START, surface: null, isInteractive: false } as any)
  expect((await $.skill.prompt(body as any)).text).toBe('Plan.')
  await sessionStart($, START)
  expect((await $.skill.prompt(body as any)).text).toBe(`Plan.\n\n${PLANNING_LINE}\n\n${AWAY_LINE}`)
  for (const skill of ['dforge:ui', 'dforge:handoff', 'brainstorming']) expect((await $.skill.prompt({ ...body, skill } as any)).text).toBe(`Plan.\n\n${AWAY_LINE}`)
  expect((await $.skill.prompt({ ...body, pluginName: 'other' } as any)).text).toBe('Plan.')
  expect(w.clears).toBe(0)
})

test('D5: a plan with a phase marked building gets no first run, from the pane, the command or the question, whoever marked it', async ($, on) => {
  const why = 'Phase 3 is half built: finish it, or say Continue 2026-12-10-export-csv.'
  const w = await runSession($, on, { files: { [D1]: HALF_BUILT } })
  expect(await answered($, 'run')).toBe(why)
  expect(isSentBack(await picks($, w, 'Auto run'), `Auto run cannot start: ${why}`)).toBe(true)
  await turn($, w, 'Asked again.')
  expect([w.toasts, w.clears, record(w)]).toEqual([[], 0, null])
  // An attended session may take it up.
  await picks($, w, 'New session', {}, 'Build', QUESTION, ['This session', 'New session'])
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, prompts(w)]).toEqual([1, [`Build ${D1} (dforge:using-dforge).`]])
})

test('UX-5: the words of a half-built plan go once its file changes, and Auto run comes back when nothing is marked', async ($, on) => {
  const w = world(on, { files: { [D1]: HALF_BUILT }, startedAt: NOW })
  w.engine = $
  await sessionStart($, START)
  const pane = await paneOf($)
  const left = async () => (await rowText(pane, 'plans')).some(row => row.includes('left half built'))
  const offers = async () => (await itemRowsOf(pane, 'plans-row-')).flat().some(one => !Array.isArray(one) && one.button === 'Auto run')
  expect([await left(), await offers()]).toEqual([true, false])
  // A run on record says what it is doing, or why it stopped.
  setRuns(w, { '/repo': { ...RUN, owner: 'else', state: 'stopped', kind: 'closed' } })
  await w.clock.advance(1000)
  expect(await left()).toBe(false)
  setRuns(w, {})
  await w.clock.advance(1000)
  expect(await left()).toBe(true)
  w.files[`/repo/${D1}`] = { text: `${HALF_BUILT}- 2026-12-15: taken up\n`, mtimeMs: NOW + 1 }
  await w.clock.advance(1000)
  expect([await left(), await offers()]).toEqual([false, false])
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT, mtimeMs: NOW + 2 }
  await w.clock.advance(1000)
  expect([await left(), await offers()]).toEqual([false, true])
})

test('a finished run leaves no line under the prompt once its plan is closed, for there is no Dismiss', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Verified.', 'answer', () => {
    w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW + 99_999 }
  })
  expect([record(w).state, w.line]).toEqual(['finished', 'dforge auto run finished'])
  w.files[`/repo/${D1}`] = { text: CLOSED(PLAN_TEXT, '2026-12-15 — accepted'), mtimeMs: NOW + 99_999 }
  await w.clock.advance(60_000)
  expect(w.line).toBeUndefined()
})

test('the record of a run that finished with its report goes by itself, and nobody is told a second time that it is over (plan 2026-12-23-0010-cockpit-layout, RM-22)', async ($, on) => {
  const w = await started($, on)
  await answered($, '')
  await turn($, w, 'Verified.', 'answer', () => put(w, REPORT, FINISHED_REPORT, NOW + 1000))
  await w.clock.advance(60_000)
  expect([record(w), w.notices, w.logs]).toEqual([null, ['dforge auto run finished'], []])
})

test('a run that finishes on a clean report says so once and leaves no line', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Verified.', 'answer', () => {
    w.files[`/repo/${REPORT}`] = { text: FINISHED_REPORT, mtimeMs: NOW + 99_999 }
  })
  expect([record(w).state, w.line, w.notices]).toEqual(['finished', undefined, ['dforge auto run finished']])
})

test("a session that stops lists its untracked folder by its files, so that the owner's later one in it is theirs", async ($, on) => {
  const w = await started($, on, { untracked: ['web/app.ts'] })
  await turn($, w, 'Auto run stopped: Needs the key.', 'answer', () => {
    w.status = { changes: [{ path: 'web/', state: 'untracked' }], unpublished: 0 }
  })
  expect(record(w).leftFiles).toEqual(['web/app.ts'])
  w.untracked = ['web/app.ts', 'web/mine.ts']
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(record(w).ownerFiles).toEqual(['web/mine.ts'])
})

test('no cap: a run an older dforge stopped at its cap goes on in a fresh session, the question saying there is none (D4)', async ($, on) => {
  const w = await started($, on)
  // As growth's record stands: stopped at its cap, its note written at the head, its list kept: a clean stop (D3).
  builds(w)
  w.detect = detect({ revision: HEX })
  w.files[`/repo/${NOTE}`] = { text: WHERE_NOTE, mtimeMs: NOW + 40 * 86_400_000 }
  setRuns(w, { '/repo': { ...record(w), state: 'stopped', kind: 'cap', cap: 1, planned: 2, leftFiles: [] } })
  const pane = await asked($, w)
  expect((await askText(pane)).join(' ')).toContain('This dforge has no session cap: the run goes on to its report.')
  expect(await pane.find({ key: 'run-here' })).toBe(undefined)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([prompts(w).at(-1), record(w).cap, record(w).state]).toEqual([NEXT_PROMPT, 4, 'running'])
})

test('stop: a run of another session is stopped from here, and dismissing it forgets it', async ($, on) => {
  const w = await runSession($, on)
  setRuns(w, { '/repo': { plan: D1, owner: 'else', stampedAt: NOW, state: 'running', planned: 3, cap: 6, sessions: [{ id: 'else' }], phasesDone: 0, head: 'aaa', ownerFiles: [], retries: 0, nudged: false } })
  expect(await answered($, 'run')).toBe('A run is on in another session.')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'owner'])
  // Its session says nothing more: three minutes on, it is dead.
  await w.clock.advance(4 * MINUTE)
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
  expect([record(w), w.line]).toEqual([null, undefined])
})

for (const [key, what, over, files] of [
  ['R1', 'offered, half built', null, MIDWAY],
  ['R1b', 'offered on a fresh plan', null, { [D1]: UNMARKED }],
  ['R1c', 'offered with only Verify left', null, { [D1]: BUILT(PLAN_TEXT) }],
  ['R3', 'running', {}, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) }],
  ['R3b', 'running, the worst case', { planned: 12, cap: 15, sessions: Array.from({ length: 14 }, (_, i) => ({ id: `s${i}` })) }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 11) }],
  ['R4', 'waiting on the owner', { state: 'waiting', waitingFor: 'permission prompt' }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) }],
  ['R5', 'stopped by the session', { state: 'stopped', kind: 'session', reason: 'Phase 3 needs the staging S3 key, which is not in this checkout.' }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) }],
  ['R5a', 'stopped, the longest reason', { state: 'stopped', kind: 'session', reason: REASON }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 11) }],
  ['R5b', 'stopped at a usage limit', { state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000 }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) }],
  ['R5e', 'waiting for a usage limit to reset', { state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000, auto: true, waitsIn: 's1' }, { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) }],
  ['R6', 'finished, with choices', { state: 'finished', sessions: [{ id: 'a' }, { id: 'b' }, { id: 's1' }] }, { [D1]: withChoices(BUILT(PLAN_TEXT), 2), [REPORT]: FAILED_GATE }],
  ['R6b', 'finished, with many', { state: 'finished', sessions: Array.from({ length: 14 }, (_, i) => ({ id: `s${i}` })) }, { [D1]: withChoices(BUILT(PLAN_TEXT), 5), [REPORT]: FAILED_GATE }],
  ['R7', 'a run in another session', { owner: 'else' }, MIDWAY],
] as [string, string, Record<string, unknown> | null, Record<string, string>][]) {
  test(`${key}: ${what}`, async ($, on) => {
    await withRun($, on, over, { files })
    await expectState($, 'terminal', key)
  })
}

for (const [key, what, given, over] of [
  ['R2', 'a first start', {}, null],
  ['R2c', 'in a mode that asks, the checkout clean', { mode: 'default', status: CLEAN }, null],
  ['R2d', 'refused in plan mode', { mode: 'plan' }, null],
  ['R2f', 'Go on, the stopped session closed', {}, { state: 'stopped', kind: 'closed', owner: 'gone', leftFiles: [] }],
  ['R2g', 'Go on, at the session cap', {}, { state: 'stopped', kind: 'cap', sessions: Array.from({ length: 6 }, (_, i) => ({ id: `s${i}` })), leftFiles: [] }],
] as [string, string, Given, Record<string, unknown> | null][]) {
  test(`${key}: the question, ${what}`, async ($, on) => {
    const w = await withRun($, on, over, { files: { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 2) }, ...given })
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface: 'terminal' })
      await pane.press({ key: 'run-ask' })
      await w.clock.advance(0)
      await expectSettings(pane, 'terminal', key, columns, 'question')
      await pane.press({ key: 'run-back' })
      await pane.unmount()
    }
    expect([w.clears, w.prompts]).toEqual([0, []])
  })
}

test('UX-8: the row is on the run\'s own plan, and no other plan offers a run until it is over', async ($, on) => {
  const files = { ...MIDWAY, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }
  const w = await withRun($, on, {}, { files })
  const pane = await paneOf($)
  const buttons = async () => (await itemRowsOf(pane, 'plans-row-')).flat().flatMap(one => (Array.isArray(one) ? [] : [one.button]))
  expect(await buttons()).toEqual(['Stop'])
  await pane.press({ key: 'plan-next' })
  // The other plan's note is one press away.
  expect(await buttons()).toEqual(['Handoffs'])
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner' } })
  await w.clock.advance(1000)
  expect(await buttons()).toEqual(['Handoffs'])
  setRuns(w, { '/repo': { ...RUN, state: 'finished' } })
  await w.clock.advance(1000)
  expect(await buttons()).toEqual(['Auto run', 'Handoffs'])
})

test('UX-9: Dismiss forgets the run, and a button does only what it says when the run moved under it', async ($, on) => {
  const w = await withRun($, on, { state: 'stopped', kind: 'owner' })
  const pane = await paneOf($)
  // Another session went on with it since the row was drawn.
  setRuns(w, { '/repo': { ...RUN, owner: 'else' } })
  await pane.press({ key: 'run-dismiss' })
  expect(record(w)).toMatchObject({ owner: 'else', state: 'running' })
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner' } })
  await w.clock.advance(1000)
  await pane.press({ key: 'run-dismiss' })
  expect(record(w)).toBe(null)
  expect((await itemRowsOf(pane, 'plans-row-')).flat()).toContainEqual({ button: 'Auto run', runs: null })
})

test('the desktop offers no run, and shows a stopped one it cannot go on with', async ($, on) => {
  const w = world(on, { files: MIDWAY })
  const pane = await opened($, 'desktop')
  const buttons = async () => (await itemRowsOf(pane, 'plans-row-')).flat().flatMap(one => (Array.isArray(one) ? [] : [one.button]))
  expect(await buttons()).toEqual([])
  setRuns(w, { '/repo': { ...RUN, owner: 'else', state: 'stopped', kind: 'closed' } })
  await w.clock.advance(1000)
  expect(await buttons()).toEqual(['Dismiss'])
})

test("a run's hand-off past the budget: a session beside it is due its own, with no button", async ($, on) => {
  const w = await withRun($, on, null, { files: { [D1]: UNMARKED }, tokens: 560_000 })
  const pane = await paneOf($)
  const context = async () => [await handRow(pane), await handButtons(pane)]
  // This session is on no plan, whatever Plans shows: the figure is red, and Hand off stands under the bar. Beside a run of another session there is no button, and the words say it.
  expect(await context()).toEqual([[], ['Hand off']])
  setRuns(w, { '/repo': { ...RUN, owner: 'else' } })
  await w.clock.advance(1000)
  expect(await context()).toEqual([['▲ handoff due'], []])
})

for (const surface of SURFACES) {
  test(`P3, P3b on ${surface}: a plan built in a worktree, then the worktree gone, with no word in the plans folder`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT }, startedAt: NOW + 1_000_000 })
    makesWorktree(w, HALF_BUILT)
    await sessionStart($, { ...START, surface })
    await expectState($, surface, 'P3')
    losesWorktree(w)
    await w.clock.advance(1000)
    await expectState($, surface, 'P3b')
  })
}

test('UX-8: a plan built elsewhere, or with its worktree gone, is refused by the command and the question', async ($, on) => {
  const w = await runSession($, on)
  makesWorktree(w)
  for (const why of [START_THERE, GONE]) {
    expect(await answered($, 'run')).toBe(why)
    for (const label of ['Auto run', 'New session']) {
      expect(isSentBack(await picks($, w, label), `No session can build it here: ${why}`)).toBe(true)
      await turn($, w, 'Asked again.')
      expect([w.toasts, w.clears]).toEqual([[], 0])
    }
    losesWorktree(w)
  }
})

test('UX-8: a stopped run of this checkout whose plan moved to a worktree is not gone on with here', async ($, on) => {
  const w = await runSession($, on)
  setRuns(w, { '/repo': { ...RUN, owner: 'gone', state: 'stopped', kind: 'closed' } })
  const pane = await asked($, w)
  makesWorktree(w)
  expect(await answered($, 'run')).toBe(START_THERE)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.logs.at(-1), w.clears, record(w).state]).toEqual([`Auto run not started: ${START_THERE}`, 0, 'stopped'])
})

test('UX-2: a switch of branch shows within 5 seconds in an idle pane, and a plan with no Branch line asks for none', async ($, on) => {
  const w = world(on, { files: { [PIECE_PLAN]: STUDIO(ON(HERE, PLAN_TEXT)) }, status: CLEAN })
  const pane = await opened($)
  await w.clock.advance(70_000)
  w.detect = detect({ branch: 'main' })
  await w.clock.advance(5000)
  expect(await headline(pane, 'plans')).toBe('on another branch · approved 2026-12-17')
  put(w, PIECE_PLAN, STUDIO(PLAN_TEXT))
  await w.clock.advance(10_000)
  const before = w.calls.length
  await eachSecond(w, 20_000)
  const asked = w.calls.slice(before).filter(call => call === 'vcs.detect').length
  expect([await headline(pane, 'plans'), asked <= 1]).toEqual(['2 of 4', true])
})

test('D24: an idle minute lists two folders and the open pieces alone; the rest after a turn, on Refresh and when a folder comes or goes', async ($, on) => {
  const w = world(on, { files: manyPieces(), status: CLEAN })
  const pane = await opened($)
  expect(await place(pane)).toBe('1 of 3')
  await w.clock.advance(70_000)
  let from = w.calls.length
  await eachSecond(w, MINUTE)
  const idle = listsOf(w, from)
  expect([idle.length <= 60, idle.filter(one => /closed|idea/.test(one))]).toEqual([true, []])
  expect(w.calls.slice(from).filter(call => call.startsWith('read '))).toEqual([])

  // Reopened by hand, a closed piece shows after the next turn.
  const reopened = `${WORK}/2026-12-01-1010-closed/plan.md`
  put(w, reopened, OTHER('Reopened'))
  await w.clock.advance(10_000)
  expect(await place(pane)).toBe('1 of 3')
  await turnEnd($, TURN)
  await w.clock.advance(1000)
  expect(await place(pane)).toBe('1 of 4')
  from = w.calls.length
  await w.clock.advance(1000)
  expect(listsOf(w, from).length).toBe(6)

  put(w, `${WORK}/2026-12-01-2010-idea/plan.md`, OTHER('From an idea'))
  await pane.press({ key: 'pane-refresh' })
  expect(await place(pane)).toBe('1 of 5')

  put(w, `${WORK}/2026-12-01-2011-idea/plan.md`, OTHER('From another idea'))
  await w.clock.advance(1000)
  expect(await place(pane)).toBe('1 of 5')
  put(w, `${WORK}/2026-12-18-0900-new/plan.md`, OTHER('New'))
  await w.clock.advance(1000)
  expect(await place(pane)).toBe('1 of 7')
})

// D6: typing never stops a run.
test("UX-6: the owner's turns are never nudged: the run waits for them, past the backstop, until Go on sends the nudge", async ($, on) => {
  const w = await started($, on)
  await ownerTypes($, 'How far are you?')
  await turn($, w, 'Half way.')
  expect([record(w).state, record(w).waitingFor, w.prompts.length]).toEqual(['waiting', 'you', 1])
  await ownerTypes($, 'And the tests?')
  await turn($, w, 'They pass.')
  expect([record(w).state, record(w).waitingFor, w.prompts.length]).toEqual(['waiting', 'you', 1])
  await w.clock.advance(5 * 60_000)
  expect([record(w).state, record(w).waitingFor, w.prompts.length, w.notices]).toEqual(['waiting', 'you', 1, []])
  expect(w.line).toBe('dforge auto run waits: you are talking in its session · type go on, or press a in the cockpit')
  expect(await answered($, 'run')).toBe('The auto run goes on.')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).nudged, prompts(w).at(-1)]).toEqual(['running', true, NUDGE])
  // A turn of the run's own with neither line after the nudge stops it, as before.
  await turn($, w, 'Done.')
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'lines'])
})

test('report: one that cannot be read does not finish a run; one that can does', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Verified.', 'answer', () => put(w, REPORT, '# Verification: Export orders to CSV\n\nAll of it works.\n', NOW + 99_999))
  expect([record(w).state, record(w).nudged, prompts(w).at(-1)]).toEqual(['running', true, NUDGE])
  await turn($, w, 'Verified.', 'answer', () => put(w, REPORT, REPORT_TEXT, NOW + 199_999))
  expect(record(w).state).toBe('finished')
})

test("reader: a design's part is one by its Design line in any form: its Where has Background first", async ($, on) => {
  const w = await runSession($, on)
  put(w, D1, PLAN_TEXT.replace('**Approved:**', '**Design**: docs/dforge/work/2026-12-09-orders/design.md · part 1 of 2\n**Approved:**'))
  w.dialog = { questions: [WHERE_ASKED], answers: { [WHERE]: 'This checkout' } }
  await says($, w, 'busy')
  expect(isSentBack(await $.tool.call({ tool: 'AskUserQuestion', questions: [WHERE_ASKED] }), 'For a design\'s part "Background" comes first, the recommended one.')).toBe(true)
})

test('the handoff skill is told where this conversation\'s transcript is, with nobody at the prompt too', async ($, on) => {
  const w = world(on, { transcript: 'C:\\Users\\dev\\.claude\\projects\\x\\s1.jsonl' })
  const asks = async (skill: string) => (await $.skill.prompt({ skill, text: 'x', frontmatter: {}, source: 'plugin', pluginName: 'dforge' } as any)).text
  const line = "This conversation's transcript, for the note: C:/Users/dev/.claude/projects/x/s1.jsonl"
  await sessionStart($, { ...START, surface: null, isInteractive: false } as any)
  expect([await asks('dforge:handoff'), await asks('dforge:ui')]).toEqual([`x\n\n${line}`, 'x'])
  await sessionStart($, START)
  expect(await asks('handoff')).toBe(`x\n\n${line}\n\n${AWAY_LINE}`)
  w.transcript = ''
  expect(await asks('handoff')).toBe(`x\n\n${AWAY_LINE}`)
})
