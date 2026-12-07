// The budget part of the auto-run checks: stop, the budget line's rules,
// after-compact, the switch and the phases that never hand off; then the
// checks of the retired node-port-auto-run suite, which ran after every part
// of the shell suite and run once, here.
import fs from 'node:fs';
import {
  AR, FLOCK, HERE, S, SPEC, ar, arBackground, asst, after, both, call, check, edit, exists, field, gitRepo, grepC, json, lib, line, lines,
  measuredSession, partFixtures, read, rid, runStateFile, setup, sh, stateFile, teardown, transcript, trim, useHome, write,
} from './auto-run-parts.mjs';

setup();
partFixtures('side', 'stored', 'session');
const quiet = async (p) => (await p).status;
const startS1 = () => ar(['--session', 's-1', 'start', '--spec', SPEC, '--register', 'docs/r.md', '--force']);
const first = (s) => s.split(' ')[0];
let r;

// --- stop ---
await startS1();
await ar(['--session', 's-1', 'stop', '--reason', 'owner asked']);
check('stop: inactive with the reason', `${field('active')}:${field('stopped')}`, 'false:owner asked');
check('stop: no run is bound any more', await quiet(ar(['--session', 's-1', 'status'])), '3');
check('a stopped run never blocks a start', await quiet(ar(['--session', 's-1', 'start', '--spec', SPEC, '--register', 'docs/r.md'])), '0');
await ar(['--session', 's-1', 'stop']);
check('stop without a reason: finished', field('stopped'), 'null');

// --- the rules (reference/auto-run.md §The budget line) ---
await startS1();
// The high regime reaches 90% of the window in execute only; elsewhere hard caps it.
edit(stateFile(), (v) => ({ ...v, phase: 'execute' }));
// A compaction apart from the caps on compactions without a task or progress.
async function regimeCompacted() {
  edit(stateFile(), (v) => ({ ...v, compactionsSinceTask: 0, compactionsSinceProgress: 0 }));
  await ar(['--session', 's-1', 'compacted']);
}
// ar_verdict for s-1, as the budget line calls it.
function verdict(tokens, budget = 465000, window = 800000) {
  const v = lib('AR_SESSION=s-1 ar_verdict "$1" "$2" "$3" 2>/dev/null', [tokens, budget, window]);
  return { out: trim(v.stdout), status: v.status };
}
let v = verdict(464999);
check('normal: under the budget', `${v.status}:${v.out}`, '0:ok 465000 normal');
check('normal: ok leaves nothing pending', field('pending'), 'null');
v = verdict(465000);
check('normal: at the budget, compact', `${v.status}:${v.out}`, '0:compact 465000 normal');
check('compact is pending', field('pending'), 'compact');
// In execute only an ok below the task boundary (limit - budget/5) cancels it.
v = verdict(371999);
check('an ok after a compact cancels the compaction', `${v.out}:${field('pending')}`, 'ok 465000 normal:null');
await regimeCompacted();
v = verdict(395249);
check('after a compaction under 85% of the budget: normal', `${v.out}:${field('pending')}`, 'ok 465000 normal:null');
await regimeCompacted();
check('after a compaction at 85% of the budget: high', verdict(395250).out, 'ok 720000 high');
check('high: under 90% of the window', verdict(719999).out, 'ok 720000 high');
v = verdict(720000);
check('high: at 90% of the window, compact', `${v.status}:${v.out}`, '0:compact 720000 high');
await regimeCompacted();
check('after a compaction under 85% of the window: high stays', verdict(679999).out, 'ok 720000 high');
await regimeCompacted();
check('after a small compaction: back to normal', verdict(100000).out, 'ok 465000 normal');
await regimeCompacted();
v = verdict(680000);
check('after a compaction at 85% of the window: handoff', `${v.status}:${first(v.out)}`, '0:handoff');
check('a handoff stays pending', field('pending'), 'handoff');
v = verdict(10000);
check('a re-probe before clear still hands off', `${v.status}:${first(v.out)}`, '0:handoff');
await ar(['--session', 's-1', 'clear', '--phase']);
v = verdict(10000);
check('a pending clear answers handoff', `${v.status}:${first(v.out)}`, '0:handoff');
await ar(['--session', 's-1', 'rebind', '--to', 's-1', '--run', rid('s-1')]);
await regimeCompacted();
check('another budget and window', verdict(260000, 300000, 400000).out, 'ok 360000 high');
check('verdict is no subcommand', await quiet(ar(['--session', 's-1', 'verdict', '--tokens', '1', '--budget', '1', '--window', '1'])), '2');

