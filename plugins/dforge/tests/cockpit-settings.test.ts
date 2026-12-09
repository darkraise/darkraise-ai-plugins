import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'
import {
  accountColor,
  accountKey,
  billingLabel,
  collapsedFrom,
  collapsedToggled,
  finalLimitFor,
  modelName,
  sectionsToggled,
  termColor,
} from '../hooks/cockpit/lib'
import { discordBody, excerpt, isDiscordWebhook, maskWebhook, mentionId, notifyKindsFrom, notifyKindsToggled, redact } from '../hooks/cockpit/notify'
import type { Schema, SettingSpec } from '../hooks/cockpit/config'
import {
  SCHEMA,
  claudeLocks,
  envLocks,
  isValidSetting,
  rangeText,
  resolveSettings,
  rowOf,
  rowsOf,
  settingProblems,
  settingWritten,
  shownValue,
  steppedSetting,
  tabsOf,
  typedNumber,
} from '../hooks/cockpit/config'
import { drawSettings } from '../hooks/cockpit/settings-view'
import fastModeCases from './fixtures/fast-mode/cases.mjs'
import type { World } from './cockpit-kit'
import {
  SURFACES,
  PANE,
  minimized,
  PORCELAIN,
  INLINE,
  MEASURE,
  COCKPIT,
  START,
  CONFIG,
  configured,
  world,
  wipesState,
  SIGNED_IN,
  signedIn,
  WEBHOOK,
  SENTINEL,
} from './cockpit-kit'

describe('settings', () => {
  test('a saved warnAt is a stale key: the accent stays at 80% of the budget', async ($, on) => {
    world(on, { tokens: 340_000, config: { warnAt: 70 } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^73%$/ })).toBeDefined()
    await ui.unmount()
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await pane.find({ key: 'pane-handoff-box' }))?.props.borderColor).toBe('inactive')
  })

  test('relaxed handoff measures the context against the final-phase limit', async ($, on) => {
    // The same worked figure tests/budget-line.test.sh asserts for the scripts.
    expect(finalLimitFor(1_000_000, 800_000)).toBe(680_000)
    expect(finalLimitFor(650_000)).toBe(552_500)
    expect(finalLimitFor(650_000, 0)).toBe(552_500)
    // 276,250 is half of 85% of the 650k window; strict would read 59%.
    world(on, { tokens: 276_250, config: { handoffMode: 'relaxed' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeDefined()
  })

  test('strict handoff reads the same context against the handoff budget', async ($, on) => {
    // 276,250 of the 464,500 budget: 59%, where relaxed reads 50%.
    world(on, { tokens: 276_250, config: { handoffMode: 'strict' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^59%$/ })).toBeDefined()
  })

  test('relaxed handoff warns and hands off against the final-phase limit', async ($, on) => {
    const notes: string[] = []
    const w: World = { tokens: 440_000, notes, config: { handoffMode: 'relaxed' } }
    world(on, w)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    // 440,000 of 552,500 is under 80%: Hand off is not the one to press.
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await ui.find({ key: 'pane-handoff-box' }))?.props.borderColor).toBe('inactive')
    await ui.unmount()
    // Past the strict budget and 80%, short of the limit: the warning, no note.
    w.tokens = 470_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await ui.find({ key: 'pane-handoff-box' }))?.props.borderColor).toBe('permission')
    await ui.unmount()
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([])
    w.tokens = 560_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([expect.stringMatching(/^dforge: budget: 560k of 553k — handoff\. /)])
  })

  test('a burst of measurements does not run git once each', async ($, on) => {
    const w: World = { ...SIGNED_IN, gitRuns: [] }
    world(on, w)
    signedIn(on)
    await $.session.start(START)
    for (let i = 0; i < 5; i++) await $.session.measure(MEASURE)
    expect(w.gitRuns!.filter(run => run.includes(' status ')).length).toBeLessThanOrEqual(1)
  })

  test('a window the host does not know draws no share of it', async ($, on) => {
    world(on, { tokens: 284_000, window: 0 })
    await $.session.start(START)
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(JSON.stringify(await ui.drawn())).not.toContain('Infinity')
  })

  test('sections picks and orders the pane', async ($, on) => {
    world(on, { tokens: 50_000, config: { sections: 'plan, repo' } })
    await $.session.start(START)
    await $.tool.call({
      tool: 'TodoWrite',
      todos: [{ content: 'Write the pane', status: 'in_progress', activeForm: 'Writing' }],
    })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▾ Usage' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Usage' })).toBeUndefined()
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn.indexOf('"▾ Plan"')).toBeGreaterThan(-1)
    expect(drawn.indexOf('"▾ Plan"')).toBeLessThan(drawn.indexOf('feat/pane'))
    // Without the Context section the buttons still show, at the end.
    expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
  })

  test('collapsed draws a section as its title row, and its title toggles it', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { collapsed: 'usage,context' }, written })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    // Usage keeps its title and headline and loses every row.
    expect((await ui.find({ key: 'usage-title' }))?.props).toMatchObject({ label: '▸ Usage', plain: true })
    expect(await ui.find({ type: 'Text', text: /^\$1\.50/ })).toBeDefined()
    expect(await ui.find({ key: 'limit-five_hour' })).toBeUndefined()
    // Context loses its meter but keeps its buttons.
    expect(await ui.find({ type: 'Text', text: /handoff 465k/ })).toBeUndefined()
    expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
    await ui.press({ key: 'usage-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'context' })
    expect((await ui.find({ key: 'usage-title' }))?.props.label).toBe('▾ Usage')
    expect(await ui.find({ key: 'limit-five_hour' })).toBeDefined()
    await ui.press({ key: 'repo-title' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'context,repo' })
  })

  test('a collapsed title is drawn in its card color', async ($, on) => {
    world(on, { tokens: 284_000, config: { collapsed: 'usage,context' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect((await ui.find({ key: 'usage-title' }))?.children[0]).toMatchObject({ type: 'Text', props: { color: 'blue', bold: true }, children: ['▸ Usage'] })
    expect(await ui.find({ type: 'Text', text: /^\$1\.50/ })).toBeDefined()
    expect(await ui.find({ key: 'limit-five_hour' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /handoff 465k/ })).toBeUndefined()
    expect(await ui.find({ key: 'pane-compact' })).toBeDefined()
  })

  test('breakdownRows limits the context rows', async ($, on) => {
    world(on, { tokens: 284_000, config: { breakdownRows: 1 } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure(MEASURE)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Messages/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /System tools/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /compacts 604k/ })).toBeDefined()
  })

  test('a limit past the alert line never pops up', async ($, on) => {
    const toasts: string[] = []
    world(on, { tokens: 50_000, toasts })
    const high = { ...MEASURE, rateLimits: [{ kind: 'five_hour', percentUsed: 92, resetsAt: '2026-10-08T12:00:00Z' }] }
    await $.session.measure(high)
    await $.session.measure(high)
    expect(toasts).toEqual([])
  })

  test('limitAlertAt 0 stays quiet', async ($, on) => {
    const toasts: string[] = []
    world(on, { tokens: 50_000, toasts, config: { limitAlertAt: 0 } })
    await $.session.start(START)
    await $.session.measure({ ...MEASURE, rateLimits: [{ kind: 'five_hour', percentUsed: 99 }] })
    expect(toasts).toEqual([])
  })

  test('the first session opens the way the saved settings say', async ($, on) => {
    const opened: string[] = []
    world(on, { tokens: 284_000, opened, config: { layout: 'compact' } })
    await $.session.start(START)
    expect(opened).toEqual([])
  })

  test('a budget override above the schema maximum is ignored', async ($, on) => {
    world(on, { tokens: 340_000, config: {}, env: { DFORGE_BUDGET: '3000000' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^73%$/ })).toBeDefined()
  })

  test('the pre-2.0 budget name is not read', async ($, on) => {
    world(on, { tokens: 340_000, config: {}, env: { DR_SUPERPOWERS_BUDGET: '400000' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^73%$/ })).toBeDefined()
  })

  test('DFORGE_BUDGET sets the budget', async ($, on) => {
    world(on, { tokens: 340_000, config: {}, env: { DFORGE_BUDGET: '500000' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...INLINE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^68%$/ })).toBeDefined()
  })

  test('the settings view says which saved values it ignored', async ($, on) => {
    world(on, { tokens: 284_000, config: { layout: 'tiles', codexLane: true } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ type: 'Text', text: /layout in ~\/\.dforge\/config\.json is not valid; ignored/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /codexLane in ~\/\.dforge\/config\.json is not a dforge setting; remove it with dforge-config unset codexLane/ })).toBeDefined()
  })

  test('the minimized band counts setting problems', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on, configured({ layout: 'compact', notifyDetail: 'nope' }))
    await $.session.start(START)
    const band = await $.ui.mount(minimized('terminal'))
    expect(await band.find({ type: 'Text', text: /1 setting problem/ })).toBeDefined()
  })

  test('the pane line names the button that shows the setting problems', async ($, on) => {
    const files: NonNullable<World['files']> = { [CONFIG]: { text: '{"layout": "full",}', mtimeMs: 1 } }
    world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /^1 setting problem · open ⚙ Settings to see it$/ })).toBeDefined()
  })

  test('a settings file that does not parse is a problem and silences Discord', async ($, on) => {
    const fetches: World['fetches'] = []
    const files: NonNullable<World['files']> = { [CONFIG]: { text: '{"layout": "full",}', mtimeMs: 1 } }
    world(on, { ...SIGNED_IN, files, fetches, env: { HOME: '/home/me', DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    signedIn(on, files)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /1 setting problem/ })).toBeDefined()
    await $.turn.complete({ answer: 'done', durationMs: 120_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(fetches).toHaveLength(0)
  })

  test('a rows whose setting has no effect under the values in force is locked', async ($, on) => {
    world(on, { tokens: 284_000, config: { handoffMode: 'relaxed', handoffTokens: 300_000, layout: 'compact' } })
    await $.session.start(START)
    await $.command.run({ ...COCKPIT, args: 'settings' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'set-openAtStart-toggle' })).toBeUndefined()
    expect((await ui.find({ key: 'set-openAtStart-controls' }))?.text).toMatch(/no effect while the layout is compact/)
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ key: 'set-handoffTokens-more' })).toBeUndefined()
    expect((await ui.find({ key: 'set-handoffTokens-controls' }))?.text).toMatch(/ignored in relaxed handoff mode/)
    expect((await ui.find({ key: 'set-handoffTokens-controls' }))?.text).not.toMatch(/auto run/)
    await ui.press({ key: 'settings-tab-Process' })
    expect((await ui.find({ key: 'set-designApproval-controls' }))?.text).toMatch(/no effect while autoRun is on/)
    expect((await ui.find({ key: 'set-specReview-controls' }))?.text).toMatch(/no effect while autoRun is on/)
  })

  test('the same rows take their controls back when their setting counts again', async ($, on) => {
    world(on, { tokens: 284_000, config: { autoRun: 'ask' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ key: 'set-openAtStart-toggle' })).toBeDefined()
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ key: 'set-handoffTokens-more' })).toBeDefined()
    await ui.press({ key: 'settings-tab-Process' })
    expect(await ui.find({ key: 'set-designApproval-sections' })).toBeDefined()
    expect(await ui.find({ key: 'set-specReview-toggle' })).toBeDefined()
  })

  test('every setting has a row in exactly one tab', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    const seen: string[] = []
    for (const tab of tabsOf(SCHEMA)) {
      await ui.press({ key: `settings-tab-${tab}` })
      for (const key of Object.keys(SCHEMA)) if ((await ui.find({ key: `set-${key}-label` })) !== undefined) seen.push(key)
    }
    expect(seen.sort()).toEqual(Object.keys(SCHEMA).sort())
  })
})

