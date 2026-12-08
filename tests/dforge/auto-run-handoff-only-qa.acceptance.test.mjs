// Acceptance checks (QA seat) for
// docs/dforge/specs/2026-12-07-auto-run-handoff-only-design.md, the script
// statements. Each expectation is a literal taken from the spec's text; the
// cockpit statements are in plugins/dforge/tests/auto-run-handoff-only-qa.acceptance.test.ts.
// Every test builds its own temporary repository; nothing touches the checkout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { PROOT, S, call, edit, env, git, gitRepo, json, lines, now, read, runStateFile, script, setup, teardown, trim, write } from './auto-run-parts.mjs';

setup();
after(teardown);
const TMP = S.TMP;
// A compaction window of 800,000 and a pinned task budget of 300,000: task
// budget 300k, hard limit 375k, final-phase limit 680k.
fs.mkdirSync(`${S.HOME}/.claude/dforge/sessions/by-id`, { recursive: true });
write(`${S.HOME}/.claude/settings.json`, '{"autoCompactWindow":800000}\n');
const E = (extra = {}) => ({ LC_ALL: 'C', DFORGE_BUDGET: '300000', DFORGE_BIND_WAIT: undefined, CLAUDE_PLUGIN_DATA: undefined, ...extra });

const SPEC = 'docs/dforge/specs/2026-12-07-widget-design.md';
const PLAN = 'docs/dforge/plans/2026-12-07-widget.md';
const LEDGER = '.dforge/sdd/2026-12-07-widget/progress.md';
const PHASES = ['spec', 'plan', 'execute', 'final', 'finish'];

function repo(tasks = 6) {
  const d = fs.mkdtempSync(`${TMP}/r.`).replace(/\\/g, '/');
  fs.rmdirSync(d);
  gitRepo(d);
  write(`${d}/${SPEC}`, '# Spec\n');
  let text = `# Widget Implementation Plan\n\n**Spec:** \`${SPEC}\`\n\n`;
  text += '**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 4\n\n## Task index\n\n';
  for (let i = 1; i <= tasks; i++) text += `${i}. Task ${i}\n`;
  for (let i = 1; i <= tasks; i++) text += `\n### Task ${i}: Task ${i}\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\nBody.\n`;
  write(`${d}/${PLAN}`, text);
  git('-C', d, 'add', '-A');
  git('-C', d, 'commit', '-q', '-m', 'plan');
  return d;
}
const beat = (sid) => write(`${S.HOME}/.claude/dforge/sessions/cockpit/${sid.replace(/[^A-Za-z0-9]/g, '-')}`, `${now()}\n`);
function ar(d, s, args, extra = {}) {
  beat(s);
  return call(d, ['--session', s, ...args], E({ CLAUDE_CODE_SESSION_ID: s, ...extra }));
}
const nextStep = (d, s, args) => call(d, args, E({ CLAUDE_CODE_SESSION_ID: s }), 'next-step');
const state = (d) => json(runStateFile(d));
const setState = (d, fn) => edit(runStateFile(d), fn);
async function ok(pending, what) {
  const r = await pending;
  assert.equal(r.status, 0, `${what}: ${r.stdout}${r.stderr}`);
  return r;
}
let runs = 0;
// A run of its own in PHASE; the phase is written into the run file for the
// budget checks. With plan: true, a plan is attached on a branch of its own.
async function started(phase, { plan = false } = {}) {
  const d = repo();
  const s = `s-${phase}-${++runs}`;
  await ok(ar(d, s, ['start', '--spec', SPEC, '--isolation', 'in-place']), 'start');
  if (plan || phase === 'execute') {
    await ok(ar(d, s, ['phase', 'plan']), 'phase plan');
    await ok(ar(d, s, ['attach', '--plan', PLAN]), 'attach');
    git('-C', d, 'checkout', '-q', '-b', 'auto/widget');
    await ok(ar(d, s, ['setup-branch', 'auto/widget']), 'setup-branch');
    if (phase === 'execute') await ok(ar(d, s, ['phase', 'execute']), 'phase execute');
  }
  if (state(d).phase !== phase) setState(d, (v) => { v.phase = phase; });
  assert.equal(state(d).phase, phase);
  return { d, s };
}
// size SESSION TOKENS CWD: the session's record and a transcript at that size
function size(sid, tokens, cwd) {
  const tp = `${TMP}/tr-${sid}.jsonl`;
  write(tp, `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5', usage: { input_tokens: tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } })}\n`);
  write(`${S.HOME}/.claude/dforge/sessions/by-id/${sid}.json`, `${JSON.stringify({ session_id: sid, transcript_path: tp, cwd })}\n`);
}
// "<status>|<line without its source>"
function ctx(d, s, tokens, args = [], extra = {}) {
  size(s, tokens, d);
  const r = script('context-size', args, { cwd: d, extra: E({ CLAUDE_CODE_SESSION_ID: s, ...extra }) });
  return `${r.status}|${body(trim(r.stdout))}`;
}
function body(out) {
  const at = out.indexOf(' — source: ');
  return at >= 0 ? out.slice(0, at) : out;
}
const lastLine = (text) => lines(trim(text)).at(-1) ?? '';
// An unbound session in a repository of its own, the control of the A1/A3 comparisons.
const control = () => ({ d: repo(), s: `s-none-${++runs}` });

