// dforge's Codex hooks (part D of the multi-plan design): the pure decisions of
// hooks/codex/run.mjs, and hook.mjs end to end over a temporary PLUGIN_DATA.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  decideInterrupt,
  decidePrompt,
  decideStart,
  decideStop,
  ownerKey,
  parseStart,
  placeOfPlan,
  refuseBeside,
  refuseStart,
} from '../../plugins/dforge/hooks/codex/run.mjs';
import { timeWords } from '../../plugins/dforge/hooks/cockpit/claims.mjs';
import { checkoutName, runsFile } from '../../plugins/dforge/hooks/cockpit/kept.mjs';
import { newRun } from '../../plugins/dforge/hooks/cockpit/run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CODEX = path.join(ROOT, 'plugins/dforge/hooks/codex');
const NOW = '2026-12-19T22:00:00.000Z';

const PLAN_PATH = 'D:/repo/docs/dforge/work/2026-12-19-0900-toy/plan.md';
const NOTE_PATH = 'D:/repo/docs/dforge/work/2026-12-19-0900-toy/handoff.md';
const TRANSCRIPT = 'C:/codex/sessions/rollout-main.jsonl';

function planText({ approved = '2026-12-19, "approve"', closed = '-', done = 0, phases = 3, noPhases = false } = {}) {
  const heads = Array.from({ length: phases }, (_, i) => `### Phase ${i + 1}: Step ${i + 1}${i < done ? ' (done)' : ''}\n- work\n`);
  return [
    '# Toy plan',
    '',
    '**Asked:** 1. "a toy"',
    `**Approved:** ${approved}`,
    `**Closed:** ${closed}`,
    '',
    noPhases ? '## Steps\n' : `## Phases\n\n${heads.join('\n')}`,
    '## Sessions',
    '',
    'Session 1: phases 1-3 · Session 2: Verify',
    '',
  ].join('\n');
}
const NOTE = '# Toy plan handoff 1 — 2026-12-19\n\n## Next\n\n1. Phase 2, write the parser test.\n';

const input = (over = {}) => ({ session_id: 'S1', turn_id: 'T1', transcript_path: TRANSCRIPT, cwd: 'D:/repo', ...over });
const bound = (over = {}) => ({
  session: 'S1', plan: PLAN_PATH, transcript: TRANSCRIPT, note: NOTE_PATH, report: 'D:/repo/docs/dforge/work/2026-12-19-0900-toy/verify.md',
  since: NOW, state: 'on', counted: 0, done: 0, noteText: NOTE, lastReason: null, ...over,
});
const ctx = answer => answer?.hookSpecificOutput?.additionalContext ?? null;
/** How a turn may end: it stands before what is quoted of the note (B3.200). */
const ENDS = 'End your turn only with the report written or with `Auto run stopped: <reason>`.';

test('parseStart reads the owner\'s start line and nothing else', () => {
  assert.equal(parseStart('Auto run docs/dforge/work/x/plan.md (dforge:handoff).'), 'docs/dforge/work/x/plan.md');
  assert.equal(parseStart('  Auto run `D:/r/docs/dforge/plans/a.md` (dforge:handoff)\n'), 'D:/r/docs/dforge/plans/a.md');
  assert.equal(parseStart('Please Auto run x.md (dforge:handoff).'), null);
  assert.equal(parseStart('Auto run x.md'), null);
  assert.equal(parseStart('go on'), null);
  // F1: the line as the session gives it, alone in backticks, and the line followed by more of the owner's words.
  assert.equal(parseStart('`Auto run docs/dforge/work/x/plan.md (dforge:handoff).`'), 'docs/dforge/work/x/plan.md');
  assert.equal(parseStart('Auto run docs/dforge/work/x/plan.md (dforge:handoff).\nEnd your turn after each step.'), 'docs/dforge/work/x/plan.md');
  assert.equal(parseStart('Some words first.\nAuto run docs/dforge/work/x/plan.md (dforge:handoff).'), null);
});

test('placeOfPlan: the note and report beside a work-folder plan and beside an old one', () => {
  assert.deepEqual(placeOfPlan(PLAN_PATH), { note: NOTE_PATH, report: 'D:/repo/docs/dforge/work/2026-12-19-0900-toy/verify.md' });
  assert.deepEqual(placeOfPlan('D:/repo/docs/dforge/plans/2026-12-01-old.md'), { note: 'D:/repo/docs/dforge/plans/2026-12-01-old.handoff.md', report: 'D:/repo/docs/dforge/plans/2026-12-01-old.verify.md' });
});

test('ownerKey: the plan\'s resolved path, forward slashes, lower-cased on Windows', () => {
  assert.equal(ownerKey('D:\\Repo\\plan.md', 'win32'), ownerKey('d:/repo/plan.md', 'win32'));
  assert.notEqual(ownerKey('/Repo/plan.md', 'linux'), ownerKey('/repo/plan.md', 'linux'));
  assert.match(ownerKey('/a', 'linux'), /^[0-9a-f]{40}$/);
});

test('refuseStart says what the cockpit says', () => {
  assert.equal(refuseStart(null, PLAN_PATH), `${PLAN_PATH} cannot be read.`);
  assert.equal(refuseStart(planText({ noPhases: true }), PLAN_PATH), 'No "## Phases" read.');
  assert.equal(refuseStart(planText({ approved: '-' }), PLAN_PATH), 'Not approved.');
  assert.equal(refuseStart(planText({ closed: '2026-12-19 — done' }), PLAN_PATH), 'It is closed.');
  assert.equal(refuseStart(planText(), PLAN_PATH), null);
});

test('the start line binds the session, answers its context and takes the plan\'s owner record', () => {
  const out = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW, planPath: PLAN_PATH });
  assert.deepEqual(out.owner, { session: 'S1' });
  assert.equal(out.run.state, 'on');
  assert.equal(out.run.plan, PLAN_PATH);
  assert.equal(out.run.transcript, TRANSCRIPT);
  assert.equal(out.run.note, NOTE_PATH);
  assert.equal(out.run.done, 1);
  assert.equal(out.run.counted, 0);
  assert.equal(ctx(out.answer), `dforge's Codex hooks hold this auto run of ${PLAN_PATH}: read dforge:handoff's codex-run.md; the note is ${NOTE_PATH}.`);
  assert.match(out.log, /^start /);
});

// As deferred.md has it: a phase left out for an item is not done either, and one that needs it waits.
const TO_BUILD = 'first phase that is neither done, deferred nor waiting';

test('with no note yet, no hook sends the session to read one: a missing note is no stop, the build starts from the plan', () => {
  const start = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan: planText(), note: null, reportExists: false, now: NOW, planPath: PLAN_PATH });
  assert.equal(ctx(start.answer), `dforge's Codex hooks hold this auto run of ${PLAN_PATH}: read dforge:handoff's codex-run.md; there is no note yet, which is no stop: build from the plan's ${TO_BUILD}, and write the note at ${NOTE_PATH} at its end.`);
  const stop = decideStop({ input: input({ last_assistant_message: 'x' }), run: bound({ noteText: null }), owner: { session: 'S1' }, plan: planText(), note: null, reportExists: false, now: NOW });
  assert.equal(stop.answer.reason, `dforge auto run of ${PLAN_PATH}: 3 phases left. ${ENDS} Read ${PLAN_PATH} again and go on (there is no note yet): Phase 1: Step 1.`);
  const compact = ctx(decideStart({ input: input({ source: 'compact' }), run: bound({ noteText: null }), owner: { session: 'S1' }, plan: planText(), note: null, reportExists: false, now: NOW }).answer);
  assert.ok(compact.split('\n').includes(`1. Read the plan ${PLAN_PATH} again, and go on from its ${TO_BUILD} (there is no note yet).`), compact);
  assert.ok(!compact.includes(NOTE_PATH), compact);
  const goOn = ctx(decidePrompt({ input: input({ prompt: 'go on' }), run: bound({ state: 'waiting' }), owner: { session: 'S1' }, plan: planText(), note: null, reportExists: false, now: NOW }).answer);
  assert.equal(goOn, `dforge auto run of ${PLAN_PATH}: the run goes on from the plan's ${TO_BUILD} (there is no note yet).`);
});

test('a start line for a plan another session held says that session stops at its next turn end', () => {
  const out = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: { session: 'S0' }, plan: planText(), note: NOTE, reportExists: false, now: NOW, planPath: PLAN_PATH });
  assert.deepEqual(out.owner, { session: 'S1' });
  assert.match(ctx(out.answer), /S0 held this run; it stops at its next turn end\.$/);
});

test('a refused start binds nothing and says why', () => {
  for (const [plan, why] of [[null, `${PLAN_PATH} cannot be read.`], [planText({ noPhases: true }), 'No "## Phases" read.'], [planText({ approved: '-' }), 'Not approved.'], [planText({ closed: '2026-12-19 — given up' }), 'It is closed.']]) {
    const out = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan, note: null, reportExists: false, now: NOW, planPath: PLAN_PATH });
    assert.equal(out.run, null);
    assert.equal(out.owner, null);
    assert.equal(ctx(out.answer), `Auto run not started: ${why}`);
    assert.equal(out.log, `Auto run not started: ${why}`);
  }
});

