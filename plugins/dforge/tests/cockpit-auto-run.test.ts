import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'
import { autoRunFor, autoRunPick, goneRuns, runIdOf, bindingOf, hardFor, runLimits, endsOnSentinel, runDirFor } from '../hooks/cockpit/lib'
import type { Run } from '../hooks/cockpit/lib'
import API_ERROR_RECORDS from './fixtures/api-error-transcript.mjs'
import type { World } from './cockpit-kit'
import {
  PANE,
  START,
  RESUMABLE,
  SUMMARY,
  configured,
  sentSteps,
  drain,
  world,
  SIGNED_IN,
  signedIn,
  WEBHOOK,
  AUTO,
  SENTINEL,
  autoFiles,
  settle,
  pendingOf,
} from './cockpit-kit'

describe('auto run', () => {
  const spawnTask4 = ($: Parameters<TestBody>[0]) =>
    $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })

  const RECONCILE_PROMPT =
    /^Background work has run 20 minutes since the last turn with no notification\. Run `bash "[^"]*\/scripts\/in-flight"`\. Stop with TaskStop each launch idle 30 minutes or more, and record a `Ruling:` line naming the task it served and that its result is void; leave the others running\. Never stop a bare `sleep` timer: it bounds a dispatch\. Then continue the run, and end the turn again if only waiting remains\.$/

  test('compaction books seconds', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, compacts: [], autoRuns: [], prompts: [], autoFile: files[AUTO], compactMs: 117_000 }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const compacted = $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    await settle(clock)
    await clock.advance(117_000)
    await compacted
    expect(w.autoRuns?.filter(call => call.includes(' compacted'))).toEqual(['--session sess-1 compacted --seconds 117'])
  })

  test('passes the session checkout to every auto-run call (spec A8)', async ($, on) => {
    const WORKTREE = '/home/me/code/shop-wt'
    const files: NonNullable<World['files']> = { ...autoFiles(), [WORKTREE]: { text: '', kind: 'dir' as const } }
    const w: World = { ...SIGNED_IN, compacts: [], autoRuns: [], prompts: [], processRuns: [], files, autoFile: files[AUTO], checkout: WORKTREE }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    await settle(clock)
    expect(w.autoRuns).toContain('--session sess-1 compacted')
    const calls = (w.processRuns ?? []).filter(argv => argv.includes('/scripts/auto-run '))
    expect(calls.length).toBeGreaterThan(0)
    for (const argv of calls) expect(argv.startsWith(`bash -c cd -- "$1" && shift && exec bash "$@" auto-run ${WORKTREE} `)).toBe(true)
  })

  describe('a run bound from another repository', () => {
    const DEPOT = '/home/me/code/depot'
    const DEPOT_AUTO = `${DEPOT}/.dforge/sdd/auto-run.json`
    const RUN_DIR = '/home/me/.claude/dforge/sessions/run'
    const BINDING = `${RUN_DIR}/sess-1.json`
    const IN_DEPOT = `bash -c cd -- "$1" && shift && exec bash "$@" auto-run ${DEPOT} `
    const bound = (fields: Record<string, unknown> = {}): NonNullable<World['files']> => ({
      [DEPOT_AUTO]: autoFiles(fields)[AUTO]!,
      [BINDING]: { text: JSON.stringify({ primary: DEPOT, nonce: 'n1', at: 1 }) },
    })
    const autoCalls = (w: World) => (w.processRuns ?? []).filter(argv => argv.includes('/scripts/auto-run '))

    test('bindingOf parses a binding', () => {
      expect(bindingOf(JSON.stringify({ primary: DEPOT, nonce: 'n1', at: 1 }))).toEqual({ primary: DEPOT, nonce: 'n1' })
      expect(bindingOf('{}')).toBeNull()
      expect(bindingOf('not json')).toBeNull()
    })

    test('runDirFor keeps the session checkout inside the bound primary', () => {
      expect(runDirFor('/home/me/code/depot-wt', DEPOT, DEPOT)).toBe('/home/me/code/depot-wt')
      expect(runDirFor('/home/me/code/shop', '/home/me/code/shop', DEPOT)).toBe(DEPOT)
      expect(runDirFor('/home/me/code/shop', '/home/me/code/shop', null)).toBe('/home/me/code/shop')
    })

    test('a cd into another repository keeps auto-run calls in the bound primary', async ($, on) => {
      const SHOP = '/home/me/code/shop'
      const files: NonNullable<World['files']> = {
        ...autoFiles({ pending: 'compact' }),
        [BINDING]: { text: JSON.stringify({ primary: SHOP, nonce: 'n1', at: 1 }) },
        [DEPOT]: { text: '', kind: 'dir' },
      }
      const w: World = { ...SIGNED_IN, autoRuns: [], written: {}, processRuns: [], autoFile: files[AUTO] }
      let cwd = `${SHOP}/web`
      const clock = world(on, w)
      signedIn(on, files, undefined, SHOP, () => cwd)
      await $.session.start(START)
      cwd = DEPOT
      w.checkout = DEPOT
      w.primary = DEPOT
      await $.tool.call({ tool: 'Bash', command: `cd ${DEPOT}` } as never)
      const from = autoCalls(w).length
      await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
      await settle(clock)
      const after = autoCalls(w).slice(from)
      expect(after.length).toBeGreaterThan(0)
      expect(after.filter(argv => !argv.startsWith(`bash -c cd -- "$1" && shift && exec bash "$@" auto-run ${SHOP} `))).toEqual([])
    })

    test('reads the bound run from another repository (A2)', async ($, on) => {
      const files = bound({ pending: null, compactions: 3 })
      const w: World = { ...SIGNED_IN, autoRuns: [], written: {}, autoFile: files[DEPOT_AUTO] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await clock.advance(2_000)
      await settle(clock)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 3 compactions · 0 resumes/ })).toBeDefined()
    })

    test('a run that ended in the starting repository does not hide the active bound run', async ($, on) => {
      const files = { ...bound({ pending: null, compactions: 3 }), ...autoFiles({ active: false, stopped: 'done', compactions: 9 }) }
      const w: World = { ...SIGNED_IN, autoRuns: [], written: {}, autoFile: files[DEPOT_AUTO] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await clock.advance(2_000)
      await settle(clock)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 3 compactions · 0 resumes/ })).toBeDefined()
    })

    test('echoes the binding into the seen file', async ($, on) => {
      const files = bound({ pending: null })
      const w: World = { ...SIGNED_IN, autoRuns: [], written: {}, isPaneShut: true, autoFile: files[DEPOT_AUTO] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await clock.advance(2_000)
      await settle(clock)
      expect(JSON.parse(w.written?.[`${RUN_DIR}/sess-1.seen`] ?? 'null')).toEqual({ primary: DEPOT, nonce: 'n1' })
      files[BINDING]!.text = JSON.stringify({ primary: DEPOT, nonce: 'n2', at: 2 })
      await clock.advance(2_000)
      await settle(clock)
      expect(JSON.parse(w.written?.[`${RUN_DIR}/sess-1.seen`] ?? 'null')).toEqual({ primary: DEPOT, nonce: 'n2' })
    })

    test("books the bound run's compaction from another repository (A2)", async ($, on) => {
      const files = bound({ pending: 'compact' })
      const w: World = { ...SIGNED_IN, compacts: [], autoRuns: [], prompts: [], processRuns: [], written: {}, autoFileAt: { [DEPOT]: files[DEPOT_AUTO]! } }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
      await settle(clock)
      expect(autoCalls(w).length).toBeGreaterThan(0)
      for (const argv of autoCalls(w)) expect(argv.startsWith(IN_DEPOT)).toBe(true)
      expect(autoCalls(w).some(argv => argv.includes('--session sess-1 compacted'))).toBe(true)
    })

    test('rebinds the cleared session in the bound primary (A2)', async ($, on) => {
      const files = bound({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.' })
      const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], processRuns: [], written: {}, autoFileAt: { [DEPOT]: files[DEPOT_AUTO]! } }
      let seenAtRebind: string | undefined
      w.onAutoRun = word => {
        if (word === 'rebind') seenAtRebind = w.written?.[`${RUN_DIR}/sess-2.seen`]
      }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await settle(clock)
      expect(w.commands).toEqual(['/clear'])
      expect((JSON.parse(seenAtRebind ?? 'null') as { primary?: string } | null)?.primary).toBe(DEPOT)
      expect(autoCalls(w).some(argv => argv.startsWith(IN_DEPOT) && argv.includes('--session sess-2 rebind --to sess-2 --run legacy'))).toBe(true)
    })

    const DEPOT_RUNS = `${DEPOT}/.dforge/sdd/auto-run`
    const boundRuns = (own: Record<string, unknown>): NonNullable<World['files']> => ({
      [`${DEPOT_RUNS}/100-1-1.json`]: {
        text: autoFiles({ pending: null, runId: '100-1-1', startedAt: '2026-11-29T10:00:00Z', ...own })[AUTO]!.text,
        mtimeMs: 1,
      },
      [`${DEPOT_RUNS}/200-2-2.json`]: {
        text: autoFiles({ pending: null, runId: '200-2-2', session: 'sess-9', phase: 'plan', compactions: 7, startedAt: '2026-11-29T11:00:00Z' })[AUTO]!.text,
        mtimeMs: 1,
      },
      [BINDING]: { text: JSON.stringify({ primary: DEPOT, nonce: 'n1', at: 1 }) },
    })

    test("reads the session's run among the bound primary's run files", async ($, on) => {
      const files = boundRuns({ compactions: 3 })
      const w: World = { ...SIGNED_IN, files, autoRuns: [], written: {}, autoFile: files[`${DEPOT_RUNS}/100-1-1.json`] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await clock.advance(2_000)
      await settle(clock)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 3 compactions · 0 resumes/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Auto run · plan / })).toBeUndefined()
    })

    test("rebinds the cleared session to its run among the bound primary's run files", async ($, on) => {
      const files = boundRuns({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.' })
      const w: World = {
        ...SIGNED_IN, files, commands: [], autoRuns: [], prompts: [], processRuns: [], written: {},
        autoFileAt: { [DEPOT]: files[`${DEPOT_RUNS}/100-1-1.json`]! },
      }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await settle(clock)
      expect(w.commands).toEqual(['/clear'])
      expect(autoCalls(w).some(argv => argv.startsWith(IN_DEPOT) && argv.includes('--session sess-2 rebind --to sess-2 --run 100-1-1'))).toBe(true)
    })

    test('no binding leaves every call where it was', async ($, on) => {
      const WORKTREE = '/home/me/code/shop-wt'
      const files: NonNullable<World['files']> = { ...autoFiles(), [WORKTREE]: { text: '', kind: 'dir' as const } }
      const w: World = { ...SIGNED_IN, compacts: [], autoRuns: [], prompts: [], processRuns: [], written: {}, files, autoFile: files[AUTO], checkout: WORKTREE }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
      await settle(clock)
      expect(autoCalls(w).length).toBeGreaterThan(0)
      for (const argv of autoCalls(w)) expect(argv.startsWith(`bash -c cd -- "$1" && shift && exec bash "$@" auto-run ${WORKTREE} `)).toBe(true)
      expect(Object.keys(w.written ?? {}).filter(path => path.endsWith('.seen'))).toEqual([])
    })
  })

  test("runs auto-run from the primary when the session's checkout is gone", async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, compacts: [], autoRuns: [], prompts: [], processRuns: [], files, autoFile: files[AUTO], checkout: '/home/me/code/shop-wt' }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    await settle(clock)
    expect(w.autoRuns).toContain('--session sess-1 compacted')
    const calls = (w.processRuns ?? []).filter(argv => argv.includes('/scripts/auto-run '))
    expect(calls.length).toBeGreaterThan(0)
    for (const argv of calls) expect(argv.startsWith('bash -c cd -- "$1" && shift && exec bash "$@" auto-run /home/me/code/shop ')).toBe(true)
  })

  test('stays still without the sentinel, on an interrupted turn, or for another session', async ($, on) => {
    const w: World = { ...SIGNED_IN, commands: [], prompts: [] }
    const clock = world(on, w)
    const files = autoFiles()
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: true, turnId: 't2', reason: 'aborted' })
    files[AUTO] = autoFiles({ session: 'another' })[AUTO]!
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't3', reason: 'answer' })
    await settle(clock)
    expect(w.commands).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('waits while a subagent runs', async ($, on) => {
    const w: World = { ...SIGNED_IN, commands: [] }
    const clock = world(on, w)
    signedIn(on, autoFiles())
    await $.session.start(START)
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(5_000)
    await settle(clock)
    expect(w.commands).toEqual([])
  })

  test('waits for a turn that started first, then clears', async ($, on) => {
    const w: World = { ...SIGNED_IN, commands: [] }
    const clock = world(on, w)
    signedIn(on, autoFiles())
    await $.session.start(START)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await $.turn.start({ text: 'How is it going?', turnId: 't2' })
    await settle(clock)
    expect(w.commands).toEqual([])
    await $.turn.complete({ answer: 'Going well.', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await clock.advance(5_000)
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
  })

  test('tries a stage again when a read before it fails, without waiting for the watchdog', async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    // The armed stage's own read of the session id fails once.
    w.sessionIdFailures = 1
    await settle(clock)
    expect(w.commands).toEqual([])
    await clock.advance(5_000)
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(pendingOf(files)).toBeNull()
  })

  test('clears, binds the cleared session, sets its model and submits its first prompt', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: { model: 'sonnet', effort: 'high' } })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(w.autoRuns).toContain('--session sess-2 rebind --to sess-2 --run legacy')
    expect(w.autoRuns).toContain('--session sess-2 resumed')
    expect(w.prompts).toEqual(['Execute docs/plan.md.'])
    expect(pendingOf(files)).toBeNull()
  })

  describe('a model switch snapshot another session left', () => {
    const SNAP = '/home/me/.claude/dforge/sessions/saved-defaults/sess-0.json'
    const BEAT = '/home/me/.claude/dforge/sessions/cockpit/sess-0'
    const SNAPSHOT = { text: JSON.stringify({ session: 'sess-0', launchModel: 'sonnet', saved: { model: 'opus[1m]', modelSettings: null, effortLevel: 'max' } }) }
    // The clock starts at 1000 s: a beat at 700 is 300 s old, past the 180 s limit; one at 990 is alive.
    const startWith = async ($: Parameters<TestBody>[0], on: On, model: string, beat?: string) => {
      const files: NonNullable<World['files']> = { [SNAP]: SNAPSHOT, ...(beat === undefined ? {} : { [BEAT]: { text: beat } }) }
      const w: World = { ...SIGNED_IN, runs: [], toasts: [], files, userSettings: { model } }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await settle(clock)
      return w
    }
    const restores = (w: World) => w.runs?.filter(run => run.includes(' claude-restore ')) ?? []
    const drops = (w: World) => w.runs?.filter(run => run.includes(' drop-snapshot ')) ?? []
    const told = (w: World) => w.toasts?.filter(text => /snapshot/.test(text)) ?? []

    for (const beat of ['700\n', undefined])
      test(`restores the defaults of a session ${beat === undefined ? 'that left no heartbeat' : 'whose heartbeat is stale'} while its launch model is the default, then drops the snapshot`, async ($, on) => {
        const w = await startWith($, on, 'sonnet', beat)
        expect(restores(w)).toEqual([expect.stringContaining('claude-restore {"model":"opus[1m]","modelSettings":null,"effortLevel":"max"}')])
        expect(w.userSettings).toEqual({ model: 'opus[1m]', effortLevel: 'max' })
        expect(drops(w)).toEqual([expect.stringContaining('drop-snapshot sess-0')])
        expect(told(w)).toEqual([])
      })

    test('drops, saying so once, the snapshot of a dead session whose launch model is no longer the default', async ($, on) => {
      const w = await startWith($, on, 'haiku', '700\n')
      expect(restores(w)).toEqual([])
      expect(drops(w)).toEqual([expect.stringContaining('drop-snapshot sess-0')])
      expect(told(w)).toEqual(['dforge: dropped the model switch snapshot of session sess-0: your default model is no longer sonnet.'])
    })

    test('leaves the snapshot of a session that is still alive', async ($, on) => {
      const w = await startWith($, on, 'sonnet', '990\n')
      expect(restores(w)).toEqual([])
      expect(drops(w)).toEqual([])
      expect(told(w)).toEqual([])
    })

    for (const model of ['sonnet', 'haiku'])
      test(`says so when it cannot ${model === 'sonnet' ? 'put back the defaults of a dead session' : 'drop a stale snapshot'}`, async ($, on) => {
        const files: NonNullable<World['files']> = { [SNAP]: SNAPSHOT, [BEAT]: { text: '700\n' } }
        const w: World = { ...SIGNED_IN, runs: [], toasts: [], files, userSettings: { model }, isDforgeConfigRefusing: true }
        const clock = world(on, w)
        signedIn(on, files)
        await $.session.start(START)
        await settle(clock)
        expect(told(w)).toEqual([
          model === 'sonnet'
            ? 'dforge: could not put back the default model that session sess-0 switched from; it stays sonnet, and its snapshot is kept for the next session start to try again.'
            : 'dforge: could not drop the model switch snapshot of session sess-0, sess-0.json; the next session start tries again.',
        ])
      })

    for (const beat of ['', 'garbled\n'])
      test(`leaves the snapshot of a session whose heartbeat reads ${beat === '' ? 'empty' : 'malformed'}, which proves nothing about it`, async ($, on) => {
        const w = await startWith($, on, 'sonnet', beat)
        expect(restores(w)).toEqual([])
        expect(drops(w)).toEqual([])
      })

    test('leaves the snapshot of a session whose heartbeat exists but cannot be read', async ($, on) => {
      const unreadable = { get text(): string { throw new Error('EACCES: permission denied') } }
      const files: NonNullable<World['files']> = { [SNAP]: SNAPSHOT, [BEAT]: unreadable }
      const w: World = { ...SIGNED_IN, runs: [], toasts: [], files, userSettings: { model: 'sonnet' } }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await settle(clock)
      expect(restores(w)).toEqual([])
      expect(drops(w)).toEqual([])
    })
  })

  test('arms the watchdog when a read at the start fails', async ($, on) => {
    const written: Record<string, string> = {}
    const clock = world(on, { ...SIGNED_IN, written, isUsageFailing: true })
    signedIn(on, {})
    await $.session.start(START)
    await clock.advance(60_000)
    expect(written['/home/me/.claude/dforge/sessions/cockpit/sess-1']).toBe('1060\n')
  })

  test('reads again, at a slow poll tick, a session read whose step failed at the start', async ($, on) => {
    const w: World = { ...SIGNED_IN, isUsageFailing: true }
    const clock = world(on, w)
    signedIn(on, {})
    await $.session.start(START)
    w.isUsageFailing = false
    await clock.advance(12_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /284k of 650k ┃ handoff 465k/ })).toBeDefined()
  })

  test('a session step that fails on every read is retried alone, and the slow tick still refreshes the pane', async ($, on) => {
    const w: World = { ...SIGNED_IN, isUsageFailing: true, gitRuns: [] }
    const clock = world(on, w)
    signedIn(on, {})
    await $.session.start(START)
    const atStart = [...w.gitRuns!]
    await clock.advance(31_000)
    const later = w.gitRuns!.slice(atStart.length)
    expect(later.filter(run => run.includes(' status ')).length).toBeGreaterThanOrEqual(2)
    expect(later.filter(run => run.includes('--git-common-dir'))).toEqual([])
  })

  test("a main compaction clears the turn readings, a subagent's does not", async ($, on) => {
    const sets: unknown[] = []
    on('state.set', { plugin: 'dforge', key: 'turnTokens' } as never, ((_$: unknown, e: { value: unknown }, next: (e: unknown) => unknown) => {
      sets.push(e.value)
      return next(e)
    }) as never)
    world(on, { ...SIGNED_IN })
    signedIn(on, {})
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    const before = sets.length
    expect(before).toBeGreaterThan(0)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY], agentId: 'agent-1' } as never)
    expect(sets).toHaveLength(before)
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    expect(sets.slice(before)).toEqual([[]])
  })

  test('sends the cleared session\'s main-loop requests on the launch model and effort, writing no settings', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: { model: 'sonnet', effort: 'high' } })
    const userSettings = { model: 'opus[1m]', effortLevel: 'max' }
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], runs: [], userSettings, autoFile: files[AUTO] }
    const clock = world(on, w)
    const sent = sentSteps(on)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(w.runs?.filter(run => run.includes(' claude-restore '))).toEqual([])
    expect(w.userSettings).toEqual(userSettings)
    await drain($.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'max', messageCount: 1 }))
    await drain($.turn.step({ turnId: 't2', index: 1, model: 'claude-opus-5-5', effort: 'max', messageCount: 2, agentId: 'agent-1' }))
    expect(sent).toEqual([
      { model: 'sonnet', effort: 'high' },
      { model: 'claude-opus-5-5', effort: 'max', agentId: 'agent-1' },
    ])
  })

  test('keeps the launch model across a read that finds no run file', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: { model: 'sonnet', effort: 'high' } })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], runs: [], userSettings: { model: 'opus[1m]', effortLevel: 'max' }, autoFile: files[AUTO] }
    const clock = world(on, w)
    const sent = sentSteps(on)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    const kept = files[AUTO]!
    delete files[AUTO]
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    files[AUTO] = kept
    await drain($.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'max', messageCount: 1 }))
    expect(sent[sent.length - 1]).toEqual({ model: 'sonnet', effort: 'high' })
  })

  for (const how of ['/model', 'a stopped run', 'a stop the cockpit could not book'] as const) {
    test(`drops the launch model and effort after ${how}`, async ($, on) => {
      const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: { model: 'sonnet', effort: 'high' } })
      const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], runs: [], userSettings: { model: 'opus[1m]', effortLevel: 'max' }, autoFile: files[AUTO] }
      // The resume is neither confirmed nor booked as a failure, so the cockpit stops the run itself.
      if (how === 'a stop the cockpit could not book') w.autoRunExits = { resumed: 1, failure: 1 }
      const clock = world(on, w)
      const sent = sentSteps(on)
      signedIn(on, files)
      await $.session.start(START)
      await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await settle(clock)
      if (how === '/model') await $.command.run({ command: 'model' } as never)
      else {
        if (how === 'a stopped run') files[AUTO]!.text = JSON.stringify({ ...JSON.parse(files[AUTO]!.text), active: false, stopped: 'stopped' })
        else expect(w.autoRuns?.some(call => call.includes(' stop --reason '))).toBe(true)
        await $.tool.call({ tool: 'Bash', command: 'ls' })
      }
      await drain($.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'max', messageCount: 1 }))
      expect(sent[sent.length - 1]).toEqual({ model: 'claude-opus-5-5', effort: 'max' })
    })
  }

  test('leaves the requests and the settings alone when the clear sets no model', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: null })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], runs: [], userSettings: { model: 'opus[1m]' }, autoFile: files[AUTO] }
    const clock = world(on, w)
    const sent = sentSteps(on)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.runs?.filter(run => run.includes(' claude-restore '))).toEqual([])
    await drain($.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'max', messageCount: 1 }))
    expect(sent).toEqual([{ model: 'claude-opus-5-5', effort: 'max' }])
  })

  test('shows the cleared session\'s run at once', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.' })
    const w: World = { ...SIGNED_IN, commands: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Auto run · execute · 0 compactions/ })).toBeDefined()
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(await ui.find({ type: 'Text', text: /Auto run · execute/ })).toBeDefined()
  })

  test('run row shows mismatch', async ($, on) => {
    const files = autoFiles({ pending: null, version: '5.1.1', mismatch: { run: '5.1.1', root: 'R1', call: '5.2.0', callRoot: 'R2', at: '2026-01-01T00:00:00Z' } })
    world(on, { ...SIGNED_IN, autoFile: files[AUTO] })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^version mismatch — run 5\.1\.1, this call 5\.2\.0$/ })).toBeDefined()
  })

  test('run row drops the mismatch once a resume records the new version', async ($, on) => {
    const files = autoFiles({ pending: null, version: '5.2.0', mismatch: { run: '5.1.1', root: 'R1', call: '5.2.0', callRoot: 'R2', at: '2026-01-01T00:00:00Z' } })
    world(on, { ...SIGNED_IN, autoFile: files[AUTO] })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Auto run · execute/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /version mismatch/ })).toBeUndefined()
  })

  test('run row has no mismatch line without a recorded mismatch', async ($, on) => {
    const files = autoFiles({ pending: null })
    world(on, { ...SIGNED_IN, autoFile: files[AUTO] })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Auto run · execute/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /version mismatch/ })).toBeUndefined()
  })

  test('shows the compaction at once', async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, compacts: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    await settle(clock)
    expect(await ui.find({ type: 'Text', text: /Auto run · execute · 1 compaction · 0 resumes/ })).toBeDefined()
  })

  test('stops the run when the cleared session cannot be bound', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.' })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { rebind: 1 } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.autoRuns).toContain('--session sess-1 stop --reason the cleared session could not be bound')
    expect(w.prompts).toHaveLength(1)
    expect(w.prompts?.[0]).toMatch(/could not be bound/)
  })

  test('retries the first prompt after /clear without clearing again', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: null })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], submitFailures: 1 }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.prompts).toEqual([])
    expect(w.autoRuns?.filter(call => call.startsWith('--session sess-2 failure '))).toHaveLength(1)
    expect(pendingOf(files)).toBe('resume')
    await clock.advance(5_000)
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(w.prompts).toEqual(['Execute docs/plan.md.'])
    expect(w.autoRuns?.at(-1)).toBe('--session sess-2 resumed')
    expect(pendingOf(files)).toBeNull()
  })

  test('at the second failure, says so once and asks for the ending', async ($, on) => {
    const fetches: World['fetches'] = []
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, fetches, autoRuns: [], prompts: [], refusedCommands: ['clear'], autoRunExits: { failure: 5 }, autoFile: files[AUTO] }
    const clock = world(on, w)
    mock.store(on, { notifyUrl: WEBHOOK })
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(5_000)
    await settle(clock)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toHaveLength(1)
    expect(w.prompts).toHaveLength(1)
    expect(w.prompts?.[0]).toMatch(/auto run stopped/i)
    const titles = fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)
    expect(titles.filter(title => title === '⛔ Auto run stopped')).toHaveLength(1)
  })

  test('stops the run when a failure cannot be booked', async ($, on) => {
    const fetches: World['fetches'] = []
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, fetches, autoRuns: [], prompts: [], refusedCommands: ['clear'], autoRunExits: { failure: 1 }, autoFile: files[AUTO] }
    const clock = world(on, w)
    mock.store(on, { notifyUrl: WEBHOOK })
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(5_000)
    await settle(clock)
    expect(w.prompts?.filter(text => /could not book/.test(text))).toHaveLength(1)
    expect(w.autoRuns?.some(call => call.includes(' stop --reason '))).toBe(true)
    // The next read finds the file the stop wrote.
    await $.tool.call({ tool: 'Bash', command: 'true' })
    await settle(clock)
    const titles = fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)
    expect(titles.filter(title => title === '⛔ Auto run stopped')).toHaveLength(1)
  })

  test('says once that the run stopped when two reads of it overlap', async ($, on) => {
    const fetches: World['fetches'] = []
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, fetches, autoFile: files[AUTO] }
    const clock = world(on, w)
    mock.store(on, { notifyUrl: WEBHOOK })
    signedIn(on, files)
    await $.session.start(START)
    files[AUTO] = autoFiles({ pending: null, active: false, stopped: 'the person stopped it' })[AUTO]!
    await Promise.all([$.tool.call({ tool: 'Bash', command: 'true' }), $.tool.call({ tool: 'Bash', command: 'true' })])
    await settle(clock)
    const titles = fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)
    expect(titles.filter(title => title === '⛔ Auto run stopped')).toHaveLength(1)
  })

  test('books a compaction the engine made', async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [] }
    world(on, w)
    signedIn(on, autoFiles({ pending: null }))
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    expect(w.autoRuns).toContain('--session sess-1 compacted')
  })

  test('books no compaction another hook refused', async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [], isCompactVetoed: true }
    world(on, w)
    signedIn(on, autoFiles({ pending: null }))
    await $.session.start(START)
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    expect(w.autoRuns?.filter(call => call.includes(' compacted'))).toEqual([])
  })

  test("books the pane's Compact", async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [], compacts: [] }
    world(on, w)
    signedIn(on, autoFiles({ pending: null }))
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-compact' })
    expect(w.compacts).toHaveLength(1)
    expect(w.autoRuns).toEqual(['--session sess-1 compacted'])
  })

  test('books an engine compaction over a pending clear', async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [] }
    world(on, w)
    signedIn(on, autoFiles({ pending: 'clear' }))
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    expect(w.autoRuns).toEqual(['--session sess-1 compacted'])
  })

  test('switches by clearing: no compaction, the launch model, then the first prompt', async ($, on) => {
    const files = autoFiles({ phase: 'execute', pending: 'switch', resumePrompt: 'Continue `docs/plan.md` with dforge:executing-plans.', launch: { model: 'sonnet', effort: 'high' } })
    const w: World = { ...SIGNED_IN, compacts: [], commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Plan saved.\n\nAuto run: switching', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.compacts).toEqual([])
    expect(w.autoRuns?.filter(call => call.includes(' compacted'))).toEqual([])
    expect(w.autoRuns).toContain('--session sess-1 clear --phase')
    expect(w.autoRuns).toContain('--session sess-2 rebind --to sess-2 --run legacy')
    expect(w.commands).toEqual(['/clear'])
    expect(w.prompts).toEqual(['Continue `docs/plan.md` with dforge:executing-plans.'])
    expect(pendingOf(files)).toBeNull()
  })

  test('retries a failed switch clear, naming the switch in each failure', async ($, on) => {
    const files = autoFiles({ phase: 'execute', pending: 'switch', resumePrompt: 'Continue `docs/plan.md`.', launch: null })
    const w: World = { ...SIGNED_IN, compacts: [], commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { clear: 1 } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Plan saved.\n\nAuto run: switching', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    const failures = () => w.autoRuns?.filter(call => call.includes(' failure --reason the cockpit could not switch: the phase clear exited 1'))
    expect(failures()).toHaveLength(1)
    expect(w.compacts).toEqual([])
    expect(w.prompts).toEqual([])
    expect(pendingOf(files)).toBe('switch')
    await clock.advance(5_000)
    await settle(clock)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 clear --phase')).toHaveLength(2)
    expect(failures()).toHaveLength(2)
  })

  test('stops the run when a failed switch clear reaches the failure cap', async ($, on) => {
    const files = autoFiles({ phase: 'execute', pending: 'switch', resumePrompt: 'Continue `docs/plan.md`.', launch: null })
    const w: World = { ...SIGNED_IN, compacts: [], commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { clear: 1, failure: 5 } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Plan saved.\n\nAuto run: switching', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.autoRuns?.filter(call => call.includes(' failure --reason the cockpit could not switch: '))).toHaveLength(1)
    expect(w.prompts).toHaveLength(1)
    expect(w.prompts?.[0]).toMatch(/auto run stopped/i)
    expect(pendingOf(files)).toBeNull()
  })

  test('books an engine compaction over a pending switch', async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [] }
    world(on, w)
    signedIn(on, autoFiles({ pending: 'switch' }))
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    expect(w.autoRuns).toEqual(['--session sess-1 compacted'])
  })

  test('books nothing without a run', async ($, on) => {
    const w: World = { ...SIGNED_IN, autoRuns: [] }
    world(on, w)
    signedIn(on, {})
    await $.session.start(START)
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    expect(w.autoRuns).toEqual([])
  })

  test('writes the heartbeat at the start and on every watchdog tick', async ($, on) => {
    const written: Record<string, string> = {}
    const clock = world(on, { ...SIGNED_IN, written })
    signedIn(on, {})
    await $.session.start(START)
    expect(written['/home/me/.claude/dforge/sessions/cockpit/sess-1']).toBe('1000\n')
    await clock.advance(60_000)
    expect(written['/home/me/.claude/dforge/sessions/cockpit/sess-1']).toBe('1060\n')
  })

  test('books a failure once background work has deferred a stage for 30 minutes', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(1_795_000)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual([])
    await clock.advance(10_000)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual(['--session sess-1 failure --reason a background launch kept the clear waiting 30 minutes'])
    expect(w.commands).toEqual([])
  })

  test('a dev server left running in the background defers no stage', async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], autoFile: files[AUTO], tools: { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7k2' }, text: 'Running in the background' }) } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
  })

  test('a live turn restarts the deferral, so the cap counts background work alone', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await $.turn.start({ text: 'How is Task 4 going?', turnId: 't2' })
    await clock.advance(1_795_000)
    await $.turn.complete({ answer: 'Still running.', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await clock.advance(10_000)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual([])
    expect(w.commands).toEqual([])
  })

  for (const [code, prompt] of [
    [5, 'The auto run stopped: the cockpit could not clear twice. End as reference/auto-run.md §Stopping says.'],
    [1, 'The auto run stopped: a background launch kept the clear waiting 30 minutes, and the failure could not be booked (exit 1). End as reference/auto-run.md §Stopping says.'],
  ] as const) {
    test(`ends the run when the deferral cap's failure exits ${code}`, { timeoutMs: 30_000 }, async ($, on) => {
      const files = autoFiles()
      const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { failure: code } }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.agent.spawn({
        tool_use_id: 'toolu_1',
        prompt: 'Implement task 4',
        description: 'Task 4',
        subagentType: 'dforge:impl-sonnet-low',
        provider: { plugin: 'dforge', tier: 'user' },
        parentModel: 'claude-opus-5-5',
        background: true,
        fork: false,
      })
      await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await settle(clock)
      await clock.advance(1_805_000)
      expect(w.prompts).toEqual([expect.stringMatching(RECONCILE_PROMPT), prompt])
      expect(w.commands).toEqual([])
      if (code === 1) {
        expect(w.autoRuns).toContain('--session sess-1 stop --reason a background launch kept the clear waiting 30 minutes, and the failure could not be booked (exit 1)')
      }
    })
  }

  test("starts a new run's deferral afresh after the last one stopped", { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(1_740_000)
    files[AUTO]!.text = autoFiles({ active: false, pending: null })[AUTO]!.text
    await clock.advance(10_000)
    files[AUTO]!.text = autoFiles()[AUTO]!.text
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await settle(clock)
    await clock.advance(120_000)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual([])
  })

  test('nudges a stalled run, and again only once its last nudge is as old', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(180_000)
    expect(w.prompts).toEqual([])
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 stalled')).toHaveLength(1)
    expect(w.prompts).toEqual([
      expect.stringMatching(/^The auto run stalled: the last turn ended without its sentinel line\. Run `bash "[^"]*\/scripts\/auto-run" status`, continue the phase it names, and end the turn as reference\/auto-run\.md §Ending a turn says\.$/),
    ])
    await clock.advance(180_000)
    expect(w.prompts).toHaveLength(1)
    await clock.advance(60_000)
    expect(w.prompts).toHaveLength(2)
  })

  test('books no stall once the session has ended', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    on('session.end', (_$, e) => e as never)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await $.session.end({ reason: 'other', sessionId: 'sess-1', resume: { id: 'sess-1' } })
    await clock.advance(300_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('keeps the heartbeat and the watchdog across a /clear', async ($, on) => {
    const files = autoFiles({ pending: null })
    const written: Record<string, string> = {}
    const w: World = { ...SIGNED_IN, written, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    on('session.end', (_$, e) => e as never)
    signedIn(on, files)
    await $.session.start(START)
    await clock.advance(120_000)
    await $.session.end({ reason: 'clear', sessionId: 'sess-1', resume: { id: 'sess-1' } })
    w.sessionId = 'sess-2'
    files[AUTO]!.text = files[AUTO]!.text.replace('"session":"sess-1"', '"session":"sess-2"')
    await clock.advance(60_000)
    expect(written['/home/me/.claude/dforge/sessions/cockpit/sess-2']).toBe('1180\n')
    // The stall grace starts again at the clear, not at the process's start.
    await clock.advance(120_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-2 stalled')).toHaveLength(1)
  })

  test('nudges a run whose turn failed', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await clock.advance(240_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
    expect(w.prompts).toHaveLength(1)
  })

  // The session-start record that names the transcript, and the transcript.
  const API_ERROR_TEXT = API_ERROR_RECORDS.map(one => JSON.stringify(one)).join('\n') + '\n'
  const byId = () => ({ '/home/me/.claude/dforge/sessions/by-id/sess-1.json': { text: JSON.stringify({ session_id: 'sess-1', transcript_path: '/home/me/.claude/projects/p/sess-1.jsonl' }) } })

  test('api-error ending re-prompts', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 api-error')).toHaveLength(1)
    expect(w.prompts).toEqual([expect.stringMatching(/^The last turn ended on an API error\. Run `bash "[^"]*\/scripts\/auto-run" status`/)])
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
  })

  test('empty answer stays a stall', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: `${JSON.stringify(API_ERROR_RECORDS[0])}\n` }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(240_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
    expect(w.autoRuns?.filter(call => call.includes(' api-error'))).toEqual([])
  })

  test('answer clears api errors', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await clock.advance(60_000)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await $.turn.complete({ answer: 'Task 4: complete.', durationMs: 1, isAborted: false, turnId: 't3', reason: 'answer' })
    expect(w.autoRuns?.filter(call => call === '--session sess-1 api-error --clear')).toHaveLength(1)
  })

  test('books an API error when the transcript ends in a null line', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: `${API_ERROR_TEXT}null\n` }
    world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    expect(w.autoRuns?.filter(call => call === '--session sess-1 api-error')).toHaveLength(1)
  })

  const apiErrorPrompts = (w: World) => (w.prompts ?? []).filter(text => text.startsWith('The last turn ended on an API error'))

  test('stop auto cancels the api-error retry', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    expect(w.autoRuns?.filter(call => call === '--session sess-1 api-error')).toHaveLength(1)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-stop-auto' })
    await clock.advance(60_000)
    expect(apiErrorPrompts(w)).toEqual([])
  })

  test('an ended session sends no API-error prompt', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    on('session.end', (_$, e) => e as never)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await $.session.end({ reason: 'other', sessionId: 'sess-1' } as never)
    await clock.advance(60_000)
    expect(apiErrorPrompts(w)).toEqual([])
  })

  test('a clear end keeps the API-error retry', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    on('session.end', (_$, e) => e as never)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await $.session.end({ reason: 'clear', sessionId: 'sess-1' } as never)
    await clock.advance(60_000)
    expect(apiErrorPrompts(w)).not.toEqual([])
  })

  test('an answer inside the retry wait cancels the API-error prompt', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    await clock.advance(60_000)
    expect(apiErrorPrompts(w)).toEqual([])
  })

  test('api-error retry skips a run stopped meanwhile', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), ...byId() }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], transcript: API_ERROR_TEXT }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    files[AUTO]!.text = JSON.stringify({ ...JSON.parse(files[AUTO]!.text), active: false, stopped: 'stopped from another terminal' })
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 api-error')).toHaveLength(1)
    expect(apiErrorPrompts(w)).toEqual([])
  })

  test("a subagent's approval after a failed turn leaves the turn ended", async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    on('tool.check', () => ({ decision: 'ask' }))
    await $.session.start(START)
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement task 4', description: 'Task 4', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'error' })
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
    await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    await clock.advance(240_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
  })

  test("a subagent's approvals around an Esc leave the turn interrupted", async ($, on) => {
    world(on, { tokens: 50_000 })
    on('tool.check', () => ({ decision: 'ask' }))
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement task 4', description: 'Task 4', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await $.tool.check({ tool: 'Bash', input: { command: 'ls -a' }, tool_use_id: 'toolu_10', agentId: 'agent-1' })
    await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
    await $.tool.call({ tool: 'Bash', command: 'ls -a', tool_use_id: 'toolu_10', agentId: 'agent-1' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^■ interrupted · 1 agent still running/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /running \d/ })).toBeUndefined()
  })

  test('leaves the run to the owner after an Esc', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await clock.advance(600_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('carries the run on after a /compact that cut its turn', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    await clock.advance(240_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 stalled')).toHaveLength(1)
    expect(w.prompts).toHaveLength(1)
  })

  test('carries the run on when the cut turn ends after its /compact', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await clock.advance(240_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 stalled')).toHaveLength(1)
    expect(w.prompts).toHaveLength(1)
  })

  test('carries the run on when a /compact starts while its cut turn is ending', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    // The engine enters the compaction's hook while the turn's end is still
    // being handled: held here at the handler's first read after the turn
    // stopped counting as live, before it records how the turn ended.
    let open = () => {}
    w.sessionIdGate = new Promise<void>(resolve => {
      open = resolve
    })
    const ended = $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await settle(clock)
    const compacted = $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    await settle(clock)
    open()
    await Promise.all([ended, compacted])
    await clock.advance(240_000)
    expect(w.autoRuns?.filter(call => call === '--session sess-1 stalled')).toHaveLength(1)
    expect(w.prompts).toHaveLength(1)
  })

  test('leaves the run to the owner when a /compact follows an Esc later', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await clock.advance(6_000)
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    await clock.advance(600_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  for (const when of ['while its compaction runs', 'once its compaction has ended'] as const) {
    test(`draws a turn a /compact cut as idle ${when}`, async ($, on) => {
      const files = autoFiles({ pending: null })
      const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], compactMs: 30_000 }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
      const compacted = $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
      await settle(clock)
      if (when === 'once its compaction has ended') {
        await clock.advance(30_000)
        await compacted
      }
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /^○ idle/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^■ interrupted/ })).toBeUndefined()
      await clock.advance(30_000)
      await compacted
    })
  }

  test('draws an Esc as interrupted after a later /compact', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await clock.advance(6_000)
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^■ interrupted/ })).toBeDefined()
  })

  test('draws a turn a /compact cut as interrupted when no run is bound', async ($, on) => {
    world(on, { ...SIGNED_IN })
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3', durationMs: 1, isAborted: true, turnId: 't1', reason: 'aborted' })
    await $.session.compact({ trigger: 'manual', messages: [SUMMARY] })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^■ interrupted/ })).toBeDefined()
  })

  test('leaves the run alone while a subagent runs', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 4',
      description: 'Task 4',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: true,
      fork: false,
    })
    await $.turn.complete({ answer: 'Waiting for Task 4.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(600_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('ends the run at the stall that stops it', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { stalled: 5 } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(240_000)
    expect(w.prompts).toEqual(['The auto run stopped: 3 stalls without a completed task. End as reference/auto-run.md §Stopping says.'])
  })

  test('arms a pending stage that no timer holds', async ($, on) => {
    const files = autoFiles({ pending: 'clear' })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(240_000)
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(pendingOf(files)).toBeNull()
  })

  test('resubmits the first prompt of a pending resume that no timer holds', async ($, on) => {
    const files = autoFiles({ pending: 'resume', resumePrompt: 'Execute docs/plan.md.', launch: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(240_000)
    await settle(clock)
    expect(w.prompts).toEqual(['Execute docs/plan.md.'])
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.autoRuns).toContain('--session sess-1 resumed')
    expect(pendingOf(files)).toBeNull()
  })

  test('nudges a bound run in a session that has had no turn yet', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await clock.advance(180_000)
    expect(w.prompts).toEqual([])
    await clock.advance(60_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
    expect(w.prompts).toHaveLength(1)
  })

  test('recovers a cleared session whose first prompt started no turn', async ($, on) => {
    const files = autoFiles({ pending: 'clear', resumePrompt: 'Execute docs/plan.md.', launch: null })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    expect(w.prompts).toEqual(['Execute docs/plan.md.'])
    await clock.advance(240_000)
    expect(w.autoRuns).toContain('--session sess-2 stalled')
    expect(w.prompts).toHaveLength(2)
  })

  test('waits STALL_MS after a stage before it nudges', async ($, on) => {
    const files = autoFiles({ pending: 'clear' })
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(240_000)
    await settle(clock)
    expect(w.commands).toEqual(['/clear'])
    expect(w.prompts).toHaveLength(1)
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    await clock.advance(120_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toHaveLength(1)
  })

  test('leaves the run alone while a background shell runs', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b9w1' }, text: 'Running in the background' }) } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true } as never)
    await $.turn.complete({ answer: 'Waiting for the tests.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(600_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('a dev server in the background does not hide a stall', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b9w1' }, text: 'Running in the background' }) } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.turn.complete({ answer: 'The server is up.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(600_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
  })

  test('a background agent alone holds a bound run, and its ending frees the run', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await spawnTask4($)
    await $.turn.complete({ answer: 'Waiting for the implementer.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(1_100_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
    await $.turn.complete({ answer: 'Done.', durationMs: 1, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    await clock.advance(60_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toHaveLength(1)
  })

  test('a bare sleep timer alone never draws a reconcile prompt', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles({ pending: null })
    const bash = { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'qa1' }, text: 'Running in the background' }) }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: bash }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'sleep 3600', run_in_background: true } as never)
    await $.turn.complete({ answer: 'Waiting for QA.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(2_600_000)
    expect(w.prompts?.filter(text => /^Background work has run/.test(text))).toEqual([])
  })

  for (const holder of ['agent', 'shell'] as const) {
    test(`submits one reconcile prompt when a background ${holder} alone holds a bound run for 20 minutes`, { timeoutMs: 30_000 }, async ($, on) => {
      const files = autoFiles({ pending: null })
      const bash = { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b9w1' }, text: 'Running in the background' }) }
      const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: bash }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      if (holder === 'agent') await spawnTask4($)
      else await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true } as never)
      await $.turn.complete({ answer: 'Waiting for the implementer.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await clock.advance(1_200_000)
      expect(w.prompts).toEqual([])
      await clock.advance(60_000)
      expect(w.prompts).toEqual([expect.stringMatching(RECONCILE_PROMPT)])
      await clock.advance(1_200_000)
      expect(w.prompts).toHaveLength(1)
      await clock.advance(60_000)
      expect(w.prompts).toHaveLength(2)
      expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    })
  }

  test('counts the reconcile prompts afresh in the session a resume carries the process into', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    on('session.end', (_$, e) => e as never)
    signedIn(on, files)
    await $.session.start(START)
    await spawnTask4($)
    // No sentinel: the pending clear is never armed, so only the reconcile cap can fail it.
    await $.turn.complete({ answer: 'Waiting for the implementer.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    const reconciles = () => w.prompts?.filter(text => RECONCILE_PROMPT.test(text)).length
    await clock.advance(2_600_000)
    expect(reconciles()).toBe(2)
    await $.session.end({ reason: 'resume', sessionId: 'sess-1', resume: { id: 'sess-1' } })
    w.sessionId = 'sess-2'
    files[AUTO]!.text = files[AUTO]!.text.replace('"session":"sess-1"', '"session":"sess-2"')
    await clock.advance(2_600_000)
    expect(reconciles()).toBe(4)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual([])
  })

  test('reconcile books total', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles({ pending: null })
    const bash = { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b9w1' }, text: 'Running in the background' }) }
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: bash }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true } as never)
    await $.turn.complete({ answer: 'Waiting for the tests.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    const booked = () => w.autoRuns?.filter(call => call.includes(' total ')) ?? []
    await clock.advance(1_200_000)
    expect(booked()).toEqual([])
    await clock.advance(60_000)
    expect(w.prompts).toEqual([expect.stringMatching(RECONCILE_PROMPT)])
    expect(booked()).toEqual(['--session sess-1 total reconcilePrompts'])
  })

  test('submits no reconcile prompt outside an auto run', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles({ active: false, pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await spawnTask4($)
    await $.turn.complete({ answer: 'Waiting for the implementer.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(1_500_000)
    expect(w.prompts).toEqual([])
  })

  test('submits no reconcile prompt while a turn is live', { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await spawnTask4($)
    await $.turn.complete({ answer: 'Waiting for the implementer.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await $.turn.start({ text: 'How is Task 4 going?', turnId: 't2' })
    await clock.advance(1_500_000)
    expect(w.prompts).toEqual([])
  })

  test("a pending stage's reconcile prompt comes before its 30-minute failure", { timeoutMs: 30_000 }, async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await spawnTask4($)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(1_265_000)
    expect(w.prompts).toEqual([expect.stringMatching(RECONCILE_PROMPT)])
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toEqual([])
    await clock.advance(545_000)
    expect(w.autoRuns?.filter(call => call.includes(' failure '))).toHaveLength(1)
    expect(w.commands).toEqual([])
  })

  test('leaves the run alone while a turn runs', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await $.turn.start({ text: 'Continue.', turnId: 't2' })
    await clock.advance(600_000)
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
    expect(w.prompts).toEqual([])
  })

  test('arms nothing while a stage runs, a long clear included', async ($, on) => {
    const files = autoFiles()
    const w: World = { ...SIGNED_IN, commands: [], autoRuns: [], prompts: [], autoFile: files[AUTO], commandMs: 240_000 }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: SENTINEL, durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle(clock)
    await clock.advance(250_000)
    expect(w.commands).toEqual(['/clear'])
    expect(w.autoRuns?.filter(call => call.includes(' stalled'))).toEqual([])
  })

  test('after a stalled call that fails, waits STALL_MS before the next', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], autoRunExits: { stalled: 1 } }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    const stalls = () => w.autoRuns?.filter(call => call === '--session sess-1 stalled').length
    await clock.advance(240_000)
    expect(stalls()).toBe(1)
    await clock.advance(180_000)
    expect(stalls()).toBe(1)
    await clock.advance(60_000)
    expect(stalls()).toBe(2)
    expect(w.prompts).toEqual([])
  })

  test('a heartbeat that fails leaves the rest of the tick to run', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(180_000)
    // The tick at 240 s: its heartbeat's session id read fails once.
    w.sessionIdFailures = 1
    await clock.advance(60_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
  })

  test('submits no stall prompt once a turn has started during the stalled call', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.turn.complete({ answer: 'Task 3: complete.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    // The activity read before the call was idle; the person's prompt starts a
    // turn while scripts/auto-run books the stall, so only the turn guard
    // holds the stall prompt back.
    w.onAutoRun = word => (word === 'stalled' ? $.turn.start({ text: 'Continue.', turnId: 't2' }) : undefined)
    await clock.advance(240_000)
    expect(w.autoRuns).toContain('--session sess-1 stalled')
    expect(w.prompts).toEqual([])
  })

  test('reads a run only for its session, and its sentinel only as the last line', () => {
    const text = autoFiles({ session: 'b', launch: { model: 'sonnet', effort: 'high' } })[AUTO]!.text
    expect(autoRunFor(text, 'b')?.launch).toEqual({ model: 'sonnet', effort: 'high' })
    expect(autoRunFor(text, 'b')?.plan).toBe('docs/plan.md')
    expect(autoRunFor(text, 'b')?.stalledAt).toBeNull()
    expect(autoRunFor(autoFiles({ session: 'b', stalledAt: 1240 })[AUTO]!.text, 'b')?.stalledAt).toBe(1240)
    expect(autoRunFor(text, 'a')).toBeNull()
    expect(autoRunFor('not json', 'b')).toBeNull()
    expect(endsOnSentinel('x\n\nAuto run: clearing  \n\n', 'clear')).toBe(true)
    expect(endsOnSentinel('Auto run: clearing\nmore', 'clear')).toBe(false)
    expect(endsOnSentinel('Auto run: clearing', 'switch')).toBe(false)
    expect(endsOnSentinel('Auto run: switching', 'switch')).toBe(true)
    expect(endsOnSentinel('Auto run: compacting', 'compact')).toBe(false)
    expect(endsOnSentinel('Auto run: clearing', null)).toBe(false)
  })
})