const KINDS = [[], ['--final'], ['--tail', '1'], ['--tail', '2'], ['--plan'], ['--finish']];
const SIZES = [100000, 239000, 260000, 320000, 400000];

// --- A1 ---
test('A1: with a run bound, context-size and each kind print what they print with no run', async () => {
  const ctl = control();
  const seen = [];
  for (const phase of PHASES) {
    for (const kind of KINDS) {
      const run = await started(phase);
      for (const tokens of SIZES) {
        const want = ctx(ctl.d, ctl.s, tokens, kind);
        setState(run.d, (v) => { v.phase = phase; });
        const got = ctx(run.d, run.s, tokens, kind);
        assert.equal(got, want, `${phase} ${kind.join(' ')} ${tokens}`);
        seen.push(got);
      }
    }
  }
  // Literals of the attended rule at this window and budget.
  assert.equal(ctx(ctl.d, ctl.s, 320000, []), '5|budget: 320k of 300k (106%) — handoff');
  assert.equal(ctx(ctl.d, ctl.s, 320000, ['--tail', '2']), '0|budget (last 2 tasks): 320k of 300k (106%) — ok');
  assert.equal(ctx(ctl.d, ctl.s, 100000, ['--plan']), '0|budget (plan): 100k of 375k (26%) — ok');
  assert.ok(seen.some((x) => x.startsWith('5|')) && seen.some((x) => x.startsWith('0|')));
});

test('A1: a run with an unknown size says unknown, exit 3, as with no run', async () => {
  const run = await started('plan');
  fs.rmSync(`${S.HOME}/.claude/dforge/sessions/by-id/${run.s}.json`, { force: true });
  const r = script('context-size', [], { cwd: run.d, extra: E({ CLAUDE_CODE_SESSION_ID: `${run.s}-nobody` }) });
  const c = control();
  const r0 = script('context-size', [], { cwd: c.d, extra: E({ CLAUDE_CODE_SESSION_ID: `${c.s}-nobody` }) });
  assert.equal(r.status, 3);
  assert.equal(r0.status, 3);
  assert.match(trim(r.stdout), /^budget: unknown.* — unknown — /);
  assert.equal(trim(r.stdout), trim(r0.stdout));
});

// --- A2 ---
test('A2: no budget line says compact, no exit is 6, pending prints only clear, resume, switch or none', async () => {
  for (const phase of PHASES) {
    const run = await started(phase);
    for (const kind of KINDS) {
      for (const tokens of [100000, 320000, 400000, 700000]) {
        size(run.s, tokens, run.d);
        const r = script('context-size', kind, { cwd: run.d, extra: E({ CLAUDE_CODE_SESSION_ID: run.s }) });
        assert.notEqual(r.status, 6, `${phase} ${kind} ${tokens}`);
        assert.ok(!/\bcompact\b/i.test(r.stdout), r.stdout);
        assert.match(trim((await ar(run.d, run.s, ['pending'])).stdout), /^(clear|resume|switch|none)$/);
      }
    }
  }
});

