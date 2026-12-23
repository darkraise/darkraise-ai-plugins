import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import {
  norm, NOW, FOLDER, PLAN_TEXT, D1, ACCOUNT_FILE, LIMITS, detect, status, DIRTY, CLEAN, world, TURN, STEP, stepTurn, turnEnd, run, PANE, SURFACES, WIDTHS,
  words, rowText, headline, label, opened, expectState, start, HOUR, limitsOf, KEPT_EFFORT, LONG_EMAIL, fetchFailsWith, HTTPS, SSH,
  BEHIND_MAIN, repoRows, untilFetched, HALF_HOUR, emptied, fetchesNoRefs, toggleFetch, DAY, LONG, ends, expectSettings, moved, readsOver, atMost,
  inSettings, past, CSV, mainStep, MINUTE, turn, changed, next, changes, starts, commits, setOptions, optionsSet, setRuns, setFetched, fetchedOf,
  IN_PIECE, DONE_PLAN, FROM_MAIN, FINISHED_REPORT, defers, put, pressKey, inWorktree, placedAt, WORKTREE, cardText, passes, expectCard, buttonsOf, itemRowsOf, SESSION_REPO, clearedTo,
} from './register.fixture'
import { mockOf } from './mock.fixture.mjs'
import type { KeptBranch } from './register.fixture'


for (const surface of SURFACES) {
  test(`D1A on ${surface}: before the first request, the effort the settings keep, the email as the title, remote off`, async ($, on) => {
    const w = world(on, { settings: KEPT_EFFORT(), remoteControl: 'false' })
    setOptions(w, { limits: false })
    await start($, surface)
    await expectState($, surface, 'D1A', cards => [cards[0]])
    w.remoteControl = 'true'
    await turnEnd($, TURN)
    const pane = await $.ui.mount({ ...PANE(), surface })
    await pane.press({ key: 'pane-settings' })
    await pane.press({ key: 'option-limits' })
    await pane.press({ key: 'settings-back' })
    await pane.press({ key: 'pane-refresh' })
    await pane.unmount()
    await expectState($, surface, 'D1A', cards => [cards[1]])
  })

  test(`D1B on ${surface}: no effort kept for the model, then the request's`, async ($, on) => {
    // Limits come with the first reply: none yet.
    const w = world(on, { settings: KEPT_EFFORT(), model: 'claude-haiku-5-5', limits: [], failConfig: true })
    await start($, surface)
    await expectState($, surface, 'D1B', cards => [cards[0]])
    w.failConfig = false
    await stepTurn($, { ...STEP, model: 'claude-haiku-5-5', effort: 'medium' })
    await expectState($, surface, 'D1B', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
  })

  test(`D1B on ${surface}: an effort kept as a number`, async ($, on) => {
    world(on, { settings: KEPT_EFFORT(42), limits: [] })
    await start($, surface)
    await expectState($, surface, 'D1B', cards => [cards[2]])
  })

  test(`D1C on ${surface}: ahead and behind, then the worst case`, async ($, on) => {
    const w = world(on)
    await start($, surface)
    await expectState($, surface, 'D1C', cards => [cards[0]])
    Object.assign(w, {
      detect: detect({ branch: 'feature/a-very-long-branch-name-for-the-importer-rework' }),
      status: status({ modified: 128, untracked: 4 }, 12),
      git: 'origin/feature/a-very-long-branch-name-for-the-importer-rework\tahead 12, behind 1043\n',
    })
    w.files['/repo/.git/FETCH_HEAD'] = { text: 'b\n', mtimeMs: NOW - 12 * 60_000 }
    await expectState($, surface, 'D1C', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
  })

  test(`D1D on ${surface}: no upstream, a gone one, never fetched`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: 'spike/csv-dates' }), status: status({}, 3), git: '\t\n', fetchedAt: NOW - DAY })
    await start($, surface)
    await expectState($, surface, 'D1D', cards => [cards[0]])
    Object.assign(w, { detect: detect({ branch: 'feat/old-export' }), status: CLEAN, git: 'origin/feat/old-export\tgone\n' })
    await expectState($, surface, 'D1D', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
  })

  test(`D1D on ${surface}: a clone never fetched`, async ($, on) => {
    world(on, { detect: detect({ branch: 'main' }), status: CLEAN, git: 'origin/main\tbehind 2\n', fetchedAt: null })
    await start($, surface)
    await expectState($, surface, 'D1D', cards => [cards[2]])
  })

  test(`D1E on ${surface}: a fetch that failed in another session or a terminal; git cannot run`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: 'main' }), status: CLEAN, git: 'origin/main\tbehind 2\n', fetchedAt: null })
    w.files['/repo/.git/FETCH_HEAD'] = { text: '', mtimeMs: NOW - 12 * 60_000 }
    await start($, surface)
    await expectState($, surface, 'D1E', cards => [cards[3]])
    w.git = null
    await expectState($, surface, 'D1E', cards => [cards[4]], pane => pane.press({ key: 'pane-refresh' }))
  })

  test(`D1G on ${surface}: the email beside the widest headlines`, async ($, on) => {
    const w = world(on, { settings: {}, failConfig: true, files: { [D1]: PLAN_TEXT, [ACCOUNT_FILE]: JSON.stringify({ oauthAccount: { emailAddress: LONG_EMAIL, planDisplayName: 'Claude Max' } }) } })
    await start($, surface)
    w.limits = limitsOf(['seven_day', 96, 421_200_000])
    await turnEnd($, TURN)
    await expectState($, surface, 'D1G', cards => [cards[0]])
    w.limits = LIMITS
    setOptions(w, { collapsed: ['account'] })
    w.sessionId = 's2'
    await w.clock.advance(1000)
    w.failRead.add(ACCOUNT_FILE)
    await expectState($, surface, 'D1G', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
  })
}

