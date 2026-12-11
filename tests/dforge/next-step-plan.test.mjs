// next-step must name exactly one next action for every plan state — start,
// resume, final review, next sub-project, program done, no follow-on — and
// keep the primary checkout's handoff file pointing at it. The plan part: the
// shared repository, one plan through every state of its ledger.
import path from 'node:path';
import {
  EXEC_SUB, PLAN_REL, PROG_NEXT, PROOT, R, S, S0, SCRIPT, background, check, exists, git, gitTop, grepC, grepFile, has, isFile, lacks, mkdir,
  ns, read, readOr, rm, run, setup, sh, sleep, storesHome, teardown, trim, waitFor, win32, write, writePlan, yesNo,
} from './next-step-parts.mjs';

const { TMP, HOME, REPO, ROOT, PLAN, LEDGER_DIR, LEDGER_SHOWN, HANDOFF, AD_H, DRAFT_H, ledger } = setup();
const kept = (file) => (exists(file) ? 'kept' : 'gone');
const ls = (dir) => (exists(dir) ? sh('ls -A "$1"', [dir]).stdout : '');

// --- not started: no ledger ---
rm(HANDOFF);
await run(REPO, [PLAN_REL]);
check('not started: exits 0', R.status, '0');
has('not started: block heading', R.out, '## Next session');
has('not started: status counts tasks outside fences only', R.out, `**Status:** Plan \`${PLAN_REL}\`: 0 of 3 tasks complete (no ledger at \`${LEDGER_SHOWN}\`).`);
has('not started: next is Task 1', R.out, '**Next:** Start at Task 1 (First thing).');
has('not started: launch dir is the primary checkout', R.out, `Launch in \`${ROOT}\`:`);
has('not started: launch command from Execution line', R.out, 'claude --model sonnet --effort high');
has('not started: prompt names the execution skill and Setup', R.out, `Continue \`${PLAN_REL}\` with dforge:executing-plans. No ledger exists yet: begin at the skill's Setup, workspace first; the first task is Task 1 (First thing).`);
check('not started: writes the handoff file', yesNo(HANDOFF), 'yes');
check('not started: handoff carries the block', grepFile(HANDOFF, (l) => l.startsWith('**Next:** Start at Task 1')), '1');

// --- mid-plan: tasks 1-2 complete, task 3 mid fix-round ---
ledger('Task 1: complete (commits a..b, review clean)',
  'Task 2: complete (commits b..c, review clean)',
  'Task 3: fix round 2/5 (1 addressed, 1 open — x; commits c..d)');
write(HANDOFF, '# Handoff\n\n## Goal\nKeep me.\n\n## Next session\nOld stale block.\n\n## Do not\nKeep me too.\n');
await run(REPO, [PLAN_REL]);
check('mid-plan: exits 0', R.status, '0');
has('mid-plan: status counts completions', R.out, `2 of 3 tasks complete (ledger \`${LEDGER_SHOWN}\`).`);
has('mid-plan: resumes the fix-round task', R.out, '**Next:** Resume at Task 3 (Third thing).');
has('mid-plan: prompt points at the ledger', R.out, `Progress ledger: \`${LEDGER_SHOWN}\` — trust its \`Task N: complete\` lines.`);
has('mid-plan: prompt routes through resume-execution', R.out, `Resume \`${PLAN_REL}\` with dforge:resume-execution. Resume at Task 3 (Third thing).`);
let hand = trim(read(HANDOFF));
has('mid-plan: handoff keeps earlier sections', hand, 'Keep me.');
has('mid-plan: handoff keeps later sections', hand, '## Do not');
lacks('mid-plan: handoff drops the stale block', hand, 'Old stale block.');
check('mid-plan: handoff has one Next session section', grepFile(HANDOFF, (l) => l.startsWith('## Next session')), '1');
has('mid-plan: handoff carries the new next step', hand, 'Resume at Task 3 (Third thing).');
lacks('mid-plan: no assigned-line warning', R.err, 'warning');

// --- a ledger ending on an assigned line prints the block ---
ledger('Task 1: complete (commits a..b, review clean)',
  'Task 2: implementer impl-sonnet-low (assigned; base bbbbbbb; executor codex gpt-6.2-sol/low, thread pending)');
await run(REPO, [PLAN_REL]);
check('thread pending: exits 0', R.status, '0');
has('thread pending: still prints the block', R.out, '**Next:** Resume at Task 2 (Second thing).');
lacks('thread pending: no warning names the pending thread', R.err, 'thread pending');
ledger('Task 1: complete (commits a..b, review clean)',
  'Task 2: implementer dforge:impl-sonnet-high (assigned; base bbbbbbb)');
await run(REPO, [PLAN_REL]);
has("an older ledger's agent assigned line still prints the block", R.out, '**Next:** Resume at Task 2 (Second thing).');
lacks("an older ledger's agent assigned line: no warning", R.err, 'warning');
ledger('Task 1: complete (commits a..b, review clean)',
  'Task 2: implementer inline (assigned; base bbbbbbb)');
await run(REPO, [PLAN_REL]);
lacks('inline assigned: no warning, the controller is the implementer', R.err, 'warning');

// --- ledger for another plan is ignored ---
write(`${LEDGER_DIR}/progress.md`, '# SDD ledger — plan: docs/plans/other.md\nTask 1: complete (x)\n');
await run(REPO, [PLAN_REL]);
has('foreign ledger: treated as not started', R.out, '**Next:** Start at Task 1 (First thing).');
has('foreign ledger: says why', R.out, 'belongs to another plan');