// --- A3 ---
async function executeRun() {
  const run = await started('execute');
  return run;
}
function ledger(d, done, openTask) {
  let text = `# SDD ledger — plan: ${PLAN}\n`;
  for (let i = 1; i <= done; i++) text += `Task ${i}: complete (commit abc123${i})\n`;
  if (openTask) text += `Task ${openTask}: implementer inline (assigned; base ${trim(git('-C', d, 'rev-parse', '--short', 'HEAD'))})\n`;
  write(`${d}/${LEDGER}`, text);
}
const CP = 'done: x; verified: y; remaining: none; discovered: none; assumptions: none';
function brief(d, s, tokens, task, extra = {}) {
  size(s, tokens, d);
  const r = script('task-brief', [PLAN, String(task)], { cwd: d, extra: E({ CLAUDE_CODE_SESSION_ID: s, ...extra }) });
  return body(lastLine(r.stdout));
}
function close(d, s, tokens, task, extra = {}) {
  size(s, tokens, d);
  ledger(d, task - 1, task);
  const r = script('task-close', [PLAN, String(task), CP], { cwd: d, extra: E({ CLAUDE_CODE_SESSION_ID: s, ...extra }) });
  return body(lastLine(r.stdout));
}
test('A3: a run bound in execute: the plain task line hands off at the limit less 20% of the budget', async () => {
  const run = await executeRun();
  const ctl = control();
  for (const [tokens, want] of [[240000, 'handoff'], [239000, 'ok'], [250000, 'handoff'], [200000, 'ok']]) {
    for (const [name, fn] of [['task-brief', (d, s, t) => brief(d, s, t, 1)], ['task-close', (d, s, t) => close(d, s, t, 2)]]) {
      assert.match(fn(run.d, run.s, tokens), new RegExp(`^budget: ${Math.round(tokens / 1000)}k of 300k \\(\\d+%\\) — ${want}$`), `${name} ${tokens}`);
    }
  }
  assert.equal(brief(ctl.d, ctl.s, 240000, 1), 'budget: 240k of 300k (80%) — ok', 'task-brief: no run bound');
  // With no run bound task-close prints no budget line of its own; if it prints one, it says ok.
  const noRun = close(ctl.d, ctl.s, 240000, 2);
  assert.ok(!/budget:.*handoff/.test(noRun), `task-close: no run bound: ${noRun}`);
  assert.equal(brief(run.d, run.s, 240000, 1), 'budget: 240k of 300k (80%) — handoff');
});

test('A3: in relaxed mode the boundary is the final-phase limit less 20% of the task budget', async () => {
  const run = await executeRun();
  write(`${S.HOME}/.dforge/config.json`, '{"handoffMode":"relaxed"}\n');
  try {
    const x = { DFORGE_NO_SETTINGS: undefined };
    // The boundary is the final-phase limit (680k) less 20% of the task budget; the
    // spec does not say which task budget a relaxed run reads (300k pinned: 620k,
    // 604k computed: 560k), so only sizes on one side of both readings are pinned.
    assert.match(brief(run.d, run.s, 540000, 1, x), /— ok$/);
    assert.match(brief(run.d, run.s, 620000, 1, x), /— handoff$/);
    assert.match(brief(run.d, run.s, 679000, 1, x), /— handoff$/);
    const c = control();
    assert.match(brief(c.d, c.s, 620000, 1, x), /— ok$/);
  } finally {
    fs.rmSync(`${S.HOME}/.dforge/config.json`, { force: true });
  }
});

// --- A4 ---
test('A4: a run in strict mode has no early boundary for a --tail or --final line', async () => {
  for (const kind of [['--tail', '2'], ['--tail', '1'], ['--final']]) {
    for (const tokens of [240000, 260000, 320000, 370000]) {
      const run = await executeRun();
      const line = ctx(run.d, run.s, tokens, kind, { DFORGE_BUDGET_CALLER: 'task-close:3' });
      assert.match(line, /^0\|budget .*— ok$/, `${kind} ${tokens}: ${line}`);
    }
    const run = await executeRun();
    assert.match(ctx(run.d, run.s, 380000, kind, { DFORGE_BUDGET_CALLER: 'task-close:3' }), /^5\|.*— handoff$/);
  }
  // The last two tasks of the plan, through task-brief: the tail line says ok past the task budget.
  const run = await executeRun();
  ledger(run.d, 4);
  assert.equal(brief(run.d, run.s, 320000, 5), 'budget (last 2 tasks): 320k of 300k (106%) — ok');
  assert.equal(brief(run.d, run.s, 260000, 5), 'budget (last 2 tasks): 260k of 300k (86%) — ok');
});

