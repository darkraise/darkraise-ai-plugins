// Acceptance checks for docs/dforge/specs/2026-12-07-auto-run-handoff-only-design.md
// in dagents (A15), the script statements (the cockpit statements are in
// plugins/dagents/tests/auto-run-handoff-only.acceptance.test.ts). Every
// expectation is a literal from the spec's text; auto-run and next-step calls
// go through runMain.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { S, beat, call, edit, git, gitRepo, json, lines, now, read, runStateFile, setup, teardown, touch, trim, write } from './auto-run-parts.mjs';

setup();
after(teardown);
const TMP = S.TMP;
const E = (extra = {}) => ({ LC_ALL: 'C', DAGENTS_BIND_WAIT: undefined, CLAUDE_PLUGIN_DATA: undefined, ...extra });

const SPEC = 'docs/dagents/specs/2026-12-07-widget-design.md';
const PLAN = 'docs/dagents/plans/2026-12-07-widget.md';
const WRITING = 'Continue dagents:writing-plans for the auto run `scripts/auto-run status` names';

// repo: a fresh repository holding the spec and a two-task plan, committed
function repo() {
  const d = fs.mkdtempSync(`${TMP}/r.`).replace(/\\/g, '/');
  fs.rmdirSync(d);
  gitRepo(d);
  write(`${d}/${SPEC}`, '# Spec\n');
  let text = `# Widget Implementation Plan\n\n**Spec:** \`${SPEC}\`\n\n`;
  text += '**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 4\n\n## Task index\n\n1. Task 1\n2. Task 2\n';
  for (const i of [1, 2]) text += `\n### Task ${i}: Task ${i}\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\nBody.\n`;
  write(`${d}/${PLAN}`, text);
  git('-C', d, 'add', '-A');
  git('-C', d, 'commit', '-q', '-m', 'plan');
  return d;
}
// ar DIR SESSION ARGS: auto-run for the session, from dir
function ar(d, s, args) {
  beat(s);
  return call(d, ['--session', s, ...args], E({ CLAUDE_CODE_SESSION_ID: s }));
}
const nextStep = (d, s, args) => call(d, args, E({ CLAUDE_CODE_SESSION_ID: s }), 'next-step');
const state = (d) => json(runStateFile(d));
const commit = (d) => git('-C', d, 'commit', '-q', '--allow-empty', '-m', 'progress');
// The fenced block under `Paste as the first prompt:` of a handoff file.
function firstPrompt(file) {
  const ls = lines(read(file));
  const open = ls.indexOf('```', ls.indexOf('Paste as the first prompt:'));
  return ls.slice(open + 1, ls.indexOf('```', open + 1)).join('\n');
}
async function ok(pending, what) {
  const r = await pending;
  assert.equal(r.status, 0, `${what}: ${r.stdout}${r.stderr}`);
  return r;
}

// started PHASE: a run of its own in that phase with a readable handoff: a
// draft handoff before a plan is attached, the plan's handoff after. The
// phase command moves a run where the case gives it what it needs; elsewhere the
// state's phase is set, since no case here exercises the workspace. A run that
// is resumed or completes tasks works on a branch of its own.
let runs = 0;
async function started(phase, { draft = null, isBranch = false } = {}) {
  const d = repo();
  const s = `s-${phase}-${++runs}`;
  const notes = `${TMP}/notes-${runs}.md`;
  write(notes, '## State\n- stopped for the test\n');
  await ok(ar(d, s, ['start', '--spec', SPEC, '--isolation', 'in-place']), 'start');
  if (phase !== 'spec') await ok(ar(d, s, ['phase', 'plan']), 'phase plan');
  let handoff;
  if (draft !== null) {
    handoff = trim((await ok(nextStep(d, s, ['--target', '--draft', draft, '--next', WRITING]), 'next-step --target')).stdout);
    await ok(nextStep(d, s, ['--notes', notes, '--draft', draft, '--next', WRITING]), 'next-step --draft');
  } else {
    await ok(ar(d, s, ['attach', '--plan', PLAN]), 'attach');
    if (isBranch || phase === 'execute') {
      git('-C', d, 'checkout', '-q', '-b', 'auto/widget');
      await ok(ar(d, s, ['setup-branch', 'auto/widget']), 'setup-branch');
    }
    if (phase === 'execute') {
      await ok(ar(d, s, ['phase', 'execute']), 'phase execute');
    } else if (phase !== 'plan') {
      edit(runStateFile(d), (v) => {
        v.phase = phase;
      });
    }
    handoff = trim((await ok(nextStep(d, s, ['--target', PLAN]), 'next-step --target')).stdout);
    await ok(nextStep(d, s, ['--notes', notes, PLAN]), 'next-step');
  }
  assert.equal(state(d).phase, phase);
  return { d, s, handoff, clear: (args = []) => ar(d, s, ['clear', ...args]) };
}
const counts = (d) => {
  const v = state(d);
  return `${v.resumes}:${v.phaseResumes}`;
};

// --- A9: a cleared session can resume the run from every phase ---
test('A9: a draft handoff clears a run in spec and in plan before attach', async () => {
  for (const [phase, draft] of [['spec', SPEC], ['plan', PLAN]]) {
    const run = await started(phase, { draft });
    assert.equal((await run.clear()).status, 0, phase);
    assert.equal(trim((await ar(run.d, run.s, ['pending'])).stdout), 'clear', phase);
    const prompt = firstPrompt(run.handoff);
    assert.equal(state(run.d).resumePrompt, prompt, phase);
    assert.ok(prompt.includes(`Continue from \`${draft}\` (the authority):`), `${phase}: ${prompt}`);
  }
});