test('Repo hidden: neither vcs.status nor git from any caller; folded, vcs.status alone; shown or unfolded again, it reads at once (D6)', async ($, on) => {
  const w = world(on)
  setOptions(w, { hidden: ['repo'] })
  const pane = await opened($)
  const count = (pattern: RegExp) => w.calls.filter(call => pattern.test(call)).length
  await w.clock.advance(60_000)
  await turnEnd($, TURN)
  await turnEnd($, TURN)
  await pane.press({ key: 'pane-refresh' })
  expect([count(/^vcs\./), count(/^process git/)]).toEqual([0, 0])
  let release = () => {}
  w.hold = new Promise<void>(done => (release = done))
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'card-repo' })
  await pane.press({ key: 'settings-back' })
  expect(await headline(pane, 'repo')).toBe('reading')
  release()
  w.hold = null
  await w.clock.advance(0)
  expect(await headline(pane, 'repo')).toBe('● dirty')
  expect([count(/^vcs\.status$/), count(/^process git branch/)]).toEqual([1, 1])
  await pane.press({ key: 'repo-title' })
  const [vcs, git] = [count(/^vcs\.status$/), count(/^process git/)]
  await w.clock.advance(60_000)
  await turnEnd($, TURN)
  await pane.press({ key: 'pane-refresh' })
  expect(count(/^vcs\.status$/)).toBeGreaterThan(vcs + 2)
  expect(count(/^process git/)).toBe(git)
  await pane.press({ key: 'repo-title' })
  await w.clock.advance(0)
  expect(count(/^process git/)).toBe(git + 1)
})

test('Fetch remote: off by default, nothing fetched; Reset clears it', HALF_HOUR, async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await w.clock.advance(20 * 60_000)
  expect(await label(pane, 'option-fetch')).toBe('· every 15 min')
  expect(w.fetches).toEqual([])
  await pane.press({ key: 'option-fetch' })
  expect([optionsSet(w).fetch, await label(pane, 'option-fetch')]).toEqual([true, '✓ every 15 min'])
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  expect([optionsSet(w).fetch, await label(pane, 'option-fetch')]).toEqual([undefined, '· every 15 min'])
})

test('Fetch remote: turned on it fetches at once, never asking a password, then when the last fetch is 15 minutes old (D5)', HALF_HOUR, async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'option-fetch' })
  await w.clock.advance(0)
  expect(w.fetches.length).toBe(1)
  const [one] = w.fetches
  expect([one!.argv, one!.cwd, one!.timeoutMs]).toEqual([['git', 'fetch', '--quiet'], '/repo', 10 * MINUTE])
  expect(one!.env).toMatchObject({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', SSH_ASKPASS_REQUIRE: 'force' })
  expect(one!.env.GIT_ASKPASS).toBe(one!.env.SSH_ASKPASS)
  expect(norm(one!.env.GIT_ASKPASS!) in w.files).toBe(false)
  expect(Object.keys(one!.env).filter(key => /SSH_COMMAND|CONFIG/.test(key))).toEqual([])
  await pane.press({ key: 'settings-back' })
  expect(await repoRows(pane)).toContain('fetched just now')
  await w.clock.advance(14 * 60_000)
  expect(w.fetches.length).toBe(1)
  await w.clock.advance(90_000)
  expect(w.fetches.length).toBe(2)
})

