// Acceptance QA for "Auto runs follow the worktree setting": each statement
// A1-A12, A20 and A21 of docs/dforge/specs/2026-11-08-auto-run-worktree-setting-design.md
// is checked through the CLI (scripts/auto-run) in throwaway repositories.
// Once auto-run-worktree-setting-qa.acceptance.test.sh: one node:test per
// shell check, under its name; --test-name-pattern picks statements.
import fs from 'node:fs';
import {
  S, beat, call, check, edit, exists, git, gitTry, json, lines, pick, read, runStateFile, setup, teardown, trim, write,
} from './auto-run-parts.mjs';

setup();
const TMP = S.TMP;
const SPEC = 'docs/dforge/specs/2026-10-13-widget-design.md';
let REPO = '';
let CWD = '';
let STATE_REPO = '';

const ar = (...args) => {
  beat('s-1');
  return call(CWD, ['--session', 's-1', ...args], { DFORGE_BIND_WAIT: undefined });
};
// The status of a call whose output the shell sent to /dev/null.
const arc = async (...args) => (await ar(...args)).status;
const arOut = async (...args) => trim((await ar(...args)).stdout);
const gi = (...args) => git('-C', CWD, ...args);
const giTry = (...args) => gitTry('-C', CWD, ...args);
const stateFile = () => runStateFile(STATE_REPO);
const ts = (v) => (typeof v === 'string' ? v : JSON.stringify(v === undefined ? null : v));
const fld = (f) => {
  const v = json(stateFile());
  return v === undefined ? '' : ts(v[f]);
};
const snap = () => pick(json(stateFile()), ['branch', 'branchBase', 'carried', 'isolation', 'phase', 'base']);
const count = (text, needle) => lines(text).filter((l) => l.includes(needle)).length;
const has = (text, literal) => (text.includes(literal) ? 'yes' : 'no');
const sorted = (text) => lines(text).sort().join('\n');

// newrepo NAME: a repository on main with tracked files
function newrepo(name) {
  REPO = `${TMP}/${name}`;
  CWD = REPO;
  STATE_REPO = REPO;
  git('init', '-q', '-b', 'main', REPO);
  for (const f of ['tracked/a.txt', 'tracked/b.txt', 'tracked/c.txt', 'docs/notes.md', 'rename-me.txt']) write(`${REPO}/${f}`, `base ${f}\n`);
  git('-C', REPO, 'add', '.');
  git('-C', REPO, 'commit', '-q', '-m', 'base');
}
// startrun [start flags]: start a run in CWD, commit its register, attach a plan
async function startrun(...flags) {
  await ar('start', '--spec', SPEC, '--register', 'docs/r.md', '--force', ...flags);
  gi('add', '-A', '--', 'docs');
  if (giTry('diff', '--cached', '--quiet') !== 0) gi('commit', '-q', '-m', 'register');
  await ar('attach', '--plan', 'docs/plan.md');
}
// what Setup does: the run's branch, then setup-branch
async function inplaceBranch() {
  gi('switch', '-q', '-c', 'auto/widget');
  return arc('setup-branch', 'auto/widget');
}
const append = (file, text) => fs.appendFileSync(file, text);
// dirty [plain]: a modified file, untracked files, an unstaged rename (intent-to-add unless plain: git cannot merge past one)
function dirty(plain = '') {
  append(`${CWD}/tracked/a.txt`, 'changed\n');
  write(`${CWD}/loose.txt`, 'new\n');
  write(`${CWD}/newdir/x.txt`, 'x\n');
  write(`${CWD}/newdir/deep/y.txt`, 'y\n');
  fs.renameSync(`${CWD}/rename-me.txt`, `${CWD}/renamed.txt`);
  if (plain !== 'plain') gi('add', '-N', 'renamed.txt');
}
const DIRTY_WANT = ['loose.txt', 'newdir/deep/y.txt', 'newdir/x.txt', 'rename-me.txt', 'renamed.txt', 'tracked/a.txt'].sort().join('\n');
// the content of every dirty path and the full status
function fingerprint() {
  let out = '';
  for (const p of DIRTY_WANT.split('\n')) out += exists(`${CWD}/${p}`) ? `${JSON.stringify(read(`${CWD}/${p}`))} ${p}\n` : `absent ${p}\n`;
  return out + gi('status', '--porcelain=v1', '-z', '--untracked-files=all').replace(/\0/g, '|');
}

