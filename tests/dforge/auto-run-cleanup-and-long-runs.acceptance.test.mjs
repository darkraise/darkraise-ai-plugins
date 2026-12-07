// Acceptance checks for docs/dforge/specs/2026-11-25-auto-run-cleanup-and-long-runs-design.md,
// plan 1's script statements (A1, A3-A7, A9-A14, A41, A44, A49; the cockpit
// statements are in auto-run-cleanup-and-long-runs.acceptance.test.ts): a run
// follows its session out of the directory it started in, and the budget acts
// in every phase. Every expectation is a literal from the spec's text. Once
// auto-run-cleanup-and-long-runs.acceptance.test.sh: one node:test per shell
// check, under its name; auto-run and next-step calls go through runMain, the
// other scripts (the Stop hook, context-size, task-brief, task-close, the
// review gates) stay spawned.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  PROOT, S, both, call, check, env, exists, git, gitRepo, grepC, json, jqType, lines, now, read, runStateFile, runStateId, script, setup, teardown,
  touch, trim, unbeat, write,
} from './auto-run-parts.mjs';

setup();
const TMP = S.TMP;
// A compaction window of 800,000 and a pinned task budget of 300,000 make the
// spec's numbers literal: limit 300k, hard 375k, early compaction at 240k.
fs.mkdirSync(`${S.HOME}/.claude/dforge/sessions/by-id`, { recursive: true });
write(`${S.HOME}/.claude/settings.json`, '{"autoCompactWindow":800000}\n');
const E = (extra = {}) => ({ LC_ALL: 'C', DFORGE_BUDGET: '300000', DFORGE_BIND_WAIT: undefined, CLAUDE_PLUGIN_DATA: undefined, ...extra });

function has(name, haystack, needle) {
  test(name, () => assert.ok(haystack.includes(needle), `missing: [${needle}]\nin: [${haystack}]`));
}
function lacks(name, haystack, needle) {
  test(name, () => assert.ok(!haystack.includes(needle), `unexpected: [${needle}]\nin: [${haystack}]`));
}
function matches(name, haystack, re) {
  test(name, () => assert.match(haystack, re));
}

const SPEC = 'docs/dforge/specs/2026-11-26-widget-design.md';
const PLAN = 'docs/dforge/plans/2026-11-26-widget.md';
const RUN = `${S.HOME}/.claude/dforge/sessions/run`;
// repo: a fresh repository with one commit
function repo() {
  const d = fs.mkdtempSync(`${TMP}/r.`).replace(/\\/g, '/');
  fs.rmdirSync(d);
  gitRepo(d);
  return d;
}
// beat SESSION in HOME: the heartbeat a live cockpit writes
const beatIn = (home, sid) => write(`${home}/.claude/dforge/sessions/cockpit/${sid.replace(/[^A-Za-z0-9]/g, '-')}`, `${now()}\n`);
// ar DIR SESSION ARGS: auto-run for the session, from dir
function ar(d, s, args, extra = {}) {
  beatIn(extra.HOME ?? S.HOME, s);
  return call(d, ['--session', s, ...args], E({ CLAUDE_CODE_SESSION_ID: s, ...extra }));
}
const out2 = (r) => trim(both(r));
// size SESSION TOKENS CWD: the session's record and a transcript at that size
function size(sid, tokens, cwd = TMP) {
  const tp = `${TMP}/tr-${sid}.jsonl`;
  write(tp, `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5', usage: { input_tokens: tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } })}\n`);
  write(`${S.HOME}/.claude/dforge/sessions/by-id/${sid}.json`, `${JSON.stringify({ session_id: sid, transcript_path: tp, cwd })}\n`);
}
// ctx DIR SESSION ARGS: context-size as that session (stdout and status)
function ctx(d, s, args = [], extra = {}) {
  const r = script('context-size', args, { cwd: d, extra: E({ CLAUDE_CODE_SESSION_ID: s, ...extra }) });
  return { out: trim(r.stdout), rc: r.status };
}
// A plugin script with stderr on stdout, as $(… 2>&1) reads it.
function merged(name, args, cwd, extra) {
  const r = spawnSync('bash', ['-c', 'bash "$@" 2>&1', '_', `${PROOT}/scripts/${name}`, ...args],
    { cwd, env: { ...env(E(extra)), PWD: cwd }, encoding: 'utf8', timeout: 120000 });
  if (r.error) throw r.error;
  return trim(r.stdout);
}
const lastline = (s) => lines(s).at(-1) ?? '';
const lastMatch = (s, re) => {
  let got = '';
  for (const l of lines(s)) {
    const m = re.exec(l);
    if (m) got = m[1];
  }
  return got;
};
const verdict = (s) => lastMatch(s, /.* — (ok|compact|handoff) — source/);
const limitk = (s) => lastMatch(s, / of ([0-9]+)k \(/);
const state = (d) => runStateFile(d);
const ts = (v) => (typeof v === 'string' ? v : JSON.stringify(v === undefined ? null : v));
const jfield = (file, f) => {
  const v = json(file);
  return v === undefined ? '' : ts(v[f]);
};
const field = (d, f) => jfield(state(d), f);
const bfield = (sid, f) => jfield(`${RUN}/${sid}.json`, f);
const sum = (file) => (exists(file) ? read(file) : 'absent');
const present = (file) => (exists(file) ? 'present' : 'absent');
// mkplan DIR TASKS: spec and plan committed in dir
function mkplan(d, n) {
  write(`${d}/${SPEC}`, '# Spec\n');
  let text = `# Widget Implementation Plan\n\n**Spec:** \`${SPEC}\`\n\n`;
  text += '**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 4\n\n## Task index\n\n';
  for (let i = 1; i <= n; i++) text += `${i}. Task ${i}\n`;
  for (let i = 1; i <= n; i++) text += `\n### Task ${i}: Task ${i}\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\nBody.\n`;
  write(`${d}/${PLAN}`, text);
  git('-C', d, 'add', '-A');
  git('-C', d, 'commit', '-q', '-m', 'plan');
}
const nextStep = (d, args, extra = {}) => call(d, args, E(extra), 'next-step');
const CKPT = 'done: x; verified: y; remaining: none; discovered: none; assumptions: none';
// hook SESSION CWD MESSAGE: the Stop hook's output
function hook(s, c, m) {
  const r = spawnSync('bash', [`${PROOT}/scripts/turn-end.sh`], {
    cwd: TMP, env: env(E()), encoding: 'utf8', timeout: 120000,
    input: `${JSON.stringify({ hook_event_name: 'Stop', session_id: s, cwd: c, last_assistant_message: m })}\n`,
  });
  if (r.error) throw r.error;
  return trim(r.stdout);
}
// jq -r '.KEY // "DEFAULT"' on the hook's output: empty when it is not JSON
function hookKey(out, key, dflt) {
  try {
    const v = JSON.parse(out);
    return v[key] === undefined || v[key] === null || v[key] === false ? dflt : ts(v[key]);
  } catch {
    return '';
  }
}
const copyHome = (home) => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(home, { recursive: true });
  fs.cpSync(`${S.HOME}/.claude`, `${home}/.claude`, { recursive: true });
};

