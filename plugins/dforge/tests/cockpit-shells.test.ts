import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'
import { elapsed, isServiceCommand, isTimerCommand, limitForecast, nowLine, remoteRuns, tasksEnded, turnsToBudget } from '../hooks/cockpit/lib'
import SERVICE_COMMANDS from './fixtures/service-commands.mjs'
import type { World } from './cockpit-kit'
import { SURFACES, runsText, boxTexts, PANE, INLINE, MEASURE, START, world, SIGNED_IN, signedIn, WEBHOOK, IDLE, flat, AUTO, autoFiles } from './cockpit-kit'

describe('forecasts', () => {
  test('count the turns left to the budget from recent growth', () => {
    expect(turnsToBudget([100_000, 120_000], 465_000)).toBeNull()
    expect(turnsToBudget([100_000, 120_000, 140_000, 160_000], 465_000)).toBe(16)
    // A compaction's drop is not growth.
    expect(turnsToBudget([300_000, 40_000, 60_000, 80_000], 465_000)).toBe(20)
    expect(turnsToBudget([400_000, 420_000, 470_000], 465_000)).toBeNull()
    expect(turnsToBudget([200_000, 200_000, 200_000], 465_000)).toBeNull()
  })

  test('counts turns with no growth in the average', () => {
    expect(turnsToBudget([100_000, 100_000, 100_000, 100_000, 400_000], 700_000)).toBe(4)
  })

  test('say whether a limit lasts to its reset at the pace so far', () => {
    const hour = 3_600_000
    // Two hours into five, at 60%: 100% comes in 1h20m, before the reset.
    expect(limitForecast('five_hour', 60, 3 * hour, 0)).toBe((40 / 60) * 2 * hour)
    // Two hours in at 20%: it lasts.
    expect(limitForecast('five_hour', 20, 3 * hour, 0)).toBe('pace')
    // Too young a window, or one of unknown length, says nothing.
    expect(limitForecast('five_hour', 20, 5 * hour - 60_000, 0)).toBeNull()
    expect(limitForecast('spend_limit', 50, hour, 0)).toBeNull()
  })

  test('mark the context card and the limit meters', async ($, on) => {
    const w: World = { tokens: 100_000 }
    world(on, w)
    for (const tokens of [100_000, 300_000, 400_000]) {
      w.tokens = tokens
      await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
    }
    // 1h50m left of 5h at 78%: it runs out in about 53m.
    await $.session.measure({ ...MEASURE, rateLimits: [{ kind: 'five_hour', percentUsed: 78, resetsAt: new Date(1_000_000 + 6_600_000).toISOString() }] })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /≈1 turn$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /runs out in 53m, before reset/ })).toBeDefined()
  })
})

describe('now row', () => {
  test('reads each state on one line', () => {
    const at = 200_000
    expect(flat(nowLine({ ...IDLE }, at))).toBe('○ idle')
    expect(flat(nowLine({ ...IDLE, kind: 'running', since: 66_000, turnStartedAt: 66_000, step: 18, tool: 'Bash', agent: 'impl-sonnet-low' }, at))).toBe(
      '● running 2m14s · step 18 · Bash in impl-sonnet-low',
    )
    expect(flat(nowLine({ ...IDLE, kind: 'waiting', since: 158_000, detail: 'Bash: git push', isSent: true }, at))).toBe('⏳ approve? Bash: git push · 42s · Discord ✓')
    expect(flat(nowLine({ ...IDLE, kind: 'idle', lastTurnMs: 760_000, endedAt: 20_000 }, at))).toBe('○ idle · last turn 12m40s · ended 3m ago')
    expect(elapsed(3_725_000)).toBe('1h02m')
  })

  test('reads the background state with what still runs', () => {
    const at = 200_000
    const two = { shells: [{ command: 'npm test', startedAt: 140_000 }, { command: 'node codex-companion.mjs review --background\nsecond line', startedAt: 20_000 }], agents: 1 }
    expect(flat(nowLine({ ...IDLE, kind: 'background' }, at, two))).toBe('◐ background · 2 shells · npm test · 3m · 1 agent')
    const long = { shells: [{ command: 'node codex-companion.mjs review --background', startedAt: 20_000 }], agents: 0 }
    expect(flat(nowLine({ ...IDLE, kind: 'background' }, at, long))).toBe('◐ background · 1 shell · node codex-companion.mjs review --backg… · 3m')
    expect(flat(nowLine({ ...IDLE, kind: 'background' }, at, { shells: [], agents: 2 }))).toBe('◐ background · 2 agents')
    expect(flat(nowLine({ ...IDLE, kind: 'background', isSent: true }, at, { shells: [], agents: 1 }))).toBe('◐ background · 1 agent · Discord ✓')
  })

  test("names a command by its first line that is not blank", () => {
    const at = 200_000
    const blank = { shells: [{ command: '\n  \nnpm test\nmore', startedAt: 20_000 }], agents: 0 }
    expect(flat(nowLine({ ...IDLE, kind: 'background' }, at, blank))).toBe('◐ background · 1 shell · npm test · 3m')
    const empty = { shells: [{ command: ' \n', startedAt: 20_000 }], agents: 0 }
    expect(flat(nowLine({ ...IDLE, kind: 'background' }, at, empty))).toBe('◐ background · 1 shell · 3m')
  })

  test('tells a service from a job that ends', () => {
    expect(SERVICE_COMMANDS.length).toBeGreaterThan(25)
    for (const { command, role } of SERVICE_COMMANDS) {
      expect([command, isServiceCommand(command)]).toEqual([command, role === 'service'])
      expect([command, isTimerCommand(command)]).toEqual([command, role === 'timer'])
    }
  })

  test('follows a turn from start to end, and its tool calls', async ($, on) => {
    const w: World = { tokens: 50_000 }
    const clock = world(on, w)
    w.tools = {
      Read: async () => {
        await clock.sleep(5_000)
        return { result: 'ok', text: 'ok' }
      },
    }
    await $.turn.start({ text: 'go', turnId: 't1' })
    const reading = $.tool.call({ tool: 'Read', file_path: 'a.md' })
    await clock.advance(2_000)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /running 2s · Read/ })).toBeDefined()
    await ui.unmount()
    await clock.advance(4_000)
    await reading
    await $.turn.complete({ answer: 'ok', durationMs: 6_000, isAborted: false, turnId: 't1', reason: 'answer' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /○ idle · last turn 6s/ })).toBeDefined()
  })
})

