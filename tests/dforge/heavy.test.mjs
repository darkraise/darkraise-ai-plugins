// hooks/heavy.mjs: heavy commands of all sessions on one machine take turns.
// Each test starts the program as a host does, from a shell of its own, over a
// folder of its own, and real processes stand for the commands.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PROGRAM = fileURLToPath(new URL('../../plugins/dforge/hooks/heavy.mjs', import.meta.url));
const WINDOWS = process.platform === 'win32';
const LONG = { timeout: 50_000 };
// The line goes to a shell in its environment: Git Bash halves the double backslashes of an argument from a program that is not its own.
const posix = (name, file) => ({ name, isPosix: true, start: [file, '-c', 'eval "$HEAVY_LINE"'], quote: text => `'${text.replaceAll("'", "'\\''")}'` });
const powershell = (name, file) => ({ name, isPosix: false, start: [file, '-NoProfile', '-NonInteractive', '-Command', 'Invoke-Expression $env:HEAVY_LINE'], quote: text => `'${text.replaceAll("'", "''")}'` });
const bash = posix(WINDOWS ? 'Git Bash' : 'bash', process.env.DR_TEST_BASH ?? 'bash');
const all = WINDOWS
  ? [bash, powershell('PowerShell 7', 'pwsh'), powershell('Windows PowerShell 5.1', 'powershell')]
  : [bash, posix('sh', '/bin/sh'), posix('zsh', 'zsh')];
const isHere = ({ start: [file, ...args] }) => spawnSync(file, args, { env: { ...process.env, HEAVY_LINE: 'exit 0' }, timeout: 30_000 }).status === 0;

const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(what, isSo, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  while (!isSo()) {
    assert.ok(Date.now() < end, `not within ${seconds} s: ${what}`);
    await pause(50);
  }
}
const isLive = pid => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// A job for a command: it notes its start with its number, goes on until its file `<name>.go` is there or 40 seconds are over, and notes its end.
const JOB = `import fs from 'node:fs';
const [log, name] = process.argv.slice(2);
fs.appendFileSync(log, name + ' starts ' + process.pid + '\\n');
const end = Date.now() + 40_000;
const look = setInterval(() => {
  if (Date.now() < end && !fs.existsSync(log + '.' + name + '.go')) return;
  clearInterval(look);
  fs.appendFileSync(log, name + ' ends\\n');
}, 50);
`;