// --- all tasks complete, final review not yet run ---
ledger('Task 1: complete (x)', 'Task 2: complete (x)', 'Group 2-3: review round 1/3', 'Task 3: complete (x)');
await run(REPO, [PLAN_REL]);
has('tasks done: status', R.out, `**Status:** Plan \`${PLAN_REL}\`: all 3 tasks complete.`);
has('tasks done: next is final review then finishing', R.out, '**Next:** Run the final whole-branch review, then dforge:finishing-a-development-branch.');

// --- --complete with a next sub-project ---
write(HANDOFF, '# Handoff\n\n## Goal\nOld goal.\n\n## Next session\nOld.\n');
rm(LEDGER_DIR);
await run(REPO, ['--complete', PLAN_REL]);
check('complete/next: exits 0', R.status, '0');
has('complete/next: status', R.out, `**Status:** Plan \`${PLAN_REL}\` is complete; sub-project 2 of 5 is done.`);
has('complete/next: next sub-project', R.out, '**Next:** Sub-project 3 (Session budget): write its spec in a fresh session.');
has('complete/next: planning launch command', R.out, 'claude --model opus --effort high');
has('complete/next: brainstorming prompt', R.out, 'Start sub-project 3 (Session budget) of the program in `docs/specs/program.md`: use dforge:brainstorming to write its spec.');
hand = trim(read(HANDOFF));
lacks('complete/next: handoff replaced wholesale', hand, 'Old goal.');
has('complete/next: handoff carries next sub-project', hand, 'Sub-project 3 (Session budget)');

// --- --complete on the last sub-project ---
writePlan(PLAN, EXEC_SUB, '**Program:** `docs/specs/program.md` — sub-project 5 of 5 — last');
await run(REPO, ['--complete', PLAN_REL]);
has('complete/last: program done', R.out, '**Next:** Nothing — every sub-project of `docs/specs/program.md` is done.');
lacks('complete/last: no launch block', R.out, 'Launch in');

// --- --complete with no Program line ---
writePlan(PLAN, EXEC_SUB, '');
await run(REPO, ['--complete', PLAN_REL]);
has('complete/none: no follow-on', R.out, '**Next:** Nothing — the plan records no follow-on work.');
lacks('complete/none: no launch block', R.out, 'Launch in');

// --- --complete with a Program line naming no next step ---
writePlan(PLAN, EXEC_SUB, '**Program:** `docs/specs/program.md` — sub-project 2 of 5');
await run(REPO, ['--complete', PLAN_REL]);
has('complete/unreadable: points at the program spec', R.out, "**Next:** Read `docs/specs/program.md` for the sub-project after 2 — the plan's Program line names no next step.");

// --- Execution line variants ---
writePlan(PLAN, '**Execution:** inline -- claude --model sonnet --effort medium -- all tasks score <= 3', '');
await run(REPO, [PLAN_REL]);
has('inline: prompt names executing-plans', R.out, 'with dforge:executing-plans.');
has('inline: command without backticks', R.out, 'claude --model sonnet --effort medium');
writePlan(PLAN, '**Execution:** inline — codex gpt-6.2-sol / high — Codex host', '');
await run(REPO, [PLAN_REL]);
has('codex pair: the launch command names the Codex client', R.out, 'codex -m gpt-6.2-sol -c model_reasoning_effort=high');
lacks('codex pair: no claude command', R.out, 'claude --model');
writePlan(PLAN, '**Execution:** inline — `claude --model opus;touch${IFS}x --effort high` — all tasks', '');
await run(REPO, [PLAN_REL]);
lacks('an Execution line whose model is shell text: no launch command', R.out, 'claude --model opus;');
writePlan(PLAN, '**Execution:** inline — `claude --model claude-opus-5-5[1m] --effort xhigh` — all tasks', '');
await run(REPO, [PLAN_REL]);
has('an Execution line with a model id: its launch command', R.out, 'claude --model claude-opus-5-5[1m] --effort xhigh');
writePlan(PLAN, '**Execution:** inline — whatever the owner pinned', '');
await run(REPO, [PLAN_REL]);
has('an Execution line naming no pair: points at the Execution line', R.out, `Launch from \`${ROOT}\`: see the **Execution:** line in \`${PLAN_REL}\`.`);

// --- CRLF plan ---
writePlan(PLAN, EXEC_SUB, PROG_NEXT);
write(PLAN, read(PLAN).replace(/\n/g, '\r\n'));
await run(REPO, [PLAN_REL]);
has('crlf: tasks still counted', R.out, '0 of 3 tasks complete');
lacks('crlf: no carriage return in output', R.out, '\r');

