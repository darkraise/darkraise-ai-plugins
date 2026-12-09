import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'
import {
  agentGroups,
  isAbsolutePath,
  isDforge,
  isPlanTail,
  kTokens,
  bar,
  budgetFor,
  cellWidth,
  duration,
  finishLine,
  BAND_DEFAULT_LINES,
  bandLineToggled,
  bandLines,
  bandLinesFrom,
  fitBand,
  folderRuns,
  reconcileStep,
  levelOf,
  namedPlan,
  parseFinish,
  parseLedger,
  planTasks,
  planWithUpdate,
  repoFromPorcelain,
  repoName,
  runList,
  runsWidth,
  runsCut,
  seatBarCells,
  seatCounts,
  sparkline,
  stackedRuns,
  shellAge,
  themeColor,
  track,
  windowElapsed,
} from '../hooks/cockpit/lib'
import type { Run } from '../hooks/cockpit/lib'
import { SCHEMA, settingFromText } from '../hooks/cockpit/config'
import { nativeLine, nativeRun } from '../hooks/cockpit/native'
import {
  avatarSvg,
  bandMetersSvg,
  gaugeTileSvg,
  gaugeSvg,
  labelledMeterSvg,
  meterSvg,
  paint,
  seatSvg,
  segmentsSvg,
  stackSvg,
  svgWidth,
  trendSvg,
} from '../hooks/cockpit/svg'
import type { World } from './cockpit-kit'
import {
  SURFACES,
  runsText,
  boxTexts,
  BAND,
  HINT,
  PANE,
  minimized,
  PORCELAIN,
  INLINE,
  MEASURE,
  COCKPIT,
  START,
  RESUMABLE,
  BLOCKED,
  UNFENCED,
  CONFIG,
  configured,
  world,
  SIGNED_IN,
  signedIn,
  WEBHOOK,
} from './cockpit-kit'

test('only a dforge name marks a workflow session', () => {
  expect(isDforge('dforge:brainstorming')).toBe(true)
  expect(isDforge('dr-superpowers:brainstorming')).toBe(false)
  expect(isDforge('feature-dev:code-reviewer')).toBe(false)
})

describe('budget rule', () => {
  test('reads a number from the environment as digits only', () => {
    const spec = SCHEMA.handoffTokens!
    for (const text of ['1e6', '0xF4240', ' 500000 ', '3000000']) expect(settingFromText(spec, text)).toBeUndefined()
    expect(settingFromText(spec, '500000')).toBe(500_000)
    expect(settingFromText(spec, '0')).toBe(0)
  })

  test('follows the setting, which DFORGE_BUDGET overrides, then dforge', () => {
    expect(budgetFor(200_000, 650_000)).toBe(200_000)
    expect(budgetFor(0, 650_000)).toBe(464_500)
    expect(budgetFor(0, 200_000)).toBe(46_000)
    expect(budgetFor(0, 100_000)).toBe(20_000)
    expect(levelOf(300_000, 465_000)).toBe('quiet')
    expect(levelOf(400_000, 465_000)).toBe('warn')
    expect(levelOf(465_000, 465_000)).toBe('handoff')
  })

  test('measures against the compaction window when it is smaller', () => {
    expect(budgetFor(0, 1_000_000, 800_000)).toBe(604_000)
    expect(budgetFor(0, 650_000, 800_000)).toBe(464_500)
  })

  test('reads autoCompactWindow from the settings', async ($, on) => {
    world(on, { tokens: 610_000, window: 1_000_000, settings: { autoCompactWindow: 800_000 } })
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-0', reason: 'answer' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /610k of 1\.0M ┃ handoff 604k/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^101% of handoff$/ })).toBeDefined()
  })
})

describe('pane helpers', () => {
  test('reconcileStep prompts three times for the same launches, then fails the stage in place of a fourth prompt', () => {
    let seen = { key: '', count: 0 }
    const actions: string[] = []
    for (let i = 0; i < 4; i++) {
      const step = reconcileStep(seen, 'compact|a:agent-1', true, 3)
      actions.push(step.action)
      seen = step.seen
    }
    expect(actions).toEqual(['prompt', 'prompt', 'prompt', 'fail'])
    expect(seen).toEqual({ key: '', count: 0 })
  })

  test('reconcileStep restarts its count when a launch ends or the pending action changes, and never fails without a stage', () => {
    let seen = reconcileStep({ key: '', count: 0 }, 'compact|a:agent-1,a:agent-2', true, 3).seen
    seen = reconcileStep(seen, 'compact|a:agent-1,a:agent-2', true, 3).seen
    seen = reconcileStep(seen, 'compact|a:agent-1,a:agent-2', true, 3).seen
    expect(seen.count).toBe(3)
    expect(reconcileStep(seen, 'compact|a:agent-1', true, 3)).toEqual({ action: 'prompt', seen: { key: 'compact|a:agent-1', count: 1 } })
    expect(reconcileStep(seen, 'clear|a:agent-1,a:agent-2', true, 3).action).toBe('prompt')
    expect(reconcileStep({ key: '|a:agent-1', count: 9 }, '|a:agent-1', false, 3)).toEqual({ action: 'prompt', seen: { key: '|a:agent-1', count: 10 } })
  })

  test('draw meters, durations and git state', () => {
    expect(bar(0.5, 10)).toBe('▰▰▰▰▰▱▱▱▱▱')
    expect(bar(0.99, 10)).toBe('▰▰▰▰▰▰▰▰▰▱')
    expect(bar(1.4, 4)).toBe('▰▰▰▰')
    expect(duration(13_200_000)).toBe('3h40m')
    expect([kTokens(465_000), kTokens(999_499), kTokens(999_500), kTokens(1_234_567)]).toEqual(['465k', '999k', '1.0M', '1.2M'])
    expect(duration(190_800_000)).toBe('2d5h')
    expect(duration(-5)).toBe('')
    expect(duration(59_999)).toBe('')
    expect(duration(60_000)).toBe('1m')
    expect(repoFromPorcelain(PORCELAIN)).toEqual({ branch: 'feat/pane', ahead: 2, behind: 1, changed: 1, untracked: 1 })
    expect(repoFromPorcelain('# branch.oid abc1234def\n# branch.head (detached)\n')?.branch).toBe('@abc1234')
    expect(repoFromPorcelain('')).toBeNull()
  })

  test('update and drop tasks', () => {
    const items = [
      { id: '1', text: 'one', status: 'pending' as const },
      { id: '2', text: 'two', status: 'pending' as const },
    ]
    expect(planWithUpdate(items, '1', { status: 'completed' })[0]?.status).toBe('completed')
    expect(planWithUpdate(items, '2', { status: 'deleted' })).toHaveLength(1)
  })
})

describe('windows paths', () => {
  test('a plan path is absolute from a slash or a drive letter', () => {
    expect(isAbsolutePath('/repo/docs/plan.md')).toBe(true)
    expect(isAbsolutePath('C:\\repo\\docs\\plan.md')).toBe(true)
    expect(isAbsolutePath('d:/repo/docs/plan.md')).toBe(true)
    expect(isAbsolutePath('\\\\host\\share\\plan.md')).toBe(true)
    expect(isAbsolutePath('docs/plan.md')).toBe(false)
    expect(isAbsolutePath('docs\\plan.md')).toBe(false)
  })
})