test('Fetch remote: one at a time; none on a reading that is not whole, with no upstream, or while a turn or an auto run is live; a due fetch waits for the turn\'s end (D5)', HALF_HOUR, async ($, on) => {
  const w = world(on, { fetchedAt: NOW - HOUR })
  setOptions(w, { fetch: true })
  let finish = (_: unknown) => {}
  w.onFetch = () => new Promise(done => (finish = done))
  const pane = await opened($)
  expect(w.fetches.length).toBe(1)
  expect(await repoRows(pane)).toContain('fetching…')
  await w.clock.advance(70_000)
  await pane.press({ key: 'pane-refresh' })
  expect(w.fetches.length).toBe(1)
  w.files['/repo/.git/FETCH_HEAD'] = { text: 'e\n', mtimeMs: w.clock.now() }
  finish({ value: { exitCode: 0, stdout: '', stderr: '' } })
  await w.clock.advance(0)
  expect(await repoRows(pane)).toContain('fetched just now')
  w.onFetch = null
  const due = () => (w.files['/repo/.git/FETCH_HEAD'] = { text: 'f\n', mtimeMs: w.clock.now() - HOUR })
  // Each case once the last try is over 15 minutes old: only the case keeps the fetch away.
  for (const [why, set, unset, wait] of [
    ['not whole', () => (w.status = { unknown: 'untrusted workspace' }), () => (w.status = DIRTY), 16 * 60_000],
    ['no upstream', () => (w.git = '\t\n'), () => (w.git = 'origin/feat/export-csv\tahead 3, behind 5\n'), 60_000],
  ] as const) {
    set()
    due()
    await w.clock.advance(wait)
    expect({ why, fetches: w.fetches.length }).toEqual({ why, fetches: 1 })
    unset()
  }
  await stepTurn($, STEP)
  due()
  await w.clock.advance(60_000)
  expect({ step: 'turn live', fetches: w.fetches.length }).toEqual({ step: 'turn live', fetches: 1 })
  await turnEnd($, TURN)
  expect({ step: 'turn end', fetches: w.fetches.length }).toEqual({ step: 'turn end', fetches: 2 })
  // The run starts before the next fetch is due, and stays live past it.
  await w.clock.advance(14 * 60_000)
  setRuns(w, { '/repo': { plan: D1, owner: 'else', stampedAt: w.clock.now(), state: 'running', planned: 3, cap: 6, sessions: [{ id: 'else' }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false } })
  due()
  await w.clock.advance(2 * 60_000)
  expect({ step: 'auto run', fetches: w.fetches.length }).toEqual({ step: 'auto run', fetches: 2 })
})

test("Fetch remote: a failure keeps the last good age; no start, and an exit with no words, say so (D5)", HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  setOptions(w, { fetch: true })
  w.onFetch = () => {
    throw new Error('spawn git ENOENT')
  }
  const pane = await opened($)
  expect(await repoRows(pane)).toContain('fetched 3h ago\n× fetch failed just now\n  git could not start')
  w.onFetch = fetchFailsWith(w, '  \n', 1)
  await w.clock.advance(16 * 60_000)
  expect(w.fetches.length).toBe(2)
  expect(await repoRows(pane)).toContain('fetched 3h ago\n× fetch failed')
  expect(await repoRows(pane)).toContain('  git ended with code 1')
})

test('Fetch remote: an empty FETCH_HEAD from elsewhere holds a due fetch back for ten minutes; once filled, none is due for 15 (F2, D1; plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.200)', HALF_HOUR, async ($, on) => {
  const w = world(on, { ...BEHIND_MAIN, fetchedAt: NOW - 14 * MINUTE })
  setOptions(w, { fetch: true })
  const pane = await opened($)
  await w.clock.advance(50_000)
  emptied(w, NOW - 8 * MINUTE)
  await w.clock.advance(30_000)
  expect(w.fetches.length).toBe(0)
  expect(await repoRows(pane)).toContain('fetched 15m ago')
  expect(await repoRows(pane)).not.toContain('×')
  w.files['/repo/.git/FETCH_HEAD'] = { text: 'g\n', mtimeMs: w.clock.now() }
  await w.clock.advance(14 * MINUTE)
  expect(w.fetches.length).toBe(0)
  await w.clock.advance(90_000)
  expect(w.fetches.length).toBe(1)
})

test("Fetch remote: this session's fetch of a remote with no refs ends well, and a failure on the card gives way at once (F2, D2)", HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  setOptions(w, { fetch: true })
  w.onFetch = fetchFailsWith(w, SSH)
  const pane = await opened($)
  expect(await repoRows(pane)).toContain('× fetch failed just now')
  w.onFetch = fetchesNoRefs(w)
  await untilFetched(w, 2)
  expect(await repoRows(pane)).toContain('fetched just now')
  expect(await repoRows(pane)).not.toContain('×')
})

test('Fetch remote: turned on beside a young empty FETCH_HEAD from elsewhere, it waits until the file is filled or a minute old, for one that failed there leaves the same (F2, D1; plan 2026-12-22-2352-removing-pressing-showing, D4a)', HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  const pane = await inSettings($)
  emptied(w, NOW - 40_000)
  await pane.press({ key: 'option-fetch' })
  await w.clock.advance(10_000)
  expect(w.fetches.length).toBe(0)
  await w.clock.advance(15_000)
  expect(w.fetches.length).toBe(1)
  await pane.press({ key: 'option-fetch' })
  await w.clock.advance(1000)
  emptied(w)
  await pane.press({ key: 'option-fetch' })
  await w.clock.advance(30_000)
  expect(w.fetches.length).toBe(1)
  w.files['/repo/.git/FETCH_HEAD'] = { text: 'g\n', mtimeMs: w.clock.now() }
  await w.clock.advance(5000)
  expect(w.fetches.length).toBe(2)
})

test('Repo: a failure from elsewhere on the card stays while a new attempt elsewhere empties the file again (F2, D1)', async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  emptied(w, NOW - 14 * MINUTE)
  const pane = await opened($)
  // Just begun, then nearly ten minutes old.
  for (const age of [0, 10 * MINUTE - 45_000]) {
    expect(await repoRows(pane)).toContain('× last fetch failed 14m ago\n  in another session or a terminal')
    emptied(w, w.clock.now() - age)
    await w.clock.advance(10_000)
  }
  expect(await repoRows(pane)).toContain('× last fetch failed 14m ago\n  in another session or a terminal')
  await w.clock.advance(45_000)
  expect(await repoRows(pane)).toContain('× last fetch failed 10m ago\n  in another session or a terminal')
})