// --- worktree: ledger in the worktree, handoff in the worktree ---
writePlan(PLAN, EXEC_SUB, PROG_NEXT);
const WT = `${TMP}/wt`;
git('-C', REPO, 'worktree', 'add', '-q', '-b', 'feat', WT);
const WT_ROOT = gitTop(WT);
write(`${WT}/.dforge/sdd/2026-01-01-demo/progress.md`, `# SDD ledger — plan: ${PLAN_REL}\nTask 1: complete (x)\n`);
rm(HANDOFF);
await run(WT, [PLAN_REL]);
has('worktree: reads the worktree ledger', R.out, '1 of 3 tasks complete');
has('worktree: launch dir is the worktree', R.out, `Launch in \`${WT_ROOT}\`:`);
check('worktree: handoff written in the worktree', yesNo(`${WT_ROOT}/.dforge/handoff/2026-01-01-demo.md`), 'yes');
check('worktree: no handoff in the primary', yesNo(HANDOFF), 'no');
rm(`${WT_ROOT}/.dforge/handoff/2026-01-01-demo.md`);
write(`${WT}/.dforge/sdd/finish.json`, '{"action":"pr"}\n');
write(`${REPO}/.dforge/sdd/finish.json`, '{"action":"pr"}\n');
await run(WT, ['--adhoc', '--phase', 'build', '--next', 'Ship the fix'], { CLAUDE_CODE_SESSION_ID: S0 });
check('worktree: adhoc clears the no-plan record finish-choice wrote there', kept(`${WT}/.dforge/sdd/finish.json`), 'gone');
check("A7: adhoc in a worktree keeps the primary's record with no session", kept(`${REPO}/.dforge/sdd/finish.json`), 'kept');
// The primary's record belongs to the session it names: removed when that is
// the caller or a session that is gone, kept while another session lives.
const LIVE = 'a1000000-0000-0000-0000-000000000000';
const GONE = 'a2000000-0000-0000-0000-000000000000';
write(`${HOME}/.claude/dforge/sessions/cockpit/${LIVE}`, `${Math.floor(Date.now() / 1000)}\n`);
write(`${REPO}/.dforge/sdd/finish.json`, `{"action":"pr","session":"${LIVE}"}\n`);
await run(WT, ['--adhoc', '--phase', 'build', '--next', 'Ship the fix'], { CLAUDE_CODE_SESSION_ID: S0 });
check("A7: a live other session's primary record is kept", kept(`${REPO}/.dforge/sdd/finish.json`), 'kept');
// A beat caught mid-write reads as no time: no proof the owner is gone.
write(`${HOME}/.claude/dforge/sessions/cockpit/${LIVE}`, '');
await run(WT, ['--adhoc', '--phase', 'build', '--next', 'Ship the fix'], { CLAUDE_CODE_SESSION_ID: S0 });
check("A7: a primary record whose owner's beat cannot be read is kept", kept(`${REPO}/.dforge/sdd/finish.json`), 'kept');
// The id a session had before a /clear stops beating; once its beat is older
// than the liveness bound, the record it wrote reads as a gone session's.
const EARLIER = 'a3000000-0000-0000-0000-000000000000';
write(`${HOME}/.claude/dforge/sessions/cockpit/${EARLIER}`, `${Math.floor(Date.now() / 1000) - 300}\n`);
for (const [name, file, record] of [
  ["the caller's own primary record", `${REPO}/.dforge/sdd/finish.json`, `{"action":"pr","session":"${S0}"}`],
  ["a gone session's primary record", `${REPO}/.dforge/sdd/finish.json`, `{"action":"pr","session":"${GONE}"}`],
  ["the primary record of the caller's id before a /clear, its beat stopped", `${REPO}/.dforge/sdd/finish.json`, `{"action":"pr","session":"${EARLIER}"}`],
  ['an unparsable record in the caller\'s checkout', `${WT}/.dforge/sdd/finish.json`, 'not json'],
]) {
  write(file, `${record}\n`);
  await run(WT, ['--adhoc', '--phase', 'build', '--next', 'Ship the fix'], { CLAUDE_CODE_SESSION_ID: S0 });
  check(`A8: ${name} is removed`, kept(file), 'gone');
}
rm(`${REPO}/.dforge/sdd/finish.json`);
rm(`${HOME}/.claude/dforge/sessions/cockpit/${LIVE}`);
rm(`${HOME}/.claude/dforge/sessions/cockpit/${EARLIER}`);
// The primary finds a worktree's ledger, so the cases below start from none.
rm(`${WT}/.dforge/sdd/2026-01-01-demo`);

// --- handoff write failure still prints the block ---
rm(`${REPO}/.dforge/handoff`);
write(`${REPO}/.dforge/handoff`, 'not a dir');
await run(REPO, [PLAN_REL]);
check('unwritable handoff: exits 4', R.status, '4');
has('unwritable handoff: block still printed', R.out, '**Next:** Start at Task 1 (First thing).');
has('unwritable handoff: says so on stderr', R.err, 'could not write');
has('unwritable handoff: says so on stdout', R.out, 'next-step: could not write');
rm(`${REPO}/.dforge/handoff`);
// A write that fails keeps the notes file: it is deleted only after a write.
write(`${REPO}/.dforge/handoff`, 'not a dir');
const notes4 = `${TMP}/notes-4.md`;
write(notes4, 'session notes\n');
await run(REPO, ['--notes', notes4, PLAN_REL]);
check('unwritable handoff: with --notes, exits 4', R.status, '4');
check('unwritable handoff: the notes file is kept as it was', trim(readOr(notes4)), 'session notes');
rm(`${REPO}/.dforge/handoff`);
const target = (await ns(REPO, ['--target', PLAN_REL])).out;
mkdir(target);
await run(REPO, ['--notes', notes4, PLAN_REL]);
check('handoff path is a directory: with --notes, exits 4', R.status, '4');
check('handoff path is a directory: the notes file is kept as it was', trim(readOr(notes4)), 'session notes');
rm(target);
// Notes that are the handoff itself are refused: the write would delete them.
await run(REPO, [PLAN_REL]);
const before = trim(read(target));
await run(REPO, ['--notes', target, PLAN_REL]);
check('notes naming the handoff: exits 2', R.status, '2');
has('notes naming the handoff: says why', R.err, '--notes names the handoff itself');
check('notes naming the handoff: the handoff is left as it was', trim(readOr(target)), before);
rm(target, notes4);