describe('settings view', () => {
  test('toggles sections without losing the order or the last one', () => {
    expect(sectionsToggled(['account', 'context', 'usage', 'shells', 'agents', 'plan', 'repo', 'guard'], 'repo')).toBe('account,context,usage,shells,agents,plan,guard')
    expect(sectionsToggled(['plan', 'context'], 'usage')).toBe('plan,context,usage')
    expect(sectionsToggled(['account', 'context', 'usage', 'shells', 'agents', 'plan', 'repo'], 'guard')).toBe('')
    expect(sectionsToggled(['plan'], 'plan')).toBe('plan')
  })

  test('collapses sections in their own order, each once', () => {
    expect(collapsedFrom('repo, usage, nope, usage')).toEqual(['usage', 'repo'])
    expect(collapsedFrom('')).toEqual([])
    expect(collapsedToggled(['usage', 'repo'], 'context')).toBe('context,usage,repo')
    expect(collapsedToggled(['usage', 'repo'], 'usage')).toBe('repo')
    expect(collapsedToggled(['usage'], 'usage')).toBe('')
  })

  test('the Collapsed chips save the collapsed setting', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect((await ui.find({ key: 'set-collapsed-usage' }))?.props).toMatchObject({ label: '○ usage', dimColor: true })
    await ui.press({ key: 'set-collapsed-usage' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ collapsed: 'usage' })
    expect((await ui.find({ key: 'set-collapsed-usage' }))?.props.label).toBe('✓ usage')
  })

  test('the Minimized chips move a segment between the band lines', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Minimized' })
    expect((await ui.find({ key: 'set-bandLine1-model' }))?.props.label).toBe('✓ model')
    expect((await ui.find({ key: 'set-bandLine2-model' }))?.props).toMatchObject({ label: '○ model', dimColor: true })
    await ui.press({ key: 'set-bandLine2-model' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ bandLine1: 'dir,git,effort,style,turn,run,agents,shells', bandLine2: 'ctx,cache,cost,5h,7d,model' })
    expect((await ui.find({ key: 'set-bandLine1-model' }))?.props.label).toBe('○ model')
    expect(await ui.find({ type: 'Text', text: 'ctx · cache · cost · 5h · 7d · model' })).toBeDefined()
  })

  test('/dforge:cockpit settings opens the settings', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.command.run({ ...COCKPIT, args: 'settings' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: 'Settings' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'set-openAtStart-toggle' })).toBeDefined()
  })

  test('opening the settings again drops an edit and a consent left open', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-notify-url-edit' })
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeDefined()
    await $.command.run({ ...COCKPIT, args: '' })
    await $.command.run({ ...COCKPIT, args: 'settings' })
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeUndefined()
    await ui.press({ key: `settings-tab-${SCHEMA.apiBudgetAgentRouter!.group}` })
    await ui.press({ key: 'set-apiBudgetAgentRouter-more' })
    expect(await ui.find({ key: 'set-apiBudgetAgentRouter-confirm' })).toBeDefined()
    await $.command.run({ ...COCKPIT, args: '' })
    await $.command.run({ ...COCKPIT, args: 'settings' })
    expect(await ui.find({ key: 'set-apiBudgetAgentRouter-confirm' })).toBeUndefined()
  })

  for (const surface of SURFACES) {
    test(`writes each press to the settings file on ${surface}`, async ($, on) => {
      const written: Record<string, string> = {}
      world(on, { tokens: 284_000, config: { openAtStart: false }, written })
      await $.session.start(START)
      await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 'turn-0', reason: 'answer' })
      const ui = await $.ui.mount({ ...PANE, surface })
      await ui.press({ key: 'pane-settings' })
      if (surface === 'desktop') {
        await ui.select({ key: 'set-openAtStart-select', value: 'true' })
        await ui.select({ key: 'set-layout-select', value: 'compact' })
      } else {
        await ui.press({ key: 'set-openAtStart-toggle' })
        await ui.press({ key: 'set-layout-compact' })
      }
      await ui.press({ key: 'set-section-guard' })
      await ui.press({ key: 'settings-tab-Notifications' })
      await ui.press({ key: 'set-limitAlertAt-more' })
      expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({
        limitAlertAt: 95,
        layout: 'compact',
        sections: 'account,context,usage,shells,agents,plan,repo',
      })
      await ui.press({ key: 'settings-back' })
      // The layout saved above is compact, so Back returns to the band.
      expect(await ui.find({ key: 'band-expand' })).toBeDefined()
    })
  }

  test('says when a setting is refused', async ($, on) => {
    const toasts: string[] = []
    world(on, { tokens: 284_000, toasts, config: {}, isReadOnly: true })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'set-guardAttribution-toggle' })
    expect(toasts.some(text => text.startsWith('dforge: guardAttribution not saved:'))).toBe(true)
  })

  test('a settings file that is not JSON is left alone', async ($, on) => {
    const toasts: string[] = []
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, toasts, written, env: { HOME: '/home/me' } })
    on('fs.read', (_$, e) => (e.path === CONFIG ? { value: 'not json' } : Promise.reject(new Error('ENOENT'))))
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'set-guardAttribution-toggle' })
    expect(written[CONFIG]).toBeUndefined()
    expect(toasts.some(text => text.startsWith('dforge: guardAttribution not saved:'))).toBe(true)
  })

  test('shows one group at a time and switches with the tabs', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ key: 'set-openAtStart-toggle' })).toBeDefined()
    expect(await ui.find({ key: 'set-handoffTokens-more' })).toBeUndefined()
    expect((await ui.find({ key: 'settings-tab-Cockpit' }))?.props).toMatchObject({ variant: 'primary', hotkey: '1' })
    expect(await ui.find({ type: 'Text', text: 'all defaults' })).toBeDefined()
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ key: 'set-handoffTokens-more' })).toBeDefined()
    expect(await ui.find({ key: 'set-openAtStart-toggle' })).toBeUndefined()
    expect((await ui.find({ key: 'settings-tab-Context' }))?.props).toMatchObject({ variant: 'primary', hotkey: '3' })
  })

  test('the terminal card has no fill, marks the open tab and spaces its rows while help shows', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect((await ui.find({ key: 'set-group-Cockpit' }))?.props).toMatchObject({ borderStyle: 'round', gap: 1 })
    expect((await ui.find({ key: 'set-group-Cockpit' }))?.props.backgroundColor).toBeUndefined()
    expect((await ui.find({ key: 'set-group-head' }))?.text).toBe('Cockpit·all defaults')
    expect((await ui.find({ key: 'settings-tab-Cockpit' }))?.props.label).toBe('▸ Cockpit')
    expect((await ui.find({ key: 'settings-tab-Context' }))?.props.label).toBe('Context')
    await ui.press({ key: 'settings-help' })
    expect((await ui.find({ key: 'set-group-Cockpit' }))?.props.gap).toBeUndefined()
    await ui.press({ key: 'settings-tab-Notifications' })
    expect((await ui.find({ key: 'set-group-head' }))?.text).toBe('Notifications·(Discord)·all defaults')
  })

  test('the help of a chip row leaves its names to the chips', () => {
    for (const spec of Object.values(SCHEMA).filter(one => one.type === 'string' && one.values !== undefined)) {
      expect(spec.values?.filter(name => new RegExp(`\\b${name}\\b`).test(spec.description)).length ?? 0).toBeLessThan(3)
    }
  })

  test('a chip row sits in the value column beside its label on the terminal', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect((await ui.find({ key: 'set-sections-label' }))?.props.width).toBe(16)
    expect((await ui.find({ key: 'set-sections-label' }))?.text).toBe('Sections')
    expect(JSON.stringify(await ui.find({ key: 'set-sections-controls' }))).toContain('"set-section-usage"')
    expect((await ui.find({ key: 'set-section' }))?.props.paddingLeft).toBeUndefined()
    await ui.press({ key: 'settings-tab-Minimized' })
    expect((await ui.find({ key: 'set-bandLine1-label' }))?.text).toBe('Line 1')
    expect(JSON.stringify(await ui.find({ key: 'set-bandLine1-controls' }))).toContain('dir · git · model')
  })

  test('describes each setting until help is hidden', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ type: 'Text', text: /^Open the cockpit when a session starts,/ })).toBeDefined()
    await ui.press({ key: 'settings-help' })
    expect(await ui.find({ type: 'Text', text: /^Open the cockpit when a session starts,/ })).toBeUndefined()
    expect((await ui.find({ key: 'settings-help' }))?.props).toMatchObject({ label: 'Show help', hotkey: 'i' })
  })

  test('a changed row shows its default and resets', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { limitAlertAt: 70 }, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    expect(await ui.find({ type: 'Text', text: '1 changed' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'default 90%' })).toBeDefined()
    await ui.press({ key: 'set-limitAlertAt-reset' })
    expect(JSON.parse(written[CONFIG] ?? 'null')).toEqual({})
    expect(await ui.find({ key: 'set-limitAlertAt-reset' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'all defaults' })).toBeDefined()
  })

  test('a typed number is saved, and one out of range is refused', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-limitAlertAt-edit' })
    // The field starts empty, so what is typed replaces the value instead of following it.
    const field = await ui.find({ key: 'set-limitAlertAt-input' })
    expect(field?.props.value).toBeUndefined()
    expect(field?.props.placeholder).toBe('90')
    await ui.input({ key: 'set-limitAlertAt-input', text: '500', kind: 'submit' })
    expect(await ui.find({ type: 'Text', text: /Enter a whole number from 0 to 100/ })).toBeDefined()
    expect(written[CONFIG]).toBeUndefined()
    await ui.input({ key: 'set-limitAlertAt-input', text: '65', kind: 'submit' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ limitAlertAt: 65 })
    expect(await ui.find({ key: 'set-limitAlertAt-input' })).toBeUndefined()
  })

  test('the desktop draws dropdowns and open fields, and a refused entry below its field', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await desk.press({ key: 'pane-settings' })
    expect((await desk.find({ key: 'set-openAtStart-select' }))?.props).toMatchObject({ value: 'true', options: [{ value: 'true', label: 'On' }, { value: 'false', label: 'Off' }] })
    expect((await desk.find({ key: 'set-layout-select' }))?.props).toMatchObject({ value: 'auto', options: [{ value: 'auto' }, { value: 'full' }, { value: 'compact' }] })
    expect(await desk.find({ key: 'set-layout-full' })).toBeUndefined()
    // The desktop keeps its soft fill and marks the open tab by its look alone.
    expect((await desk.find({ key: 'set-group-Cockpit' }))?.props.backgroundColor).toBe('#8080800f')
    expect((await desk.find({ key: 'settings-tab-Cockpit' }))?.props.label).toBe('Cockpit')
    // Wrapping rows are spaced by the desktop's own steps both ways.
    expect((await desk.find({ key: 'settings-tabs' }))?.props).toMatchObject({ columnGap: 'sm', rowGap: 'sm' })
    expect((await desk.find({ key: 'set-section' }))?.props).toMatchObject({ columnGap: 'xs', rowGap: 'xs' })
    expect((await desk.find({ key: 'set-section' }))?.props.paddingLeft).toBeUndefined()
    await desk.select({ key: 'set-openAtStart-select', value: 'false' })
    await desk.select({ key: 'set-layout-select', value: 'full' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ openAtStart: false, layout: 'full' })
    await desk.press({ key: 'settings-tab-Notifications' })
    expect((await desk.find({ key: 'set-limitAlertAt-input' }))?.props).toMatchObject({ label: 'Limit alert at', value: '90' })
    expect(await desk.find({ key: 'set-limitAlertAt-edit' })).toBeUndefined()
    await desk.input({ key: 'set-limitAlertAt-input', text: '500' })
    const block = JSON.stringify(await desk.find({ key: 'set-limitAlertAt-block' }))
    expect(block).toContain('✗ Enter a whole number from 0 to 100')
    expect(block.indexOf('"set-limitAlertAt-error"')).toBeGreaterThan(block.indexOf('"set-limitAlertAt-input"'))
    await desk.input({ key: 'set-limitAlertAt-input', text: '65' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ openAtStart: false, layout: 'full', limitAlertAt: 65 })
    expect(await desk.find({ key: 'set-limitAlertAt-error' })).toBeUndefined()
    await desk.unmount()
    const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await term.find({ type: 'Select' })).toBeUndefined()
    expect(await term.find({ key: 'set-openAtStart-toggle' })).toBeUndefined()
  })

  test('the desktop draws a locked row as text and a custom row with its mark and default', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { sections: 'plan,repo', handoffTokens: 300_000 }, written, env: { DFORGE_BUDGET: '465000' } })
    await $.session.start(START)
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await desk.press({ key: 'pane-settings' })
    // Sections is the pane's own chips under the row's label: no dropdown or field, but the mark and the default still show.
    expect((await desk.find({ key: 'set-sections-label' }))?.text).toBe('Sections*')
    expect(JSON.stringify(await desk.find({ key: 'set-sections-controls' }))).toContain('"set-section-usage"')
    expect(await desk.find({ key: 'set-sections-input' })).toBeUndefined()
    expect(await desk.find({ key: 'set-sections-mark' })).toBeDefined()
    expect((await desk.find({ key: 'set-sections-default' }))?.text).toBe('changed from the defaultReset')
    await desk.press({ key: 'set-section-usage' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ sections: 'plan,repo,usage', handoffTokens: 300_000 })
    await desk.press({ key: 'settings-tab-Context' })
    // The budget is forced by the environment: its value and the reason, nothing to change.
    expect((await desk.find({ key: 'set-handoffTokens-controls' }))?.text).toBe('465k set by DFORGE_BUDGET')
    expect(await desk.find({ key: 'set-handoffTokens-input' })).toBeUndefined()
    expect(await desk.find({ key: 'set-handoffTokens-less' })).toBeUndefined()
    expect(await desk.find({ key: 'set-handoffTokens-mark' })).toBeUndefined()
    expect(await desk.find({ key: 'set-handoffTokens-default' })).toBeUndefined()
    expect(await desk.find({ key: 'set-nudgeModel-select' })).toBeDefined()
  })

  test('every variable the schema names locks its row', async ($, on) => {
    const named = Object.entries(SCHEMA).filter(([, spec]) => spec.env !== undefined)
    world(on, { tokens: 284_000, config: { lensCap: 3 }, env: Object.fromEntries(named.map(([, spec]) => [spec.env, String(spec.max)])) })
    await $.session.start(START)
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await desk.press({ key: 'pane-settings' })
    for (const [key, spec] of named) {
      await desk.press({ key: `settings-tab-${spec.group}` })
      expect((await desk.find({ key: `set-${key}-controls` }))?.text).toMatch(new RegExp(` set by ${spec.env}$`))
    }
  })

  test('the desktop draws a free-text row as an open field alone', () => {
    const TABLE = { Box: 'Box', Text: 'Text', Button: 'Button', Input: 'Input', Select: 'Select' } as never
    const spec = { type: 'string', default: '', group: 'Cockpit', target: 'dforge', label: 'Note', title: 'A note', description: 'Free text.' } as never
    const model = { tabs: ['Cockpit'], tab: 'Cockpit', hint: null, rows: [rowOf('note', spec, 'hello')], isHelpShown: false, editing: null, error: null, isConfirmingReset: false, canType: true, isDesktop: true, problems: [], custom: {}, top: null, after: {} }
    const found: { props: Record<string, unknown> }[] = []
    const walk = (node: unknown) => {
      if (Array.isArray(node)) node.forEach(walk)
      else if (node !== null && typeof node === 'object') {
        const one = node as { props?: Record<string, unknown>; children?: unknown }
        if (typeof one.props?.key === 'string') found.push(one as { props: Record<string, unknown> })
        walk(one.children)
      }
    }
    const act = Object.fromEntries(['openTab', 'set', 'step', 'edit', 'submit', 'reset', 'toggleHelp', 'askResetGroup', 'resetGroup', 'cancelReset', 'back'].map(name => [name, () => undefined])) as never
    walk(drawSettings(TABLE, model, act))
    const keys = found.map(one => one.props.key)
    expect(found.find(one => one.props.key === 'set-note-input')).toMatchObject({ props: { label: 'Note', value: 'hello', submitLabel: 'save' } })
    expect(keys.filter(key => /^set-note-(select|edit|less|more)/.test(String(key)))).toEqual([])
  })

  test('a group resets only after a second press', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { handoffTokens: 300_000, nudgeModel: false, layout: 'full' }, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'settings-reset' })
    expect(written[CONFIG]).toBeUndefined()
    await ui.press({ key: 'settings-reset-cancel' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeUndefined()
    await ui.press({ key: 'settings-reset' })
    await ui.press({ key: 'settings-reset-confirm' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ layout: 'full' })
    expect(await ui.find({ key: 'settings-reset' })).toBeUndefined()
  })

  test('a changed chip list is marked, and any other press or a reopening ends a pending reset', async ($, on) => {
    world(on, { tokens: 284_000, config: { sections: 'plan,repo' }, written: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ key: 'set-sections-mark' })).toBeDefined()
    expect(await ui.find({ key: 'set-layout-mark' })).toBeUndefined()
    await ui.press({ key: 'settings-reset' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeDefined()
    await ui.press({ key: 'set-section-usage' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeUndefined()
    await ui.press({ key: 'settings-reset' })
    await $.command.run({ ...COCKPIT, args: 'settings' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeUndefined()
    expect(await ui.find({ key: 'settings-reset' })).toBeDefined()
  })
})

describe('account', () => {
  test('keys, colors, names and billing', () => {
    expect(accountKey('/home/me/.claude', '/home/me')).toBe('~/.claude')
    expect(accountKey('C:\\Users\\me\\.claude-work', 'C:\\Users\\me')).toBe('~/.claude-work')
    expect(accountKey('/srv/claude', '/home/me')).toBe('/srv/claude')
    expect(termColor('141')).toBe('#af87ff')
    expect(accountColor('~/.claude')).toBe(accountColor('~/.claude'))
    expect(new Set(['~/.claude', '~/.claude-work', '~/.claude-2', '/srv/claude'].map(accountColor)).size).toBeGreaterThan(1)
    expect(termColor('orange')).toBe('#ff8700')
    expect(termColor('cyan')).toBe('cyan')
    expect(termColor('')).toBeUndefined()
    expect(modelName('claude-opus-5-5[1m]')).toBe('Opus 5.5')
    expect(modelName('claude-sonnet-4-5-20250929', true)).toBe('Sonnet')
    expect(billingLabel('stripe_subscription')).toBe('subscription')
  })

  test('names Bedrock, Vertex and older model ids', () => {
    expect(modelName('us.anthropic.claude-sonnet-4-5-20250929-v1:0')).toBe('Sonnet 4.5')
    expect(modelName('claude-sonnet-4-5@20250929')).toBe('Sonnet 4.5')
    expect(modelName('claude-3-5-sonnet-20241022')).toBe('Sonnet 3.5')
    expect(modelName('anthropic.claude-3-5-haiku-20241022-v1:0', true)).toBe('Haiku')
    expect(modelName('claude-opus-5-5[1m]')).toBe('Opus 5.5')
    expect(modelName('claude-sonnet-4-5-20250929', true)).toBe('Sonnet')
  })

  test('shows a card with the email, organization, model and config directory', async ($, on) => {
    world(on, SIGNED_IN)
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Account' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /● me@example\.com/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Me · Acme \(admin\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Opus 5\.5 · xhigh effort/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'config ~/.claude' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'subscription' })).toBeDefined()
  })

  for (const [model, key] of [
    ['claude-opus-5-5', 'claude-opus-5-5'],
    ['claude-opus-5-5', 'claude-opus-5-5[1m]'],
    ['claude-opus-5-5[1m]', 'claude-opus-5-5'],
  ] as const) {
    test(`shows the effort of the model's own setting (${model} under ${key}) before the global one`, async ($, on) => {
      world(on, { ...SIGNED_IN, settings: { effortLevel: 'xhigh', modelSettings: { [key]: { effortLevel: 'medium' }, 'claude-sonnet-5-5': { effortLevel: 'low' } } } })
      signedIn(on, {}, undefined, undefined, undefined, model)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Opus 5\.5 · medium effort/ })).toBeDefined()
    })
  }

  test('falls back to the global effort when the model has none of its own', async ($, on) => {
    world(on, { ...SIGNED_IN, settings: { effortLevel: 'xhigh', modelSettings: { 'claude-sonnet-5-5': { effortLevel: 'low' } } } })
    signedIn(on, {}, undefined, undefined, undefined, 'claude-opus-5-5')
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Opus 5\.5 · xhigh effort/ })).toBeDefined()
  })

  for (const reason of ['clear', 'resume'] as const) {
    test(`shows the card and the context again in the session a ${reason} carries the process into, the pane left shut`, async ($, on) => {
      const wipe = wipesState(on)
      const w: World = { ...SIGNED_IN, opened: [], closed: [] }
      const clock = world(on, w)
      on('session.end', (_$, e) => e as never)
      signedIn(on)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      await $.session.end({ reason, sessionId: 'sess-1', resume: { id: 'sess-1' } })
      wipe()
      w.sessionId = 'sess-2'
      w.isPaneShut = true
      w.opened!.length = 0
      await clock.advance(2_000)
      expect(await ui.find({ type: 'Text', text: /● me@example\.com/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /System tools/ })).toBeDefined()
      expect(w.opened).toEqual([])
      expect(w.closed).toEqual([])
    })

    test(`leaves the pane up for a minimized cockpit in the session a ${reason} carries the process into`, async ($, on) => {
      const wipe = wipesState(on)
      const w: World = { ...SIGNED_IN, opened: [], closed: [], config: { layout: 'compact' } }
      const clock = world(on, w)
      on('session.end', (_$, e) => e as never)
      await $.session.start(START)
      await $.session.end({ reason, sessionId: 'sess-1', resume: { id: 'sess-1' } })
      wipe()
      w.sessionId = 'sess-2'
      w.opened!.length = 0
      w.closed!.length = 0
      await clock.advance(2_000)
      expect(w.opened).toEqual([])
      expect(w.closed).toEqual([])
    })
  }

  test('shows the limits the session usage holds before any measurement lands', async ($, on) => {
    world(on, { tokens: 50_000, rateLimits: [{ kind: 'five_hour', percentUsed: 23, resetsAt: new Date(1_000_000 + 3_600_000).toISOString() }] })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /23%/ })).toBeDefined()
  })

  describe('the Usage section after /clear', () => {
    const cleared = async ($: Parameters<TestBody>[0], on: On, w: World) => {
      const wipe = wipesState(on)
      const clock = world(on, w)
      mock.store(on, {})
      on('session.end', (_$, e) => e as never)
      await $.session.start(START)
      await $.session.measure({
        ...MEASURE,
        rateLimits: [
          { kind: 'five_hour', percentUsed: 92, resetsAt: new Date(1_000_000 + 3_600_000).toISOString() },
          { kind: 'seven_day', percentUsed: 61, resetsAt: new Date(1_000_000 + 1_500).toISOString() },
        ],
      })
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      await $.session.end({ reason: 'clear', sessionId: 'sess-1', resume: { id: 'sess-1' } })
      wipe()
      w.sessionId = 'sess-2'
      await clock.advance(2_000)
      return ui
    }

    test('keeps the last limits when the usage op has none, and drops a window whose reset has passed', async ($, on) => {
      const ui = await cleared($, on, { tokens: 50_000 })
      expect(await ui.find({ type: 'Text', text: /92%/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /61%/ })).toBeUndefined()
    })

    test('takes the limits from the usage op when it has them', async ($, on) => {
      const ui = await cleared($, on, { tokens: 50_000, rateLimits: [{ kind: 'five_hour', percentUsed: 40, resetsAt: new Date(1_000_000 + 3_600_000).toISOString() }] })
      expect(await ui.find({ type: 'Text', text: /40%/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /92%/ })).toBeUndefined()
    })

    test('does not send a limit alert again for a window already alerted', async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      const w: World = { tokens: 50_000, fetches, env: { DFORGE_NOTIFY_URL: WEBHOOK }, config: { notifyAfter: 0 } }
      await cleared($, on, w)
      const limits = () => fetches.filter(one => String((one.body.embeds as { title?: string }[] | undefined)?.[0]?.title).includes('limit at'))
      expect(limits()).toHaveLength(1)
      await $.session.measure({ ...MEASURE, rateLimits: [{ kind: 'five_hour', percentUsed: 93, resetsAt: new Date(1_000_000 + 3_600_000).toISOString() }] })
      expect(limits()).toHaveLength(1)
    })
  })

  test('reads nothing again after a session end that ends the process', async ($, on) => {
    const wipe = wipesState(on)
    const w: World = { ...SIGNED_IN }
    const clock = world(on, w)
    on('session.end', (_$, e) => e as never)
    signedIn(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await $.session.end({ reason: 'other', sessionId: 'sess-1', resume: { id: 'sess-1' } })
    wipe()
    await clock.advance(2_000)
    expect(await ui.find({ type: 'Text', text: /● me@example\.com/ })).toBeUndefined()
  })

  test('leaves the card out when no account is found', async ($, on) => {
    world(on, { tokens: 284_000 })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Account' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▸ Account' })).toBeUndefined()
  })
})