// The handoff note an auto run gets at the limit of its phase's line; the rows
// of every phase are in auto-run-handoff-only.acceptance.test.ts.

describe('auto run budget note', () => {
  const noteFor = (tokens: string, limit: string) =>
    `dforge: budget: ${tokens} of ${limit} — handoff. Finish the step in hand, record it, then hand off as reference/auto-run.md §Clears says.`
  const said = ($: Parameters<TestBody>[0], text: string) =>
    $.session.append({ message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text }] }, door: 'response', origin: { kind: 'model' }, uuid: 'fm-1' } as never)
  const begin = async ($: Parameters<TestBody>[0], on: On, fields: Record<string, unknown> = {}, more: Partial<World> = {}) => {
    const files = autoFiles({ pending: null, phase: 'execute', ...fields })
    const notes: string[] = []
    const w: World = {
      ...SIGNED_IN,
      tokens: 310_000,
      window: 1_000_000,
      settings: { autoCompactWindow: 800_000 },
      notes,
      compacts: [],
      autoRuns: [],
      prompts: [],
      autoFile: files[AUTO],
      ...more,
    }
    const clock = world(on, w)
    signedIn(on, { ...files, ...configured({ handoffTokens: 300_000 }) })
    await $.session.start(START)
    const sent = () => notes.filter(text => text.startsWith('dforge: budget:'))
    return { w, files, clock, sent }
  }
  const bash = ($: Parameters<TestBody>[0]) => $.tool.call({ tool: 'Bash', command: 'ls' })

  test('a compaction re-arms the note, and no note names a compaction (A11)', async ($, on) => {
    const { w, clock, sent } = await begin($, on)
    await bash($)
    expect(sent()).toEqual([noteFor('310k', '300k')])
    await $.session.compact({ trigger: 'auto', messages: [SUMMARY] })
    await settle(clock)
    w.tokens = 305_000
    await bash($)
    expect(sent()).toEqual([noteFor('310k', '300k'), noteFor('305k', '300k')])
    for (const text of sent()) expect(text).not.toMatch(/compact/i)
  })

  test('below the limit nothing is appended or booked (A14)', async ($, on) => {
    const { files, sent } = await begin($, on, {}, { tokens: 290_000 })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await bash($)
    expect(sent()).toEqual([])
    expect(pendingOf(files)).toBeNull()
  })

  test('outside an auto run fast mode gets no note at any size (A14)', async ($, on) => {
    const notes: string[] = []
    const w: World = { ...SIGNED_IN, tokens: 400_000, window: 1_000_000, notes }
    world(on, w)
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await said($, 'Process: fast — a one-line fix')
    w.tokens = 900_000
    await bash($)
    expect(notes.filter(text => text.startsWith('dforge: budget:'))).toEqual([])
  })
})

