// Acceptance checks (QA seat) for
// docs/dforge/specs/2026-12-07-auto-run-handoff-only-design.md, the script
// statements. Each expectation is a literal taken from the spec's text; the
// cockpit statements are in plugins/dforge/tests/auto-run-handoff-only-qa.acceptance.test.ts.
// Every test builds its own temporary repository; nothing touches the checkout.
// This file holds the context-size and task-line statements; the rest are in auto-run-handoff-only-qa.acceptance.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { S, script, trim, write } from './auto-run-parts.mjs';
import { E, PHASES, ar, setState, ok, started, size, ctx, control, KINDS, SIZES, executeRun, ledger, brief, close } from './auto-run-handoff-only-qa-parts.mjs';

// --- A1 ---
test('A1: with a run bound, context-size and each kind print what they print with no run', async () => {
  const ctl = control();
  const seen = [];
  // The line with no run bound has no phase, so each kind and size is read once.
  const wants = new Map();
  for (const phase of PHASES) {
    for (const kind of KINDS) {
      const run = await started(phase);
      for (const tokens of SIZES) {
        const key = `${kind.join(' ')}|${tokens}`;
        if (!wants.has(key)) wants.set(key, ctx(ctl.d, ctl.s, tokens, kind));
        const want = wants.get(key);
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