let out;
let r;

// --- A1 and A44 (hook half): the Stop hook follows the binding ---
const b1 = repo();
const a1 = repo();
await ar(b1, 's-a1', ['start', '--spec', SPEC]);
size('s-a1', 400000, a1);
await ar(b1, 's-a1', ['due', '--tokens', '400000']);
check('A1: setup, the run in B is pending compact', trim((await ar(b1, 's-a1', ['pending'])).stdout), 'compact');
out = hook('s-a1', a1, 'Still working on it.');
check('A1: a turn that ends without the pending sentinel is held', hookKey(out, 'decision', 'none'), 'block');
has("A44: the hook's hold message names the run's checkout", hookKey(out, 'reason', ''), `cd '${b1}' &&`);
out = hook('s-a1', a1, 'Compacting now.\n\nAuto run: compacting');
check('A1: a turn that ends on the pending sentinel passes', out, '');
size('s-a1', 400000, b1);
out = hook('s-a1', b1, 'Still working on it.');
check("A1: setup, a hold in the run's own checkout is still a hold", hookKey(out, 'decision', 'none'), 'block');
lacks('A44: inside the starting directory the hold message has no cd prefix', hookKey(out, 'reason', ''), `cd '${b1}' &&`);
size('s-a1', 400000, a1);
await ar(b1, 's-a1', ['stop', '--reason', 'finished']);
out = hook('s-a1', a1, 'Still working on it.');
check("A1: with B's run stopped the hook behaves as it does in A (passes, silent)", out, '');

// --- A2 (script half): the cockpit's script calls act on B's run while the session's directory is A ---
const b2 = repo();
const a2 = repo();
mkplan(b2, 1);
await ar(b2, 's-a2', ['start', '--spec', SPEC, '--isolation', 'in-place']);
await ar(b2, 's-a2', ['attach', '--plan', PLAN]);
await nextStep(b2, [PLAN]);
size('s-a2', 400000, a2);
await ar(a2, 's-a2', ['due', '--tokens', '400000']);
check("A2: due from A books the stage on B's run", field(b2, 'pending'), 'compact');
r = await ar(a2, 's-a2', ['compacted']);
check("A2: compacted from A succeeds and counts on B's run", `${r.status}|${field(b2, 'compactions')}|${field(b2, 'pending')}`, '0|1|after-compact');
r = await ar(b2, 's-a2', ['clear', '--phase']);
check("A2: clear --phase in the run's checkout succeeds for the session started in A", `${r.status}|${field(b2, 'pending')}`, '0|clear');
r = await ar(b2, 's-a2', ['rebind', '--to', 's-a2b', '--run', runStateId(b2)]);
check("A2: rebind --to after the clear succeeds and moves B's run to the new session, bound to B",
  `${r.status}|${field(b2, 'session')}|${bfield('s-a2b', 'primary')}`, `0|s-a2b|${b2}`);
