// What a session and its owner are told (plan 2026-12-22-2351-runs-and-sessions, Phase 2): of who else is at work here, of a run's rules and its start, and of what runs on.
import { expect, test } from 'claude-code/testing'
import { D1, READS, READY, SETTLE, TO_BUILD, TURN, WORKTREE, answered, builds, changes, closedSession, compacts, cutRun, cutTurn, edits, judges, mainStep, passes, put, record, runSession, says, started, turn, turnEnd } from './register.fixture'

test("prompts: each session of a run is told where the skills of this version are, by their whole path (B3.24)", async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  expect(w.prompts.length).toBe(2)
  for (const { text } of w.prompts) expect(text.split('\n')[0]).toMatch(/ The skills' files are in `(?:[A-Za-z]:)?\/(?:[^\\`]*\/)?skills`: read no other version's\.$/)
})

/** What went in beside a prompt of the owner's, for the model alone. */
const beside = async ($: any, text: string, kind = 'composer'): Promise<readonly string[]> => ((await $.prompt.submit({ text, origin: { kind } } as any)) as any).context ?? []

test("compaction: a run's session hears again its rules, the approvals left, whose files are whose and how it ends (B3.46)", async ($, on) => {
  const w = await started($, on, { files: { [D1]: TO_BUILD }, status: { changes: [{ path: 'src/a.ts', state: 'modified' }], unpublished: 0 } })
  await says($, w, 'busy')
  await mainStep($)
  await compacts($, 'auto')
  const [read, first, approved, owners, ends] = w.said().at(-1)!.split('\n')
  expect(read).toBe(`dforge: this conversation was compacted. Before you go on, read again what it was on: the plan ${D1}.`)
  const rows = w.prompts[0]!.text.split('\n')
  expect(first).toBe(rows[0]!.replace(/^.*?"In an auto run"\)\./, `This is an auto run of ${D1}, and nobody is at the prompt: ask nothing.`))
  expect([rows.includes(approved!), rows.includes(owners!)]).toEqual([true, true])
  expect([approved, owners, ends].map(row => row!.slice(0, 36))).toEqual(["Approved in the plan's Approvals and", 'These files have uncommitted changes', "Your last message ends with the note"])
  // A run that you stopped is none any more, and its session hears what every other does.
  await answered($, 'stop')
  await compacts($, 'auto')
  expect(w.said().at(-1)).toBe(read)
})

const WAITS_FOR_YOU = 'dforge: the owner writes during the auto run: answer them. If your turn ends with the answer, say in it that the auto run waits until they write "go on".'
test('the owner writes in a run: its session is told to say that the run waits for them (B3.74)', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await beside($, 'how far are you?', 'bridge')).toEqual([WAITS_FOR_YOU])
  await turnEnd($, { ...TURN, answer: 'Phase 1 is half done. The auto run waits until you write "go on".' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect(record(w).state).toBe('waiting')
  expect(await beside($, 'and phase 2?')).toEqual([WAITS_FOR_YOU])
  // Nothing of it stands in the transcript, and the word that the run waits for brings nothing.
  expect(await beside($, 'go on')).toEqual([])
  expect([w.said(), w.logs]).toEqual([[], []])
})

test('the owner writes with no run on, or in one that they stopped: nothing goes in beside it (B3.74)', async ($, on) => {
  const w = await runSession($, on)
  expect(await beside($, 'how far are you?')).toEqual([])
  await answered($, `run ${D1}`)
  await turn($, w, 'The cockpit starts it.')
  await answered($, 'stop')
  expect(await beside($, 'how far are you?')).toEqual([])
})

test('worktrees: a judge of the main checkout holds no file of a worktree inside it (A3.201)', async ($, on) => {
  const w = await closedSession($, on)
  await judges($, w)
  await passes(w, 1000)
  expect([await changes($, `${WORKTREE}/src/a.ts`), await changes($, '/repo/src/a.ts')]).toEqual([undefined, READS])
})

test("worktrees: what a run's session wrote in a worktree inside the main checkout is none of the files it left there (A3.201)", async ($, on) => {
  const w = await cutRun($, on)
  await cutTurn($, w, async () => {
    await edits($, w, 'src/b.ts', 'mine')
    put(w, '.claude/worktrees/export-csv/.git', 'gitdir: /repo/.git/worktrees/export-csv')
    await edits($, w, '.claude/worktrees/export-csv/src/a.ts', 'theirs')
    w.status = { changes: [{ path: 'src/b.ts', state: 'modified' }, { path: '.claude/worktrees/export-csv/', state: 'untracked' }], unpublished: 0 }
  })
  expect(record(w).cutFiles).toEqual({ phase: 3, ours: ['src/b.ts'], unknown: ['.claude/worktrees/export-csv/'] })
})