describe('cockpit pane', () => {
  test('sums a seat once its subagent finishes', async ($, on) => {
    world(on, { tokens: 50_000 })
    await $.agent.spawn({
      tool_use_id: 'toolu_1',
      prompt: 'Implement task 3',
      description: 'Task 3',
      subagentType: 'dforge:impl-sonnet-low',
      provider: { plugin: 'dforge', tier: 'user' },
      parentModel: 'claude-opus-5-5',
      background: false,
      fork: false,
    })
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      // The desktop draws its panels' rows as its own text.
      if (surface === 'desktop') expect(await boxTexts(ui)).toContain('●  impl-sonnet-low  Task 3')
      else expect(await ui.find({ type: 'Text', text: /● impl-sonnet-low Task 3/ })).toBeDefined()
      await ui.unmount()
    }
    await $.turn.complete({
      answer: 'done',
      durationMs: 1000,
      isAborted: false,
      turnId: 'turn-1',
      agentId: 'agent-1',
      reason: 'answer',
      usage: {
        model: 'claude-sonnet-5-5',
        input_tokens: 2_000,
        cache_read_input_tokens: 30_000,
        cache_creation_input_tokens: 8_000,
        output_tokens: 3_000,
      },
    })
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      if (surface === 'desktop') {
        const texts = await boxTexts(ui)
        expect(texts).toContain('impl-sonnet-low ×1')
        expect(texts).toContain('40k in · ↻75% · 3k out')
        expect(texts).toContain('✓  impl-sonnet-low  Task 3')
      } else {
        expect(await ui.find({ type: 'Text', text: /40k in · ↻75% · 3k out/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /✓ impl-sonnet-low Task 3/ })).toBeDefined()
      }
      await ui.unmount()
    }
  })

  test('writes a seat\'s counts with a glyph for the cached share', () => {
    expect(seatCounts(842_000, 97, 12_000)).toBe('842k in · ↻97% · 12k out')
    expect(seatCounts(0, 0, 0)).toBe('0k in · ↻0% · 0k out')
  })

  test('gives a seat\'s bar what its counts leave of the row, and none under 6 cells', () => {
    const counts = seatCounts(842_000, 97, 12_000)
    expect(seatBarCells(54, counts)).toBe(54 - 1 - cellWidth(counts))
    expect(seatBarCells(31, counts)).toBe(6)
    expect(seatBarCells(30, counts)).toBe(0)
    expect(seatBarCells(24, counts)).toBe(0)
  })

  for (const columns of [30, 44, 60, 100]) {
    test(`keeps a seat row's output tokens in a ${columns}-column pane`, async ($, on) => {
      world(on, { tokens: 50_000 })
      await $.agent.spawn({
        tool_use_id: 'toolu_1',
        prompt: 'Implement task 3',
        description: 'Task 3',
        subagentType: 'dforge:impl-sonnet-low',
        provider: { plugin: 'dforge', tier: 'user' },
        parentModel: 'claude-opus-5-5',
        background: false,
        fork: false,
      })
      await $.turn.complete({
        answer: 'done',
        durationMs: 1000,
        isAborted: false,
        turnId: 'turn-1',
        agentId: 'agent-1',
        reason: 'answer',
        usage: { model: 'claude-sonnet-5-5', input_tokens: 20_000, cache_read_input_tokens: 810_000, cache_creation_input_tokens: 12_000, output_tokens: 12_000 },
      })
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: columns }, surface: 'terminal' })
      const row = (await ui.findAll({ type: 'Text' })).find(one => /842k in/.test(one.text))
      expect(row?.text).toMatch(/842k in · ↻96% · 12k out$/)
      expect(cellWidth(row?.text ?? '')).toBeLessThanOrEqual(Math.max(20, columns - 4) - 2)
      const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
      expect(await boxTexts(desktop)).toContain('842k in · ↻96% · 12k out')
    })
  }

  test('groups agents in order, an ended record without an outcome done', () => {
    const one = (agentId: string, isDone: boolean, outcome?: 'done' | 'failed' | null) => ({ agentId, isDone, outcome })
    const keys = (spawns: ReturnType<typeof one>[], waiting: string[]) => agentGroups(spawns, waiting).map(group => [group.key, group.name, group.spawns.map(spawn => spawn.agentId)])
    expect(keys([one('a', false, null), one('b', false, null), one('c', true, 'failed'), one('d', true)], ['a'])).toEqual([
      ['waiting', 'Waiting on you', ['a']],
      ['working', 'Working', ['b']],
      ['failed', 'Failed', ['c']],
      ['done', 'Done', ['d']],
    ])
    // A wait left open on an ended agent never keeps it waiting.
    expect(keys([one('a', true, 'done')], ['a'])).toEqual([['done', 'Done', ['a']]])
    // The ended ones take only the rows the running ones leave.
    const many = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map(id => one(id, false, null))
    expect(keys([one('old', true, 'done'), ...many], [])).toEqual([['working', 'Working', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']]])
    expect(keys([one('d1', true, 'done'), one('d2', true, 'failed'), one('d3', true, 'done'), one('r', false, null)], []).map(group => group[2])).toEqual([['r'], ['d2'], ['d1', 'd3']])
    expect(agentGroups([one('d1', true, 'done'), one('d2', true, 'done'), one('r', false, null)], [], 2).map(group => group.spawns.map(spawn => spawn.agentId))).toEqual([['r'], ['d2']])
  })

  test('keeps every running agent when more run than are shown, and no ended one', () => {
    const ended = [{ agentId: 'd1', isDone: true, outcome: 'done' as const }, { agentId: 'd2', isDone: true, outcome: 'failed' as const }]
    const running = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'].map(agentId => ({ agentId, isDone: false }))
    const keys = (shown?: number) => agentGroups([...ended, ...running], [], shown).map(group => [group.key, group.spawns.map(spawn => spawn.agentId)])
    expect(keys()).toEqual([['working', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']]])
    expect(keys(2)).toEqual([['working', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']]])
  })

  test('lists subagents waiting on you, working, failed and done', async ($, on) => {
    world(on, { tokens: 50_000, agentIds: ['agent-1', 'agent-2', 'agent-3', 'agent-4'] })
    on('tool.check', () => ({ decision: 'ask' }))
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    for (const n of [1, 2, 3, 4]) {
      await $.agent.spawn({ tool_use_id: `toolu_${n}`, prompt: 'Implement', description: `Task ${n}`, subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    }
    await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 'turn-3', agentId: 'agent-3', reason: 'error' })
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 'turn-4', agentId: 'agent-4', reason: 'answer' })
    // Task 1's subagent asks to run a command; Task 2's keeps working.
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
    // The main loop ending a turn and starting another leaves that approval open.
    await $.turn.complete({ answer: 'ok', durationMs: 1000, isAborted: false, turnId: 'turn-5', reason: 'answer' })
    await $.turn.start({ text: 'next', turnId: 't2' })
    const order = async (ui: { findAll: (query: { type: string }) => Promise<{ text: string }[]> }, surface: string, patterns: RegExp[]) => {
      const texts = surface === 'desktop' ? await boxTexts(ui) : (await ui.findAll({ type: 'Text' })).map(one => one.text)
      return patterns.map(pattern => texts.findIndex(text => pattern.test(text)))
    }
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      const at = await order(ui, surface, [
        /^Waiting on you · 1$/, /^⏳ +impl-sonnet-low +Task 1/,
        /^Working · 1$/, /^● +impl-sonnet-low +Task 2/,
        /^Failed · 1$/, /^✗ +impl-sonnet-low +Task 3/,
        /^Done · 1$/, /^✓ +impl-sonnet-low +Task 4/,
      ])
      expect(at.every(index => index >= 0)).toBe(true)
      expect([...at].sort((a, b) => a - b)).toEqual(at)
      // The headline counts a failed agent apart from a finished one.
      if (surface === 'desktop') expect((await ui.find({ key: 'agents-headline' }))?.text).toBe('2 running · 1 done · 1 failed')
      else {
        expect(await ui.find({ type: 'Text', text: /✓ 1/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /✗ 1/ })).toBeDefined()
      }
      await ui.unmount()
    }
    // The approval is given: the call runs, and Task 1's subagent is working again.
    await $.tool.call({ tool: 'Bash', command: 'rm -rf build', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await order(ui, 'terminal', [/^Waiting on you/, /^Working · 2$/])).toEqual([-1, expect.any(Number)])
    expect((await order(ui, 'terminal', [/^Working · 2$/]))[0]).toBeGreaterThan(-1)
  })

  test('the background pill under an approved call settles its wait after the draw', async ($, on) => {
    const clock = world(on, { tokens: 50_000 })
    on('tool.check', () => ({ decision: 'ask' }))
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.tool.check({ tool: 'Bash', input: { command: 'npm test' }, tool_use_id: 'toolu_1' } as never)
    const now = async () => {
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      const isWaiting = (await ui.find({ type: 'Text', text: /approve\?/ })) !== undefined
      const isRunning = (await ui.find({ type: 'Text', text: /running \d/ })) !== undefined
      await ui.unmount()
      return isWaiting ? 'waiting' : isRunning ? 'running' : 'neither'
    }
    expect(await now()).toBe('waiting')
    const pill = await $.ui.mount({ plugin: 'dforge', surface: 'terminal', component: 'ToolProgress', props: { tool_use_id: 'toolu_1', kind: 'background_hint', hint: '(ctrl+b to run in background)' } })
    await pill.unmount()
    await clock.advance(1)
    expect(await now()).toBe('running')
  })

  test('the desktop context legend squares carry the stack bar colors', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.session.start(START)
    await $.session.measure({ ...MEASURE, breakdown: true } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const squares = (await ui.findAll({ type: 'Text' })).filter(one => one.text === '■ ').map(one => one.props.color)
    expect(squares).toEqual(['#1fa8c9', '#c056d6'])
    await ui.unmount()
  })

  test('shows the context, limits, cost and repo', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure({
      context: { tokens: 284_000, window: 650_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23 }],
      cost: { usd: 1.5 },
      changed: ['context', 'rateLimits'],
    })
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      const drawn = JSON.stringify(await ui.drawn())
      expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
      if (surface === 'desktop') {
        // The desktop draws its panels' rows and chips as its own text, its
        // gauges and meters as pictures that name their figures in the alt.
        expect((await ui.find({ key: 'usage-headline' }))?.text).toMatch(/^\$1\.50/)
        expect(drawn).toContain('61% of the handoff budget')
        expect(drawn).toContain('5h limit 23% used')
        expect(drawn).toContain('284k of 650k tokens, handoff at 465k')
        for (const chip of ['⎇ feat/pane', '↑2', '↓1', '~1 changed', '?1 untracked']) expect(drawn).toContain(`"children":["${chip}"]`)
      } else {
        expect(await ui.find({ type: 'Text', text: /\$1\.50/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /feat\/pane/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /23%/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /61%/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /284k of 650k ┃ handoff 465k/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /~1 changed \?1 untracked/ })).toBeDefined()
        // Rows sit two cells in under their section, details two more.
        expect(drawn).toContain('"paddingLeft":2')
      }
      await ui.unmount()
    }
  })

  test('names the repository and the working folder', async ($, on) => {
    expect(repoName('git@github.com:darkraise/darkraise-ai-plugins.git', '/x')).toBe('darkraise/darkraise-ai-plugins')
    expect(repoName('https://gitlab.example.com/group/sub/app.git/', '/x')).toBe('sub/app')
    expect(repoName('ssh://git@host:2222/team/app', '/x')).toBe('team/app')
    expect(repoName(null, 'C:\\code\\shop')).toBe('shop')
    expect(runsText(folderRuns('/home/me/code/shop/web', '/home/me/code/shop', '/home/me'))).toBe('~/code/shop/web')
    world(on, { tokens: 284_000 })
    on('session.cwd', () => ({ value: '/home/me/code/shop/web' }))
    on('session.repo', () => ({ value: { root: '/home/me/code/shop', remote: 'git@github.com:acme/shop.git', internal: false, name: null } }))
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure({
      context: { tokens: 284_000, window: 650_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23 }],
      cost: { usd: 1.5 },
      changed: ['context', 'rateLimits'],
    })
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 120 } }, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^repo acme\/shop$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^dir {2}\/home\/me\/code\/shop\/web$/ })).toBeDefined()
  })

  test('follows the todo list and the task list', async ($, on) => {
    on('tool.call', { tool: 'TaskCreate' }, () => ({ result: { task: { id: '7', subject: 'Ship it' } }, text: 'ok' }))
    world(on, { tokens: 50_000 })
    await $.tool.call({
      tool: 'TodoWrite',
      todos: [
        { content: 'Read the plan', status: 'completed', activeForm: 'Reading' },
        { content: 'Write the pane', status: 'in_progress', activeForm: 'Writing' },
        { content: 'Open the PR', status: 'pending', activeForm: 'Opening' },
      ],
    })
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^1\/3$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /▸ Write the pane/ })).toBeDefined()
    await ui.unmount()

    await $.tool.call({ tool: 'TaskCreate', subject: 'Ship it', description: 'Ship the pane' })
    await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'completed' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^2\/4$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /✓ Ship it/ })).toBeDefined()
  })
})