test("Repo: a good fetch of one repository counts in no other; nothing is kept under the other's folder (F2, D2)", HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  setOptions(w, { fetch: true })
  let finish = (_: unknown) => {}
  w.onFetch = () => new Promise(done => (finish = done))
  const pane = await opened($)
  expect(w.fetches.length).toBe(1)
  await toggleFetch(pane)
  moved(w, '/other')
  w.detect = detect({ root: '/other', branch: 'main' })
  await w.clock.advance(1000)
  emptied(w)
  finish({ value: { exitCode: 0, stdout: '', stderr: '' } })
  await w.clock.advance(5000)
  expect(await repoRows(pane)).toContain('never fetched')
  expect(Object.keys(fetchedOf(w))).toEqual(['/repo/.git'])
  expect(fetchedOf(w)['/repo/.git']).toBe(NOW + 1000)
})

test("Repo: a fetch of one repository that fails after the session moved shows nowhere else, and holds the other's fetch back only while it runs (F2, D2)", HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  setOptions(w, { fetch: true })
  let finish = (_: unknown) => {}
  w.onFetch = () => new Promise(done => (finish = done))
  const pane = await opened($)
  moved(w, '/other')
  w.detect = detect({ root: '/other', branch: 'main' })
  await w.clock.advance(5000)
  expect(w.fetches.length).toBe(1)
  const first = finish
  w.onFetch = () => new Promise(() => {})
  emptied(w)
  first({ value: { exitCode: 128, stdout: '', stderr: SSH } })
  await w.clock.advance(0)
  expect(await repoRows(pane)).not.toContain('×')
  expect(w.fetches.map(one => one.cwd)).toEqual(['/repo', '/other'])
})

test("Repo: this session's own failure stays its own, with git's words, in a linked worktree of the same repository (F2, D2)", HALF_HOUR, async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  setOptions(w, { fetch: true })
  w.onFetch = fetchFailsWith(w, SSH)
  const pane = await opened($)
  expect(await repoRows(pane)).toContain('× fetch failed just now\n  ssh: connect to host git.example-company.com port\n  22: Connection refused')
  for (const dir of ['/wt', '/repo/.git/worktrees', '/repo/.git/worktrees/wt']) w.dirs.add(dir)
  w.files['/wt/.git'] = { text: 'gitdir: /repo/.git/worktrees/wt\n', mtimeMs: NOW }
  w.files['/repo/.git/worktrees/wt/commondir'] = { text: '../..\n', mtimeMs: NOW }
  w.sessionRoot = '/wt'
  w.detect = detect({ root: '/wt', branch: 'main' })
  await w.clock.advance(5000)
  expect(w.vcsPaths.at(-1)).toBe('/wt')
  expect(await repoRows(pane)).toContain('× fetch failed just now\n  ssh: connect to host git.example-company.com port\n  22: Connection refused')
})

test("Repo: another session's good fetch of a remote with no refs, kept after this one read the store, reads as good here (F2, D2)", async ($, on) => {
  const w = world(on, BEHIND_MAIN)
  const pane = await opened($)
  const [common] = Object.keys(fetchedOf(w))
  expect(common).toBe('/repo/.git')
  emptied(w)
  setFetched(w, { ...fetchedOf(w), [common!]: w.clock.now() })
  for (const wait of [5000, 70_000]) {
    await w.clock.advance(wait)
    expect(await repoRows(pane)).not.toContain('×')
  }
  expect(await repoRows(pane)).toContain('fetched 1m ago')
})