test('an event with another transcript or an agent_id changes nothing', () => {
  const run = bound();
  const args = over => ({ run, owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW, ...over });
  for (const other of [input({ transcript_path: 'C:/codex/sessions/rollout-sub.jsonl' }), input({ agent_id: 'A1', agent_type: 'default' })]) {
    for (const out of [
      decidePrompt(args({ input: { ...other, prompt: 'hello' } })),
      ...(other.agent_id ? [decidePrompt(args({ input: { ...other, prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }, planPath: PLAN_PATH }))] : []),
      decideStop(args({ input: { ...other, last_assistant_message: 'done' } })),
      decideStart(args({ input: { ...other, source: 'compact' } })),
      decideInterrupt(args({ input: other })),
    ]) {
      assert.equal(out.answer, null);
      assert.equal(out.run, run);
      assert.equal(out.log, null);
    }
  }
});

test('a session with no file is never sent on and never told it is a run', () => {
  const args = { run: null, owner: { session: 'S0' }, plan: planText(), note: NOTE, reportExists: false, now: NOW };
  for (const out of [decidePrompt({ ...args, input: input({ prompt: 'hi' }) }), decideStop({ ...args, input: input({ last_assistant_message: 'x' }) }), decideStart({ ...args, input: input({ source: 'compact' }) }), decideInterrupt({ ...args, input: input() })]) {
    assert.deepEqual([out.answer, out.run, out.log], [null, null, null]);
  }
});