describe('discord', () => {
  test('knows a webhook, masks it, and reads a mention', () => {
    expect(isDiscordWebhook(WEBHOOK)).toBe(true)
    expect(isDiscordWebhook('https://ptb.discord.com/api/webhooks/1/x')).toBe(true)
    expect(isDiscordWebhook('https://example.com/api/webhooks/1/x')).toBe(false)
    expect(maskWebhook(WEBHOOK)).toBe('discord.com/…/1234…/••••')
    expect(mentionId('<@123456789>')).toBe('123456789')
    expect(mentionId('me')).toBeNull()
  })

  test('masks secrets and cuts excerpts', () => {
    expect(redact('curl -H "Authorization: Bearer abcdefghijkl" x')).toBe('curl -H "Authorization: Bearer [token]" x')
    expect(redact('export GH=ghp_abcdefghijklmnopqrstuvwxyz0123')).toBe('export GH=[token]')
    expect(redact('API_KEY=hunter2 make')).toBe('API_KEY=[hidden] make')
    expect(redact('{"password":"hunter2","api_key": "a\\"b", "n": 1}')).toBe('{"password":[hidden],"api_key": [hidden], "n": 1}')
    expect(redact('curl -d \'{\\"token\\":\\"abc\\"}\' x')).toBe('curl -d \'{\\"token\\":[hidden] x')
    expect(redact('{\\"password\\":\\"a\\\\\\" b c\\"}')).toBe('{\\"password\\":[hidden]')
    expect(redact('GITHUB_TOKEN=abc123 gh pr list')).toBe('GITHUB_TOKEN=[hidden] gh pr list')
    expect(redact("{'api_key': 'a\\'b', 'n': 1}")).toBe("{'api_key': [hidden], 'n': 1}")
    expect(redact('max_tokens: 4096')).toBe('max_tokens: 4096')
    expect(redact(`post ${WEBHOOK}`)).toBe('post [webhook]')
    expect(redact('psql postgres://admin:hunter2@db.local:5432/app')).toBe('psql postgres://admin:[hidden]@db.local:5432/app')
    expect(redact('DATABASE_URL=mysql://u:p%40ss@h/db npm start')).toBe('DATABASE_URL=mysql://u:[hidden]@h/db npm start')
    expect(redact('git clone ssh://git@github.com/o/r https://example.com:8443/x')).toBe('git clone ssh://git@github.com/o/r https://example.com:8443/x')
    expect(redact('curl "https://maps.googleapis.com/x?key=AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"')).toBe('curl "https://maps.googleapis.com/x?key=[token]"')
    expect(excerpt('a'.repeat(20), 10)).toBe(`${'a'.repeat(9)}…`)
  })

  test('masks private keys, JWTs and escaped JSON values', () => {
    expect(redact('k -----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEA\n-----END OPENSSH PRIVATE KEY----- done')).toBe('k [private key] done')
    expect(redact('t eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln x')).toBe('t [token] x')
    expect(redact('{\\"password\\":\\"a b c\\"} x')).toBe('{\\"password\\":[hidden] x')
    expect(redact('curl -d \'{\\"token\\":\\"abc\\"}\' x')).toBe('curl -d \'{\\"token\\":[hidden] x')
  })

  test('picks kinds and keeps the default set as the empty setting', () => {
    expect(notifyKindsFrom('')).toEqual(['ask', 'question', 'done', 'error', 'blocked', 'budget', 'limit'])
    expect(notifyKindsFrom('done, nope, done')).toEqual(['done'])
    expect(notifyKindsFrom('none')).toEqual([])
    expect(notifyKindsFrom(' None ')).toEqual([])
    expect(notifyKindsFrom('off')).toEqual([])
    expect(notifyKindsFrom(notifyKindsToggled(['done'], 'done'))).toEqual([])
    expect(notifyKindsToggled(notifyKindsFrom(''), 'agent')).toBe('ask,question,done,error,blocked,budget,limit,agent')
    expect(notifyKindsToggled(['ask', 'question', 'done', 'error', 'blocked', 'budget', 'limit', 'agent'], 'agent')).toBe('')
    expect(notifyKindsToggled(['done'], 'done')).toBe('none')
  })

  test('mentions the person only for what needs them', () => {
    const place = { host: 'devbox', repo: 'shop', branch: 'feat/x', tmux: 'work', account: '~/.claude' }
    const ping = discordBody({ kind: 'ask', title: '⏳ Waiting for approval', detail: 'Bash: git push' }, place, { mention: '42424242', isBrief: false, now: 0 })
    expect(ping.content).toBe('<@42424242>')
    expect(ping.allowed_mentions).toEqual({ parse: [], users: ['42424242'] })
    const embed = (ping.embeds as Record<string, unknown>[])[0]
    expect(embed?.author).toEqual({ name: 'devbox · shop' })
    expect(embed?.footer).toEqual({ text: 'dforge · ~/.claude · tmux work' })
    expect(embed?.description).toBe('Bash: git push')
    const quiet = discordBody({ kind: 'done', title: '✅ Done', detail: 'the answer' }, place, { mention: '42424242', isBrief: true, now: 0 })
    expect(quiet.content).toBeUndefined()
    expect(quiet.flags).toBe(4096)
    expect((quiet.embeds as Record<string, unknown>[])[0]?.description).toBeUndefined()
  })

  test('redacts the author, footer and field names', () => {
    const place = { host: 'sk-abcdefghijklmnopqrst', repo: 'shop', branch: 'feat/x', tmux: 'ghp_abcdefghijklmnopqrstuvwxyz0123', account: '~/.claude' }
    const body = discordBody({ kind: 'done', title: '✅ Done', fields: [{ name: 'GH=ghp_abcdefghijklmnopqrstuvwxyz0123', value: 'x' }] }, place, { mention: null, isBrief: false, now: 0 })
    const embed = (body.embeds as Record<string, unknown>[])[0]
    expect(embed?.author).toEqual({ name: '[token] · shop' })
    expect(embed?.footer).toEqual({ text: 'dforge · ~/.claude · tmux [token]' })
    expect((embed?.fields as { name: string }[])[1]?.name).toBe('GH=[token]')
  })

  test('a message after a cd into another repository names that repository', async ($, on) => {
    const fetches: World['fetches'] = []
    const w: World = { tokens: 50_000, fetches, config: { notifyAfter: 60 } }
    let cwd = '/home/me/code/shop/web'
    world(on, w)
    on('session.cwd', () => ({ value: cwd }))
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    cwd = '/home/me/code/depot'
    w.checkout = '/home/me/code/depot'
    w.primary = '/home/me/code/depot'
    await $.tool.call({ tool: 'Bash', command: 'cd /home/me/code/depot' } as never)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.turn.complete({ answer: 'Done.', durationMs: 125_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect((fetches[0]?.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.author).toEqual({ name: 'devbox · depot' })
  })

  test('sends a long turn\'s end, and nothing without a webhook', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches, config: { notifyAfter: 60 } })
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.turn.complete({ answer: 'quick', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(fetches).toHaveLength(0)
    await $.turn.start({ text: 'go', turnId: 't2' })
    await $.turn.complete({ answer: 'Done. API_KEY=hunter2', durationMs: 125_000, isAborted: false, turnId: 't2', reason: 'answer' })
    expect(fetches).toHaveLength(1)
    expect(fetches[0]?.url).toBe(`${WEBHOOK}?wait=true`)
    const embed = (fetches[0]?.body.embeds as Record<string, unknown>[])[0]
    expect(embed?.title).toBe('✅ Done in 2m05s')
    expect(embed?.description).toBe('Done. API_KEY=[hidden]')
    expect(embed?.author).toEqual({ name: 'devbox · shop' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Discord ✓/ })).toBeUndefined()
  })

  for (const isHooked of [false, true])
    test(`reads the host and the tmux session ${isHooked ? 'once, for the first message' : 'never without a webhook'}`, async ($, on) => {
      const fetches: World['fetches'] = []
      const processRuns: string[] = []
      world(on, { tokens: 50_000, fetches, processRuns, config: { notifyAfter: 0 }, env: { TMUX: '/tmp/tmux-0/default,1,0', ...(isHooked ? { DFORGE_NOTIFY_URL: WEBHOOK } : {}) } })
      mock.store(on, {})
      await $.session.start(START)
      const named = () => processRuns.filter(run => run === 'hostname' || run.startsWith('tmux '))
      expect(named()).toEqual([])
      for (const turnId of ['t1', 't2']) await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId, reason: 'answer' })
      expect(named()).toEqual(isHooked ? ['hostname', 'tmux display-message -p #S'] : [])
      expect(fetches).toHaveLength(isHooked ? 2 : 0)
    })

  test('a message sent while another reads the host waits for that read', async ($, on) => {
    const fetches: World['fetches'] = []
    let release: () => void = () => {}
    const hostGate = new Promise<void>(resolve => {
      release = resolve
    })
    const clock = world(on, { tokens: 50_000, fetches, hostGate, config: { notifyAfter: 0 }, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(1)
    const tested = $.command.run({ ...COCKPIT, args: 'notify test' })
    await clock.advance(1)
    release()
    await tested
    await clock.advance(1)
    const authors = fetches.map(one => (one.body.embeds as Record<string, unknown>[])[0]?.author)
    expect(authors).toHaveLength(2)
    for (const author of authors) expect(JSON.stringify(author)).toContain('devbox')
  })

  test('says nothing when no webhook is set', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches, config: { notifyAfter: 0 } })
    mock.store(on, {})
    await $.session.start(START)
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(fetches).toEqual([])
  })

  test('asks for an answer, then edits the message once it comes', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches, config: { notifyAskAfter: 0 } })
    mock.store(on, { notifyUrl: WEBHOOK, notifyMention: '42424242' })
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Which layout?', header: 'Layout', multiSelect: false, options: [{ label: 'Compact', description: '' }, { label: 'Full', description: '' }] }] })
    expect(fetches.map(one => one.method)).toEqual(['POST', 'PATCH'])
    expect(fetches[0]?.body.content).toBe('<@42424242>')
    const asked = (fetches[0]?.body.embeds as Record<string, unknown>[])[0]
    expect(asked?.title).toBe('❓ Claude is asking')
    expect(asked?.description).toBe('Which layout?\n1. Compact  2. Full')
    expect(fetches[1]?.url).toBe(`${WEBHOOK}/messages/m1`)
    expect((fetches[1]?.body.embeds as Record<string, unknown>[])[0]?.title).toBe('✓ Answered')
  })

  test('an approval wait pending at /clear sends nothing afterwards', async ($, on) => {
    const fetches: World['fetches'] = []
    on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
    on('session.end', (_$, e) => e as never)
    const clock = world(on, { tokens: 50_000, fetches, config: { notifyAskAfter: 20 } })
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
    await $.session.end({ reason: 'clear', sessionId: 'sess-1', resume: { id: 'sess-1' } })
    await clock.advance(30_000)
    expect(fetches).toEqual([])
  })

  for (const [mode, defaultMode, isAsked] of [['auto', 'default', false], ['default', 'bypassPermissions', true]] as const)
    test(`an approval under the ${mode} mode the session reports ${isAsked ? 'pings' : 'does not ping'}, the settings default being ${defaultMode}`, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
      // The test's own hook is the bottom of a classic event's chain.
      on('classic.UserPromptSubmit', () => ({}) as never)
      const clock = world(on, { tokens: 50_000, fetches, settings: { permissions: { defaultMode } }, config: { notifyAskAfter: 20 } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.classic.UserPromptSubmit({ prompt: 'go', permission_mode: mode })
      await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
      await clock.advance(30_000)
      expect(fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)).toEqual(isAsked ? ['⏳ Waiting for approval'] : [])
    })

  for (const [agentId, isAsked] of [['agent-2', true], [undefined, false]] as const)
    test(`a permission request ${agentId === undefined ? 'from the main thread sets' : "from a subagent leaves"} the session's mode`, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
      on('classic.UserPromptSubmit', () => ({}) as never)
      on('classic.PermissionRequest', () => ({}) as never)
      const clock = world(on, { tokens: 50_000, fetches, settings: { permissions: { defaultMode: 'default' } }, config: { notifyAskAfter: 20 } })
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.classic.UserPromptSubmit({ prompt: 'go', permission_mode: 'default' })
      await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {}, permission_mode: 'bypassPermissions', ...(agentId === undefined ? {} : { agent_id: agentId }) } as never)
      await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
      await clock.advance(30_000)
      expect(fetches.map(one => (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title)).toEqual(isAsked ? ['⏳ Waiting for approval'] : [])
    })

  test('an approval answered before its message went out ends with the outcome, never a stale ping', async ($, on) => {
    const fetches: NonNullable<World['fetches']> = []
    let release: () => void = () => {}
    const fetchGate = new Promise<void>(resolve => {
      release = resolve
    })
    on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
    const clock = world(on, { tokens: 50_000, fetches, fetchGate, settings: { permissions: { defaultMode: 'default' } }, config: { notifyAskAfter: 20 } })
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.tool.check({ tool: 'Bash', input: { command: 'make' }, tool_use_id: 'toolu_8', agentId: 'agent-1' })
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
    // The first ping is out and unanswered, the second queued behind it.
    await clock.advance(20_000)
    expect(fetches).toHaveLength(1)
    await $.tool.call({ tool: 'Bash', command: 'make', tool_use_id: 'toolu_8', agentId: 'agent-1' } as never)
    await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'toolu_9', agentId: 'agent-1' } as never)
    release()
    await clock.advance(1_500)
    const sent = fetches.map(one => [one.method, (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title])
    expect(sent).toEqual([
      ['POST', '⏳ Waiting for approval'],
      ['PATCH', '✓ Approved'],
    ])
  })

  for (const reason of ['clear', 'resume'] as const)
    test(`a /${reason} sends no queued approval ping and ends the ones out`, async ($, on) => {
      const fetches: NonNullable<World['fetches']> = []
      let release: () => void = () => {}
      on('tool.check', (_$, e, next) => (e.agentId === undefined ? next(e) : { decision: 'ask' }))
      const w: World = { tokens: 50_000, fetches, settings: { permissions: { defaultMode: 'default' } }, config: { notifyAskAfter: 20 } }
      const clock = world(on, w)
      on('session.end', (_$, e) => e as never)
      mock.store(on, { notifyUrl: WEBHOOK })
      await $.session.start(START)
      await $.tool.check({ tool: 'Bash', input: { command: 'make' }, tool_use_id: 'toolu_7', agentId: 'agent-1' })
      await clock.advance(20_000)
      // The first ping went out; the second is on its way, the third queued behind it.
      w.fetchGate = new Promise<void>(resolve => {
        release = resolve
      })
      await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_8', agentId: 'agent-1' })
      await $.tool.check({ tool: 'Bash', input: { command: 'pwd' }, tool_use_id: 'toolu_9', agentId: 'agent-1' })
      await clock.advance(20_000)
      expect(fetches).toHaveLength(2)
      const ending = $.session.end({ reason, sessionId: 'sess-1', resume: { id: 'sess-1' } })
      await clock.advance(1)
      release()
      await ending
      await clock.advance(1_500)
      const sent = fetches.map(one => [one.method, (one.body.embeds as Record<string, unknown>[] | undefined)?.[0]?.title]).filter(([, title]) => !String(title).startsWith('🏁'))
      expect(sent).toEqual([
        ['POST', '⏳ Waiting for approval'],
        ['POST', '⏳ Waiting for approval'],
        ['PATCH', '⏹ Session ended'],
        ['PATCH', '⏹ Session ended'],
      ])
    })

  test('says when a turn fails', async ($, on) => {
    const fetches: World['fetches'] = []
    const clock = world(on, { tokens: 50_000, fetches })
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    await $.turn.complete({ answer: 'API Error: 529 overloaded', durationMs: 360_000, isAborted: false, turnId: 't1', reason: 'error' })
    await clock.advance(1)
    expect((fetches[0]?.body.embeds as Record<string, unknown>[])[0]?.title).toBe('❌ Turn failed: API Error: 529 overloaded')
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /✗ last turn failed/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Discord ✓/ })).toBeDefined()
  })

  test('takes the webhook in the settings view and shows it masked', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches })
    mock.store(on, {})
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    expect(await ui.find({ type: 'Text', text: /not set/ })).toBeDefined()
    await ui.press({ key: 'set-notify-url-edit' })
    await ui.input({ key: 'set-notify-url-input', text: 'https://example.com/hook', kind: 'submit' })
    expect(await ui.find({ type: 'Text', text: /not a Discord webhook URL/ })).toBeDefined()
    await ui.input({ key: 'set-notify-url-input', text: WEBHOOK, kind: 'submit' })
    expect(await ui.find({ type: 'Text', text: /discord\.com\/…\/1234…\/••••/ })).toBeDefined()
    await ui.press({ key: 'set-notify-test' })
    expect(fetches[0]?.url).toBe(`${WEBHOOK}?wait=true`)
    expect(JSON.stringify(await ui.drawn())).not.toContain('abcDEF_token')
  })

  test('keeps the webhook field mounted while a save is out, so a refused entry keeps its text', async ($, on) => {
    world(on, { tokens: 50_000 })
    const kept = new Map<string, unknown>()
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    on('store.get', (_$, e) => ({ value: kept.get(e.key) }))
    on('store.set', async (_$, e) => {
      await gate
      kept.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', () => ({ value: undefined }))
    on('store.keys', () => ({ value: [...kept.keys()] }))
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-notify-url-edit' })
    const submitted = ui.input({ key: 'set-notify-url-input', text: WEBHOOK, kind: 'submit' })
    await ui.advance(50)
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeDefined()
    release()
    await submitted
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /discord\.com\/…\/1234…\/••••/ })).toBeDefined()
  })

  test('an invalid webhook keeps its field open with the error', async ($, on) => {
    world(on, { tokens: 50_000 })
    mock.store(on, {})
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-notify-url-edit' })
    await ui.input({ key: 'set-notify-url-input', text: 'https://example.com/hook', kind: 'submit' })
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /not a Discord webhook URL/ })).toBeDefined()
  })

  test('the Notifications tab says where the webhook rows are kept', async ($, on) => {
    world(on, { tokens: 50_000 })
    mock.store(on, {})
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    expect(await ui.find({ type: 'Text', text: "Saved to ~/.dforge/config.json; the webhook and mention rows are kept in the cockpit's own store." })).toBeDefined()
  })

  test('keeps one editor open on the Notifications tab', async ($, on) => {
    world(on, { tokens: 50_000 })
    mock.store(on, {})
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-notify-url-edit' })
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeDefined()
    await ui.press({ key: 'set-notifyAfter-edit' })
    expect(await ui.find({ key: 'set-notifyAfter-input' })).toBeDefined()
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeUndefined()
  })

  test('Reset group closes an open webhook field', async ($, on) => {
    world(on, { tokens: 50_000, config: { notifyAfter: 0 }, written: {} })
    mock.store(on, {})
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Notifications' })
    await ui.press({ key: 'set-notify-url-edit' })
    await ui.press({ key: 'settings-reset' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeDefined()
    expect(await ui.find({ key: 'set-notify-url-input' })).toBeUndefined()
    // Opening the field again ends the pending reset, and a save keeps it ended.
    await ui.press({ key: 'set-notify-url-edit' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeUndefined()
    await ui.input({ key: 'set-notify-url-input', text: WEBHOOK, kind: 'submit' })
    expect(await ui.find({ key: 'settings-reset-confirm' })).toBeUndefined()
    expect(await ui.find({ key: 'settings-reset' })).toBeDefined()
  })

  test('sends to the webhook named by DFORGE_NOTIFY_URL alone', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches, config: { notifyAfter: 0 }, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(fetches).toHaveLength(1)
    expect(fetches[0]?.url).toBe(`${WEBHOOK}?wait=true`)
  })

  test('a hung Discord send does not hold the turn hook, and the next send still goes out', async ($, on) => {
    const fetches: World['fetches'] = []
    const w: World = { tokens: 50_000, fetches, isFetchHanging: true, config: { notifyAfter: 0 }, env: { DFORGE_NOTIFY_URL: WEBHOOK } }
    const clock = world(on, w)
    mock.store(on, {})
    await $.session.start(START)
    let isReturned = false
    const ending = $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' }).then(() => {
      isReturned = true
    })
    await clock.advance(1_500)
    expect(isReturned).toBe(true)
    await ending
    await clock.advance(30_000)
    w.isFetchHanging = false
    await $.turn.complete({ answer: 'again', durationMs: 5_000, isAborted: false, turnId: 't2', reason: 'answer' })
    await clock.advance(1)
    expect(fetches).toHaveLength(2)
  })

  test('a turn end waits for no Discord message, which still goes out', async ($, on) => {
    const fetches: World['fetches'] = []
    let release: () => void = () => {}
    const fetchGate = new Promise<void>(resolve => {
      release = resolve
    })
    const clock = world(on, { tokens: 50_000, fetches, fetchGate, config: { notifyAfter: 0 }, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    let isReturned = false
    const ending = $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' }).then(() => {
      isReturned = true
    })
    for (let i = 0; i < 10; i++) await clock.advance(1)
    expect(isReturned).toBe(true)
    release()
    await ending
    await clock.advance(1)
    expect(fetches?.map(one => (one.body.embeds as Record<string, unknown>[])[0]?.title)).toEqual(['✅ Done in 5s'])
  })

  test('a rate limit whose body is not JSON is retried', async ($, on) => {
    const fetches: World['fetches'] = []
    const clock = world(on, { tokens: 50_000, fetches, rateLimitBody: '<html>Cloudflare</html>', config: { notifyAfter: 0 }, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    const ending = $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
    await clock.advance(1_500)
    await ending
    expect(fetches).toHaveLength(2)
  })

  test('/dforge:cockpit notify tests the webhook', async ($, on) => {
    const fetches: World['fetches'] = []
    world(on, { tokens: 50_000, fetches, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    expect((await $.command.run({ ...COCKPIT, args: 'notify test' })).text).toBe('Test message sent to Discord.')
    expect(fetches).toHaveLength(1)
  })

  test('/dforge:cockpit notify takes no webhook on the command line, which the transcript keeps', async ($, on) => {
    world(on, { tokens: 50_000 })
    mock.store(on, {})
    await $.session.start(START)
    await $.command.run({ ...COCKPIT, args: `notify url ${WEBHOOK}` })
    expect((await $.command.run({ ...COCKPIT, args: 'notify' })).text).toBe('No Discord webhook is set. Set one in /dforge:cockpit settings (Notifications) in a terminal, or with DFORGE_NOTIFY_URL.')
  })

  test('a failed send reports its reason with the webhook masked', async ($, on) => {
    world(on, { tokens: 50_000, isFetchFailing: true, env: { DFORGE_NOTIFY_URL: WEBHOOK } })
    mock.store(on, {})
    await $.session.start(START)
    const text = (await $.command.run({ ...COCKPIT, args: 'notify test' })).text ?? ''
    expect(text).toContain('[webhook]')
    expect(text).not.toContain(WEBHOOK.split('/').pop() ?? WEBHOOK)
  })
})

describe('API keys in the settings', () => {
  const workflow = async ($: Parameters<TestBody>[0], surface: 'terminal' | 'desktop' = 'terminal') => {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    return ui
  }

  test('draws a key row under each API budget cap', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, apiKeys: { openai: 'sk-test-openai-SENTINEL-wxyz' } })
    await $.session.start(START)
    const ui = await workflow($)
    for (const [cap, budget] of [['apiBudgetAnthropic', 'anthropic'], ['apiBudgetOpenai', 'openai'], ['apiBudgetAgentRouter', 'agentrouter']]) {
      expect(JSON.stringify(await ui.find({ key: `set-${cap}-block` }))).toContain(`"set-key-${budget}"`)
    }
    const drawn = JSON.stringify(await ui.drawn())
    expect((await ui.find({ key: 'set-key-openai' }))?.text).toMatch(/API key.*✓ …wxyz/)
    expect((await ui.find({ key: 'set-key-anthropic' }))?.text).toMatch(/not set/)
    expect(drawn).not.toContain('SENTINEL')
    expect(await ui.find({ type: 'Text', text: /API keys to ~\/\.dforge\/api-keys\.json/ })).toBeDefined()
  })

  test('Set saves the typed key through dforge-config on stdin, never on the command line', async ($, on) => {
    const runs: string[] = []
    const w: World = { tokens: 284_000, config: {}, apiKeys: {}, runs }
    world(on, w)
    await $.session.start(START)
    const ui = await workflow($)
    await ui.press({ key: 'set-key-anthropic-edit' })
    await ui.input({ key: 'set-key-anthropic-input', text: 'sk-test-anthropic-SENTINEL-abcd\n', kind: 'submit' })
    expect(w.apiKeys).toEqual({ anthropic: 'sk-test-anthropic-SENTINEL-abcd' })
    expect(runs.some(run => run.includes('SENTINEL'))).toBe(false)
    expect(runs).toContainEqual(expect.stringMatching(/dforge-config\.mjs key-set anthropic$/))
    expect(await ui.find({ key: 'set-key-anthropic-input' })).toBeUndefined()
    expect((await ui.find({ key: 'set-key-anthropic' }))?.text).toMatch(/✓ …abcd/)
  })

  test('a refused key keeps the field open with the reason, and Cancel closes it', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, apiKeys: {} })
    await $.session.start(START)
    const ui = await workflow($)
    await ui.press({ key: 'set-key-openai-edit' })
    await ui.input({ key: 'set-key-openai-input', text: 'two words', kind: 'submit' })
    expect(await ui.find({ key: 'set-key-openai-input' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /not an API key/ })).toBeDefined()
    await ui.input({ key: 'set-key-openai-input', text: '  ', kind: 'submit' })
    expect(await ui.find({ type: 'Text', text: /paste a key, or press Cancel/ })).toBeDefined()
    await ui.press({ key: 'set-key-openai-cancel-button' })
    expect(await ui.find({ key: 'set-key-openai-input' })).toBeUndefined()
  })

  test('Remove deletes a saved key', async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, apiKeys: { agentrouter: 'sk-test-agentrouter-1234' } }
    world(on, w)
    await $.session.start(START)
    const ui = await workflow($)
    await ui.press({ key: 'set-key-agentrouter-remove' })
    expect(w.apiKeys).toEqual({})
    expect((await ui.find({ key: 'set-key-agentrouter' }))?.text).toMatch(/not set/)
    expect(await ui.find({ key: 'set-key-agentrouter-remove' })).toBeUndefined()
  })

  test('a key the environment sets is shown as such, with nothing to change', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, apiKeys: {}, env: { DFORGE_OPENAI_API_KEY: 'sk-test-env-SENTINEL' } })
    await $.session.start(START)
    const ui = await workflow($)
    expect((await ui.find({ key: 'set-key-openai' }))?.text).toMatch(/✓ from DFORGE_OPENAI_API_KEY/)
    expect(await ui.find({ key: 'set-key-openai-edit' })).toBeUndefined()
    expect(JSON.stringify(await ui.drawn())).not.toContain('SENTINEL')
  })

  test('an unreadable keys file says so and offers no Set', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await workflow($)
    expect((await ui.find({ key: 'set-key-openai' }))?.text).toMatch(/could not be read/)
    expect(await ui.find({ key: 'set-key-openai-edit' })).toBeUndefined()
  })

  test('the desktop draws the same key rows', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, apiKeys: { openai: 'sk-test-openai-wxyz' } })
    await $.session.start(START)
    const ui = await workflow($, 'desktop')
    expect((await ui.find({ key: 'set-key-openai' }))?.text).toMatch(/✓ …wxyz/)
    expect(await ui.find({ key: 'set-key-openai-edit' })).toBeDefined()
  })
})