for (const surface of SURFACES) {
  test(`D1E on ${surface}: this session's fetch failed over HTTPS, then over ssh`, HALF_HOUR, async ($, on) => {
    const w = world(on, BEHIND_MAIN)
    setOptions(w, { fetch: true })
    w.onFetch = fetchFailsWith(w, HTTPS)
    await start($, surface)
    await w.clock.advance(4 * 60_000)
    await expectState($, surface, 'D1E', cards => [cards[0]])
    w.onFetch = fetchFailsWith(w, SSH)
    await untilFetched(w, 2)
    await w.clock.advance(4 * 60_000)
    await expectState($, surface, 'D1E', cards => [cards[1]])
  })

  test(`D1E on ${surface}: this session's fetch had no answer in the ten minutes it is given (plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.200)`, HALF_HOUR, async ($, on) => {
    const w = world(on, BEHIND_MAIN)
    setOptions(w, { fetch: true })
    let fail = (_: unknown) => {}
    w.onFetch = () => new Promise((_, reject) => (fail = reject))
    await start($, surface)
    await passes(w, 10 * MINUTE)
    fail(new Error('Command timed out after 600000 ms'))
    await w.clock.advance(60_000)
    await expectState($, surface, 'D1E', cards => [cards[2]])
  })

  test(`D1H on ${surface}: a fetch in flight, then done`, async ($, on) => {
    const w = world(on, BEHIND_MAIN)
    setOptions(w, { fetch: true })
    let finish = (_: unknown) => {}
    w.onFetch = () => new Promise(done => (finish = done))
    await start($, surface)
    await expectState($, surface, 'D1H', cards => [cards[0]])
    w.files['/repo/.git/FETCH_HEAD'] = { text: 'e\n', mtimeMs: w.clock.now() }
    finish({ value: { exitCode: 0, stdout: '', stderr: '' } })
    await w.clock.advance(20_000)
    await expectState($, surface, 'D1H', cards => [cards[1]])
  })

  test(`D1I on ${surface}: a fetch still running elsewhere keeps the card; 12 minutes old it is a failure from elsewhere`, async ($, on) => {
    const w = world(on, BEHIND_MAIN)
    await start($, surface)
    emptied(w)
    await w.clock.advance(20_000)
    await expectState($, surface, 'D1I', cards => [cards[0]])
    emptied(w, NOW - 12 * MINUTE)
    await w.clock.advance(5000)
    await expectState($, surface, 'D1E', cards => [cards[3]])
  })

  test(`D1I on ${surface}: this session's fetch of a remote with no refs, then after a reload`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: 'main' }), status: status({}, 1), git: 'origin/main\tgone\n', fetchedAt: null })
    setOptions(w, { fetch: true })
    w.onFetch = fetchesNoRefs(w)
    await start($, surface)
    await w.clock.advance(0)
    expect(w.fetches.length).toBe(1)
    await expectState($, surface, 'D1I', cards => [cards[1]])
    w.sessionId = 's2'
    await w.clock.advance(1000)
    await expectState($, surface, 'D1I', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
    expect(w.fetches.length).toBe(1)
  })

  test(`D1J on ${surface}: a detached head with 2 commits no remote holds, then 128`, async ($, on) => {
    const w = world(on, { detect: detect({ branch: null }), status: status({}, 2), git: 'origin/main\t\n' })
    await start($, surface)
    await expectState($, surface, 'D1J', cards => [cards[0]])
    w.status = status({}, 128)
    await expectState($, surface, 'D1J', cards => [cards[1]], pane => pane.press({ key: 'pane-refresh' }))
  })

  test(`D1F, D1F2 on ${surface}: Fetch remote on; paused while Repo is hidden, or folded`, async ($, on) => {
    const w = world(on)
    await start($, surface)
    for (const columns of WIDTHS) {
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'pane-settings' })
      if (columns === WIDTHS[0]) await pane.press({ key: 'option-fetch' })
      await expectSettings(pane, surface, 'D1F', columns)
      await pane.press({ key: 'card-repo' })
      await expectSettings(pane, surface, 'D1F2', columns)
      await pane.press({ key: 'card-repo' })
      await pane.press({ key: 'settings-back' })
      await pane.press({ key: 'repo-title' })
      await pane.press({ key: 'pane-settings' })
      expect((await rowText(pane, 'settings')).join('\n')).toContain('paused: Repo folded')
      await pane.press({ key: 'settings-back' })
      await pane.press({ key: 'repo-title' })
      await pane.unmount()
    }
    expect(optionsSet(w).fetch).toBe(true)
  })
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
  expect((await rowText(pane, 'repo'))[0]).toMatch(/^🌿 moved  /)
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

test('D10: an idle pane reads little; a turn, a press, a refresh or a new session bring the full pace back', LONG, async ($, on) => {
  const w = world(on, { status: CLEAN })
  const pane = await opened($)
  atMost(await readsOver(w, 60_000), 61, 62, 13)
  await w.clock.advance(5000)
  atMost(await readsOver(w, 60_000), 12, 12, 2)
  const isFull = async () => expect((await readsOver(w, 10_000)).lists >= 9).toBe(true)
  const isSlow = async () => {
    await w.clock.advance(60_000)
    atMost(await readsOver(w, 10_000), 2, 2, 1)
  }
  await mainStep($)
  await isFull()
  await w.clock.advance(120_000)
  await isFull()
  await turnEnd($, TURN)
  atMost(await readsOver(w, 60_000), 60, 60, 12)
  await isSlow()
  await pane.press({ key: 'plans-title' })
  await isFull()
  await isSlow()
  await pane.press({ key: 'pane-refresh' })
  await isFull()
  await isSlow()
  w.sessionId = 's2'
  await w.clock.advance(1000)
  await isFull()
  await isSlow()
  w.sessionRoot = '/other'
  w.detect = detect({ root: '/other' })
  for (const dir of ['/other', '/other/.git', `/other/${FOLDER}`]) w.dirs.add(dir)
  await w.clock.advance(1000)
  const before = w.calls.length
  await w.clock.advance(10_000)
  expect(w.calls.slice(before).filter(call => call === `list /other/${FOLDER}`).length >= 9).toBe(true)
})