test('the owner\'s words: D4\'s transitions from each of the five states', () => {
  const args = (state, prompt) => ({ input: input({ prompt }), run: bound({ state }), owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW });
  let out = decidePrompt(args('on', 'What phase are you on?'));
  assert.equal(out.run.state, 'waiting');
  assert.equal(ctx(out.answer), 'The owner wrote during the auto run: answer them. The run waits until they write go on; if they ask to stop it, stop it as codex-run.md says.');
  out = decidePrompt(args('waiting', 'go on'));
  assert.equal(out.run.state, 'on');
  assert.match(ctx(out.answer), /the run goes on from the note's `## Next`/);
  out = decidePrompt(args('waiting', 'Go on, please'));
  assert.equal(out.run.state, 'on');
  out = decidePrompt(args('waiting', 'and the tests?'));
  assert.equal(out.run.state, 'waiting');
  for (const state of ['stopped', 'finished', 'superseded']) {
    out = decidePrompt(args(state, 'go on'));
    assert.equal(out.run.state, state);
    assert.equal(out.answer, null);
  }
});

test('the owner\'s go on starts the no-progress count anew', () => {
  const out = decidePrompt({ input: input({ prompt: 'go on' }), run: bound({ state: 'waiting', counted: 7 }), owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW });
  assert.equal(out.run.counted, 0);
});

test('a session whose plan another session took is superseded at its next event and lets every turn end', () => {
  const args = { run: bound(), owner: { session: 'S2' }, plan: planText(), note: NOTE, reportExists: false, now: NOW };
  const out = decideStop({ ...args, input: input({ last_assistant_message: 'phase 1 done' }) });
  assert.equal(out.answer, null);
  assert.equal(out.run.state, 'superseded');
  assert.match(out.log, /superseded by S2/);
  const later = decideStop({ ...args, run: out.run, input: input({ last_assistant_message: 'x' }) });
  assert.equal(later.answer, null);
  assert.equal(decideStart({ ...args, input: input({ source: 'compact' }) }).answer, null);
  assert.equal(decidePrompt({ ...args, input: input({ prompt: 'go on' }) }).run.state, 'superseded');
});

test('Stop blocks with the note\'s next step while a phase is left', () => {
  const out = decideStop({ input: input({ last_assistant_message: 'Phase 1 committed.' }), run: bound({ done: 0, noteText: 'old' }), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW });
  assert.equal(out.answer.decision, 'block');
  assert.equal(out.answer.reason, `dforge auto run of ${PLAN_PATH}: 2 phases left. ${ENDS} Read ${NOTE_PATH} and ${PLAN_PATH} again and go on from the note's \`## Next\`: Phase 2, write the parser test.`);
  assert.equal(out.run.done, 1);
  assert.equal(out.run.counted, 0);
  assert.match(out.log, /^block: 2 phases left/);
});

test('Stop quotes a long next step up to 300 characters, behind the rule how the turn may end (B3.200)', () => {
  const long = `Phase 2, ${'write the parser test; '.repeat(16_000)}`;
  const out = decideStop({ input: input({ last_assistant_message: 'x' }), run: bound({ noteText: 'old' }), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE.replace('Phase 2, write the parser test.', long), reportExists: false, now: NOW });
  const [before, step] = out.answer.reason.split('`## Next`: ');
  assert.ok(before.includes(ENDS), before);
  assert.equal(step, `${long.slice(0, 299)}….`);
});

test('Stop names the first phase not done when there is no note', () => {
  const out = decideStop({ input: input({ last_assistant_message: 'x' }), run: bound({ noteText: null }), owner: { session: 'S1' }, plan: planText({ done: 2 }), note: null, reportExists: false, now: NOW });
  assert.match(out.answer.reason, /: 1 phase left\. End your turn .*: Phase 3: Step 3\.$/);
});

test('Stop says the report is not written when every phase is done: a work-folder plan and an old one', () => {
  const out = decideStop({ input: input({ last_assistant_message: 'x' }), run: bound({ done: 3 }), owner: { session: 'S1' }, plan: planText({ done: 3 }), note: '# n\n## Next\n\n1. Run dforge:verifying.\n', reportExists: false, now: NOW });
  assert.match(out.answer.reason, /: every phase built, the report not written\. End your turn .*: Run dforge:verifying\.$/);
  const old = 'D:/repo/docs/dforge/plans/2026-12-01-old.md';
  const place = placeOfPlan(old);
  const run = bound({ plan: old, note: place.note, report: place.report, done: 3 });
  const blocked = decideStop({ input: input({ last_assistant_message: 'x' }), run, owner: { session: 'S1' }, plan: planText({ done: 3 }), note: '# n\n## Next\n\n1. Run dforge:verifying.\n', reportExists: false, now: NOW });
  assert.match(blocked.answer.reason, /every phase built, the report not written\. End .* Read D:\/repo\/docs\/dforge\/plans\/2026-12-01-old\.handoff\.md and .*: Run dforge:verifying\./);
  const noNote = decideStop({ input: input({ last_assistant_message: 'x' }), run, owner: { session: 'S1' }, plan: planText({ done: 3 }), note: null, reportExists: false, now: NOW });
  assert.match(noNote.answer.reason, /every phase built, the report not written\. End .* Read D:\/repo\/docs\/dforge\/plans\/2026-12-01-old\.md again and go on \(there is no note yet\): run dforge:verifying\./);
  const ended = decideStop({ input: input({ last_assistant_message: 'x' }), run, owner: { session: 'S1' }, plan: planText({ done: 3 }), note: null, reportExists: true, now: NOW });
  assert.equal(ended.answer, null);
  assert.equal(ended.run.state, 'finished');
});

test('Stop lets end and records stopped on a stop line, finished on a report', () => {
  const args = { run: bound(), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, now: NOW };
  const stopped = decideStop({ ...args, reportExists: false, input: input({ last_assistant_message: 'The note is written.\n\nAuto run stopped: phase 2 needs the owner\'s API key.\n\n`Auto run x (dforge:handoff).`' }) });
  assert.equal(stopped.answer, null);
  assert.equal(stopped.run.state, 'stopped');
  assert.match(stopped.log, /^stopped: phase 2 needs the owner's API key\./);
  const finished = decideStop({ ...args, reportExists: true, input: input({ last_assistant_message: 'Report written.' }) });
  assert.equal(finished.answer, null);
  assert.equal(finished.run.state, 'finished');
});

test('Stop lets end on Closed, waiting and superseded', () => {
  const args = over => ({ input: input({ last_assistant_message: 'x' }), run: bound(), owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW, ...over });
  assert.equal(decideStop(args({ plan: planText({ closed: '2026-12-19 — accepted' }) })).answer, null);
  assert.equal(decideStop(args({ run: bound({ state: 'waiting' }) })).answer, null);
  assert.equal(decideStop(args({ run: bound({ state: 'superseded' }) })).answer, null);
  assert.equal(decideStop(args({ run: bound({ state: 'stopped' }) })).answer, null);
});

test('D7: the count resets on a new (done), the report and a note rewrite, not on a plan edit', () => {
  const args = (run, over = {}) => ({ input: input({ last_assistant_message: 'x' }), run, owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW, ...over });
  let out = decideStop(args(bound({ done: 1, counted: 5 })));
  assert.equal(out.run.counted, 6, 'nothing new: counted');
  out = decideStop(args(bound({ done: 1, counted: 5 }), { plan: `${planText({ done: 1 })}\n## Log\n\n- an edit\n` }));
  assert.equal(out.run.counted, 6, 'a plan edit is no progress');
  out = decideStop(args(bound({ done: 0, counted: 5 })));
  assert.equal(out.run.counted, 0, 'a new (done)');
  out = decideStop(args(bound({ done: 1, counted: 5, noteText: 'older note' })));
  assert.equal(out.run.counted, 0, 'a note rewrite');
  assert.equal(out.run.noteText, NOTE);
});

test('D7: after 20 counted continuations one last reason, then stopped', () => {
  const args = run => ({ input: input({ last_assistant_message: 'nothing to do yet' }), run, owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW });
  let run = bound({ done: 1 });
  for (let i = 1; i <= 20; i += 1) {
    const out = decideStop(args(run));
    assert.equal(out.answer.decision, 'block');
    assert.doesNotMatch(out.answer.reason, /no progress/);
    run = out.run;
    assert.equal(run.counted, i);
  }
  const last = decideStop(args(run));
  assert.equal(last.answer.decision, 'block');
  assert.match(last.answer.reason, /set the Run line stopped, write the note, and end with `Auto run stopped: no progress`/);
  assert.equal(last.run.lastReason, 'no progress');
  const end = decideStop(args(last.run));
  assert.equal(end.answer, null);
  assert.equal(end.run.state, 'stopped');
  assert.match(end.log, /^stopped: no progress/);
});

test('SessionStart answers on compact under Stop\'s conditions', () => {
  const args = over => ({ input: input({ source: 'compact' }), run: bound(), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW, ...over });
  const out = decideStart(args());
  const text = ctx(out.answer);
  assert.equal(out.answer.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.ok(text.includes(PLAN_PATH) && text.includes(NOTE_PATH), text);
  assert.equal(text.split('\n').filter(line => /^\d\. /.test(line)).length, 4, text);
  assert.match(text, /Auto run stopped: <reason>/);
  assert.equal(decideStart(args({ input: input({ source: 'startup' }) })).answer, null);
  assert.equal(decideStart(args({ input: input({ source: 'resume' }) })).answer, null);
  assert.equal(decideStart(args({ run: bound({ state: 'waiting' }) })).answer, null);
  assert.equal(decideStart(args({ plan: planText({ closed: '2026-12-19 — done' }) })).answer, null);
  assert.equal(decideStart(args({ plan: planText({ done: 3 }), reportExists: true })).answer, null);
  assert.equal(decideStart(args({ run: bound({ transcript: 'other' }) })).answer, null);
});

test('Interrupt sets on to waiting and nothing else', () => {
  const args = state => ({ input: input(), run: bound({ state }), owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW });
  const out = decideInterrupt(args('on'));
  assert.equal(out.run.state, 'waiting');
  assert.equal(out.answer, null);
  assert.match(out.log, /waiting/);
  for (const state of ['waiting', 'stopped', 'finished']) assert.equal(decideInterrupt(args(state)).run.state, state);
});

test('F4: a stop line while the run waits records stopped, and later prompts add nothing', () => {
  const START = `Auto run ${PLAN_PATH} (dforge:handoff).`;
  const endings = [
    'Auto run stopped: the owner asked.',
    '`Auto run stopped: the owner asked.`',
    `Auto run stopped: the owner asked.\n${START}`,
    `Auto run stopped: the owner asked.\n\n\`${START}\``,
    `\`Auto run stopped: the owner asked.\`\n\n\`${START}\`\n`,
    // This run's start line in a fence (D1), under the stop line bare and in backticks.
    ...['Auto run stopped: the owner asked.', '`Auto run stopped: the owner asked.`'].flatMap(stop => [
      `${stop}\n\n\`\`\`\n${START}\n\`\`\``,
      `${stop}\n\n\`\`\`text\n${START}\n\`\`\`\n`,
      `${stop}\n~~~\n${START}\n~~~`,
    ]),
  ];
  const waitBy = {
    prompt: () => decidePrompt({ input: input({ prompt: 'Stop the auto run.' }), run: bound(), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW }),
    Esc: () => decideInterrupt({ input: input(), run: bound(), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW }),
  };
  for (const [how, wait] of Object.entries(waitBy)) {
    for (const plan of [planText({ done: 1 }), null]) {
      for (const ending of endings) {
        const what = `${how}, plan ${plan === null ? 'unreadable' : 'read'}, ${JSON.stringify(ending)}`;
        const waiting = wait();
        assert.equal(waiting.run.state, 'waiting', what);
        const stop = decideStop({ input: input({ last_assistant_message: `The note is written.\n\n${ending}` }), run: waiting.run, owner: { session: 'S1' }, plan, note: NOTE, reportExists: false, now: NOW });
        assert.equal(stop.answer, null, what);
        assert.equal(stop.run.state, 'stopped', what);
        assert.equal(stop.log, 'stopped: the owner asked.', what);
        const later = decidePrompt({ input: input({ prompt: 'What is left?' }), run: stop.run, owner: { session: 'S1' }, plan, note: NOTE, reportExists: false, now: NOW });
        assert.deepEqual([later.answer, later.run, later.log], [null, stop.run, null], what);
      }
    }
  }
});

test('F4: a waiting run whose report is written is finished', () => {
  const out = decideStop({ input: input({ last_assistant_message: 'Report written.' }), run: bound({ state: 'waiting' }), owner: { session: 'S1' }, plan: planText({ done: 3 }), note: NOTE, reportExists: true, now: NOW });
  assert.equal(out.answer, null);
  assert.equal(out.run.state, 'finished');
  assert.equal(out.log, 'finished: the report is written');
});

test('F4 guards: a quoted or placeholder stop line keeps a run waiting; an ended run changes nothing; an on run with an unreadable plan logs the error', () => {
  const args = (run, message, plan = planText({ done: 1 })) => ({ input: input({ last_assistant_message: message }), run, owner: { session: 'S1' }, plan, note: NOTE, reportExists: false, now: NOW });
  for (const message of [
    'To stop it, I end my message with\nAuto run stopped: the owner asked.\nand the start line under it. Shall I?',
    'Auto run stopped: <reason>',
    '`Auto run stopped: <reason>`',
    // The fence guards (D1): only this run's start line is unwrapped, and only from a strict, closed three-mark fence.
    ...((STOP, START) => [
      `\`\`\`\n${STOP}\n\`\`\``,
      `\`\`\`\n${STOP}\n\`\`\`\n\n\`\`\`\n${START}\n\`\`\``,
      `\`\`\`\n${STOP}\n${START}\n\`\`\``,
      `${STOP}\n\`\`\`\nTo start it again:\n${START}\n\`\`\``,
      `${STOP}\n\`\`\`\n${START}\n~~~`,
      `${STOP}\n~~~\n${START}\n\`\`\``,
      `${STOP}\n\`\`\`\`\n${START}\n\`\`\``,
      `${STOP}\n\`\`\`~~~\n${START}\n\`\`\``,
      `> ${STOP}\n>\n> \`\`\`\n> ${START}\n> \`\`\``,
      `1. ${STOP}\n\n   \`\`\`\n   ${START}\n   \`\`\``,
      `\`\`\`\`\n${STOP}\n\`\`\`\n${START}\n\`\`\`\n\`\`\`\``,
      `> ${STOP}\n\n\`\`\`\n${START}\n\`\`\``,
      `${STOP}\nTo start it again, send:\n\`\`\`\n${START}\n\`\`\``,
      `${STOP}\n\`\`\`\n${START}\n\`\`\`\nThat is all.`,
    ])('Auto run stopped: the owner asked.', `Auto run ${PLAN_PATH} (dforge:handoff).`),
  ]) {
    const run = bound({ state: 'waiting' });
    const out = decideStop(args(run, message));
    assert.deepEqual([out.answer, out.run, out.log], [null, run, null], message);
  }
  for (const state of ['stopped', 'finished', 'superseded']) {
    const run = bound({ state });
    const out = decideStop(args(run, 'Auto run stopped: the owner asked.'));
    assert.deepEqual([out.answer, out.run, out.log], [null, run, null], state);
  }
  const on = bound();
  const out = decideStop(args(on, 'Auto run stopped: the owner asked.', null));
  assert.deepEqual([out.answer, out.run, out.log], [null, on, `error: ${PLAN_PATH} cannot be read`]);
});

// Every form a start line ends a message in: bare, alone in backticks, and in a fence.
const startForms = line => [line, `\`${line}\``, `\`\`\`\n${line}\n\`\`\``];
const stopsWaiting = message => decideStop({ input: input({ last_assistant_message: message }), run: bound({ state: 'waiting' }), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW });

test('F4 guards: an ending that is not this run\'s own stays waiting', () => {
  const others = [
    'Auto run <the plan\'s path> (dforge:handoff).',
    'Auto run D:/repo/docs/dforge/work/2026-12-19-0800-other/plan.md (dforge:handoff).',
    'Auto run 0900-toy/plan.md (dforge:handoff).',
  ];
  for (const stop of ['Auto run stopped: the owner asked.', '`Auto run stopped: the owner asked.`']) {
    for (const other of others) {
      for (const form of startForms(other)) {
        const message = `To stop it, I end my message with:\n\n${stop}\n\n${form}`;
        const out = stopsWaiting(message);
        assert.deepEqual([out.answer, out.run.state, out.log], [null, 'waiting', null], message);
      }
    }
  }
});

test('F4: this run\'s own start line in another form still ends it', async t => {
  const relative = 'docs/dforge/work/2026-12-19-0900-toy/plan.md';
  const ends = named => {
    for (const form of startForms(`Auto run ${named} (dforge:handoff).`)) {
      const out = stopsWaiting(`The note is written.\n\nAuto run stopped: the owner asked.\n\n${form}`);
      assert.deepEqual([out.run.state, out.log], ['stopped', 'stopped: the owner asked.'], `${named}: ${form}`);
    }
  };
  for (const named of [relative, `./${relative}`, relative.replace(/\//g, '\\'), `.\\${relative.replace(/\//g, '\\')}`]) ends(named);
  await t.test('in other letter case, on win32', { skip: process.platform !== 'win32' && 'ownerKey lower-cases on win32 alone' }, () => {
    ends('d:/Repo/Docs/dforge/work/2026-12-19-0900-TOY/plan.md');
    ends('DOCS/dforge/work/2026-12-19-0900-toy/PLAN.md');
  });
});

// A run bound to the toy plan under `root`, and a Stop input from the session's folder `cwd`. The root is made by
// path.resolve, so it is whole on every platform (PLAN_PATH reads as relative on Linux); no file is read.
const TOY_PLAN = 'docs/dforge/work/2026-12-19-0900-toy/plan.md';
const TOY_ROOT = path.resolve('/dforge-toy/repo');
const endsFrom = (cwd, named, root = TOY_ROOT) => startForms(`Auto run ${named} (dforge:handoff).`).map(form => {
  const run = bound({ state: 'waiting', plan: path.join(root, TOY_PLAN).replace(/\\/g, '/') });
  const message = `The note is written.\n\nAuto run stopped: the owner asked.\n\n${form}`;
  const out = decideStop({ input: input({ cwd, last_assistant_message: message }), run, owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW });
  return [out.run.state, out.log];
});
const STOPPED = Array(3).fill(['stopped', 'stopped: the owner asked.']);
const STILL_WAITING = Array(3).fill(['waiting', null]);

test('F4: a start line the hook resolved from the session\'s folder ends a waiting run', async t => {
  const plugins = path.join(TOY_ROOT, 'plugins');
  for (const [cwd, named] of [
    [plugins, `../${TOY_PLAN}`],
    [plugins, `../plugins/../${TOY_PLAN}`],
    [TOY_ROOT, `././${TOY_PLAN}`],
    [TOY_ROOT, TOY_PLAN.replace('docs/', 'docs/./')],
    [TOY_ROOT, TOY_PLAN.replace('docs/', 'docs//')],
  ]) await t.test(named, () => assert.deepEqual(endsFrom(cwd, named), STOPPED));
  const win32 = { skip: process.platform !== 'win32' && 'a rooted path with no drive is Windows\' alone' };
  const otherDrive = /^c:/i.test(process.cwd()) ? 'D:' : 'C:';
  for (const root of [TOY_ROOT, `${otherDrive}\\dforge-toy\\repo`]) {
    await t.test(`a rooted path with no drive, from ${root}`, win32, () => {
      assert.deepEqual(endsFrom(root, path.win32.join(root, TOY_PLAN).slice(2), root), STOPPED);
    });
  }
});

test('F4 guards: a start line that resolves to another plan, or with no folder to resolve from, stays waiting', () => {
  const plugins = path.join(TOY_ROOT, 'plugins');
  assert.deepEqual(endsFrom(plugins, `../../${TOY_PLAN}`), STILL_WAITING);
  assert.deepEqual(endsFrom(plugins, `../${TOY_PLAN.replace('0900-toy', '0900-other')}`), STILL_WAITING);
  // Accepted: the compare is pure, so without the input's cwd it does not fall back to the process's folder as the bind does.
  assert.deepEqual(endsFrom(undefined, `../${TOY_PLAN}`), STILL_WAITING);
});

test('resolveStart: the start line\'s path from the session\'s folder, with forward slashes', async () => {
  const { resolveStart } = await import('../../plugins/dforge/hooks/codex/run.mjs');
  const plan = path.join(TOY_ROOT, TOY_PLAN);
  const want = plan.replace(/\\/g, '/');
  for (const named of [TOY_PLAN, `./${TOY_PLAN}`, `plugins/../${TOY_PLAN}`, plan, want]) assert.equal(resolveStart(named, TOY_ROOT), want, named);
  assert.equal(resolveStart(`../${TOY_PLAN}`, path.join(TOY_ROOT, 'plugins')), want);
  assert.equal(resolveStart(plan, path.resolve('/elsewhere')), want);
  if (process.platform === 'win32') {
    assert.equal(resolveStart(TOY_PLAN.replace(/\//g, '\\'), TOY_ROOT), want);
    assert.equal(resolveStart(`\\repo\\${TOY_PLAN}`, 'Q:\\repo'), `Q:/repo/${TOY_PLAN}`);
  }
});

test('F4 accepted (D1): an example of the whole ending at the message\'s end, and a closing fence taken for an opening one, read as stopped', () => {
  const START = `Auto run ${PLAN_PATH} (dforge:handoff).`;
  for (const message of [
    `To stop it, I end my message with:\n\n\`Auto run stopped: the owner asked.\`\n\n\`\`\`\n${START}\n\`\`\``,
    `\`\`\`\nAuto run stopped: the owner asked.\n\`\`\`\n${START}\n\`\`\``,
  ]) {
    const out = stopsWaiting(message);
    assert.deepEqual([out.run.state, out.log], ['stopped', 'stopped: the owner asked.'], message);
  }
});

test('F5: a start line for a plan with a report is refused', () => {
  assert.equal(refuseStart(planText(), PLAN_PATH, true), 'It has a report.');
  assert.equal(refuseStart(planText({ approved: '-' }), PLAN_PATH, true), 'Not approved.');
  assert.equal(refuseStart(planText(), PLAN_PATH, false), null);
  for (const owner of [null, { session: 'S0' }]) {
    const out = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner, plan: planText({ done: 3 }), note: NOTE, reportExists: true, now: NOW, planPath: PLAN_PATH });
    assert.equal(out.run, null);
    assert.equal(out.owner, null);
    assert.equal(ctx(out.answer), 'Auto run not started: It has a report.');
    assert.equal(out.log, 'Auto run not started: It has a report.');
  }
});

// Plan 2026-12-20-1946-cockpit-bugs, asked 9: the reviews' Codex findings.
test('finding: in Codex a quoted stop line does not end a run that is on, and a real one does', () => {
  const args = message => ({ input: input({ last_assistant_message: message }), run: bound({ done: 1 }), owner: { session: 'S1' }, plan: planText({ done: 1 }), note: NOTE, reportExists: false, now: NOW });
  const START = `Auto run ${PLAN_PATH} (dforge:handoff).`;
  for (const message of [
    'The skill now says how a run stops:\nAuto run stopped: the owner asked.\nand the test covers it. Phase 1 is committed.',
    '```\nAuto run stopped: the owner asked.\n```\nThat is the line the parser reads.',
    'A stop ends with:\n\n```\nAuto run stopped: the owner asked.\n```',
    'Auto run stopped: <reason>',
    '`Auto run stopped: <reason>`',
    'Auto run stopped: the owner asked.\n\nAuto run <the plan\'s path> (dforge:handoff).',
  ]) {
    const out = decideStop(args(message));
    assert.equal(out.answer?.decision, 'block', message);
    assert.equal(out.run.state, 'on', message);
  }
  for (const [message, reason] of [
    ['Auto run stopped: it needs your API key.', 'it needs your API key.'],
    ['The note is written.\n\n`Auto run stopped: it needs your API key.`', 'it needs your API key.'],
    [`Auto run stopped: no progress\n\n\`${START}\``, 'no progress'],
    [`Auto run stopped: no progress\n\n\`\`\`\n${START}\n\`\`\``, 'no progress'],
    ['Auto run stopped: no progress\n\n`Auto run x/plan.md (dforge:handoff).`', 'no progress'],
  ]) {
    const out = decideStop(args(message));
    assert.deepEqual([out.answer, out.run.state, out.log], [null, 'stopped', `stopped: ${reason}`], message);
  }
});

test('finding: in Codex a closed plan lets the session go, at a turn\'s end and at the owner\'s next words', () => {
  const args = (state, over = {}) => ({ input: input({ last_assistant_message: 'Closed.', prompt: 'And now fix the footer.' }), run: bound({ state }), owner: { session: 'S1' }, plan: planText({ closed: '2026-12-19 — given up' }), note: NOTE, reportExists: false, now: NOW, ...over });
  for (const state of ['on', 'waiting']) {
    for (const decide of [decideStop, decidePrompt]) {
      const out = decide(args(state));
      assert.deepEqual([out.answer, out.run.state, out.log], [null, 'stopped', 'stopped: the plan is closed'], `${decide.name} ${state}`);
    }
    const reported = decidePrompt(args(state, { plan: planText({ done: 3 }), reportExists: true }));
    assert.deepEqual([reported.answer, reported.run.state, reported.log], [null, 'finished', 'finished: the report is written'], state);
  }
  // A prompt with the plan open, or out of reach, is the owner's word as before.
  assert.equal(decidePrompt(args('on', { plan: planText() })).run.state, 'waiting');
  assert.equal(decidePrompt(args('on', { plan: null })).run.state, 'waiting');
});

test('finding: in Codex a refused start of another plan makes the run in hand wait, and does not force it on', () => {
  const other = 'D:/repo/docs/dforge/work/2026-12-19-1000-other/plan.md';
  const prompt = { input: input({ prompt: `Auto run ${other} (dforge:handoff).` }), owner: null, plan: planText({ approved: '-' }), note: null, reportExists: false, now: NOW, planPath: other };
  for (const state of ['on', 'waiting']) {
    const out = decidePrompt({ ...prompt, run: bound({ state }) });
    assert.equal(out.run.state, 'waiting', state);
    assert.equal(out.run.plan, PLAN_PATH);
    assert.equal(ctx(out.answer), `Auto run not started: Not approved. The auto run of ${PLAN_PATH} waits until the owner writes go on.`);
    const stop = decideStop({ input: input({ last_assistant_message: 'It is not approved.' }), run: out.run, owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW });
    assert.deepEqual([stop.answer, stop.run.state], [null, 'waiting']);
  }
  for (const run of [null, bound({ state: 'stopped' }), bound({ state: 'finished' }), bound({ state: 'on', transcript: 'C:/codex/sessions/another.jsonl' })]) {
    const out = decidePrompt({ ...prompt, run });
    assert.equal(out.run, run);
    assert.equal(ctx(out.answer), 'Auto run not started: Not approved.');
  }
});

test('finding: a missing transcript path does not make the Codex hooks blind', () => {
  const stop = (run, transcript_path) => decideStop({ input: input({ transcript_path, last_assistant_message: 'x' }), run, owner: { session: 'S1' }, plan: planText(), note: NOTE, reportExists: false, now: NOW }).answer?.decision;
  const start = transcript_path => decidePrompt({ input: input({ transcript_path, prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan: planText(), note: NOTE, reportExists: false, now: NOW, planPath: PLAN_PATH }).run;
  for (const none of [undefined, null]) {
    assert.equal(stop(start(none), none), 'block', 'never given');
    assert.equal(stop(start(none), TRANSCRIPT), 'block', 'given later');
    assert.equal(stop(start(TRANSCRIPT), none), 'block', 'gone later');
  }
  assert.equal(stop(start(TRANSCRIPT), 'C:/codex/sessions/rollout-sub.jsonl'), undefined, 'a sub-agent\'s is not the run\'s');
});

test('folder plan: the note and report beside a plan.md in a folder of plans/, in Codex', () => {
  assert.deepEqual(placeOfPlan('D:/repo/docs/dforge/plans/2026-12-18-ui/plan.md'), { note: 'D:/repo/docs/dforge/plans/2026-12-18-ui/handoff.md', report: 'D:/repo/docs/dforge/plans/2026-12-18-ui/verify.md' });
  const worktree = '/home/me/shop/.claude/worktrees/2026-12-18-ui/docs/dforge/plans/2026-12-18-ui';
  assert.deepEqual(placeOfPlan(`${worktree}/plan.md`), { note: `${worktree}/handoff.md`, report: `${worktree}/verify.md` });
});

test('report: one that cannot be read does not finish a Codex run', () => {
  const args = { run: bound({ done: 3 }), owner: { session: 'S1' }, plan: planText({ done: 3 }), note: null, reportExists: true, reportError: 'No "## Asked items" table', now: NOW };
  const out = decideStop({ ...args, input: input({ last_assistant_message: 'Report written.' }) });
  assert.equal(out.run.state, 'on');
  assert.match(out.answer.reason, /every phase built, the report not read: No "## Asked items" table\. /);
  assert.equal(decideStop({ ...args, run: bound({ state: 'waiting' }), input: input({ last_assistant_message: 'x' }) }).run.state, 'waiting');
  assert.match(ctx(decideStart({ ...args, input: input({ source: 'compact' }) }).answer), /Do not end your turn/);
});

// ---- phases left out (plan 2026-12-22-0422-runs-to-the-end, D3) ----

const LEFT_OUT = planText({ done: 1, phases: 4 }).replace('Phase 2: Step 2', 'Phase 2: Step 2 (deferred 1)');
const LIST = affects => `# Deferred: Toy plan\n\n## 1. delete the old rows\n\nKind: approval\nWhy: no line covers it\nAffects: ${affects}\nClosing it takes: your word\n`;

test('a phase left out is progress, never the next one, and only the phases its item affects wait', () => {
  const stop = (over = {}) => decideStop({ input: input({ last_assistant_message: 'x' }), run: bound({ done: 1 }), owner: { session: 'S1' }, plan: LEFT_OUT, note: null, reportExists: false, now: NOW, ...over });
  const free = stop({ items: LIST('nothing') });
  assert.match(free.answer.reason, /: 2 phases left\. End your turn .*: Phase 3: Step 3\.$/);
  assert.deepEqual([free.run.done, free.run.counted], [2, 0]);
  assert.match(stop({ items: LIST('phase 3') }).answer.reason, /phases 3 and 4 need item 1/, '4 needs all before it');
  const start = decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan: LEFT_OUT, note: null, reportExists: false, now: NOW, planPath: PLAN_PATH });
  assert.equal(start.run.done, 2);
  const built = stop({ plan: planText({ done: 2 }).replace('Step 3', 'Step 3 (deferred 1)'), items: LIST('nothing') });
  assert.match(built.answer.reason, /every phase built, the report not written.*run dforge:verifying/);
});

test('with phases left that all wait for an item the run is told to stop, and stops at its line', () => {
  const args = { run: bound({ done: 2 }), owner: { session: 'S1' }, plan: LEFT_OUT, note: NOTE, items: LIST('phases 3, 4'), reportExists: false, now: NOW };
  const told = decideStop({ ...args, input: input({ last_assistant_message: 'Phase 2 left out.' }) });
  assert.equal(told.answer.reason, `dforge auto run of ${PLAN_PATH}: phases 3 and 4 need item 1 of its deferred.md, and no other phase is left to build. Write the note and end with \`Auto run stopped: phases 3 and 4 need item 1\`.`);
  assert.equal(told.run.state, 'on');
  const stopped = decideStop({ ...args, run: told.run, input: input({ last_assistant_message: 'Auto run stopped: phases 3 and 4 need item 1' }) });
  assert.deepEqual([stopped.answer, stopped.run.state], [null, 'stopped']);
  // The rules after a compaction hold it to no phase that waits, and to no report that cannot be written yet.
  const rules = ctx(decideStart({ ...args, input: input({ source: 'compact' }) }).answer).split('\n');
  assert.ok(rules.includes('2. Do not end your turn while a phase that can be built, or only the report, is left, and ask nothing: "phase done, shall I go on?" is no stop.'), rules.join('\n'));
});

// End to end: hook.mjs over stdin with PLUGIN_DATA and a toy outside Git.

function toy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dforge-codex-hooks-'));
  const folder = path.join(dir, 'docs/dforge/work/2026-12-19-0900-toy');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plan.md'), planText({ done: 1 }));
  fs.writeFileSync(path.join(folder, 'handoff.md'), NOTE);
  fs.mkdirSync(path.join(dir, 'data'));
  return { dir, data: path.join(dir, 'data'), plan: path.join(folder, 'plan.md'), folder };
}
function hook(t, event, payload) {
  const out = spawnSync(process.execPath, [path.join(CODEX, 'hook.mjs'), event], { input: JSON.stringify(payload), env: { ...process.env, PLUGIN_DATA: t.data }, encoding: 'utf8', timeout: 20000 });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout === '' ? null : JSON.parse(out.stdout);
}
const runsLog = t => (fs.existsSync(path.join(t.data, 'runs.log')) ? fs.readFileSync(path.join(t.data, 'runs.log'), 'utf8') : '');
const sessionFile = (t, id = 'S1') => path.join(t.data, 'runs', `${id}.json`);

test('hook.mjs end to end: start, stop, compact, interrupt and an unbound session', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  const base = { session_id: 'S1', turn_id: 'T1', transcript_path: path.join(toyDir.dir, 'rollout.jsonl'), cwd: toyDir.dir };
  const started = hook(toyDir, 'UserPromptSubmit', { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'Auto run docs/dforge/work/2026-12-19-0900-toy/plan.md (dforge:handoff).' });
  assert.match(started.hookSpecificOutput.additionalContext, /dforge's Codex hooks hold this auto run of .*plan\.md: read dforge:handoff's codex-run\.md/);
  const file = JSON.parse(fs.readFileSync(sessionFile(toyDir), 'utf8'));
  assert.equal(file.state, 'on');
  assert.equal(file.plan, toyDir.plan.replace(/\\/g, '/'));
  const owners = fs.readdirSync(path.join(toyDir.data, 'plans'));
  assert.equal(owners.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(toyDir.data, 'plans', owners[0]), 'utf8')), { session: 'S1' });
  const blocked = hook(toyDir, 'Stop', { ...base, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Phase 1 done.' });
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /2 phases left/);
  const compact = hook(toyDir, 'SessionStart', { ...base, hook_event_name: 'SessionStart', source: 'compact' });
  assert.match(compact.hookSpecificOutput.additionalContext, /after a compaction/);
  assert.equal(hook(toyDir, 'Interrupt', { ...base, hook_event_name: 'Interrupt' }), null);
  assert.equal(JSON.parse(fs.readFileSync(sessionFile(toyDir), 'utf8')).state, 'waiting');
  assert.equal(hook(toyDir, 'Stop', { ...base, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Answered.' }), null);
  // Another session in the same checkout with no start line.
  assert.equal(hook(toyDir, 'Stop', { ...base, session_id: 'S9', transcript_path: 'other.jsonl', hook_event_name: 'Stop', last_assistant_message: 'x' }), null);
  assert.equal(fs.existsSync(sessionFile(toyDir, 'S9')), false);
  const log = runsLog(toyDir);
  assert.match(log, /S1 UserPromptSubmit start /);
  assert.match(log, /S1 Stop block: 2 phases left/);
  assert.match(log, /S1 Interrupt waiting/);
  assert.doesNotMatch(log, /S9/);
});

test("hook.mjs reads the plan's deferred.md", t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.writeFileSync(toyDir.plan, LEFT_OUT);
  fs.writeFileSync(path.join(toyDir.folder, 'deferred.md'), LIST('phases 3, 4'));
  const base = { session_id: 'S1', turn_id: 'T1', transcript_path: path.join(toyDir.dir, 'rollout.jsonl'), cwd: toyDir.dir };
  hook(toyDir, 'UserPromptSubmit', { ...base, prompt: 'Auto run docs/dforge/work/2026-12-19-0900-toy/plan.md (dforge:handoff).' });
  assert.match(hook(toyDir, 'Stop', { ...base, last_assistant_message: 'x' }).reason, /phases 3 and 4 need item 1/);
});

test('hook.mjs: a refused start is a line in runs.log and writes no session file', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.writeFileSync(toyDir.plan, planText({ approved: '-' }));
  const out = hook(toyDir, 'UserPromptSubmit', { session_id: 'S1', turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, hook_event_name: 'UserPromptSubmit', prompt: `Auto run ${toyDir.plan} (dforge:handoff).` });
  assert.equal(out.hookSpecificOutput.additionalContext, 'Auto run not started: Not approved.');
  assert.match(runsLog(toyDir), /Auto run not started: Not approved\./);
  assert.equal(fs.existsSync(sessionFile(toyDir)), false);
});

test('hook.mjs F5: a start line for a plan with a report writes no session file and no owner record', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.writeFileSync(toyDir.plan, planText({ done: 3 }));
  fs.writeFileSync(path.join(toyDir.folder, 'verify.md'), '# Report\n');
  const out = hook(toyDir, 'UserPromptSubmit', { session_id: 'S1', turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, hook_event_name: 'UserPromptSubmit', prompt: `Auto run ${toyDir.plan} (dforge:handoff).` });
  assert.equal(out.hookSpecificOutput.additionalContext, 'Auto run not started: It has a report.');
  assert.match(runsLog(toyDir), /Auto run not started: It has a report\./);
  assert.equal(fs.existsSync(sessionFile(toyDir)), false);
  assert.equal(fs.existsSync(path.join(toyDir.data, 'plans')), false);
});

test('hook.mjs: a refused start before the data folder exists still answers, and makes the folder for runs.log (F3)', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.rmSync(toyDir.data, { recursive: true });
  fs.writeFileSync(toyDir.plan, planText({ approved: '-' }));
  const out = hook(toyDir, 'UserPromptSubmit', { session_id: 'S1', turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, hook_event_name: 'UserPromptSubmit', prompt: `Auto run ${toyDir.plan} (dforge:handoff).` });
  assert.equal(out?.hookSpecificOutput?.additionalContext, 'Auto run not started: Not approved.');
  assert.match(runsLog(toyDir), /Auto run not started: Not approved\./);
});

test('hook.mjs: a broken session file and a missing plan give a line in runs.log, exit 0 and nothing on stdout', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(toyDir.data, 'runs'));
  fs.writeFileSync(sessionFile(toyDir), '{ broken');
  assert.equal(hook(toyDir, 'Stop', { session_id: 'S1', turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, hook_event_name: 'Stop', last_assistant_message: 'x' }), null);
  assert.match(runsLog(toyDir), /S1 Stop error: /);
  fs.writeFileSync(sessionFile(toyDir), JSON.stringify(bound({ plan: path.join(toyDir.dir, 'gone/plan.md').replace(/\\/g, '/'), transcript: 'r.jsonl' })));
  assert.equal(hook(toyDir, 'Stop', { session_id: 'S1', turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, hook_event_name: 'Stop', last_assistant_message: 'x' }), null);
  assert.match(runsLog(toyDir), /S1 Stop error: .*gone\/plan\.md cannot be read/);
});

test('finding: hook.mjs answers a start line that names a folder, and takes a plan.md in a folder of plans/', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  const send = prompt => hook(toyDir, 'UserPromptSubmit', { session_id: 'S1', turn_id: 'T1', cwd: toyDir.dir, hook_event_name: 'UserPromptSubmit', prompt });
  const folder = toyDir.folder.replace(/\\/g, '/');
  assert.equal(send(`Auto run ${folder} (dforge:handoff).`)?.hookSpecificOutput.additionalContext, `Auto run not started: ${folder} cannot be read.`);
  assert.equal(fs.existsSync(sessionFile(toyDir)), false);
  const plans = path.join(toyDir.dir, 'docs/dforge/plans/2026-12-18-ui');
  fs.mkdirSync(plans, { recursive: true });
  fs.writeFileSync(path.join(plans, 'plan.md'), planText({ done: 3 }));
  fs.writeFileSync(path.join(plans, 'handoff.md'), NOTE);
  assert.match(send('Auto run docs/dforge/plans/2026-12-18-ui/plan.md (dforge:handoff).').hookSpecificOutput.additionalContext, /the note is .*\/2026-12-18-ui\/handoff\.md\.$/);
  // The report there is found: one that cannot be read keeps the run, a read one ends it; no transcript path is given.
  const stop = () => hook(toyDir, 'Stop', { session_id: 'S1', turn_id: 'T1', cwd: toyDir.dir, hook_event_name: 'Stop', last_assistant_message: 'x' });
  fs.writeFileSync(path.join(plans, 'verify.md'), '# Report\n');
  assert.match(stop().reason, /the report not read: No "## Asked items" table/);
  fs.writeFileSync(path.join(plans, 'verify.md'), '# Report\n\n## Asked items\n\n| # | Asked | Result | Check |\n|---|---|---|---|\n| 1 | a toy | done and checked | seen |\n');
  assert.equal(stop(), null);
  assert.equal(JSON.parse(fs.readFileSync(sessionFile(toyDir), 'utf8')).state, 'finished');
});

