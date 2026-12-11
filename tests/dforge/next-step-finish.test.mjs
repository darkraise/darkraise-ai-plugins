// next-step must name exactly one next action for every plan state. The
// finish part: finishing, each case in a repository of its own, then the Node
// checks of the retired node-port-next-step suite on a HOME of their own.
import fs from 'node:fs';
import path from 'node:path';
import {
  EXEC_SUB, HERE, PLAN_REL, PROG_NEXT, PROOT, R, S0, SCRIPT, background, check, cockpitAck, exists, git, gitTop, grepC, grepFile, has,
  inflightLive, isFile, lacks, lines, mkdir, ns, read, readOr, rm, run, script, setup, sh, sleep, teardown, trim, waitFor, write, writePlan,
  yesNo,
} from './next-step-parts.mjs';

const { TMP, HOME } = setup();
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;
const grepLines = (s, pred) => lines(s).filter(pred).join('\n');
const nextOf = (s) => grepLines(s, (l) => l.startsWith('**Next:**'));

// --- an auto run whose session started elsewhere (A5) ---
cockpitAck(HOME);
const NREPO = `${TMP}/nrepo`;
git('init', '-q', '-b', 'main', NREPO);
const NROOT = gitTop(NREPO);
writePlan(`${NREPO}/${PLAN_REL}`, EXEC_SUB, '');
git('-C', NREPO, 'add', '-A');
git('-C', NREPO, 'commit', '-qm', 'init');
const NLEDGER = `${NREPO}/.dforge/sdd/2026-01-01-demo/progress.md`;
write(NLEDGER, `# SDD ledger — plan: ${PLAN_REL}\nTask 1: complete (commits a..b, unreviewed)\n`);
const SA = 's-away';
const AWAY = { CLAUDE_CODE_SESSION_ID: SA };
const BY = `${HOME}/.claude/dforge/sessions/by-id/${SA}.json`;
mkdir(`${TMP}/elsewhere`);
write(`${HOME}/.claude/dforge/sessions/cockpit/${SA}`, `${Math.floor(Date.now() / 1000)}\n`);
check('A5: the auto run starts', script('auto-run', ['--session', SA, 'start', '--spec', 'docs/specs/demo.md', '--force'], { cwd: NREPO }).status, '0');
const promptOf = (s) => grepLines(s, (l) => l.startsWith('Start in '));
write(BY, json({ cwd: `${TMP}/elsewhere` }));
await run(NREPO, [PLAN_REL], AWAY);
has('auto run outside the starting directory (A5)', promptOf(R.out), `Your session starts elsewhere: run every command as \`cd '${NROOT}' && …\`.`);
lacks('auto run outside the starting directory: no enter it first (A5)', promptOf(R.out), 'enter it first');
write(BY, json({ cwd: NREPO }));
await run(NREPO, [PLAN_REL], AWAY);
has('auto run inside the starting directory (A5)', promptOf(R.out), `If your working directory is not \`${NROOT}\`, enter it first.`);
lacks('auto run inside the starting directory: no cd (A5)', promptOf(R.out), "cd '");
git('-C', NREPO, 'worktree', 'add', '-q', '-b', 'x', `${NREPO}/.worktrees/x`);
const NX = gitTop(`${NREPO}/.worktrees/x`);
write(`${NX}/.dforge/sdd/2026-01-01-demo/progress.md`, read(NLEDGER));
await run(NX, [PLAN_REL], AWAY);
has('auto run inside the starting directory: a worktree under it (A5)', promptOf(R.out), `If your working directory is not \`${NX}\`, enter it first.`);
lacks('auto run inside the starting directory: a worktree under it, no cd (A5)', promptOf(R.out), "cd '");
// A13: a session started in the primary, its bound run's checkout a linked
// worktree outside it, gets the worktree's own top level.
git('-C', NREPO, 'worktree', 'add', '-q', '-b', 'y', `${TMP}/nwt`);
const NWT = gitTop(`${TMP}/nwt`);
write(`${NWT}/.dforge/sdd/2026-01-01-demo/progress.md`, read(NLEDGER));
write(BY, json({ cwd: NREPO }));
await run(NWT, [PLAN_REL], AWAY);
has('a bound run in a linked worktree outside the start directory (A13)', promptOf(R.out), `run every command as \`cd '${NWT}' && …\``);
script('auto-run', ['--session', SA, 'stop'], { cwd: NREPO });
write(BY, json({ cwd: `${TMP}/elsewhere` }));
rm(`${HOME}/.claude/dforge/sessions/run/${SA}.json`, `${HOME}/.claude/dforge/sessions/run/${SA}.seen`);
await run(NX, [PLAN_REL], AWAY);
let h = (await ns(NX, ['--target', PLAN_REL], AWAY)).out;
has('no auto run keeps the prompt (A5)', promptOf(R.out),
  `Start in \`${NX}\` (branch x); its handoff is \`${h}\`. If your working directory is not \`${NX}\`, enter it first. Before anything else, claim it`);

// --- amendments, notes and a terminal block ---
const TR = `${TMP}/term`;
git('init', '-q', '-b', 'main', TR);
const TR_ROOT = gitTop(TR);
writePlan(`${TR}/${PLAN_REL}`, EXEC_SUB, '');
git('-C', TR, 'add', '-A');
git('-C', TR, 'commit', '-qm', 'init');
const AMD = `${TR}/.dforge/sdd/2026-01-01-demo`;
const TERM = { CLAUDE_CODE_SESSION_ID: 's-term' };
write(`${AMD}/amendments.md`, '## A1 — Task 1\nReason: r\nCost if wrong: c\n### Old\n````text\n### Task 1: First thing\n````\n### New\n````text\n### Task 1: Renamed thing\n````\n');
await run(TR, ['--print', PLAN_REL], TERM);
has('amendments: routing reads the amended task title', R.out, '**Next:** Start at Task 1 (Renamed thing).');
rm(`${AMD}/amendments.md`);
write(`${TMP}/notes-85.md`, '## State\n\ns1\n\n## Next session\n\nold block\n');
await run(TR, ['--notes', `${TMP}/notes-85.md`, PLAN_REL], TERM);
const TH = (await ns(TR, ['--target', PLAN_REL], TERM)).out;
check('notes: a Next session section in the notes is dropped',
  `${R.status}:${grepFile(TH, (l) => l.startsWith('## Next session'))}:${grepFile(TH, (l) => l === 's1')}:${grepFile(TH, (l) => l.includes('old block'))}`, '0:1:1:0');