// --- final review clean: finishing is next ---
ledger('Task 1: complete (x)', 'Task 2: complete (x)', 'Task 3: complete (x)', `Final review: clean (commits a1b2c3d..${trim(git('-C', REPO, 'rev-parse', '--short', 'HEAD'))})`);
await run(REPO, [PLAN_REL]);
has('final review clean: status', R.out, `**Status:** Plan \`${PLAN_REL}\`: all 3 tasks complete; the final review is clean.`);
has('final review clean: next is finishing', R.out, '**Next:** Run dforge:finishing-a-development-branch.');
has('final review clean: prompt routes through resume-execution', R.out, `Resume \`${PLAN_REL}\` with dforge:resume-execution. Run dforge:finishing-a-development-branch.`);
rm(LEDGER_DIR);

// --- draft mode: a design phase hands off ---
write(`${REPO}/docs/specs/draft.md`, '# Draft\n');
write(DRAFT_H, '# Handoff\n\n## State\nKeep me.\n\n## Next session\nOld block.\n');
await run(REPO, ['--draft', 'docs/specs/draft.md', '--next', 'Write the implementation plan with dforge:writing-plans']);
check('draft: exits 0', R.status, '0');
has('draft: status names the authority', R.out, '**Status:** Design in progress: `docs/specs/draft.md` is the authority.');
has('draft: next action gains a full stop', R.out, '**Next:** Write the implementation plan with dforge:writing-plans.');
has('draft: planning launch command', R.out, 'claude --model opus --effort high');
has('draft: prompt', R.out, `Continue from \`docs/specs/draft.md\` (the authority): Write the implementation plan with dforge:writing-plans. Read \`${DRAFT_H}\` first.`);
hand = trim(read(DRAFT_H));
has('draft: handoff keeps the notes', hand, 'Keep me.');
lacks('draft: handoff drops the stale block', hand, 'Old block.');
await run(REPO, ['--draft', 'docs/specs/draft.md']);
check('draft without --next: exits 2', R.status, '2');
await run(REPO, ['--draft', 'docs/specs/missing.md', '--next', 'x']);
check('draft of a missing file: exits 2', R.status, '2');

// --- adhoc mode: unplanned work hands off, its handoff is the authority ---
write(AD_H, '# Handoff\n\n## State\nItem C unscoped.\n\n## Next session\nOld block.\n');
await run(REPO, ['--adhoc', '--phase', 'design', '--next', 'Scope item C with dforge:brainstorming'], { CLAUDE_CODE_SESSION_ID: S0 });
check('adhoc design: exits 0', R.status, '0');
has('adhoc: status names the authority', R.out, `**Status:** Unplanned work: the notes in \`${AD_H}\` are the authority.`);
has('adhoc: next action gains a full stop', R.out, '**Next:** Scope item C with dforge:brainstorming.');
has('adhoc design: opus launch command', R.out, 'claude --model opus --effort high');
has('adhoc: prompt', R.out, `Continue the unplanned work recorded in \`${AD_H}\`: Scope item C with dforge:brainstorming.`);
hand = trim(read(AD_H));
has('adhoc: handoff keeps the notes', hand, 'Item C unscoped.');
lacks('adhoc: handoff drops the stale block', hand, 'Old block.');
check('adhoc: the state directory ignores itself', trim(git('-C', REPO, 'status', '--porcelain', '--untracked-files=all', '--', '.dforge')), '');
await run(REPO, ['--adhoc', '--phase', 'build', '--next', 'Commit items A and B'], { CLAUDE_CODE_SESSION_ID: S0 });
check('adhoc build: exits 0', R.status, '0');
has('adhoc build: sonnet launch command', R.out, 'claude --model sonnet --effort high');
lacks('adhoc build: no opus launch command', R.out, 'claude --model opus');
await run(REPO, ['--adhoc', '--next', 'x']);
check('adhoc without --phase: exits 2', R.status, '2');
await run(REPO, ['--adhoc', '--phase', 'plan', '--next', 'x']);
check('adhoc with an unknown phase: exits 2', R.status, '2');
await run(REPO, ['--adhoc', '--phase', 'design']);
check('adhoc without --next: exits 2', R.status, '2');
await run(REPO, ['--adhoc', '--phase', 'design', '--next', 'x', 'docs/plans/2026-01-01-demo.md']);
check('adhoc with a plan argument: exits 2', R.status, '2');

// --- usage errors ---
await run(REPO, []);
check('no args: exits 2', R.status, '2');
await run(REPO, ['docs/plans/missing.md']);
check('missing plan: exits 2', R.status, '2');
write(`${REPO}/docs/plans/empty.md`, '# Empty plan\n\nNo tasks here.\n');
await run(REPO, ['docs/plans/empty.md']);
check('no tasks: exits 3', R.status, '3');

try {
  git('-C', REPO, 'worktree', 'remove', '--force', WT);
} catch {}

// --- failures are visible on stdout ---
// Every non-zero exit prints on stdout too: a session that surfaces only
// stdout would otherwise see nothing at all from the script whose job is
// saying what happens next. Always run from the fixture repo, so the script
// cannot resolve the real checkout and overwrite its handoff file.
await run(REPO, ['docs/plans/no-such-plan.md']);
check('missing plan: exits 2', R.status, '2');
has('missing plan: says so on stdout', R.out, 'next-step: no such file');

write(`${REPO}/docs/plans/2026-01-01-empty.md`, '# Empty plan\n\n**Goal:** nothing\n');
await run(REPO, ['docs/plans/2026-01-01-empty.md']);
check('no tasks: exits 3 (stdout form)', R.status, '3');
has('no tasks: says so on stdout', R.out, 'next-step: no tasks in');

await run(REPO, []);
check('no arguments: exits 2', R.status, '2');
has('no arguments: prints usage on stdout', R.out, 'next-step: usage:');