test('A9: a plan handoff clears a run in plan, execute, final and finish', async () => {
  for (const phase of ['plan', 'execute', 'final', 'finish']) {
    const run = await started(phase);
    assert.equal((await run.clear()).status, 0, phase);
    assert.equal(trim((await ar(run.d, run.s, ['pending'])).stdout), 'clear', phase);
    const prompt = firstPrompt(run.handoff);
    assert.equal(state(run.d).resumePrompt, prompt, phase);
    assert.ok(prompt.includes(path.basename(PLAN)), `${phase}: ${prompt}`);
  }
});

// --- A10: the self-resume cap ---
for (const phase of ['spec', 'plan', 'final', 'finish']) {
  test(`A10: the third plain clear without progress stops the run (${phase})`, async () => {
    const run = await started(phase, phase === 'spec' ? { draft: SPEC } : phase === 'plan' ? { draft: PLAN } : {});
    assert.equal((await run.clear()).status, 0);
    assert.equal(state(run.d).resumes, 1);
    assert.equal((await run.clear()).status, 0);
    assert.equal(state(run.d).resumes, 2);
    const r = await run.clear();
    assert.equal(r.status, 5);
    assert.equal(trim(r.stderr), `auto-run: stopped — 3 self-resumes in ${phase} without progress`);
    assert.equal(state(run.d).active, false);
    assert.equal(state(run.d).stopped, `3 self-resumes in ${phase} without progress`);
  });
}

test('A10: progress restarts the count and the sixth plain clear stops the run', async () => {
  const run = await started('final');
  const got = [];
  for (const step of ['clear', 'clear', 'commit', 'clear', 'clear', 'commit', 'clear']) {
    if (step === 'commit') commit(run.d);
    else got.push(`${(await run.clear()).status}:${counts(run.d)}`);
  }
  assert.deepEqual(got, ['0:1:1', '0:2:2', '0:1:3', '0:2:4', '0:1:5']);
  commit(run.d);
  const r = await run.clear();
  assert.equal(r.status, 5);
  assert.equal(trim(r.stderr), 'auto-run: stopped — 6 self-resumes in final');
  assert.equal(state(run.d).active, false);
  assert.equal(state(run.d).stopped, '6 self-resumes in final');
});

test('A10: without progress is the reason when both limits are reached at once', async () => {
  const run = await started('final');
  for (const step of ['clear', 'clear', 'commit', 'clear', 'commit', 'clear', 'clear']) {
    if (step === 'commit') commit(run.d);
    else assert.equal((await run.clear()).status, 0);
  }
  assert.equal(counts(run.d), '2:5');
  const r = await run.clear();
  assert.equal(r.status, 5);
  assert.equal(state(run.d).stopped, '3 self-resumes in final without progress');
});

test('A10: a new run has counted nothing, and resume of a stopped run starts the counts again', async () => {
  const run = await started('final', { isBranch: true });
  const fields = () => {
    const v = state(run.d);
    return JSON.stringify([v.resumes, v.phaseResumes, v.resumePhase, v.progressMark]);
  };
  assert.equal(fields(), '[0,0,null,null]');
  for (const step of ['clear', 'commit', 'clear', 'commit', 'clear', 'commit', 'clear', 'commit', 'clear', 'commit']) {
    if (step === 'commit') commit(run.d);
    else assert.equal((await run.clear()).status, 0);
  }
  assert.equal((await run.clear()).status, 5);
  await ok(ar(run.d, run.s, ['resume']), 'resume');
  assert.equal(fields(), '[0,0,null,null]');
  assert.equal((await run.clear()).status, 0);
  assert.equal(counts(run.d), '1:1');
});

test('A10: a phase change restarts both counts, and clear --phase counts nothing', async () => {
  const run = await started('plan');
  await run.clear();
  await run.clear();
  assert.equal(counts(run.d), '2:2');
  edit(runStateFile(run.d), (v) => {
    v.phase = 'final';
  });
  assert.equal((await run.clear()).status, 0);
  assert.equal(`${counts(run.d)}:${state(run.d).resumePhase}`, '1:1:final');
  assert.equal((await run.clear(['--phase'])).status, 0);
  assert.equal(`${counts(run.d)}:${state(run.d).resumePhase}`, '1:1:final');
});

test('A10: execute keeps its cap and has no ceiling', async () => {
  const stopping = await started('execute');
  assert.equal((await stopping.clear()).status, 0);
  assert.equal((await stopping.clear()).status, 0);
  const r = await stopping.clear();
  assert.equal(r.status, 5);
  assert.equal(trim(r.stderr), 'auto-run: stopped — 3 self-resumes without a completed task');
  assert.equal(state(stopping.d).stopped, '3 self-resumes without a completed task');

  const working = await started('execute');
  const got = [];
  for (let i = 0; i < 7; i++) {
    await ok(ar(working.d, working.s, ['task-complete']), 'task-complete');
    got.push((await working.clear()).status);
  }
  assert.deepEqual(got, [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(state(working.d).active, true);
});

test('the progress mark names the ledger, HEAD and the newest draft', async () => {
  const run = await started('final');
  const ledger = `${run.d}/.dagents/sdd/${path.basename(PLAN, '.md')}/progress.md`;
  write(ledger, `# SDD ledger — plan: ${PLAN}\nRuling: one — why — none\nRuling: two — why — none\n`);
  const at = now() + 3600;
  touch(`${run.d}/${PLAN}`, at);
  assert.equal((await run.clear()).status, 0);
  assert.equal(state(run.d).progressMark, `3|${trim(git('-C', run.d, 'rev-parse', 'HEAD'))}|${at}`);
});