test('D10: a live run of any session keeps the full pace', async ($, on) => {
  const w = world(on, { status: CLEAN })
  await opened($)
  await w.clock.advance(70_000)
  setRuns(w, { '/repo': { plan: D1, owner: 'else', stampedAt: w.clock.now(), state: 'running', planned: 3, cap: 6, sessions: [{ id: 'else' }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false } })
  await w.clock.advance(5000)
  expect((await readsOver(w, 10_000)).lists >= 9).toBe(true)
})

test('Repo: git runs again only when the branch, the revision, the unpublished count or a FETCH_HEAD changed, on Refresh, or after a minute (D3)', async ($, on) => {
  const w = world(on)
  await opened($)
  const runs = () => w.calls.filter(call => call.startsWith('process git branch')).length
  const first = runs()
  expect(first).toBe(1)
  await w.clock.advance(30_000)
  expect(runs()).toBe(first) // nothing changed in 30 s
  w.status = status({ modified: 2, added: 1, untracked: 1 }, 0)
  await w.clock.advance(5000)
  expect(runs()).toBe(first + 1) // a push changed the unpublished count
  w.files['/repo/.git/FETCH_HEAD'] = { text: 'b\n', mtimeMs: w.clock.now() }
  await w.clock.advance(5000)
  expect(runs()).toBe(first + 2) // a fetch in another session or a terminal
  w.detect = detect({ revision: 'ffff0000ffff0000' })
  await w.clock.advance(5000)
  expect(runs()).toBe(first + 3) // a new commit
  // Idle, the repository is read every 30 s: the first read a minute on runs git.
  await w.clock.advance(90_000)
  expect(runs()).toBe(first + 4) // a minute on
})

/** Repo's rows without the blanks at their ends, which hold a button or what stands at the right. */
const trimmed = async (pane: any) => (await rowText(pane, 'repo')).map(row => row.trim())

test('Repo: no git where the engine reads no whole folder, on a detached head, or while Repo is folded; git failing shows the engine\'s reading (D2, D3)', async ($, on) => {
  const w = world(on, { status: { unknown: 'untrusted workspace' } })
  const pane = await opened($)
  const runs = () => w.calls.filter(call => call.startsWith('process git')).length
  expect(runs()).toBe(0)
  w.status = DIRTY
  w.detect = detect({ branch: null })
  await pane.press({ key: 'pane-refresh' })
  expect(runs()).toBe(0)
  w.detect = detect()
  setOptions(w, { collapsed: ['repo'] })
  w.sessionId = 's2'
  await w.clock.advance(1000)
  await pane.press({ key: 'pane-refresh' })
  expect(runs()).toBe(0)
  expect(await headline(pane, 'repo')).toBe('● dirty')
  await pane.press({ key: 'repo-title' })
  await w.clock.advance(0)
  expect(runs()).toBe(1) // unfolded, it reads at once
  w.git = null
  await pane.press({ key: 'pane-refresh' })
  expect(runs()).toBe(2)
  expect(await trimmed(pane)).toEqual(['🌿 feat/export-csv  ↑3 unpublished', '📁 /repo', '● 2 modified  +1 added  ? 1 untracked'])
})

test('Repo: ahead and behind, and the age of the last fetch from any FETCH_HEAD of the repository, a linked worktree\'s too (D2, D4)', async ($, on) => {
  const w = world(on, { fetchedAt: null })
  w.files['/repo/.git/worktrees/wt/FETCH_HEAD'] = { text: 'c\n', mtimeMs: NOW - 30 * 60_000 }
  for (const dir of ['/repo/.git/worktrees', '/repo/.git/worktrees/wt']) w.dirs.add(dir)
  const pane = await opened($)
  expect(await trimmed(pane)).toEqual(['🌿 feat/export-csv  ↑3 ahead  ↓5 behind', '📁 /repo', '● 2 modified  +1 added  ? 1 untracked', 'fetched 30m ago'])
  // A failed fetch empties the file: newer than the good one, it is a failure, here from elsewhere.
  w.files['/repo/.git/FETCH_HEAD'] = { text: '', mtimeMs: NOW - 10 * 60_000 }
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'repo')).slice(2)).toEqual(['● 2 modified  +1 added  ? 1 untracked', '× last fetch failed 10m ago', '  in another session or a terminal'])
})

// ---- Plan 2026-12-22-2352-removing-pressing-showing, D7: the branches that are in no default branch (E3.178, E3.177) ----

const KEPT = '2026-12-02-0900-bag'
const GIVEN_UP = '2026-12-03-1100-prices'
const STILL_OPEN = '2026-12-04-1200-import'
const SQUASHED = '2026-12-05-1300-dates'
/** Four plans that were built, each on a branch of its own: one kept, one given up in its worktree, one that waits to land, one that landed by a squash. */
const FOUR_PLANS: Record<string, string> = {
  [IN_PIECE(KEPT)]: DONE_PLAN('Kept', `${FROM_MAIN(`dforge/${KEPT}`)}\n**Lands by:** keep`),
  [IN_PIECE(KEPT, 'verify.md')]: FINISHED_REPORT,
  [IN_PIECE(GIVEN_UP)]: DONE_PLAN('Given up', `${FROM_MAIN(`dforge/${GIVEN_UP}`)}\n**Worktree:** .claude/worktrees/${GIVEN_UP}\n**Closed:** 2026-12-03 — given up`),
  [IN_PIECE(STILL_OPEN)]: DONE_PLAN('Still open', `${FROM_MAIN(`dforge/${STILL_OPEN}`)}\n**Lands by:** merge`),
  [IN_PIECE(SQUASHED)]: DONE_PLAN('Squashed', '**Landed:** 2026-12-05 def5678, from aaa1111'),
  [IN_PIECE(SQUASHED, 'verify.md')]: FINISHED_REPORT,
}
// In the order that git lists them.
const FIVE_BRANCHES = (): Record<string, KeptBranch> => ({ [`dforge/${KEPT}`]: {}, [`dforge/${GIVEN_UP}`]: { folder: `/repo/.claude/worktrees/${GIVEN_UP}` }, [`dforge/${STILL_OPEN}`]: {}, [`dforge/${SQUASHED}`]: {}, 'dforge/by-hand': {} })
/** The Repo card's rows from the left-over branches on, null for none. */
const strays = async (pane: any): Promise<string[] | null> => {
  const rows = (await rowText(pane, 'repo')).map(row => row.trimEnd())
  const from = rows.findIndex(row => row.startsWith('🌿 not in '))
  return from === -1 ? null : rows.slice(from)
}

