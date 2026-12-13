import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const builder = path.join(repo, 'scripts', 'build-antigravity.mjs');
const plugin = path.join(repo, 'plugins', 'dforge');

function scratch(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function build(args, cwd = repo) {
  return spawnSync(process.execPath, [builder, ...args], { cwd, encoding: 'utf8', timeout: 300000 });
}

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r/g, '');
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(match, `${file}: no frontmatter`);
  return match[1];
}

let built;
function builtPackage(t) {
  if (built) return built;
  const out = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-build-')));
  process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));
  const r = build(['--out', out, '--check']);
  built = { out, pkg: path.join(out, 'dforge'), result: r };
  return built;
}

function agyVersion() {
  const r = spawnSync('agy', ['--version'], { encoding: 'utf8', timeout: 5000 });
  if (r.status !== 0) return null;
  const m = String(r.stdout).match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}

const atLeast = (v, min) => {
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
  return true;
};

test('A1 package shape', t => {
  const { pkg, result } = builtPackage(t);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'plugin.json'), 'utf8'));
  const source = JSON.parse(fs.readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(manifest.version, source.version);
  assert.equal(manifest.name, 'dforge');

  const hooks = JSON.parse(fs.readFileSync(path.join(pkg, 'hooks.json'), 'utf8'));
  const command = hooks.dforge.SessionStart[0].command;
  assert.equal(command, 'bash ./scripts/antigravity-session-start');
  assert.ok(fs.statSync(path.join(pkg, 'scripts', 'antigravity-session-start')).isFile());

  assert.deepEqual(fs.readdirSync(path.join(pkg, 'agents')).sort(),
    ['dforge-acceptance-qa.md', 'dforge-judge-inherit.md', 'dforge-judge.md']);
  for (const name of fs.readdirSync(path.join(pkg, 'agents'))) {
    const fm = frontmatter(path.join(pkg, 'agents', name));
    assert.match(fm, /^tools:[ \t]*\n(?:[ \t]+- \S.*\n?)+/m, `${name}: tools is not a YAML list`);
    assert.match(fm, /^model:[ \t]*(inherit|pro|flash|flash_lite)[ \t]*$/m, `${name}: model`);
  }

  const expected = fs.readdirSync(path.join(plugin, 'skills'), { withFileTypes: true })
    .filter(d => d.isDirectory() && !['codex-auto-run', 'codex-cockpit'].includes(d.name))
    .map(d => d.name).sort();
  assert.ok(expected.length > 10);
  assert.deepEqual(fs.readdirSync(path.join(pkg, 'skills')).sort(), expected);
});

test('A2 nothing Claude- or Codex-specific', t => {
  const { pkg, result } = builtPackage(t);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  for (const rel of ['.claude-plugin', '.codex-plugin', 'hooks', 'commands', 'tests', 'types', path.join('hooks', 'cockpit')]) {
    assert.equal(fs.existsSync(path.join(pkg, rel)), false, `${rel} is in the package`);
  }
  const agents = fs.readdirSync(path.join(pkg, 'agents'));
  assert.deepEqual(agents.filter(n => /^(impl|judge)-.*\.md$/.test(n)), []);
});

test('A3 strict validation', t => {
  const { pkg, result } = builtPackage(t);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const v = agyVersion();
  if (!v || !atLeast(v, [1, 5, 29])) {
    t.skip('agy validate skipped: agy 1.5.29 or later is not on PATH');
    return;
  }
  const r = spawnSync('agy', ['plugin', 'validate', '--strict', pkg], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

const breakers = [
  ['plugin-json', 'plugin.json', pkg => {
    const file = path.join(pkg, 'plugin.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete json.version;
    fs.writeFileSync(file, JSON.stringify(json));
  }],
  ['hooks-json', 'hooks.json', pkg => fs.writeFileSync(path.join(pkg, 'hooks.json'), '{not json')],
  ['hook-path', 'scripts/antigravity-session-start', pkg => fs.rmSync(path.join(pkg, 'scripts', 'antigravity-session-start'))],
  ['hook-path', '../scripts/antigravity-session-start', pkg => {
    const file = path.join(pkg, 'hooks.json');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('./scripts/', '../scripts/'));
  }],
  ['tools-list', 'agents/dforge-judge.md', pkg => {
    const file = path.join(pkg, 'agents', 'dforge-judge.md');
    const text = fs.readFileSync(file, 'utf8').replace(/^tools:\n(?:[ \t]+- .*\n)+/m, 'tools: view_file, grep_search\n');
    fs.writeFileSync(file, text);
  }],
  ['model', 'agents/dforge-judge.md', pkg => {
    const file = path.join(pkg, 'agents', 'dforge-judge.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^model: .*$/m, 'model: gemini-4-hydrogen'));
  }],
  ['skill-frontmatter', 'skills/handoff/SKILL.md', pkg => {
    const file = path.join(pkg, 'skills', 'handoff', 'SKILL.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^description:.*\n/m, ''));
  }],
  ['excluded', 'commands', pkg => fs.mkdirSync(path.join(pkg, 'commands'))],
];

test('--check reports each broken rule', async t => {
  const { pkg, result } = builtPackage(t);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const { checkPackage } = await import(pathToFileURL(builder).href);
  assert.deepEqual(checkPackage(pkg), []);
  for (const [rule, rel, breakIt] of breakers) {
    const copy = path.join(scratch(t, `agy-check-${rule}-`), 'dforge');
    fs.cpSync(pkg, copy, { recursive: true });
    breakIt(copy);
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import { runCheck } from ${JSON.stringify(pathToFileURL(builder).href)}; process.exitCode = runCheck(process.argv[1], { agy: false });`,
      copy], { encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 1, `${rule}: ${r.stdout}${r.stderr}`);
    const lines = (r.stdout + r.stderr).split(/\r?\n/);
    assert.ok(lines.includes(`build-antigravity: ${rule}: ${rel}`), `${rule}: ${r.stdout}${r.stderr}`);
  }
});

test('--source builds a ref', t => {
  const { pkg } = builtPackage(t);
  const worktrees = () => spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }).stdout;
  const before = worktrees();
  const out = scratch(t, 'agy-source-');
  const r = build(['--source', 'HEAD', '--out', out]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(worktrees(), before);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(out, 'dforge', 'plugin.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(pkg, 'plugin.json'), 'utf8')));
});

test('usage errors exit 2', () => {
  const r = build(['--bogus']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: build-antigravity/);
});