// A machine of its own: the folder of the tickets, the jobs' log, and what was started, ended with the test.
function machine(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavy-'));
  const log = path.join(dir, 'log.txt').replaceAll('\\', '/');
  const script = path.join(dir, 'job.mjs').replaceAll('\\', '/');
  const tickets = path.join(dir, 'tickets');
  const started = [];
  fs.writeFileSync(script, JOB);
  fs.writeFileSync(log, '');
  const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const pidsOf = name => lines().filter(line => line.startsWith(`${name} starts `)).map(line => Number(line.split(' ').at(-1)));
  t.after(async () => {
    for (const name of new Set(lines().map(line => line.split(' ')[0]))) fs.writeFileSync(`${log}.${name}.go`, '');
    for (const { child } of started) killAsHost(child);
    await pause(200);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  });
  return {
    dir, tickets, lines, pidsOf,
    job: name => `node "${script}" "${log}" ${name}`,
    go: name => fs.writeFileSync(`${log}.${name}.go`, ''),
    names: () => (fs.existsSync(tickets) ? fs.readdirSync(tickets).sort() : []),
    // The program with `command`, from `shell`, with something after it, so that the shell stays its parent.
    start(command, { shell = bash, options = '', env = {} } = {}) {
      const { DFORGE_HEAVY_RUN: _, ...mine } = process.env;
      const line = `node ${shell.quote(PROGRAM)} ${options} ${shell.quote(command)}; exit ${shell.isPosix ? '$?' : '$LASTEXITCODE'}`;
      const child = spawn(shell.start[0], shell.start.slice(1), { cwd: dir, detached: !WINDOWS, env: { ...mine, HEAVY_LINE: line, HEAVY_TEST: 'from outside', DFORGE_HEAVY_DIR: tickets, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      const run = { child, out: '', said: '', code: null };
      child.stdout.on('data', chunk => { run.out += chunk; });
      child.stderr.on('data', chunk => { run.said += chunk; });
      run.ended = new Promise(done => child.on('close', code => { run.code = code; done(code); }));
      started.push(run);
      return run;
    },
  };
}
// How a host ends a background command: its tree on Windows, its process group elsewhere.
function killAsHost({ pid }) {
  if (WINDOWS) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
  else try { process.kill(-pid, 'SIGKILL'); } catch {}
}
const holderOf = names => Number(/^\d+-(\d+)\.json$/.exec(names[0])[1]);

describe('heavy runs', { concurrency: 4 }, () => {
  test('one runs at a time, in the order they came, three at once among them', LONG, async t => {
    const m = machine(t);
    m.start(m.job('first'));
    await until('the first runs', () => m.pidsOf('first').length === 1);
    const names = ['a', 'b', 'c'];
    const runs = names.map(name => m.start(m.job(name)));
    await until('three wait', () => runs.every(run => /waits for/.test(run.said)));
    const order = m.names().slice(1).map(name => JSON.parse(fs.readFileSync(path.join(m.tickets, name), 'utf8')).command.at(-1));
    assert.deepEqual([...order].sort(), names);
    const last = m.start(m.job('last'));
    await until('the last waits', () => /waits for/.test(last.said));
    for (const name of ['first', ...order, 'last']) {
      await until(`${name} runs`, () => m.pidsOf(name).length === 1);
      m.go(name);
    }
    assert.equal(await last.ended, 0);
    assert.deepEqual(m.lines().map(line => line.replace(/ \d+$/, '')), ['first', ...order, 'last'].flatMap(name => [`${name} starts`, `${name} ends`]));
    assert.deepEqual(m.names(), []);
  });

  for (const shell of all) {
    test(`the text, the output and the exit code pass unchanged: ${shell.name}`, LONG, async t => {
      if (!isHere(shell)) return t.skip(`no ${shell.name} here`);
      const m = machine(t);
      const node = 'node -e "console.log(process.argv[1].length, process.env.HEAVY_TEST)" "a  b"';
      const run = m.start(shell.isPosix
        ? `${node} && printf '%s\\n' "it is $HEAVY_TEST" 'C:\\\\x\\y "q" *' 'C:\\' | tr a-z A-Z; (exit 7)`
        : `${node}; "it is $env:HEAVY_TEST", 'C:\\\\x\\y "q" *', "C:\\" | ForEach-Object { $_.ToUpper() }; cmd /c exit 7`, { shell });
      assert.equal(await run.ended, 7, run.said);
      assert.deepEqual(run.out.split(/\r?\n/), ['4 from outside', 'IT IS FROM OUTSIDE', 'C:\\\\X\\Y "Q" *', 'C:\\', '']);
      assert.match(run.said, /^heavy: starts\r?\n$/);
    });
  }

  test('the output comes as it is made, not at the end', LONG, async t => {
    const m = machine(t);
    const run = m.start(`echo one && ${m.job('a')} && echo two`);
    await until('the first line is out', () => run.out === 'one\n');
    m.go('a');
    assert.equal(await run.ended, 0);
    assert.equal(run.out, 'one\ntwo\n');
  });

  test('one that its host kills gives its turn away within seconds, and its command is gone', LONG, async t => {
    const m = machine(t);
    const held = m.start(`${m.job('held')} && echo ok`);
    await until('it runs', () => m.pidsOf('held').length === 1);
    const next = m.start(m.job('next'));
    await until('the next waits', () => /waits for/.test(next.said));
    killAsHost(held.child);
    await until('the next runs', () => m.pidsOf('next').length === 1);
    assert.equal(isLive(m.pidsOf('held')[0]), false);
    assert.doesNotMatch(held.out, /ok/);
    m.go('next');
    assert.equal(await next.ended, 0);
    assert.deepEqual(m.names(), []);
  });

  test('a signal, or the end of the shell that started it, ends the command first and then gives the turn away', LONG, async t => {
    const m = machine(t);
    const shell = WINDOWS ? all[2] : bash;
    const orphan = m.start(m.job('orphan'), { shell });
    await until('it runs', () => m.pidsOf('orphan').length === 1);
    const next = m.start(m.job('next'), { shell });
    await until('the next waits', () => /waits for/.test(next.said));
    orphan.child.kill('SIGKILL');
    await until('the next runs', () => m.pidsOf('next').length === 1);
    assert.equal(isLive(m.pidsOf('orphan')[0]), false);
    if (!WINDOWS) {
      const third = m.start(m.job('third'));
      await until('the third waits', () => /waits for/.test(third.said));
      process.kill(holderOf(m.names()), 'SIGTERM');
      await until('the third runs', () => m.pidsOf('third').length === 1);
      assert.equal(isLive(m.pidsOf('next')[0]), false);
      assert.equal(await next.ended, 143);
      m.go('third');
      await third.ended;
    }
    m.go('next');
    await next.ended;
    assert.deepEqual(m.names(), []);
  });

  test('a ticket counts while its process lives and touches it, and says who holds the turn', LONG, async t => {
    const m = machine(t);
    fs.mkdirSync(m.tickets);
    const write = (name, minutes) => {
      const file = path.join(m.tickets, name);
      fs.writeFileSync(file, JSON.stringify({ folder: 'D:/plant-tycoon', command: 'npm run e2e', since: new Date(2026, 11, 22, 14, 2) }));
      const at = new Date(Date.now() - minutes * 60_000);
      fs.utimesSync(file, at, at);
      return file;
    };
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    write(`1-${dead}.json`, 0);
    // The number of a process that ended long ago, given to another program since: to this one.
    write(`2-${process.pid}.json`, 2);
    const free = m.start('echo ran');
    assert.equal(await free.ended, 0);
    assert.doesNotMatch(free.said, /waits/);
    assert.deepEqual(m.names(), []);
    const held = write(`3-${process.pid}.json`, 0);
    const waits = m.start('echo ran');
    await until('it says for whom', () => /waits for the run in D:\/plant-tycoon, since 14:02\r?\n/.test(waits.said));
    await pause(1500);
    assert.equal(waits.out, '');
    fs.rmSync(held);
    assert.equal(await waits.ended, 0);
    assert.equal(waits.out, 'ran\n');
    assert.equal(waits.said.match(/waits for/g).length, 1);
  });

  test('one that waited too long runs beside the other and says so', LONG, async t => {
    const m = machine(t);
    fs.mkdirSync(m.tickets);
    const held = path.join(m.tickets, `1-${process.pid}.json`);
    fs.writeFileSync(held, '');
    const run = m.start('echo ran', { env: { DFORGE_HEAVY_WAIT: '0.02' } });
    assert.equal(await run.ended, 0);
    assert.match(run.said, /waits for another run\r?\nheavy: waited 0\.02 minutes and runs beside another run: a check that fails now is run once more\r?\n/);
    assert.deepEqual(m.names(), [path.basename(held)]);
  });

  test('its limit ends the command with all it started, and is told apart from a failure', LONG, async t => {
    const m = machine(t);
    const write = (name, ...lines) => fs.writeFileSync(path.join(m.dir, name), `${lines.join('\n')}\n`);
    // As `npm run e2e` does it: a script that starts a server and a program; the program starts a browser in a group of its own, and one more script. The first script does not heed a signal.
    write('npm.sh', "trap '' TERM", `${m.job('server')} &`, 'node runner.mjs', m.job('later'));
    write('runner.mjs', "import { spawn, spawnSync } from 'node:child_process';", `spawn('node', ${JSON.stringify(m.job('browser').split(' ').slice(1).map(one => one.replaceAll('"', '')))}, { detached: true, stdio: 'ignore' }).unref();`, `spawnSync(${JSON.stringify(bash.start[0])}, ['inner.sh']);`);
    write('inner.sh', m.job('inner'), m.job('inner'));
    const run = m.start('sh npm.sh && echo ok', { options: '--limit 0.08' });
    assert.equal(await run.ended, 124);
    assert.equal(run.out, '');
    assert.match(run.said, /heavy: its 0\.08 minutes are over/);
    const pids = ['server', 'browser', 'inner'].flatMap(m.pidsOf);
    assert.ok(pids.length >= 3, m.lines().join('\n'));
    assert.deepEqual([...pids, ...m.pidsOf('later')].filter(isLive), []);
    assert.doesNotMatch(m.lines().join('\n'), /ends/);
  });

  test('what the command leaves running lives on when it ends by itself', LONG, async t => {
    const m = machine(t);
    const run = m.start(`${m.job('server')} > server.txt 2>&1 & sleep 1`);
    assert.equal(await run.ended, 0);
    await pause(3000);
    assert.equal(isLive(m.pidsOf('server')[0]), true);
  });

  test('without its folder the command runs at once, and one line says so', LONG, async t => {
    const m = machine(t);
    const run = m.start('echo ran && (exit 3)', { env: { DFORGE_HEAVY_DIR: path.join(m.dir, 'job.mjs', 'tickets') } });
    assert.equal(await run.ended, 3);
    assert.equal(run.out, 'ran\n');
    assert.match(run.said, /^heavy: no turn, so it runs at once: .+\r?\nheavy: starts\r?\n$/);
  });

  test('a heavy command inside a heavy command does not wait for itself', LONG, async t => {
    const m = machine(t);
    m.go('inner');
    const run = m.start(`node ${bash.quote(PROGRAM)} ${bash.quote(m.job('inner'))}`);
    assert.equal(await run.ended, 0);
    assert.doesNotMatch(run.said, /waits/);
    assert.equal(m.lines().at(-1), 'inner ends');
  });

  test('it writes in ~/.darkraise/dforge/heavy and nowhere else', LONG, async t => {
    const m = machine(t);
    const home = path.join(m.dir, 'home');
    fs.mkdirSync(home);
    const inside = () => fs.readdirSync(home, { recursive: true }).map(name => name.replaceAll('\\', '/')).sort();
    const run = m.start(m.job('a'), { env: { DFORGE_HEAVY_DIR: undefined, HOME: home, USERPROFILE: home } });
    await until('it runs', () => m.pidsOf('a').length === 1);
    const folders = ['.darkraise', '.darkraise/dforge', '.darkraise/dforge/heavy'];
    const [ticket, ...rest] = inside().filter(name => !folders.includes(name));
    assert.match(ticket, /^\.darkraise\/dforge\/heavy\/\d+-\d+\.json$/);
    assert.deepEqual(rest, []);
    const { folder, command } = JSON.parse(fs.readFileSync(path.join(home, ticket), 'utf8'));
    assert.deepEqual([fs.realpathSync(folder), command], [fs.realpathSync(m.dir), m.job('a')]);
    m.go('a');
    assert.equal(await run.ended, 0);
    assert.deepEqual(inside(), folders);
  });

  test('it runs nothing when the command is not one string, or the limit is none', LONG, async t => {
    const m = machine(t);
    for (const args of [[], [''], ['echo', 'ran'], ['--limit', '0', 'echo ran'], ['--limit', 'echo ran']]) {
      const { DFORGE_HEAVY_RUN: _, ...env } = process.env;
      const out = spawnSync(process.execPath, [PROGRAM, ...args], { env: { ...env, DFORGE_HEAVY_DIR: m.tickets }, encoding: 'utf8', timeout: 20_000 });
      assert.deepEqual([out.status, out.stdout], [2, ''], args.join(' '));
      assert.match(out.stderr, /^heavy: usage: node heavy\.mjs/);
      assert.deepEqual(m.names(), []);
    }
  });
});