// --- an ok verdict clears a resume the cockpit never confirmed ---
await ar(['--session', 's-1', 'clear', '--phase']);
await ar(['--session', 's-1', 'rebind', '--to', 's-1', '--run', rid('s-1')]);
check('rebind: a resume is pending', field('pending'), 'resume');
v = verdict(10000);
check('an ok verdict clears a stale resume', `${v.status}:${first(v.out)}:${field('pending')}`, '0:ok:null');

// --- an unknown window never asks for a size-based compaction (R17) ---
edit(stateFile(), (s) => ({ ...s, pending: 'after-compact' }));
v = verdict(900000, 465000, 0);
check('unknown window: unknown, exit 3, nothing pending', `${v.status}:${first(v.out)}:${field('pending')}`, '3:unknown:null');

// --- after-compact measures the session it names ---
edit(stateFile(), (s) => ({ ...s, phase: 'spec' }));
measuredSession();
await regimeCompacted();
const T = transcript();
const measure = async () => {
  const a = await after();
  return { out: trim(a.stdout), status: a.status };
};
write(T, asst(30000));
let m = await measure();
check('after-compact: a small context continues', `${m.status}:${m.out}`, '0:continue — 30k after compaction; regime normal');
check('after-compact: nothing pending', field('pending'), 'null');
await regimeCompacted();
write(T, asst(700000));
m = await measure();
check('after-compact: 85% of the window hands off', `${m.status}:${first(m.out)}`, '5:handoff');
check('after-compact: the handoff stays pending', field('pending'), 'handoff');
await regimeCompacted();
write(T, '{}\n');
m = await measure();
check('after-compact: an unknown size continues and says to record it', `${m.status}:${m.out.split(';')[0]}`, '0:continue — the size after compaction is unknown');
check('after-compact: unknown leaves nothing pending', field('pending'), 'null');

// --- concurrent updates ---
if (FLOCK) {
  await ar(['--session', 's-1', 'stop']);
  await startS1();
  await Promise.all(Array.from({ length: 12 }, (_, i) => arBackground(['--session', 's-1', 'ruling', 'add', `r${i + 1}`])));
  check('concurrent updates all land', grepC((await ar(['--session', 's-1', 'ruling', 'list'])).stdout, /./), '12');
}

// --- after-compact never overwrites a pending action it did not book ---
write(T, asst(30000));
await ar(['--session', 's-1', 'clear', '--phase']);
m = await measure();
check('after-compact: a pending clear is a handoff in progress', `${m.status}:${first(m.out)}:${field('pending')}:${field('rebind')}`, '5:handoff:clear:true');
write(T, '{}\n');
m = await measure();
check('after-compact: a pending clear hands off when the size is unknown too', `${m.status}:${first(m.out)}:${field('pending')}`, '5:handoff:clear');
await ar(['--session', 's-1', 'rebind', '--to', 's-1', '--run', rid('s-1')]);
write(T, asst(30000));
m = await measure();
check('after-compact: a pending resume is measured, not written', `${m.status}:${first(m.out)}:${field('pending')}`, '0:continue:resume');
write(T, asst(700000));
m = await measure();
check('after-compact: a large size with a pending resume hands off without writing', `${m.status}:${first(m.out)}:${field('pending')}`, '5:handoff:resume');
await ar(['--session', 's-1', 'resumed']);
write(T, asst(30000));
m = await measure();
check('after-compact: with nothing pending it only measures', `${m.status}:${first(m.out)}:${field('pending')}`, '0:continue:null');
const keep = read(stateFile());
edit(stateFile(), (s) => ({ ...s, regime: 'normal', phase: 'spec', pending: null }));
write(T, asst(450000));
m = await measure();
check('after-compact: with nothing pending prints the stored regime', `${m.status}:${m.out}`, '0:continue — 450k after compaction; regime normal');
write(stateFile(), keep);
await regimeCompacted();
write(T, asst(700000));
await after();
write(T, asst(30000));
m = await measure();
check('after-compact: a pending handoff stays a handoff', `${m.status}:${first(m.out)}:${field('pending')}`, '5:handoff:handoff');