check('A2: A holds no state of its own', sum(state(a2)), 'absent');
// the same call made with the session's directory (A) as the working directory
const b2c = repo();
const a2c = repo();
mkplan(b2c, 1);
await ar(b2c, 's-a2c', ['start', '--spec', SPEC, '--isolation', 'in-place']);
await ar(b2c, 's-a2c', ['attach', '--plan', PLAN]);
await nextStep(b2c, [PLAN]);
size('s-a2c', 100000, a2c);
await ar(b2c, 's-a2c', ['clear', '--phase']);
r = await ar(a2c, 's-a2c', ['rebind', '--to', 's-a2d', '--run', runStateId(b2c)]);
check("A2: rebind --to run with A as the working directory succeeds and binds the new session to B's run",
  `${r.status}|${field(b2c, 'session')}|${bfield('s-a2d', 'primary')}`, `0|s-a2d|${b2c}`);

// --- A3: a start or resume the cockpit does not echo is undone ---
const b3 = repo();
mkplan(b3, 1);
await ar(b3, 's-a3x', ['start', '--spec', SPEC]);
const a3home = `${TMP}/home-a3`;
// quiet: auto-run as in a session whose cockpit echoes nothing
const quiet = (d, s, args) => ar(d, s, args, { HOME: a3home, DFORGE_BIND_WAIT: '1' });
copyHome(a3home);
const sf = state(b3);
const st0 = sum(sf);
const bnd0 = sum(`${a3home}/.claude/dforge/sessions/run/s-a3x.json`);
r = await quiet(b3, 's-a3y', ['start', '--spec', SPEC, '--force']);
has('A3: start --force over another run says the cockpit does not see it', out2(r), 'auto-run: the cockpit in this session does not see this run');
check('A3: start --force exits 2, leaves the state byte-identical, leaves no binding for the caller',
  `${r.status}|${sum(sf)}|${present(`${a3home}/.claude/dforge/sessions/run/s-a3y.json`)}`, `2|${st0}|absent`);
r = await quiet(b3, 's-a3x', ['start', '--spec', SPEC, '--force']);
check('A3: start --force by a bound session exits 2, restores its earlier binding, leaves the state',
  `${r.status}|${sum(`${a3home}/.claude/dforge/sessions/run/s-a3x.json`)}|${sum(sf)}`, `2|${bnd0}|${st0}`);
await ar(b3, 's-a3x', ['stop', '--reason', 'paused']);
copyHome(a3home);
const st1 = sum(sf);
const bnd1 = sum(`${a3home}/.claude/dforge/sessions/run/s-a3x.json`);
r = await quiet(b3, 's-a3x', ['resume']);
has('A3: resume says the cockpit does not see it', out2(r), 'auto-run: the cockpit in this session does not see this run');
check('A3: resume exits 2, restores the earlier binding and leaves the state byte-identical',
  `${r.status}|${sum(`${a3home}/.claude/dforge/sessions/run/s-a3x.json`)}|${sum(sf)}`, `2|${bnd1}|${st1}`);
r = await quiet(b3, 's-a3z', ['resume']);
check('A3: resume by a session with no binding exits 2, leaves no binding and the state',
  `${r.status}|${present(`${a3home}/.claude/dforge/sessions/run/s-a3z.json`)}|${sum(sf)}`, `2|absent|${st1}`);
const c3 = repo();
r = await quiet(c3, 's-a3w', ['start', '--spec', SPEC]);
check('A3: a first start with no echo exits 2, writes no state and no binding',
  `${r.status}|${sum(state(c3))}|${present(`${a3home}/.claude/dforge/sessions/run/s-a3w.json`)}`, '2|absent|absent');

