import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const plugin = path.join(repo, 'plugins', 'dforge');
const builder = path.join(repo, 'scripts', 'build-antigravity.mjs');

function scratch(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of ['CLAUDE_CONFIG_DIR', 'NODE_TEST_CONTEXT']) delete env[key];
  return env;
}

let sharedBuild;
function builtPackage() {
  if (sharedBuild) return sharedBuild;
  const out = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-acc-build-')));
  process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [builder, '--out', out], { cwd: repo, env: cleanEnv(), encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  sharedBuild = { out, pkg: path.join(out, 'dforge'), result };
  return sharedBuild;
}

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r/g, '');
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(match, `${file}: no frontmatter`);
  return match[1];
}

function walk(dir, visit, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    visit(r, entry);
    if (entry.isDirectory()) walk(path.join(dir, entry.name), visit, r);
  }
}

test('A1: the built package matches the Claude plugin version, hooks, agents and skills', () => {
  const { pkg, result } = builtPackage();
  assert.equal(result.status, 0, result.stderr + result.stdout);

  const manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'plugin.json'), 'utf8'));
  const source = JSON.parse(fs.readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(manifest.version, source.version);

  const hooks = JSON.parse(fs.readFileSync(path.join(pkg, 'hooks.json'), 'utf8'));
  const commands = [];
  const collect = (node) => {
    if (Array.isArray(node)) node.forEach(collect);
    else if (node && typeof node === 'object') {
      if (typeof node.command === 'string') commands.push(node.command);
      Object.values(node).forEach(collect);
    }
  };
  collect(hooks);
  assert.ok(commands.length >= 1, 'hooks.json names no command');
  for (const command of commands) {
    const paths = command.split(/\s+/).filter(token => token.startsWith('./') || token.startsWith('${') || token.includes('/'));
    assert.ok(paths.length >= 1, `no path in hook command: ${command}`);
    for (const token of paths) {
      const rel = token.replace(/^\$\{?[A-Z_]+\}?\//, '').replace(/^\.\//, '');
      assert.ok(fs.existsSync(path.join(pkg, rel)), `hook command path ${token} is not in the package`);
    }
  }

  const agents = fs.readdirSync(path.join(pkg, 'agents')).filter(name => name.endsWith('.md'));
  assert.ok(agents.length >= 1);
  for (const name of agents) {
    const fm = frontmatter(path.join(pkg, 'agents', name));
    assert.match(fm, /^tools:[ \t]*\n(?:[ \t]*- \S.*\n?)+/m, `${name}: tools is not a YAML list`);
    assert.match(fm, /^model:[ \t]*(inherit|pro|flash|flash_lite)[ \t]*$/m, `${name}: model`);
  }

  const expected = fs.readdirSync(path.join(plugin, 'skills'), { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'codex-auto-run' && d.name !== 'codex-cockpit')
    .map(d => d.name).sort();
  assert.ok(expected.length > 10);
  assert.deepEqual(fs.readdirSync(path.join(pkg, 'skills')).sort(), expected);
});

test('A2: the built package holds nothing Claude- or Codex-specific', () => {
  const { pkg, result } = builtPackage();
  assert.equal(result.status, 0, result.stderr + result.stdout);

  const forbiddenDirs = new Set(['.claude-plugin', '.codex-plugin', 'hooks', 'commands', 'tests', 'types', 'cockpit']);
  const claudeAgents = fs.readdirSync(path.join(plugin, 'agents')).filter(name => name.endsWith('.md'));
  assert.ok(claudeAgents.length >= 1);
  const claudeCommands = fs.readdirSync(path.join(plugin, 'commands'));
  const found = [];
  walk(pkg, (rel, entry) => {
    const base = path.basename(rel);
    if (entry.isDirectory() && forbiddenDirs.has(base)) found.push(rel);
    if (!entry.isDirectory() && (claudeAgents.includes(base) && rel.startsWith('agents/'))) found.push(rel);
    if (!entry.isDirectory() && (claudeCommands.includes(base) && rel.startsWith('commands/'))) found.push(rel);
    if (/^cockpit(\.|$)/.test(base)) found.push(rel);
  });
  assert.deepEqual(found, []);
  assert.equal(fs.existsSync(path.join(pkg, 'agents', 'judge-fable.md')), false);
  assert.equal(fs.existsSync(path.join(pkg, 'hooks')), false);
});

function stubAgy(dir, { version, validateStatus }) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(dir, 'agy.log');
  fs.writeFileSync(path.join(bin, 'agy'), `#!/bin/sh
echo "$*" >> "${log}"
if [ "$1" = "--version" ]; then echo ${version}; exit 0; fi
if [ "$1" = "plugin" ] && [ "$2" = "validate" ]; then echo "stub validate"; exit ${validateStatus}; fi
exit 0
`, { mode: 0o755 });
  return { bin, log };
}