describe('minimized band', () => {
  test('draws the band in the account\'s frame, with Expand on the top rule', async ($, on) => {
    const shell = { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7k2' }, text: 'Running in the background' }
    world(on, { ...SIGNED_IN, tools: { Bash: () => shell } })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^╭─ me@example\.com · subscription · Remote ○ not connected ─+ $/ })).toBeDefined()
    expect(await ui.find({ key: 'band-expand' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /~\/code\/shop\/web ⎇ feat\/pane\* ↑2 ↓1 ~1 \?1.*\$ 1 shell · longest 0s/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /ctx ▰+▱*┃?▱* 61%.*5h ▰+▱*┊?▱* 23%.*7d .* 61%/ })).toBeDefined()
    // No buttons beside Expand, and no commands.
    expect(await ui.find({ key: 'pane-compact' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /npm run dev/ })).toBeUndefined()
    await ui.unmount()
    const desk = await $.ui.mount({ ...INLINE, surface: 'desktop' })
    const drawn = JSON.stringify(await desk.drawn())
    // The band's head and rows are the desktop's own text, its meters one picture.
    expect((await desk.find({ key: 'band-who-0-left' }))?.text).toMatch(/^me@example\.com · subscription  Remote/)
    // The readings that are words lead, the model's among them, then what runs.
    expect((await desk.find({ key: 'band-rest-0-left' }))?.text).toBe('Opus 5.5  ·  xhigh  ·  $1.50')
    expect((await desk.find({ key: 'band-rest-1-left' }))?.text).toContain('$ 1 shell · longest 0s')
    expect((await desk.findAll({ type: 'Svg' })).map(one => one.props.alt)).toEqual([expect.stringContaining('5h 23%')])
    expect(drawn).not.toContain('npm run dev')
    expect(await desk.find({ key: 'band-expand' })).toBeDefined()
  })

  test('drops the frame below 48 columns, the email beside Expand', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...INLINE, props: { ...INLINE.props, bodyColumns: 40 }, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /╭/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'me@example.com' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ctx 61% ≈?.*· 5h 23%.*· 7d 61%/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^shop.* ⎇ feat\/pane\*/ })).toBeDefined()
  })

  test('says what is blocked or refused on a line of its own', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.tool.call({ tool: 'Bash', command: 'git commit -m "x" -m "Co-Authored-By: Claude <noreply@anthropic.com>"' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /✗ 1 refused/ })).toBeDefined()
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    test(`draws the Guard section on the ${surface} with nothing refused`, async ($, on) => {
      world(on, { tokens: 284_000 })
      const ui = await $.ui.mount({ ...PANE, surface })
      expect(await ui.find({ type: 'Text', text: /on · none refused/ })).toBeDefined()
    })

    test(`says on the ${surface} when the attribution guard is off`, async ($, on) => {
      world(on, { tokens: 284_000, config: { guardAttribution: false } })
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface })
      expect(await ui.find({ type: 'Text', text: /^off$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /none refused/ })).toBeUndefined()
    })
  }

  test('draws above the prompt on the terminal across its width, the hint line left alone', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on, configured({ layout: 'compact' }))
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const band = await $.ui.mount(minimized('terminal'))
    expect(await band.find({ key: 'band-expand' })).toBeDefined()
    expect(await band.find({ type: 'Text', text: /^╭─ me@example\.com/ })).toBeDefined()
    expect(await band.find({ type: 'Text', text: /^╰─+╯$/ })).toBeDefined()
    const rows = (await band.findAll({ type: 'Text' })).map(one => one.text).filter(text => /^[│╰].*[│╯]$/.test(text))
    expect(rows.length).toBeGreaterThan(2)
    for (const row of rows) expect([...row].length).toBe(BAND.props.bodyColumns)
    await band.unmount()
    const hint = await $.ui.mount({ ...HINT, surface: 'terminal' })
    expect(await hint.find({ key: 'band-expand' })).toBeUndefined()
    expect(await hint.find({ type: 'Text', text: /me@example\.com/ })).toBeUndefined()
  })

  test('leaves the slot above the prompt to a survey', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on, configured({ layout: 'compact' }))
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const band = await $.ui.mount({ ...minimized('terminal'), props: { ...BAND.props, hasSurvey: true } })
    expect(await band.find({ key: 'band-expand' })).toBeUndefined()
    expect(await band.find({ key: 'engine' })).toBeDefined()
  })

  test('leads the line with the shells with ◐ while background work runs', async ($, on) => {
    const shell = { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7k2' }, text: 'Running in the background' }
    world(on, { ...SIGNED_IN, tools: { Bash: () => shell } })
    signedIn(on, configured({ layout: 'compact' }))
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.tool.call({ tool: 'Bash', command: 'npm test', run_in_background: true } as never)
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId: 't1', reason: 'answer' })
    const box = await $.ui.mount(minimized('terminal'))
    expect(await box.find({ type: 'Text', text: /^│ ◐ ~\/code\/shop.*\$ 1 shell/ })).toBeDefined()
  })

  test('is used docked too when minimized', async ($, on) => {
    world(on, { tokens: 284_000, config: { layout: 'compact' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /ctx ▰+▱*┃?▱* 61%/ })).toBeDefined()
  })

  for (const surface of SURFACES) {
    test(`Minimize closes the pane and saves the layout on ${surface}`, async ($, on) => {
      const written: Record<string, string> = {}
      const closed: string[] = []
      const openedRows: (number | undefined)[] = []
      world(on, { tokens: 284_000, closed, written, openedRows, config: {} })
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      const full = await $.ui.mount({ ...PANE, surface })
      await full.press({ key: 'pane-minimize' })
      expect(closed).toEqual(['dforge'])
      expect(JSON.parse(written[CONFIG] ?? '{}').layout).toBe('compact')
      await full.unmount()
      const inline = await $.ui.mount({ ...INLINE, surface })
      expect(await inline.find({ key: 'pane-minimize' })).toBeUndefined()
      openedRows.length = 0
      await inline.press({ key: 'band-expand' })
      expect(JSON.parse(written[CONFIG] ?? '{}').layout).toBe('full')
      // Saving does not reload the mod, so the pane opened for the band's rows is asked for the full one.
      expect(openedRows).toEqual([undefined])
    })

    test(`draws the minimized band on ${surface}`, async ($, on) => {
      world(on, SIGNED_IN)
      signedIn(on, configured({ layout: 'compact' }))
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      await $.session.measure(MEASURE)
      const band = await $.ui.mount(minimized(surface))
      expect(await band.find({ key: 'band-expand' })).toBeDefined()
      const drawn = JSON.stringify(await band.drawn())
      expect(drawn).toContain('me@example.com')
      expect(drawn).toContain('5h')
    })

    test(`Expand on the minimized band opens the pane on ${surface}`, async ($, on) => {
      const written: Record<string, string> = {}
      const opened: string[] = []
      world(on, { tokens: 284_000, opened, written, config: { layout: 'compact' } })
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      // Left on the settings view, as closing the settings pane by hand leaves it.
      await $.command.run({ ...COCKPIT, args: 'settings' })
      opened.length = 0
      const docking = await $.ui.mount(minimized(surface, { columns: 160, rows: 50, isFullscreen: true }))
      await docking.press({ key: 'band-expand' })
      expect(opened).toEqual(['dforge'])
      // auto is the default, so saving it drops the key.
      expect(JSON.parse(written[CONFIG] ?? '{"layout":"unwritten"}').layout).toBeUndefined()
      await docking.unmount()
      const pane = await $.ui.mount({ ...PANE, surface })
      expect(await pane.find({ type: 'Text', text: 'Settings' })).toBeUndefined()
      await pane.unmount()
      // Minimized again for the next session, which reads the file afresh.
      written[CONFIG] = JSON.stringify({ layout: 'compact' })
      await $.session.start(START)
      const main = await $.ui.mount(minimized(surface, { columns: 100, rows: 50, isFullscreen: false }))
      await main.press({ key: 'band-expand' })
      expect(JSON.parse(written[CONFIG] ?? '{}').layout).toBe('full')
    })

    test(`draws nothing above the prompt while expanded on ${surface}`, async ($, on) => {
      world(on, { tokens: 284_000 })
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      const band = await $.ui.mount({ ...BAND, surface })
      expect(await band.find({ key: 'band-expand' })).toBeUndefined()
    })
  }

  test('leaves the slot above the prompt to a survey', async ($, on) => {
    world(on, { tokens: 284_000, config: { layout: 'compact' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const band = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'desktop' })
    expect(await band.find({ key: 'band-expand' })).toBeUndefined()
  })

  test('offers no Minimize where no band is drawn above the prompt', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
    expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
    expect(await ui.find({ key: 'pane-minimize' })).toBeUndefined()
  })

  test('a minimized session opens no pane and closes one left up', async ($, on) => {
    const opened: string[] = []
    const closed: string[] = []
    world(on, { tokens: 284_000, opened, closed, config: { layout: 'compact' } })
    await $.session.start(START)
    await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as never)
    expect(opened).toEqual([])
    expect(closed).toEqual(['dforge'])
  })

  // Saving a setting writes the file and updates the settings atom.
  test('a setting saved from a minimized cockpit keeps its settings open', async ($, on) => {
    const closed: string[] = []
    world(on, { tokens: 284_000, closed, config: { layout: 'compact' } })
    await $.command.run({ ...COCKPIT, args: 'settings' })
    await $.session.start(START)
    expect(closed).toEqual([])
  })

  test('a minimized session with no pane up closes nothing', async ($, on) => {
    const opened: string[] = []
    const closed: string[] = []
    world(on, { tokens: 284_000, opened, closed, isPaneShut: true, config: { layout: 'compact' } })
    await $.session.start(START)
    await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as never)
    expect(opened).toEqual([])
    expect(closed).toEqual([])
  })

  test('keeps the repo reading fresh while minimized', async ($, on) => {
    world(on, { ...SIGNED_IN, isPaneShut: true })
    signedIn(on, configured({ layout: 'compact' }))
    await $.session.start(START)
    await $.session.measure(MEASURE)
    const band = await $.ui.mount(minimized('terminal'))
    expect(await band.find({ type: 'Text', text: /⎇ feat\/pane\*/ })).toBeDefined()
  })

  test('/dforge:cockpit expands a minimized cockpit', async ($, on) => {
    const written: Record<string, string> = {}
    const opened: string[] = []
    world(on, { tokens: 284_000, opened, written, config: { layout: 'compact' } })
    await $.session.start(START)
    opened.length = 0
    await $.command.run(COCKPIT)
    expect(opened).toEqual(['dforge'])
    // auto is the default, so saving it leaves an object without the key.
    expect(JSON.parse(written[CONFIG] ?? '{"layout":"unwritten"}')).toEqual({})
  })

  for (const [layout, want] of [
    ['compact', ['dforge']],
    ['auto', []],
  ] as const) {
    test(`Back from the settings ${want.length > 0 ? 'closes the pane' : 'keeps the pane'} with layout ${layout}`, async ($, on) => {
      const closed: string[] = []
      world(on, { tokens: 284_000, closed, config: { layout } })
      await $.session.start(START)
      closed.length = 0
      await $.command.run({ ...COCKPIT, args: 'settings' })
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      await ui.press({ key: 'settings-back' })
      expect(closed).toEqual([...want])
    })
  }

  test('full keeps the sections above the prompt', async ($, on) => {
    world(on, { tokens: 284_000, config: { layout: 'full' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeDefined()
  })

  test('an unknown layout reads as auto', async ($, on) => {
    world(on, { tokens: 284_000, config: { layout: 'tiles' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const docked = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await docked.find({ type: 'Button', text: '▾ Context' })).toBeDefined()
    await docked.unmount()
    const inline = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await inline.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await inline.find({ type: 'Button', text: '▸ Context' })).toBeUndefined()
  })
})

describe('repo card', () => {
  test('keeps the last reading when git status outruns its timeout, not when git is gone', async ($, on) => {
    const w: World = { ...SIGNED_IN }
    const clock = world(on, w)
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const isShown = async () => JSON.stringify(await ui.drawn()).includes('feat/pane')
    await clock.advance(12_000)
    expect(await isShown()).toBe(true)
    w.gitStatusOut = 'timeout'
    await clock.advance(12_000)
    expect(await isShown()).toBe(true)
    w.gitStatusOut = 'missing'
    await clock.advance(12_000)
    expect(await isShown()).toBe(false)
  })
})

describe('pane controls', () => {
  test('a docked terminal pane shorter than the cards still draws the cards', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 20 } }, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeDefined()
    expect(await ui.find({ key: 'pane-density' })).toBeUndefined()
    expect(await ui.find({ key: 'pane-short' })).toBeUndefined()
  })

  test('saves through dforge-config, under the lock every writer of the file takes', async ($, on) => {
    const written: Record<string, string> = {}
    const runs: string[] = []
    world(on, { tokens: 284_000, written, runs, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'context-title' })
    expect(runs.filter(run => run.includes(' set '))).toEqual([expect.stringMatching(/^node .*\/scripts\/lib\/dforge-config\.mjs set collapsed context$/)])
    expect(JSON.parse(written[CONFIG] ?? '{}').collapsed).toBe('context')
    expect(await ui.find({ type: 'Button', text: '▸ Context' })).toBeDefined()
  })

  test('without node a save writes the settings file itself', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, written, config: {}, isNodeMissing: true })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'context-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}').collapsed).toBe('context')
    expect(await ui.find({ type: 'Button', text: '▸ Context' })).toBeDefined()
  })

  for (const surface of SURFACES) {
    test(`the pane's own buttons sit in a row below the account on ${surface}`, async ($, on) => {
      world(on, SIGNED_IN)
      signedIn(on)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface })
      const drawn = JSON.stringify(await ui.drawn())
      const at = (key: string) => drawn.indexOf(`"key":"${key}"`)
      expect(at('pane-controls')).toBeGreaterThan(at('account'))
      expect(at('pane-controls')).toBeLessThan(at('context'))
      const controls = JSON.stringify(await ui.find({ key: 'pane-controls' }))
      for (const key of ['pane-settings', 'pane-minimize']) expect(controls).toContain(`"${key}"`)
      const context = JSON.stringify(await ui.find({ key: 'context' }))
      expect(context).toContain('"pane-compact"')
      expect(context).not.toContain('"pane-settings"')
      expect((await ui.find({ key: 'pane-settings' }))?.props.label).toBe('⚙ Settings')
      expect((await ui.find({ key: 'pane-minimize' }))?.props.label).toBe('▁ Minimize')
    })
  }

  test('the pane buttons lead with the account hidden', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on, configured({ sections: 'context,usage' }))
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn.indexOf('"key":"pane-controls"')).toBeGreaterThan(-1)
    expect(drawn.indexOf('"key":"pane-controls"')).toBeLessThan(drawn.indexOf('"key":"context"'))
  })

  test('the context card shows the estimate until the first response', async ($, on) => {
    const w: World = { tokens: undefined }
    world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /≈218k estimated/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Messages/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /no reading yet/ })).toBeUndefined()
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(JSON.stringify(await desk.find({ key: 'context' }))).toContain('≈218k estimated')
    await desk.unmount()
    w.tokens = 284_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const read = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await read.find({ type: 'Text', text: /estimated/ })).toBeUndefined()
    expect(await read.find({ type: 'Text', text: /% of handoff/ })).toBeDefined()
  })

  test('reads the context as a tool starts, not only once it ends', async ($, on) => {
    const w: World = {
      tokens: 100_000,
      tools: {
        Bash: () => {
          w.tokens = 150_000
          return { result: 'ok', text: 'ok' }
        },
      },
    }
    world(on, w)
    await $.tool.call({ tool: 'Bash', command: 'sleep 60' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^trend/ })).toBeDefined()
  })

  test('opens the pane before the reads that run processes', async ($, on) => {
    const log: unknown[] = []
    world(on, { ...SIGNED_IN, opened: log as string[], gitRuns: log as string[] })
    signedIn(on)
    await $.session.start(START)
    expect(log[0]).toBe('dforge')
    expect(log.length).toBeGreaterThan(1)
  })

})

describe('/dforge:cockpit', () => {
  test('says the pane opened when Claude Code draws it', async ($, on) => {
    world(on, { tokens: 284_000 })
    const answer = await $.command.run(COCKPIT)
    expect(answer.text).toBe('Cockpit pane opened.')
  })

  test('says why when Claude Code holds the pane back', async ($, on) => {
    world(on, { tokens: 284_000, open: { isPlaced: false, reason: 'this desktop app places no panes' } })
    const answer = await $.command.run(COCKPIT)
    expect(answer.text).toBe('Cockpit pane is waiting: this desktop app places no panes')
  })

  test('registers no command of its own: the command file names it', async ($, on) => {
    const registered: string[] = []
    world(on, { tokens: 284_000, registered })
    await $.session.start(START)
    expect(registered).toEqual([])
  })

  test('answers an unknown argument with its usage and opens nothing', async ($, on) => {
    const opened: string[] = []
    world(on, { tokens: 284_000, opened })
    const answer = await $.command.run({ ...COCKPIT, args: 'bogus' })
    expect(answer.text).toBe('Unknown argument "bogus". Usage: /dforge:cockpit [settings | notify test | notify mention <id>]')
    expect(opened).toEqual([])
  })
})

describe('buttons', () => {
  test('wear a rounded box, the accent on the one that matters', async ($, on) => {
    const w: World = { ...SIGNED_IN, tokens: 200_000 }
    world(on, w)
    signedIn(on, configured({ handoffTokens: 400_000 }))
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await ui.find({ key: 'pane-handoff-box' }))?.props).toMatchObject({ borderStyle: 'round', borderColor: 'inactive' })
    expect((await ui.find({ key: 'pane-handoff' }))?.props).toMatchObject({ plain: true })
    expect((await ui.find({ key: 'pane-handoff-hotkey' }))?.props.hotkey).toBe('h')
    await ui.unmount()
    // Past 80% of the budget, Hand off is the one to press.
    w.tokens = 350_000
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await ui.find({ key: 'pane-handoff-box' }))?.props.borderColor).toBe('permission')
    expect((await ui.find({ key: 'pane-compact-box' }))?.props.borderColor).toBe('inactive')
  })

  test('underline the hotkey letter', async ($, on) => {
    world(on, { ...SIGNED_IN })
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const compact = await ui.find({ key: 'pane-compact' })
    expect(compact?.props).toMatchObject({ label: '⇣ Compact', plain: true })
    expect(compact?.props.hotkey).toBeUndefined()
    expect(JSON.stringify(compact?.children)).toContain('{"type":"Text","props":{"underline":true},"children":["C"]}')
    // A section's title is drawn in its card's color.
    expect((await ui.find({ key: 'context-title' }))?.children[0]).toMatchObject({ type: 'Text', props: { color: 'cyan', bold: true }, children: ['▾ Context'] })
    // The hotkey rides on a hidden twin that presses the same thing.
    expect((await ui.find({ key: 'pane-settings-hotkey-box' }))?.props.display).toBe('none')
    expect((await ui.find({ key: 'pane-settings-hotkey' }))?.props.hotkey).toBe('s')
    await ui.press({ key: 'pane-settings-hotkey' })
    // The settings controls are single-line buttons, the hotkey on the button itself.
    expect((await ui.find({ key: 'settings-back' }))?.props).toMatchObject({ label: 'Back', hotkey: 'b' })
    expect(await ui.find({ key: 'settings-back-box' })).toBeUndefined()
  })

  test('the settings view draws Back above its rows, where a short pane still shows it', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    const drawn = JSON.stringify(await ui.drawn())
    const at = (key: string) => drawn.indexOf(`"key":"${key}"`)
    expect(at('settings-actions')).toBeGreaterThan(at('settings-tabs'))
    expect(at('settings-actions')).toBeLessThan(at('set-group-Cockpit'))
  })

  test('read as on, chosen or off in the settings', async ($, on) => {
    world(on, { tokens: 50_000 })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect((await ui.find({ key: 'set-layout-auto' }))?.props).toMatchObject({ variant: 'primary' })
    expect((await ui.find({ key: 'set-layout-auto' }))?.props.dimColor).not.toBe(true)
    expect(await ui.find({ key: 'set-layout-auto-box' })).toBeUndefined()
    expect((await ui.find({ key: 'set-layout-full' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ key: 'set-openAtStart-toggle' }))?.props.label).toBe('● On')
    await ui.press({ key: 'settings-tab-Notifications' })
    expect((await ui.find({ key: 'set-notify-kind-task' }))?.props).toMatchObject({ label: '○ task', dimColor: true })
    expect((await ui.find({ key: 'settings-back' }))?.props.hotkey).toBe('b')
  })
})