// --- A4: the binding, rebind, and status's cockpit line ---
const b4 = repo();
mkplan(b4, 1);
await ar(b4, 's-a4', ['start', '--spec', SPEC, '--isolation', 'in-place']);
{
  const bind = json(`${RUN}/s-a4.json`);
  check('A4: start writes a binding naming the primary with a nonce and a time',
    `${bfield('s-a4', 'primary')}|${grepC(bfield('s-a4', 'nonce'), /./)}|${bind === undefined ? '' : jqType(bind.at)}`, `${b4}|1|number`);
}
const n1 = bfield('s-a4', 'nonce');
await ar(b4, 's-a4', ['stop', '--reason', 'pause']);
await ar(b4, 's-a4', ['resume']);
const n2 = bfield('s-a4', 'nonce');
check('A4: resume writes a binding with a fresh nonce', n2 !== '' && n1 !== n2 ? 'fresh' : '', 'fresh');
has('A4: status prints the cockpit line after an acknowledged bind', out2(await ar(b4, 's-a4', ['status'])), 'cockpit: sees this run');
fs.rmSync(`${RUN}/s-a4.seen`, { force: true });
has('A4: status says the cockpit does not see the run when .seen is missing', out2(await ar(b4, 's-a4', ['status'])), 'cockpit: does not see this run');
write(`${RUN}/s-a4.seen`, `{"primary":"${b4}","nonce":"another","at":1}`);
has('A4: status says the cockpit does not see the run when .seen carries another nonce', out2(await ar(b4, 's-a4', ['status'])), 'cockpit: does not see this run');
lacks('A4: ... and does not claim it sees it', out2(await ar(b4, 's-a4', ['status'])), 'cockpit: sees this run');
// A clear, then rebind to the new session, in a session whose cockpit echoes nothing: no wait.
git('-C', b4, 'checkout', '-q', '-b', 'auto/widget');
await ar(b4, 's-a4', ['attach', '--plan', PLAN]);
await nextStep(b4, [PLAN]);
r = await ar(b4, 's-a4', ['clear', '--phase']);
check('A4: setup, a phase clear is booked', r.status, '0');
{
  const a4home = `${TMP}/home-a4`;
  copyHome(a4home);
  const t0 = Date.now();
  r = await ar(b4, 's-a4', ['rebind', '--to', 's-a4n', '--run', runStateId(b4)], { HOME: a4home, DFORGE_BIND_WAIT: '30' });
  const t1 = Date.now();
  const nb = json(`${a4home}/.claude/dforge/sessions/run/s-a4n.json`);
  const nonceSet = nb === undefined ? '' : String(typeof nb.nonce === 'string' && nb.nonce.length > 0);
  check("A4: rebind --to exits 0 and writes the new session's binding",
    `${r.status}|${nb === undefined ? '' : ts(nb.primary)}|${nonceSet}`, `0|${b4}|true`);
  check("A4: rebind --to writes the state's new session", field(b4, 'session'), 's-a4n');
  check('A4: rebind --to does not wait for an acknowledgement', t1 - t0 < 20000 ? 'fast' : '', 'fast');
}

// --- A5: prompts name the checkout of a run started elsewhere ---
const b5 = repo();
const a5 = repo();
mkplan(b5, 1);
await ar(b5, 's-a5', ['start', '--spec', SPEC, '--isolation', 'in-place']);
await ar(b5, 's-a5', ['attach', '--plan', PLAN]);
size('s-a5', 1000, a5);
const fp = (text) => {
  const ls = lines(text);
  const at = ls.findIndex((l) => l.startsWith('Paste as the first prompt'));
  return at < 0 ? '' : trim(ls.slice(at).join('\n'));
};
const ns = async (args) => out2(await nextStep(b5, args, { CLAUDE_CODE_SESSION_ID: 's-a5' }));
{
  const target = await ns(['--target', PLAN]);
  check('A5: setup, next-step --target resolves a handoff in B', path.posix.dirname(path.posix.dirname(target)), `${b5}/.dforge`);
  let prompt = fp(await ns([PLAN]));
  has('A5: the first prompt it writes names the checkout with cd', prompt, `cd '${b5}' &&`);
  lacks('A5: ... and no longer says to enter it first', prompt, 'enter it first');
  const handoff = fp(exists(target) ? read(target) : '');
  has("A5: the handoff file's first prompt holds the cd prefix", handoff, `cd '${b5}' &&`);
  size('s-a5', 1000, b5);
  prompt = fp(await ns(['--print', PLAN]));
  lacks("A5: inside the session's starting directory the prompt has no cd prefix", prompt, `cd '${b5}' &&`);
  has("A5: ... and keeps today's wording", prompt, 'enter it first');
  await ar(b5, 's-a5', ['stop', '--reason', 'done']);
  size('s-a5', 1000, a5);
  prompt = fp(await ns(['--print', PLAN]));
  lacks('A5: outside an auto run the prompt has no cd prefix', prompt, `cd '${b5}' &&`);
  has("A5: ... and keeps today's wording outside a run", prompt, 'enter it first');
}

// --- A6: the run log survives the next start ---
const b6 = repo();
mkplan(b6, 1);
git('-C', b6, 'checkout', '-q', '-b', 'auto/widget');
await ar(b6, 's-a6', ['start', '--spec', SPEC, '--isolation', 'in-place']);
await ar(b6, 's-a6', ['attach', '--plan', PLAN]);
await nextStep(b6, [PLAN]);
size('s-a6', 100000, b6);
await ar(b6, 's-a6', ['compacted']);
await ar(b6, 's-a6', ['clear', '--phase']);
await ar(b6, 's-a6', ['rebind', '--to', 's-a6b', '--run', runStateId(b6)]);
await ar(b6, 's-a6b', ['stop', '--reason', 'the disk is full']);
r = await ar(b6, 's-a6c', ['start', '--spec', SPEC, '--isolation', 'in-place']);
check('A6: setup, a later start replaces the state file', `${r.status}|${field(b6, 'session')}|${field(b6, 'stopped')}`, '0|s-a6c|null');
{
  r = await ar(b6, 's-a6c', ['log']);
  const log = out2(r);
  check('A6: log exits 0', r.status, '0');
  matches("A6: the log prints the earlier run's start", log, /\tstart\ts-a6\t/);
  matches('A6: ... a compaction', log, /\tcompact[a-z]*\ts-a6\t/);
  matches('A6: ... a clear', log, /\tclear\ts-a6\t/);
  matches('A6: ... the stop with its reason', log, /\tstop\ts-a6b\t[^\t\n]*\t.*the disk is full/);
  const at = (pred) => lines(log).findIndex(pred) + 1;
  const first = at((l) => l.includes('\tstart\ts-a6\t'));
  const stopn = at((l) => l.includes('the disk is full'));
  const second = at((l) => l.includes('\tstart\ts-a6c\t'));
  check('A6: the rows keep their order, the new start last', first > 0 && stopn > 0 && second > 0 && first < stopn && stopn < second ? 'ordered' : '', 'ordered');
}