describe('settings file', () => {
  const FAKE: Schema = {
    layout: { type: 'enum', values: ['auto', 'full', 'compact'], default: 'auto', group: 'Cockpit', label: 'Layout', title: 'Layout', description: 'd', target: 'dforge' },
    warnAt: { type: 'number', default: 80, min: 1, max: 99, group: 'Context', label: 'Warn at', title: 'Warn', description: 'd', target: 'dforge' },
    handoffTokens: { type: 'number', default: 0, min: 0, max: 2_000_000, env: 'DFORGE_BUDGET', group: 'Context', label: 'Handoff budget', title: 'Budget', description: 'd', target: 'dforge' },
    nudgeModel: { type: 'boolean', default: true, group: 'Context', label: 'Handoff note', title: 'Nudge', description: 'd', target: 'dforge' },
  }

  test('resolves the environment, then the file, then the default', () => {
    expect(resolveSettings(FAKE, { layout: 'full', warnAt: 500, handoffTokens: 300_000 }, { DFORGE_BUDGET: '400000' })).toEqual({
      layout: 'full',
      warnAt: 80,
      handoffTokens: 400_000,
      nudgeModel: true,
    })
  })

  test('ignores an environment value that does not fit', () => {
    expect(resolveSettings(FAKE, { handoffTokens: 300_000 }, { DFORGE_BUDGET: 'junk' }).handoffTokens).toBe(300_000)
  })

  test('says which values it ignored', () => {
    expect(settingProblems(FAKE, { warnAt: 500, layout: 'full' }, { DFORGE_BUDGET: 'junk' })).toEqual([
      'warnAt in ~/.dforge/config.json is not valid; ignored',
      'DFORGE_BUDGET=junk is not a valid handoffTokens; ignored',
    ])
    expect(settingProblems(FAKE, { layout: 'full' }, {})).toEqual([])
  })

  test('an invalid notifyOn sends nothing rather than the default set', () => {
    expect(resolveSettings(SCHEMA, { notifyOn: 'off' }, {}).notifyOn).toBe('none')
    expect(resolveSettings(SCHEMA, { notifyOn: 3 }, {}).notifyOn).toBe('none')
    expect(resolveSettings(SCHEMA, {}, {}).notifyOn).toBe('')
    expect(resolveSettings(SCHEMA, { notifyOn: 'ask,done' }, {}).notifyOn).toBe('ask,done')
    expect(settingProblems(SCHEMA, { notifyOn: 'off' }, {})).toEqual(['notifyOn in ~/.dforge/config.json is not valid; read as none'])
  })

  test('a list naming an unknown name keeps the names it knows', () => {
    expect(resolveSettings(SCHEMA, { sections: 'plan, typo,Context' }, {}).sections).toBe('plan,context')
    expect(resolveSettings(SCHEMA, { collapsed: 'repo usage bogus' }, {}).collapsed).toBe('repo,usage')
    expect(resolveSettings(SCHEMA, { sections: 'typo' }, {}).sections).toBe('')
    expect(resolveSettings(SCHEMA, { notifyOn: 'ask,typo' }, {}).notifyOn).toBe('ask')
    expect(settingProblems(SCHEMA, { sections: 'plan,typo', collapsed: 'nope bad repo' }, {})).toEqual([
      'sections in ~/.dforge/config.json: unknown typo ignored',
      'collapsed in ~/.dforge/config.json: unknown nope, bad ignored',
    ])
    expect(settingProblems(SCHEMA, { sections: 'typo' }, {})).toEqual(['sections in ~/.dforge/config.json is not valid; ignored'])
  })

  test('a saved value drops its default and keeps darkmem', () => {
    const darkmem = { url: 'http://d.test', repos: {} }
    expect(settingWritten(FAKE, { darkmem, warnAt: 70 }, 'warnAt', 80)).toEqual({ darkmem })
    expect(settingWritten(FAKE, { darkmem }, 'layout', 'compact')).toEqual({ darkmem, layout: 'compact' })
  })

  test('a keepDefault key is saved even at its default', () => {
    const KEEP: Schema = { on: { type: 'boolean', default: false, keepDefault: true, group: 'darkmem', label: 'On', title: 'On', description: 'd', target: 'dforge' } }
    expect(settingWritten(KEEP, { on: true }, 'on', false)).toEqual({ on: false })
  })

  test('refuses an unknown key and a value that does not fit', () => {
    expect(() => settingWritten(FAKE, {}, 'nope', true)).toThrow('unknown setting nope')
    expect(() => settingWritten(FAKE, {}, 'layout', 'tiles')).toThrow('tiles is not a valid layout')
  })

  test('every default in the real schema fits its own type', () => {
    for (const spec of Object.values(SCHEMA)) expect(isValidSetting(spec, spec.default)).toBe(true)
  })
})

