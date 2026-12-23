// What a session and its owner are told (plan 2026-12-22-2351-runs-and-sessions, Phase 2): of who else is at work here, of a run's rules and its start, and of what runs on.
import { expect, test } from 'claude-code/testing'
import { READY, builds, started, turn } from './register.fixture'

test("prompts: each session of a run is told where the skills of this version are, by their whole path (B3.24)", async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  expect(w.prompts.length).toBe(2)
  for (const { text } of w.prompts) expect(text.split('\n')[0]).toMatch(/ The skills' files are in `(?:[A-Za-z]:)?\/(?:[^\\`]*\/)?skills`: read no other version's\.$/)
})