// ---- A file that another program holds, and one that a crash cut short (plan 2026-12-22-2340-where-data-lives) ----

/** The session `id` holds an auto run of the toy's plan. */
function holds(toyDir, id = 'S1') {
  const plan = toyDir.plan.replace(/\\/g, '/');
  const { note, report } = placeOfPlan(plan);
  fs.mkdirSync(path.join(toyDir.data, 'runs'), { recursive: true });
  fs.writeFileSync(sessionFile(toyDir, id), JSON.stringify(bound({ session: id, plan, note, report, transcript: 'r.jsonl', counted: 3, done: 1 })));
}
const event = (toyDir, id, over) => ({ session_id: id, turn_id: 'T1', transcript_path: 'r.jsonl', cwd: toyDir.dir, ...over });
const ends = (toyDir, id = 'S1') => hook(toyDir, 'Stop', event(toyDir, id, { hook_event_name: 'Stop', last_assistant_message: 'Phase 2 is under way.' }));
const writes = (toyDir, prompt, id = 'S1') => ctx(hook(toyDir, 'UserPromptSubmit', event(toyDir, id, { hook_event_name: 'UserPromptSubmit', prompt })));
const startsRun = (toyDir, id) => writes(toyDir, `Auto run ${toyDir.plan} (dforge:handoff).`, id);
const recordOf = (toyDir, id) => JSON.parse(fs.readFileSync(sessionFile(toyDir, id), 'utf8'));
// Its record can be read, and has no room in its name for the file that is written beside it: no system takes that.
const NO_ROOM = 'S'.repeat(248);