// --- A1 ---
newrepo('a1');
await startrun('--isolation', 'in-place');
check('A1: start --isolation in-place records isolation "in-place"', JSON.stringify(json(stateFile())?.isolation ?? null), '"in-place"');
check('A1: status prints isolation in-place', count(await arOut('status'), 'isolation in-place'), '1');
newrepo('a1w');
await startrun('--isolation', 'worktree');
check('A1: start --isolation worktree records isolation "worktree"', JSON.stringify(json(stateFile())?.isolation ?? null), '"worktree"');

// --- A2 ---
{
  newrepo('a2');
  await startrun();
  check('A2: a start without --isolation reads as isolation worktree', count(await arOut('status'), 'isolation worktree'), '1');
  edit(stateFile(), (v) => {
    delete v.isolation;
    return v;
  });
  check('A2: the old state file has no isolation field', String('isolation' in (json(stateFile()) ?? {})), 'false');
  check('A2: a state file without isolation reads as isolation worktree', count(await arOut('status'), 'isolation worktree'), '1');
  gi('switch', '-q', '-c', 'feature');
  let status = await arc('phase', 'execute');
  check('A2: an old run behaves as a worktree run: the primary checkout on another branch is refused', `${status}:${fld('phase')}`, '4:spec');
  gi('switch', '-q', 'main');
  gi('worktree', 'add', '-q', '-b', 'side', `${TMP}/a2-side`);
  CWD = `${TMP}/a2-side`;
  status = await arc('phase', 'execute');
  CWD = REPO;
  check('A2: an old run behaves as a worktree run: a linked worktree passes', `${status}:${fld('phase')}`, '0:execute');
}

// --- A3 ---
{
  newrepo('a3');
  for (const v of ['elsewhere', 'In-Place', 'inplace', 'worktrees', '']) {
    const status = await arc('start', '--spec', SPEC, '--register', 'docs/r.md', '--isolation', v);
    check(`A3: --isolation '${v}' exits 2`, status, '2');
    check(`A3: --isolation '${v}' writes no state file`, exists(stateFile()) ? 'exists' : 'none', 'none');
  }
  newrepo('a3b');
  await startrun('--isolation', 'in-place');
  const before = read(stateFile());
  const status = await arc('start', '--spec', SPEC, '--register', 'docs/r.md', '--isolation', 'elsewhere', '--force');
  check('A3: a bad value over a live run exits 2', status, '2');
  check('A3: a bad value over a live run leaves its state alone', read(stateFile()), before);
}

// --- A4 ---
for (const iso of ['in-place', 'worktree']) {
  newrepo(`a4-${iso}`);
  await startrun('--isolation', iso);
  let p0 = fld('phase');
  let status = await arc('phase', 'execute');
  check(`A4: ${iso} run, primary checkout on its base: exit 4, phase unchanged`, `${status}:${fld('phase')}`, `4:${p0}`);

  newrepo(`a4s-${iso}`);
  gi('worktree', 'add', '-q', '-b', 'side', `${TMP}/a4s-${iso}-side`);
  CWD = `${TMP}/a4s-${iso}-side`;
  await startrun('--isolation', iso);
  p0 = fld('phase');
  check(`A4: ${iso} run started in a linked worktree has that branch as its base`, fld('base'), 'side');
  status = await arc('phase', 'execute');
  check(`A4: ${iso} run, linked worktree on its base: exit 4, phase unchanged`, `${status}:${fld('phase')}`, `4:${p0}`);
}

// --- A5 ---
{
  newrepo('a5');
  await startrun('--isolation', 'in-place');
  let status = await inplaceBranch();
  check('A5: setup-branch on the new branch exits 0', status, '0');
  status = await arc('phase', 'execute');
  check('A5: in-place run, primary checkout, recorded branch: phase execute exits 0', `${status}:${fld('phase')}`, '0:execute');
}