// --- A7: preflight ---
{
  const b7 = repo();
  const preflight = async (d, iso, extra = {}) => {
    const res = await call(d, ['preflight', '--isolation', iso], E(extra));
    return { out: out2(res), rc: res.status };
  };
  const okLines = (s) => grepC(s, /^preflight: ok$/);
  const grepLines = (s, prefix) => lines(s).filter((l) => l.startsWith(prefix)).join('\n');
  let p = await preflight(b7, 'worktree');
  check('A7: with nothing to report preflight exits 0', p.rc, '0');
  check('A7: ... and prints preflight: ok', okLines(p.out), '1');
  check('A7: one line per external review family',
    `${grepC(p.out, /^preflight: review /)}|${grepC(p.out, /^preflight: review agy/)}|${grepC(p.out, /^preflight: review codex/)}`, '2|1|1');
  for (const fam of ['agy', 'codex']) {
    const gate = (lines(script(`${fam}-gate`, [], { cwd: b7, extra: E({ HOME: `${TMP}/none` }) }).stdout)[0] ?? '').replace(/\r/g, '');
    const line = grepLines(p.out, `preflight: review ${fam}`);
    has(`A7: the ${fam} line carries the gate's answer`, line, gate.startsWith(`${fam}-gate `) ? gate.slice(`${fam}-gate `.length) : gate);
    has('A7: ... and the setting', line, 'setting off');
  }
  write(`${S.HOME}/.dforge/config.json`, '{"codexReview":true}\n');
  p = await preflight(b7, 'in-place', { DFORGE_NO_SETTINGS: undefined });
  has('A7: a review family whose setting is on says so', grepLines(p.out, 'preflight: review codex'), 'setting on');
  has('A7: ... and a family whose setting is off still says so', grepLines(p.out, 'preflight: review agy'), 'setting off');
  fs.rmSync(`${S.HOME}/.dforge`, { recursive: true, force: true });
  p = await preflight(b7, 'in-place', { DFORGE_PREFLIGHT_FREE: '100' });
  check('A7: free space below the threshold gives a line, exit 0, and no ok line',
    `${p.rc}|${grepC(p.out, /free space/) >= 1 ? 'line' : ''}|${okLines(p.out)}`, '0|line|0');
  git('-C', b7, 'update-ref', 'refs/dforge/preflight/blocker', 'HEAD');
  p = await preflight(b7, 'in-place');
  check('A7: a refused git write in the primary checkout gives a line, exit 0, and no ok line',
    `${p.rc}|${grepC(p.out, /git write/i)}|${okLines(p.out)}`, '0|1|0');
  git('-C', b7, 'update-ref', '-d', 'refs/dforge/preflight/blocker');
  const b7w = repo();
  write(`${b7w}/.worktrees`, 'not a directory\n');
  const worktreeLines = (s) => lines(s).filter((l) => !l.startsWith('preflight: review') && /worktree/i.test(l)).length;
  p = await preflight(b7w, 'worktree');
  check('A7: with --isolation worktree a scratch worktree that cannot be added gives a line, exit 0, and no ok line',
    `${p.rc}|${worktreeLines(p.out)}|${okLines(p.out)}`, '0|1|0');
  p = await preflight(b7w, 'in-place');
  check('A7: with --isolation in-place no worktree line is printed', worktreeLines(p.out), '0');
}