// --- resumed ends the failure count ---
await ar(['--session', 's-1', 'clear', '--phase']);
await ar(['--session', 's-1', 'rebind', '--to', 's-1', '--run', rid('s-1')]);
await ar(['--session', 's-1', 'failure', '--reason', 'model refused']);
check('a failure after a rebind is counted', field('failures'), '1');
await ar(['--session', 's-1', 'resumed']);
check('resumed resets the failures', `${field('failures')}:${field('pending')}`, '0:null');

// --- the switch (reference/auto-run.md §The switch) ---
const stored = `${S.REPO}/.dforge/handoff/stored.md`;
const launch = () => {
  const l = json(stateFile())?.launch ?? {};
  return `${l.model ?? 'null'} ${l.effort ?? 'null'}`;
};
await ar(['--session', 's-1', 'stop']);
await startS1();
r = await ar(['--session', 's-1', 'switch']);
check('switch without a plan: exit 4, nothing pending', `${r.status}:${field('pending')}`, '4:null');
await ar(['--session', 's-1', 'attach', '--plan', 'docs/other.md']);
r = await ar(['--session', 's-1', 'switch']);
check('switch: a first prompt naming another plan: exit 4', `${r.status}:${field('pending')}`, '4:null');
await ar(['--session', 's-1', 'attach', '--plan', 'docs/plan.md']);
await ar(['--session', 's-1', 'phase', 'plan']);
let kept = read(stored);
write(stored, lines(kept).map((l) => l.replace('Execute docs/plan.md', 'Execute docs/myplan.md')).join('\n') + '\n');
r = await ar(['--session', 's-1', 'switch']);
check('switch: a first prompt naming myplan.md is another plan', `${r.status}:${field('pending')}:${field('phase')}`, '4:null:plan');
write(stored, kept);
await ar(['--session', 's-1', 'attach', '--plan', 'docs/plan.md']);
await ar(['--session', 's-1', 'phase', 'plan']);
r = await ar(['--session', 's-1', 'switch']);
check('switch: exit 0, switch pending', `${r.status}:${field('pending')}`, '0:switch');
check('switch: the phase moves to execute', field('phase'), 'execute');
check('switch: the first prompt', field('resumePrompt'), 'Execute docs/plan.md with dforge:executing-plans.');
check('switch: the launch', launch(), 'sonnet high');
check('switch: not a self-resume, no rebind', `${field('resumes')}:${field('rebind')}`, '0:false');
check('pending prints switch', trim((await ar(['--session', 's-1', 'pending'])).stdout), 'switch');
r = await ar(['--session', 's-1', 'compacted', '--switch']);
check('compacted --switch: a usage error, nothing booked', `${r.status}:${field('compactions')}:${field('pending')}`, '2:0:switch');
const usage = both(await ar(['--session', 's-1', 'compacted', '--what']));
check('usage: compacted has no --switch', grepC(usage, /--switch/), '0');
check('usage: no switch-resume', grepC(usage, /switch-resume/), '0');
r = await ar(['--session', 's-1', 'clear', '--phase']);
check('the switch\'s clear: exit 0, clear pending', `${r.status}:${field('pending')}`, '0:clear');
check('the switch\'s clear: phase execute, setup due, no self-resume', `${field('phase')}:${field('setupDue')}:${field('resumes')}`, 'execute:true:0');
check('status after the switch\'s clear: execute and setup due', grepC((await ar(['--session', 's-1', 'status'])).stdout, /^auto run: execute .* — 0 resumes .* — setup due$/), '1');
await startS1();
check('compacted with another flag: exit 2', await quiet(ar(['--session', 's-1', 'compacted', '--what'])), '2');

// --- finishing in a clean session: phase finish first, then a phase clear ---
await startS1();
await ar(['--session', 's-1', 'attach', '--plan', 'docs/plan.md']);
await ar(['--session', 's-1', 'phase', 'final']);
await ar(['--session', 's-1', 'phase', 'finish']);
// The prompt next-step writes for a clean final review (next-step-plan.test.mjs).
const finishPrompt = 'Resume `docs/plan.md` with dforge:resume-execution. Run dforge:finishing-a-development-branch.';
kept = read(stored);
write(stored, lines(kept).map((l) => (l === 'Execute docs/plan.md with dforge:executing-plans.' ? finishPrompt : l)).join('\n') + '\n');
r = await ar(['--session', 's-1', 'clear', '--phase']);
check('finishing\'s clear: exit 0, phase finish, clear pending', `${r.status}:${field('phase')}:${field('pending')}`, '0:finish:clear');
check('finishing\'s clear: no self-resume', field('resumes'), '0');
check('finishing\'s clear: next-step\'s finishing prompt', field('resumePrompt'), finishPrompt);
write(stored, kept);
await startS1();