describe('shells and remote', () => {
  const SHELL = { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7k2' }, text: 'Running in the background' }
  const ENDED = '<task-notification>\n<task-id>b7k2</task-id>\n<status>completed</status>\n<summary>done</summary>\n</task-notification>'
  // The notification row a loop keeps: the main conversation's, or a subagent's.
  const notified = (text: string, agentId?: string) =>
    ({
      message: { type: 'user', role: 'user', content: [{ type: 'text', text }] },
      door: 'prompt',
      origin: { kind: 'task-notification' },
      uuid: `row-${text.length}`,
      ...(agentId === undefined ? {} : { agentId }),
    }) as never

  test('reads task ends and names devices', () => {
    expect(tasksEnded(ENDED)).toEqual([{ id: 'b7k2', status: 'completed' }])
    expect(tasksEnded('no tasks here')).toEqual([])
    expect(runsText(remoteRuns([{ surface: 'mobile' }], 'false'))).toBe('● connected · phone')
    expect(runsText(remoteRuns([{ surface: 'mobile' }, { surface: 'mobile' }], null))).toBe('● connected · 2 phones')
    expect(runsText(remoteRuns([], 'true'))).toBe('○ on · no device yet')
    expect(runsText(remoteRuns([], 'default'))).toBe('○ not connected')
  })

  test('list a background shell until its notification ends it', async ($, on) => {
    const clock = world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    // Shells is a card of its own, ahead of Agents, and Agents lists no shell.
    expect((await ui.find({ key: 'shells' }))?.props.borderColor).toBe('yellow')
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev 0s$/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: '▾ Agents' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /No subagents yet\./ })).toBeDefined()
    // Idle, the pane still ticks each second while the shell runs.
    await clock.advance(65_000)
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev 1m05s$/ })).toBeDefined()
    await ui.unmount()
    await $.session.append(notified(ENDED))
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeUndefined()
    // With no shell left the card goes.
    expect(await ui.find({ key: 'shells' })).toBeUndefined()
  })

  test('only a task notification row ends a shell', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    // A person pasting the markup is not the shell ending.
    await $.session.append({ ...(notified(ENDED) as object), origin: { kind: 'person' }, uuid: 'row-person' } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeDefined()
    await ui.unmount()
    await $.session.append(notified(ENDED))
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeUndefined()
  })

  test('name a shell by its first line that is not blank', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: '\n  npm test\nmore', run_in_background: true } as never)
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      const texts = surface === 'desktop' ? await boxTexts(ui) : (await ui.findAll({ type: 'Text' })).map(one => one.text)
      expect(texts.some(text => /^\$ npm test( 0s)?$/.test(text))).toBe(true)
      await ui.unmount()
    }
  })

  test('A20: a shell shows its description, cut to 40', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev -- --port 3000', description: 'Dev server', run_in_background: true } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ Dev server 0s$/ })).toBeDefined()
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await desk.find({ key: 'shells-line-0-left' }))?.text).toBe('$ Dev server')
    await desk.unmount()
    // A long one is cut to 40 characters, or to the card's inner width less 10 where that is narrower.
    const long = 'abcdefghij'.repeat(12)
    await $.tool.call({ tool: 'Bash', command: 'npm test', description: long, run_in_background: true } as never)
    for (const [columns, kept] of [
      [60, 39],
      [40, 25],
    ] as const) {
      ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: columns }, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: `$ ${long.slice(0, kept)}… 0s` })).toBeDefined()
      await ui.unmount()
    }
    const deskLong = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await deskLong.find({ key: 'shells-line-0-left' }))?.text).toBe(`$ ${long.slice(0, 39)}…`)
  })

  test('A21: the fallbacks of the state matrix', async ($, on) => {
    let n = 0
    world(on, { ...SIGNED_IN, tools: { Bash: () => ({ ...SHELL, result: { ...SHELL.result, backgroundTaskId: `b${++n}` } }) } })
    signedIn(on)
    // A row saved before shells kept their description has no such field.
    on('state.set', { plugin: 'dforge', key: 'shells' } as never, ((_$: unknown, e: { value: { command: string; description?: string }[] }, next: (e: unknown) => unknown) =>
      next({ ...e, value: e.value.map(({ description, ...rest }) => (rest.command.startsWith('make watch') || description === undefined ? rest : { ...rest, description })) })) as never)
    await $.session.start(START)
    const TOKEN = 'ghp_0123456789abcdefghijklmnopqrstuvwxyzAB'
    await $.tool.call({ tool: 'Bash', command: `\n${'c'.repeat(100)}\n${'d'.repeat(100)}\n${'e'.repeat(97)}`, description: '', run_in_background: true } as never)
    await $.tool.call({ tool: 'Bash', command: 'make site', description: '\n  Build the site\nthen deploy it', run_in_background: true } as never)
    await $.tool.call({ tool: 'Bash', command: 'make deploy', description: `deploy with ${TOKEN}`, run_in_background: true } as never)
    await $.tool.call({ tool: 'Bash', command: 'make watch\nmore', description: 'Watcher', run_in_background: true } as never)
    const names = [`${'c'.repeat(39)}…`, 'Build the site', 'deploy with [token]', 'make watch']
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    for (const name of names) expect(await ui.find({ type: 'Text', text: `$ ${name} 0s` })).toBeDefined()
    expect(JSON.stringify(await ui.drawn())).not.toContain(TOKEN)
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const left = []
    for (const index of [0, 1, 2, 3]) left.push((await desk.find({ key: `shells-line-${index}-left` }))?.text)
    expect(left).toEqual(names.map(name => `$ ${name}`))
    expect(JSON.stringify(await desk.drawn())).not.toContain(TOKEN)
  })

  test('A22: the description survives a reload', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on)
    // What the store holds when the mod loads again: no tool call names the shell here.
    on('state.get', { plugin: 'dforge', key: 'shells' } as never, (async (_$: unknown, e: unknown, next: (e: unknown) => Promise<{ value: { version: number } }>) => {
      const held = await next(e)
      return { value: { value: [{ id: 'b1', command: 'npm run dev', description: 'Dev server', startedAt: 0 }], version: held.value.version } }
    }) as never)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ Dev server \S+$/ })).toBeDefined()
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await desk.find({ key: 'shells-line-0-left' }))?.text).toBe('$ Dev server')
  })

  test('UX-2: twenty shells', async ($, on) => {
    let n = 0
    world(on, { ...SIGNED_IN, tools: { Bash: () => ({ ...SHELL, result: { ...SHELL.result, backgroundTaskId: `b${++n}` } }) } })
    signedIn(on)
    await $.session.start(START)
    for (let job = 1; job <= 20; job++) await $.tool.call({ tool: 'Bash', command: `job ${job}\nmore`, description: `Job ${job}\nits notes`, run_in_background: true } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: '$ 20 running' })).toBeDefined()
    const rows = (await ui.findAll({ type: 'Text' })).map(one => one.text).filter(text => /^\$ Job \d+ 0s$/.test(text))
    expect(rows.length).toBe(20)
    for (const text of (await ui.findAll({ type: 'Text' })).map(one => one.text)) if (text.includes('Job ')) expect(text).not.toContain('\n')
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await desk.find({ key: 'shells-headline' }))?.text).toBe('20 running')
    const left = []
    for (let index = 0; index < 20; index++) left.push((await desk.find({ key: `shells-line-${index}-left` }))?.text)
    expect(left).toEqual(Array.from({ length: 20 }, (_, index) => `$ Job ${index + 1}`))
    expect(await desk.find({ key: 'shells-line-20-left' })).toBeUndefined()
  })

  test('drop a shell a subagent started once its notification reaches the subagent', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true, agentId: 'agent-1' } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm test/ })).toBeDefined()
    await ui.unmount()
    await $.session.append(notified(`[SYSTEM NOTIFICATION - NOT USER INPUT]\n\n${ENDED}`, 'agent-1'))
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'shells' })).toBeUndefined()
  })

  test("drops a subagent's shells when the subagent ends", async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement', description: 'Task 1', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true, agentId: 'agent-1' } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm test/ })).toBeDefined()
    await ui.unmount()
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'shells' })).toBeUndefined()
  })

  test("keeps the main conversation's and a legacy shell when a subagent ends", async ($, on) => {
    let n = 0
    world(on, { ...SIGNED_IN, tools: { Bash: () => ({ ...SHELL, result: { ...SHELL.result, backgroundTaskId: `b${++n}` } }) } })
    signedIn(on)
    // A row saved before shells kept their loop has no agentId field.
    on('state.set', { plugin: 'dforge', key: 'shells' } as never, ((_$: unknown, e: { value: { command: string; agentId?: string | null }[] }, next: (e: unknown) => unknown) =>
      next({ ...e, value: e.value.map(({ agentId, ...rest }) => (rest.command === 'make watch' ? rest : { ...rest, agentId })) })) as never)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'make watch', run_in_background: true } as never)
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement', description: 'Task 1', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true, agentId: 'agent-1' } as never)
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ make watch/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^\$ npm test/ })).toBeUndefined()
  })

  test("drops the shells of a subagent with no recorded spawn when it ends", async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true, agentId: 'agent-9' } as never)
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-9' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'shells' })).toBeUndefined()
  })

  test('a stop naming a background agent ends its spawn', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { TaskStop: () => ({ result: { task_id: 'agent-1' }, text: 'stopped' }) } })
    signedIn(on)
    await $.session.start(START)
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Review', description: 'Review the branch', subagentType: 'dforge:judge-opus', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.tool.call({ tool: 'TaskStop', task_id: 'agent-1' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^Failed · 1$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Working · / })).toBeUndefined()
  })

  describe('a Done held for background work', () => {
    const titles = (fetches: NonNullable<World['fetches']>) => fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)
    // A turn that sends a shell to the background and ends 30 s later, the shell still running.
    const hold = async ($: Parameters<TestBody>[0], on: On, fetches: NonNullable<World['fetches']>) => {
      const clock = world(on, { tokens: 50_000, fetches, config: { notifyAfter: 60 }, tools: { Bash: () => SHELL } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.turn.start({ text: 'review it', turnId: 't1' })
      await $.tool.call({ tool: 'Bash', command: 'node codex-companion.mjs review', run_in_background: true } as never)
      await clock.advance(30_000)
      await $.turn.complete({ answer: 'Started the review.', durationMs: 30_000, isAborted: false, turnId: 't1', reason: 'answer' })
      return clock
    }

    test('shows the background state and sends one Done after the woken turn', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      expect(fetches).toHaveLength(0)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /◐ background · 1 shell · node codex-companion\.mjs review · 30s/ })).toBeDefined()
      await ui.unmount()
      await clock.advance(90_000)
      await $.session.append(notified(`[SYSTEM NOTIFICATION - NOT USER INPUT]\n\n${ENDED}`))
      await $.turn.start({ text: '', turnId: 't2' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 5_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
    })

    test('sends the held Done once the grace passes with no turn', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await clock.advance(4_000)
      expect(fetches).toHaveLength(0)
      await clock.advance(2_000)
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /^○ idle/ })).toBeDefined()
    })

    test("a released Done carries the held turn's answer", async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started the review.')
    })

    test('a later held turn with no answer keeps the held answer', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await $.turn.start({ text: '', turnId: 't2' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: '', durationMs: 5_000, isAborted: false, turnId: 't2', reason: 'answer' })
      await clock.advance(60_000)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started the review.')
    })

    test("the watchdog's Done carries the held turn's answer", { timeoutMs: 30_000 }, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(1_860_000)
      expect(titles(fetches)).toEqual(['✅ Done in 31m00s'])
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started the review.')
    })

    test('a woken turn past notifyAfter sends its own Done after the grace sent one', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
      await $.turn.start({ text: '', turnId: 't2' })
      await clock.advance(70_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 70_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s', '✅ Done in 1m10s'])
    })

    test('a prompt with no origin keeps the held Done', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await $.prompt.submit({ text: 'The review finished.', wait: false } as never)
      await $.turn.start({ text: 'The review finished.', turnId: 't2' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 5_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
    })

    test('a turn starting in the grace carries the held Done', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await clock.advance(1_000)
      await $.turn.start({ text: '', turnId: 't2' })
      await clock.advance(10_000)
      expect(fetches).toHaveLength(0)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 10_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 2m11s'])
    })

    test('a typed prompt starts a new chain', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(60_000)
      await $.prompt.submit({ text: 'what next?', origin: { kind: 'composer' }, wait: false } as never)
      await $.turn.start({ text: 'what next?', turnId: 't2' })
      await clock.advance(10_000)
      await $.turn.complete({ answer: 'Waiting on the review.', durationMs: 10_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(fetches).toHaveLength(0)
      await clock.advance(60_000)
      await $.session.append(notified(ENDED))
      await $.turn.start({ text: '', turnId: 't3' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 5_000, isAborted: false, turnId: 't3', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 1m15s'])
    })

    test("auto run's prompt starts a new chain", async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(60_000)
      await $.prompt.submit({ text: 'Continue the plan.', origin: { kind: 'plugin', name: 'dforge', asUser: true }, wait: false } as never)
      await $.turn.start({ text: '', turnId: 't2' })
      await clock.advance(10_000)
      await $.turn.complete({ answer: 'Waiting on the review.', durationMs: 10_000, isAborted: false, turnId: 't2', reason: 'answer' })
      await clock.advance(60_000)
      await $.session.append(notified(ENDED))
      await $.turn.start({ text: '', turnId: 't3' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 5_000, isAborted: false, turnId: 't3', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 1m15s'])
    })

    test('a wake-up keeps the chain whatever its text', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await $.prompt.submit({ text: 'The review finished.', origin: { kind: 'task-notification' }, wait: false } as never)
      await $.turn.start({ text: 'The review finished.', turnId: 't2' })
      await clock.advance(5_000)
      await $.turn.complete({ answer: 'Review clean.', durationMs: 5_000, isAborted: false, turnId: 't2', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
    })

    test('a shell older than the cap holds nothing', { timeoutMs: 30_000 }, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = world(on, { tokens: 50_000, fetches, config: { notifyAfter: 0 }, tools: { Bash: () => SHELL } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'node codex-companion.mjs review', run_in_background: true } as never)
      await clock.advance(31 * 60_000)
      await $.turn.start({ text: 'what next?', turnId: 't1' })
      await $.turn.complete({ answer: 'Nothing left.', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 5s'])
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /^○ idle/ })).toBeDefined()
    })

    test('a service shell holds nothing', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      world(on, { tokens: 50_000, fetches, config: { notifyAfter: 0 }, tools: { Bash: () => SHELL } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.turn.start({ text: 'start the app', turnId: 't1' })
      await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
      await $.turn.complete({ answer: 'Running on :5173.', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 5s'])
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /^○ idle/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeDefined()
    })

    test('a service beside a held job releases with the job', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const ids = ['b7k2', 'b9d1']
      const clock = world(on, { tokens: 50_000, fetches, config: { notifyAfter: 60 }, tools: { Bash: () => ({ ...SHELL, result: { ...SHELL.result, backgroundTaskId: ids.shift() } }) } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.turn.start({ text: 'review it', turnId: 't1' })
      await $.tool.call({ tool: 'Bash', command: 'node codex-companion.mjs review', run_in_background: true } as never)
      await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
      await clock.advance(30_000)
      await $.turn.complete({ answer: 'Started the review.', durationMs: 30_000, isAborted: false, turnId: 't1', reason: 'answer' })
      expect(fetches).toHaveLength(0)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
    })

    test("a subagent's shell holds nothing", async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      world(on, { tokens: 50_000, fetches, config: { notifyAfter: 0 }, tools: { Bash: () => SHELL } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.turn.start({ text: 'go', turnId: 't1' })
      await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true, agentId: 'agent-1' } as never)
      await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
      expect(titles(fetches)).toEqual(['✅ Done in 5s'])
    })

    test('the watchdog sends a hold older than the cap', { timeoutMs: 30_000 }, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const clock = await hold($, on, fetches)
      await clock.advance(1_800_000)
      expect(fetches).toHaveLength(0)
      await clock.advance(60_000)
      expect(titles(fetches)).toEqual(['✅ Done in 31m00s'])
    })

    test('a session ending in the grace sends no Done', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      on('session.end', (_$, e) => e as never)
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.session.append(notified(ENDED))
      await $.session.end({ reason: 'other', sessionId: 'sess-1' } as never)
      await clock.advance(10_000)
      expect(fetches).toHaveLength(0)
    })

    test("a subagent's approval after the turn does not stall the release", async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      // Only the subagent asks: since CLI 2.1.310 $.tool.call runs the check
      // first and an unanswered ask denies the call, which would stop hold()'s
      // background shell from starting.
      on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
      await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
      await $.session.append(notified(ENDED))
      await clock.advance(5_000)
      expect(titles(fetches)).toEqual(['✅ Done in 2m05s'])
    })

    test('the shell ending under a subagent approval still releases once it is answered', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      // Only the subagent asks: since CLI 2.1.310 $.tool.call runs the check
      // first and an unanswered ask denies the call, which would stop hold()'s
      // background shell from starting.
      on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
      const clock = await hold($, on, fetches)
      await clock.advance(90_000)
      await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
      await $.session.append(notified(ENDED))
      await clock.advance(5_000)
      expect(fetches).toHaveLength(0)
      await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
      await clock.advance(5_000)
      expect(titles(fetches)).toEqual(['✅ Done in 2m10s'])
    })
  })

  describe('keep-warm', () => {
    const KEEP_WARM =
      'Keep-warm: background work is still running and the prompt cache is about to expire. Reply with the single line `Still waiting.` and end the turn. Start nothing and call no tool.'
    const MIN = 60_000
    const quiet = (config: Record<string, unknown>): World => ({ tokens: 50_000, prompts: [], config, tools: { Bash: () => SHELL } })
    const sentOf = (w: World) => (w.prompts ?? []).filter(one => one === KEEP_WARM)
    // A turn that sends a command to the background and ends, the command still running.
    const begin = async ($: Parameters<TestBody>[0], command = 'npm test') => {
      await $.session.start(START)
      await $.turn.start({ text: 'run it', turnId: 't1' })
      await $.tool.call({ tool: 'Bash', command, run_in_background: true } as never)
      await $.turn.complete({ answer: 'Started it.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    }
    // The turn the cockpit's own prompt starts: the engine hands turn.start the submitted text.
    const keepWarmTurn = async ($: Parameters<TestBody>[0], clock: ReturnType<typeof world>, turnId: string) => {
      await $.turn.start({ text: KEEP_WARM, turnId })
      await clock.advance(2_000)
      await $.turn.complete({ answer: 'Still waiting.', durationMs: 2_000, isAborted: false, turnId, reason: 'answer' })
    }

    test('submits the prompt once keepWarm minutes pass with background work running, and again each further interval', { timeoutMs: 30_000 }, async ($, on) => {
      const w = quiet({ keepWarm: 50 })
      const clock = world(on, w)
      await begin($)
      await clock.advance(49 * MIN)
      expect(sentOf(w)).toHaveLength(0)
      await clock.advance(2 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await keepWarmTurn($, clock, 'k1')
      await clock.advance(48 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await clock.advance(3 * MIN)
      expect(sentOf(w)).toHaveLength(2)
    })

    test('submits nothing when keepWarm is 0', { timeoutMs: 30_000 }, async ($, on) => {
      const w = quiet({ keepWarm: 0 })
      const clock = world(on, w)
      await begin($)
      await clock.advance(60 * MIN)
      expect(sentOf(w)).toHaveLength(0)
    })

    test('submits nothing when only a service command runs in the background', { timeoutMs: 30_000 }, async ($, on) => {
      const w = quiet({ keepWarm: 50 })
      const clock = world(on, w)
      await begin($, 'npm run dev')
      await clock.advance(60 * MIN)
      expect(sentOf(w)).toHaveLength(0)
    })

    test('submits nothing when no background work runs', { timeoutMs: 30_000 }, async ($, on) => {
      const w = quiet({ keepWarm: 50 })
      const clock = world(on, w)
      await $.session.start(START)
      await $.turn.start({ text: 'hello', turnId: 't1' })
      await $.turn.complete({ answer: 'Hello.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await clock.advance(60 * MIN)
      expect(sentOf(w)).toHaveLength(0)
    })

    test('submits nothing while a turn is live', async ($, on) => {
      const w = quiet({ keepWarm: 4 })
      const clock = world(on, w)
      await begin($)
      await $.turn.start({ text: 'and the docs?', turnId: 't2' })
      await clock.advance(10 * MIN)
      expect(sentOf(w)).toHaveLength(0)
    })

    test('submits nothing while an auto run is bound to the session', { timeoutMs: 30_000 }, async ($, on) => {
      const files = autoFiles({ pending: null })
      const w: World = { ...SIGNED_IN, autoRuns: [], prompts: [], autoFile: files[AUTO], tools: { Bash: () => SHELL } }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true } as never)
      await $.turn.complete({ answer: 'Waiting.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
      await clock.advance(60 * MIN)
      expect(sentOf(w)).toHaveLength(0)
      expect(w.prompts?.length).toBeGreaterThan(0)
    })

    for (const origin of ['composer', 'task-notification'] as const)
      test(`stops after six in a row, and a ${origin} turn lets six more go`, { timeoutMs: 30_000 }, async ($, on) => {
        const w = quiet({ keepWarm: 4 })
        const clock = world(on, w)
        await begin($)
        for (let i = 1; i <= 8; i++) {
          await clock.advance(5 * MIN)
          if (sentOf(w).length === i) await keepWarmTurn($, clock, `k${i}`)
        }
        expect(sentOf(w)).toHaveLength(6)
        await $.prompt.submit({ text: 'status?', origin: { kind: origin }, wait: false } as never)
        await $.turn.start({ text: 'status?', turnId: 'u1' })
        await $.turn.complete({ answer: 'Still running.', durationMs: 1, isAborted: false, turnId: 'u1', reason: 'answer' })
        for (let i = 7; i <= 16; i++) {
          await clock.advance(5 * MIN)
          if (sentOf(w).length === i) await keepWarmTurn($, clock, `k${i}`)
        }
        expect(sentOf(w)).toHaveLength(12)
      })

    test('a keep-warm turn leaves the held Done in place and does not become its text', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { ...quiet({ keepWarm: 4, notifyAfter: 0 }), fetches }
      const clock = world(on, w)
      mock.store(on, { notifyUrl: WEBHOOK })
      await begin($, 'node codex-companion.mjs review')
      await clock.advance(5 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await keepWarmTurn($, clock, 'k1')
      expect(fetches).toHaveLength(0)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(fetches).toHaveLength(1)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started it.')
      expect(JSON.stringify(fetches[0]?.body)).not.toContain('Still waiting.')
    })

    test('a keep-warm turn sends no Done of its own', { timeoutMs: 30_000 }, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { ...quiet({ keepWarm: 50, notifyAfter: 0 }), fetches }
      const clock = world(on, w)
      mock.store(on, { notifyUrl: WEBHOOK })
      await begin($)
      await clock.advance(51 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      const before = fetches.length
      await keepWarmTurn($, clock, 'k1')
      await clock.advance(10_000)
      expect(fetches).toHaveLength(before)
    })

    test('lets six more go in the session a resume carries the process into', { timeoutMs: 30_000 }, async ($, on) => {
      const w = quiet({ keepWarm: 4 })
      const clock = world(on, w)
      on('session.end', (_$, e) => e as never)
      await begin($)
      for (let i = 1; i <= 8; i++) {
        await clock.advance(5 * MIN)
        if (sentOf(w).length === i) await keepWarmTurn($, clock, `k${i}`)
      }
      expect(sentOf(w)).toHaveLength(6)
      // The shell still runs and no turn starts: only the session id changes.
      await $.session.end({ reason: 'resume', sessionId: 'sess-1', resume: { id: 'sess-1' } })
      w.sessionId = 'sess-2'
      await clock.advance(2_000)
      await clock.advance(5 * MIN)
      expect(sentOf(w)).toHaveLength(7)
    })

    test('submits nothing while the composer holds a draft', { timeoutMs: 30_000 }, async ($, on) => {
      const w: World = { ...quiet({ keepWarm: 50 }), draft: 'half a sent' }
      const clock = world(on, w)
      await begin($)
      await clock.advance(60 * MIN)
      expect(sentOf(w)).toHaveLength(0)
      w.draft = ''
      await clock.advance(MIN)
      expect(sentOf(w)).toHaveLength(1)
    })

    test('a submit that fails takes back its count, so six still go', { timeoutMs: 30_000 }, async ($, on) => {
      const w: World = { ...quiet({ keepWarm: 4 }), submitFailures: 1 }
      const clock = world(on, w)
      await begin($)
      await clock.advance(5 * MIN)
      expect(sentOf(w)).toHaveLength(0)
      for (let i = 1; i <= 8; i++) {
        await clock.advance(5 * MIN)
        if (sentOf(w).length === i) await keepWarmTurn($, clock, `k${i}`)
      }
      expect(sentOf(w)).toHaveLength(6)
    })

    test('a turn of another origin that starts before the keep-warm turn does not take its mark', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { ...quiet({ keepWarm: 4, notifyAfter: 0 }), fetches }
      const clock = world(on, w)
      mock.store(on, { notifyUrl: WEBHOOK })
      await begin($, 'node codex-companion.mjs review')
      await clock.advance(5 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await $.turn.start({ text: '', turnId: 'w1' })
      await clock.advance(2_000)
      await $.turn.complete({ answer: 'Checked the review.', durationMs: 2_000, isAborted: false, turnId: 'w1', reason: 'answer' })
      await keepWarmTurn($, clock, 'k1')
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(fetches).toHaveLength(1)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Checked the review.')
    })

    test('a keep-warm turn that fails keeps the held Done, raises no alert and stops the keep-warm prompts', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { ...quiet({ keepWarm: 4, notifyAfter: 0 }), fetches }
      const clock = world(on, w)
      mock.store(on, { notifyUrl: WEBHOOK })
      await begin($, 'node codex-companion.mjs review')
      await clock.advance(5 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await $.turn.start({ text: KEEP_WARM, turnId: 'k1' })
      await $.turn.complete({ answer: 'API Error: 529 overloaded', durationMs: 2_000, isAborted: false, turnId: 'k1', reason: 'error' })
      await clock.advance(10 * MIN)
      expect(fetches).toHaveLength(0)
      expect(sentOf(w)).toHaveLength(1)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(fetches).toHaveLength(1)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started it.')
    })

    test('an aborted keep-warm turn keeps the held Done and stops the keep-warm prompts', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { ...quiet({ keepWarm: 4, notifyAfter: 0 }), fetches }
      const clock = world(on, w)
      mock.store(on, { notifyUrl: WEBHOOK })
      await begin($, 'node codex-companion.mjs review')
      await clock.advance(5 * MIN)
      await $.turn.start({ text: KEEP_WARM, turnId: 'k1' })
      await $.turn.complete({ answer: '', durationMs: 2_000, isAborted: true, turnId: 'k1', reason: 'aborted' } as never)
      await clock.advance(10 * MIN)
      expect(sentOf(w)).toHaveLength(1)
      await $.session.append(notified(ENDED))
      await clock.advance(6_000)
      expect(fetches).toHaveLength(1)
      expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('Started it.')
    })
  })

  test('a background agent TaskStop stopped by name is no longer working', async ($, on) => {
    world(on, { ...SIGNED_IN, agentIds: ['agent-7'], tools: { TaskStop: () => ({ result: { message: 'stopped' }, text: 'stopped' }) } })
    signedIn(on)
    await $.session.start(START)
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Watch the build', description: 'Watch build', subagentType: 'general-purpose', model: 'sonnet', name: 'watcher', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: true, fork: false } as never)
    await $.tool.call({ tool: 'TaskStop', task_id: 'watcher' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^Working · / })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^Failed · 1$/ })).toBeDefined()
  })

  test('drop a shell TaskStop stopped', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL, TaskStop: () => ({ result: { message: 'stopped', task_id: 'b7k2', task_type: 'local_bash' }, text: 'stopped' }) } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.tool.call({ tool: 'TaskStop', task_id: 'b7k2' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^\$ npm run dev/ })).toBeUndefined()
  })

  test('show Remote Control in the account card and on the band', async ($, on) => {
    world(on, { ...SIGNED_IN, remoteControl: 'true', tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ○ on · no device yet/ })).toBeDefined()
    await ui.unmount()
    await $.session.attach({ surface: 'mobile', clientId: 'mobile:default' } as never)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ● connected · phone/ })).toBeDefined()
    await ui.unmount()
    ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^╭─ me@example\.com · subscription · Remote ● connected ─+ $/ })).toBeDefined()
    await ui.unmount()
    await $.session.detach({ surface: 'mobile', clientId: 'mobile:default' } as never)
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ○ on · no device yet/ })).toBeDefined()
  })

  test('a real attach replaces the client seeded at start', async ($, on) => {
    world(on, { ...SIGNED_IN, surfaces: ['terminal', 'desktop'] })
    signedIn(on)
    await $.session.start(START)
    await $.session.attach({ surface: 'desktop', clientId: 'desk-1' } as never)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ● connected · desktop app$/ })).toBeDefined()
    await ui.unmount()
    await $.session.detach({ surface: 'desktop', clientId: 'desk-1' } as never)
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ○ not connected/ })).toBeDefined()
  })

  test('start the band\'s top rule with Remote when no email is known', async ($, on) => {
    world(on, { ...SIGNED_IN, remoteControl: 'true' })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^╭─ Remote ○ on ─+ $/ })).toBeDefined()
  })

  test('say Remote is not connected on the band as the pane does', async ($, on) => {
    world(on, { ...SIGNED_IN })
    signedIn(on)
    await $.session.start(START)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Remote ○ not connected/ })).toBeDefined()
    await ui.unmount()
    ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^╭─ me@example\.com · subscription · Remote ○ not connected ─+ $/ })).toBeDefined()
  })

  test('say what kept running after Esc', async ($, on) => {
    world(on, { ...SIGNED_IN, tools: { Bash: () => SHELL } })
    signedIn(on)
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.turn.complete({ answer: '', durationMs: 3_000, isAborted: true, turnId: 't1', reason: 'aborted' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^■ interrupted · 1 shell still running · just now$/ })).toBeDefined()
  })
})