describe('desktop', () => {
  test('fits many plan segments inside the drawing', () => {
    const many = segmentsSvg(Array<'todo'>(100).fill('todo'), 120)
    const rects = [...many.matchAll(/<rect x="([\d.]+)" y="0" width="([\d.]+)"/g)]
    expect(rects).toHaveLength(100)
    for (const [, x, width] of rects) expect(Number(x) + Number(width)).toBeLessThanOrEqual(120)
  })

  test('draws meters, a trend, a stack, run segments and a badge as SVG', () => {
    expect(paint('cyan')).toBe('#1fa8c9')
    expect(paint('#ff8700')).toBe('#ff8700')
    expect(paint('promptBorder')).toBe('#8a8a99')
    expect(svgWidth(10)).toBe(120)
    expect(svgWidth(56)).toBe(420)
    const meter = meterSvg(0.25, 200, 'success', [{ at: 0.5 }, { at: 0.75, isDashed: true }])
    expect(meter).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="12"')
    expect(meter).toContain('width="50" height="8" rx="4" fill="#3fb36b"')
    expect(meter).toContain('<line x1="100"')
    expect(meter).toContain('stroke-dasharray="2 2"')
    expect(meterSvg(0, 200, 'red')).not.toContain('#e5534b')
    expect(trendSvg([1], 100, 'cyan')).not.toContain('<path')
    expect(trendSvg([1, 3, 2], 100, 'cyan')).toContain('<circle cx="96"')
    expect(stackSvg([3, 1], ['cyan', 'magenta'], 100)).toContain('<rect x="75" y="0" width="25" height="10" fill="#c056d6"/>')
    const segments = segmentsSvg(['done', 'active', 'todo', 'blocked'], 100)
    expect(segments.match(/<rect /g)).toHaveLength(4)
    expect(segments).toContain('#4f7cff')
    expect(segments).toContain('#e5534b')
    expect(avatarSvg('<me>', undefined)).toContain('>&#60;</text>')
    const named = labelledMeterSvg(0.4, 300, 'cyan', [{ at: 0.6 }], [
      { at: 0, text: '412k / 1.0M' },
      { at: 0.6, text: 'handoff 604k' },
      { at: 0.62, text: 'compacts 620k' },
    ])
    expect(named).toContain('text-anchor="start"')
    expect(named).toContain('>handoff 604k</text>')
    expect(named).not.toContain('compacts 620k')
    // A label that would overlap its neighbour slides clear instead.
    const slid = labelledMeterSvg(0.44, 300, 'cyan', [{ at: 0.72 }], [
      { at: 0, text: '284k / 650k' },
      { at: 0.92, text: 'compacts 600k' },
      { at: 0.72, text: 'handoff 465k' },
    ])
    expect(slid).toContain('>handoff 465k</text>')
    expect(slid).toContain('>compacts 600k</text>')
    expect(slid.indexOf('handoff')).toBeGreaterThan(slid.indexOf('compacts'))
    expect(trendSvg([1, 3], 100, 'cyan', 40, { top: '+2k', bottom: '2 turns' })).toContain('>+2k</text>')
    const dial = gaugeSvg(0.5, 'warning', 100, '50%', 0.25)
    expect(dial).toContain('fill="#d4a017">50%</text>')
    expect(dial.match(/<path /g)).toHaveLength(2)
    expect(dial).toContain('<line ')
    expect(gaugeSvg(0, 'success', 100, '0%').match(/<path /g)).toHaveLength(1)
    const row = gaugeTileSvg({ dial: gaugeSvg(0.5, 'warning', 100, '50%', null, true), key: 'Context', notes: [[{ text: 'of handoff' }]] }, 140)
    expect(row).toContain('class="fg">50%</text>')
    expect(row).toContain('>CONTEXT</text>')
    const seat = seatSvg(0.5, 0.8, 200, 'magenta')
    expect(seat).toContain('fill-opacity="0.45"')
    expect(seat).not.toContain('<text')
  })

  test('draws the cards with vectors and native buttons on desktop alone', async ($, on) => {
    const w: World = { tokens: 100_000, env: { HOME: '/home/me' }, files: { '/home/me/.claude.json': { text: '{"oauthAccount":{"emailAddress":"me@example.com"}}' } } }
    world(on, w)
    await $.session.start(START)
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-0', reason: 'answer' })
    w.tokens = 160_000
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' })
    await $.session.measure({ ...MEASURE, context: { tokens: 160_000, window: 650_000 } })
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const drawn = JSON.stringify(await desk.drawn())
    // Each panel and the gauges are one drawing, saying in its alt what it shows.
    expect(drawn).toContain('160k of 650k tokens, handoff at 465k')
    expect(drawn).toContain('Context over the last 2 readings, +60k on the last')
    expect(drawn).toContain('5h limit 23% used')
    expect(drawn).toContain('34% of the handoff budget')
    // The flight deck: the account first, then the activity, then the gauges.
    expect(drawn.indexOf('"key":"account"')).toBeGreaterThan(-1)
    expect(drawn.indexOf('"key":"account"')).toBeLessThan(drawn.indexOf('"key":"gauges"'))
    expect(drawn.indexOf('"key":"gauges"')).toBeLessThan(drawn.indexOf('"key":"context"'))
    expect(drawn).toContain('handoff 465k')
    expect(await desk.find({ type: 'Text', text: /trend/ })).toBeUndefined()
    expect(await desk.find({ type: 'Text', text: '▁█' })).toBeUndefined()
    expect(await desk.find({ key: 'pane-compact' })).toBeDefined()
    expect(await desk.find({ key: 'pane-compact-box' })).toBeUndefined()
    await desk.unmount()
    const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await term.find({ type: 'Svg' })).toBeUndefined()
    expect(await term.find({ key: 'pane-compact-box' })).toBeDefined()
  })

  test('a collapsed panel draws its title and headline alone, and its title toggles it', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { collapsed: 'usage,context' }, written })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await ui.find({ key: 'usage-title' }))?.props.label).toBe('▸ Usage')
    expect((await ui.find({ key: 'usage-headline' }))?.text).toMatch(/^\$1\.50/)
    expect(await ui.find({ key: 'usage-line-0' })).toBeUndefined()
    // A collapsed Context keeps its buttons and drops its meter.
    const meterAlt = async () => (await ui.findAll({ type: 'Svg' })).map(one => one.props.alt).filter(alt => alt === '284k of 650k tokens, handoff at 465k')
    expect(await meterAlt()).toEqual([])
    expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
    await ui.press({ key: 'context-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'usage' })
    expect((await ui.find({ key: 'context-title' }))?.props.label).toBe('▾ Context')
    expect(await meterAlt()).toHaveLength(1)
    // Repo's rows go with its title and come back with it.
    expect(await ui.find({ key: 'repo-line-0' })).toBeDefined()
    await ui.press({ key: 'repo-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'usage,repo' })
    expect(await ui.find({ key: 'repo-line-0' })).toBeUndefined()
    expect(await ui.find({ key: 'repo-headline' })).toBeDefined()
    await ui.press({ key: 'repo-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'usage' })
    expect(await ui.find({ key: 'repo-line-0' })).toBeDefined()
  })

  test('opens the pane when the desktop joins', async ($, on) => {
    const opened: string[] = []
    world(on, { tokens: 100_000, opened, isPaneShut: true })
    await $.session.attach({ surface: 'mobile', clientId: 'mobile:default' } as never)
    expect(opened).toEqual([])
    await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as never)
    expect(opened).toEqual(['dforge'])
  })

  test('leaves the pane shut on a desktop joining when Show at start is off', async ($, on) => {
    const opened: string[] = []
    world(on, { tokens: 100_000, opened, isPaneShut: true, config: { openAtStart: false } })
    await $.session.start(START)
    await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as never)
    expect(opened).toEqual([])
  })
})

describe('native rows', () => {
  // A stand-in element table: what native.tsx draws comes back as plain
  // objects. A Text keeps no key, as on a real surface.
  const TABLE = { Box: 'Box', Text: 'Text', Svg: 'Svg' } as never
  const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'

  test('maps the named colors to theme keys and passes the rest through', () => {
    expect(['green', 'red', 'yellow', 'cyan', 'blue', 'magenta', 'gray', 'white'].map(name => themeColor(name))).toEqual(['success', 'error', 'warning', 'suggestion', 'suggestion', 'planMode', 'subtle', 'text'])
    expect(themeColor('#ff8700')).toBe('#ff8700')
    expect(themeColor('permission')).toBe('permission')
    expect(themeColor(undefined)).toBeUndefined()
  })

  test('A23: a chip has no background', () => {
    const chip = nativeRun(TABLE, 'k', { text: 'x', chip: true }) as { props: Record<string, unknown> }
    expect(chip).toEqual({ type: 'Text', props: { size: 'caption' }, children: ['x'] })
    expect('backgroundColor' in chip.props).toBe(false)
  })

  test('draws a run as the desktop text, a chip as caption text', () => {
    expect(nativeRun(TABLE, 'run', { text: '12m', color: 'green', bold: true, mono: true })).toEqual({ type: 'Text', props: { color: 'success', weight: 'semibold', mono: true }, children: ['12m'] })
    expect(nativeRun(TABLE, 'run', { text: 'Opus 5.5', color: 'cyan', chip: true })).toEqual({ type: 'Text', props: { color: 'suggestion', size: 'caption' }, children: ['Opus 5.5'] })
    expect(nativeRun(TABLE, 'run', { text: 'done', faint: true })).toEqual({ type: 'Text', props: { dimColor: true }, children: ['done'] })
  })

  test('draws each kind of panel line', () => {
    // Text: its left cut at the end beside its right, an indent in cells.
    expect(nativeLine(TABLE, 'row', { kind: 'text', small: true, indent: 15, left: [{ text: 'a' }], right: [{ text: 'b' }] })).toEqual({
      type: 'Box',
      props: { key: 'row', flexDirection: 'row', justifyContent: 'space-between', columnGap: 'sm', paddingLeft: 2 },
      children: [
        { type: 'Box', props: { key: 'row-left', flexGrow: 1, flexShrink: 1 }, children: [{ type: 'Text', props: { size: 'footnote', wrap: 'truncate-end' }, children: [{ type: 'Text', children: ['a'] }] }] },
        { type: 'Box', props: { key: 'row-right', flexShrink: 0 }, children: [{ type: 'Text', props: { size: 'footnote' }, children: [{ type: 'Text', children: ['b'] }] }] },
      ],
    })
    expect(nativeLine(TABLE, 'note', { kind: 'text', wrap: true, left: [{ text: 'a long note' }] })).toMatchObject({ children: [{ children: [{ props: { wrap: 'wrap' } }] }] })
    expect(nativeLine(TABLE, 'chips', { kind: 'chips', chips: [{ text: 'one' }, { text: 'two', color: 'red' }] })).toEqual({
      type: 'Box',
      props: { key: 'chips', flexDirection: 'row', flexWrap: 'wrap', gap: 'xs' },
      children: [
        { type: 'Text', props: { size: 'caption' }, children: ['one'] },
        { type: 'Text', props: { color: 'error', size: 'caption' }, children: ['two'] },
      ],
    })
    const badge = nativeLine(TABLE, 'who', { kind: 'badge', svg: PICTURE, lines: [[{ text: 'me@example.com' }], [{ text: 'Me' }]] })
    expect(badge).toMatchObject({ type: 'Box', props: { key: 'who', flexDirection: 'row' }, children: [{ type: 'Svg', props: { source: PICTURE } }, { type: 'Box', props: { key: 'who-lines' } }] })
    expect((badge as { children: { children?: unknown[] }[] }).children[1]?.children).toMatchObject([{ type: 'Text', props: { wrap: 'truncate-end' } }, { type: 'Text', props: { size: 'footnote' } }])
    expect(nativeLine(TABLE, 'bar', { kind: 'picture', svg: PICTURE, alt: 'a bar' })).toEqual({ type: 'Svg', props: { source: PICTURE, alt: 'a bar' } })
    // A surface without pictures draws none.
    expect(nativeLine({ Box: 'Box', Text: 'Text' } as never, 'bar', { kind: 'picture', svg: PICTURE })).toBe(false)
  })

  test('draws a text line without its right half or indent, and a badge without pictures', () => {
    // No right half draws no box for it, and no indent no padding; a dim run is dimmed.
    expect(nativeLine(TABLE, 'row', { kind: 'text', left: [{ text: 'a', dim: true }] })).toEqual({
      type: 'Box',
      props: { key: 'row', flexDirection: 'row', justifyContent: 'space-between', columnGap: 'sm' },
      children: [{ type: 'Box', props: { key: 'row-left', flexGrow: 1, flexShrink: 1 }, children: [{ type: 'Text', props: { wrap: 'truncate-end' }, children: [{ type: 'Text', props: { dimColor: true }, children: ['a'] }] }] }],
    })
    expect(nativeLine({ Box: 'Box', Text: 'Text' } as never, 'who', { kind: 'badge', svg: PICTURE, lines: [[{ text: 'me@example.com' }], [{ text: 'Me' }]] })).toEqual({
      type: 'Box',
      props: { key: 'who', flexDirection: 'row', alignItems: 'center', columnGap: 'sm' },
      children: [
        {
          type: 'Box',
          props: { key: 'who-lines', flexDirection: 'column', flexShrink: 1 },
          children: [
            { type: 'Text', props: { wrap: 'truncate-end' }, children: [{ type: 'Text', children: ['me@example.com'] }] },
            { type: 'Text', props: { size: 'footnote', wrap: 'truncate-end' }, children: [{ type: 'Text', children: ['Me'] }] },
          ],
        },
      ],
    })
  })
})