test("Repo: the branch of a plan that was kept or given up stands there until a default branch has it; not one whose plan is open or has landed, nor the one out here (plan 2026-12-22-2352-removing-pressing-showing, D7, E3.178, E3.177)", async ($, on) => {
  const { w, pane, git } = await defers($, on, FOUR_PLANS, { ...FIVE_BRANCHES(), 'dforge/out-here': { folder: '/repo' } })
  expect(await strays(pane)).toEqual(['🌿 not in main or origin/main:', '  dforge/by-hand', `  dforge/${GIVEN_UP}, in a worktree`, `  dforge/${KEPT}`])
  // Merged on the remote, and fetched since.
  git.branches[`dforge/${KEPT}`]!.isFetched = true
  put(w, '/repo/.git/refs/remotes/origin/main', 'x\n', w.clock.now())
  await w.clock.advance(35_000)
  expect(await strays(pane)).toEqual(['🌿 not in main or origin/main:', '  dforge/by-hand', `  dforge/${GIVEN_UP}, in a worktree`])
  // Given up in its turn, the open one joins them; landed, it leaves with the rest.
  put(w, `/repo/${IN_PIECE(STILL_OPEN)}`, FOUR_PLANS[IN_PIECE(STILL_OPEN)]!.replace('**Lands by:** merge', '**Closed:** 2026-12-22 — given up'), w.clock.now())
  await w.clock.advance(35_000)
  expect((await strays(pane))![2]).toBe(`  dforge/${STILL_OPEN}`)
  for (const branch of Object.keys(git.branches)) delete git.branches[branch]
  put(w, '/repo/.git/logs/HEAD', 'x', w.clock.now())
  await w.clock.advance(35_000)
  expect(await strays(pane)).toBe(null)
})

test('Repo: the row on these branches names what git was asked of; where no default branch is known, or git gives no answer, there is none (D7, E3.178)', async ($, on) => {
  const { w, pane } = await defers($, on, { [IN_PIECE(SQUASHED)]: FOUR_PLANS[IN_PIECE(STILL_OPEN)]!.replaceAll(STILL_OPEN, SQUASHED) }, { [`dforge/${KEPT}`]: {} })
  const answers = w.onProc!
  let gone: string[] = []
  const without = async (...refs: string[]) => {
    gone = refs
    await pressKey(pane, w, 'pane-refresh')
    return strays(pane)
  }
  w.onProc = argv => (gone.some(ref => argv[2]?.endsWith(`=${ref}`)) ? { exitCode: 128, stdout: '', stderr: `fatal: malformed object name ${argv[2]}` } : answers(argv))
  expect(await without()).toEqual(['🌿 not in main or origin/main:', `  dforge/${KEPT}`])
  expect(await without('refs/remotes/origin/main')).toEqual(['🌿 not in main:', `  dforge/${KEPT}`])
  expect(await without('refs/heads/main')).toEqual(['🌿 not in origin/main:', `  dforge/${KEPT}`])
  expect(await without('refs/heads/main', 'refs/remotes/origin/main')).toBe(null)
  expect(await without('refs/heads/main', 'refs/remotes/origin/main', 'HEAD')).toBe(null)
  // With no remote only a plan names the default branch, by the line that says what it was made from.
  w.detect = detect({ mainRoot: '/repo', branch: 'main', defaultBranch: null, remote: null })
  expect(await without('refs/remotes/origin/main')).toEqual(['🌿 not in main:', `  dforge/${KEPT}`])
  delete w.files[`/repo/${IN_PIECE(SQUASHED)}`]
  expect(await without('refs/remotes/origin/main')).toBe(null)
})

test('Repo: these branches are asked of only once something moved, never while Repo is folded, and a linked worktree has no row of them (D7, D24)', async ($, on) => {
  const { w, pane, git } = await defers($, on, FOUR_PLANS, FIVE_BRANCHES())
  const merged = () => git.asked.filter(one => one.startsWith('for-each-ref --merged='))
  expect(merged()).toEqual(['for-each-ref --merged=refs/remotes/origin/main --format=%(refname:short) refs/heads/dforge/'])
  await w.clock.advance(35_000)
  expect(merged().length).toBe(1)
  await pressKey(pane, w, 'repo-title')
  put(w, '/repo/.git/refs/remotes/origin/main', 'x\n', w.clock.now())
  await w.clock.advance(35_000)
  expect(merged().length).toBe(1)
  await pressKey(pane, w, 'repo-title')
  await w.clock.advance(35_000)
  expect([merged().length, (await strays(pane))?.length]).toEqual([2, 4])
  inWorktree(w)
  placedAt(w, WORKTREE)
  await w.clock.advance(5000)
  expect([await strays(pane), (await cardText(pane, 'repo')).includes('🌳 worktree')]).toEqual([null, true])
})

test("Repo: in another repository none of the first one's branches stands there, from its first reading on (D7)", async ($, on) => {
  const { w, pane } = await defers($, on, FOUR_PLANS, FIVE_BRANCHES())
  expect((await strays(pane))?.length).toBe(4)
  moved(w, '/other')
  w.detect = detect({ root: '/other', branch: 'main' })
  await w.clock.advance(5000)
  expect([await strays(pane), (await cardText(pane, 'repo')).includes('🌿 main')]).toEqual([null, true])
})