// --- A6 ---
for (const where of ['main', 'other']) {
  newrepo(`a6p-${where}`);
  await startrun('--isolation', 'in-place');
  gi('branch', 'other');
  await inplaceBranch();
  gi('switch', '-q', where);
  const p0 = fld('phase');
  let status = await arc('phase', 'execute');
  check(`A6: in-place run, HEAD on ${where}: phase execute exits 4, phase unchanged`, `${status}:${fld('phase')}`, `4:${p0}`);

  newrepo(`a6t-${where}`);
  await startrun('--isolation', 'in-place');
  gi('branch', 'other');
  await inplaceBranch();
  await arc('phase', 'execute');
  check('A6: precondition: execute phase on the recorded branch', fld('phase'), 'execute');
  gi('switch', '-q', where);
  status = await arc('task-complete');
  check(`A6: in-place run, HEAD on ${where}: task-complete exits 5, run stopped`, `${status}:${fld('active')}`, '5:false');
}

// --- A7 ---
for (const flag of [['--isolation', 'worktree'], []]) {
  newrepo('a7');
  await startrun(...flag);
  gi('switch', '-q', '-c', 'feature');
  const p0 = fld('phase');
  const status = await arc('phase', 'execute');
  check(`A7: worktree run (${flag.length ? flag.join(' ') : 'no flag'}), primary checkout on a non-base branch: exit 4, phase unchanged`,
    `${status}:${fld('phase')}`, `4:${p0}`);
  fs.rmSync(REPO, { recursive: true, force: true });
}

// --- A8 ---
{
  for (const iso of ['in-place', 'worktree']) {
    newrepo(`a8-${iso}`);
    gi('checkout', '-q', '--detach');
    await startrun('--isolation', iso);
    check(`A8: ${iso} run started on a detached HEAD has no base`, fld('base'), 'null');
    const p0 = fld('phase');
    const status = await arc('phase', 'execute');
    check(`A8: ${iso} run, detached HEAD in the primary checkout: exit 4, phase unchanged`, `${status}:${fld('phase')}`, `4:${p0}`);
  }
  newrepo('a8b');
  gi('checkout', '-q', '--detach');
  await startrun('--isolation', 'in-place');
  gi('switch', '-q', '-c', 'auto/widget');
  let status = await arc('setup-branch', 'auto/widget');
  check('A8: setup-branch on the new branch exits 0 with no base', status, '0');
  status = await arc('phase', 'execute');
  check('A8: no base, on the recorded branch: phase execute exits 0', `${status}:${fld('phase')}`, '0:execute');
}

// --- A9 ---
{
  newrepo('a9');
  await startrun('--isolation', 'in-place');
  dirty();
  const head0 = trim(gi('rev-parse', 'HEAD'));
  gi('switch', '-q', '-c', 'auto/widget');
  let status = await arc('setup-branch', 'auto/widget');
  check('A9: setup-branch exits 0 on a dirty checkout', status, '0');
  check('A9: records the branch', fld('branch'), 'auto/widget');
  check('A9: records branchBase, the commit the branch was created at', fld('branchBase'), head0);
  check('A9: carried holds every modified and untracked path, both sides of the rename, each file of an untracked directory',
    [...(json(stateFile())?.carried ?? [])].sort().join('\n'), DIRTY_WANT);
  check('A9: carried lists them one per line', sorted(await arOut('carried')), DIRTY_WANT);
  check('A9: status names the branch', count(await arOut('status'), 'branch auto/widget'), '1');

  newrepo('a9r');
  await startrun('--isolation', 'in-place');
  dirty();
  gi('switch', '-q', '-c', 'auto/widget');
  let before = snap();
  status = await arc('setup-branch', 'auto/other');
  check('A9: HEAD not on <name>: exit 4', status, '4');
  check('A9: HEAD not on <name>: nothing recorded', snap(), before);
  check('A9: HEAD not on <name>: no branch, branchBase or carried', `${fld('branch')}:${fld('branchBase')}:${fld('carried')}`, 'null:null:null');
  gi('switch', '-q', 'main');
  before = snap();
  status = await arc('setup-branch', 'main');
  check("A9: <name> is the run's base: exit 4", status, '4');
  check("A9: <name> is the run's base: nothing recorded", snap(), before);
  check("A9: <name> is the run's base: no branch, branchBase or carried", `${fld('branch')}:${fld('branchBase')}:${fld('carried')}`, 'null:null:null');
}