// --- an older ledger's escalation line ---
// Subagent mode was retired, so the line switches nothing: the Execution line
// still decides the launch command.
write(`${REPO}/docs/plans/2026-01-01-inline.md`, `# Inline plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — \`claude --model sonnet --effort low\` — every task scores 2

## Task index

1. First
2. Second

### Task 1: First

### Task 2: Second
`);
const INL_LEDGER = `${REPO}/.dforge/sdd/2026-01-01-inline`;
write(`${INL_LEDGER}/progress.md`, [
  '# SDD ledger — plan: docs/plans/2026-01-01-inline.md',
  'Task 1: implementer inline (assigned; base aaaaaaa)',
  'Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none',
  'Task 2: implementer inline (assigned; base bbbbbbb)',
  'Task 2: fix round 3/3 (build still red; commits bbbbbbb..ccccccc; still failing)',
  'Task 2: escalated inline -> subagent — still failing after fix round 3/3  ',
].map((l) => `${l}\n`).join(''));
await run(REPO, ['docs/plans/2026-01-01-inline.md']);
has('escalation line: keeps the inline pair', R.out, 'claude --model sonnet --effort low');
lacks('escalation line: no subagent pair', R.out, '--effort high');

// --- a mixed ledger: a delegated task mid-loop in an inline plan ---
// Mixed mode writes subagent grammar for a delegated task. An agent-named
// assignment is not a switch, and the plan stays in inline mode.
write(`${INL_LEDGER}/progress.md`, [
  '# SDD ledger — plan: docs/plans/2026-01-01-inline.md',
  'Task 1: implementer inline (assigned; base aaaaaaa)',
  'Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none',
  'Task 2: implementer dforge:impl-sonnet-high (assigned; base bbbbbbb)',
  'Task 2: fix round 2/5 (1 addressed, 1 open — x; commits bbbbbbb..ccccccc; progress 9 -> 12; resumed)',
].map((l) => `${l}\n`).join(''));
await run(REPO, ['docs/plans/2026-01-01-inline.md']);
has('mixed ledger: keeps the inline pair', R.out, 'claude --model sonnet --effort low');
has('mixed ledger: resumes the delegated task', R.out, 'Resume at Task 2 (Second).');

// --- a ledger that quotes the escalation marker ---
// The marker is its own ledger line, not a substring match anywhere in the
// ledger; a deferred-minor sentence describing the grammar is not an
// escalation.
write(`${REPO}/docs/plans/2026-01-01-quote.md`, `# Quote plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — \`claude --model sonnet --effort low\` — every task scores 2

## Task index

1. First

### Task 1: First
`);
const QUOTE_LEDGER = `${REPO}/.dforge/sdd/2026-01-01-quote`;
write(`${QUOTE_LEDGER}/progress.md`, [
  '# SDD ledger — plan: docs/plans/2026-01-01-quote.md',
  'Task 1: implementer inline (assigned; base aaaaaaa)',
  'Task 1: minor (deferred): the Recovery row calls this a line `Task N: escalated inline -> subagent`, harmless',
].map((l) => `${l}\n`).join(''));
await run(REPO, ['docs/plans/2026-01-01-quote.md']);
lacks('quoted clause: does not launch the subagent pair', R.out, '--effort high');

// --- the ledger identity may carry an absolute or Windows-form path ---
// The shell's spelling of the directory, as a session in Git Bash writes it.
const absRepo = trim(sh('cd "$1" && pwd', [REPO]).stdout);
const absPlan = `${absRepo}/docs/plans/2026-01-01-quote.md`;
write(`${QUOTE_LEDGER}/progress.md`, [
  `# SDD ledger — plan: ${absPlan}`,
  'Task 1: implementer inline (assigned; base aaaaaaa)',
  'Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none',
].map((l) => `${l}\n`).join(''));
await run(REPO, ['docs/plans/2026-01-01-quote.md']);
has('absolute identity path: ledger recognised', R.out, 'all 1 tasks complete');
lacks('absolute identity path: not treated as another plan\'s', R.out, 'belongs to another plan');

// --- a Program next-title ending in "last" is not the final sub-project ---
write(`${REPO}/docs/plans/2026-01-01-lastword.md`, `# Last-word plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — \`claude --model sonnet --effort high\` — x

**Program:** \`docs/spec.md\` — sub-project 1 of 3 — next: Cleanup at last

## Task index

1. First

### Task 1: First
`);
await run(REPO, ['--complete', 'docs/plans/2026-01-01-lastword.md']);
has('next title ending in last: names the next sub-project', R.out, 'Sub-project 2 (Cleanup at last)');
lacks('next title ending in last: not read as the final one', R.out, 'every sub-project of');

// --- outside a repository the documented exit is 2 ---
check('outside a repository: exits 2', (await ns(TMP, [absPlan])).status, '2');

