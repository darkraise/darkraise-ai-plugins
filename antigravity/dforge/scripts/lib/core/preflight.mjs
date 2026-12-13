// What would stop an unattended run, checked before the spec review while the
// owner is present. df, git, scripts/executors and the review gates are
// started as programs; the rest is read in process.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ctxBudget, ctxFinalBudget, ctxFindTranscript, ctxFirstMeasure, ctxModel, ctxPinnedBudget, ctxWindowPrime, dforgeSetting, subshell } from './context.mjs';
import { flSettledJson } from './finish-lock.mjs';
import { msysVar } from './paths.mjs';
import { readTabs } from './register.mjs';
import { arBlockers, arHere, arLockNotice, arLockRefusal, arPrimaryRoot, arRefusal } from './session.mjs';
import { wsTop } from './workspace.mjs';

const SCRIPTS = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '');

// $(…) cuts every trailing newline.
const sub = (text) => text.replace(/\n+$/, '');

// head -n 1 | tr -d '\r'
const first = (text) => text.split('\n')[0].replace(/\r/g, '');

function run(cmd, args) {
  const result = childProcess.spawnSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { status: result.error ? 127 : result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function exists(p) {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
}

// CMD 2>/dev/null
function quiet(fn) {
  const write = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return fn();
  } finally {
    process.stderr.write = write;
  }
}

// arWsIsolation ISOLATION [DIR]: in-place in a feature workspace, which runs
// in place, else ISOLATION.
export function arWsIsolation(isolation, dir = '') {
  if (isolation === 'worktree') {
    const ws = quiet(() => wsTop(dir || '.'));
    if (ws) {
      process.stderr.write(`auto-run: ${ws} is a feature workspace; isolation in-place\n`);
      return 'in-place';
    }
  }
  return isolation;
}

// The line for DIR when its filesystem has less than THRESHOLD percent free;
// null when df cannot answer.
export function preflightSpace(dir, threshold) {
  let used = '';
  for (const line of run('df', ['-P', dir]).stdout.split('\n').slice(1)) {
    const cell = line.split(/[ \t]+/).find((f) => /^[0-9]+%$/.test(f));
    if (cell) {
      used = cell.replace('%', '');
      break;
    }
  }
  if (!used) return null;
  const free = 100 - Number(used);
  // test's -lt refuses a number past bash's 64-bit range.
  if (BigInt(threshold) > 9223372036854775807n || !(free < Number(threshold))) return null;
  return `preflight: free space ${free}% on ${dir} (below ${threshold}%)`;
}

// The line when no task fits a cleared session of a run started here: what
// this session held at its first response, which every session holds again,
// has reached the size a run hands off at between two tasks (ctxLine's early
// boundary). Null when a task fits or a figure is unknown.
export function preflightRoom() {
  return subshell(() => {
    if (!ctxFindTranscript()) return null;
    const file = process.env.CTX_TRANSCRIPT;
    const first = ctxFirstMeasure(file);
    const model = ctxModel(file);
    ctxWindowPrime(model);
    const relaxed = dforgeSetting('handoffMode', 'strict') === 'relaxed';
    const task = (relaxed ? '' : ctxPinnedBudget()) || ctxBudget(model) || '';
    const limit = relaxed ? (ctxFinalBudget(model) ?? '') : task;
    if (first === null || !task || !limit) return null;
    const early = Math.max(Number(limit) - Math.trunc(Number(task) / 5), 1);
    if (first < early) return null;
    const kilo = (n) => Math.trunc((Number(n) + 500) / 1000);
    return `preflight: no task fits a cleared session: this session held ${kilo(first)}k at its first response, and a run hands off between tasks at ${kilo(early)}k of ${kilo(limit)}k; raise handoffTokens or DFORGE_BUDGET`;
  });
}

// The blocker lines (or `preflight: ok`), then one review line per family of
// scripts/executors ranked.
export function preflight(isolation) {
  const lines = [];
  let threshold = process.env.DFORGE_PREFLIGHT_FREE ?? '15';
  if (!/^[0-9]+$/.test(threshold)) threshold = '15';
  let top = sub(run('git', ['rev-parse', '--show-toplevel']).stdout).replace(/\r/g, '');
  if (!top) top = process.env.PWD || process.cwd();
  const primary = quiet(() => arPrimaryRoot()) || top;
  const iso = arWsIsolation(isolation, top);

  for (const dir of [top, msysVar('TMPDIR') || '/tmp']) {
    const line = preflightSpace(dir, threshold);
    if (line !== null) lines.push(line);
  }

  const room = quiet(() => preflightRoom());
  if (room !== null) lines.push(room);

  // git keeps a ref's emptied directory, so one the probe created goes too.
  let refdir = `${sub(run('git', ['-C', primary, 'rev-parse', '--path-format=absolute', '--git-common-dir']).stdout).replace(/\r/g, '')}/refs/dforge`;
  if (exists(refdir)) refdir = '';
  const update = run('git', ['-C', primary, 'update-ref', 'refs/dforge/preflight', 'HEAD']);
  if (update.status === 0) {
    run('git', ['-C', primary, 'update-ref', '-d', 'refs/dforge/preflight']);
    if (refdir) {
      try {
        fs.rmdirSync(refdir);
      } catch {}
    }
  } else lines.push(`preflight: git write refused in ${primary}: ${first(sub(update.stderr))}`);

  if (iso === 'worktree') {
    let dir = `${primary}/.worktrees`;
    if (!exists(dir) && exists(`${primary}/worktrees`)) dir = `${primary}/worktrees`;
    const made = !exists(dir);
    // The shell's $$: the wrapper's pid, which exec keeps on Linux and macOS.
    const probe = `${dir}/dforge-preflight-${process.env.DFORGE_WRAPPER_PID || process.pid}`;
    const existed = exists(probe);
    const add = run('git', ['-C', primary, 'worktree', 'add', '--detach', probe, 'HEAD']);
    if (add.status === 0) run('git', ['-C', primary, 'worktree', 'remove', '--force', probe]);
    else lines.push(`preflight: scratch worktree refused in ${dir}: ${first(sub(add.stderr))}`);
    if (!existed) {
      try {
        fs.rmSync(probe, { recursive: true, force: true });
      } catch {}
    }
    run('git', ['-C', primary, 'worktree', 'prune']);
    if (made) {
      try {
        fs.rmdirSync(dir);
      } catch {}
    }
  }

  // What a start here would refuse or report, judged without writing: a gone
  // holder's finish lock reads as a settle would leave it.
  const here = quiet(() => arHere());
  if (here) {
    const blockers = quiet(() => arBlockers(here, iso));
    if (blockers !== null) {
      for (const row of blockers) {
        const [rule, file] = readTabs(row, 2);
        if (!file) continue;
        const line = arRefusal(rule, file);
        if (line !== null) lines.push(`preflight: a start here would be refused: ${line.replace(/^auto-run: /, '')}`);
      }
    } else lines.push('preflight: could not read the auto runs of this repository to judge a start here');
    const lock = quiet(() => flSettledJson()) ?? '';
    if (lock) {
      let line = arLockRefusal(here, iso, lock);
      if (line !== null) lines.push(`preflight: a start here would be refused: ${line.replace(/^auto-run: /, '')}`);
      line = arLockNotice(lock);
      if (line !== null) lines.push(`preflight: ${line}`);
    }
  }

  if (lines.length === 0) lines.push('preflight: ok');

  // read drops a last line with no newline.
  const ids = run('bash', [`${SCRIPTS}/executors`, 'ranked']).stdout.split('\n').slice(0, -1);
  for (let id of ids) {
    id = id.replace(/\r/g, '');
    if (!id) continue;
    const setting = dforgeSetting(`${id}Review`, 'false') !== 'true' ? 'off' : 'on';
    // A gate that could not answer is said so, with its own first error line
    // (asked again for it: a failing gate ends at once).
    const gate = run('bash', [`${SCRIPTS}/${id}-gate`]);
    let answer;
    if (gate.status === 0 && sub(gate.stdout) !== '') {
      answer = first(sub(gate.stdout));
      if (answer.startsWith(`${id}-gate `)) answer = answer.slice(id.length + 6);
    } else {
      answer = `gate failed: ${first(run('bash', [`${SCRIPTS}/${id}-gate`]).stderr) || 'no answer'}`;
    }
    lines.push(`preflight: review ${id}: ${answer} — setting ${setting}`);
  }
  return lines;
}