test('hook.mjs: a record that cannot be written costs a record and not the answer (A3.21, B3.80, H3.24)', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir, NO_ROOM);
  assert.match(ends(toyDir, NO_ROOM)?.reason ?? '', /2 phases left/);
  assert.equal(recordOf(toyDir, NO_ROOM).counted, 3);
  // Both are told: what was decided, and what was not kept of it.
  assert.match(runsLog(toyDir), / Stop error: .*\n.* Stop block: 2 phases left/);
});

test('hook.mjs: a start that cannot be written down says so, and holds nothing (H3.24)', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  assert.equal(startsRun(toyDir, NO_ROOM), 'Auto run not started: its record could not be written. Send the line again.');
  assert.equal(fs.existsSync(sessionFile(toyDir, NO_ROOM)), false);
  assert.match(runsLog(toyDir), /Auto run not started: its record could not be written\./);
  assert.doesNotMatch(runsLog(toyDir), / start /);
});

for (const [what, text] of [['cut short', '{\n  "session": "S1",\n  "pl'], ['empty', ''], ['zeros', '\0'.repeat(300)]]) {
  test(`hook.mjs: a start line is answered beside a file of its own that is ${what}, and writes it anew (A3.17)`, t => {
    const toyDir = toy();
    t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
    holds(toyDir);
    fs.writeFileSync(sessionFile(toyDir), text);
    assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/);
    assert.equal(recordOf(toyDir).state, 'on');
    assert.equal(ends(toyDir)?.decision, 'block');
    // The plan's owner record, which every session that starts it reads.
    const [owner] = fs.readdirSync(path.join(toyDir.data, 'plans')).map(name => path.join(toyDir.data, 'plans', name));
    fs.writeFileSync(owner, text);
    assert.equal(ends(toyDir)?.decision, 'block');
    assert.match(startsRun(toyDir, 'S2') ?? '', /hooks hold this auto run/);
    assert.deepEqual(JSON.parse(fs.readFileSync(owner, 'utf8')), { session: 'S2' });
    assert.match(runsLog(toyDir), /S1 UserPromptSubmit error: .*S1\.json cannot be read and counts as none/);
  });
}

