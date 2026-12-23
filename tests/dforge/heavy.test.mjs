// hooks/heavy.mjs: heavy commands of all sessions on one machine take turns.
// Each test starts the program as a host does, from a real shell, over a folder
// of its own; jobs that beat into a file stand for the commands.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PROGRAM = fileURLToPath(new URL('../../plugins/dforge/hooks/heavy.mjs', import.meta.url));
const WINDOWS = process.platform === 'win32';
const LONG = { timeout: 60_000 };

// The line goes to a shell in its environment: Git Bash halves the double backslashes of an argument from a program that is not its own. `says`: how the shell names itself; on a Mac /bin/sh is bash.
const posix = (name, file) => ({ name, isPosix: true, says: name === 'sh' && process.platform === 'darwin' ? ['sh', 'bash'] : [path.basename(file, '.exe')], start: [file, '-c', 'eval "$HEAVY_LINE"'], quote: text => `'${text.replaceAll("'", "'\\''")}'` });
const powershell = (name, file) => ({ name, isPosix: false, says: [file === 'pwsh' ? 'Core' : 'Desktop'], start: [file, '-NoProfile', '-NonInteractive', '-Command', 'Invoke-Expression $env:HEAVY_LINE'], quote: text => `'${text.replaceAll("'", "''")}'` });
const bash = posix(WINDOWS ? 'Git Bash' : 'bash', process.env.DR_TEST_BASH ?? 'bash');
const all = WINDOWS
  ? [bash, powershell('PowerShell 7', 'pwsh'), powershell('Windows PowerShell 5.1', 'powershell')]
  : [bash, posix('sh', '/bin/sh'), posix('zsh', 'zsh')];
const isHere = ({ start: [file, ...args] }) => spawnSync(file, args, { env: { ...process.env, HEAVY_LINE: 'exit 0' }, timeout: 30_000 }).status === 0;

const pause = ms => new Promise(done => setTimeout(done, ms));

// A job notes its start, beats, and notes its end when its file `<name>.go` is there, or after 40 seconds. By its last beat a test knows when it was gone: Windows gives a dead process's number away too soon for that.
const JOB = `import fs from 'node:fs';
const [log, name] = process.argv.slice(2);
const beat = () => fs.writeFileSync(log + '.' + name + '.beat', '');
beat();
fs.appendFileSync(log, name + ' starts ' + Date.now() + '\\n');
const end = Date.now() + 40_000;
const look = setInterval(() => {
  beat();
  if (Date.now() < end && !fs.existsSync(log + '.' + name + '.go')) return;
  clearInterval(look);
  fs.appendFileSync(log, name + ' ends\\n');
}, 50);
`;

// How a host ends a background command: its tree on Windows, its process group elsewhere.
function killAsHost({ pid }) {
  if (WINDOWS) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
  else try { process.kill(-pid, 'SIGKILL'); } catch {}
}