test('Repo: git reads ahead and behind in the C locale, whatever language it speaks (review F1)', async ($, on) => {
  const w = world(on, { isGerman: true })
  const pane = await opened($)
  expect((await rowText(pane, 'repo'))[0]).toBe('🌿 feat/export-csv  ↑3 ahead  ↓5 behind')
  w.git = 'origin/feat/export-csv\tgone\n'
  await pane.press({ key: 'pane-refresh' })
  expect((await rowText(pane, 'repo'))[0]).toContain('upstream gone')
})

// ---- Plan 2026-12-23-0010-cockpit-layout, phase 2a: the folder with Copy (D16, A10) ----

// The folder of X8's pictures by a name of as many cells that every system takes.
const DEEP = '/w/work/customers/acme/projects/webshop/shop'
const inDeep = (mock: any) => JSON.parse(JSON.stringify(mock).replaceAll('D:/work/', '/w/work/'))
/** The words that Copy stands in. */
const copyWords = async (pane: any) => (await itemRowsOf(pane, 'repo-row-')).flat().flatMap(one => (Array.isArray(one) || !/^Copy( path)?$/.test(one.button) ? [] : [one.runs === null ? `[ ${one.button} ]` : one.runs.map(([text]) => text).join('')]))
const ISNT = (reason: string) => ({ value: { isCopied: false, reason } })

for (const surface of SURFACES) {
  test(`X8 on ${surface}: Copy puts the whole folder on the clipboard of the surface it was pressed on, and Copied stands for two seconds; refused, Repo says why, with the folder whole, until the next press (D16)`, async ($, on) => {
    const w = world(on, { repo: { ...SESSION_REPO, remote: 'https://github.com/acme/shop.git' }, detect: detect({ root: DEEP, branch: 'main' }), status: status({ modified: 3, untracked: 1 }, 2), git: 'origin/main\tahead 2, behind 5\n' })
    moved(w, DEEP)
    put(w, `${DEEP}/.git/FETCH_HEAD`, 'x\n', NOW - 2 * HOUR)
    await start($, surface)
    for (const columns of WIDTHS) {
      const [copied, refused] = mockOf('X8', columns).map(inDeep)
      const pane = await $.ui.mount({ ...PANE(columns), surface })
      await pane.press({ key: 'copy' })
      expect(w.copies.at(-1)).toEqual({ text: DEEP, surface })
      await expectCard(pane, surface, copied, `X8@${columns} ${surface}, copied`)
      await w.clock.advance(1999)
      expect(await copyWords(pane)).toEqual(['Copied'])
      await w.clock.advance(1)
      expect(await copyWords(pane)).toEqual([surface === 'desktop' ? '[ Copy path ]' : '[ Copy ]'])
      w.copyAnswer = ISNT('no-clipboard')
      await pressKey(pane, w, 'copy')
      await w.clock.advance(5000)
      await expectCard(pane, surface, refused, `X8@${columns} ${surface}, refused`)
      w.copyAnswer = { value: { isCopied: true } }
      await pressKey(pane, w, 'copy')
      expect([await copyWords(pane), (await cardText(pane, 'repo')).includes('copied:')]).toEqual([['Copied'], false])
      await w.clock.advance(2000)
      await pane.unmount()
    }
  })
}

test('Copy: a second press has its own two seconds, and one in another checkout shows nothing of the first (D16)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'copy' })
  await w.clock.advance(1500)
  await pane.press({ key: 'copy' })
  await w.clock.advance(1500)
  expect(await copyWords(pane)).toEqual(['Copied'])
  await w.clock.advance(500)
  expect(await copyWords(pane)).toEqual(['[ Copy ]'])
  w.copyAnswer = ISNT('no-clipboard')
  await pressKey(pane, w, 'copy')
  expect(await cardText(pane, 'repo')).toContain('× Not copied: no clipboard here. The folder is /repo')
  moved(w, '/other')
  w.detect = detect({ root: '/other', branch: 'main' })
  await w.clock.advance(5000)
  expect([await buttonsOf(pane, 'repo-row-'), (await cardText(pane, 'repo')).includes('copied')]).toEqual([['Copy'], false])
})

test('Copy: each way that it does not go says its own words (D16)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  for (const [answer, words] of [
    [ISNT('no-surface'), 'Not copied: no clipboard here.'],
    // The host was asked and did not answer: the text may be there.
    [ISNT('unanswered'), 'Perhaps not copied: no answer came.'],
    [ISNT('refused'), 'Not copied: another plugin refused it.'],
    // A reason of a later Claude Code, and a call that broke.
    [ISNT('busy'), 'Not copied: the cockpit could not carry it out. Ask again.'],
    [{ deny: 'x' }, 'Not copied: the cockpit could not carry it out. Ask again.'],
  ] as const) {
    w.copyAnswer = answer
    await pressKey(pane, w, 'copy')
    expect(await cardText(pane, 'repo')).toContain(`× ${words} The folder is /repo`)
  }
})

test('Copy: an answer that comes after a /clear says nothing in the new conversation (D16, G3.34)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  for (const answer of [{ value: { isCopied: true } }, ISNT('unanswered')]) {
    let answered = (_: unknown) => {}
    w.copyAnswer = new Promise(resolve => (answered = resolve))
    const press = pane.press({ key: 'copy' })
    await w.clock.advance(100)
    clearedTo(w, `after ${w.copies.length}`)
    answered(answer)
    await press
    expect([w.copies.length > 0, await copyWords(pane), (await cardText(pane, 'repo')).includes('copied')]).toEqual([true, ['[ Copy ]'], false])
  }
})
