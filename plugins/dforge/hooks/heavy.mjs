// Heavy commands of all sessions on this machine take turns, in the order they
// came (plan 2026-12-22-2345-the-words, D9):
//   node heavy.mjs [--limit <minutes>] '<the command, as one string>'
// The command runs in the shell this one was typed in, and its output and exit
// code pass through. The turn is given back when this ends, however it ends.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { basename, join } from 'node:path';

const arrived = Date.now();
const MINUTE = 60_000;
const WAIT = Number(process.env.DFORGE_HEAVY_WAIT ?? 15);
const onWindows = process.platform === 'win32';
const host = process.ppid;
const args = process.argv.slice(2);
const limit = args[0] === '--limit' ? Number(args.splice(0, 2)[1]) : 45;
let command = args.join(' ');
let folder, ticket, child;
let isEnding = false;

function quietly(act, otherwise = () => undefined) {
  try {
    return act();
  } catch (error) {
    return otherwise(error);
  }
}
const say = words => void quietly(() => writeSync(2, `heavy: ${words}\n`));
const ask = (file, ...rest) => spawnSync(file, rest, { encoding: 'utf8', timeout: 20_000 }).stdout ?? '';
const isLive = pid => quietly(() => process.kill(pid, 0), error => error.code === 'EPERM');

// The tickets, `<number>-<pid>.json`, the lowest number first.
const tickets = () => quietly(() => readdirSync(folder), () => []).flatMap(name => {
  const [, number, pid] = /^(\d+)-(\d+)\.json$/.exec(name) ?? [];
  return pid === undefined ? [] : [{ path: join(folder, name), number: Number(number), pid: Number(pid) }];
}).sort((a, b) => a.number - b.number || a.pid - b.pid);
const write = () => writeFileSync(ticket, JSON.stringify({ session: process.env.CLAUDE_CODE_SESSION_ID ?? process.env.CODEX_THREAD_ID, folder: process.cwd(), command, since: new Date() }), { mode: 0o600 });

// Number 0 says that its owner still picks one: who looks meanwhile waits for the pick, so that no two both find themselves first.
function take() {
  folder = process.env.DFORGE_HEAVY_DIR ?? join(homedir(), '.darkraise', 'dforge', 'heavy');
  mkdirSync(folder, { recursive: true });
  ticket = join(folder, `0-${process.pid}.json`);
  write();
  const number = Math.max(arrived, ...tickets().map(one => one.number + 1));
  const picked = join(folder, `${number}-${process.pid}.json`);
  renameSync(ticket, picked);
  ticket = picked;
  return number;
}

// A ticket counts while its process lives and touches it: the number of one long untouched is another program's by now. One that went as this looked may just have got its number, and counts until the next look.
function counts({ path, pid }) {
  if (isLive(pid) && Date.now() - quietly(() => statSync(path).mtimeMs, Date.now) < MINUTE) return true;
  quietly(() => rmSync(path));
  return false;
}

// Whose turn it is; in a worktree the folder names the plan. The command stays in the ticket: it may hold what is not for another session.
function holder({ path }) {
  const said = quietly(() => JSON.parse(readFileSync(path, 'utf8')));
  return said ? `the run in ${said.folder}, since ${new Date(said.since).toTimeString().slice(0, 5)}` : 'another run';
}

async function waitForTurn(number) {
  for (let isTold = false; ; isTold = true) {
    const first = tickets().find(one => one.pid !== process.pid && (one.number - number || one.pid - process.pid) < 0 && counts(one));
    if (!first) return;
    if (Date.now() - arrived > WAIT * MINUTE) return say(`waited ${WAIT} minutes and runs beside ${holder(first)}: a check that fails now is run once more, alone`);
    if (!isTold) say(`waits for ${holder(first)}`);
    await new Promise(done => setTimeout(done, 500));
  }
}

// The shell this was typed in: its parent, and where another program stands between the two, what SHELL says.
const nameOf = path => basename(path ?? '', '.exe').replace(/^-/, '').toLowerCase();
const nameOfHost = () => nameOf(onWindows ? ask('tasklist', '/FI', `PID eq ${host}`, '/FO', 'CSV', '/NH').split('"')[1] : ask('ps', '-o', 'comm=', '-p', String(host)).trim());
function shellOf(parent) {
  const known = [parent, nameOf(process.env.SHELL)].find(name => /^(?:pwsh|powershell|(?:ba|z|da|k)?sh)$/.test(name));
  return known ?? (!onWindows ? 'sh' : ask('where', 'pwsh') ? 'pwsh' : 'powershell');
}

// Windows PowerShell 5.1 drops the double quotes in what it hands to a program. The line that started this one still has them, each behind a backslash when the session knew.
function typedIn51() {
  const line = ask('powershell', '-NoProfile', '-Command', `[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-CimInstance Win32_Process -Filter ProcessId=${process.pid}).CommandLine))`);
  const text = /heavy\.mjs"?\s+(?:--limit\s+\S+\s+)?([^]*)$/.exec(Buffer.from(line, 'base64'))?.[1].trim().replace(/^"([^]*)"$/, '$1');
  return /(?:^|[^\\])"/.test(text) ? text : text?.replaceAll('\\"', '"');
}