describe('polling', () => {
  test('puts an edited settings file in force within one slow tick', async ($, on) => {
    const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({ sections: 'context,usage' }), mtimeMs: 1 } }
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    files[CONFIG] = { text: JSON.stringify({ sections: 'usage' }), mtimeMs: 2 }
    await clock.advance(10_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▾ Usage' })).toBeDefined()
  })

  describe('a layout saved outside the pane', () => {
    const outside = async ($: Parameters<TestBody>[0], on: On, from: string, to: string, isPaneShut: boolean) => {
      const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({ layout: from }), mtimeMs: 1 } }
      const w: World = { ...SIGNED_IN, files, isPaneShut, opened: [], closed: [], openedRows: [] }
      const clock = world(on, w)
      signedIn(on, files)
      await $.session.start(START)
      w.opened!.length = 0
      w.closed!.length = 0
      w.openedRows!.length = 0
      files[CONFIG] = { text: JSON.stringify({ layout: to }), mtimeMs: 2 }
      await clock.advance(10_000)
      return w
    }

    test('opens the pane for a minimized cockpit expanded elsewhere', async ($, on) => {
      const w = await outside($, on, 'compact', 'auto', true)
      expect(w.opened).toEqual(['dforge'])
      expect(w.openedRows).toEqual([5])
    })

    test('shuts the pane for a cockpit minimized elsewhere', async ($, on) => {
      const w = await outside($, on, 'auto', 'compact', false)
      expect(w.closed).toEqual(['dforge'])
      expect(w.opened).toEqual([])
    })

    test('asks the open pane for the rows of the new layout', async ($, on) => {
      const w = await outside($, on, 'auto', 'full', false)
      expect(w.openedRows).toEqual([undefined])
      expect(w.closed).toEqual([])
    })

    test('opens nothing for a pane the person closed', async ($, on) => {
      const w = await outside($, on, 'auto', 'full', true)
      expect(w.opened).toEqual([])
    })
  })

  test('keeps the settings in force when the file stops being a JSON object', async ($, on) => {
    const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({ sections: 'usage' }), mtimeMs: 1 } }
    const clock = world(on, { ...SIGNED_IN, files })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    files[CONFIG] = { text: '{ "sections": ', mtimeMs: 2 }
    await clock.advance(10_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▾ Usage' })).toBeDefined()
    await ui.press({ key: 'pane-settings' })
    expect(await ui.find({ type: 'Text', text: /config\.json is not a JSON object; the settings in force are kept/ })).toBeDefined()
  })

  test("puts a Claude key changed outside the pane in force", async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, settings: { autoCompactWindow: 650_000 } }
    const clock = world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: /^650k/ })).toBeDefined()
    w.settings = { autoCompactWindow: 700_000 }
    await clock.advance(10_000)
    expect(await ui.find({ type: 'Text', text: /^700k/ })).toBeDefined()
  })

  test('puts in force a settings file saved again just after the cockpit read it', async ($, on) => {
    const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({ sections: 'context,usage' }), mtimeMs: 1 } }
    const clock = world(on, { ...SIGNED_IN, files })
    let isSavingAgain = false
    on('fs.read', (_$, e) => {
      const file = files[e.path]
      if (file === undefined) throw new Error('ENOENT')
      if (e.path === CONFIG && isSavingAgain) {
        isSavingAgain = false
        files[CONFIG] = { text: JSON.stringify({ sections: 'context' }), mtimeMs: 3 }
      }
      return { value: file.text }
    })
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    files[CONFIG] = { text: JSON.stringify({ sections: 'usage' }), mtimeMs: 2 }
    isSavingAgain = true
    await clock.advance(20_000)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Button', text: '▾ Usage' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: '▾ Context' })).toBeDefined()
  })

  test("puts in force a Claude key changed again while the cockpit applied the last change", async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, settings: { autoCompactWindow: 650_000 } }
    const clock = world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    w.settings = { autoCompactWindow: 700_000 }
    // The poll's first merged read finds the change; the second is the one it applies.
    let mergedReads = 0
    w.afterSettingsRead = source => {
      if (source === undefined && ++mergedReads === 2) w.settings = { autoCompactWindow: 750_000 }
    }
    await clock.advance(20_000)
    expect(await ui.find({ type: 'Text', text: /^750k/ })).toBeDefined()
  })

  test('reads nothing while the cockpit is hidden', async ($, on) => {
    const gitRuns: string[] = []
    const clock = world(on, { ...SIGNED_IN, gitRuns, isPaneShut: true })
    signedIn(on)
    await $.session.start(START)
    await clock.advance(20_000)
    expect(gitRuns.filter(run => run.includes('status --porcelain=v2'))).toEqual([])
  })

  test('refreshes the git state every ten seconds while the pane is up', async ($, on) => {
    const gitRuns: string[] = []
    const clock = world(on, { ...SIGNED_IN, gitRuns })
    signedIn(on)
    await $.session.start(START)
    await clock.advance(8_000)
    expect(gitRuns.filter(run => run.includes('status --porcelain=v2'))).toEqual([])
    await clock.advance(2_000)
    expect(gitRuns.filter(run => run.includes('status --porcelain=v2'))).toHaveLength(1)
  })
})