function runBuildTest(dir, pathValue) {
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  return spawnSync(process.execPath, ['--test', '--test-reporter=spec', path.join(repo, 'tests', 'dforge', 'antigravity-build.test.mjs')],
    { cwd: repo, env: cleanEnv({ HOME: home, PATH: pathValue }), encoding: 'utf8', timeout: 200000, stdio: ['ignore', 'pipe', 'pipe'] });
}

test('A3: antigravity-build.test.mjs validates strictly with agy 1.5.29+ and skips without agy', (t) => {
  const dir = scratch(t, 'agy-acc-a3-');

  const withAgy = stubAgy(path.join(dir, 'with'), { version: '1.5.29', validateStatus: 0 });
  const ok = runBuildTest(path.join(dir, 'with'), `${withAgy.bin}${path.delimiter}${process.env.PATH}`);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const calls = fs.readFileSync(withAgy.log, 'utf8').split('\n');
  assert.ok(calls.some(line => /^plugin validate .*--strict|^plugin validate --strict/.test(line)), `no strict validate call: ${calls.join('|')}`);

  const failing = stubAgy(path.join(dir, 'fail'), { version: '1.5.29', validateStatus: 1 });
  const bad = runBuildTest(path.join(dir, 'fail'), `${failing.bin}${path.delimiter}${process.env.PATH}`);
  assert.notEqual(bad.status, 0, 'a failing agy validation must fail the suite');

  const old = stubAgy(path.join(dir, 'old'), { version: '1.5.28', validateStatus: 1 });
  const skippedOld = runBuildTest(path.join(dir, 'old'), `${old.bin}${path.delimiter}${process.env.PATH}`);
  assert.equal(skippedOld.status, 0, skippedOld.stdout + skippedOld.stderr);

  const noAgyBin = path.join(dir, 'none', 'bin');
  fs.mkdirSync(noAgyBin, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(noAgyBin, 'node'));
  for (const tool of ['git', 'sh', 'bash']) {
    const found = spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
    if (found) fs.symlinkSync(found, path.join(noAgyBin, tool));
  }
  const without = runBuildTest(path.join(dir, 'none'), noAgyBin);
  assert.equal(without.status, 0, without.stdout + without.stderr);
  assert.match(without.stdout + without.stderr, /skip/i);
  assert.match(without.stdout + without.stderr, /A1/);
  assert.doesNotMatch(without.stdout + without.stderr, /✖ A1|not ok .*A1/);

  const real = spawnSync('agy', ['--version'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] });
  const version = String(real.stdout).match(/(\d+)\.(\d+)\.(\d+)/);
  if (real.status === 0 && version) {
    const [major, minor, patch] = version.slice(1).map(Number);
    if (major > 1 || (major === 1 && (minor > 5 || (minor === 5 && patch >= 29)))) {
      const { pkg, result } = builtPackage();
      assert.equal(result.status, 0, result.stderr + result.stdout);
      const home = path.join(dir, 'realhome');
      fs.mkdirSync(home);
      const valid = spawnSync('agy', ['plugin', 'validate', '--strict', pkg], { env: cleanEnv({ HOME: home }), encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
      assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    }
  }
});