// --- a BLOCKED task is terminal: no launch, a human decides ---
// The skills say never re-dispatch a BLOCKED task; a resume guide that said
// "Start at Task 2" would do exactly that.
const BLK_REL = 'docs/plans/2026-01-01-blocked.md';
write(`${REPO}/${BLK_REL}`, `# Blocked plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — \`claude --model sonnet --effort high\` — Task 2 scores 4

## Task index

1. First
2. Second
3. Third

### Task 1: First

### Task 2: Second

### Task 3: Third
`);
const BLK_LEDGER = `${REPO}/.dforge/sdd/2026-01-01-blocked`;
const BLK_H = `${REPO}/.dforge/handoff/2026-01-01-blocked.md`;
write(`${BLK_LEDGER}/progress.md`, [
  `# SDD ledger — plan: ${BLK_REL}`,
  'Task 1: implementer impl-sonnet-low (assigned; base aaaaaaa)',
  'Task 1: complete (commits aaaaaaa..bbbbbbb, review clean) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none',
  'Task 2: implementer impl-sonnet-high (assigned; base bbbbbbb)',
  'Task 2: BLOCKED — ruling seat — whether the export keeps the legacy field',
].map((l) => `${l}\n`).join(''));
await run(REPO, [BLK_REL]);
check('blocked: exits 0', R.status, '0');
has('blocked: status names the task', R.out, '1 of 3 tasks complete; Task 2 is BLOCKED');
has('blocked: next carries the decision', R.out, 'Your human partner decides: whether the export keeps the legacy field.');
lacks('blocked: no start or resume instruction', R.out, 'Resume at Task');
lacks('blocked: no launch command', R.out, 'Launch in');
has('blocked: the handoff carries the block', trim(read(BLK_H)), 'Task 2 is BLOCKED');
write(`${BLK_LEDGER}/progress.md`, `${read(`${BLK_LEDGER}/progress.md`)}Task 2: BLOCKED — ruling seat — pick the store - sqlite or files\n`);
await run(REPO, [BLK_REL]);
has('blocked: a decision with a dash of its own is carried whole', R.out, 'Your human partner decides: pick the store - sqlite or files.');

// Writers share no temporary path: one another writer left behind, or holds,
// does not stop this one, and two at once leave one well-formed block.
mkdir(`${BLK_H}.tmp`);
await run(REPO, [BLK_REL]);
check('handoff: another writer\'s temporary path does not block the write', R.status, '0');
rm(`${BLK_H}.tmp`);
await Promise.all([background(REPO, SCRIPT, [BLK_REL]), background(REPO, SCRIPT, [BLK_REL])]);
check('handoff: concurrent writers leave one Next session block', grepFile(BLK_H, (l) => l.startsWith('## Next session')), '1');
check('handoff: no temporary file is left beside it', grepC(ls(`${REPO}/.dforge/handoff`), (l) => !/\.md$|^claims$/.test(l)), '0');
// A note another writer adds to the handoff while next-step holds its copy must
// survive: next-step pauses at ns-handoff-locked with the merged copy read and
// not yet written, and the other writer appends under the same lock meanwhile.
const GATE = `${TMP}/ns-gate`;
rm(GATE);
mkdir(GATE);
const paused = background(REPO, SCRIPT, [BLK_REL], { DFORGE_PAUSE_AT: 'ns-handoff-locked', DFORGE_PAUSE_DIR: GATE });
await waitFor(`${GATE}/ns-handoff-locked.reached`);
const other = background(REPO, '-c', [
  '. "$1"; dr_locked "$(dr_lock_base "$2")" bash -c \'printf "\\n## Notes\\nkept by the other writer\\n" >> "$1"\' _ "$2"',
  '_', `${PROOT}/scripts/lib/lock.sh`, BLK_H,
]);
await sleep(1000);
write(`${GATE}/ns-handoff-locked.go`, '');
await Promise.all([paused, other]);
check('handoff: a note added during the write is kept', grepFile(BLK_H, (l) => l.includes('kept by the other writer')), '1');
check('handoff: and one Next session block remains', grepFile(BLK_H, (l) => l.startsWith('## Next session')), '1');

// --- Codex host: the launch command names the Codex client, not Claude ---
// The session knows its host (native-codex.md identifies it from callable tool
// schemas, never from an executable), so the adhoc and draft paths take it as a
// flag. A plan carries `Host: codex` in its header instead.
const CODEX_DESIGN = 'codex -m gpt-6.2-sol -c model_reasoning_effort=high';
const CODEX_BUILD = 'codex -m gpt-6.2-sol -c model_reasoning_effort=high';

await run(REPO, ['--adhoc', '--key', 'adhoc-c0dec0de', '--phase', 'design', '--host', 'codex', '--next', 'Scope item C with dforge:brainstorming']);
check('adhoc design on codex: exits 0', R.status, '0');
has('adhoc design on codex: sol launch command', R.out, CODEX_DESIGN);
lacks('adhoc design on codex: no astra launch command', R.out, 'gpt-6.2-astra');
lacks('adhoc design on codex: no claude launch command', R.out, 'claude --model');
await run(REPO, ['--adhoc', '--key', 'adhoc-c0dec0de', '--phase', 'build', '--host', 'codex', '--next', 'Commit items A and B']);
check('adhoc build on codex: exits 0', R.status, '0');
has('adhoc build on codex: sol launch command', R.out, CODEX_BUILD);
await run(REPO, ['--draft', 'docs/specs/draft.md', '--host', 'codex', '--next', 'Write the implementation plan with dforge:writing-plans']);
check('draft on codex: exits 0', R.status, '0');
has('draft on codex: sol launch command', R.out, CODEX_DESIGN);
await run(REPO, ['--adhoc', '--key', 'adhoc-c0dec0de', '--phase', 'build', '--host', 'claude', '--next', 'Commit items A and B']);
has('an explicit --host claude: keeps the claude launch command', R.out, 'claude --model sonnet --effort high');
await run(REPO, ['--adhoc', '--phase', 'build', '--host', 'gemini', '--next', 'x']);
check('an unknown --host: exits 2', R.status, '2');
await run(REPO, ['--adhoc', '--phase', 'build', '--host', '--next', 'x']);
check('--host without a value: exits 2', R.status, '2');