// --- A5 ---
test('A5: printing a budget line leaves the run pending as it was', async () => {
  for (const pending of ['switch', 'resume', 'clear']) {
    for (const phase of ['plan', 'execute', 'final', 'finish']) {
      const run = await started(phase);
      setState(run.d, (v) => { v.pending = pending; });
      for (const kind of KINDS) {
        for (const tokens of [100000, 260000, 320000, 400000]) {
          ctx(run.d, run.s, tokens, kind);
          assert.equal(state(run.d).pending, pending, `${pending} ${phase} ${kind} ${tokens}`);
        }
      }
      if (phase === 'execute') {
        brief(run.d, run.s, 400000, 1);
        close(run.d, run.s, 400000, 2);
        assert.equal(state(run.d).pending, pending, `${pending} task lines`);
      }
      const r = await ar(run.d, run.s, ['ruling', 'add', 'a ruling']);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(state(run.d).pending, pending, `${pending} ${phase} ruling add`);
      assert.equal(trim((await ar(run.d, run.s, ['pending'])).stdout), pending);
    }
  }
});

// --- A6 ---
test('A6: auto-run after-compact and due are unknown subcommands, and the usage names neither', async () => {
  const run = await started('plan');
  const c = control();
  for (const [d, s] of [[run.d, run.s], [c.d, c.s]]) {
    for (const sub of ['after-compact', 'due']) {
      const r = await ar(d, s, [sub]);
      assert.equal(r.status, 2, `${sub}: ${r.stdout}${r.stderr}`);
    }
  }
  for (const args of [['--help'], ['help'], ['nonesuch']]) {
    const r = spawnSync('bash', [`${PROOT}/scripts/auto-run`, ...args], { cwd: run.d, env: { ...env(E({ CLAUDE_CODE_SESSION_ID: run.s })), PWD: run.d }, encoding: 'utf8', timeout: 60000 });
    const text = r.stdout + r.stderr;
    assert.ok(/usage: auto-run/.test(text), `${args}: ${text}`);
    assert.ok(!/after-compact/.test(text), `${args}: ${text}`);
    assert.ok(!/\bdue\b/.test(text), `${args}: ${text}`);
    assert.ok(!/regime/i.test(text), `${args}: ${text}`);
  }
});

// --- A19 ---
test('A19: the line auto-run prints takes the kind of the run phase', async () => {
  const sizes = [100000, 320000, 400000];
  for (const tokens of sizes) {
    for (const [phase, kind] of [['spec', ['--plan']], ['plan', ['--plan']], ['final', ['--final']], ['finish', ['--finish']]]) {
      const run = await started(phase);
      const want = ctx(run.d, run.s, tokens, kind);
      size(run.s, tokens, run.d);
      const r = await ar(run.d, run.s, ['ruling', 'add', 'x']);
      assert.equal(`${r.status === 0 ? '' : r.status}`, '', r.stderr);
      assert.equal(body(lastLine(r.stdout)), want.split('|')[1], `${phase} ${tokens}: ${r.stdout}`);
      assert.equal(state(run.d).phase, phase);
    }
  }
});