test('hook.mjs: in a session whose file is cut short the owner is told once that no run is held, and how one goes on (A3.17)', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir);
  fs.writeFileSync(sessionFile(toyDir), '{ "session": "S1", "pl');
  const said = writes(toyDir, 'go on') ?? '';
  assert.match(said, /cannot read .*S1\.json/);
  assert.match(said, /`Auto run <the plan's path> \(dforge:handoff\)\.`/);
  // What stood in it is kept, and the next prompt finds a session with no run.
  assert.deepEqual(fs.readdirSync(path.join(toyDir.data, 'runs')), ['S1.json.broken']);
  assert.equal(writes(toyDir, 'And the tests?'), null);
  // A sub-agent's prompt is not the owner's.
  fs.writeFileSync(sessionFile(toyDir), '{');
  assert.equal(hook(toyDir, 'UserPromptSubmit', event(toyDir, 'S1', { agent_id: 'A1', prompt: 'Read the plan.' })), null);
});

test('hook.mjs: a log that cannot be written takes no answer away, beside a broken file too', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(toyDir.data, 'runs.log'));
  holds(toyDir);
  assert.equal(ends(toyDir)?.decision, 'block');
  fs.writeFileSync(sessionFile(toyDir), '{');
  assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/);
});

// Only Windows refuses to replace, or to read, a file that another program has open.
const ON_WINDOWS = { skip: process.platform !== 'win32' && 'no other system refuses it' };
/** A program that ends by itself, once it has said that it has the file. */
async function holder(command, args) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const isOver = new Promise(done => child.once('close', done));
  await Promise.race([new Promise(done => child.stdout.once('data', done)), isOver]);
  return { isOver };
}
/** A program has a file for itself for `ms`, as an editor or a scanner may. */
const locks = (file, ms) => holder('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [IO.File]::Open('${file}', 'Open', 'ReadWrite', 'None'); 'locked'; Start-Sleep -Milliseconds ${ms}; $f.Close()`]);

test('hook.mjs: a record that another program reads for a moment is replaced once it lets go (A3.21)', ON_WINDOWS, async t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir);
  const runs = path.join(toyDir.data, 'runs');
  // It lets go a moment after the first try, which it knows by the file that is to take the record's place; after ten seconds in any case.
  const reads = `const fs = require('node:fs'); const [file, folder] = process.argv.slice(1);
    const rest = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    const open = fs.openSync(file, 'r'); console.log('open');
    for (let i = 0; i < 1000 && !fs.readdirSync(folder).some(name => name.endsWith('.tmp')); i += 1) rest(10);
    rest(60); fs.closeSync(open);`;
  const { isOver } = await holder(process.execPath, ['-e', reads, sessionFile(toyDir), runs]);
  assert.equal(ends(toyDir)?.decision, 'block');
  await isOver;
  assert.equal(recordOf(toyDir).counted, 4);
  assert.deepEqual(fs.readdirSync(runs), ['S1.json']);
  assert.doesNotMatch(runsLog(toyDir), /error/);
});