describe('pane graphics', () => {
  test('draw sparklines, marked tracks, stacked bars and window pace', () => {
    expect(sparkline([0, 50, 100])).toBe('▁▅█')
    expect(sparkline([7, 7])).toBe('▄▄')
    expect(track(0.5, 10, [{ at: 0.8, glyph: '┃', name: 'handoff' }])).toEqual([
      { text: '▰▰▰▰▰', kind: 'fill' },
      { text: '▱▱▱', kind: 'empty' },
      { text: '┃', kind: 'mark', mark: 'handoff' },
      { text: '▱', kind: 'empty' },
    ])
    expect(stackedRuns([180, 38, 1], 20)).toEqual([15, 4, 1])
    expect(stackedRuns([0, 0], 10)).toEqual([0, 0])
    expect(windowElapsed('five_hour', 1_000_000 + 3_600_000, 1_000_000)).toBe(0.8)
    expect(windowElapsed('spend_limit', 5, 1)).toBeNull()
  })

  test('keeps a trend of the context readings', async ($, on) => {
    const w: World = { tokens: 100_000 }
    world(on, w)
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-0', reason: 'answer' })
    w.tokens = 160_000
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: '▁█' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\+60k/ })).toBeDefined()
  })
})

describe('band lines', () => {
  const hour = 3_600_000
  const input = {
    cwd: '/home/me/code/shop/web/src',
    root: '/home/me/code/shop',
    home: '/home/me',
    repo: { branch: 'feat/a-rather-long-branch-name', ahead: 2, behind: 1, changed: 1, untracked: 2 },
    context: { tokens: 284_000, limit: 465_000, window: 650_000 },
    turnsLeft: 9,
    limits: [
      { kind: 'five_hour', percent: 23, resetsAt: 2 * hour },
      { kind: 'seven_day', percent: 61, resetsAt: 86 * hour },
    ],
    agents: 1,
    shells: { count: 2, longest: 12 * 60_000 },
    now: 0,
  }
  const text = (runs: { text: string }[]) => runs.map(run => run.text).join('')

  test('draws the fullest tier with the repo, agents, shells and pace', () => {
    const [one, two] = bandLines(input, 0)
    expect(text(one)).toBe('~/code/shop/web/src ⎇ feat/a-rather-long-branch-name* ↑2 ↓1 ~1 ?2  ·  ● 1 agent  ·  $ 2 shells · longest 12m')
    expect(text(two)).toBe('ctx ▰▰▰▰▱▱▱┃▱▱ 61% · ≈9 turns  ·  5h ▰▰▱▱┊▱▱▱ 23% on pace · 2h0m  ·  7d ▰▰▰┊▰▱▱▱ 61% out in 2d4h')
  })

  const full = {
    ...input,
    model: 'claude-opus-5-5[1m]',
    effort: 'xhigh',
    style: 'Explanatory',
    cache: 0.93,
    usd: 1.2,
    turn: { kind: 'running' as const, since: -134_000, tool: 'Bash' },
    run: { done: 3, total: 6, round: '2/5', blocked: 0 },
  }

  test('draws what dr-status drew: model, effort, style, turn, run, cache and cost', () => {
    const [one, two] = bandLines(full, 0)
    expect(text(one)).toBe(
      '~/code/shop/web/src ⎇ feat/a-rather-long-branch-name* ↑2 ↓1 ~1 ?2  ·  Opus 5.5  ·  xhigh  ·  Explanatory  ·  ▸ 2m14s · Bash  ·  run 3/6 r2/5  ·  ● 1 agent  ·  $ 2 shells · longest 12m',
    )
    expect(text(two)).toBe('ctx ▰▰▰▰▱▱▱┃▱▱ 61% · ≈9 turns  ·  cache ▰▰▰▰▰▰▰▱ 93%  ·  $1.20  ·  5h ▰▰▱▱┊▱▱▱ 23% on pace · 2h0m  ·  7d ▰▰▰┊▰▱▱▱ 61% out in 2d4h')
    // The cache ramp runs on what missed: 93% hit is green.
    expect(two.find(run => run.text === '93%')?.color).toBe('success')
    expect(one.find(run => run.text === 'xhigh')?.color).toBe('#af87ff')
    const [small, smallTwo] = bandLines(full, 3)
    expect(text(small)).toBe('shop ⎇ feat/a-rather-l…* · Opus · xhigh · Explanatory · ▸ 2m14s · run 3/6 · ● 1 · $ 2')
    expect(text(smallTwo)).toBe('ctx 61% · cache 93% · $1.20 · 5h 23% · 7d 61%')
    for (const width of [200, 120, 80, 50]) {
      const [a, b] = fitBand(full, width)
      expect(runsWidth(a)).toBeLessThanOrEqual(width)
      expect(runsWidth(b)).toBeLessThanOrEqual(width)
    }
  })

  test('says a turn waiting on the person, a failed turn and a blocked run', () => {
    const line = (change: object) => text(bandLines({ ...full, lines: [['turn', 'run'], []], ...change }, 0)[0])
    expect(line({ turn: { kind: 'waiting', since: -12_000, tool: null } })).toBe('approve? 12s  ·  run 3/6 r2/5')
    expect(line({ turn: { kind: 'asking', since: -12_000, tool: null } })).toBe('asking 12s  ·  run 3/6 r2/5')
    expect(line({ turn: { kind: 'failed', since: 0, tool: null }, run: { done: 3, total: 6, round: null, blocked: 1 } })).toBe('turn failed  ·  run 3/6 blocked')
    expect(line({ turn: null, run: null })).toBe('')
    expect(line({ turn: { kind: 'running', since: 0, tool: 'mcp__darkmem__memory_search' } })).toBe('▸ 0s · mcp__darkmem__memor…  ·  run 3/6 r2/5')
  })

  test('draws the lines the settings pick, in their order', () => {
    const [one, two] = bandLines({ ...full, lines: [['git', 'ctx'], ['time', 'model']] }, 2)
    expect(text(one)).toBe('⎇ feat/a-rather-l…* ↑2 ↓1 · ctx 61% ≈9t')
    expect(text(two)).toMatch(/^\d\d:\d\d · Opus 5\.5$/)
    expect(bandLines({ ...full, lines: [[], ['cost']] }, 0).map(text)).toEqual(['', '$1.20'])
  })

  test('reads and toggles the band line settings', () => {
    expect(bandLinesFrom('', '')).toEqual([[...BAND_DEFAULT_LINES[0]], [...BAND_DEFAULT_LINES[1]]])
    expect(bandLinesFrom('none', 'ctx, DIR ctx bogus')).toEqual([[], ['ctx', 'dir']])
    // A segment both lines name stays on the first.
    expect(bandLinesFrom('cost', '')).toEqual([['cost'], ['ctx', 'cache', '5h', '7d']])
    const lines = bandLinesFrom('', '')
    expect(bandLineToggled(lines, 1, 'dir')).toEqual(['git,model,effort,style,turn,run,agents,shells', 'ctx,cache,cost,5h,7d,dir'])
    expect(bandLineToggled(lines, 1, 'ctx')).toEqual(['', 'cache,cost,5h,7d'])
    expect(bandLineToggled(lines, 0, 'time')).toEqual(['dir,git,model,effort,style,turn,run,agents,shells,time', ''])
    expect(bandLineToggled([['time'], []], 0, 'time')).toEqual(['none', 'none'])
    expect(bandLineToggled(bandLinesFrom('', 'ctx,cache,cost,5h'), 1, '7d')).toEqual(['', ''])
  })

  test('measures and cuts a row by terminal cells', () => {
    expect(runsWidth([{ text: '⏳ approve? ' }, { text: 'e\u0301' }])).toBe(13)
    expect(runsCut([{ text: 'ok ' }, { text: '日本語のブランチ' }], 8)).toEqual([{ text: 'ok ' }, { text: '日本' }, { text: '…', dim: true }])
  })

  test('measures an emoji its presentation selector asks for as two cells', () => {
    expect(cellWidth('⚠️')).toBe(2)
    expect(cellWidth('⚠')).toBe(1)
    expect(cellWidth('✅')).toBe(2)
    expect(cellWidth('a\ufe0f')).toBe(1)
    expect(runsWidth([{ text: '⚠️ low' }])).toBe(6)
    expect(runsWidth(runsCut([{ text: 'ab⚠️cd' }], 4))).toBeLessThanOrEqual(4)
  })

  test('steps each line down until it fits, never naming a command', () => {
    for (const width of [160, 90, 60, 40, 24]) {
      const [one, two] = fitBand(input, width)
      expect(runsWidth(one)).toBeLessThanOrEqual(width)
      expect(runsWidth(two)).toBeLessThanOrEqual(width)
    }
    expect(text(fitBand(input, 40)[1])).toBe('ctx 61% ≈9t · 5h 23% ✓ · 7d 61% 2d4h')
    expect(text(bandLines(input, 3)[0])).toBe('shop ⎇ feat/a-rather-l…* · ● 1 · $ 2')
    expect(shellAge(42_000)).toBe('42s')
    expect(shellAge(12 * 60_000)).toBe('12m')
  })

  test('leaves out what is not running', () => {
    const [one] = bandLines({ ...input, agents: 0, shells: { count: 0, longest: 0 } }, 0)
    expect(text(one)).toBe('~/code/shop/web/src ⎇ feat/a-rather-long-branch-name* ↑2 ↓1 ~1 ?2')
    const meters = bandMetersSvg([{ key: 'Context', percent: 61, share: 0.44, color: 'yellow', tick: 0.72, note: [{ text: '≈9 turns' }] }], 300)
    expect(meters).toContain('>CONTEXT</text>')
    expect(meters).toContain('61%')
  })

  test('leads the line holding agents, shells or the turn with ◐ while background work runs', () => {
    expect(text(bandLines({ ...input, isBackground: true }, 0)[0])).toBe('◐ ~/code/shop/web/src ⎇ feat/a-rather-long-branch-name* ↑2 ↓1 ~1 ?2  ·  ● 1 agent  ·  $ 2 shells · longest 12m')
    expect(text(bandLines({ ...input, isBackground: false }, 0)[0])).toBe('~/code/shop/web/src ⎇ feat/a-rather-long-branch-name* ↑2 ↓1 ~1 ?2  ·  ● 1 agent  ·  $ 2 shells · longest 12m')
    expect(text(bandLines({ ...input, isBackground: true, lines: [['ctx'], ['shells']] }, 0)[1])).toBe('◐ $ 2 shells · longest 12m')
  })
})