test('A19: in execute the line takes the kind the attached plan remaining tasks give and never moves the phase', async () => {
  for (const [done, kind] of [[0, []], [3, []], [4, ['--tail', '2']], [5, ['--tail', '1']]]) {
    for (const tokens of [100000, 260000, 320000, 400000]) {
      const run = await executeRun();
      ledger(run.d, done);
      const want = ctx(run.d, run.s, tokens, kind);
      size(run.s, tokens, run.d);
      const r = await ar(run.d, run.s, ['ruling', 'add', 'x']);
      assert.equal(body(lastLine(r.stdout)), want.split('|')[1], `${done} ${tokens}: ${r.stdout}`);
      assert.equal(state(run.d).phase, 'execute');
    }
  }
  // The same verdict as the --tail line in the last two tasks, and ok where plain says handoff.
  const run = await executeRun();
  ledger(run.d, 4);
  size(run.s, 320000, run.d);
  const r = await ar(run.d, run.s, ['ruling', 'add', 'x']);
  assert.equal(body(lastLine(r.stdout)), 'budget (last 2 tasks): 320k of 300k (106%) — ok');
  // Every task complete: the final kind, and the phase stays execute.
  ledger(run.d, 6);
  const r2 = await ar(run.d, run.s, ['ruling', 'add', 'y']);
  assert.equal(body(lastLine(r2.stdout)), 'budget (final): 320k of 300k (106%) — ok');
  assert.equal(state(run.d).phase, 'execute');
});

// --- handoff files and clears ---
const WRITING = 'Continue dforge:writing-plans for the auto run `scripts/auto-run status` names';
let notesN = 0;
// Writes the handoff a cleared session resumes from: a draft before a plan is
// attached, the plan's handoff after. Returns the handoff file's path.
async function handoffFor(run, draft) {
  const notes = `${TMP}/notes-${++notesN}.md`;
  write(notes, '## State\n- stopped for the test\n');
  if (draft) {
    const file = trim((await ok(nextStep(run.d, run.s, ['--target', '--draft', draft, '--next', WRITING]), 'next-step --target')).stdout);
    await ok(nextStep(run.d, run.s, ['--notes', notes, '--draft', draft, '--next', WRITING]), 'next-step --draft');
    return file;
  }
  const file = trim((await ok(nextStep(run.d, run.s, ['--target', PLAN]), 'next-step --target')).stdout);
  await ok(nextStep(run.d, run.s, ['--notes', notes, PLAN]), 'next-step');
  return file;
}
function firstPrompt(file) {
  const ls = lines(read(file));
  const open = ls.indexOf('```', ls.indexOf('Paste as the first prompt:'));
  return ls.slice(open + 1, ls.indexOf('```', open + 1)).join('\n');
}
// A run in PHASE with its handoff written: drafts for spec and an unattached plan.
async function handedOff(phase, { attached = phase !== 'spec' && phase !== 'plan' } = {}) {
  const run = await started(phase, { plan: attached });
  const draft = attached ? null : phase === 'spec' ? SPEC : PLAN;
  run.handoff = await handoffFor(run, draft);
  run.clear = (args = []) => ar(run.d, run.s, ['clear', ...args]);
  return run;
}
const commit = (d) => git('-C', d, 'commit', '-q', '--allow-empty', '-m', 'progress');

// --- A7 ---
test('A7: compacted --seconds N counts one compaction, N seconds and one log row, and changes nothing else', async () => {
  for (const pending of ['none', 'clear', 'resume', 'switch']) {
    const run = await started('execute');
    setState(run.d, (v) => {
      v.pending = pending === 'none' ? null : pending;
      v.failures = 2;
    });
    const before = state(run.d);
    const logBefore = lines(trim((await ar(run.d, run.s, ['log'])).stdout)).length;
    const r = await ar(run.d, run.s, ['compacted', '--seconds', '37']);
    assert.equal(r.status, 0, r.stderr);
    const after = state(run.d);
    assert.equal(after.compactions, (before.compactions ?? 0) + 1);
    assert.equal(after.totals.compactionSeconds, (before.totals?.compactionSeconds ?? 0) + 37);
    assert.equal(lines(trim((await ar(run.d, run.s, ['log'])).stdout)).length, logBefore + 1, 'one row in the log');
    const strip = (v) => {
      const c = JSON.parse(JSON.stringify(v));
      delete c.compactions;
      if (c.totals) delete c.totals.compactionSeconds;
      return c;
    };
    const a = strip(after);
    const b = strip(before);
    assert.equal(a.failures, 2);
    assert.equal(a.pending, b.pending);
    assert.equal(a.pending ?? null, pending === 'none' ? null : pending);
    for (const k of Object.keys(b)) {
      if (['updated', 'updatedAt', 'lastActivity', 'log'].includes(k)) continue;
      assert.deepEqual(a[k], b[k], `${pending}: ${k} changed`);
    }
    assert.equal(trim((await ar(run.d, run.s, ['pending'])).stdout), pending);
    for (let i = 2; i <= 4; i++) {
      const again = await ar(run.d, run.s, ['compacted', '--seconds', '5']);
      assert.equal(again.status, 0, `call ${i}: ${again.stderr}`);
    }
    const last = state(run.d);
    assert.equal(last.compactions, (before.compactions ?? 0) + 4);
    assert.equal(last.totals.compactionSeconds, (before.totals?.compactionSeconds ?? 0) + 37 + 15);
    assert.equal(last.failures, 2);
    const counters = trim((await ar(run.d, run.s, ['counters'])).stdout);
    assert.match(counters, new RegExp(`^compactions: ${last.compactions} \\(${last.totals.compactionSeconds} s\\)$`, 'm'));
  }
});