// A machine of its own: the tickets' folder, the jobs with their log, and what was started, which ends with the test.
function machine(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavy-'));
  const log = path.join(dir, 'log.txt').replaceAll('\\', '/');
  const script = path.join(dir, 'job.mjs').replaceAll('\\', '/');
  const tickets = path.join(dir, 'tickets');
  const started = [];
  fs.writeFileSync(script, JOB);
  fs.writeFileSync(log, '');
  const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const startOf = name => Number(lines().find(line => line.startsWith(`${name} starts `))?.split(' ')[2] ?? NaN);
  t.after(async () => {
    for (const name of new Set(lines().map(line => line.split(' ')[0]))) fs.writeFileSync(`${log}.${name}.go`, '');
    for (const { child } of started) {
      if (child.exitCode === null) killAsHost(child);
      // Whatever a broken program leaves behind may hold these open, and the test run with them.
      child.stdout.destroy();
      child.stderr.destroy();
    }
    await pause(200);
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  });
  return {
    dir, tickets, lines, startOf,
    job: name => `node "${script}" "${log}" ${name}`,
    go: name => fs.writeFileSync(`${log}.${name}.go`, ''),
    isOn: name => !Number.isNaN(startOf(name)),
    beatOf: name => fs.statSync(`${log}.${name}.beat`).mtimeMs,
    // The tickets, the oldest first: by their number, and in the same millisecond by the process's.
    names: () => (fs.existsSync(tickets) ? fs.readdirSync(tickets).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []),
    write: (name, ...text) => fs.writeFileSync(path.join(dir, name), `${text.join('\n')}\n`),
    async until(what, isSo) {
      const end = Date.now() + 25_000;
      while (!isSo()) {
        assert.ok(Date.now() < end, `not within 25 s: ${what}\n${[...lines(), ...started.map(run => run.said)].join('\n')}`);
        await pause(50);
      }
    },
    // The program with `command`, typed in `shell`, with something behind it, so that the shell stays its parent.
    start(command, { shell = bash, options = '', env = {} } = {}) {
      const { DFORGE_HEAVY_RUN: _, ...mine } = process.env;
      const line = `node ${shell.quote(PROGRAM)} ${options} ${shell.quote(command)}; exit ${shell.isPosix ? '$?' : '$LASTEXITCODE'}`;
      const child = spawn(shell.start[0], shell.start.slice(1), { cwd: dir, detached: !WINDOWS, env: { ...mine, HEAVY_LINE: line, HEAVY_TEST: 'from outside', DFORGE_HEAVY_DIR: tickets, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      const run = { child, out: '', said: '', isWaiting: () => /waits for/.test(run.said) };
      child.stdout.on('data', chunk => { run.out += chunk; });
      child.stderr.on('data', chunk => { run.said += chunk; });
      run.ended = new Promise(done => child.on('close', done));
      started.push(run);
      return run;
    },
  };
}

describe('heavy runs', { concurrency: 4 }, () => {
  test('one runs at a time, in the order they came, three at once among them', LONG, async t => {
    const m = machine(t);
    m.start(m.job('first'));
    await m.until('the first runs', () => m.isOn('first'));
    const names = ['a', 'b', 'c'];
    const runs = names.map(name => m.start(m.job(name)));
    await m.until('three wait', () => runs.every(run => run.isWaiting()));
    const order = m.names().slice(1).map(name => JSON.parse(fs.readFileSync(path.join(m.tickets, name), 'utf8')).command.at(-1));
    assert.deepEqual([...order].sort(), names);
    const last = m.start(m.job('last'));
    await m.until('the last waits', () => last.isWaiting());
    for (const name of ['first', ...order, 'last']) {
      await m.until(`${name} runs`, () => m.isOn(name));
      m.go(name);
    }
    assert.equal(await last.ended, 0, last.said);
    assert.deepEqual(m.lines().map(line => line.replace(/ \d+$/, '')), ['first', ...order, 'last'].flatMap(name => [`${name} starts`, `${name} ends`]));
    assert.deepEqual(m.names(), []);
  });

  for (const shell of all) {
    test(`the shell it was typed in runs it, and text, output and exit code pass unchanged: ${shell.name}`, LONG, async t => {
      if (!isHere(shell)) return t.skip(`no ${shell.name} here`);
      const m = machine(t);
      const node = 'node -e "console.log(process.argv[1].length, process.env.HEAVY_TEST)" "a  b"';
      // SHELL names bash for all of them: a host that was started from Git Bash hands it on to its PowerShell.
      const run = m.start(shell.isPosix
        ? `echo "$0"; ${node} && printf '%s\\n' "it is $HEAVY_TEST" 'C:\\\\x\\y "q" *' 'C:\\' | tr a-z A-Z; (exit 7)`
        : `$PSVersionTable.PSEdition; ${node}; "it is $env:HEAVY_TEST", 'C:\\\\x\\y "q" *', "C:\\" | ForEach-Object { $_.ToUpper() }; cmd /c exit 7`, { shell, env: { SHELL: bash.start[0] } });
      assert.equal(await run.ended, 7, run.said);
      const [says, ...lines] = run.out.split(/\r?\n/);
      assert.ok(shell.says.includes(path.basename(says, '.exe')), says);
      assert.deepEqual(lines, ['4 from outside', 'IT IS FROM OUTSIDE', 'C:\\\\X\\Y "Q" *', 'C:\\', '']);
      assert.match(run.said, /^heavy: starts\r?\n$/);
    });
  }

  test('the output comes as it is made, not at the end', LONG, async t => {
    const m = machine(t);
    const run = m.start(`echo one && ${m.job('a')} && echo two`);
    await m.until('the first line is out', () => run.out === 'one\n');
    m.go('a');
    assert.equal(await run.ended, 0, run.said);
    assert.equal(run.out, 'one\ntwo\n');
  });

  test('one that its host kills gives its turn away within seconds, and its command is gone', LONG, async t => {
    const m = machine(t);
    const held = m.start(`${m.job('held')} && echo ok`);
    await m.until('it runs', () => m.isOn('held'));
    const next = m.start(m.job('next'));
    await m.until('the next waits', () => next.isWaiting());
    killAsHost(held.child);
    await m.until('the next runs', () => m.isOn('next'));
    await pause(300);
    assert.ok(m.beatOf('held') < m.startOf('next'));
    assert.equal(held.out, '');
    m.go('next');
    assert.equal(await next.ended, 0, next.said);
    assert.deepEqual(m.names(), []);
  });

  test('a signal, or the end of the shell that started it, ends the command first and then gives the turn away', LONG, async t => {
    const m = machine(t);
    const shell = WINDOWS ? all[2] : bash;
    const orphan = m.start(m.job('orphan'), { shell });
    await m.until('it runs', () => m.isOn('orphan'));
    const next = m.start(m.job('next'), { shell });
    await m.until('the next waits', () => next.isWaiting());
    orphan.child.kill('SIGKILL');
    await m.until('the next runs', () => m.isOn('next'));
    await pause(300);
    assert.ok(m.beatOf('orphan') < m.startOf('next'));
    if (WINDOWS) return;
    const third = m.start(m.job('third'));
    await m.until('the third waits', () => third.isWaiting());
    process.kill(Number(/-(\d+)\.json$/.exec(m.names()[0])[1]), 'SIGTERM');
    await m.until('the third runs', () => m.isOn('third'));
    assert.equal(await next.ended, 143, next.said);
    await pause(300);
    assert.ok(m.beatOf('next') < m.startOf('third'));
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
    // The first process is gone; the second went long ago, and its number is another program's now: this one's.
    write('1-2147483647.json', 0);
    write(`2-${process.pid}.json`, 2);
    const free = m.start('echo ran');
    assert.equal(await free.ended, 0, free.said);
    assert.equal(free.isWaiting(), false);
    assert.deepEqual(m.names(), []);
    // Number 0: a live one that still picks its number may turn out to be the older. The limit does not run meanwhile.
    const held = write(`0-${process.pid}.json`, 0);
    const waits = m.start('echo ran', { options: '--limit 0.06' });
    await m.until('it says for whom', () => /waits for the run in D:\/plant-tycoon, since 14:02\r?\n/.test(waits.said));
    await pause(4500);
    assert.equal(waits.out, '');
    fs.rmSync(held);
    assert.equal(await waits.ended, 0, waits.said);
    assert.equal(waits.out, 'ran\n');
    assert.equal(waits.said.match(/waits for/g).length, 1);
  });

  test('a run touches its ticket, or it would lose its turn after a minute', LONG, async t => {
    const m = machine(t);
    const run = m.start(m.job('a'));
    await m.until('it runs', () => m.isOn('a'));
    const ticket = path.join(m.tickets, m.names()[0]);
    const before = Date.now() - 50_000;
    fs.utimesSync(ticket, new Date(before), new Date(before));
    await m.until('it is touched', () => fs.statSync(ticket).mtimeMs > before + 40_000);
    m.go('a');
    assert.equal(await run.ended, 0, run.said);
  });

  test('one that waited too long runs beside the other and says so', LONG, async t => {
    const m = machine(t);
    fs.mkdirSync(m.tickets);
    const held = path.join(m.tickets, `1-${process.pid}.json`);
    fs.writeFileSync(held, '');
    const run = m.start('echo ran', { env: { DFORGE_HEAVY_WAIT: '0.02' } });
    assert.equal(await run.ended, 0, run.said);
    assert.match(run.said, /heavy: waited 0\.02 minutes and runs beside another run: a check that fails now is run once more, alone\r?\nheavy: starts\r?\n/);
    assert.deepEqual(m.names(), [path.basename(held)]);
  });

  test('its limit ends the command with all it started, and is told apart from a failure', LONG, async t => {
    const m = machine(t);
    // As an `npm run e2e` does it: a script starts a server and a program, which starts a browser in a group of its own, and one more script. The first one heeds no signal, so where one is sent it goes on to its last step. On Windows, where a look at all processes takes its time, some are born during each look; they hold the error output, so the run does not close while one is left. Whatever becomes of the test, no more than 40 are born, each gone after nine seconds, and the runner goes by itself: on 2026-12-23 two runners without such an end took the machine down.
    m.write('npm.sh', "trap '' TERM", `${m.job('server')} &`, 'node runner.mjs', m.job('later'));
    m.write('runner.mjs', "import { spawn } from 'node:child_process';", `spawn(process.execPath, ${JSON.stringify(m.job('browser').replaceAll('"', '').split(' ').slice(1))}, { detached: true, stdio: 'ignore' });`, `spawn(${JSON.stringify(bash.start[0])}, ['inner.sh'], { stdio: 'inherit' });`, "setTimeout(() => process.exit(), 30_000);", "for (let n = 1; process.platform === 'win32' && n <= 40; n += 1) setTimeout(() => spawn('ping', ['-n', '10', '127.0.0.1'], { detached: true, stdio: ['ignore', 'ignore', 'inherit'] }), n * 300);");
    m.write('inner.sh', m.job('inner'), m.job('inner'));
    const run = m.start('sh npm.sh && echo ok', { options: '--limit 0.12' });
    assert.equal(await run.ended, 124, run.said);
    const ended = Date.now();
    assert.equal(run.out, '');
    assert.match(run.said, /heavy: its 0\.12 minutes are over/);
    await pause(500);
    for (const name of ['server', 'browser', 'inner', ...(m.isOn('later') ? ['later'] : [])]) assert.ok(m.beatOf(name) < ended, name);
    assert.deepEqual(m.lines().filter(line => line.endsWith('ends')), []);
  });

  test('a command that a signal ended is not read as a success', LONG, async t => {
    assert.equal(await machine(t).start('kill -TERM $$').ended, 143);
  });

  test('what the command leaves running lives on when it ends by itself', LONG, async t => {
    const m = machine(t);
    // A hundred looks at most: a server that never begins fails the test below, and leaves no loop behind.
    const run = m.start(`${m.job('server')} > server.txt 2>&1 & n=0; until [ -s log.txt ] || [ $((n+=1)) -gt 100 ]; do sleep 0.1; done`);
    assert.equal(await run.ended, 0, run.said);
    const later = Date.now() + 1000;
    await m.until('the server beats on', () => m.beatOf('server') > later);
  });

  test('without its folder the command runs at once, and one line says so', LONG, async t => {
    const m = machine(t);
    const run = m.start('echo ran && (exit 3)', { env: { DFORGE_HEAVY_DIR: path.join(m.dir, 'job.mjs', 'tickets') } });
    assert.equal(await run.ended, 3, run.said);
    assert.equal(run.out, 'ran\n');
    assert.match(run.said, /^heavy: no turn, so it runs at once: .+\r?\nheavy: starts\r?\n$/);
  });

  test('a heavy command inside a heavy command does not wait for itself', LONG, async t => {
    const m = machine(t);
    m.go('inner');
    const run = m.start(`node ${bash.quote(PROGRAM)} ${bash.quote(m.job('inner'))}`);
    assert.equal(await run.ended, 0, run.said);
    assert.equal(run.isWaiting(), false);
    assert.equal(m.lines().at(-1), 'inner ends');
  });

  test('it writes in ~/.darkraise/dforge/heavy and nowhere else', LONG, async t => {
    const m = machine(t);
    const home = path.join(m.dir, 'home');
    fs.mkdirSync(home);
    const inside = () => fs.readdirSync(home, { recursive: true }).map(name => name.replaceAll('\\', '/')).sort();
    const run = m.start(m.job('a'), { env: { DFORGE_HEAVY_DIR: undefined, HOME: home, USERPROFILE: home } });
    await m.until('it runs', () => m.isOn('a'));
    const folders = ['.darkraise', '.darkraise/dforge', '.darkraise/dforge/heavy'];
    const [ticket, ...rest] = inside().filter(name => !folders.includes(name));
    assert.match(ticket, /^\.darkraise\/dforge\/heavy\/\d+-\d+\.json$/);
    assert.deepEqual(rest, []);
    // The command may hold a key, and a run that was killed leaves its ticket until the next one looks.
    if (!WINDOWS) assert.equal(fs.statSync(path.join(home, ticket)).mode & 0o777, 0o600);
    const { folder, command } = JSON.parse(fs.readFileSync(path.join(home, ticket), 'utf8'));
    assert.deepEqual([fs.realpathSync(folder), command], [fs.realpathSync(m.dir), m.job('a')]);
    m.go('a');
    assert.equal(await run.ended, 0, run.said);
    assert.deepEqual(inside(), folders);
  });

  test('it runs nothing when the command is not one string, or the limit is none', LONG, async t => {
    const m = machine(t);
    const { DFORGE_HEAVY_RUN: _, ...env } = process.env;
    for (const args of [[], [''], ['echo', 'ran'], ['--limit', '0', 'echo ran'], ['--limit', 'echo ran']]) {
      const out = spawnSync(process.execPath, [PROGRAM, ...args], { env: { ...env, DFORGE_HEAVY_DIR: m.tickets }, encoding: 'utf8', timeout: 30_000 });
      assert.deepEqual([out.status, out.stdout], [2, ''], args.join(' '));
      assert.match(out.stderr, /^heavy: usage: node heavy\.mjs/);
      assert.deepEqual(m.names(), []);
    }
  });
});