// --- the plan, final and finish phases never hand off ---
for (const phase of ['plan', 'final', 'finish']) {
  await ar(['--session', 's-1', 'phase', phase]);
  await regimeCompacted();
  write(T, asst(700000));
  m = await measure();
  check(`after-compact in ${phase}: 85% of the window continues`, `${m.status}:${first(m.out)}:${field('pending')}`, '0:continue:null');
}
await call(`${S.TMP}/side`, ['--session', 's-1', 'phase', 'execute']);
await regimeCompacted();
m = await measure();
check('after-compact in execute: 85% of the window still hands off', `${m.status}:${first(m.out)}`, '5:handoff');

// --- a final-phase compaction leaves the next one due at the limit ---
await startS1();
await ar(['--session', 's-1', 'phase', 'final']);
v = verdict(465000);
check('final, before a compaction: at the budget, compact', `${v.status}:${first(v.out)}`, '0:compact');
await ar(['--session', 's-1', 'compacted']);
check('a final-phase compaction records no exemption', field('finalCompacted'), 'null');
v = verdict(750000);
check('final, after a compaction: compact past hard', `${v.status}:${first(v.out)}:${field('pending')}`, '0:compact:compact');
await ar(['--session', 's-1', 'phase', 'finish']);
v = verdict(900000);
check('finish, after a final-phase compaction: compact', `${v.status}:${first(v.out)}`, '0:compact');