// A run with a carried a.txt and u.txt, on its recorded branch, in the execute phase.
async function carriedRun(name) {
  newrepo(name);
  await startrun('--isolation', 'in-place');
  append(`${CWD}/tracked/a.txt`, 'changed\n');
  write(`${CWD}/u.txt`, 'untracked\n');
  await inplaceBranch();
  await arc('phase', 'execute');
}

// --- A10 ---
{
  await carriedRun('a10ok');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  let status = await arc('task-complete');
  check('A10: a commit touching only other paths: task-complete exits 0, run goes on', `${status}:${fld('active')}`, '0:true');

  await carriedRun('a10mod');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/a.txt', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  status = await arc('task-complete');
  check('A10: a commit including a carried modified file: task-complete exits 5', `${status}:${fld('active')}`, '5:false');
  check('A10: the stop reason names the path', count(fld('stopped'), 'tracked/a.txt'), '1');

  await carriedRun('a10new');
  gi('add', 'u.txt');
  gi('commit', '-q', '-m', 'task');
  status = await arc('task-complete');
  check('A10: a commit including a carried untracked file: task-complete exits 5', `${status}:${fld('active')}`, '5:false');
  check('A10: the stop reason names the path', count(fld('stopped'), 'u.txt'), '1');

  await carriedRun('a10two');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'first');
  gi('add', 'tracked/a.txt');
  gi('commit', '-q', '-m', 'second');
  status = await arc('task-complete');
  check('A10: a carried path in a later commit since branchBase: exit 5', `${status}:${fld('active')}`, '5:false');
}

// --- A11 ---
{
  newrepo('a11');
  await startrun('--isolation', 'in-place');
  dirty('plain');
  const before = fingerprint();
  const head0 = trim(gi('rev-parse', 'HEAD'));
  let status = await inplaceBranch();
  check('A11: setup-branch exits 0', status, '0');
  status = await arc('phase', 'execute');
  check('A11: phase execute exits 0', status, '0');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  status = await arc('task-complete');
  check('A11: task-complete after a non-carried commit exits 0', `${status}:${fld('active')}`, '0:true');
  gi('switch', '-q', 'main');
  status = giTry('merge', '-q', '--no-ff', '-m', 'merge', 'auto/widget');
  check('A11: the merge into the base succeeds', status, '0');
  status = giTry('branch', '-d', 'auto/widget');
  check('A11: git branch -d succeeds', status, '0');
  check('A11: every carried path and the status are byte for byte as before setup', fingerprint(), before);
  let bad = 0;
  for (const p of DIRTY_WANT.split('\n')) {
    if ((gi('log', `${head0}..main`, '--name-only', '--format=', '--', p).match(/\n/g) ?? []).length !== 0) bad = 1;
  }
  check('A11: no carried path is in any commit the run added to the base', bad, '0');
  check("A11: the task's file did land on the base", lines(gi('show', 'main:tracked/b.txt')).at(-1) ?? '', 'task');
}

// --- A12 ---
for (const iso of ['worktree', 'in-place']) {
  newrepo(`a12-${iso}`);
  gi('worktree', 'add', '-q', '-b', 'side', `${TMP}/a12-${iso}-side`);
  CWD = `${TMP}/a12-${iso}-side`;
  await startrun('--isolation', iso);
  let status = await arc('phase', 'execute');
  check(`A12: ${iso} run, linked worktree on its base: phase execute is refused first`, status, '4');
  gi('switch', '-q', '-c', 'auto/widget');
  status = await arc('setup-branch', 'auto/widget');
  check(`A12: ${iso} run: setup-branch exits 0 in the linked worktree`, status, '0');
  status = await arc('phase', 'execute');
  check(`A12: ${iso} run: after Setup, phase execute exits 0`, `${status}:${fld('phase')}`, '0:execute');
}