// --- A9: the limit holds in every phase ---
// newrun DIR SESSION PHASE: a fresh run in that phase
async function newrun(d, s, ph) {
  await ar(d, s, ['start', '--spec', SPEC, '--force']);
  if (ph !== 'spec') await ar(d, s, ['phase', ph]);
}
const compactions = async (d, s, n) => {
  let rcs = '';
  for (let i = 0; i < n; i++) rcs += (await ar(d, s, ['compacted'])).status;
  return rcs;
};
const b9 = repo();
for (const ph of ['plan', 'final', 'finish']) {
  const s = `s-a9-${ph}`;
  await newrun(b9, s, ph);
  size(s, 310000, b9);
  let c = ctx(b9, s);
  check(`A9: in ${ph} at the limit context-size exits 6 with compact`, `${c.rc}|${verdict(c.out)}`, '6|compact');
  await ar(b9, s, ['compacted']);
  size(s, 100000, b9);
  await ar(b9, s, ['after-compact']);
  size(s, 310000, b9);
  c = ctx(b9, s);
  check(`A9: in ${ph} after a compaction has run, the size back at the limit still exits 6 with compact`, `${c.rc}|${verdict(c.out)}`, '6|compact');
}
{
  await newrun(b9, 's-a9-ff', 'final');
  size('s-a9-ff', 310000, b9);
  let c = ctx(b9, 's-a9-ff', ['--final']);
  check('A9: in final, context-size --final exits 6 with compact', `${c.rc}|${verdict(c.out)}`, '6|compact');
  await newrun(b9, 's-a9-fn', 'finish');
  size('s-a9-fn', 310000, b9);
  c = ctx(b9, 's-a9-fn', ['--finish']);
  check('A9: in finish, context-size --finish exits 6 with compact', `${c.rc}|${verdict(c.out)}`, '6|compact');
}
for (const ph of ['spec', 'plan', 'final', 'finish']) {
  const s = `s-a9-hi-${ph}`;
  await newrun(b9, s, ph);
  size(s, 310000, b9);
  await ar(b9, s, ['compacted']);
  size(s, 260000, b9);
  await ar(b9, s, ['after-compact']);
  const c = ctx(b9, s);
  has(`A9: in ${ph} a compaction that leaves 260k puts the run in the high regime`, c.out, 'budget (auto, high)');
  const lim = limitk(c.out);
  check(`A9: in ${ph} the high regime's limit never exceeds hard (375k)`, lim !== '' && Number(lim) <= 375 ? 'within' : '', 'within');
}
for (const ph of ['spec', 'plan', 'final', 'finish']) {
  const s = `s-a9-cap-${ph}`;
  await newrun(b9, s, ph);
  size(s, 310000, b9);
  const rcs = await compactions(b9, s, 3);
  matches(`A9: in ${ph} the run stops at the cap with its reason`, `${rcs}|${field(b9, 'active')}|${field(b9, 'stopped')}`,
    new RegExp(`^[0-9]*5[|]false[|][0-9]+ compactions in ${ph} without progress$`));
}
// progress restarts the count: two compactions, progress, two more
const plan9 = repo();
mkplan(plan9, 2);
git('-C', plan9, 'checkout', '-q', '-b', 'auto/widget');
async function progressCase(name, ph, progress) {
  const s = `s-a9-pg-${name}`;
  await ar(plan9, s, ['start', '--spec', SPEC, '--isolation', 'in-place', '--force']);
  await ar(plan9, s, ['attach', '--plan', PLAN]);
  if (ph !== 'spec') await ar(plan9, s, ['phase', ph]);
  size(s, 310000, plan9);
  const first = await compactions(plan9, s, 2);
  progress();
  const second = await compactions(plan9, s, 2);
  check(`A9: ${name} between two compactions restarts the count`, `${first}${second}|${field(plan9, 'active')}`, '0000|true');
}
const LEDGER = `${plan9}/.dforge/sdd/2026-11-26-widget/progress.md`;
write(LEDGER, `# SDD ledger — plan: ${PLAN}\n`);
await progressCase('a ledger line', 'final', () => fs.appendFileSync(LEDGER, 'Task 1: implementer inline (assigned; base abc1234)\n'));
await progressCase('a commit', 'final', () => git('-C', plan9, 'commit', '-q', '--allow-empty', '-m', 'progress'));
await progressCase('a saved draft (the spec)', 'spec', () => touch(`${plan9}/${SPEC}`, new Date(2031, 0, 2, 3, 4, 5).getTime() / 1000));
await progressCase('a saved draft (the plan)', 'plan', () => touch(`${plan9}/${PLAN}`, new Date(2032, 0, 2, 3, 4, 5).getTime() / 1000));
await ar(plan9, 's-a9-nop', ['start', '--spec', SPEC, '--isolation', 'in-place', '--force']);
await ar(plan9, 's-a9-nop', ['attach', '--plan', PLAN]);
await ar(plan9, 's-a9-nop', ['phase', 'final']);
size('s-a9-nop', 310000, plan9);
{
  const rcs = await compactions(plan9, 's-a9-nop', 3);
  check('A9: the same three compactions with no progress stop the run', `${rcs}|${field(plan9, 'active')}`, '005|false');
}

// --- A10 (script half): due books compact at the limit and prints the limit the next budget line uses ---
const dueLimit = (s) => {
  for (const l of lines(s)) {
    const m = /.*limit[= ]*([0-9]+)/.exec(l);
    if (m) return m[1];
  }
  return '';
};
const thousands = (n) => String(Math.trunc(Number(n || 0) / 1000));
const b10 = repo();
for (const ph of ['spec', 'plan', 'final', 'finish']) {
  const s = `s-a10-${ph}`;
  await newrun(b10, s, ph);
  size(s, 300000, b10);
  const due = out2(await ar(b10, s, ['due', '--tokens', '300000']));
  check(`A10: in ${ph} due at the limit books compact`, out2(await ar(b10, s, ['pending'])), 'compact');
  const dl = dueLimit(due);
  const bl = limitk(ctx(b10, s).out);
  check(`A10: in ${ph} the limit due prints is the limit of the next budget line`, `${dl}|${thousands(dl)}`, `300000|${bl}`);
}
{
  await newrun(b10, 's-a10-hi', 'plan');
  size('s-a10-hi', 310000, b10);
  await ar(b10, 's-a10-hi', ['compacted']);
  size('s-a10-hi', 260000, b10);
  await ar(b10, 's-a10-hi', ['after-compact']);
  const dl = dueLimit(out2(await ar(b10, 's-a10-hi', ['due', '--tokens', '100000'])));
  check('A10: in the high regime due prints the limit of the next budget line', thousands(dl), limitk(ctx(b10, 's-a10-hi').out));
}