test('hook.mjs: a record that another program keeps open costs one count, and nothing is left beside it (H3.24)', ON_WINDOWS, t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir);
  const open = fs.openSync(sessionFile(toyDir), 'r');
  t.after(() => fs.closeSync(open));
  assert.equal(ends(toyDir)?.decision, 'block');
  assert.equal(recordOf(toyDir).counted, 3);
  assert.deepEqual(fs.readdirSync(path.join(toyDir.data, 'runs')), ['S1.json']);
  assert.match(runsLog(toyDir), / Stop error: E[A-Z]+: /);
});

test('hook.mjs: a plan that another program has for itself for a moment is read once it lets go (B3.80)', ON_WINDOWS, async t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir);
  const { isOver } = await locks(toyDir.plan, 400);
  assert.match(ends(toyDir)?.reason ?? '', /2 phases left/);
  await isOver;
});

test('hook.mjs: a record that another program has for itself is not taken for a broken one', ON_WINDOWS, async t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  holds(toyDir);
  const { isOver } = await locks(sessionFile(toyDir), 1500);
  assert.equal(writes(toyDir, 'What phase are you on?'), null);
  await isOver;
  assert.deepEqual(fs.readdirSync(path.join(toyDir.data, 'runs')), ['S1.json']);
  assert.match(runsLog(toyDir), /S1\.json cannot be read and counts as none: E[A-Z]+/);
  assert.match(writes(toyDir, 'What phase are you on?') ?? '', /The run waits until they write go on/);
});

// ---- Beside an auto run of Claude Code's in the same checkout (plan 2026-12-22-2340-where-data-lives, D13: A3.12, B3.51) ----

const HOUR = 3_600_000;
const THEIRS = 'docs/dforge/work/2026-12-19-1000-other/plan.md';
const STOP_FIRST = 'Stop it there first, with /dforge:cockpit stop, then send the line again.';
/** The record of such a run as the cockpit keeps it, stamped at `now`. */
const claudeRun = (now, over = {}) => ({ ...newRun({ plan: THEIRS, owner: 'c1', now, planned: 3, phasesDone: 0, head: 'abc1234', ownerFiles: [] }), sessions: [{ id: 'c0', startedAt: now - 2 * HOUR }, { id: 'c1', startedAt: now - HOUR }], ...over });
const LIMIT = now => ({ state: 'stopped', kind: 'limit', limit: 'five_hour', auto: true, waitsIn: 'c1', resetsAt: now + HOUR + 20 * 60_000 });

test('a Codex run does not start beside one of Claude Code that is on or goes on by itself: which, since when, and how to stop it', () => {
  const now = Date.parse(NOW);
  const says = over => refuseBeside({ record: claudeRun(now, over) }, now);
  const since = `, since ${timeWords(now - 2 * HOUR, now)}`;
  assert.equal(says(), `An auto run of ${THEIRS} is on in this checkout in Claude Code${since}. ${STOP_FIRST}`);
  assert.equal(says({ state: 'waiting', waitingFor: 'you' }), says());
  assert.equal(says({ sessions: [{ id: 'c1' }] }), says().replace(since, ''));
  assert.equal(says(LIMIT(now)), `An auto run of ${THEIRS} is on in this checkout in Claude Code${since}: it waits for the 5-hour limit and goes on by itself in 1h20m. ${STOP_FIRST}`);
  // A full context goes on by itself within the minute.
  assert.equal(says({ state: 'stopped', kind: 'context', auto: true }), says());
  // Stopped, its session may still be writing: what it changes until its turn ends would be nobody's.
  assert.equal(says({ state: 'stopped', kind: 'owner', isTurnOn: true }), `The auto run of ${THEIRS} was stopped in Claude Code, and its last session still finishes its turn in this checkout. Send the line again once that has ended.`);
  for (const [what, over] of [
    ['stopped', { state: 'stopped', kind: 'owner' }],
    ['finished', { state: 'finished' }],
    ['of a session that is gone', { stampedAt: now - 4 * 60_000 }],
    ['a wait of one that is gone', { ...LIMIT(now), stampedAt: now - 4 * 60_000 }],
    ['a turn of one that is gone', { state: 'stopped', kind: 'owner', isTurnOn: true, stampedAt: now - 4 * 60_000 }],
    ['no record at all', { sessions: 'none' }],
  ]) assert.equal(says(over), null, what);
  assert.equal(refuseBeside({ record: null }, now), null);
});

