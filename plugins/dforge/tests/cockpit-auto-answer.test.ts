import { describe, expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { World } from './cockpit-kit'
import { START, world, SIGNED_IN, signedIn, autoFiles, configured, settle } from './cockpit-kit'

describe('an unanswered question in an auto run', () => {
  const MINUTE = 60_000
  const QUESTIONS = [
    { question: 'Which layout?', header: 'Layout', multiSelect: false, options: [{ label: 'Compact', description: '' }, { label: 'Full (Recommended)', description: '' }] },
    { question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Red', description: '' }, { label: 'Blue', description: '' }] },
  ]
  type Answer = { deny?: string; result?: unknown; context?: readonly string[] }
  const ask = ($: Parameters<TestBody>[0], fields: Record<string, unknown> = {}) => {
    const call = { settled: false, answer: null as Answer | null }
    void $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS, ...fields } as never).then(
      answer => {
        call.settled = true
        call.answer = answer as Answer
      },
      () => undefined,
    )
    return call
  }
  // The dialog stays open until the test closes it, so no call outlives the test.
  const begin = async ($: Parameters<TestBody>[0], on: On, w: Partial<World> = {}, files: NonNullable<World['files']> = autoFiles({ pending: null }), config: Record<string, unknown> = {}) => {
    let close: () => void = () => {}
    const open = () =>
      new Promise<{ result: unknown; text: string }>(resolve => {
        close = () => resolve({ result: 'late', text: 'late' })
      })
    const clock = world(on, { ...SIGNED_IN, tools: { AskUserQuestion: open }, ...w })
    signedIn(on, { ...files, ...configured(config) })
    await $.session.start(START)
    await $.turn.start({ text: 'go', turnId: 't1' })
    return {
      clock,
      done: async () => {
        close()
        await settle(clock)
      },
    }
  }

  test('after 30 minutes each question takes its recommended option, else its first', { timeoutMs: 120_000 }, async ($, on) => {
    const { clock, done } = await begin($, on)
    const call = ask($)
    await clock.advance(29 * MINUTE)
    await settle(clock)
    expect(call.settled).toBe(false)
    await clock.advance(MINUTE)
    await settle(clock)
    expect(call.settled).toBe(true)
    expect(call.answer?.result).toEqual({ questions: QUESTIONS, answers: { 'Which layout?': 'Full (Recommended)', 'Which colour?': 'Red' } })
    expect(call.answer?.context?.[0]).toContain('No answer came within 30 minutes')
    expect(call.answer?.context?.[0]).toContain('"Which layout?" = "Full (Recommended)"')
    await done()
  })

  test('autoRunAnswerAfter 0 turns the pick off', { timeoutMs: 120_000 }, async ($, on) => {
    const { clock, done } = await begin($, on, {}, undefined, { autoRunAnswerAfter: 0 })
    const call = ask($)
    await clock.advance(31 * MINUTE)
    await settle(clock)
    expect(call.settled).toBe(false)
    await done()
  })

  test('a shorter autoRunAnswerAfter picks sooner', async ($, on) => {
    const { clock, done } = await begin($, on, {}, undefined, { autoRunAnswerAfter: 1 })
    const call = ask($)
    await clock.advance(MINUTE)
    await settle(clock)
    expect(call.settled).toBe(true)
    await done()
  })

  test('outside an auto run the question waits for the person', async ($, on) => {
    const { clock, done } = await begin($, on, {}, {}, { autoRunAnswerAfter: 1 })
    const call = ask($)
    await clock.advance(2 * MINUTE)
    await settle(clock)
    expect(call.settled).toBe(false)
    await done()
  })

  test("a subagent's question is not answered", async ($, on) => {
    const { clock, done } = await begin($, on, {}, undefined, { autoRunAnswerAfter: 1 })
    const call = ask($, { agentId: 'a1' })
    await clock.advance(2 * MINUTE)
    await settle(clock)
    expect(call.settled).toBe(false)
    await done()
  })

  test("the person's answer stands when it comes first", async ($, on) => {
    const answer = { result: { questions: QUESTIONS, answers: { 'Which layout?': 'Compact', 'Which colour?': 'Blue' } }, text: 'answered' }
    const { clock, done } = await begin($, on, { tools: { AskUserQuestion: () => answer } }, undefined, { autoRunAnswerAfter: 1 })
    const call = ask($)
    await settle(clock)
    expect(call.answer?.result).toEqual(answer.result)
    await clock.advance(2 * MINUTE)
    expect(call.answer?.result).toEqual(answer.result)
    await done()
  })
})