// --- A9 ---
for (const [phase, attached] of [['spec', false], ['plan', false], ['plan', true], ['execute', true], ['final', true], ['finish', true]]) {
  test(`A9: auto-run clear after the handoff files: exit 0 and pending clear (${phase}${phase === 'plan' ? (attached ? ', attached' : ', no plan') : ''})`, async () => {
    const run = await handedOff(phase, { attached });
    const r = await run.clear();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.equal(trim((await ar(run.d, run.s, ['pending'])).stdout), 'clear');
    assert.ok(firstPrompt(run.handoff).length > 0, 'the handoff has a first prompt');
  });
}

// --- A10 ---
const stoppedText = async (run) => {
  const r = await ar(run.d, run.s, ['status']);
  return r.stdout + r.stderr;
};
for (const phase of ['spec', 'plan', 'final', 'finish']) {
  test(`A10: the third plain clear without progress stops the run (${phase})`, async () => {
    const run = await handedOff(phase);
    assert.equal((await run.clear()).status, 0);
    assert.equal((await run.clear()).status, 0);
    const r = await run.clear();
    assert.equal(r.status, 5);
    assert.ok((r.stdout + r.stderr).includes(`3 self-resumes in ${phase} without progress`), r.stdout + r.stderr);
    assert.equal(state(run.d).active, false);
    assert.ok((await stoppedText(run)).includes(`3 self-resumes in ${phase} without progress`) || state(run.d).stopped === `3 self-resumes in ${phase} without progress`);
  });
}

test('A10: progress between two clears restarts the count; the sixth plain clear stops the run whatever happened', async () => {
  const run = await handedOff('final');
  const got = [];
  for (const step of ['clear', 'clear', 'commit', 'clear', 'clear', 'commit', 'clear', 'commit']) {
    if (step === 'commit') commit(run.d);
    else got.push((await run.clear()).status);
  }
  assert.deepEqual(got, [0, 0, 0, 0, 0], 'five clears with progress between: none stops the run');
  const r = await run.clear();
  assert.equal(r.status, 5);
  assert.ok((r.stdout + r.stderr).includes('6 self-resumes in final'), r.stdout + r.stderr);
  assert.ok(!(r.stdout + r.stderr).includes('without progress'), r.stdout + r.stderr);
  assert.equal(state(run.d).active, false);
});

test('A10: a phase change restarts the ceiling', async () => {
  const run = await handedOff('final');
  for (let i = 0; i < 5; i++) {
    assert.equal((await run.clear()).status, 0, `final clear ${i + 1}`);
    commit(run.d);
  }
  await ok(ar(run.d, run.s, ['phase', 'finish']), 'phase finish');
  assert.equal(state(run.d).phase, 'finish');
  for (let i = 0; i < 5; i++) {
    assert.equal((await run.clear()).status, 0, `finish clear ${i + 1}`);
    commit(run.d);
  }
  const r = await run.clear();
  assert.equal(r.status, 5);
  assert.ok((r.stdout + r.stderr).includes('6 self-resumes in finish'), r.stdout + r.stderr);
});