describe('auto run in the pane', () => {
  // Window 1,000,000 and autoCompactWindow 800,000 with handoffTokens 300,000:
  // the task budget is 300,000, hard 375,000, the final-phase limit 680,000 and
  // 150% of the computed task budget (604,000) is capped at that limit.
  test('runLimits gives the limit of the line each phase prints', () => {
    const open = { isTail: false, isDone: false }
    const tail = { isTail: true, isDone: false }
    const done = { isTail: true, isDone: true }
    const of = (phase: string, plan: { isTail: boolean; isDone: boolean }, isRelaxed: boolean) => runLimits(phase, plan, isRelaxed, 300_000, 1_000_000, 800_000)
    for (const phase of ['spec', 'plan', 'finish']) expect(of(phase, open, false)).toEqual({ limit: 375_000, note: 375_000, hard: null })
    expect(of('execute', open, false)).toEqual({ limit: 300_000, note: 300_000, hard: null })
    expect(of('execute', tail, false)).toEqual({ limit: 300_000, note: null, hard: 375_000 })
    expect(of('execute', { isTail: false, isDone: true }, false)).toEqual({ limit: 300_000, note: null, hard: 375_000 })
    for (const plan of [open, tail, done]) expect(of('final', plan, false)).toEqual({ limit: 300_000, note: null, hard: 375_000 })
    for (const phase of ['spec', 'plan']) expect(of(phase, open, true)).toEqual({ limit: 680_000, note: 680_000, hard: null })
    expect(of('execute', open, true)).toEqual({ limit: 680_000, note: 680_000, hard: null })
    expect(of('execute', tail, true)).toEqual({ limit: 680_000, note: 680_000, hard: null })
    expect(of('execute', done, true)).toEqual({ limit: 680_000, note: null, hard: null })
    for (const phase of ['final', 'finish']) expect(of(phase, open, true)).toEqual({ limit: 680_000, note: null, hard: null })
    // A computed budget small enough that 150% of it stays under the final-phase limit.
    expect(runLimits('plan', open, true, 0, 300_000)).toEqual({ limit: 208_500, note: 208_500, hard: null })
    // Strict spec and plan follow the configured budget's hard limit, relaxed ones the computed budget.
    expect(runLimits('plan', open, false, 200_000, 1_000_000, 800_000)).toEqual({ limit: 250_000, note: 250_000, hard: null })
    expect(runLimits('plan', open, true, 200_000, 1_000_000, 800_000)).toEqual({ limit: 680_000, note: 680_000, hard: null })
  })

  test('hardFor is the lower of 125% and the compaction point less 40k', () => {
    expect(hardFor(300_000, 1_000_000, 800_000)).toBe(375_000)
    expect(hardFor(465_000, 1_000_000, 500_000)).toBe(465_000)
    expect(hardFor(100_000, 1_000_000, 800_000)).toBe(125_000)
  })

  test('shows the run and stops it from the pane', async ($, on) => {
    const files = autoFiles({ pending: null, compactions: 2 })
    const w: World = { ...SIGNED_IN, autoRuns: [], autoFile: files[AUTO] }
    world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Auto run · execute · 2 compactions · 0 resumes/ })).toBeDefined()
    await ui.press({ key: 'pane-stop-auto' })
    expect(w.autoRuns).toContain('--session sess-1 stop --reason owner pressed Stop auto')
  })

  test('hides Hand off while a run is active and brings it back when the run stops', async ($, on) => {
    const files = autoFiles({ pending: null })
    const w: World = { ...SIGNED_IN, tokens: 470_000, autoRuns: [], autoFile: files[AUTO] }
    world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'pane-stop-auto' })).toBeDefined()
    expect(await ui.find({ key: 'pane-handoff' })).toBeUndefined()
    await ui.press({ key: 'pane-stop-auto' })
    expect(await ui.find({ key: 'pane-stop-auto' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Auto run ·/ })).toBeUndefined()
    expect(await ui.find({ key: 'pane-handoff' })).toBeDefined()
  })

  test('hides Resume while a run is active and brings it back when the run stops', async ($, on) => {
    const files: NonNullable<World['files']> = { ...autoFiles({ pending: null }), '/home/me/code/shop/.dforge/handoff/stored.md': { text: RESUMABLE, mtimeMs: 900_000 } }
    const w: World = { ...SIGNED_IN, files, autoRuns: [], autoFile: files[AUTO] }
    const clock = world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'pane-stop-auto' })).toBeDefined()
    expect(await ui.find({ key: 'pane-resume' })).toBeUndefined()
    await ui.press({ key: 'pane-stop-auto' })
    await settle(clock)
    expect(await ui.find({ key: 'pane-stop-auto' })).toBeUndefined()
    expect(await ui.find({ key: 'pane-resume' })).toBeDefined()
  })

  test('says the handoff budget again after a run that stopped', async ($, on) => {
    const fetches: World['fetches'] = []
    const w: World = { tokens: 100_000, env: { HOME: '/home/me' }, fetches }
    const clock = world(on, w)
    mock.store(on, { notifyUrl: WEBHOOK })
    const files: NonNullable<World['files']> = {}
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    w.tokens = 470_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await clock.advance(1)
    const sent = () => fetches.filter(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title === '🔶 Handoff budget reached').length
    expect(sent()).toBe(1)
    files[AUTO] = autoFiles({ pending: null })[AUTO]!
    w.tokens = 100_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    files[AUTO] = autoFiles({ pending: null, active: false })[AUTO]!
    w.tokens = 470_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await clock.advance(1)
    expect(sent()).toBe(2)
  })

  test('a session resumed over budget alerts again', async ($, on) => {
    const fetches: World['fetches'] = []
    const w: World = { tokens: 100_000, env: { HOME: '/home/me' }, fetches }
    const clock = world(on, w)
    mock.store(on, { notifyUrl: WEBHOOK })
    signedIn(on, {})
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    w.tokens = 470_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await clock.advance(1)
    const sent = () => fetches.filter(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title === '🔶 Handoff budget reached').length
    expect(sent()).toBe(1)
    w.sessionId = 'sess-2'
    await clock.advance(10_000)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await clock.advance(1)
    expect(sent()).toBe(2)
  })

  test("picks up a run started during the turn, and sends the run's note in place of the attended one", async ($, on) => {
    const notes: string[] = []
    world(on, { ...SIGNED_IN, tokens: 470_000, notes })
    const files: NonNullable<World['files']> = {}
    signedIn(on, files)
    await $.session.start(START)
    files[AUTO] = autoFiles({ pending: null })[AUTO]!
    // The run starts through a Bash call to scripts/auto-run, which is where the file is read.
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    expect(notes).toEqual(['dforge: budget: 470k of 465k — handoff. Finish the step in hand, record it, then hand off as reference/auto-run.md §Clears says.'])
  })

  for (const [beat, isNamed] of [[undefined, true], ['700\n', true], ['950\n', false]] as const)
    test(`${isNamed ? 'names' : 'does not name'} auto-run stop --stale for a run whose owner ${beat === undefined ? 'left no heartbeat' : `last beat at ${beat.trim()} s, the clock at 1000 s`}`, async ($, on) => {
      const files: NonNullable<World['files']> = {
        ...autoFiles({ session: 'sess-old', pending: null }),
        ...(beat === undefined ? {} : { '/home/me/.claude/dforge/sessions/cockpit/sess-old': { text: beat } }),
      }
      world(on, { ...SIGNED_IN, files })
      signedIn(on, files)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      const line = await ui.find({ type: 'Text', text: /auto run left by a closed session — run scripts\/auto-run stop --stale/ })
      if (isNamed) expect(line).toBeDefined()
      else expect(line).toBeUndefined()
    })

  test('a run left by a closed session has a button that stops it', async ($, on) => {
    const files: NonNullable<World['files']> = autoFiles({ session: 'sess-old', pending: null })
    const w: World = { ...SIGNED_IN, files, autoRuns: [] }
    world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-stop-stale' })
    expect(w.autoRuns).toContain('--session sess-1 stop --stale')
  })

  describe('several runs in one repository', () => {
    const RUNS = '/home/me/code/shop/.dforge/sdd/auto-run'
    const BEATS = '/home/me/.claude/dforge/sessions/cockpit'
    const runFile = (id: string, fields: Record<string, unknown>, mtimeMs = 1): NonNullable<World['files']> => ({
      [`${RUNS}/${id}.json`]: { text: autoFiles({ pending: null, runId: id, startedAt: '2026-11-29T10:00:00Z', ...fields })[AUTO]!.text, mtimeMs },
    })
    const runReads = (reads: string[]) => reads.filter(path => path.startsWith(`${RUNS}/`))

    test("autoRunPick takes the session's active run, else its latest", () => {
      const at = (name: string, fields: Record<string, unknown>) => ({ path: `${RUNS}/${name}.json`, text: JSON.stringify(fields) })
      const first = at('a', { session: 'sess-1', active: true, startedAt: '2026-11-29T10:00:00Z' })
      const stopped = at('b', { session: 'sess-1', active: false, startedAt: '2026-11-29T11:00:00Z' })
      const third = at('c', { session: 'sess-2', active: true, startedAt: '2026-11-29T09:00:00Z' })
      const older = at('d', { session: 'sess-1', active: false, startedAt: '2026-11-29T08:00:00Z' })
      const broken = { path: `${RUNS}/e.json`, text: 'not json' }
      expect(autoRunPick([broken, stopped, first, third], 'sess-1')).toEqual(first)
      expect(autoRunPick([first, stopped, third], 'sess-2')).toEqual(third)
      expect(autoRunPick([first, stopped, third], 'sess-3')).toBeNull()
      expect(autoRunPick([broken, stopped], 'sess-1')).toEqual(stopped)
      expect(autoRunPick([stopped, older], 'sess-1')).toEqual(stopped)
      expect(autoRunPick([older, stopped], 'sess-1')).toEqual(stopped)
    })

    test('goneRuns keeps the active runs whose owner is gone', () => {
      const texts = [
        JSON.stringify({ session: 'sess-9', active: true }),
        JSON.stringify({ session: 'sess-8', active: true }),
        JSON.stringify({ session: 'sess-7', active: false }),
        JSON.stringify({ session: 'sess-6', active: true }),
        'not json',
      ]
      const alive: Record<string, boolean | null> = { 'sess-9': false, 'sess-8': true, 'sess-7': false, 'sess-6': null }
      expect(goneRuns(texts, session => alive[session] ?? null)).toEqual([texts[0]])
    })

    test('runIdOf names the run, legacy without a runId', () => {
      expect(runIdOf(JSON.stringify({ runId: '100-1-1' }))).toBe('100-1-1')
      expect(runIdOf(JSON.stringify({ session: 'sess-1' }))).toBe('legacy')
      expect(runIdOf('not json')).toBe('legacy')
    })

    for (const [session, shown, hidden] of [
      ['sess-1', /Auto run · execute · 1 compaction · 0 resumes/, /Auto run · plan /],
      ['sess-2', /Auto run · plan · 2 compactions · 0 resumes/, /Auto run · execute /],
    ] as const)
      test(`A17: each session's pane shows its own run among two (${session})`, async ($, on) => {
        const files: NonNullable<World['files']> = {
          ...runFile('100-1-1', { session: 'sess-1', phase: 'execute', plan: 'docs/plan-a.md', compactions: 1 }),
          ...runFile('200-2-2', { session: 'sess-2', phase: 'plan', plan: 'docs/plan-b.md', compactions: 2 }),
          [`${BEATS}/sess-1`]: { text: '990\n' },
          [`${BEATS}/sess-2`]: { text: '990\n' },
        }
        const clock = world(on, { ...SIGNED_IN, files, sessionId: session })
        signedIn(on, files)
        await $.session.start(START)
        await settle(clock)
        const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
        expect(await ui.find({ type: 'Text', text: shown })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: hidden })).toBeUndefined()
      })

    test('A17: a legacy file is still found', async ($, on) => {
      const files = autoFiles({ pending: null, compactions: 4 })
      const clock = world(on, { ...SIGNED_IN, files })
      signedIn(on, files)
      await $.session.start(START)
      await settle(clock)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 4 compactions · 0 resumes/ })).toBeDefined()
    })

    for (const [name, beat, own, isNamed] of [
      ['shown for a gone owner and no run of its own', '700\n', null, true],
      ['not shown while the owner beats', '990\n', null, false],
      ['not shown beside an active run of its own', '700\n', { active: true }, false],
      ['shown beside a stopped run of its own', '700\n', { active: false, stopped: 'done' }, true],
    ] as const)
      test(`A17: the closed-session notice needs a gone owner and no run of one's own: ${name}`, async ($, on) => {
        const files: NonNullable<World['files']> = {
          ...runFile('300-3-3', { session: 'sess-9' }),
          [`${BEATS}/sess-9`]: { text: beat },
          ...(own === null ? {} : runFile('100-1-1', { session: 'sess-1', ...own })),
        }
        world(on, { ...SIGNED_IN, files })
        signedIn(on, files)
        await $.session.start(START)
        const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
        const line = await ui.find({ type: 'Text', text: /auto run left by a closed session — run scripts\/auto-run stop --stale/ })
        if (isNamed) expect(line).toBeDefined()
        else expect(line).toBeUndefined()
      })

    test('A18: the rebind after a clear names the run the cleared session owned', async ($, on) => {
      const OWN = `${RUNS}/100-1-1.json`
      const OTHER = `${RUNS}/200-2-2.json`
      const files: NonNullable<World['files']> = {
        ...runFile('100-1-1', { session: 'sess-1', pending: 'clear', resumePrompt: 'Execute docs/plan.md.' }),
        ...runFile('200-2-2', { session: 'sess-3', pending: 'clear', resumePrompt: 'Execute docs/plan-b.md.' }),
        [`${BEATS}/sess-3`]: { text: '990\n' },
      }
      const w: World = { ...SIGNED_IN, files, commands: [], autoRuns: [], prompts: [], autoFile: files[OWN] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.turn.complete({ answer: 'Handed off.\n\nAuto run: clearing', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await settle(clock)
      expect(w.commands).toEqual(['/clear'])
      expect(w.autoRuns).toContain('--session sess-2 rebind --to sess-2 --run 100-1-1')
      expect(w.autoRuns!.filter(call => call.includes('200-2-2'))).toEqual([])
      expect((JSON.parse(files[OTHER]!.text) as { session: string }).session).toBe('sess-3')
      expect(w.prompts).toEqual(['Execute docs/plan.md.'])
    })

    test('a start --force moves the pane to the new run', async ($, on) => {
      const OLD = `${RUNS}/100-1-1.json`
      const files: NonNullable<World['files']> = runFile('100-1-1', { session: 'sess-1', phase: 'execute', compactions: 1 })
      const clock = world(on, { ...SIGNED_IN, files })
      signedIn(on, files)
      await $.session.start(START)
      await settle(clock)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Auto run · execute · 1 compaction/ })).toBeDefined()
      files[OLD] = { text: JSON.stringify({ ...(JSON.parse(files[OLD]!.text) as object), active: false, stopped: 'replaced by a new start' }), mtimeMs: 5 }
      Object.assign(files, runFile('400-4-4', { session: 'sess-1', phase: 'plan', plan: 'docs/plan-new.md', compactions: 0, startedAt: '2026-11-29T12:00:00Z' }, 6))
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      await settle(clock)
      expect(await ui.find({ type: 'Text', text: /Auto run · plan · 0 compactions/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Auto run · execute / })).toBeUndefined()
    })

    test("a cockpit with a run reads only that run's file", async ($, on) => {
      const reads: string[] = []
      const files: NonNullable<World['files']> = {
        ...runFile('100-1-1', { session: 'sess-1' }),
        ...runFile('200-2-2', { session: 'sess-3' }),
        [`${BEATS}/sess-3`]: { text: '990\n' },
      }
      let lists = 0
      world(on, { ...SIGNED_IN, files })
      on('fs.list', { path: RUNS } as never, ((_$: unknown, e: unknown, next: (e: unknown) => unknown) => {
        lists += 1
        return next(e)
      }) as never)
      signedIn(on, files, reads)
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      reads.length = 0
      lists = 0
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(runReads(reads)).toEqual([`${RUNS}/100-1-1.json`, `${RUNS}/100-1-1.json`])
      expect(reads.filter(path => path === AUTO)).toEqual([])
      expect(lists).toBe(0)
    })

    test('a cockpit with no run of its own reads a run file again only when it is new or changed', async ($, on) => {
      const reads: string[] = []
      const THEIRS = `${RUNS}/200-2-2.json`
      const files: NonNullable<World['files']> = { ...runFile('200-2-2', { session: 'sess-3' }), [`${BEATS}/sess-3`]: { text: '990\n' } }
      world(on, { ...SIGNED_IN, files })
      signedIn(on, files, reads)
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      reads.length = 0
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(runReads(reads)).toEqual([])
      files[THEIRS] = { ...files[THEIRS]!, mtimeMs: 2 }
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(runReads(reads)).toEqual([THEIRS])
      Object.assign(files, runFile('500-5-5', { session: 'sess-4' }))
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(runReads(reads)).toEqual([THEIRS, `${RUNS}/500-5-5.json`])
    })
  })

})