// A Codex plan's launch command comes from its own Execution line, exactly as a
// Claude plan's does. The header, not the flag, tells the plan path its host.
const CODEX_PLAN_REL = 'docs/plans/2026-01-01-codex.md';
const CODEX_LEDGER_DIR = `${REPO}/.dforge/sdd/2026-01-01-codex`;
const EXEC_CODEX = '**Host:** codex\n\n**Routing policy:** codex-v5\n\n**Execution:** inline — `codex gpt-6.2-sol / medium` — every task totals 4 or less';
writePlan(`${REPO}/${CODEX_PLAN_REL}`, EXEC_CODEX, PROG_NEXT);
await run(REPO, [CODEX_PLAN_REL]);
check('codex plan: exits 0', R.status, '0');
has('codex plan: launch command from the Execution line', R.out, 'codex -m gpt-6.2-sol -c model_reasoning_effort=medium');
lacks('codex plan: no fallback to reading the Execution line', R.out, 'see the **Execution:** line');

await run(REPO, ['--complete', CODEX_PLAN_REL]);
check('codex plan complete: exits 0', R.status, '0');
has('codex plan complete: the next sub-project launches the design tier', R.out, CODEX_DESIGN);
lacks('codex plan complete: no claude launch command', R.out, 'claude --model');

write(`${CODEX_LEDGER_DIR}/progress.md`, `# SDD ledger — plan: ${CODEX_PLAN_REL}\nTask 1: complete (commits a..b, review clean)\nTask 2: escalated inline -> subagent — fix round 3/3\n`);
await run(REPO, [CODEX_PLAN_REL]);
check('codex plan, old escalation line: exits 0', R.status, '0');
has('codex plan, old escalation line: keeps the Execution pair', R.out, 'model_reasoning_effort=medium');
lacks('codex plan, old escalation line: no claude launch command', R.out, 'claude --model');

// --- the same directory under a second POSIX spelling ---
// Under Git Bash /tmp and /c/Users/…/Temp can name one directory, so stripping
// pwd output off the plan path degrades the status line to an absolute path
// wherever the two spellings differ. Git resolves the relative path instead.
// The call stays spawned: only bash can enter the /c/ spelling.
const ALIAS_PLAN_REL = 'docs/plans/2026-01-01-alias.md';
if (win32 && /^[A-Za-z]:\//.test(ROOT)) {
  const ALT = `/${ROOT[0].toLowerCase()}${ROOT.slice(2)}`;
  if (sh('[ -d "$1" ] && [ "$1" != "$(cd "$2" && pwd)" ]', [ALT, REPO]).status === 0) {
    writePlan(`${REPO}/${ALIAS_PLAN_REL}`, EXEC_SUB, '');
    const r = sh('cd "$1" && bash "$2" "$3" 2>/dev/null', [ALT, SCRIPT, ALIAS_PLAN_REL]);
    check('mount alias: exits 0', r.status, '0');
    has('mount alias: the plan path stays relative', trim(r.stdout), `Plan \`${ALIAS_PLAN_REL}\``);
  }
}

// --- documents and progress kept in darkmem ---
// --- a service-only list does not stop the block ---
const SID = 's-next';
const NT = `${TMP}/${SID}.jsonl`;
write(`${HOME}/.claude/dforge/sessions/by-id/${SID}.json`, `${JSON.stringify({ session_id: 's-next', transcript_path: NT }, null, 2)}\n`);
write(NT, `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_dev', name: 'Bash', input: { description: 'Dev server', command: 'npm run dev', run_in_background: true } }] } })}\n`
  + `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_dev', content: 'Command running in background with ID: d1. Output is being written to: /tmp/d1.output.' }] } })}\n`);
await run(REPO, [PLAN_REL], { CLAUDE_CODE_SESSION_ID: SID });
check('service only: exits 0', R.status, '0');
has('service only: the block is printed', R.out, '## Next session');
has('service only: the services are named', R.out, 'Still running services: shell d1 (Dev server)');
rm(`${HOME}/.claude/dforge/sessions/by-id/${SID}.json`);