// --- A20: a final or finish phase after commits since branchBase ---
{
  const both2 = async (...args) => {
    const r = await ar(...args);
    return { status: r.status, out: trim(r.stdout + r.stderr) };
  };
  await carriedRun('a20f');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/a.txt', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  let r = await both2('phase', 'final');
  check('A20: phase final after a carried path was committed: exit 4, phase unchanged', `${r.status}:${fld('phase')}`, '4:execute');
  check('A20: phase final names the path', has(r.out, 'tracked/a.txt'), 'yes');

  await carriedRun('a20u');
  gi('add', 'u.txt');
  gi('commit', '-q', '-m', 'task');
  r = await both2('phase', 'final');
  check('A20: phase final after a carried untracked file was committed: exit 4, phase unchanged', `${r.status}:${fld('phase')}`, '4:execute');
  check('A20: phase final names the path', has(r.out, 'u.txt'), 'yes');

  await carriedRun('a20z');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  await arc('phase', 'final');
  gi('add', 'tracked/a.txt');
  gi('commit', '-q', '-m', 'late');
  r = await both2('phase', 'finish');
  check('A20: phase finish after a carried path was committed: exit 4, phase unchanged', `${r.status}:${fld('phase')}`, '4:final');
  check('A20: phase finish names the path', has(r.out, 'tracked/a.txt'), 'yes');

  await carriedRun('a20ok');
  append(`${CWD}/tracked/b.txt`, 'task\n');
  gi('add', 'tracked/b.txt');
  gi('commit', '-q', '-m', 'task');
  let status = await arc('phase', 'final');
  check('A20: phase final after commits touching only other paths: exit 0', `${status}:${fld('phase')}`, '0:final');
  status = await arc('phase', 'finish');
  check('A20: phase finish after commits touching only other paths: exit 0', `${status}:${fld('phase')}`, '0:finish');
}

// --- A21 ---
{
  const both2 = async (...args) => {
    const r = await ar(...args);
    return { status: r.status, out: trim(r.stdout + r.stderr) };
  };
  newrepo('a21');
  await startrun('--isolation', 'in-place');
  dirty();
  append(`${CWD}/tracked/b.txt`, 'staged\n');
  gi('add', 'tracked/b.txt');
  write(`${CWD}/fresh.txt`, 'fresh\n');
  gi('add', 'fresh.txt');
  gi('switch', '-q', '-c', 'auto/widget');
  const before = snap();
  let r = await both2('setup-branch', 'auto/widget');
  check('A21: setup-branch with staged changes exits 4', r.status, '4');
  check('A21: records nothing', snap(), before);
  check('A21: no branch, branchBase or carried', `${fld('branch')}:${fld('branchBase')}:${fld('carried')}`, 'null:null:null');
  check('A21: prints the staged paths', `${has(r.out, 'tracked/b.txt')}${has(r.out, 'fresh.txt')}`, 'yesyes');

  newrepo('a21m');
  await startrun('--isolation', 'in-place');
  append(`${CWD}/tracked/c.txt`, 'staged\n');
  gi('add', 'tracked/c.txt');
  append(`${CWD}/tracked/c.txt`, 'more\n');
  gi('switch', '-q', '-c', 'auto/widget');
  r = await both2('setup-branch', 'auto/widget');
  check('A21: a path both staged and modified again: exit 4', r.status, '4');
  check('A21: a path both staged and modified again: nothing recorded, path printed', `${fld('branch')}:${has(r.out, 'tracked/c.txt')}`, 'null:yes');

  newrepo('a21d');
  await startrun('--isolation', 'in-place');
  gi('rm', '-q', 'tracked/c.txt');
  gi('switch', '-q', '-c', 'auto/widget');
  r = await both2('setup-branch', 'auto/widget');
  check('A21: a staged deletion: exit 4, nothing recorded, path printed', `${r.status}:${fld('branch')}:${has(r.out, 'tracked/c.txt')}`, '4:null:yes');
}

await teardown();