function start(shell) {
  const isPowerShell = shell === 'pwsh' || shell === 'powershell';
  // PowerShell's own code is 1 for any failure: the last program's comes first, as a host reads it.
  const text = isPowerShell ? `${command}\nexit $(if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 })` : command;
  // Git Bash halves the double backslashes of an argument from here, but not of a variable.
  const words = isPowerShell ? ['-NoProfile', '-NonInteractive', '-Command', text] : ['-c', 'eval "$DFORGE_HEAVY_RUN"'];
  const born = Date.now();
  child = spawn(nameOf(process.env.SHELL) === shell ? process.env.SHELL : shell, words, { env: { ...process.env, DFORGE_HEAVY_RUN: text }, stdio: 'inherit' });
  kin.set(child.pid, { born, ended: Infinity });
  // Git Bash gives a signal's number in the second byte, which its caller would read as 0.
  child.on('exit', (code, signal) => isEnding || process.exit(signal ? 128 + constants.signals[signal] : !isPowerShell && code > 255 ? 128 + ((code >> 8) & 127) : code));
}

// Every process here with its parent and its birth. Git Bash breaks the chain where one of its programs takes another's place: its own `ps` has the parent, and the group of one whose parent is gone.
const bashPids = new Map();
function processes() {
  const rows = (text, size) => text.split('\n').map(line => (line.match(/\d+/g) ?? []).slice(0, size).map(Number)).filter(row => row.length === size);
  if (!onWindows) return rows(ask('ps', '-A', '-o', 'pid=', '-o', 'ppid='), 2).map(row => [...row, Date.now()]);
  const all = ask('powershell', '-NoProfile', '-Command', 'Get-CimInstance Win32_Process | % { "$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToFileTimeUtc()) $($_.ExecutablePath)" }');
  const native = rows(all, 3).map(([pid, parent, time]) => [pid, parent, time / 1e4 - 11_644_473_600_000]);
  const born = new Map(native.map(([pid, , at]) => [pid, at]));
  const bin = /\w:\\.*\\usr\\bin\\/.exec(all)?.[0];
  const bash = bin ? rows(ask(`${bin}ps`), 4) : [];
  for (const [own, , , pid] of bash) bashPids.set(own, pid);
  return [...native, ...bash.map(([, parent, group, pid]) => [pid, bashPids.get(parent) ?? bashPids.get(group), born.get(pid)])];
}

// The command and what came from it, parents first: a script whose program ends before it goes on to its next line. Windows gives a number away at once and leaves a dead parent's with its children, so a child counts only when it was born in its parent's time.
const kin = new Map();
function signalKin(name) {
  const others = processes();
  for (const [one, { born, ended }] of kin) for (const [pid, parent, at] of others) if (parent === one && !kin.has(pid) && at >= born && at <= ended) kin.set(pid, { born: at, ended: Infinity });
  const left = [...kin].filter(([, life]) => life.ended === Infinity);
  for (const [pid, life] of left) {
    quietly(() => process.kill(pid, name));
    if (onWindows) life.ended = Date.now() + 1;
  }
  return left.length > 0;
}

// Ends the command with all it started, then this program, and the turn with it. Windows only kills: there it looks again until nothing is left that was born meanwhile. Elsewhere all are asked, and killed after five seconds.
function end(code, why) {
  if (isEnding) return;
  isEnding = true;
  if (why) say(`${why}: ends, with what it started`);
  if (!child?.pid) process.exit(code);
  signalKin('SIGTERM');
  const over = Date.now() + 5000;
  setInterval(() => {
    const isLeft = onWindows ? signalKin('SIGKILL') : [...kin.keys()].some(isLive);
    if (isLeft && Date.now() < over) return;
    if (isLeft) signalKin('SIGKILL');
    process.exit(code);
  }, 100);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => end(128 + constants.signals[signal]));
process.on('exit', () => ticket && quietly(() => rmSync(ticket)));
let beats = 0;
setInterval(() => {
  if (onWindows ? !isLive(host) : process.ppid !== host) end(129, 'the shell it was started from is gone');
  // One that waited as the machine slept may have taken the ticket away.
  if (ticket && ++beats % 10 === 0) quietly(() => utimesSync(ticket, new Date(), new Date()), () => quietly(write));
}, 1000);

// A heavy command inside another has its turn already.
const isInside = process.env.DFORGE_HEAVY_RUN !== undefined;
const number = isInside ? undefined : quietly(take, error => say(`no turn, so it runs at once: ${error.message}`));
const parent = nameOfHost();
const is51 = parent === 'powershell' && args.length > 0;
if (is51) command = typedIn51() ?? command;
if ((args.length !== 1 && !is51) || command.trim() === '' || !(limit > 0)) {
  say("usage: node heavy.mjs [--limit <minutes>] '<the command, as one string>'");
  process.exit(2);
}
if (number) await waitForTurn(number);
if (ticket) quietly(write);
say('starts');
start(shellOf(parent));
setTimeout(() => end(124, `its ${limit} minutes are over`), Math.min(limit * MINUTE, 2 ** 31 - 1));