// --- a clean final review is current only for the head it names (C5) ---
const done3 = (...ls) => ledger('Task 1: complete (commits a..b, review clean)', 'Task 2: complete (commits b..c, review clean)', 'Task 3: complete (commits c..d, review clean)', ...ls);
const short = () => trim(git('-C', REPO, 'rev-parse', '--short', 'HEAD'));
const commit = (file, text, msg) => {
  write(`${REPO}/${file}`, text);
  git('-C', REPO, 'add', file);
  git('-C', REPO, 'commit', '-qm', msg);
};
git('-C', REPO, 'checkout', '-q', '-b', 'feat-c5');
let head7 = short();
done3(`Final review: clean (commits 0000000..${head7})`);
await run(REPO, [PLAN_REL]);
has('C5: current clean line routes to finishing', R.out, '**Next:** Run dforge:finishing-a-development-branch.');
commit('docs/dforge/plans/completed.md', 'note\n', 'docs: index');
await run(REPO, [PLAN_REL]);
has('C5: docs-only commits after the head keep it current', R.out, '**Next:** Run dforge:finishing-a-development-branch.');
// A git call that fails is no evidence the head still covers HEAD.
const REAL_GIT = trim(sh('command -v git').stdout);
for (const verb of ['rev-list --first-parent', 'log --format= --name-only']) {
  write(`${TMP}/git-fails/git`, `#!/usr/bin/env bash\ncase " $* " in *" ${verb} "*) exit 128 ;; esac\nexec "${REAL_GIT}" "$@"\n`);
  sh('chmod +x "$1"', [`${TMP}/git-fails/git`]);
  const r = await ns(REPO, [PLAN_REL], { PATH: `${TMP}/git-fails${path.delimiter}${process.env.PATH}` });
  has(`C5: a failed git ${verb.split(' ')[0]} routes to a scoped re-review, not finishing`, r.out, `Re-review ${head7}..HEAD`);
}
rm(`${TMP}/git-fails`);
commit('code.txt', 'x\n', 'fix: later');
await run(REPO, [PLAN_REL]);
has('C5: a later code commit routes to a scoped re-review', R.out, `Re-review ${head7}..HEAD`);
git('-C', REPO, 'reset', '-q', '--hard', head7);
git('-C', REPO, 'commit', '-q', '--amend', '-m', 'rewritten');
await run(REPO, [PLAN_REL]);
has('C5: a rewritten head routes to a full final review', R.out, 'Run the final whole-branch review, then dforge:finishing-a-development-branch.');
head7 = short();
done3(`Final review: clean (commits 0000000..${head7})`);
git('-C', REPO, 'checkout', '-q', '-');
git('-C', REPO, 'merge', '-q', '--no-ff', '--allow-unrelated-histories', '-m', 'merge feat-c5', 'feat-c5');
const merge7 = short();
await run(REPO, [PLAN_REL]);
has('C5: a base branch that merged the head routes to finishing', R.out, '**Next:** Run dforge:finishing-a-development-branch.');
commit('docs/dforge/plans/after-merge.md', 'note\n', 'docs: after merge');
await run(REPO, [PLAN_REL]);
has('C5: docs-only commits after the merge keep it current', R.out, '**Next:** Run dforge:finishing-a-development-branch.');
commit('base.txt', 'y\n', 'fix: on base');
await run(REPO, [PLAN_REL]);
has('C5: a code commit after the merge routes to a re-review from the merge', R.out, `Re-review ${merge7}..HEAD`);
git('-C', REPO, 'reset', '-q', '--hard', 'HEAD~3');
git('-C', REPO, 'branch', '-qD', 'feat-c5');
// A first-parent chain over 64 KiB (1,700 ids) must still find the head.
const baseC5 = trim(git('-C', REPO, 'rev-parse', 'HEAD'));
let stream = '';
for (let i = 1; i <= 1700; i++) {
  stream += `commit refs/heads/c5-long\ncommitter t <t@example.invalid> ${1700000000 + i} +0000\ndata 0\n`;
  if (i === 1) stream += `from ${baseC5}\n`;
  stream += '\n';
}
sh('git -C "$1" fast-import --quiet', [REPO], { input: stream });
git('-C', REPO, 'checkout', '-q', 'c5-long');
head7 = short();
done3(`Final review: clean (commits 0000000..${head7})`);
commit('long.txt', 'z\n', 'fix: after a long history');
await run(REPO, [PLAN_REL]);
has('C5: a later code commit over a long history routes to a scoped re-review', R.out, `Re-review ${head7}..HEAD`);
git('-C', REPO, 'checkout', '-q', '-');
git('-C', REPO, 'branch', '-qD', 'c5-long');

// --- Keep as-is keeps the branch pending (C9) ---
ledger('Task 1: complete (commits a..b, review clean)', 'Task 2: complete (commits b..c, review clean)', 'Task 3: complete (commits c..d, review clean)', 'Final review: clean (commits a..d)');
write(`${REPO}/.dforge/sdd/finish.json`, '{"action":"pr"}\n');
await run(REPO, ['--kept', PLAN_REL]);
check('kept: exits 0', R.status, '0');
has('kept: names the branch', R.out, trim(git('-C', REPO, 'branch', '--show-current')));
lacks('kept: never says complete', R.out, 'is complete');
has('kept: the finish choices stay open', R.out, 'merge, pr or discard');
check('kept: the no-plan finish record is cleared', kept(`${REPO}/.dforge/sdd/finish.json`), 'gone');

const SH = `${TMP}/stores-home`;
mkdir(SH);
const SR = `${TMP}/stores-repo`;
git('init', '-q', SR);
git('-C', SR, 'commit', '-q', '--allow-empty', '-m', 'init');
const M = storesHome(SH, SR, 'proj', 'darkmem', 'darkmem');
writePlan(`${M}/dforge/plans/2026-02-02-mirror.md`, '**Execution:** inline — `claude --model sonnet --effort high` — demo', '');
write(`${M}/work/sdd/2026-02-02-mirror/progress.md`, '# SDD ledger — plan: docs/dforge/plans/2026-02-02-mirror.md\nTask 1: complete (commits a..b, review clean)\n');
const dm = await ns(SR, ['docs/dforge/plans/2026-02-02-mirror.md'], { HOME: SH });
check('darkmem: exit 0', dm.status, '0');
has('darkmem: the plan is named', dm.out, 'docs/dforge/plans/2026-02-02-mirror.md');
has('darkmem: the mirror ledger is read', dm.out, `ledger \`${M}/work/sdd/2026-02-02-mirror/progress.md\``);
check("darkmem: the plan's handoff is written to the mirror",
  grepFile(`${M}/work/handoff/2026-02-02-mirror.md`, (l) => l.startsWith('## Next session')), '1');
check('darkmem: only that handoff and dotfiles sit beside it', ls(`${M}/work/handoff`).split('\n').filter((l) => l && !l.startsWith('.')).map((l) => `${l} `).join(''), '2026-02-02-mirror.md ');
// Claims stay in the checkout, never in the mirror (spec §4).
check('darkmem: nothing but the claims is written in the checkout', ls(`${SR}/.dforge/handoff`).split('\n').filter(Boolean).map((l) => `${l} `).join(''), 'claims ');

await teardown();