describe('run card', () => {
  test("namedPlan reads the plan operand of each script", () => {
    expect(namedPlan('scripts/task-brief "docs/dforge/plans/my plan.md" 3')).toBe('docs/dforge/plans/my plan.md')
    expect(namedPlan('bash scripts/next-step --notes /tmp/notes.md docs/dforge/plans/p.md')).toBe('docs/dforge/plans/p.md')
    expect(namedPlan('scripts/next-step --draft docs/dforge/specs/s-design.md --next brainstorm')).toBeNull()
    expect(namedPlan('scripts/task-brief docs/dforge/plans/p.md 3 /tmp/brief.md')).toBe('docs/dforge/plans/p.md')
  })

  const LEDGER = [
    '# SDD ledger — plan: docs/plans/p.md',
    'Task 1: implementer dforge:impl-sonnet-low (assigned; base abc1234)',
    'Task 1: complete (commits a..b, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none',
    'Task 2: implementer dforge:impl-sonnet-low (assigned; base def5678)',
    'Task 2: fix round 2/5 (1 addressed, 1 open — meter width; commits c..d; fresh)',
  ].join('\n')
  const PLAN = '# Plan\n\n### Task 1: Add the helpers\n\n### Task 2: Draw the card\n\n### Task 3: Ship it\n'
  const runFiles = (ledger: string): World['files'] => ({
    '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: ledger, mtimeMs: 2_000_000 },
    '/home/me/code/shop/docs/plans/p.md': { text: PLAN },
  })

  test('reads the ledger and the plan', () => {
    const ledger = parseLedger(`${LEDGER}\nTask 5: BLOCKED — impl exhausted — pick a rule\nFinal review: clean (commits a..b)`)
    expect(ledger.plan).toBe('docs/plans/p.md')
    expect(ledger.tasks.map(task => [task.n, task.state, task.round])).toEqual([
      [1, 'complete', null],
      [2, 'assigned', '2/5'],
      [5, 'blocked', null],
    ])
    expect(ledger.tasks[0]?.isClean).toBe(true)
    expect(ledger.tasks[2]?.reason).toBe('impl exhausted — pick a rule')
    expect(ledger.isFinished).toBe(true)
    expect(planTasks(PLAN)).toEqual([
      { n: 1, title: 'Add the helpers' },
      { n: 2, title: 'Draw the card' },
      { n: 3, title: 'Ship it' },
    ])
  })

  test('reads waiting, deferred and review clean only in its clause', () => {
    const ledger = parseLedger([
      LEDGER,
      'Task 2: waiting — which meter width?',
      'Task 3: implementer inline (assigned; base 1234567)',
      'Task 3: complete (deferred by the auto run) — done: nothing; verified: lint and self review clean; remaining: all; discovered: none; assumptions: none',
    ].join('\n'))
    expect(ledger.tasks.map(task => [task.n, task.state])).toEqual([[1, 'complete'], [2, 'waiting'], [3, 'deferred']])
    expect(ledger.tasks[1]?.question).toBe('which meter width?')
    expect(ledger.tasks[2]?.isClean).toBe(false)
    for (const dash of ['—', '–', '-']) {
      const one = parseLedger(`${LEDGER}\nTask 2: waiting ${dash} which meter width?`).tasks.find(task => task.n === 2)
      expect([one?.state, one?.question]).toEqual(['waiting', 'which meter width?'])
    }
  })

  test("an inline assigned line names no seat, and an older ledger's seat stays", () => {
    expect(parseLedger(`${LEDGER}\nTask 3: implementer inline (assigned; base 1234567)`).tasks.find(task => task.n === 3)?.seat).toBeNull()
    expect(parseLedger('Task 4: implementer dforge:impl-sonnet-low (assigned; base 1234567)').tasks[0]?.seat).toBe('dforge:impl-sonnet-low')
  })

  test('a waiting line sends one question and a deferred task no completion', async ($, on) => {
    const files = runFiles(LEDGER)
    const fetches: World['fetches'] = []
    world(on, { ...SIGNED_IN, files, fetches })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK, notifyOn: 'task,question' })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const ledger = files?.['/home/me/code/shop/.dforge/sdd/p/progress.md']
    if (ledger !== undefined) ledger.text += '\nTask 2: waiting — which meter width?\nTask 3: complete (deferred by the auto run) — done: nothing'
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    await $.turn.complete({ answer: 'Which meter width should the card use?', durationMs: 120_000, isAborted: false, turnId: 't1', reason: 'answer' })
    const titles = fetches.map(f => String((f.body.embeds as Record<string, unknown>[])[0]?.title))
    // One question for the waiting line, none from the turn's end (R15), and no completion for the deferred task.
    expect(titles).toEqual(['❓ Task 2 waiting on you'])
  })

  test('a main turn ending on Which option? sends a question', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { ...SIGNED_IN, fetches })
    signedIn(on, {})
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.turn.complete({ answer: '1. Merge\n2. PR\n\nWhich option?', durationMs: 120_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(fetches.map(f => String((f.body.embeds as Record<string, unknown>[])[0]?.title))).toEqual(['❓ Claude is asking'])
  })

  test('reads no task heading inside a fence, as plan.sh does', () => {
    const plan = ['# Plan', '', '````md', '```', '### Task 99: Example', '```', '````', '~~~', '## Task 98: Also an example', '~~~', '#### Task 1: Real', '# Task 2: Top level', '  ### Task 3: Indented'].join('\n')
    expect(planTasks(plan)).toEqual([
      { n: 1, title: 'Real' },
      { n: 2, title: 'Top level' },
    ])
  })

  test('reads a task number only where it ends, as plan.sh does', () => {
    const plan = ['# Plan', '### Task 10x: Not a task', '### Task 7th: Nor this', '### Task 4', '### Task 5. Dotted', '### Task 6 - Dashed'].join('\n')
    expect(planTasks(plan)).toEqual([
      { n: 4, title: '' },
      { n: 5, title: 'Dotted' },
      { n: 6, title: 'Dashed' },
    ])
  })

  test('starts no task from a Ruling, parked or deferred line', () => {
    const ledger = parseLedger(`${LEDGER}\nTask 1: Ruling: the meter — kept\nTask 3: parked — width — Ruling: fine\nTask 4: minor (deferred): rename\nTask 5: escalated inline -> subagent — two rounds`)
    expect(ledger.tasks.map(task => [task.n, task.state])).toEqual([
      [1, 'complete'],
      [2, 'assigned'],
    ])
  })

  test('lists running, blocked and pending tasks before done ones', () => {
    const states = ['complete', 'assigned', 'pending', 'blocked', 'pending', 'complete', 'assigned', 'pending'] as const
    const tasks = states.map((state, i) => ({ n: i + 1, state }))
    expect(runList(tasks, 6).map(task => task.n)).toEqual([2, 7, 4, 3, 5, 8])
    expect(runList(tasks.slice(0, 3), 6).map(task => task.n)).toEqual([2, 3, 1])
  })

  test('replaces the plan card in a dforge run', async ($, on) => {
    const files = runFiles(LEDGER)
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Run' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^round 2\/5$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^1\/3$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Task 1: Add the helpers · clean/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /round 2\/5 · impl-sonnet-low/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Task 3: Ship it/ })).toBeDefined()
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn.indexOf('Task 2: Draw the card')).toBeLessThan(drawn.indexOf('Task 3: Ship it'))
    expect(drawn.indexOf('Task 3: Ship it')).toBeLessThan(drawn.indexOf('Task 1: Add the helpers'))
  })

  test('reads an unchanged ledger no more, however many ticks pass', async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    const reads: string[] = []
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files, reads)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await clock.advance(10_000)
    const ledgerReads = () => reads.filter(path => path.endsWith('/progress.md')).length
    const before = ledgerReads()
    await clock.advance(10_000)
    expect(ledgerReads()).toBe(before)
  })

  test('follows the plan this session named, not a newer ledger', async ($, on) => {
    const files: World['files'] = {
      ...runFiles(LEDGER),
      '/home/me/code/shop/.dforge/sdd/q/progress.md': { text: '# SDD ledger — plan: docs/plans/q.md\nTask 1: complete (commits a..b, review clean) — done: x', mtimeMs: 3_000_000 },
      '/home/me/code/shop/docs/plans/q.md': { text: '# Plan\n\n### Task 1: Other\n' },
    }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'bash /p/scripts/task-brief --open docs/plans/p.md 2' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Task 2: Draw the card/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Task 1: Other/ })).toBeUndefined()
  })

  test('lists an unchanged ledger directory once, and again once it changes', async ($, on) => {
    const BASE = '/home/me/code/shop/.dforge/sdd'
    const lists: string[] = []
    // A test registers each event once: world's fs.list hook answers beneath this matched one.
    on('fs.list', { path: BASE } as never, ((_$: unknown, e: { path: string }, next: (e: unknown) => unknown) => {
      lists.push(e.path)
      return next(e)
    }) as never)
    const files: NonNullable<World['files']> = { ...runFiles(LEDGER), [BASE]: { text: '', kind: 'dir', mtimeMs: 5 } }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const listed = () => lists.filter(path => path === BASE).length
    const before = listed()
    expect(before).toBeGreaterThan(0)
    for (const turnId of ['t1', 't2', 't3']) await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId, reason: 'answer' })
    expect(listed()).toBe(before)
    files[`${BASE}/q/progress.md`] = { text: '# SDD ledger — plan: docs/plans/q.md\nTask 1: implementer dforge:impl-sonnet-low (assigned; base abc1234)', mtimeMs: 3_000_000 }
    files[BASE] = { text: '', kind: 'dir', mtimeMs: 6 }
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't4', reason: 'answer' })
    expect(listed()).toBe(before + 1)
  })

  test('reads the ledger again at a new session start, unchanged as it is', async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    const reads: string[] = []
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files, reads)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const ledgerReads = () => reads.filter(path => path.endsWith('/progress.md')).length
    const before = ledgerReads()
    await $.session.start(START)
    expect(ledgerReads()).toBe(before + 1)
  })

  test('reads the run again when only its plan changes', async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    files['/home/me/code/shop/docs/plans/p.md'] = { text: PLAN, mtimeMs: 1 }
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    files['/home/me/code/shop/docs/plans/p.md'] = { text: PLAN.replace('Ship it', 'Ship the card'), mtimeMs: 2 }
    await clock.advance(10_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Task 3: Ship the card/ })).toBeDefined()
  })

  test('writes no run for a ledger saved again with the same tasks', async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    let writes = 0
    on('state.set', { plugin: 'dforge', key: 'run' } as never, ((_$: unknown, e: unknown, next: (e: unknown) => unknown) => {
      writes += 1
      return next(e)
    }) as never)
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const before = writes
    expect(before).toBeGreaterThan(0)
    files['/home/me/code/shop/.dforge/sdd/p/progress.md']!.mtimeMs = 2_100_000
    await clock.advance(10_000)
    expect(writes).toBe(before)
  })

  test('reads a finished ledger from before the session once', async ($, on) => {
    const files = runFiles(`${LEDGER}\nFinal review: clean (commits a..b)`) ?? {}
    const reads: string[] = []
    const clock = world(on, { ...SIGNED_IN, files, startedAt: 3_000_000 })
    signedIn(on, files, reads)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await clock.advance(10_000)
    const ledgerReads = () => reads.filter(path => path.endsWith('/progress.md')).length
    const before = ledgerReads()
    await clock.advance(10_000)
    expect(ledgerReads()).toBe(before)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Run' })).toBeUndefined()
  })

  test("reads the ledger after a call naming it, not after one whose content does", async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    const reads: string[] = []
    world(on, { ...SIGNED_IN, files, isPaneShut: true })
    signedIn(on, files, reads)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const stats = () => reads.filter(path => path.endsWith('/progress.md')).length
    files['/home/me/code/shop/.dforge/sdd/p/progress.md']!.mtimeMs = 2_100_000
    const before = stats()
    await $.tool.call({ tool: 'Write', file_path: '/home/me/notes.md', content: 'see .dforge/sdd/p/progress.md' } as never)
    expect(stats()).toBe(before)
    await $.tool.call({ tool: 'Edit', file_path: '/home/me/code/shop/.dforge/sdd/p/progress.md', old_string: 'a', new_string: 'b' } as never)
    expect(stats()).toBe(before + 1)
  })

  test('reads a plan created after its ledger within one slow poll tick', async ($, on) => {
    const files: NonNullable<World['files']> = { '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: LEDGER, mtimeMs: 2_000_000 } }
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await clock.advance(10_000)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Run' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Add the helpers/ })).toBeUndefined()
    await ui.unmount()
    files['/home/me/code/shop/docs/plans/p.md'] = { text: PLAN }
    await clock.advance(10_000)
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Task 1: Add the helpers · clean/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Task 3: Ship it/ })).toBeDefined()
  })

  test('picks up a ledger change within one slow poll tick', async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await clock.advance(10_000)
    files['/home/me/code/shop/.dforge/sdd/p/progress.md'] = {
      text: `${LEDGER}\nTask 2: complete (commits c..e, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none`,
      mtimeMs: 2_100_000,
    }
    await clock.advance(10_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^2\/3$/ })).toBeDefined()
  })

  test('reads no ledger left under the pre-3.0 .superpowers', async ($, on) => {
    const files: World['files'] = {
      '/home/me/code/shop/.superpowers/sdd/p/progress.md': { text: LEDGER, mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: PLAN },
    }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^round 2\/5$/ })).toBeUndefined()
  })

  test('says a blocked task once, in red and on Discord', async ($, on) => {
    const files = runFiles(LEDGER)
    const fetches: World['fetches'] = []
    world(on, { ...SIGNED_IN, files, fetches })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    expect(fetches).toHaveLength(0)
    const ledger = files?.['/home/me/code/shop/.dforge/sdd/p/progress.md']
    if (ledger !== undefined) ledger.text += '\nTask 2: BLOCKED — impl exhausted — pick a meter width rule'
    await $.tool.call({ tool: 'Bash', command: 'echo x >> .dforge/sdd/p/progress.md' })
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    expect(fetches).toHaveLength(1)
    expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.title).toBe('🛑 Task 2 blocked')
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^1 blocked$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /BLOCKED · impl exhausted/ })).toBeDefined()
  })

  test("says a second plan's tasks though the first had the same numbers", async ($, on) => {
    const files: NonNullable<World['files']> = { ...runFiles(LEDGER), [CONFIG]: { text: JSON.stringify({ notifyOn: 'task' }) } }
    const fetches: World['fetches'] = []
    const clock = world(on, { ...SIGNED_IN, files, fetches })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const next = '# SDD ledger — plan: docs/plans/q.md\nTask 1: implementer dforge:impl-sonnet-low (assigned; base abc1234)'
    files['/home/me/code/shop/.dforge/sdd/q/progress.md'] = { text: next, mtimeMs: 2_100_000 }
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/q/progress.md' })
    files['/home/me/code/shop/.dforge/sdd/q/progress.md'] = { text: `${next}\nTask 1: complete (commits a..b, review clean) — done: x`, mtimeMs: 2_200_000 }
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/q/progress.md' })
    await clock.advance(1)
    expect(fetches.map(one => (one.body.embeds as Record<string, unknown>[])[0]?.title)).toEqual(['✅ Task 1 complete, review clean'])
  })

  test("masks a secret in a blocked task's reason", async ($, on) => {
    const files = runFiles(LEDGER) ?? {}
    const fetches: World['fetches'] = []
    world(on, { ...SIGNED_IN, files, fetches })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    files['/home/me/code/shop/.dforge/sdd/p/progress.md']!.text += '\nTask 2: BLOCKED — impl exhausted — rotate password=hunter2'
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.description).toBe('impl exhausted — rotate password=[hidden]')
  })

  test('a brief message names no task title and no agent description', async ($, on) => {
    const files: NonNullable<World['files']> = { ...runFiles(LEDGER), [CONFIG]: { text: JSON.stringify({ notifyOn: 'task,agent', notifyDetail: 'brief' }) } }
    const fetches: World['fetches'] = []
    const clock = world(on, { ...SIGNED_IN, files, fetches })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    files['/home/me/code/shop/.dforge/sdd/p/progress.md']!.text += '\nTask 2: complete (commits c..e, review clean) — done: x'
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement', description: 'Migrate the billing secrets', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: true, fork: false })
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    await clock.advance(1)
    const embeds = fetches.map(one => (one.body.embeds as Record<string, unknown>[])[0])
    expect(embeds.map(embed => embed?.title)).toEqual(['✅ Task 2 complete, review clean', '🤖 impl-sonnet-low finished'])
    expect(embeds.map(embed => embed?.description)).toEqual([undefined, undefined])
  })

  test('the desktop band draws its git chips and its blocked and refused warning as rows', async ($, on) => {
    const files = runFiles(`${LEDGER}\nTask 2: BLOCKED — impl exhausted — pick a meter width rule`)
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    await $.tool.call({ tool: 'Bash', command: 'git commit -m "x" -m "Co-Authored-By: Claude <noreply@anthropic.com>"' })
    await $.session.measure(MEASURE)
    const desk = await $.ui.mount({ ...INLINE, surface: 'desktop' })
    // The chips follow the facts row, each on a pill: the branch, then the changes.
    const chips = await desk.find({ key: 'band-rest-2' })
    expect(chips?.props).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 'xs' })
    expect(chips?.children).toMatchObject([
      { type: 'Text', props: { color: 'planMode', size: 'caption' }, children: ['⎇ feat/pane ↑2 ↓1'] },
      { type: 'Text', props: { color: 'warning', size: 'caption' }, children: ['~1 changed'] },
      { type: 'Text', props: { size: 'caption' }, children: ['?1 untracked'] },
    ])
    // The warning is one red line below them, its separator dim.
    const warning = await desk.find({ key: 'band-rest-3-left' })
    expect(warning?.text).toBe('✗ Task 2 blocked  ·  ✗ 1 refused')
    expect(JSON.stringify(warning?.children)).toContain('{"type":"Text","props":{"color":"error"},"children":["Task 2 blocked"]}')
    expect(JSON.stringify(warning?.children)).toContain('{"type":"Text","props":{"dimColor":true},"children":["  ·  "]}')
    expect(JSON.stringify(warning?.children)).toContain('{"type":"Text","props":{"color":"error"},"children":["1 refused"]}')
    expect(await desk.find({ key: 'band-rest-4' })).toBeUndefined()
    expect((await desk.find({ key: 'band-rest-0-left' }))?.text).toContain('run 1/3 blocked')
  })

  test('clears a run finished before the session started', async ($, on) => {
    const done = [
      '# SDD ledger — plan: docs/plans/p.md',
      ...[1, 2, 3].map(n => `Task ${n}: complete (commits a..b, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none`),
    ].join('\n')
    const files = runFiles(done)
    world(on, { ...SIGNED_IN, files, startedAt: 3_000_000 })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    await $.session.start(START)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Run' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Run' })).toBeUndefined()
    await ui.unmount()
    // A run still open from before keeps its card.
    const ledger = files?.['/home/me/code/shop/.dforge/sdd/p/progress.md']
    if (ledger !== undefined) ledger.text = LEDGER
    await $.tool.call({ tool: 'Bash', command: 'cat .dforge/sdd/p/progress.md' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Run' })).toBeDefined()
  })

  // Five tasks in the 650k window: the handoff budget is 464,500. In strict
  // mode a plan's last two tasks and its final phase keep that limit but run
  // past it to finish the plan, as scripts/lib/context.sh's tail does.
  const TAIL_PLAN = `# Plan\n\n${[1, 2, 3, 4, 5].map(n => `### Task ${n}: Step ${n}\n`).join('\n')}`
  const tailLedger = (done: number, isFinished: boolean) =>
    [
      '# SDD ledger — plan: docs/plans/p.md',
      ...Array.from({ length: done }, (_, i) => `Task ${i + 1}: complete (commits a..b, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none`),
      ...(isFinished ? ['Final review: clean (commits a..b)'] : []),
    ].join('\n')

  test('a run is at its tail with two tasks left or fewer, or once its final review is clean', () => {
    expect(isPlanTail({ done: 2, total: 5, isFinished: false, isPlanRead: true })).toBe(false)
    expect(isPlanTail({ done: 3, total: 5, isFinished: false, isPlanRead: true })).toBe(true)
    expect(isPlanTail({ done: 5, total: 5, isFinished: false, isPlanRead: true })).toBe(true)
    expect(isPlanTail({ done: 0, total: 0, isFinished: false, isPlanRead: true })).toBe(false)
    expect(isPlanTail({ done: 0, total: 0, isFinished: true, isPlanRead: true })).toBe(true)
  })

  test('a run whose plan was not read counts only its finished final review as the tail', () => {
    // The ledger alone lists the tasks done and the one in flight, never the rest.
    expect(isPlanTail({ done: 12, total: 13, isFinished: false, isPlanRead: false })).toBe(false)
    expect(isPlanTail({ done: 12, total: 13, isFinished: true, isPlanRead: false })).toBe(true)
  })

  for (const [name, done, isFinished, tokens, note] of [
    ['three tasks left', 2, false, 500_000, /^dforge: budget: 500k of 465k — handoff\. /],
    ['two tasks left', 3, false, 500_000, null],
    ['every task complete', 5, false, 500_000, null],
    ['the final review clean', 5, true, 500_000, null],
    // Past hard (564,500 in the 650k window) the tail hands off after all.
    ['two tasks left, past hard', 3, false, 700_000, /^dforge: budget: 700k of 565k — handoff\. /],
  ] as const) {
    test(`the handoff note with ${name} at ${tokens / 1000}k`, async ($, on) => {
      const notes: string[] = []
      const files: World['files'] = {
        '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(done, isFinished), mtimeMs: 2_000_000 },
        '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
      }
      world(on, { ...SIGNED_IN, tokens, notes, files })
      signedIn(on, files)
      // The session start reads the ledger; the Skill call makes it a plan session.
      await $.session.start(START)
      await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
      const sent = notes.filter(text => /— handoff\./.test(text))
      if (note === null) expect(sent).toEqual([])
      else expect(sent).toEqual([expect.stringMatching(note)])
    })
  }

  for (const [name, done] of [
    ['strict tail', 3],
    ['strict final phase', 5],
  ] as const)
    test(`${name}: one note at hard (A12)`, async ($, on) => {
      const notes: string[] = []
      const files: World['files'] = {
        '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(done, false), mtimeMs: 2_000_000 },
        '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
        [CONFIG]: { text: JSON.stringify({ handoffTokens: 300_000 }) },
      }
      const w: World = { ...SIGNED_IN, tokens: 360_000, window: 800_000, notes, files }
      world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
      const sent = () => notes.filter(text => text.startsWith('dforge: budget:'))
      expect(sent()).toEqual([])
      expect([await finishingShown($), await handoffDueShown($)]).toEqual([true, false])
      w.tokens = 375_000
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(sent()).toEqual(['dforge: budget: 375k of 375k — handoff. Finish the task or step in hand through its ledger line, then hand off with the dforge handoff skill. Start nothing new.'])
      expect([await finishingShown($), await handoffDueShown($)]).toEqual([false, true])
      w.tokens = 380_000
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(sent()).toHaveLength(1)
    })

  // A strict tail at 360k of a 300k budget (hard is 375k), with Discord on.
  const strictTail = async ($: Parameters<TestBody>[0], on: On, config: Record<string, unknown> = {}) => {
    const fetches: NonNullable<World['fetches']> = []
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(3, false), mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
      [CONFIG]: { text: JSON.stringify({ handoffTokens: 300_000, notifyAfter: 0, ...config }) },
    }
    const w: World = { ...SIGNED_IN, tokens: 360_000, window: 800_000, fetches, files }
    world(on, w)
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const drawn = async (mount: typeof PANE | ReturnType<typeof minimized>) => {
      const ui = await $.ui.mount({ ...mount, surface: 'desktop' })
      const text = JSON.stringify(await ui.drawn())
      await ui.unmount()
      return text
    }
    const reachHard = async () => {
      w.tokens = 375_000
      await $.tool.call({ tool: 'Bash', command: 'ls' })
    }
    return { fetches, drawn, reachHard }
  }

  test('at hard the desktop dial and the Discord field say handoff due', async ($, on) => {
    const { fetches, drawn, reachHard } = await strictTail($, on)
    const field = async (turnId: string) => {
      await $.turn.start({ text: 'go', turnId })
      await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId, reason: 'answer' })
      const embed = (fetches.at(-1)?.body.embeds as { fields?: { name: string; value: string }[] }[] | undefined)?.[0]
      return embed?.fields?.find(one => one.name === 'Context')?.value
    }
    expect(await drawn(PANE)).toContain('of handoff')
    expect(await drawn(PANE)).not.toContain('handoff due')
    expect(await field('t1')).toBe('360k · 120% of handoff')
    await reachHard()
    expect(await drawn(PANE)).toContain('of handoff · handoff due')
    expect(await field('t2')).toBe('375k · 125% of handoff · handoff due')
  })

  test('at hard the desktop band says handoff due', async ($, on) => {
    const { drawn, reachHard } = await strictTail($, on, { layout: 'compact' })
    expect(await drawn(minimized('desktop'))).toContain('Context')
    expect(await drawn(minimized('desktop'))).not.toContain('handoff due')
    await reachHard()
    expect(await drawn(minimized('desktop'))).toContain('handoff due')
  })

  test('a ledger write that reaches the tail is read before the budget in the same call', async ($, on) => {
    const notes: string[] = []
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(2, false), mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
    }
    const w: World = { ...SIGNED_IN, tokens: 400_000, notes, files }
    world(on, w)
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    // One call both completes Task 3 (two tasks left) and crosses the 465k budget.
    files['/home/me/code/shop/.dforge/sdd/p/progress.md'] = { text: tailLedger(3, false), mtimeMs: 2_100_000 }
    w.tokens = 500_000
    await $.tool.call({ tool: 'Bash', command: 'echo "Task 3: complete" >> .dforge/sdd/p/progress.md' })
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([])
  })

  const handoffShown = async ($: Parameters<TestBody>[0]) => {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const legend = (await ui.findAll({ type: 'Text' })).map(one => one.text).find(text => /^\d+k of /.test(text))
    await ui.unmount()
    return /handoff (\d+k)/.exec(legend ?? '')?.[1]
  }

  const headShown = async ($: Parameters<TestBody>[0], text: RegExp) => {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const isShown = (await ui.find({ type: 'Text', text })) !== undefined
    await ui.unmount()
    return isShown
  }
  const finishingShown = ($: Parameters<TestBody>[0]) => headShown($, /· finishing$/)
  const handoffDueShown = ($: Parameters<TestBody>[0]) => headShown($, /· handoff due$/)

  test('a plan at its tail finishes past the budget only in the session that runs it', async ($, on) => {
    // Written as the session started, as a darkmem pull on a new machine writes it.
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(5, true), mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
      [CONFIG]: { text: JSON.stringify({ handoffTokens: 350_000 }) },
    }
    world(on, { ...SIGNED_IN, tokens: 400_000, files })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    const spawn = (subagentType: string) =>
      $.agent.spawn({ tool_use_id: `toolu_${subagentType}`, prompt: 'Go', description: 'Go', subagentType, provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    await spawn('dforge:judge-opus')
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(await handoffShown($)).toBe('350k')
    expect(await finishingShown($)).toBe(false)
    await spawn('dforge:impl-sonnet-low')
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(await handoffShown($)).toBe('350k')
    expect(await finishingShown($)).toBe(true)
  })

  test('a ledger that moves during the session puts it at its tail', async ($, on) => {
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: tailLedger(2, false), mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: TAIL_PLAN },
    }
    world(on, { ...SIGNED_IN, tokens: 500_000, files })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(await handoffShown($)).toBe('465k')
    expect(await finishingShown($)).toBe(false)
    files['/home/me/code/shop/.dforge/sdd/p/progress.md'] = { text: tailLedger(3, false), mtimeMs: 2_100_000 }
    await $.tool.call({ tool: 'Bash', command: 'echo "Task 3: complete" >> .dforge/sdd/p/progress.md' })
    expect(await handoffShown($)).toBe('465k')
    expect(await finishingShown($)).toBe(true)
  })

  test('a ledger whose plan cannot be read is not taken for the tail', async ($, on) => {
    const notes: string[] = []
    const ledger = [
      '# SDD ledger — plan: p.md',
      ...Array.from({ length: 12 }, (_, i) => `Task ${i + 1}: complete (commits a..b, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none`),
      'Task 13: implementer dforge:impl-sonnet-high (assigned 2026-10-28)',
    ].join('\n')
    const files: World['files'] = { '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: ledger, mtimeMs: 2_000_000 } }
    world(on, { ...SIGNED_IN, tokens: 500_000, notes, files })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([expect.stringMatching(/^dforge: budget: 500k of 465k — handoff\. /)])
    expect(await finishingShown($)).toBe(false)
  })

  test('a recorded finish choice starts no once-a-second redraw', async ($, on) => {
    const files = {
      ...runFiles(LEDGER),
      '/home/me/code/shop/.dforge/sdd/p/finish.json': { text: '{"action":"merge","base":"main","chosenAt":900,"armedAt":1000,"dueAt":2800}' },
    }
    let redraws = 0
    const clock = world(on, { ...SIGNED_IN, files })
    on('ui.invalidate', () => {
      redraws++
      return { value: undefined } as never
    })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await clock.advance(5_000)
    expect(redraws).toBe(0)
    // A live turn does tick: the count above would have seen a ticker.
    await $.turn.start({ text: 'go', turnId: 't1' })
    await clock.advance(2_000)
    expect(redraws).toBeGreaterThan(0)
  })

  test('reads the finish choice', () => {
    const chosen = parseFinish('{"action":"pr","base":"main","chosenAt":900}')
    expect(chosen).toEqual({ action: 'pr', base: 'main', answer: null })
    expect(parseFinish('{"action":"merge","base":"main","chosenAt":900,"armedAt":1000,"dueAt":2800,"job":"cron-7","firedAt":2800}')).toEqual({ action: 'merge', base: 'main', answer: null })
    expect(parseFinish('{"action":"later"}')).toBeNull()
    expect(parseFinish('{broken')).toBeNull()
    if (chosen === null) return
    expect(runsText(finishLine(chosen))).toBe('Finish push and open a PR when done')
    expect(runsText(finishLine({ ...chosen, action: 'merge' }))).toBe('Finish merge into main when done')
    expect(runsText(finishLine({ ...chosen, action: 'merge', base: null }))).toBe('Finish merge into the base branch when done')
    expect(runsText(finishLine({ ...chosen, action: 'keep' }))).toBe('Finish keep the branch when done')
    expect(runsText(finishLine({ ...chosen, action: 'wait' }))).toBe('Finish ask me when done')
    expect(finishLine({ ...chosen, answer: 'keep' })).toEqual([])
  })

  test('shows the finish choice on the Run card', async ($, on) => {
    const files = {
      ...runFiles(LEDGER),
      '/home/me/code/shop/.dforge/sdd/p/finish.json': { text: '{"action":"pr","base":"main","chosenAt":900,"armedAt":1000,"dueAt":2800}' },
    }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    // A file an older version armed shows the choice, with no countdown.
    expect(await ui.find({ type: 'Text', text: /Finish push and open a PR when done/ })).toBeDefined()
    expect(JSON.stringify(await ui.drawn())).not.toContain('⏱')
  })

  test('shows the finish choice for work without a plan or a todo list', async ($, on) => {
    const files = { '/home/me/code/shop/.dforge/sdd/finish.json': { text: '{"action":"pr","base":"main","chosenAt":900,"armedAt":1000,"dueAt":2800}' } }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Finish push and open a PR when done/ })).toBeDefined()
    await ui.unmount()
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const drawn = JSON.stringify(await desk.drawn())
    expect(drawn).toContain('Finish push and open a PR when done')
    expect(drawn).not.toContain('⏱')
  })

  test('reads finish.json again after a read that failed', async ($, on) => {
    const reads: string[] = []
    const finishAt = '/home/me/code/shop/.dforge/sdd/p/finish.json'
    const files: NonNullable<World['files']> = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: '# SDD ledger — plan: docs/plans/p.md\nTask 1: implementer inline (assigned; base abc1234)\n', mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: '# Plan\n\n### Task 1: Read the budget\n' },
      [finishAt]: { text: '{"action":"merge","base":"main","chosenAt":900}', mtimeMs: 5 },
    }
    world(on, { ...SIGNED_IN, files })
    let isFailing = true
    // The first read of finish.json rejects, as a file caught mid-write can.
    const readable = new Proxy(files, {
      get: (target, key) => {
        if (key === finishAt && isFailing) {
          isFailing = false
          throw new Error('EIO')
        }
        return target[key as string]
      },
    })
    signedIn(on, readable, reads)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(reads.filter(path => path === finishAt)).toHaveLength(2)
  })

  test('offers no Resume for a handoff left under the pre-3.0 .superpowers', async ($, on) => {
    const files: World['files'] = { '/home/me/code/shop/.superpowers/handoff/latest.md': { text: RESUMABLE, mtimeMs: 900_000 } }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'pane-resume' })).toBeUndefined()
  })

  test('offers Resume for a handoff under .dforge', async ($, on) => {
    const files: World['files'] = { '/home/me/code/shop/.dforge/handoff/stored.md': { text: RESUMABLE, mtimeMs: 900_000 } }
    const prompts: string[] = []
    world(on, { ...SIGNED_IN, files, prompts })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'pane-resume' })).toBeDefined()
    await ui.press({ key: 'pane-resume' })
    expect(prompts).toEqual(['Execute docs/dforge/plans/2026-10-14-band.md.'])
  })

  test('offers the keyed handoff, never a newer latest.md from the older layout', async ($, on) => {
    const KEYED = '/home/me/code/shop/.dforge/handoff/stored.md'
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/handoff/latest.md': { text: RESUMABLE, mtimeMs: 950_000 },
      [KEYED]: { text: UNFENCED, mtimeMs: 900_000 },
    }
    const prompts: string[] = []
    world(on, { ...SIGNED_IN, files, prompts })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-resume' })
    expect(prompts).toEqual([expect.stringContaining(KEYED)])
  })
})