const HDT = `${TR_ROOT}/.dforge/handoff`;
write(`${HDT}/other.md`, '# Other\n');
write(`${HDT}/claims/other`, 'session=s-term\n');
await run(TR, ['--complete', PLAN_REL], TERM);
check('terminal: claims under other keys are released, their handoffs kept',
  `${R.status}:${exists(`${HDT}/claims/other`) ? 'held' : 'released'}:${exists(`${HDT}/other.md`) ? 'kept' : 'gone'}:${grepC(R.err, (l) => l.includes(`next-step: kept ${HDT}/other.md (released)`))}`,
  '0:released:kept:1');
const term1 = R.out;
await run(TR, ['--complete', PLAN_REL], TERM);
check('A95: a second --complete prints the same terminal block',
  `${R.status}:${R.out === term1 ? 'same' : 'differs'}:${grepC(term1, (l) => l.startsWith('**Next:** Nothing — '))}:${grepC(R.out, (l) => l.startsWith('**Next:** Nothing — '))}`,
  '0:same:1:1');

// --- --kept reads the finish record in the plan's checkout ---
const KR = `${TMP}/kr`;
git('init', '-q', '-b', 'main', KR);
const KTOP = gitTop(KR);
const KP = 'docs/dforge/plans/k.md';
write(`${KR}/docs/dforge/specs/k.md`, '# K\n');
write(`${KR}/${KP}`, '# K Plan\n\n**Spec:** `docs/dforge/specs/k.md`\n\n**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 1\n\n## Task index\n\n1. One\n\n### Task 1: One\n\n**Items:** 2\n\nBody.\n');
const KREG = `${KR}/docs/dforge/registers/k.md`;
const KM1 = `${KR}/docs/dforge/registers/m1.md`;
const KRM = `${KR}/docs/dforge/roadmap.md`;
write(KREG, '# R\n\n**Covers:** docs/dforge/specs/k.md\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  + '| 1 | Assigned row | docs/dforge/plans/k.md | - | planned | - |\n| 2 | Cited row | - | - | open | - |\n| 3 | Other open row | - | - | open | - |\n| 4 | Another plan row | docs/dforge/plans/z.md | - | planned | - |\n');
write(KM1, '# M1\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  + '| 1 | Epic of k | `docs/dforge/specs/k.md` | - | doing | - |\n| 2 | Later epic | - | - | open | - |\n');
write(KRM, '# Roadmap\n\n| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n| M1 | One | all | `docs/dforge/registers/m1.md` | open | - |\n');
git('-C', KR, 'add', '-A');
git('-C', KR, 'commit', '-qm', 'init');
git('-C', KR, 'switch', '-q', '-c', 'auto/p');
const fck = (...args) => script('finish-choice', args, { cwd: KR });
const KFIN = `${KR}/.dforge/sdd/k/finish.json`;
fck('set', 'keep', '--base', 'main', '--plan', KP);
fck('answer', 'keep', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has('kept chosen keep: Status names the branch, folder and base', R.out, `**Status:** Plan \`${KP}\` is finished; its branch auto/p is kept in ${KTOP}, as chosen, and is not in main.`);
lacks('kept chosen keep: no finishing prompt', R.out, 'dforge:finishing-a-development-branch');
const next = nextOf(R.out);
lacks('kept chosen keep: Next leaves out the assigned row', next, 'Assigned row');
lacks('kept chosen keep: Next leaves out the cited row', next, 'Cited row');
lacks("kept chosen keep: Next leaves out the plan's epic", next, 'Epic of k');
has('kept chosen keep: Next names the other open row', next, 'Other open row');
rm(KFIN);
fck('set', 'keep', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has('kept chosen keep: no base, no clause', R.out, `is kept in ${KTOP}, as chosen.`);
const snap = [KREG, KM1, KRM].map(read);
await run(KR, ['--kept', KP]);
check('kept chosen keep: a write run changes no register or roadmap',
  `${R.status}:${[KREG, KM1, KRM].every((f, i) => readOr(f) === snap[i]) ? 'same' : ''}`, '0:same');
has('kept chosen keep: the marker says choice=keep', trim(readOr(`${KR}/.dforge/handoff/k.md`)), 'kind=kept branch=auto/p choice=keep key=');

rm(KFIN);
fck('set', 'wait', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has('kept unchosen keep: wait starts finishing', R.out, 'dforge:finishing-a-development-branch');
rm(KFIN);
await run(KR, ['--print', '--kept', KP]);
has('kept unchosen keep: no record starts finishing', R.out, 'dforge:finishing-a-development-branch');

fck('set', 'merge', '--base', 'main', '--plan', KP);
fck('answer', 'keep', '--blocked', 'deferred-rows', 'row A3 is deferred', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has('kept blocked: the prompt carries out the recorded merge', R.out, 'carry out the recorded merge into main; the run kept the branch because row A3 is deferred.');
const line = lines(R.out).filter((l) => l.includes('carry out the recorded')).pop() ?? '';
check('kept blocked: a waivable case ends with I have looked at', line.endsWith('I have looked at: row A3 is deferred.') ? 'ends' : line, 'ends');
fck('answer', 'keep', '--blocked', 'lock', 'held', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has('kept blocked: a rechecked case names its reason', R.out, 'because held.');
lacks('kept blocked: a rechecked case has no I have looked at', R.out, 'I have looked at:');

// A blocked no-plan record survives the write runs that clear one.
rm(KFIN);
const NOPLAN = `${KR}/.dforge/sdd/finish.json`;
for (const args of ['--adhoc --phase build --next x', `--kept ${KP}`, `--complete ${KP}`]) {
  rm(NOPLAN);
  fck('set', 'merge');
  fck('answer', 'keep', '--blocked', 'git', 'refused');
  await run(KR, args.split(' '), { CLAUDE_CODE_SESSION_ID: S0 });
  check(`no-plan blocked record survives: ${args}`, isFile(NOPLAN) && fs.statSync(NOPLAN).size > 0 ? 'kept' : 'gone', 'kept');
  rm(NOPLAN);
  fck('set', 'merge');
  await run(KR, args.split(' '), { CLAUDE_CODE_SESSION_ID: S0 });
  check(`no-plan blocked record survives: an unblocked one is still cleared by ${args}`, exists(NOPLAN) ? 'kept' : 'gone', 'gone');
}

// T of a plan with no ledger is the worktree made for it.
git('-C', KR, 'worktree', 'add', '-q', '../kr-made', '-b', 'feat-made');
const KMADE = gitTop(`${TMP}/kr-made`);
script('plan-worktree', ['mark', '--plan', KP], { cwd: KMADE });
await run(KR, ['--print', KP]);
has('T of a plan with no ledger: launches in its worktree', R.out, `Launch in \`${KMADE}\`:`);
has('T of a plan with no ledger: starts in its worktree', R.out, `Start in \`${KMADE}\``);
rm(`${KMADE}/.dforge/sdd/worktree.json`);
await run(KR, ['--print', KP]);
has('T of a plan with no ledger: with no record, the primary', R.out, `Launch in \`${KTOP}\`:`);

// A blocked keep run from the primary names the ledger's worktree.
git('-C', KR, 'worktree', 'add', '-q', '../kr-led', '-b', 'auto/q');
const KLED = gitTop(`${TMP}/kr-led`);
write(`${KLED}/.dforge/sdd/k/progress.md`, `# SDD ledger — plan: ${KP}\n`);
fck('set', 'merge', '--base', 'main', '--plan', KP);
fck('answer', 'keep', '--blocked', 'git', 'refused', '--plan', KP);
await run(KR, ['--print', '--kept', KP]);
has("kept from the primary: Status names the worktree's branch and folder", grepLines(R.out, (l) => l.startsWith('**Status:**')), `\`auto/q\` in \`${KLED}\``);
has('kept from the primary: starts in the worktree', R.out, `Start in \`${KLED}\``);

// --- --launch-in and T of a finished plan (spec §5) ---
const LR = `${TMP}/lr`;
git('init', '-q', '-b', 'main', LR);
const LTOP = gitTop(LR);
writePlan(`${LR}/${PLAN_REL}`, EXEC_SUB, PROG_NEXT);
git('-C', LR, 'add', '-A');
git('-C', LR, 'commit', '-qm', 'init');
git('-C', LR, 'worktree', 'add', '-q', '-b', 'lw', `${TMP}/lr-w`);
const LW = gitTop(`${TMP}/lr-w`);
await run(LR, ['--print', '--complete', PLAN_REL, '--launch-in', LW]);
has('launch-in: Launch in names the folder', R.out, `Launch in \`${LW}\`:`);
has('launch-in: Start in names the folder', R.out, `Start in \`${LW}\``);
await run(LR, ['--print', '--complete', PLAN_REL]);
has('launch-in: without the flag, in the primary, the primary', R.out, `Launch in \`${LTOP}\`:`);
script('plan-worktree', ['mark', '--plan', PLAN_REL], { cwd: LW });
await run(LW, ['--print', '--complete', PLAN_REL]);
has('launch-in: without the flag, in a made worktree, the primary', R.out, `Launch in \`${LTOP}\`:`);
rm(`${LW}/.dforge/sdd/worktree.json`);
await run(LW, ['--print', '--complete', PLAN_REL]);
has('launch-in: without the flag, in an unrecorded worktree, that worktree', R.out, `Launch in \`${LW}\`:`);
script('plan-worktree', ['cut', 'lw-cut'], { cwd: LW });
await run(LW, ['--print', '--complete', PLAN_REL]);
has('launch-in: without the flag, in a borrowed worktree, that worktree', R.out, `Launch in \`${LW}\`:`);
git('-C', LR, 'worktree', 'add', '-q', '-b', 'lw-legacy', '.worktrees/lw');
await run(`${LR}/.worktrees/lw`, ['--print', '--complete', PLAN_REL]);
has('launch-in: without the flag, in an unrecorded .worktrees/ worktree, the primary', R.out, `Launch in \`${LTOP}\`:`);
await run(LR, ['--print', '--adhoc', '--phase', 'build', '--next', 'x', '--launch-in', LW], { CLAUDE_CODE_SESSION_ID: S0 });
check('launch-in: with --adhoc is a usage error', R.status, '2');
git('init', '-q', `${TMP}/lr-other`);
mkdir(`${TMP}/lr-plain`);
await run(LR, ['--print', '--complete', PLAN_REL, '--launch-in', `${TMP}/lr-other`]);
const s1 = R.status;
await run(LR, ['--print', '--complete', PLAN_REL, '--launch-in', `${TMP}/lr-plain`]);
check('launch-in: a folder outside the repository is a usage error', `${s1}:${R.status}`, '2:2');

// --- --launch-in after a merge finished from a borrowed worktree (A26) ---
const BR = `${TMP}/br`;
git('init', '-q', '-b', 'main', BR);
const BTOP = gitTop(BR);
const BP = 'docs/dforge/plans/b.md';
write(`${BR}/docs/dforge/specs/b.md`, '# B\n');
write(`${BR}/${BP}`, '# B Plan\n\n**Spec:** `docs/dforge/specs/b.md`\n\n**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 1\n\n## Task index\n\n1. One\n\n### Task 1: One\n\n**Items:** 2\n\nBody.\n');
const BREG = `${BR}/docs/dforge/registers/b.md`;
write(BREG, '# R\n\n**Covers:** docs/dforge/specs/b.md\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  + '| 1 | Assigned row | docs/dforge/plans/b.md | - | planned | - |\n| 2 | Cited row | - | - | open | - |\n| 3 | Other open row | - | - | open | - |\n');
git('-C', BR, 'add', '-A');
git('-C', BR, 'commit', '-qm', 'init');
git('-C', BR, 'branch', 'base2');
git('-C', BR, 'worktree', 'add', '-q', `${TMP}/br-w`, 'base2');
const BW = gitTop(`${TMP}/br-w`);
script('plan-worktree', ['cut', 'feat-b', '--plan', BP], { cwd: BW });
write(`${BW}/work.txt`, 'work\n');
git('-C', BW, 'add', 'work.txt');
git('-C', BW, 'commit', '-qm', 'work');
git('-C', BR, 'merge', '-q', '--no-ff', '-m', 'merge feat-b', 'feat-b');
write(BREG, read(BREG)
  .replace('| Assigned row | docs/dforge/plans/b.md | - | planned |', '| Assigned row | docs/dforge/plans/b.md | - | done |')
  .replace('| Cited row | - | - | open |', '| Cited row | - | - | done |'));
git('-C', BR, 'commit', '-qam', 'register: b rows done');
script('plan-worktree', ['close', BW, '--branch', 'feat-b', '--base', 'main', '--plan', BP], { cwd: BR });
check('launch-in after a borrowed merge: close returned the worktree to base2', trim(git('-C', BW, 'branch', '--show-current')), 'base2');
await run(BR, ['--complete', BP, '--launch-in', BW]);
const BH = `${BW}/.dforge/handoff/b.md`;
check('launch-in after a borrowed merge: exits 0 and writes the handoff into the worktree',
  `${R.status}:${yesNo(BH)}:${yesNo(`${BTOP}/.dforge/handoff/b.md`)}`, '0:yes:no');
const hand = trim(readOr(BH));
lacks('launch-in after a borrowed merge: the block leaves out the assigned row', hand, 'Assigned row');
lacks('launch-in after a borrowed merge: the block leaves out the cited row', hand, 'Cited row');
has('launch-in after a borrowed merge: the block names the other open row', hand, 'Other open row');
has('launch-in after a borrowed merge: the marker holds base=main', grepLines(hand, (l) => l.startsWith('<!-- next-step: ')), ' base=main key=b ');
git('-C', BR, 'switch', '-q', '-c', 'away');
await run(BW, ['--print', '--handoff', BH]);
// As awk reads it: a missing file or one with no Next session prints nothing.
const bhLines = readOr(BH).split('\n');
const bhAt = bhLines.findIndex((l) => l.startsWith('## Next session'));
const stored = bhAt < 0 ? '' : trim(bhLines.slice(bhAt).join('\n'));
check('launch-in after a borrowed merge: with no checkout on main, the stored block and a note',
  `${R.status}:${R.out === stored ? 'same' : 'differs'}:${R.err}`, '0:same:next-step: kept as stored: no checkout is on main');
git('-C', BR, 'switch', '-q', 'main');

// --- completion in a feature workspace hands off there and names check-finish ---
// The workspace fixtures stay shell: they are sourced from fixtures/workspace.sh.
const ws = (fn, ...args) => trim(sh('. "$1"; shift; "$@"', [`${HERE}/fixtures/workspace.sh`, fn, ...args]).stdout);
const wsplan = (repo, name, spec) => write(`${repo}/docs/dforge/plans/${name}.md`,
  `# ${name}\n\n**Spec:** ${spec}\n**Execution:** inline — \`claude --model sonnet --effort high\` — small\n\n### Task 1: One\n\nBody.\n`);
// wsblock DIR ARGS…: next-step ARGS in DIR, both streams, with its Next lines
// and the prompt inside the fence after "Paste as the first prompt:".
const wsblock = async (dir, args) => {
  const r = await ns(dir, args);
  const out = trim(r.stdout + r.stderr);
  const prompt = [];
  let on = false;
  let inF = false;
  for (const l of lines(out)) {
    if (l.startsWith('Paste as the first prompt:')) {
      on = true;
      continue;
    }
    if (on && l === '```') {
      if (inF) break;
      inF = true;
      continue;
    }
    if (inF) prompt.push(l);
  }
  return { out, rc: r.status, next: nextOf(out), prompt: prompt.join('\n') };
};
const openToDone = (file) => write(file, read(file).replace(/\| open \| - \|$/gm, '| done | - |'));
const GP = 'docs/dforge/plans/2026-11-29-data-gates.md';
const LPL = 'docs/dforge/plans/2026-11-29-data-lane.md';
mkdir(`${TMP}/wsn`);
ws('ws_repo', `${TMP}/wsn/p`);
const WP = gitTop(`${TMP}/wsn/p`);
wsplan(WP, '2026-11-29-data-gates', 'docs/dforge/specs/data-gates-design.md');
wsplan(WP, '2026-11-29-data-lane', 'docs/dforge/specs/data-imports-design.md');
write(`${WP}/docs/dforge/plans/completed.md`, `# Completed plans\n\n- 2026-11-29 — \`${GP}\` — merged\n- 2026-11-29 — \`${LPL}\` — merged\n`);
write(`${WP}/.gitignore`, '.dforge/\n');
git('-C', WP, 'add', '-A');
git('-C', WP, 'commit', '-qm', 'plans');
git('-C', WP, 'worktree', 'add', '-q', '-b', 'feat/data-programme', '../p-data');
const WSD = gitTop(`${TMP}/wsn/p-data`);
ws('ws_hand', WSD, 'docs/dforge/registers/2026-11-28-data-programme.md');
script('plan-worktree', ['cut', 'plan/data-gates', '--plan', GP], { cwd: WSD });
write(`${WSD}/gates.txt`, 'gates\n');
git('-C', WSD, 'add', 'gates.txt');
git('-C', WSD, 'commit', '-qm', 'gates');
git('-C', WP, 'branch', '-f', 'feat/data-programme', 'plan/data-gates');
script('plan-worktree', ['close', WSD, '--branch', 'plan/data-gates', '--base', 'feat/data-programme', '--plan', GP], { cwd: WP });
let b = await wsblock(WSD, ['--complete', GP]);
check('A6: completion in a workspace writes the handoff there — exits 0 on the workspace branch',
  `${b.rc}:${trim(git('-C', WSD, 'branch', '--show-current'))}`, '0:feat/data-programme');
check('A6: completion in a workspace writes the handoff there — the handoff file',
  isFile(`${WSD}/.dforge/handoff/2026-11-29-data-gates.md`) ? 'there' : 'missing', 'there');
has('A6: completion in a workspace writes the handoff there — the launch folder', b.out, `Launch in \`${WSD}\`:`);

const LANE = ws('ws_lane_hand', WSD, LPL);
b = await wsblock(LANE, ['--complete', LPL]);
check("A30: a lane plan's completion targets the workspace — the handoff file",
  `${b.rc}:${isFile(`${WSD}/.dforge/handoff/2026-11-29-data-lane.md`) ? 'there' : 'missing'}`, '0:there');
has("A30: a lane plan's completion targets the workspace — the launch folder", b.out, `Launch in \`${WSD}\`:`);
lacks("A30: a lane plan's completion targets the workspace — not the primary", b.out, `Launch in \`${WP}\``);

openToDone(`${WSD}/docs/dforge/registers/2026-11-28-data-programme.md`);
openToDone(`${WSD}/docs/dforge/registers/data-gates.md`);
b = await wsblock(WSD, ['--print', '--complete', GP]);
has('A11: an epic-register programme with no open row names check-finish — the command', b.next, 'bash <plugin-root>/scripts/workspace check-finish');
has('A11: an epic-register programme with no open row names check-finish — the finishing skill', b.next, 'dforge:finishing-a-development-branch');
lacks('A11: an epic-register programme with no open row names check-finish — not Nothing', b.next, 'Nothing —');

const MR = `${TMP}/wsm/p`;
git('init', '-q', '-b', 'main', MR);
write(`${MR}/.gitignore`, '.dforge/\n');
write(`${MR}/docs/dforge/specs/media.md`, '');
write(`${MR}/docs/dforge/specs/mp.md`, '');
const MEDIA = `${MR}/docs/dforge/roadmaps/media.md`;
write(MEDIA, '# Media — roadmap\n\n**Product:** media\n**Spec:** docs/dforge/specs/media.md\n\n'
  + '| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n'
  + '| M1 | One | done | docs/dforge/registers/m1.md | closed | audit |\n'
  + '| M2 | Two | done | docs/dforge/registers/m2.md | open | - |\n');
for (const m of ['m1', 'm2']) {
  write(`${MR}/docs/dforge/registers/${m}.md`, `# ${m}\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n`
    + '| 1 | Epic | docs/dforge/specs/mp.md | - | done | - |\n');
}
wsplan(MR, '2026-11-29-mp', 'docs/dforge/specs/mp.md');
write(`${MR}/docs/dforge/plans/completed.md`, '# Completed plans\n\n- 2026-11-29 — `docs/dforge/plans/2026-11-29-mp.md` — merged\n');
git('-C', MR, 'add', '-A');
git('-C', MR, 'commit', '-qm', 'init');
git('-C', MR, 'worktree', 'add', '-q', '-b', 'feat/media', '../p-media');
const MWS = gitTop(`${TMP}/wsm/p-media`);
const MWS_MEDIA = `${MWS}/docs/dforge/roadmaps/media.md`;
const M2_OPEN = '| M2 | Two | done | docs/dforge/registers/m2.md | open | - |';
const M2_CLOSED = '| M2 | Two | done | docs/dforge/registers/m2.md | closed | audit |';
ws('ws_hand', MWS, 'docs/dforge/roadmaps/media.md');
b = await wsblock(MWS, ['--print', '--complete', 'docs/dforge/plans/2026-11-29-mp.md']);
has('A11: a roadmap programme names the audit, then check-finish — the last milestone open', b.prompt, 'Close milestone M2 (Two) of `docs/dforge/roadmaps/media.md`');
write(MWS_MEDIA, read(MWS_MEDIA).replace(M2_OPEN, M2_CLOSED));
b = await wsblock(MWS, ['--print', '--complete', 'docs/dforge/plans/2026-11-29-mp.md']);
has('A11: a roadmap programme names the audit, then check-finish — every milestone closed', b.next, 'bash <plugin-root>/scripts/workspace check-finish');
lacks('A11: a roadmap programme names the audit, then check-finish — not Nothing', b.next, 'Nothing —');

// --- a workspace record caught mid-write is unreadable, not a programme of none ---
const MREC = `${MWS}/.dforge/sdd/workspace.json`;
write(MWS_MEDIA, read(MWS_MEDIA).replace(M2_CLOSED, M2_OPEN));
await run(MWS, ['--project'], { CLAUDE_CODE_SESSION_ID: S0 });
const MPH = `${MWS}/.dforge/handoff/adhoc-a0000000.md`;
check('UX-4: a truncated workspace record — the project handoff is written first', `${R.status}:${isFile(MPH) ? 'yes' : ''}`, '0:yes');
const record = read(MREC);
write(MREC, '{"programme": "docs/dforge/road');
await run(MWS, ['--print', '--handoff', MPH]);
check('UX-4: a truncated workspace record — --print --handoff is unreadable (exit 2), never gone',
  `${R.status}:${R.err}`, `2:next-step: cannot read the workspace record ${MREC}; repair it first`);
await run(MWS, ['--project'], { CLAUDE_CODE_SESSION_ID: S0 });
check('UX-4: a truncated workspace record — --project refuses and keeps the handoff', `${R.status}:${isFile(MPH) ? 'kept' : ''}`, '2:kept');
write(MREC, record);
await run(MWS, ['--print', '--handoff', MPH]);
has('UX-4: a truncated workspace record — once it parses, the block is recomputed', `${R.status}:${R.out}`, '0:## Next session');

// --- The Node checks of the retired node-port-next-step suite, on their own HOME ---
const NP = `${TMP}/np`;
const NPHOME = `${NP}/home`;
mkdir(NPHOME);
const NOW = 1700000000;
const NPENV = { HOME: NPHOME, DFORGE_NOW: NOW, MSYS_NO_PATHCONV: 1, DFORGE_NO_SETTINGS: 1 };
for (const key of ['DFORGE_FLOCK', 'DFORGE_NODE_VERSION_FOR_TEST', 'DFORGE_CORE_DIR_FOR_TEST', 'DFORGE_NEXT_STEP_HANDOFF', 'DFORGE_PAUSE_AT',
  'DFORGE_PAUSE_DIR', 'DFORGE_FAIL_AT', 'CLAUDE_CODE_SESSION_ID', 'DR_LOCK_TENTHS', 'AR_SESSION', 'AR_VERSION_CHECKED', 'AR_RUN_FILE',
  'AR_RUN_FILE_SESSION', 'AR_RESOLVE', 'AR_LOCK_PRIMARY']) NPENV[key] = undefined;
// npNs NAME DIR ARGS [CALL_ENV] [WANT]: one call, checked to exit WANT.
const NPR = { out: '', err: '' };
const npNs = async (name, dir, args, callEnv = {}, want = 0) => {
  const r = await ns(dir, args, { ...NPENV, ...callEnv });
  NPR.out = r.stdout;
  NPR.err = r.stderr;
  check(`${name}: exits ${want}`, r.status, String(want));
};
const NREPO2 = `${NP}/repo`;
git('init', '-q', '-b', 'main', NREPO2);
const D = `${NREPO2}/docs/dforge`;
mkdir(`${D}/registers`);
write(`${NREPO2}/.gitignore`, '.dforge/\n.wt/\n');
write(`${D}/specs/draft.md`, '# Draft\n');
write(`${D}/specs/demo.md`, '# Spec\n');
write(`${D}/specs/prog.md`, '# Program\n');
const planFile = (name, ...header) => write(`${D}/plans/${name}.md`, `# ${name}\n\n**Spec:** docs/dforge/specs/demo.md\n`
  + '**Execution:** inline — `claude --model sonnet --effort high` — small\n'
  + header.map((l) => `${l}\n`).join('')
  + '\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n');
for (const p of ['start', 'resume', 'final', 'kept', 'done']) planFile(`2026-11-0${p.length}-${p}`);
planFile('2026-11-10-sub', '**Program:** `docs/dforge/specs/prog.md` — sub-project 1 of 3 — next: Second part');
planFile('2026-11-12-codex', '**Host:** codex', '**Execution:** inline — codex gpt-6.2-sol / high');
const P = (n) => `docs/dforge/plans/${fs.readdirSync(`${D}/plans`).sort().filter((f) => f.endsWith(`-${n}.md`)).join('\n')}`;
const K = (n) => path.posix.basename(P(n), '.md');
write(`${D}/plans/completed.md`, `# Completed plans\n\n- 2026-10-01 — \`${P('done')}\` — merged\n`);
write(`${D}/registers/m1.md`, '# M1\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | docs/dforge/specs/demo.md | - | open | - |\n');
write(`${D}/roadmap.md`, '# Shop — roadmap\n\n**Product:** a shop\n**Spec:** docs/dforge/specs/demo.md\n\n'
  + '| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n'
  + '| M0 | Zero | done | - | closed | - |\n'
  + '| M1 | One | done | docs/dforge/registers/m1.md | open | - |\n');
git('-C', NREPO2, 'add', '-A');
git('-C', NREPO2, 'commit', '-qm', 'init');
const npLedger = (n, ...ls) => write(`${NREPO2}/.dforge/sdd/${K(n)}/progress.md`, `# SDD ledger — plan: ${P(n)}\n${ls.map((l) => `${l}\n`).join('')}`);
npLedger('resume', 'Task 1: complete (commits a..b, unreviewed) — done: x', 'Task 2: implementer inline (assigned; base abc)');
npLedger('final', 'Task 1: complete (commits a..b) — x', 'Task 2: complete (commits b..c) — x', 'Task 3: complete (commits c..d) — x');
git('-C', NREPO2, 'worktree', 'add', '-q', '-b', 'feature', `${NREPO2}/.wt/feature`);
const WT = `${NREPO2}/.wt/feature`;
write(`${NREPO2}/.dforge/sdd/${K('kept')}/finish.json`, '{"action":"keep","base":"main"}\n');

const S1 = 'a1111111-0000-0000-0000-000000000000';
const S2 = 'b2222222-0000-0000-0000-000000000000';
const S3 = 'c3333333-0000-0000-0000-000000000000';
const HO = `${NREPO2}/.dforge/handoff`;
const CLAIMS = `${HO}/claims`;
const safe = (s) => s.replace(/[^A-Za-z0-9]/g, '-');
const beat = (sid) => write(`${NPHOME}/.claude/dforge/sessions/cockpit/${safe(sid)}`, `${NOW}\n`);
const claim = (key, sid, age) => write(`${CLAIMS}/${key}`, `session=${sid}\nat=${NOW - age}\n`);
const errCount = (re) => grepC(NPR.err, re);
// ls: no dotfiles.
const lsJoin = (dir) => fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort().map((f) => `${f} `).join('');

// --- plain: a new handoff, then one with notes of its own ---
let CALL = { CLAUDE_CODE_SESSION_ID: S1 };
await npNs('plain, new handoff', NREPO2, [P('resume')], CALL);
check('plain: the handoff ends on its marker', lines(read(`${HO}/${K('resume')}.md`)).pop(),
  `<!-- next-step: kind=plan key=${K('resume')} session=${S1} done=1 closed=1 subject=${P('resume')} at=${NOW} -->`);
check('plain: the turn record', lines(read(`${NPHOME}/.claude/dforge/sessions/turns/${safe(S1)}.next`))[0],
  lines(NPR.out).filter((l) => l.startsWith('**Status:** ')).map((l) => `status=${l.slice('**Status:** '.length)}`).join('\n'));
write(`${HO}/${K('resume')}.md`, '# Handoff\n\n## Notes\n\nmine\r\n\n## Next session\n\nold block\n<!-- next-step: kind=plan -->\n\n## After\n\nkept too\n');
await npNs('plain, notes kept and the block replaced', NREPO2, [P('resume')], CALL);
write(`${HO}/${K('resume')}.md`, '# Handoff\n\n## Notes only\n\nno block yet');
await npNs('plain, a handoff with no block gains one', NREPO2, [P('resume')], CALL);

// --- --notes: the notes replace, the file goes ---
// Notes live under HOME, which each side gets back before it runs.
const NOTES = `${NPHOME}/notes.md`;
write(NOTES, '# Mine\n\n## Done\n\n- a\r\n\n## Next session\n\nstale\n<!-- next-step: kind=x -->\n## Left\n\n- b\n\n \t\n\n');
await npNs('--notes', NREPO2, ['--notes', NOTES, P('resume')], CALL);
check('--notes: the notes file is deleted', exists(NOTES) ? 'kept' : 'deleted', 'deleted');
write(`${NREPO2}/notes-rel.md`, 'just one line');
await npNs('--notes, a relative file', NREPO2, ['--notes', 'notes-rel.md', P('final')], CALL);
await npNs('--notes, no such file', NREPO2, ['--notes', `${NP}/nope.md`, P('resume')], CALL, 2);
await npNs('--notes naming the handoff itself', NREPO2, ['--notes', `${HO}/${K('resume')}.md`, P('resume')], CALL, 2);

// --- --complete, --kept and --launch-in; the finish records ---
write(`${NREPO2}/.dforge/sdd/finish.json`, '{"answer":"merge"}\n');
write(`${WT}/.dforge/sdd/finish.json`, '{"blocked":{"case":"x"},"action":"pr"}\n');
await npNs("--complete keeps the primary's record with no session and a blocked one", WT, ['--complete', P('start')], CALL);
check("--complete keeps the primary's record with no session", exists(`${NREPO2}/.dforge/sdd/finish.json`) ? 'kept' : 'gone', 'kept');
check('--complete keeps a blocked record', exists(`${WT}/.dforge/sdd/finish.json`) ? 'kept' : 'gone', 'kept');
write(`${NREPO2}/.dforge/sdd/finish.json`, '[1]\n');
write(`${WT}/.dforge/sdd/finish.json`, '{"blocked":false}\n');
await npNs("--kept keeps the primary's record with no session and removes an unblocked one", WT, ['--kept', P('kept')], CALL);
check("--kept keeps the primary's non-object record", exists(`${NREPO2}/.dforge/sdd/finish.json`) ? 'kept' : 'gone', 'kept');
check("--kept removes the caller's unblocked record", exists(`${WT}/.dforge/sdd/finish.json`) ? 'kept' : 'gone', 'gone');
write(`${NREPO2}/.dforge/sdd/finish.json`, 'not json\n');
await npNs('--kept, unparsable record removed', NREPO2, ['--kept', P('kept')], CALL);
await npNs('--complete --launch-in', NREPO2, ['--complete', '--launch-in', WT, P('start')], CALL);
await npNs('--kept --launch-in', NREPO2, ['--kept', '--launch-in', WT, P('kept')], CALL);
await npNs('--complete of a plan with a next sub-project', NREPO2, ['--complete', P('sub')], CALL);

// --- draft, adhoc, project, codex ---
await npNs('--draft', NREPO2, ['--draft', 'docs/dforge/specs/draft.md', '--next', 'Write the plan'], CALL);
await npNs('--adhoc', NREPO2, ['--adhoc', '--phase', 'build', '--next', 'Finish the list'], CALL);
await npNs('--adhoc, codex host', NREPO2, ['--host', 'codex', '--adhoc', '--phase', 'design', '--next', 'Write it!'], CALL);
await npNs('--project', NREPO2, ['--project'], CALL);
await npNs('codex plan', NREPO2, [P('codex')], CALL);
CALL = {};
await npNs('--adhoc --key, no session', NREPO2, ['--key', 'adhoc-0123abcd', '--adhoc', '--phase', 'build', '--next', 'Go'], CALL);
await npNs('--adhoc with neither session nor key', NREPO2, ['--adhoc', '--phase', 'build', '--next', 'Go'], CALL, 2);
await npNs('plain, no session: no turn record or claim', NREPO2, [P('final')], CALL);

// --- supersede, release, consume ---
CALL = { CLAUDE_CODE_SESSION_ID: S1 };
write(`${WT}/.dforge/handoff/${K('resume')}.md`, '# Handoff\n\nstale copy\n');
claim(K('resume'), S1, 60);
await npNs('a copy in another checkout is superseded, the claim released', NREPO2, [P('resume')], CALL);
check('supersede: the other copy goes', errCount(new RegExp(`^next-step: superseded .*/\\.wt/feature/\\.dforge/handoff/${K('resume')}\\.md$`)), '1');
// Session S1 claimed two other handoffs: one names finished work, one a plan
// in flight. With --notes the first is consumed and the second kept.
const marked = (kind, key, subject) => `# Handoff\n\n## Next session\n\nx\n<!-- next-step: kind=${kind} key=${key} session=${S1} done=1 closed=0 subject=${subject} at=${NOW} -->\n`;
write(`${HO}/${K('done')}.md`, marked('plan', K('done'), P('done')));
write(`${HO}/${K('resume')}.md`, marked('plan', K('resume'), P('resume')));
write(`${HO}/draft.md`, marked('draft', 'draft', 'docs/dforge/specs/draft.md'));
claim(K('done'), S1, 60);
claim(K('resume'), S1, 60);
claim('draft', S1, 60);
claim('other', S2, 60);
write(NOTES, 'carried\n');
await npNs("--notes consumes this session's finished claims, keeps unfinished ones", NREPO2, ['--notes', NOTES, P('final')], CALL);
check("consume: the finished plan's handoff", errCount(new RegExp(`^next-step: consumed .*/${K('done')}\\.md \\(claimed by this session\\)$`)), '1');
check('consume: the plan in flight is kept', errCount(new RegExp(`^next-step: kept .*/${K('resume')}\\.md \\(released\\)$`)), '1');
check('consume: the unplanned draft is kept', errCount(/^next-step: kept .*\/draft\.md \(released\)$/), '1');
check("consume: another session's claim stays", lsJoin(CLAIMS), 'other ');
claim(K('resume'), S1, 60);
await npNs('without --notes the claimed handoffs are kept, the claims released', NREPO2, [P('final')], CALL);

// An unreadable claimed copy stops the write rather than being consumed with
// its questions unread. Root reads a mode-000 file, so it proves nothing there.
if (process.platform !== 'win32' && process.getuid?.() !== 0) {
  const unreadable = `${WT}/.dforge/handoff/${K('done')}.md`;
  write(unreadable, '# Handoff\n\n## Open questions\n- Publish the report?\n');
  claim(K('done'), S1, 60);
  write(NOTES, 'carried\n');
  fs.chmodSync(unreadable, 0o000);
  await npNs('--notes over an unreadable claimed copy', NREPO2, ['--notes', NOTES, P('final')], CALL, 1);
  fs.chmodSync(unreadable, 0o644);
  check('an unreadable claimed copy: the error names it', errCount(new RegExp(`^next-step: cannot read .*/${K('done')}\\.md: `)), '1');
  check('an unreadable claimed copy is not consumed', exists(unreadable) ? 'kept' : 'gone', 'kept');
  rm(unreadable, `${CLAIMS}/${K('done')}`);
}

// --- a claimed handoff keeps its open questions ---
write(`${WT}/.dforge/handoff/${K('resume')}.md`, '# Handoff\n\n## Open questions\n- Which workspace?\n  Include the build path.\n- Ship it?\n');
claim(K('resume'), S1, 60);
write(NOTES, '# Notes\n\nno questions here\n');
await npNs('--notes over a claimed handoff with open questions', NREPO2, ['--notes', NOTES, P('resume')], CALL);
has('a claimed handoff keeps its open questions: both carried into the rewrite', read(`${HO}/${K('resume')}.md`),
  '## Open questions\n\n- Which workspace?\n  Include the build path.\n- Ship it?\n');
write(`${WT}/.dforge/handoff/${K('done')}.md`, '# Handoff\n\n## Open questions\n- Publish the report?\n');
claim(K('done'), S1, 60);
write(NOTES, 'carried\n');
await npNs('--notes over another claimed key whose question it does not carry', NREPO2, ['--notes', NOTES, P('final')], CALL);
check('a claimed handoff keeps its open questions: the uncarried copy is kept',
  errCount(new RegExp(`^next-step: kept .*/\\.wt/feature/\\.dforge/handoff/${K('done')}\\.md \\(released\\)$`)), '1');
check('a claimed handoff keeps its open questions: the copy still asks', exists(`${WT}/.dforge/handoff/${K('done')}.md`) ? 'kept' : 'gone', 'kept');
write(`${HO}/${K('resume')}.md`, marked('plan', K('resume'), P('resume')));

// --- terminal: nothing open, so the block is printed, not written ---
openToDone(`${D}/registers/m1.md`);
openToDone(`${D}/roadmap.md`);
write(`${D}/roadmap.md`, read(`${D}/roadmap.md`).replace(/\| M1 \| One \| done \| docs\/dforge\/registers\/m1\.md \| done \| - \|$/m,
  '| M1 | One | done | docs/dforge/registers/m1.md | closed | - |'));
write(`${WT}/.dforge/handoff/${K('done')}.md`, '# Handoff\n\nold\n');
write(`${HO}/${K('done')}.md`, '# Handoff\n\nold\n');
claim(K('done'), S1, 60);
claim(K('resume'), S1, 60);
write(NOTES, 'terminal notes\n');
await npNs('--complete, terminal: copies removed, notes deleted', NREPO2, ['--notes', NOTES, '--complete', P('done')], CALL);
check('--complete, terminal: Next is Nothing', grepC(NPR.out, (l) => l.startsWith('**Next:** Nothing — ')), '1');
check('--complete, terminal: no copy of the key is left', [`${HO}/${K('done')}.md`, `${WT}/.dforge/handoff/${K('done')}.md`].filter(exists).length, '0');
await npNs('--project, terminal: the adhoc handoff stays', NREPO2, ['--project'], CALL);
check('--project, terminal: Next is Nothing', grepC(NPR.out, (l) => l.startsWith('**Next:** Nothing — ')), '1');

// --- refusals: a live claim, background work ---
claim(K('final'), S2, 7200);
beat(S2);
await npNs("another live session's claim exits 7", NREPO2, [P('final')], {}, 7);
check('a live claim: the holder is named', errCount(new RegExp(`^next-step: handoff ${K('final')} is held by b2222222 \\(live, claimed 2h ago\\)$`)), '1');
await npNs("this session's own claim writes", NREPO2, [P('final')], { CLAUDE_CODE_SESSION_ID: S2 });
inflightLive(S3, NPHOME);
await npNs('background work running exits 5', NREPO2, [P('resume')], { CLAUDE_CODE_SESSION_ID: S3 }, 5);
check('background work: the list is printed first', lines(NPR.out)[0], 'in-flight: 1 background launch(es) still running:');
await npNs('--print with background work running', NREPO2, ['--print', P('resume')], { CLAUDE_CODE_SESSION_ID: S3 });

// --- a Node next-step and a shell handoff claim race on one key ---
// Both sides stay spawned: one pauses holding the claims lock.
rm(CLAIMS);
mkdir(CLAIMS);
beat(S2);
const HANDOFF_SCRIPT = `${PROOT}/scripts/handoff`;
const PAUSE = `${NP}/pause`;
const nsCall = (extra) => background(NREPO2, SCRIPT, [P('final')], { ...NPENV, CLAUDE_CODE_SESSION_ID: S1, ...extra });
const claimCall = (extra) => background(NREPO2, HANDOFF_SCRIPT, ['claim', `${HO}/${K('final')}.md`], { ...NPENV, CLAUDE_CODE_SESSION_ID: S2, ...extra });
for (const first of ['node', 'claim']) {
  rm(PAUSE, `${CLAIMS}/${K('final')}`);
  mkdir(PAUSE);
  const paused = { DFORGE_PAUSE_AT: 'lock-held', DFORGE_PAUSE_DIR: PAUSE };
  const holder = first === 'node' ? nsCall(paused) : claimCall(paused);
  await waitFor(`${PAUSE}/lock-held.reached`, 300, 50);
  check(`race, ${first} first: it holds the claims lock`, exists(`${PAUSE}/lock-held.reached`) ? 'yes' : '', 'yes');
  const second = first === 'node' ? claimCall({}) : nsCall({});
  await sleep(500);
  write(`${PAUSE}/lock-held.go`, '');
  const [a, c] = await Promise.all([holder, second]);
  const nsR = first === 'node' ? a : c;
  const claimR = first === 'node' ? c : a;
  check(`race, ${first} first: S2's claim stands`, lines(readOr(`${CLAIMS}/${K('final')}`)).filter((l) => l.startsWith('session=')).map((l) => l.slice(8)).join('\n'), S2);
  check(`race, ${first} first: the claim exits 0`, claimR.status, '0');
  if (first === 'node') check('race, node first: next-step wrote', nsR.status, '0');
  else check('race, claim first: next-step refuses the held key', nsR.status, '7');
}

await teardown();