test('A10: a phase change restarts the count without progress', async () => {
  const run = await handedOff('final');
  assert.equal((await run.clear()).status, 0);
  assert.equal((await run.clear()).status, 0);
  await ok(ar(run.d, run.s, ['phase', 'finish']), 'phase finish');
  assert.equal((await run.clear()).status, 0, 'first clear in finish');
  assert.equal((await run.clear()).status, 0, 'second clear in finish');
  const r = await run.clear();
  assert.equal(r.status, 5);
  assert.ok((r.stdout + r.stderr).includes('3 self-resumes in finish without progress'), r.stdout + r.stderr);
});

test('A10: in execute the cap is unchanged: the third plain clear without a completed task stops the run', async () => {
  const run = await handedOff('execute');
  assert.equal((await run.clear()).status, 0);
  commit(run.d);
  assert.equal((await run.clear()).status, 0);
  commit(run.d);
  const r = await run.clear();
  assert.equal(r.status, 5, `${r.stdout}${r.stderr}`);
  assert.equal(state(run.d).active, false);
});

// --- A12 / A13 ---
test('A12: a run file with an old pending or regime is read without an error', async () => {
  for (const pending of ['compact', 'after-compact', 'handoff']) {
    const run = await started('execute');
    setState(run.d, (v) => {
      v.pending = pending;
      v.regime = 'high';
      v.compactionsSinceTask = 3;
      v.compactionsSinceProgress = 2;
    });
    const p = await ar(run.d, run.s, ['pending']);
    assert.equal(p.status, 0, p.stderr);
    assert.equal(trim(p.stdout), 'none', pending);
    const st = await ar(run.d, run.s, ['status']);
    assert.equal(st.status, 0, st.stderr);
    assert.ok(!/regime/i.test(st.stdout + st.stderr), st.stdout);
    for (const args of [['counters'], ['log']]) assert.notEqual((await ar(run.d, run.s, args)).status, 2, args.join(' '));
    assert.match(ctx(run.d, run.s, 320000, []), /^5\|budget: 320k of 300k \(106%\) — handoff$/);
  }
  const run = await started('plan');
  setState(run.d, (v) => {
    v.regime = 'high';
  });
  assert.ok(!/regime/i.test((await ar(run.d, run.s, ['status'])).stdout));
});

test('A13: status prints no regime and counters prints the compactions line', async () => {
  const run = await started('plan');
  const st = await ar(run.d, run.s, ['status']);
  assert.equal(st.status, 0, st.stderr);
  assert.ok(!/regime/i.test(st.stdout + st.stderr), st.stdout);
  assert.match(trim((await ar(run.d, run.s, ['counters'])).stdout), /^compactions: 0 \(0 s\)$/m);
  await ok(ar(run.d, run.s, ['compacted', '--seconds', '12']), 'compacted');
  await ok(ar(run.d, run.s, ['compacted', '--seconds', '30']), 'compacted');
  assert.match(trim((await ar(run.d, run.s, ['counters'])).stdout), /^compactions: 2 \(42 s\)$/m);
  const start = await ar(repo(), 's-fresh-1', ['start', '--spec', SPEC, '--isolation', 'in-place']);
  assert.ok(!/regime/i.test(start.stdout + start.stderr));
});