describe('settings rows', () => {
  const ROWS: Schema = {
    layout: { type: 'enum', values: ['auto', 'full', 'compact'], default: 'auto', group: 'Cockpit', label: 'Layout', title: 'Layout', description: 'd', target: 'dforge' },
    warnAt: { type: 'number', default: 80, min: 1, max: 99, step: 5, unit: '%', group: 'Context', label: 'Warn at', title: 'Warn', description: 'd', target: 'dforge' },
    budget: { type: 'number', default: 0, min: 0, max: 2_000_000, step: 50_000, unit: 'k', zero: 'auto', env: 'DFORGE_BUDGET', group: 'Context', label: 'Handoff budget', title: 'Budget', description: 'd', target: 'dforge' },
    note: { type: 'boolean', default: true, group: 'Context', label: 'Handoff note', title: 'Note', description: 'd', target: 'dforge' },
    compactAt: { type: 'number', default: 0, min: 0, floor: 100_000, max: 1_000_000, step: 50_000, unit: 'k', zero: 'unset', group: 'Context', label: 'Auto-compact at', title: 'Compact', description: 'd', target: 'claude' },
    wait: { type: 'number', default: 30, min: 5, max: 240, step: 5, unit: 's', group: 'Finish', label: 'Menu waits', title: 'Wait', description: 'd', target: 'dforge' },
  }
  const spec = (key: string) => ROWS[key] as SettingSpec

  test('the tabs are the groups in schema order', () => {
    expect(tabsOf(ROWS)).toEqual(['Cockpit', 'Context', 'Finish'])
    expect(tabsOf(SCHEMA)).toEqual(['Cockpit', 'Minimized', 'Context', 'Workflow', 'Process', 'Finish', 'Notifications', 'darkmem'])
  })

  test('a value reads through its unit and zero word', () => {
    expect(shownValue(spec('warnAt'), 70)).toBe('70%')
    expect(shownValue(spec('budget'), 0)).toBe('auto')
    expect(shownValue(spec('budget'), 465_000)).toBe('465k')
    expect(shownValue(spec('wait'), 45)).toBe('45s')
    expect(shownValue(spec('note'), false)).toBe('off')
    expect(shownValue(spec('layout'), 'full')).toBe('full')
  })

  test('a typed number is whole, in range, and may end in k', () => {
    expect(typedNumber(spec('warnAt'), ' 65 ')).toBe(65)
    expect(typedNumber(spec('warnAt'), '500')).toBeUndefined()
    expect(typedNumber(spec('warnAt'), '6.5')).toBeUndefined()
    expect(typedNumber(spec('warnAt'), 'many')).toBeUndefined()
    expect(typedNumber(spec('budget'), '465k')).toBe(465_000)
    expect(typedNumber(spec('budget'), '0.5K')).toBe(500)
    expect(typedNumber(spec('budget'), '1.001k')).toBe(1_001)
    expect(typedNumber(spec('budget'), '1.0005k')).toBeUndefined()
    expect(typedNumber(spec('compactAt'), '0')).toBe(0)
    expect(typedNumber(spec('compactAt'), '50000')).toBeUndefined()
    expect(typedNumber(spec('compactAt'), '100k')).toBe(100_000)
    expect(rangeText(spec('warnAt'))).toBe('Enter a whole number from 1 to 99')
    expect(rangeText(spec('compactAt'))).toBe('Enter 0 or a whole number from 100,000 to 1,000,000')
  })

  test('a step moves to the next multiple, stays in range, and jumps a floor', () => {
    expect(steppedSetting(spec('warnAt'), 80, 1)).toBe(85)
    expect(steppedSetting(spec('warnAt'), 97, 1)).toBe(99)
    expect(steppedSetting(spec('warnAt'), 99, -1)).toBe(95)
    expect(steppedSetting(spec('warnAt'), 1, -1)).toBe(1)
    expect(steppedSetting(spec('warnAt'), 1, 1)).toBe(5)
    expect(steppedSetting(spec('compactAt'), 0, 1)).toBe(100_000)
    expect(steppedSetting(spec('compactAt'), 0, -1)).toBe(0)
    expect(steppedSetting(spec('compactAt'), 100_000, -1)).toBe(0)
    expect(steppedSetting(spec('compactAt'), 100_000, 1)).toBe(150_000)
    expect(steppedSetting(spec('compactAt'), 1_000_000, 1)).toBe(1_000_000)
  })

  test('a row carries what the view draws', () => {
    expect(rowOf('warnAt', spec('warnAt'), 70)).toEqual({
      key: 'warnAt',
      group: 'Context',
      label: 'Warn at',
      description: 'd',
      kind: 'stepper',
      value: 70,
      shown: '70%',
      shownDefault: '80%',
      values: [],
      isChanged: true,
      lockedBy: null,
    })
    expect(rowOf('layout', spec('layout'), 'auto')).toMatchObject({ kind: 'choices', values: ['auto', 'full', 'compact'], isChanged: false })
    expect(rowOf('budget', spec('budget'), 465_000, 'set by DFORGE_BUDGET')).toMatchObject({ shown: '465k', isChanged: false, lockedBy: 'set by DFORGE_BUDGET' })
    expect(rowsOf(ROWS, { warnAt: 70 }, 'Context', { budget: 'set by DFORGE_BUDGET' }).map(row => [row.key, row.isChanged, row.lockedBy])).toEqual([
      ['warnAt', true, null],
      ['budget', false, 'set by DFORGE_BUDGET'],
      ['note', false, null],
      ['compactAt', false, null],
    ])
  })

  test('says which keys something outside the file forces', () => {
    expect(envLocks(ROWS, { DFORGE_BUDGET: '400000' })).toEqual({ budget: 'set by DFORGE_BUDGET' })
    expect(envLocks(ROWS, { DFORGE_BUDGET: 'junk' })).toEqual({})
    expect(envLocks(ROWS, {})).toEqual({})
    expect(claudeLocks(ROWS, { compactAt: 500_000 }, { compactAt: 650_000 })).toEqual({ compactAt: 'set by a project or managed settings file' })
    expect(claudeLocks(ROWS, { compactAt: 650_000 }, { compactAt: 650_000 })).toEqual({})
    expect(claudeLocks(ROWS, {}, {})).toEqual({})
    expect(claudeLocks(ROWS, { compactAt: 50_000 }, { compactAt: 650_000 })).toEqual({ compactAt: '50000 from a project or managed file, not valid' })
  })

  test('a Claude key resolves from the Claude settings and never enters the dforge file', () => {
    expect(resolveSettings(ROWS, { compactAt: 300_000 }, {}, { compactAt: 650_000 }).compactAt).toBe(650_000)
    expect(resolveSettings(ROWS, { compactAt: 300_000 }, {}, { compactAt: 50_000 }).compactAt).toBe(0)
    expect(resolveSettings(ROWS, { compactAt: 300_000 }, {}).compactAt).toBe(0)
    expect(settingProblems(ROWS, { compactAt: 'x' }, {})).toEqual([])
    expect(() => settingWritten(ROWS, {}, 'compactAt', 650_000)).toThrow("compactAt is stored in Claude's settings file")
    expect(isValidSetting(spec('compactAt'), 0)).toBe(true)
    expect(isValidSetting(spec('compactAt'), 99_999)).toBe(false)
    expect(isValidSetting(spec('wait'), 5.5)).toBe(false)
  })
})