// --- The Node checks of the retired node-port-auto-run suite, on their own HOME ---
{
  const NP = `${S.TMP}/np`;
  useHome(`${NP}/home`);
  const npBeat = (sid) => write(`${S.HOME}/.claude/dforge/sessions/cockpit/${sid.replace(/[^A-Za-z0-9]/g, '-')}`, `${Math.floor(Date.now() / 1000)}\n`);
  // One call: its stdout, stderr and exit.
  const npAr = (dir, args, extra = {}) => call(dir, args, extra);
  // A fixture step.
  const npStep = (dir, args) => call(dir, args, { AR_NO_BUDGET_LINE: '1' });
  const npStart = async (dir, sid) => {
    npBeat(sid);
    await npStep(dir, ['--session', sid, 'start', '--spec', SPEC]);
  };
  const REPO = `${NP}/repo`;
  const OTHER = `${NP}/other`;
  const STOPPED = `${NP}/stopped`;
  const byId = (sid) => `${S.HOME}/.claude/dforge/sessions/by-id/${sid}.json`;
  gitRepo(REPO);
  await npStart(REPO, 's-1');
  const rsField = (file, key) => {
    const value = json(file)?.[key];
    return value === undefined || value === null ? '' : String(value);
  };
  check('fixture: s-1\'s run is active', rsField(runStateFile(REPO, 's-1'), 'active'), 'true');
  gitRepo(OTHER);
  await npStart(OTHER, 's-2');
  for (const sid of ['s-1', 's-2']) npBeat(sid);
  r = await npAr(REPO, ['--session', 's-2', 'status']);
  check('status, run in another checkout: answered', r.status, '0');

  // api rungs read the settings: a cap above 0 leaves the line out.
  write(`${S.HOME}/.dforge/config.json`, '{"apiBudgetOpenai": 5}\n');
  r = await npAr(REPO, ['--session', 's-1', 'status'], { DFORGE_NO_SETTINGS: undefined });
  check('status, settings with an API cap: no api rungs line', grepC(r.stdout, /api rungs/), '0');
  write(`${S.HOME}/.dforge/config.json`, '{}\n');
  r = await npAr(REPO, ['--session', 's-1', 'status'], { DFORGE_NO_SETTINGS: undefined });
  check('status, default settings: api rungs off', lines(r.stdout).at(-1), 'api rungs: off');
  fs.rmSync(`${S.HOME}/.dforge/config.json`, { force: true });

  // A reader that closes its end early is a pipe, so the wrapper runs.
  sh('cd "$1" && bash "$2" --session s-1 status 2> "$3" | :', [REPO, AR, `${NP}/epipe.err`]);
  check('status, a reader that closes early: nothing on stderr', trim(read(`${NP}/epipe.err`)), '');

  const RUN = runStateFile(REPO, 's-1');
  const orig = read(RUN);
  edit(RUN, (s) => ({ ...s, version: '0.0.1-test' }));
  await npAr(REPO, ['--session', 's-1', 'status'], { DFORGE_NOW: '1700000000' });
  check('version mismatch: recorded', `${json(RUN)?.mismatch?.run} ${json(RUN)?.mismatch?.at}`, '0.0.1-test 2023-11-14T22:13:20Z');
  r = await npAr(REPO, ['--session', 's-1', 'status'], { AR_VERSION_CHECKED: '1' });
  check('version mismatch, already checked: no warning', trim(r.stderr), '');
  write(RUN, orig);

  // The read-only subcommands.
  gitRepo(STOPPED);
  await npStart(STOPPED, 's-3');
  await npStep(STOPPED, ['--session', 's-3', 'total', 'holds']);
  await npStep(STOPPED, ['--session', 's-3', 'stop', '--reason', 'a test stop']);
  check('fixture: s-3\'s run is stopped', rsField(runStateFile(STOPPED, 's-3'), 'active'), 'false');
  await npStep(REPO, ['--session', 's-1', 'review-skip', 'codex']);
  await npStep(REPO, ['--session', 's-1', 'review-skip', 'agy', '--until', '1000']);
  fs.mkdirSync(`${NP}/elsewhere`, { recursive: true });
  write(byId('s-1'), `{"cwd": "${NP}/elsewhere"}\n`);
  write(byId('s-2'), `{"cwd": "${REPO}"}\n`);
  for (const sid of ['s-1', 's-2', 's-3']) npBeat(sid);
  check('bound run: codex is skipped, agy is not',
    `${(await npAr(REPO, ['--session', 's-1', 'review-skipped', 'codex'])).status}${(await npAr(REPO, ['--session', 's-1', 'review-skipped', 'agy'])).status}`, '01');
  // git may spell the checkout another way (macOS: /private/var for /var).
  check('run in another checkout: cd-prefix names it', grepC((await npAr(REPO, ['--session', 's-2', 'cd-prefix'])).stdout, /^cd '.*\/other' && $/), '1');
  check('stopped run: counters still read it', line((await npAr(STOPPED, ['--session', 's-3', 'counters'])).stdout, 2), 'holds: 1');
  edit(RUN, (s) => ({ ...s, version: '0.0.1-test' }));
  r = await npAr(REPO, ['--session', 's-1', 'counters'], { DFORGE_NOW: '1700000000' });
  check('version mismatch: counters name the recorded one', grepC(r.stdout, /^version mismatch: 0\.0\.1-test at /), '1');
  write(RUN, orig);

  // cd-prefix: inside the start directory, and the same directory spelled through a link.
  write(byId('s-1'), `{"cwd": "${REPO}"}\n`);
  check('cd-prefix, started in the checkout: nothing', trim((await npAr(REPO, ['--session', 's-1', 'cd-prefix'])).stdout), '');
  let linked = false;
  try {
    fs.symlinkSync(REPO, `${NP}/link`);
    linked = fs.lstatSync(`${NP}/link`).isSymbolicLink();
  } catch {}
  if (linked) {
    write(byId('s-1'), `{"cwd": "${NP}/link"}\n`);
    check('cd-prefix, started in a link to the checkout: nothing', trim((await npAr(REPO, ['--session', 's-1', 'cd-prefix'])).stdout), '');
  }
  fs.rmSync(byId('s-1'), { force: true });

  // A darkmem config the roots cannot read: its message and exit 2.
  const DM = `${NP}/darkmem`;
  gitRepo(DM);
  sh('. "$1" && stores_home "$HOME" "$2" proj darkmem local >/dev/null', [`${HERE}/fixtures/darkmem-stores.sh`, DM]);
  write(`${S.HOME}/.dforge/config.json`, '{"darkmemEnabled":true,"darkmem":5}\n');
  npBeat('s-dm');
  r = await npAr(DM, ['--session', 's-dm', 'start', '--spec', SPEC]);
  check('start, a darkmem config that cannot be read: the config\'s message, exit 2',
    `${r.status}:${grepC(r.stderr, /^darkmem-config: .*darkmem must be an object$/)}`, '2:1');
  const log = `${DM}/.dforge/sdd/auto-run-log.tsv`;
  check('start, a darkmem config that cannot be read: no internal-error row', exists(log) ? grepC(read(log), /internal-error/) : 0, '0');
}

await teardown();