// --- A11: early compaction at a task boundary, in execute ---
{
  const b11 = repo();
  mkplan(b11, 4);
  await ar(b11, 's-a11', ['start', '--spec', SPEC, '--isolation', 'in-place']);
  await ar(b11, 's-a11', ['attach', '--plan', PLAN]);
  git('-C', b11, 'checkout', '-q', '-b', 'auto/widget');
  await ar(b11, 's-a11', ['setup-branch', 'auto/widget']);
  await ar(b11, 's-a11', ['phase', 'execute']);
  check('A11: setup, the run is in execute', field(b11, 'phase'), 'execute');
  const brief = (n, extra = {}) => merged('task-brief', ['--open', PLAN, n], b11, { CLAUDE_CODE_SESSION_ID: 's-a11', ...extra });
  const close = (n, extra = {}) => merged('task-close', [PLAN, n, CKPT], b11, { CLAUDE_CODE_SESSION_ID: 's-a11', ...extra });
  size('s-a11', 239999, b11);
  check('A11: task-brief at 239,999 of a 300k budget says ok', verdict(lastline(brief('1'))), 'ok');
  check('A11: task-close at 239,999 says ok', verdict(lastline(close('1'))), 'ok');
  size('s-a11', 240000, b11);
  check('A11: task-brief at 240,000 says compact', verdict(lastline(brief('2'))), 'compact');
  check('A11: task-close at 240,000 says compact', verdict(lastline(close('2'))), 'compact');
  size('s-a11', 159999, b11);
  check('A11: a 200k budget moves the point to 160k: task-brief at 159,999 says ok', verdict(lastline(brief('3', { DFORGE_BUDGET: '200000' }))), 'ok');
  size('s-a11', 160000, b11);
  check('A11: ... and task-close at 160,000 says compact', verdict(lastline(close('3', { DFORGE_BUDGET: '200000' }))), 'compact');
}

// --- A12: strict mode outside an auto run ---
{
  const b12 = repo();
  size('s-a12', 100000, b12);
  // vd TOKENS BUDGET ARGS: verdict and exit status
  const vd = (t, b, args = []) => {
    size('s-a12', t, b12);
    const c = ctx(b12, 's-a12', args, { DFORGE_BUDGET: String(b) });
    return `${verdict(c.out)}|${c.rc}`;
  };
  for (const mode of ['--final', '--tail 1', '--tail 2', '--plan', '--finish']) {
    const a = mode.split(' ');
    check(`A12: ${mode} says ok past the budget (310k) but below hard`, vd(310000, 300000, a), 'ok|0');
    check(`A12: ${mode} says ok at 374,999 (hard is 375k)`, vd(374999, 300000, a), 'ok|0');
    check(`A12: ${mode} says handoff at hard (375,000)`, vd(375000, 300000, a), 'handoff|5');
    check(`A12: ${mode} follows a 200k budget: ok at 249,999, handoff at 250,000`, `${vd(249999, 200000, a)}/${vd(250000, 200000, a)}`, 'ok|0/handoff|5');
  }
  // 93% of the 800,000 window is 744,000; 1.25 x 600,000 would pass it.
  check('A12: hard stays 40,000 below the compaction point: a 600k budget is ok at 703,999, handoff at 704,000',
    `${vd(703999, 600000, ['--final'])}/${vd(704000, 600000, ['--final'])}`, 'ok|0/handoff|5');
  check('A12: an ordinary task past the budget still says handoff', vd(310000, 300000), 'handoff|5');
  check('A12: an ordinary task below the budget says ok', vd(290000, 300000), 'ok|0');
}

// --- A13: the budget line is the last line of these verbs ---
{
  const b13 = repo();
  mkplan(b13, 2);
  size('s-a13', 100000, b13);
  await ar(b13, 's-a13', ['start', '--spec', SPEC, '--isolation', 'in-place']);
  const isbudget = (s) => (lastline(s).startsWith('budget (auto') ? 'budget' : `other: ${lastline(s)}`);
  const nobudget = (s) => (lines(s).some((l) => l.startsWith('budget')) ? 'budget' : 'none');
  const step = async (args) => {
    const res = await ar(b13, 's-a13', args);
    return { o: out2(res), rc: res.status };
  };
  let x = await step(['phase', 'plan']);
  check('A13: phase plan prints the budget line last and exits 0', `${isbudget(x.o)}|${x.rc}`, 'budget|0');
  x = await step(['attach', '--plan', PLAN]);
  check('A13: attach prints no budget line', `${nobudget(x.o)}|${x.rc}`, 'none|0');
  git('-C', b13, 'checkout', '-q', '-b', 'auto/widget');
  await ar(b13, 's-a13', ['setup-branch', 'auto/widget']);
  x = await step(['phase', 'execute']);
  check('A13: phase execute prints the budget line last and exits 0', `${isbudget(x.o)}|${x.rc}`, 'budget|0');
  x = await step(['ruling', 'add', 'a ruling']);
  check('A13: ruling add prints the budget line last and exits 0', `${isbudget(x.o)}|${x.rc}`, 'budget|0');
  x = await step(['task-complete']);
  check('A13: task-complete prints the budget line last and exits 0', `${isbudget(x.o)}|${x.rc}`, 'budget|0');
  x = await step(['phase', 'final']);
  check('A13: phase final prints the budget line last and exits 0', `${isbudget(x.o)}|${x.rc}`, 'budget|0');
  x = await step(['phase', 'finish']);
  check('A13: phase finish prints no budget line and exits 0', `${nobudget(x.o)}|${x.rc}`, 'none|0');
}