describe('settings held outside the file', () => {
  const NOTE = 'dforge settings changed'

  test('a value the environment forces shows locked, and a group reset leaves it alone', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: { nudgeModel: false, handoffTokens: 300_000 }, written, env: { DFORGE_BUDGET: '465000' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: 'set by DFORGE_BUDGET' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^465k/ })).toBeDefined()
    expect(await ui.find({ key: 'set-handoffTokens-more' })).toBeUndefined()
    expect(await ui.find({ key: 'set-nudgeModel-toggle' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '1 changed' })).toBeDefined()
    await ui.press({ key: 'settings-reset' })
    await ui.press({ key: 'settings-reset-confirm' })
    expect(JSON.parse(written[CONFIG] ?? '{}')).toEqual({ handoffTokens: 300_000 })
  })

  test('the pre-2.0 variable locks nothing', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, env: { DR_SUPERPOWERS_BUDGET: '465000' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: /set by DR_/ })).toBeUndefined()
  })

  test('a Claude key is saved through dforge-config, never into the dforge file', async ($, on) => {
    const written: Record<string, string> = {}
    const runs: string[] = []
    world(on, { tokens: 284_000, config: {}, written, runs, settings: { autoCompactWindow: 650_000 } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: /^650k/ })).toBeDefined()
    await ui.press({ key: 'set-autoCompactWindow-more' })
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatch(/^node .*\/scripts\/lib\/dforge-config\.mjs set autoCompactWindow 700000$/)
    // The row shows what was saved, and the next step starts from it.
    expect(await ui.find({ type: 'Text', text: /^700k/ })).toBeDefined()
    await ui.press({ key: 'set-autoCompactWindow-more' })
    expect(runs[1]).toMatch(/ set autoCompactWindow 750000$/)
    await ui.press({ key: 'set-autoCompactWindow-reset' })
    expect(runs[2]).toMatch(/ set autoCompactWindow 0$/)
    expect(await ui.find({ type: 'Text', text: /^unset/ })).toBeDefined()
    await ui.press({ key: 'set-autoCompactEnabled-toggle' })
    expect(runs[3]).toMatch(/ set autoCompactEnabled false$/)
    expect(written[CONFIG]).toBeUndefined()
  })

  test('says why a Claude key was not saved', async ($, on) => {
    const toasts: string[] = []
    world(on, { tokens: 284_000, config: {}, toasts, isDforgeConfigRefusing: true })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-more' })
    expect(toasts).toContain('dforge: autoCompactWindow not saved: /home/me/.claude/settings.json is not valid JSON; fix or remove it')
  })

  test('a Claude key a project or managed file overrides shows locked', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, settings: { autoCompactWindow: 500_000 }, userSettings: { autoCompactWindow: 650_000 } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: 'set by a project or managed settings file' })).toBeDefined()
    expect(await ui.find({ key: 'set-autoCompactWindow-more' })).toBeUndefined()
  })

  test('a Claude key a project or managed file sets to an invalid value names that value', async ($, on) => {
    world(on, { tokens: 284_000, config: {}, settings: { autoCompactWindow: 50_000 }, userSettings: { autoCompactWindow: 650_000 } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ type: 'Text', text: '50000 from a project or managed file, not valid' })).toBeDefined()
    expect(await ui.find({ key: 'set-autoCompactWindow-more' })).toBeUndefined()
  })

  test('a Claude key stays locked after a save while a project file forces another value', async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, settings: { autoCompactWindow: 650_000 }, userSettings: { autoCompactWindow: 650_000 } }
    world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect(await ui.find({ key: 'set-autoCompactWindow-more' })).toBeDefined()
    await ui.press({ key: 'set-autoCompactWindow-more' })
    expect(await ui.find({ type: 'Text', text: /^700k/ })).toBeDefined()
    // The engine now reports the user file as saved; the project file still wins the merged read.
    w.userSettings = { autoCompactWindow: 700_000 }
    await ui.press({ key: 'set-autoCompactEnabled-toggle' })
    expect(await ui.find({ type: 'Text', text: 'set by a project or managed settings file' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^650k/ })).toBeDefined()
    expect(await ui.find({ key: 'set-autoCompactWindow-more' })).toBeUndefined()
  })

  test('a hand edit after a save of a Claude key shows once the engine has the save', async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, settings: { autoCompactWindow: 650_000 }, userSettings: { autoCompactWindow: 650_000 } }
    const clock = world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-more' })
    w.userSettings = w.settings = { autoCompactWindow: 700_000 }
    await clock.advance(10_000)
    w.userSettings = w.settings = { autoCompactWindow: 800_000 }
    await clock.advance(10_000)
    expect(await ui.find({ type: 'Text', text: /^800k/ })).toBeDefined()
  })

  test('a reset Claude key shows a project file that sets the same key once the engine sees the removal', async ($, on) => {
    const w: World = { tokens: 284_000, config: {}, settings: { autoCompactWindow: 650_000 }, userSettings: { autoCompactWindow: 650_000 } }
    world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-reset' })
    // dforge-config removed the key from the user file; the project file still sets it.
    w.userSettings = {}
    await ui.press({ key: 'set-autoCompactEnabled-toggle' })
    expect(await ui.find({ type: 'Text', text: 'set by a project or managed settings file' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^650k/ })).toBeDefined()
  })

  test('a changed skill setting is told to the model once, when the settings close', async ($, on) => {
    const notes: string[] = []
    world(on, { tokens: 50_000, config: {}, notes, written: {} })
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    await ui.press({ key: 'set-worktree-always' })
    await ui.press({ key: 'set-worktree-never' })
    await ui.press({ key: 'set-codexReview-toggle' })
    await ui.press({ key: 'set-agyReview-toggle' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: worktree=never. Each replaces the matching question or default in the skills.',
    ])
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toHaveLength(1)
  })

  test('leaving the settings through /dforge:cockpit tells the model too', async ($, on) => {
    const notes: string[] = []
    world(on, { tokens: 50_000, config: {}, notes, written: {} })
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    await ui.press({ key: 'set-worktree-always' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    await $.command.run({ ...COCKPIT, args: '' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: worktree=always. Each replaces the matching question or default in the skills.',
    ])
  })

  test('a note the session refuses is sent at the next close', async ($, on) => {
    const notes: string[] = []
    const w: World = { tokens: 50_000, config: {}, notes, written: {}, isAppendFailing: true }
    world(on, w)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    await ui.press({ key: 'set-worktree-always' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    w.isAppendFailing = false
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: worktree=always. Each replaces the matching question or default in the skills.',
    ])
  })

  test('outside a dforge session the note waits for one', async ($, on) => {
    const notes: string[] = []
    world(on, { tokens: 50_000, config: { autoRun: 'ask' }, notes, written: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Process' })
    await ui.press({ key: 'set-designApproval-whole' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: designApproval=whole. Each replaces the matching question or default in the skills.',
    ])
  })

  test('a dforge subagent spawn sends the waiting note once', async ($, on) => {
    const notes: string[] = []
    world(on, { tokens: 50_000, config: { autoRun: 'ask' }, notes, written: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Process' })
    await ui.press({ key: 'set-designApproval-whole' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    const spawn = (n: number) =>
      $.agent.spawn({ tool_use_id: `toolu_${n}`, prompt: 'Implement', description: `Task ${n}`, subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    await spawn(1)
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: designApproval=whole. Each replaces the matching question or default in the skills.',
    ])
    await spawn(2)
    expect(notes.filter(note => note.startsWith(NOTE))).toHaveLength(1)
  })

  test('closing the pane sends the note once', async ($, on) => {
    const notes: string[] = []
    const closed: string[] = []
    // The kit cannot raise the person's close, so the mod's own Minimize closes
    // the pane. Settings-back sends the note too, so the append is refused there
    // to keep the note waiting for the close.
    const w: World = { tokens: 50_000, config: {}, notes, closed, written: {}, isAppendFailing: true }
    world(on, w)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    await ui.press({ key: 'set-worktree-always' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    w.isAppendFailing = false
    await ui.press({ key: 'pane-minimize' })
    expect(closed).toEqual(['dforge'])
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: worktree=always. Each replaces the matching question or default in the skills.',
    ])
    await ui.unmount()
    // Nothing is left waiting: the next point that sends the note sends none.
    await $.agent.spawn({ tool_use_id: 'toolu_1', prompt: 'Implement', description: 'Task 1', subagentType: 'dforge:impl-sonnet-low', provider: { plugin: 'dforge', tier: 'user' }, parentModel: 'claude-opus-5-5', background: false, fork: false })
    expect(notes.filter(note => note.startsWith(NOTE))).toHaveLength(1)
  })

  test('a dforge skill started as a slash command marks the session and sends the waiting note', async ($, on) => {
    const notes: string[] = []
    world(on, { tokens: 50_000, config: { autoRun: 'ask' }, notes, written: {} })
    on('skill.prompt', ($, e) => ({ text: e.text }))
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Process' })
    await ui.press({ key: 'set-designApproval-whole' })
    await ui.press({ key: 'settings-back' })
    expect(await $.skill.prompt({ skill: 'commit', text: 'Commit.' })).toEqual({ text: 'Commit.' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([])
    expect(await $.skill.prompt({ skill: 'dforge:brainstorming', text: 'Brainstorm.' })).toEqual({ text: 'Brainstorm.' })
    expect(notes.filter(note => note.startsWith(NOTE))).toEqual([
      'dforge settings changed: designApproval=whole. Each replaces the matching question or default in the skills.',
    ])
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Workflow' })
    await ui.press({ key: 'set-worktree-never' })
    await ui.press({ key: 'settings-back' })
    expect(notes.filter(note => note.startsWith(NOTE))).toHaveLength(2)
  })
})

describe('update frequency', () => {
  const ENDED = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const
  const SHELL = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: 'Running in the background' })
  const ledgerAt = '/home/me/code/shop/.dforge/sdd/p/progress.md'
  const LEDGER_TEXT = '# SDD ledger — plan: docs/superpowers/plans/p.md\nTask 1: implementer dforge:impl-sonnet-low (assigned; base abc1234)\n'
  const ledgerFiles = (): NonNullable<World['files']> => ({
    [ledgerAt]: { text: LEDGER_TEXT, mtimeMs: 2_000_000 },
    '/home/me/code/shop/docs/plans/p.md': { text: '# Plan\n\n### Task 1: Read the budget\n\n### Task 2: Draw the strip\n' },
  })
  const redraws = (on: On) => {
    const seen = { count: 0 }
    on('ui.invalidate', () => {
      seen.count++
      return { value: undefined } as never
    })
    return seen
  }

  test('applies a setting saved outside while the pane is closed', async ($, on) => {
    const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({ guardAttribution: true }), mtimeMs: 1 } }
    const clock = world(on, { ...SIGNED_IN, files, isPaneShut: true })
    signedIn(on, files)
    await $.session.start(START)
    const trailer = ['Claude', 'Session: https://claude.ai/code/s_1'].join('-')
    const commit = { tool: 'Bash', command: `git ${'commit'} -m "x" -m "${trailer}"` } as const
    expect((await $.tool.call(commit)).deny ?? '').toMatch(/AI attribution/)
    files[CONFIG] = { text: JSON.stringify({ guardAttribution: false }), mtimeMs: 2 }
    await clock.advance(10_000)
    expect((await $.tool.call(commit)).deny).toBeUndefined()
  })

  test('reads a ledger a script wrote at the end of the Bash call, whatever the script is called', async ($, on) => {
    const files: NonNullable<World['files']> = { ...ledgerFiles(), [CONFIG]: { text: JSON.stringify({ notifyOn: 'task' }) } }
    const fetches: World['fetches'] = []
    world(on, { ...SIGNED_IN, files, fetches, isPaneShut: true })
    signedIn(on, files)
    mock.store(on, { notifyUrl: WEBHOOK })
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.session.start(START)
    files[ledgerAt] = { text: `${LEDGER_TEXT}\nTask 1: complete (commits a..b, review clean) — done: x`, mtimeMs: 2_100_000 }
    await $.tool.call({ tool: 'Bash', command: 'bash /home/me/.claude/plugins/cache/darkraise/dforge/4.17.1/scripts/task-close docs/dforge/plans/p.md 1' })
    expect(fetches.map(one => (one.body.embeds as Record<string, unknown>[])[0]?.title)).toEqual(['✅ Task 1 complete, review clean'])
  })

  test('keeps the clocks of a pane left idle moving at a slow pace', async ($, on) => {
    const clock = world(on, { ...SIGNED_IN })
    signedIn(on)
    const seen = redraws(on)
    await $.session.start(START)
    await clock.advance(120_000)
    expect(seen.count).toBeGreaterThanOrEqual(2)
    expect(seen.count).toBeLessThanOrEqual(8)
  })

  test('ticks every second while a shell started within the hour runs, and slows once it is older', { timeoutMs: 30_000 }, async ($, on) => {
    const w: World = { ...SIGNED_IN, tools: { Bash: SHELL } }
    const clock = world(on, w)
    signedIn(on)
    const seen = redraws(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true } as never)
    seen.count = 0
    await clock.advance(10_000)
    expect(seen.count).toBeGreaterThanOrEqual(9)
    await clock.advance(3_600_000)
    seen.count = 0
    await clock.advance(60_000)
    expect(seen.count).toBeGreaterThanOrEqual(1)
    expect(seen.count).toBeLessThanOrEqual(5)
  })

  test('ticks no second while the pane is closed and the band off, and again once it opens', async ($, on) => {
    const w: World = { ...SIGNED_IN, isPaneShut: true }
    const clock = world(on, w)
    signedIn(on)
    const seen = redraws(on)
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    seen.count = 0
    await clock.advance(10_000)
    expect(seen.count).toBe(0)
    w.isPaneShut = false
    await clock.advance(2_000)
    seen.count = 0
    await clock.advance(10_000)
    expect(seen.count).toBeGreaterThanOrEqual(9)
  })

  describe('a command that changes what the cockpit shows', () => {
    const run = ($: Parameters<TestBody>[0], command: string, args: string) => $.command.run({ ...COCKPIT, command, args })

    test('shows the model and effort of /model and /effort at once', async ($, on) => {
      let model = 'claude-opus-5-5'
      const w: World = {
        ...SIGNED_IN,
        onCommand: (command, args) => {
          if (command === 'model') model = args
          if (command === 'effort') w.settings = { effortLevel: 'xhigh', modelSettings: { [model]: { effortLevel: args } } }
        },
      }
      world(on, w)
      signedIn(on, {}, undefined, undefined, undefined, () => model)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /Opus 5\.5 · xhigh effort/ })).toBeDefined()
      await run($, 'model', 'claude-sonnet-5-5')
      expect(await ui.find({ type: 'Text', text: /Sonnet 5\.5 · xhigh effort/ })).toBeDefined()
      await run($, 'effort', 'low')
      expect(await ui.find({ type: 'Text', text: /Sonnet 5\.5 · low effort/ })).toBeDefined()
    })

    test('reads the Remote Control setting again after /config', async ($, on) => {
      const w: World = { ...SIGNED_IN, remoteControl: 'false', onCommand: command => command === 'config' && (w.remoteControl = 'true') }
      world(on, w)
      signedIn(on)
      await $.session.start(START)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /not connected/ })).toBeDefined()
      await run($, 'config', '')
      expect(await ui.find({ type: 'Text', text: /no device yet/ })).toBeDefined()
    })
  })

  test('refreshes the cost when a subagent ends', async ($, on) => {
    const w: World = { ...SIGNED_IN, usd: 1.5 }
    world(on, w)
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /\$1\.50/ })).toBeDefined()
    w.usd = 3
    await $.turn.complete({ ...ENDED, agentId: 'agent-1' })
    expect(await ui.find({ type: 'Text', text: /\$3\.00/ })).toBeDefined()
  })

  test('takes the context and cost a measurement carries', async ($, on) => {
    world(on, { ...SIGNED_IN })
    signedIn(on)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.session.measure({ ...MEASURE, context: { tokens: 300_000, window: 650_000 }, cost: { usd: 2.5 } })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /\$2\.50/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /300k of 650k/ })).toBeDefined()
  })

  describe('git state', () => {
    const statuses = (gitRuns: string[]) => gitRuns.filter(run => run.includes('status')).length

    test('is read after a Bash, Edit or Write call, at most once in two seconds', async ($, on) => {
      const gitRuns: string[] = []
      const clock = world(on, { ...SIGNED_IN, gitRuns })
      signedIn(on)
      await $.session.start(START)
      gitRuns.length = 0
      await $.tool.call({ tool: 'Bash', command: 'git status' })
      await $.tool.call({ tool: 'Edit', file_path: '/home/me/code/shop/a.ts' } as never)
      expect(statuses(gitRuns)).toBe(1)
      await clock.advance(2_000)
      gitRuns.length = 0
      await $.tool.call({ tool: 'Write', file_path: '/home/me/code/shop/b.ts' } as never)
      expect(statuses(gitRuns)).toBe(1)
      gitRuns.length = 0
      await clock.advance(2_000)
      await $.tool.call({ tool: 'Read', file_path: '/home/me/code/shop/b.ts' } as never)
      expect(statuses(gitRuns)).toBe(0)
    })

    test("does not hold a call's result while git status runs, and shows it once it lands", async ($, on) => {
      const gitRuns: string[] = []
      const w: World = { ...SIGNED_IN, gitRuns }
      const clock = world(on, w)
      signedIn(on)
      await $.session.start(START)
      let release: () => void = () => {}
      w.gitGate = new Promise<void>(resolve => {
        release = resolve
      })
      let isReturned = false
      const call = $.tool.call({ tool: 'Bash', command: 'ls' }).then(() => {
        isReturned = true
      })
      for (let i = 0; i < 10; i++) await clock.advance(1)
      expect(statuses(gitRuns)).toBe(1)
      expect(isReturned).toBe(true)
      release()
      await call
      await clock.advance(1)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /feat\/pane/ })).toBeDefined()
    })

    test('keeps the newer reading when an older status lands after it', async ($, on) => {
      const w: World = { ...SIGNED_IN }
      const clock = world(on, w)
      signedIn(on)
      await $.session.start(START)
      let release: () => void = () => {}
      w.gitGates = [
        new Promise<void>(resolve => {
          release = resolve
        }),
        Promise.resolve(),
      ]
      w.porcelain = PORCELAIN.replace('feat/pane', 'feat/old')
      await $.tool.call({ tool: 'Edit', file_path: '/home/me/code/shop/a.ts' } as never)
      await clock.advance(2_000)
      w.porcelain = PORCELAIN.replace('feat/pane', 'feat/new')
      await $.tool.call({ tool: 'Edit', file_path: '/home/me/code/shop/a.ts' } as never)
      await clock.advance(1)
      release()
      await clock.advance(1)
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect(await ui.find({ type: 'Text', text: /feat\/new/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /feat\/old/ })).toBeUndefined()
    })

    test('is not read after a call while no pane or band is drawn', async ($, on) => {
      const gitRuns: string[] = []
      world(on, { ...SIGNED_IN, gitRuns, isPaneShut: true })
      signedIn(on)
      await $.session.start(START)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(statuses(gitRuns)).toBe(0)
    })

    test("is still read on the poll's fifth tick after a measurement landed between two", async ($, on) => {
      const gitRuns: string[] = []
      const clock = world(on, { ...SIGNED_IN, gitRuns })
      signedIn(on)
      await $.session.start(START)
      await clock.advance(8_000)
      await $.session.measure(MEASURE)
      gitRuns.length = 0
      await clock.advance(2_000)
      expect(statuses(gitRuns)).toBe(1)
    })
  })

  test('writes the Now row idle before the turn-end reads', async ($, on) => {
    const writes: string[] = []
    world(on, { ...SIGNED_IN })
    signedIn(on)
    on('state.set', { plugin: 'dforge' } as never, ((_$: unknown, e: { key: string }, next: (e: unknown) => unknown) => {
      writes.push(e.key)
      return next(e)
    }) as never)
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't' })
    writes.length = 0
    await $.turn.complete(ENDED)
    expect(writes.indexOf('activity')).toBeGreaterThanOrEqual(0)
    expect(writes.indexOf('turnTokens')).toBeGreaterThan(writes.indexOf('activity'))
  })

  describe('the idle poll', () => {
    test('reads the settings every tenth second while no turn runs, and faster during one', async ($, on) => {
      let reads = 0
      const clock = world(on, { ...SIGNED_IN, afterSettingsRead: () => void reads++ })
      signedIn(on)
      await $.session.start(START)
      reads = 0
      await clock.advance(30_000)
      const idle = reads
      expect(idle).toBeGreaterThan(0)
      expect(idle).toBeLessThanOrEqual(12)
      await $.turn.start({ text: 'go', turnId: 't1' })
      reads = 0
      await clock.advance(30_000)
      expect(reads).toBeGreaterThan(idle * 2)
    })

    test('reads finish.json again only when it changed', async ($, on) => {
      const reads: string[] = []
      const finishAt = '/home/me/code/shop/.dforge/sdd/p/finish.json'
      const files: NonNullable<World['files']> = { ...ledgerFiles(), [finishAt]: { text: '{"action":"merge","base":"main","chosenAt":900}', mtimeMs: 5 } }
      world(on, { ...SIGNED_IN, files })
      signedIn(on, files, reads)
      await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
      await $.session.start(START)
      reads.length = 0
      for (let i = 0; i < 4; i++) await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(reads.filter(path => path === finishAt)).toHaveLength(0)
      files[finishAt] = { text: '{"action":"keep","base":"main","chosenAt":900}', mtimeMs: 6 }
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(reads.filter(path => path === finishAt)).toHaveLength(1)
    })
  })

  describe("a tool call's own reads", () => {
    test('reads the options once before a main-loop call and once after it', async ($, on) => {
      const clock = world(on, { ...SIGNED_IN })
      signedIn(on)
      let optionReads = 0
      on('state.get', { plugin: 'dforge' } as never, ((_$: unknown, e: { key: string }, next: (e: unknown) => unknown) => {
        if (e.key === 'settings') optionReads++
        return next(e)
      }) as never)
      await $.session.start(START)
      await clock.advance(2_000)
      optionReads = 0
      await $.tool.call({ tool: 'Edit', file_path: '/home/me/code/shop/a.ts' } as never)
      expect(optionReads).toBe(2)
    })

    test('reads the session directory only for a command that can change it', async ($, on) => {
      let cwdReads = 0
      world(on, { ...SIGNED_IN })
      signedIn(on, {}, undefined, undefined, () => (cwdReads++, '/home/me/code/shop/web'))
      await $.session.start(START)
      cwdReads = 0
      await $.tool.call({ tool: 'Bash', command: 'ls -la' })
      expect(cwdReads).toBe(0)
      await $.tool.call({ tool: 'Bash', command: 'cd ../api && ls' })
      expect(cwdReads).toBeGreaterThan(0)
    })

    test('reads the auto run file after a Bash call only', async ($, on) => {
      const reads: string[] = []
      world(on, { ...SIGNED_IN })
      signedIn(on, {}, reads)
      await $.session.start(START)
      reads.length = 0
      await $.tool.call({ tool: 'Read', file_path: '/home/me/code/shop/a.ts' } as never)
      expect(reads.filter(path => path.endsWith('auto-run.json'))).toHaveLength(0)
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      expect(reads.filter(path => path.endsWith('auto-run.json'))).toHaveLength(1)
    })
  })
})