// --- A14 ---
test('A14: with no run bound every budget line and exit status is the attended one', async () => {
  const c = control();
  const table = [
    [100000, [], '0|budget: 100k of 300k (33%) — ok'],
    [260000, [], '0|budget: 260k of 300k (86%) — ok'],
    [320000, [], '5|budget: 320k of 300k (106%) — handoff'],
    [320000, ['--tail', '2'], '0|budget (last 2 tasks): 320k of 300k (106%) — ok'],
    [320000, ['--final'], '0|budget (final): 320k of 300k (106%) — ok'],
    [320000, ['--plan'], '0|budget (plan): 320k of 375k (85%) — ok'],
    [320000, ['--finish'], '0|budget (finishing): 320k of 375k (85%) — ok'],
    [400000, ['--tail', '2'], '5|budget (last 2 tasks): 400k of 300k (133%) — handoff'],
    [400000, ['--final'], '5|budget (final): 400k of 300k (133%) — handoff'],
    [400000, ['--plan'], '5|budget (plan): 400k of 375k (106%) — handoff'],
    [400000, ['--finish'], '5|budget (finishing): 400k of 375k (106%) — handoff'],
  ];
  for (const [tokens, kind, want] of table) assert.equal(ctx(c.d, c.s, tokens, kind), want, `${tokens} ${kind}`);
  assert.equal(brief(c.d, c.s, 240000, 1), 'budget: 240k of 300k (80%) — ok');
  assert.equal(brief(c.d, c.s, 320000, 1), 'budget: 320k of 300k (106%) — handoff');
  // Outside a run the two removed subcommands are unknown subcommands.
  for (const sub of ['after-compact', 'due']) {
    const r = await ar(c.d, c.s, [sub]);
    assert.equal(r.status, 2, `${sub}: ${r.stdout}${r.stderr}`);
  }
});

// --- A17 ---
const PLUGIN_DOCS = {
  dforge: ['reference/auto-run.md', 'reference/session-budget.md', 'reference/final-review.md', 'README.md'],
  dagents: ['reference/auto-run.md', 'reference/session-budget.md', 'reference/final-review.md', 'reference/parallel-waves.md', 'README.md'],
};
const SKILLS = ['executing-plans', 'subagent-driven-development', 'handoff', 'resume-execution'];
function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}
for (const plugin of ['dforge', 'dagents']) {
  test(`A17: the ${plugin} docs, skills and README name neither Auto run: compacting nor after-compact`, () => {
    const root = `${PROOT.replace(/dforge$/, plugin)}`;
    const files = [...PLUGIN_DOCS[plugin].map((f) => `${root}/${f}`), ...SKILLS.flatMap((s) => filesUnder(`${root}/skills/${s}`))];
    assert.ok(files.length >= 8, `${files.length} files read`);
    for (const f of files) {
      const text = read(f);
      assert.ok(!text.includes('Auto run: compacting'), `${f} names the compacting sentinel`);
      assert.ok(!text.includes('after-compact'), `${f} names after-compact`);
    }
  });
}

// --- the Stop hook (A8, A12) ---
function hook(run, message) {
  beat(run.s);
  const r = spawnSync('bash', [`${PROOT}/scripts/turn-end.sh`], {
    cwd: TMP, env: env(E()), encoding: 'utf8', timeout: 120000,
    input: `${JSON.stringify({ hook_event_name: 'Stop', session_id: run.s, cwd: run.d, last_assistant_message: message })}\n`,
  });
  if (r.error) throw r.error;
  return trim(r.stdout);
}
test('A8: the Stop hook holds a turn ending on Auto run: compacting as a turn without a sentinel', async () => {
  for (const phase of ['execute', 'plan', 'final']) {
    const run = await started(phase);
    const plain = JSON.parse(hook(run, 'Task 2 is done.'));
    const held = JSON.parse(hook(run, 'Task 2 is done.\n\nAuto run: compacting'));
    assert.equal(held.decision, 'block', phase);
    assert.equal(held.reason, plain.reason, `${phase}: same hold as a turn without a sentinel`);
    assert.ok(!/compact/i.test(held.reason), held.reason);
    // The sentinel that remains is passed once a clear is pending.
    setState(run.d, (v) => { v.pending = 'clear'; });
    assert.equal(hook(run, 'Cleared.\n\nAuto run: clearing'), '', phase);
  }
});

test('A12: the Stop hook gives its default hold for a run file with an old pending', async () => {
  const run = await started('execute');
  const plain = JSON.parse(hook(run, 'done'));
  assert.equal(plain.decision, 'block');
  for (const pending of ['compact', 'after-compact', 'handoff']) {
    setState(run.d, (v) => {
      v.pending = pending;
      v.regime = 'high';
    });
    const held = JSON.parse(hook(run, 'done'));
    assert.equal(held.decision, 'block', pending);
    assert.equal(held.reason, plain.reason, `${pending}: the default hold`);
    assert.ok(held.reason.includes('pending: none'), held.reason);
    assert.ok(!/compact/i.test(held.reason), held.reason);
  }
});