test('a record that cannot be read counts as a live run for three minutes after it was last written: a live one is stamped each minute', () => {
  const now = Date.parse(NOW);
  const path = 'D:/repo/.dforge/runs/main.json';
  const says = writtenAt => refuseBeside({ path, writtenAt }, now);
  assert.equal(says(now - 60_000), `${path} cannot be read and was written a moment ago, so an auto run of Claude Code may be on in this checkout. Three minutes will tell: send the line again then.`);
  assert.equal(says(now - 4 * 60_000), null);
});

test('a start refused beside a run of Claude Code binds nothing, and makes a run in hand wait; what the plan itself refuses comes first', () => {
  const beside = { record: claudeRun(Date.parse(NOW)) };
  const why = refuseBeside(beside, Date.parse(NOW));
  const start = over => decidePrompt({ input: input({ prompt: `Auto run ${PLAN_PATH} (dforge:handoff).` }), run: null, owner: null, plan: planText(), note: null, reportExists: false, now: NOW, planPath: PLAN_PATH, beside, ...over });
  assert.deepEqual([start().run, start().owner, ctx(start().answer), start().log], [null, null, `Auto run not started: ${why}`, `Auto run not started: ${why}`]);
  const inHand = start({ run: bound() });
  assert.deepEqual([inHand.run.state, ctx(inHand.answer)], ['waiting', `Auto run not started: ${why} The auto run of ${PLAN_PATH} waits until the owner writes go on.`]);
  assert.equal(ctx(start({ plan: planText({ approved: '-' }) }).answer), 'Auto run not started: Not approved.');
});

/** A path as the disk names it, forward slashes. */
const real = at => fs.realpathSync.native(at).replace(/\\/g, '/');
/** What the cockpit keeps of the runs in the checkout at `root`, whose main checkout is at `main`: the file's path. */
function keepsRuns(root, text, main = root) {
  const file = runsFile(real(main), checkoutName(real(main), real(root)));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}
const live = () => JSON.stringify({ run: claudeRun(Date.now()), aside: {} });
const HELD_BACK = /^Auto run not started: An auto run of \S+2026-12-19-1000-other\/plan\.md is on in this checkout in Claude Code, since \d\d:\d\d/;

test('hook.mjs reads what the cockpit keeps of the auto runs in the checkout before it starts one (D13)', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(toyDir.dir, '.git'));
  const file = keepsRuns(toyDir.dir, live());
  assert.match(startsRun(toyDir) ?? '', HELD_BACK);
  assert.deepEqual([fs.existsSync(sessionFile(toyDir)), fs.existsSync(path.join(toyDir.data, 'plans'))], [false, false]);
  assert.match(runsLog(toyDir), /S1 UserPromptSubmit Auto run not started: An auto run of /);
  // Zeros, as a power cut leaves them: fresh ones count as a live run, and once nobody has written there for three minutes nobody is at work.
  fs.writeFileSync(file, '\0'.repeat(400));
  assert.match(startsRun(toyDir) ?? '', /^Auto run not started: .*main\.json cannot be read and was written a moment ago/);
  const then = new Date(Date.now() - 4 * 60_000);
  fs.utimesSync(file, then, then);
  assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/);
  // Dismissed: the file is there and holds none. A run set aside is a stopped one.
  fs.writeFileSync(file, JSON.stringify({ run: null, aside: { [THEIRS]: claudeRun(Date.now(), { state: 'stopped', kind: 'owner' }) } }));
  assert.match(startsRun(toyDir, 'S2') ?? '', /hooks hold this auto run/);
});

test('hook.mjs: a record in the middle of its writing is read once it is whole (D13)', async t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(toyDir.dir, '.git'));
  const whole = JSON.stringify({ run: claudeRun(Date.now(), { state: 'stopped', kind: 'owner' }), aside: {} });
  const file = keepsRuns(toyDir.dir, whole.slice(0, 200));
  const { isOver } = await holder(process.execPath, ['-e', "console.log('half'); setTimeout(() => require('node:fs').writeFileSync(process.argv[1], process.argv[2]), 200)", file, whole]);
  assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/);
  await isOver;
});

test('hook.mjs: each checkout is asked for its own runs, wherever its main one keeps them (D2, D13)', async t => {
  const starts = (name, make) => t.test(name, () => {
    const toyDir = toy();
    const link = `${toyDir.dir}-link`;
    try {
      const { root = toyDir.dir, main = root, others = [] } = make(toyDir);
      for (const other of others) keepsRuns(other, live(), main);
      assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/, 'beside a run of another checkout');
      keepsRuns(root, live(), main);
      assert.match(startsRun(toyDir, 'S2') ?? '', HELD_BACK, 'beside one of its own');
      // Named by a path that leads there through a link, it is the same checkout.
      fs.symlinkSync(toyDir.dir, link, 'junction');
      assert.match(startsRun({ ...toyDir, plan: path.join(link, TOY_PLAN) }, 'S3') ?? '', HELD_BACK, 'through a link');
    } finally {
      if (fs.existsSync(link)) fs.unlinkSync(link);
      fs.rmSync(toyDir.dir, { recursive: true, force: true });
    }
  });
  /** The toy as a linked worktree of the repository whose shared git folder is `common`, as git makes one. */
  const linked = (toyDir, common) => {
    const own = path.join(common, 'worktrees/toy');
    fs.mkdirSync(own, { recursive: true });
    fs.writeFileSync(path.join(own, 'commondir'), '../..\n');
    fs.writeFileSync(path.join(toyDir.dir, '.git'), `gitdir: ${own.replace(/\\/g, '/')}\n`);
  };
  await starts('a linked worktree', toyDir => {
    const main = path.join(toyDir.dir, 'elsewhere');
    linked(toyDir, path.join(main, '.git'));
    return { main, others: [main] };
  });
  await starts('a worktree of a bare repository', toyDir => {
    const main = path.join(toyDir.dir, 'shop.git');
    linked(toyDir, main);
    return { main };
  });
  await starts('a submodule, or a git folder kept elsewhere', toyDir => {
    fs.mkdirSync(path.join(toyDir.dir, 'kept'), { recursive: true });
    fs.writeFileSync(path.join(toyDir.dir, '.git'), 'gitdir: ./kept\n');
    return {};
  });
  await starts('no repository', () => ({}));
  await starts('a docs/dforge that is a repository of its own', toyDir => {
    fs.mkdirSync(path.join(toyDir.dir, '.git'), { recursive: true });
    fs.mkdirSync(path.join(toyDir.dir, 'docs/dforge/.git'), { recursive: true });
    return {};
  });
});

test('hook.mjs: a plan in a folder of its repository is held back by the run of that checkout', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  const inner = path.join(toyDir.dir, 'packages/shop/docs/dforge/work/2026-12-19-0900-toy');
  fs.cpSync(toyDir.folder, inner, { recursive: true });
  fs.mkdirSync(path.join(toyDir.dir, '.git'));
  keepsRuns(toyDir.dir, live());
  assert.match(writes(toyDir, 'Auto run packages/shop/docs/dforge/work/2026-12-19-0900-toy/plan.md (dforge:handoff).') ?? '', HELD_BACK);
});

test('hook.mjs: a .git that leads nowhere holds no start back, and says so in the log', t => {
  const toyDir = toy();
  t.after(() => fs.rmSync(toyDir.dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(toyDir.dir, '.git'), 'nothing of git\n');
  assert.match(startsRun(toyDir) ?? '', /hooks hold this auto run/);
  assert.match(runsLog(toyDir), /error: .*which checkout/);
});

test('hook.mjs without PLUGIN_DATA exits 0 and prints nothing', () => {
  const env = { ...process.env };
  delete env.PLUGIN_DATA;
  const out = spawnSync(process.execPath, [path.join(CODEX, 'hook.mjs'), 'Stop'], { input: '{}', env, encoding: 'utf8', timeout: 20000 });
  assert.equal(out.status, 0);
  assert.equal(out.stdout, '');
});

test('the Codex hooks start no process: no child_process in hooks/codex', () => {
  for (const name of fs.readdirSync(CODEX).filter(one => one.endsWith('.mjs'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(CODEX, name), 'utf8'), /child_process|\bexecFile(Sync)?\(|\bspawn(Sync)?\(|process\.binding/, name);
  }
});

test('hooks.json names the four events, Interrupt with Codex\'s 3 s cap, each through node and hook.mjs', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(CODEX, 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(hooks).sort(), ['Interrupt', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  assert.equal(hooks.SessionStart[0].matcher, 'compact');
  for (const [event, [entry]] of Object.entries(hooks)) {
    const [one] = entry.hooks;
    assert.equal(one.command, `node "\${PLUGIN_ROOT}/hooks/codex/hook.mjs" ${event}`);
    assert.equal(one.timeout, event === 'Interrupt' ? 3 : 30);
  }
});