describe('session state file', () => {
  const STATE_FILE = '/home/me/.claude/dforge/sessions/state/sess-1.json'
  const stateOf = (written: Record<string, string>) => JSON.parse(written[STATE_FILE] ?? 'null')
  const bg = (id: string) => ({ Bash: () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id }, text: 'Running in the background' }) })

  test('is written at session start, prompt submit and turn end with the window', async ($, on) => {
    const written: Record<string, string> = {}
    const clock = world(on, { ...SIGNED_IN, written, window: 650_000 })
    signedIn(on, {})
    await $.session.start(START)
    const first = stateOf(written)
    expect(first).toMatchObject({ session: 'sess-1', window: 650_000, partial: false, launches: [] })
    expect(typeof first.model).toBe('string')
    await clock.advance(5_000)
    await $.prompt.submit({ text: 'go on', wait: false } as never)
    const submitted = stateOf(written).updated
    expect(submitted).toBeGreaterThan(first.updated)
    await clock.advance(5_000)
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
    expect(stateOf(written).updated).toBeGreaterThan(submitted)
  })

  test('lists running launches with their roles and drops an ended one', async ($, on) => {
    const written: Record<string, string> = {}
    const w: World = { ...SIGNED_IN, written, tools: bg('b7k2') }
    world(on, w)
    signedIn(on, {})
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server ghp_0123456789abcdefghijklmnopqrstuvwxyzAB', run_in_background: true } as never)
    w.tools = bg('t1')
    await $.tool.call({ tool: 'Bash', command: 'sleep 1200', run_in_background: true } as never)
    const launches = stateOf(written).launches
    expect(launches.map((l: Record<string, unknown>) => [l.id, l.kind, l.command, l.service, l.timer])).toEqual([
      ['b7k2', 'shell', 'npm run dev', true, false],
      ['t1', 'shell', 'sleep 1200', false, true],
    ])
    // The description as the Shells card names it: redacted.
    expect(launches[0].what).toBe('Dev server [token]')
    await $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text: '<task-notification>\n<task-id>b7k2</task-id>\n<status>completed</status>\n</task-notification>' }] }, door: 'queue', origin: { kind: 'task-notification' }, uuid: 'n1' } as never)
    expect(stateOf(written).launches.map((l: Record<string, unknown>) => l.id)).toEqual(['t1'])
  })

  test("keeps a background shell's command redacted", async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { ...SIGNED_IN, written, tools: bg('b7k2') })
    signedIn(on, {})
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'curl -H "Authorization: Bearer abcdefghijkl" https://x', run_in_background: true } as never)
    expect(stateOf(written).launches[0].command).toBe('curl -H "Authorization: Bearer [token]" https://x')
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /Bearer \[token\]/ })).toBeDefined()
    expect(JSON.stringify(await ui.drawn())).not.toContain('abcdefghijkl')
  })

  test('marks the launches partial once a Monitor starts', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { ...SIGNED_IN, written })
    signedIn(on, {})
    await $.session.start(START)
    await $.tool.call({ tool: 'Monitor', command: 'tail -f x.log' } as never)
    expect(stateOf(written).partial).toBe(true)
  })
})

describe('fast mode scope', () => {
  const cases = fastModeCases
  const said = ($: Parameters<TestBody>[0], text: string, n: number) =>
    $.session.append({ message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text }] }, door: 'response', origin: { kind: 'model' }, uuid: `fm-${n}` } as never)
  const spawn = (id: string) => ({ tool_use_id: id, prompt: 'Look', description: 'Look around', subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: false, fork: false }) as never
  for (const c of cases)
    test(`the seat check follows fast mode: ${c.name}`, async ($, on) => {
      world(on, { tokens: 10_000 })
      await $.session.start(START)
      await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
      let n = 0
      for (const text of c.before) await said($, text, n++)
      if (c.after !== null) {
        await $.prompt.submit({ text: 'the next request', wait: false } as never)
        for (const text of c.after) await said($, text, n++)
      }
      const denial = (await $.agent.spawn(spawn('toolu_fm'))).deny
      if (c.on) expect(denial).toBeUndefined()
      else expect(denial).toMatch(/^dforge: name a seat/)
    })

  test('no handoff note while fast mode is on', async ($, on) => {
    const notes: string[] = []
    const w: World = { tokens: 440_000, notes }
    world(on, w)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    await said($, 'Process: fast — a one-line fix', 1)
    w.tokens = 470_000
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([])
  })

  test('fast mode empties the handoff mark a note set', async ($, on) => {
    const MARK = '/home/me/.claude/dforge/sessions/turns/sess-1.handoff'
    const written: Record<string, string> = {}
    world(on, { tokens: 470_000, written, env: { HOME: '/home/me' } })
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:brainstorming' })
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(written[MARK]).toBe('due')
    await said($, 'Process: fast — a one-line fix', 1)
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(written[MARK]).toBe('')
  })

  test('relaxed mode keeps the final-phase exemption once every task is complete', async ($, on) => {
    const notes: string[] = []
    const files: World['files'] = {
      ...configured({ handoffMode: 'relaxed' }),
      '/home/me/code/shop/.dforge/sdd/p/progress.md': { text: '# SDD ledger — plan: docs/plans/p.md\nTask 1: complete (commits a..b, review clean) — done: x', mtimeMs: 2_000_000 },
      '/home/me/code/shop/docs/plans/p.md': { text: '# Plan\n\n### Task 1: Only\n' },
    }
    world(on, { ...SIGNED_IN, tokens: 600_000, notes, files })
    signedIn(on, files)
    // The session start reads the settings and the ledger; the Skill call makes it a plan session.
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(notes.filter(text => /— handoff\./.test(text))).toEqual([])
  })
})

describe('display and saved-state honesty', () => {
  test('paneGlyphs=ascii draws only ASCII, and the head counts setting problems', async ($, on) => {
    world(on, { tokens: 284_000, config: { paneGlyphs: 'ascii', layout: 'tiles' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(JSON.stringify(await ui.drawn())).not.toMatch(/[▰▱●▸]/)
    expect(await ui.find({ type: 'Text', text: /1 setting problem/ })).toBeDefined()
  })

  test('paneGlyphs=ascii wraps a row too long for the pane rather than cut it with an ellipsis', async ($, on) => {
    const dir = `/tmp/claude-0/${'-root-repositories-darkraise-ai-plugins'.repeat(6)}/config`
    world(on, { ...SIGNED_IN, env: { HOME: '/home/me', CLAUDE_CONFIG_DIR: dir }, config: { paneGlyphs: 'ascii' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain(`"config ","${dir}"`)
    expect(drawn.match(/[^\x00-\x7f]/gu) ?? []).toEqual([])
    expect(drawn.match(/"wrap":"(?!wrap")[a-z-]+"/g) ?? []).toEqual([])
  })

  test('a Claude-key save the engine drops is cleared and toasted', async ($, on) => {
    const toasts: string[] = []
    const clock = world(on, { tokens: 284_000, config: {}, toasts, runs: [], settings: { autoCompactWindow: 650_000 } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-more' })
    await clock.advance(10_000)
    expect(await ui.find({ type: 'Text', text: /^650k/ })).toBeDefined()
    expect(toasts.filter(t => /autoCompactWindow .*did not stick/.test(t))).toHaveLength(1)
  })

  test("a Claude-key save the engine drops says what to do about it", async ($, on) => {
    const toasts: string[] = []
    const clock = world(on, { tokens: 284_000, config: {}, toasts, runs: [], settings: { autoCompactWindow: 650_000 }, env: { HOME: '/home/me', CLAUDE_CONFIG_DIR: '' } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-more' })
    await clock.advance(10_000)
    const stuck = toasts.filter(t => /did not stick/.test(t))
    expect(stuck).toEqual(["dforge: autoCompactWindow did not stick (the engine kept 650000). Set it again, or edit Claude's settings.json."])
    // The terminal host draws a toast in a fixed box of three 40-column lines and cuts the rest.
    const lines = (stuck[0] ?? '').split(' ').reduce<string[]>((all, word) => {
      const last = all.at(-1)
      if (last !== undefined && last.length + 1 + word.length <= 40) all[all.length - 1] = `${last} ${word}`
      else all.push(word)
      return all
    }, [])
    expect(lines.length).toBeLessThanOrEqual(3)
  })

  test('a Claude-key save the engine keeps stays and toasts nothing', async ($, on) => {
    const toasts: string[] = []
    const runs: string[] = []
    const w: World = { tokens: 284_000, config: {}, toasts, runs, settings: { autoCompactWindow: 650_000 } }
    const clock = world(on, w)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    await ui.press({ key: 'set-autoCompactWindow-more' })
    const saved = Number(/ set autoCompactWindow (\d+)/.exec(runs.join('\n'))?.[1])
    expect(saved).toBeGreaterThan(650_000)
    w.userSettings = w.settings = { autoCompactWindow: saved }
    for (let second = 0; second < 10; second++) {
      await clock.advance(1_000)
      expect(toasts.filter(t => /did not stick/.test(t))).toEqual([])
    }
    expect(await ui.find({ type: 'Text', text: new RegExp(`^${saved / 1000}k`) })).toBeDefined()
  })

  test('a skill-enforced key changed in the file mid-session adds the settings note', async ($, on) => {
    const notes: string[] = []
    const files: NonNullable<World['files']> = { [CONFIG]: { text: JSON.stringify({}), mtimeMs: 1 } }
    const clock = world(on, { ...SIGNED_IN, files, notes })
    signedIn(on, files)
    await $.session.start(START)
    await $.tool.call({ tool: 'Skill', skill: 'dforge:executing-plans' })
    files[CONFIG] = { text: JSON.stringify({ worktree: 'never' }), mtimeMs: 2 }
    await clock.advance(10_000)
    await $.turn.start({ text: 'next', turnId: 't2' })
    expect(notes.some(n => /worktree/.test(n))).toBe(true)
  })
})

describe('inert rows, consent and desktop steppers', () => {
  test('the darkmem store rows are locked while darkmem is off', async ($, on) => {
    world(on, { tokens: 284_000, config: { darkmemEnabled: false } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-darkmem' })
    expect((await ui.find({ key: 'set-documentStore-controls' }))?.text).toMatch(/no effect while darkmem is off/)
  })

  test('raising the AgentRouter cap from 0 needs a second press', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: `settings-tab-${SCHEMA.apiBudgetAgentRouter!.group}` })
    await ui.press({ key: 'set-apiBudgetAgentRouter-more' })
    expect(written[CONFIG]).toBeUndefined()
    await ui.press({ key: 'set-apiBudgetAgentRouter-confirm' })
    expect(JSON.parse(written[CONFIG] ?? '{}').apiBudgetAgentRouter).toBe(5)
    expect(await ui.find({ key: 'set-apiBudgetAgentRouter-confirm' })).toBeUndefined()
  })

  test('the AgentRouter consent names the cap and the third party, and its Confirm takes the focus', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: `settings-tab-${SCHEMA.apiBudgetAgentRouter!.group}` })
    await ui.press({ key: 'set-apiBudgetAgentRouter-more' })
    const controls = (await ui.find({ key: 'set-apiBudgetAgentRouter-controls' }))?.text ?? ''
    expect(controls).toMatch(/\bcap of 5\b/)
    expect(controls).toMatch(/AgentRouter, a third party/)
    expect(controls).toMatch(/any file its judge reads/)
    expect((await ui.find({ key: 'set-apiBudgetAgentRouter-confirm' }))?.props.autoFocus).toBe(true)
  })

  test('a typed AgentRouter cap above 0 waits for the same confirm press', async ($, on) => {
    const written: Record<string, string> = {}
    world(on, { tokens: 284_000, config: {}, written })
    await $.session.start(START)
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await desk.press({ key: 'pane-settings' })
    await desk.press({ key: `settings-tab-${SCHEMA.apiBudgetAgentRouter!.group}` })
    await desk.input({ key: 'set-apiBudgetAgentRouter-input', text: '20' })
    expect(written[CONFIG]).toBeUndefined()
    expect((await desk.find({ key: 'set-apiBudgetAgentRouter-controls' }))?.text).toMatch(/\bcap of 20\b/)
    await desk.press({ key: 'set-apiBudgetAgentRouter-confirm' })
    expect(JSON.parse(written[CONFIG] ?? '{}').apiBudgetAgentRouter).toBe(20)
    await desk.input({ key: 'set-apiBudgetAgentRouter-input', text: '30' })
    expect(JSON.parse(written[CONFIG] ?? '{}').apiBudgetAgentRouter).toBe(30)
  })

  test('a desktop stepper shows its zero word', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect((await ui.find({ key: 'set-handoffTokens-controls' }))?.text).toMatch(/\bauto\b/)
  })

  test('a desktop stepper shows its unit word', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'pane-settings' })
    await ui.press({ key: 'settings-tab-Context' })
    expect((await ui.find({ key: 'set-keepWarm-controls' }))?.text).toMatch(/\b50min\b/)
  })

  test('the desktop stacks the webhook and mention labels over their controls; a terminal sets them side by side', async ($, on) => {
    world(on, { tokens: 284_000, config: {} })
    await $.session.start(START)
    const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await desk.press({ key: 'pane-settings' })
    await desk.press({ key: 'settings-tab-Notifications' })
    for (const key of ['set-notify-url', 'set-notify-mention']) {
      expect((await desk.find({ key }))?.props.flexDirection).toBe('column')
      const label = await desk.find({ key: `${key}-label` })
      expect(label?.props.width).toBeUndefined()
      expect(JSON.stringify(label)).toContain('"weight":"medium"')
    }
    await desk.unmount()
    const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
    if ((await term.find({ key: 'pane-settings' })) !== undefined) await term.press({ key: 'pane-settings' })
    await term.press({ key: 'settings-tab-Notifications' })
    for (const key of ['set-notify-url', 'set-notify-mention']) {
      expect((await term.find({ key }))?.props.flexDirection).toBe('row')
      expect((await term.find({ key: `${key}-label` }))?.props.width).toBe(16)
    }
  })
})
