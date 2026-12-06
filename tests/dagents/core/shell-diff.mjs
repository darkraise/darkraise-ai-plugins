// shellCall(lib, fn, args, opts) — FN from plugins/dagents/scripts/lib/LIB.sh,
// run in bash: what a library-level differential test compares a core
// module's function with. opts: cwd, env.
//
// runBatch(libs, scripts, opts) — the shell side of a batched differential
// test; wrapperSleeper() — a live MSYS pid for in-process locking on win32.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const libDir = fileURLToPath(new URL('../../../plugins/dagents/scripts/lib/', import.meta.url));

export function shellCall(lib, fn, args = [], opts = {}) {
  const result = spawnSync('bash', ['-c', '. "$1"; shift; "$@"', '_', `${libDir}${lib}.sh`, fn, ...args], {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.error) throw result.error;
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
}

// Each script runs in a subshell; its stdout, stderr and status land in
// DIR/<i>.out, .err and .st, i counting across chunks. Every watched path is
// copied to DIR/<i>.f<k> after a script not starting '#pure' and restored to
// its state before the chunk. The scripts reach bash through a NUL-separated
// file, since a Windows command line holds 32,767 characters and drops a \r;
// a script copies bytes that must hold a \r from DIR/in/<name> (fixtures).
// A script reads /dev/null, never the rest of the case list.
const BODY = `set -uo pipefail
d=$1 start=$2 n=$3; shift 3
w=("\${@:1:n}"); shift "$n"
printf '%s' "$$" > "$d/pid"
for lib in "$@"; do . "$lib"; done
eval "$(cat "$d/prelude")"
k=0; for x in \${w[@]+"\${w[@]}"}; do [ ! -e "$x" ] || cp -a "$x" "$d/snap$k"; k=$((k + 1)); done
i=$start
while IFS= read -r -d '' s; do
  ( eval "$s" ) </dev/null >"$d/$i.out" 2>"$d/$i.err"; echo $? >"$d/$i.st"
  case $s in
    '#pure'*) ;;
    *) k=0
       for x in \${w[@]+"\${w[@]}"}; do
         [ ! -e "$x" ] || cp -a "$x" "$d/$i.f$k"; rm -rf "$x"; [ ! -e "$d/snap$k" ] || cp -a "$d/snap$k" "$x"; k=$((k + 1))
       done ;;
  esac
  i=$((i + 1))
done < "$d/cases"
k=0; for x in \${w[@]+"\${w[@]}"}; do rm -rf "$d/snap$k"; k=$((k + 1)); done`;

// Run by a node child so runBatch stays synchronous: the timer ends the whole
// tree, which a spawnSync timeout does not reach (the subshells outlive bash).
const RUNNER = `const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
const win32 = process.platform === 'win32';
const child = spawn('bash', ['-c', cfg.body, '_', ...cfg.args], { cwd: cfg.cwd, env: cfg.env, stdio: ['ignore', 'pipe', 'pipe'], detached: !win32 });
let stdout = '', stderr = '', timedOut = false;
child.stdout.on('data', (b) => { stdout += b; });
child.stderr.on('data', (b) => { stderr += b; });
const done = (r) => { clearTimeout(timer); fs.writeFileSync(cfg.result, JSON.stringify({ stdout, stderr, timedOut, ...r })); };
const timer = setTimeout(() => {
  timedOut = true;
  if (win32) {
    spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)]);
    let pid = '';
    try { pid = fs.readFileSync(cfg.pidFile, 'utf8').trim(); } catch {}
    if (pid) spawnSync('bash', ['-c', 'kill -9 -- -"$1" 2>/dev/null; kill -9 "$1" 2>/dev/null; exit 0', '_', pid]);
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
}, cfg.timeoutMs);
child.on('error', (e) => done({ status: null, error: String(e) }));
child.on('close', (status, signal) => done({ status, signal }));`;

export function runBatch(libs, scripts, opts = {}) {
  const { cwd, env = process.env, dir, watched = [], prelude = '', fixtures = {}, chunk = 25, timeoutMs = 300000 } = opts;
  fs.mkdirSync(`${dir}/in`, { recursive: true });
  for (const [name, bytes] of Object.entries(fixtures)) fs.writeFileSync(`${dir}/in/${name}`, bytes);
  fs.writeFileSync(`${dir}/prelude`, prelude);
  for (let start = 0; start < scripts.length; start += chunk) {
    fs.writeFileSync(`${dir}/cases`, scripts.slice(start, start + chunk).map((s) => `${s}\0`).join(''));
    fs.rmSync(`${dir}/pid`, { force: true });
    const cfg = {
      body: BODY,
      args: [dir, String(start), String(watched.length), ...watched, ...libs],
      cwd,
      env,
      timeoutMs,
      pidFile: `${dir}/pid`,
      result: `${dir}/result.json`,
    };
    fs.writeFileSync(`${dir}/runner.json`, JSON.stringify(cfg));
    fs.rmSync(cfg.result, { force: true });
    const run = spawnSync(process.execPath, ['-e', RUNNER, `${dir}/runner.json`], { encoding: 'utf8', timeout: timeoutMs + 120000 });
    let r;
    try {
      r = JSON.parse(fs.readFileSync(cfg.result, 'utf8'));
    } catch {
      throw new Error(`runBatch: the runner left no result (status ${run.status}, ${run.error ?? ''}): ${run.stderr}`);
    }
    if (r.timedOut) {
      let at = start;
      while (at < scripts.length && fs.existsSync(`${dir}/${at}.st`)) at++;
      throw new Error(`runBatch: timed out after ${timeoutMs} ms in scripts ${start}..${start + chunk - 1}, running ${at}: ${scripts[at] ?? ''}: ${r.stderr}`);
    }
    if (r.status !== 0) throw new Error(`runBatch: batch exited ${r.status}${r.signal ? ` (${r.signal})` : ''}${r.error ? ` (${r.error})` : ''}: ${r.stderr}`);
  }
}

// win32: a backgrounded MSYS sleep whose pid stands in for the bash wrapper's
// DAGENTS_WRAPPER_PID; null elsewhere, where node's own pid is the owner.
export function wrapperSleeper() {
  if (process.platform !== 'win32') return null;
  const r = spawnSync('bash', ['-c', 'sleep 3600 </dev/null >/dev/null 2>&1 & echo $!'], { encoding: 'utf8', timeout: 30000 });
  const pid = (r.stdout || '').trim();
  if (!/^[0-9]+$/.test(pid)) throw new Error(`wrapperSleeper: no pid (${r.stderr})`);
  return { pid, stop: () => spawnSync('bash', ['-c', 'kill -9 "$1" 2>/dev/null; exit 0', '_', pid], { timeout: 30000 }) };
}