describe('flight deck', () => {
  test('draws every panel the way the approved preview does', async ($, on) => {
    const ledger = [
      '# SDD ledger — plan: docs/plans/cockpit.md',
      'Task 3: implementer dforge:impl-sonnet-low (assigned; base abc1234)',
      'Task 3: complete (commits a..b, review clean) — done: x; verified: y; remaining: none; discovered: none; assumptions: none',
      'Task 4: implementer dforge:impl-sonnet-low (assigned; base def5678)',
      'Task 4: fix round 2/5 (1 addressed, 1 open — meter width; commits c..d; fresh)',
      'Task 5: BLOCKED — needs the ledger format',
    ].join('\n')
    const now = 1_000_000
    const files: World['files'] = {
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: ledger, mtimeMs: now },
      '/home/me/code/shop/docs/plans/cockpit.md': { text: '# Plan\n\n### Task 1: Read the budget\n\n### Task 2: Draw the strip\n\n### Task 3: Draw the context section\n\n### Task 4: Draw usage and agents\n\n### Task 5: Track the plan and repo\n\n### Task 6: Write the README\n' },
    }
    const w: World = { ...SIGNED_IN, files, remoteControl: 'true' }
    world(on, w)
    signedIn(on, files)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    for (const [i, t] of [180_000, 205_000, 228_000, 251_000, 270_000, 284_000].entries()) { w.tokens = t; await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: `turn-${i}`, reason: 'answer' }) }
    await $.session.measure({ context: { tokens: 284_000, window: 650_000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 23, resetsAt: new Date(1_000_000 + 220 * 60_000).toISOString() }, { kind: 'seven_day', percentUsed: 61, resetsAt: new Date(1_000_000 + 86 * 3600_000).toISOString() }], cost: { usd: 4.85 }, changed: ['context', 'rateLimits'], breakdown: true } as never)
    w.tools = { Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: `b${Math.random()}` }, text: 'Running in the background' }) }
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    await $.tool.call({ tool: 'Bash', command: 'pytest -x --watch', run_in_background: true } as never)
    w.tools = {}
    await $.tool.call({ tool: 'Bash', command: 'git commit -m "fix" -m "Co-Authored-By: Claude <noreply@anthropic.com>"' })
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement task 3', description: 'Review task 3', subagentType: 'dforge:judge-opus', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 'turn-9', agentId: 'agent-1', reason: 'answer', usage: { model: 'claude-opus-5-5', input_tokens: 4_000, cache_read_input_tokens: 46_000, cache_creation_input_tokens: 14_000, output_tokens: 3_000 } })
    await $.agent.spawn({ tool_use_id: 'toolu_2', prompt: 'Implement task 4', description: 'Task 4', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 46, scroll: { offset: 0, bodyRows: 300 } }, surface: 'desktop' })
    const drawn = JSON.stringify(await ui.drawn())
    // The gauge tiles split each row by share and wrap when the dials won't
    // fit, so they always span the same width as the panels.
    const tileRows = async (bodyColumns: number) => {
      const mounted = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns, scroll: { offset: 0, bodyRows: 300 } }, surface: 'desktop' })
      type Node = { props?: { key?: string; width?: number; flexGrow?: number }; children?: Node[] }
      const all: Node[] = []
      const walk = (node: Node) => (all.push(node), node.children?.forEach(walk))
      walk((await mounted.drawn()) as Node)
      await mounted.unmount()
      return all
        .filter(node => /^gauges-\d+$/.test(node.props?.key ?? ''))
        .map(row => (row.children ?? []).map(tile => `${tile.props?.key?.slice(6)}:${tile.props?.width}/${tile.props?.flexGrow}`))
    }
    // The gauges are one drawing per tile: context against the handoff, then
    // each window with its reset and forecast; figures take the page's tone.
    expect(drawn).toContain('of handoff · ≈')
    expect(drawn).toContain('5h limit 23% used, resets 3h40m, on pace')
    expect(drawn).toMatch(/7d limit 61% used, resets 3d14h, out in /)
    expect(drawn).toContain('class=\\"fg\\">23%</text>')
    // Panels sit on a soft fill, a row apart; their rows, chips and bars are
    // one drawing each that takes the page's light or dark tones.
    expect(drawn).toStartWith('{"type":"Box","props":{"flexDirection":"column","gap":"md"}')
    expect(drawn).toContain('"key":"usage","flexDirection":"column","borderStyle":"round","borderColor":"subtle","backgroundColor":"#8080800f","paddingX":"md","paddingY":"sm","gap":"xs"')
    expect(drawn).toContain('@media (prefers-color-scheme: dark)')
    // Titles, rows and pills are the desktop's own text in theme colors.
    expect((await ui.find({ key: 'usage-title' }))?.children[0]).toMatchObject({ type: 'Text', props: { size: 'heading', weight: 'semibold', color: 'suggestion' }, children: ['▾ Usage'] })
    expect(drawn).toContain('{"type":"Text","props":{"color":"suggestion","size":"caption"},"children":["Opus 5.5"]}')
    for (const chip of ['xhigh effort', 'Remote ○ on · no device yet', 'config ~/.claude']) expect(drawn).toContain(`"children":["${chip}"]`)
    // No picture stands in for a panel's rows; the gauges stay pictures.
    const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))
    for (const alt of alts) expect(alt).not.toMatch(/Opus 5\.5|npm run dev|judge-opus|Task 4|feat\/pane|running/)
    expect(alts).toContain('5h limit 23% used, resets 3h40m, on pace')
    // A badge row holds its picture beside its lines; a small row is a
    // footnote, a wrapped one wraps, and an indent is counted in cells.
    expect((await ui.find({ key: 'account-line-0' }))?.children[0]).toMatchObject({ type: 'Svg' })
    expect(drawn).toContain('"size":"footnote","wrap":"wrap"')
    expect(drawn).toContain('"columnGap":"sm","paddingLeft":2}')
    // Usage leaves the windows to their gauges and says what the ticks mean.
    expect(drawn).toContain("The gauges' ticks mark how far each window has run: 27% of 5h, 49% of 7d.")
    expect(drawn).not.toContain('of the window gone')
    expect((await ui.find({ key: 'shells-headline' }))?.text).toBe('2 running')
    expect((await ui.find({ key: 'shells-line-0-left' }))?.text).toBe('$ npm run dev')
    expect((await ui.find({ key: 'shells-line-0-right' }))?.text).toBe('0s')
    // Each seat's counts sit on a row above its bar, with no title or caption.
    expect(await boxTexts(ui)).toContain('judge-opus ×1')
    expect(await boxTexts(ui)).toContain('64k in · ↻72% · 3k out')
    expect(drawn).not.toContain('Seats by input')
    expect(drawn).not.toContain('prompt cache.')
    // The window's labels slide clear of each other rather than drop out.
    expect(drawn).toContain('>compacts 604k</text>')
    expect(drawn).toContain('>handoff 465k</text>')
    expect(drawn).toContain('+14k · 7 readings</text>')
    expect((await ui.find({ key: 'plan-headline' }))?.text).toBe('1 blocked · round 2/5 · 1/6')
    expect(drawn).toContain('round 2/5 · impl-sonnet-low')
    // The buttons stay the desktop's own.
    expect(await ui.find({ key: 'pane-handoff' })).toBeDefined()
    await ui.unmount()
    expect(await tileRows(80)).toEqual([['Context:0/1.35', '5h:0/1', '7d:0/1']])
    expect(await tileRows(46)).toEqual([['Context:0/1.35'], ['5h:0/1', '7d:0/1']])
    expect(await tileRows(30)).toEqual([['Context:0/1.35'], ['5h:0/1'], ['7d:0/1']])
  })
})