// --- A14 (script half): below the limit nothing is booked ---
{
  const b14 = repo();
  for (const ph of ['spec', 'plan', 'final', 'finish']) {
    const s = `s-a14-${ph}`;
    await newrun(b14, s, ph);
    size(s, 299999, b14);
    await ar(b14, s, ['due', '--tokens', '299999']);
    check(`A14: in ${ph} below the limit due books nothing`, `${out2(await ar(b14, s, ['pending']))}|${field(b14, 'pending')}`, 'none|null');
    ctx(b14, s);
    check(`A14: in ${ph} below the limit the budget line books nothing either`, `${out2(await ar(b14, s, ['pending']))}|${field(b14, 'pending')}`, 'none|null');
  }
}

// --- A41: a bound session works from another repository ---
{
  const b41 = repo();
  const a41 = repo();
  const fromB = `7|auto-run: run this from the run's checkout: cd '${b41}' && …`;
  await ar(b41, 's-a41', ['start', '--spec', SPEC]);
  size('s-a41', 100000, a41);
  let rA = await ar(a41, 's-a41', ['status']);
  let rB = await ar(b41, 's-a41', ['status']);
  check("A41: status from A acts on B's run and exits as it does in B", `${rA.status}|${out2(rA)}`, `${rB.status}|${out2(rB)}`);
  has("A41: ... and it names B's run", out2(rA), SPEC);
  check('A41: A has no state file of its own after it', sum(state(a41)), 'absent');
  await ar(b41, 's-a41', ['compacted']);
  rA = await ar(a41, 's-a41', ['after-compact']);
  await ar(b41, 's-a41', ['compacted']);
  rB = await ar(b41, 's-a41', ['after-compact']);
  check("A41: after-compact from A acts on B's run and exits as it does in B", `${rA.status}|${out2(rA)}`, `${rB.status}|${out2(rB)}`);
  check('A41: ... and it found the run (not exit 3)', rA.status !== 3 ? 'found' : '', 'found');
  let before = sum(state(b41));
  r = await ar(a41, 's-a41', ['task-complete']);
  check("A41: task-complete from A exits 7 and names B's checkout", `${r.status}|${out2(r)}`, fromB);
  r = await ar(a41, 's-a41', ['phase', 'final']);
  check("A41: phase final from A exits 7 and names B's checkout", `${r.status}|${out2(r)}`, fromB);
  check("A41: neither changed B's state file", sum(state(b41)), before);
  // resume and stop --stale act on the repository they run in
  await ar(a41, 's-a41-u', ['start', '--spec', SPEC]);
  unbeat('s-a41-u');
  before = sum(state(b41));
  r = await ar(a41, 's-a41', ['stop', '--stale']);
  check("A41: stop --stale from A stops A's run whatever S's binding names",
    `${r.status}|${field(a41, 'active')}|${sum(state(b41))}|${field(b41, 'active')}`, `0|false|${before}|true`);
  // s-a41's run in B stops first: a session that owns an active run resumes none (refusal a).
  await ar(b41, 's-a41', ['stop', '--reason', 'set aside']);
  before = sum(state(b41));
  r = await ar(a41, 's-a41', ['resume']);
  check("A41: resume in A resumes A's run for the caller, and B's state stays",
    `${r.status}|${field(a41, 'active')}|${field(a41, 'session')}|${sum(state(b41))}`, `0|true|s-a41|${before}`);
}

// --- A49: a start elsewhere never touches the finished run the binding names ---
{
  const b49 = repo();
  const a49 = repo();
  await ar(b49, 's-a49', ['start', '--spec', SPEC]);
  await ar(b49, 's-a49', ['stop', '--reason', 'finished']);
  const before = sum(state(b49));
  r = await ar(a49, 's-a49', ['start', '--spec', SPEC]);
  check('A49: start in A by a session bound to B\'s finished run succeeds and writes A\'s state',
    `${r.status}|${field(a49, 'active')}|${field(a49, 'session')}`, '0|true|s-a49');
  check("A49: B's state file is byte-identical", sum(state(b49)), before);
  check("A49: the session's binding names A now", bfield('s-a49', 'primary'), a49);
}

await teardown();
