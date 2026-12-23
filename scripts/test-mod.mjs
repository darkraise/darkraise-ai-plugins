// Runs one shard of a mod's tests, as each of CI's jobs for dforge's mod does:
//   node scripts/test-mod.mjs <plugin folder> --shard <k>/<n> [--limit <seconds>]
// `claude plugin test` takes a whole folder, so it gets a copy of the plugin
// without the test files of the other shards. A file weighs as much as it has
// tests, since most of a test's time goes to the host, which reads the whole
// mod anew for each; so no table names the files, and a new one finds its
// shard by itself.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { selectShard } from './test-shards.mjs';

function fail(words, code = 1) {
  console.error(words);
  process.exit(code);
}
// 360 s is the limit of CI's step too, whose `timeout` comes first there.
const { values: { shard, limit }, positionals: [folder, ...more] } = parseArgs({ allowPositionals: true, options: { shard: { type: 'string' }, limit: { type: 'string', default: '360' } } });
if (folder === undefined || more.length > 0 || shard === undefined || !(Number(limit) > 0)) fail('usage: node scripts/test-mod.mjs <plugin folder> --shard <k>/<n> [--limit <seconds>]', 2);

const plugin = resolve(folder);
// What the kit takes for a test file.
const isTest = file => /\.test\.tsx?$/.test(file);
const slashed = path => path.replaceAll('\\', '/');
const files = readdirSync(plugin, { recursive: true }).filter(isTest).map(slashed).sort();
// The tests that a file has at least: one in a loop counts once, and the kit fails a file that has none.
const tests = Object.fromEntries(files.map(file => [file, readFileSync(join(plugin, file), 'utf8').match(/^[ \t]*test\(/gm)?.length ?? 1]));
if (files.length < Number(shard.split('/')[1])) fail(`test-mod: ${folder} has ${files.length} test files (*.test.ts, *.test.tsx), too few for shard ${shard}`);
let mine;
try { mine = selectShard(files.map(file => ['claude', [file]]), shard, tests).map(([, [file]]) => file); } catch (error) { fail(`test-mod: ${error.message}`); }
const counted = mine.reduce((sum, file) => sum + tests[file], 0);

const onWindows = process.platform === 'win32';
let child;
// Ends the kit with the children it runs the files in: its tree on Windows, its process group elsewhere.
function end(signal) {
  if (!onWindows) { try { process.kill(-child.pid, signal); } catch {} }
  // Once it has ended, Windows may have given its number to another program.
  else if (child.exitCode === null) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { timeout: 10_000, stdio: 'ignore', windowsHide: true });
}
let cut;
function cutOff(by, code) {
  if (cut !== undefined) return;
  cut = code;
  console.error(`test-mod: cut off by ${by}`);
  end('SIGTERM');
  // Within the ten seconds after which CI's `timeout` kills this program outright.
  setTimeout(end, 5000, 'SIGKILL').unref();
}
// Before the copy is made: a signal that comes meanwhile waits until the kit has started.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => cutOff(signal, 128 + constants.signals[signal]));

const dir = mkdtempSync(join(tmpdir(), 'test-mod-'));
// Unless this program is killed outright, the kit ends with it, and then the copy goes.
process.on('exit', () => {
  if (child?.exitCode === null && child.signalCode === null) end('SIGKILL');
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const copy = join(dir, basename(plugin));
cpSync(plugin, copy, { recursive: true, filter: path => !isTest(path) || mine.includes(slashed(relative(plugin, path))) });

console.log(`Shard ${shard} of ${folder}: ${mine.map(file => `${file} (${tests[file]})`).join(', ')}`);
const { CLAUDE } = process.env;
const stdio = ['ignore', 'pipe', 'inherit'];
// On Windows npm's claude is a .cmd, which starts only through a shell.
child = onWindows
  ? spawn(`${CLAUDE ? `"${CLAUDE}"` : 'claude'} plugin test "${copy}"`, { shell: true, windowsHide: true, stdio })
  : spawn(CLAUDE || 'claude', ['plugin', 'test', copy], { detached: true, stdio });
setTimeout(cutOff, Number(limit) * 1000, `its limit of ${limit} s`, 124).unref();
let said = '';
child.stdout.on('data', chunk => { process.stdout.write(chunk); said += chunk; });
child.on('error', error => fail(`test-mod: ${error.message}`, 127));
child.on('exit', () => {
  // What the kit left behind would hold its output open.
  end('SIGKILL');
  setTimeout(() => child.stdout.destroy(), 5000).unref();
});
child.on('close', (code, signal) => {
  const [ran, among] = (/^Ran (\d+) tests? across (\d+) files?\b/m.exec(said) ?? [0, 0, 0]).slice(1).map(Number);
  const isShort = code === 0 && (ran < counted || among < mine.length);
  if (isShort) console.error(`test-mod: tests run: ${ran}, files: ${among}; shard ${shard} has at least ${counted} tests in ${mine.length} files`);
  process.exitCode = cut ?? (isShort ? 1 : code ?? 128 + constants.signals[signal]);
});
