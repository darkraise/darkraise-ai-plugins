import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP } from '../scripts/check-twins.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts/check-twins.mjs');

const SHELL = 'plugins/dforge/scripts/lib/session-live.sh';
const MODULE = 'plugins/dforge/scripts/lib/core/session.mjs';
const MISSING = `check-twins: ${SHELL} changed without ${MAP[SHELL].join(', ')}\n`;

function git(dir, ...args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function commit(dir, files, message) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

const twins = (from, to, dir) => spawnSync(process.execPath, [script, from, ...(to ? [to] : [])], { cwd: dir, encoding: 'utf8', timeout: 30000 });

// A repository holding every mapped path, committed on main.
function mapped() {
  const dir = mkdtempSync(join(tmpdir(), 'check-twins-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  const paths = new Set(Object.entries(MAP).flatMap(([shell, modules]) => [shell, ...modules]));
  const base = commit(dir, Object.fromEntries([...paths, 'README.md'].map(path => [path, `${path}\n`])), 'base');
  return { dir, base };
}

test('a recorded shell change needs its module, recording or exemption', () => {
  const { dir, base } = mapped();
  try {
    const plan = 'plugins/dforge/scripts/lib/plan.sh';
    const recorded = ['darwin', 'linux', 'win32'].map(os => `tests/dforge/core/fixtures/recorded/plan-register.${os}.json`);
    const run = (name, files, message) => {
      git(dir, 'switch', '-q', '-c', name, base);
      return twins(base, commit(dir, files, message), dir);
    };
    let r = run('plan-only', { [plan]: 'shell\n' }, 'plan only');
    assert.equal(r.status, 1, r.stderr);
    const named = r.stdout.replace(/\n$/, '').replace(`check-twins: ${plan} changed without `, '').split(', ');
    assert.ok(named.includes('plugins/dforge/scripts/lib/core/plan.mjs'), r.stdout);
    for (const path of recorded) assert.ok(named.includes(path), `${path}: ${r.stdout}`);
    r = run('plan-recorded', { [plan]: 'shell\n', [recorded[1]]: '{}\n' }, 'plan and its recording');
    assert.deepEqual([r.status, r.stdout], [0, ''], r.stderr);
    r = run('plan-exempt', { [plan]: 'shell\n' }, `plan\n\nTwin-exempt: ${plan} — 47721165896`);
    assert.deepEqual([r.status, r.stdout], [0, ''], r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a plugin with core tests and no recordings stops the check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'check-twins-bare-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'tests/dforge/core'), { recursive: true });
    writeFileSync(join(dir, 'scripts/check-twins.mjs'), readFileSync(script));
    const r = spawnSync(process.execPath, [join(dir, 'scripts/check-twins.mjs'), 'HEAD'], { cwd: dir, encoding: 'utf8', timeout: 30000 });
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, /check-twins: tests\/dforge\/core\/fixtures\/recorded is missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no row is keyed by the entry scripts', () => {
  for (const plugin of ['dforge', 'dagents']) {
    for (const name of ['auto-run', 'next-step']) assert.equal(MAP[`plugins/${plugin}/scripts/${name}`], undefined, `${plugin} ${name}`);
  }
});

test('ranges', () => {
  const { dir, base } = mapped();
  try {
    const branch = name => git(dir, 'switch', '-q', '-c', name, base);
    const expect = (from, to, status, stdout) => {
      const r = twins(from, to, dir);
      assert.equal(r.stdout, stdout, `${from}..${to}: ${r.stderr}`);
      assert.equal(r.status, status, `${from}..${to}: ${r.stdout}${r.stderr}`);
    };

    branch('shell-only');
    expect(base, commit(dir, { [SHELL]: 'shell\n' }, 'shell only'), 1, MISSING);

    branch('unrelated-module');
    expect(base, commit(dir, { [SHELL]: 'shell\n', 'plugins/dforge/scripts/lib/core/paths.mjs': 'paths\n' }, 'beside paths.mjs'), 1, MISSING);

    branch('other-plugin');
    expect(base, commit(dir, { [SHELL]: 'shell\n', 'plugins/dagents/scripts/lib/core/session.mjs': 'dagents\n' }, 'beside dagents'), 1, MISSING);

    branch('exempt-other');
    expect(base, commit(dir, { [SHELL]: 'shell\n' }, 'shell\n\nTwin-exempt: plugins/dforge/scripts/lib/plan.sh — a comment only'), 1, MISSING);

    branch('exempt-no-reason');
    expect(base, commit(dir, { [SHELL]: 'shell\n' }, `shell\n\nTwin-exempt: ${SHELL} —`), 1, MISSING);

    branch('exempt');
    expect(base, commit(dir, { [SHELL]: 'shell\n' }, `shell\n\nTwin-exempt: ${SHELL} — a comment only`), 0, '');

    branch('one-commit');
    expect(base, commit(dir, { [SHELL]: 'shell\n', [MODULE]: 'module\n' }, 'both'), 0, '');

    branch('two-commits');
    commit(dir, { [SHELL]: 'shell\n' }, 'shell');
    expect(base, commit(dir, { [MODULE]: 'module\n' }, 'module'), 0, '');

    branch('port');
    const port = commit(dir, { [MODULE]: 'module\n' }, 'module');
    branch('merged');
    commit(dir, { [SHELL]: 'shell\n' }, 'shell');
    git(dir, 'merge', '-q', '--no-edit', port);
    expect(base, git(dir, 'rev-parse', 'HEAD'), 0, '');

    branch('node-only');
    expect(base, commit(dir, { [MODULE]: 'module\n' }, 'node only'), 0, '');

    branch('behind');
    const behind = commit(dir, { 'README.md': 'docs\n' }, 'docs');
    branch('later-module');
    expect(commit(dir, { [MODULE]: 'module\n' }, 'base moves a module'), behind, 0, '');
    branch('later-exempt-shell');
    expect(commit(dir, { [SHELL]: 'shell\n' }, `base moves a shell file\n\nTwin-exempt: ${SHELL} — on the base`), behind, 0, '');

    expect(base, base, 0, '');

    branch('renamed');
    git(dir, 'mv', SHELL, 'plugins/dforge/scripts/lib/session-alive.sh');
    expect(base, commit(dir, {}, 'rename'), 1, MISSING);

    expect('deadbeef', base, 1, 'check-twins: cannot read FROM deadbeef\n');
    git(dir, 'switch', '-q', '--orphan', 'unrelated');
    const orphan = commit(dir, { 'other.txt': 'other\n' }, 'unrelated history');
    expect(orphan, base, 1, `check-twins: cannot read FROM ${orphan}\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const mirrored = /(?<![\w./-])(lib\/[A-Za-z0-9_.-]+\.sh|scripts\/[A-Za-z0-9_-]+)(?![\w/-])/g;

function headerNames(text) {
  const lines = text.split('\n');
  const end = lines.findIndex(line => !line.startsWith('//'));
  const header = [...lines.slice(0, end === -1 ? lines.length : end), ...lines.filter(line => line.startsWith('// ---- '))];
  return header.flatMap(line => [...line.matchAll(mirrored)].map(match => match[1]));
}

test('map matches headers', () => {
  const named = new Set();
  for (const plugin of ['dforge', 'dagents']) {
    const core = `plugins/${plugin}/scripts/lib/core`;
    for (const file of readdirSync(join(root, core)).filter(name => name.endsWith('.mjs'))) {
      for (const name of headerNames(readFileSync(join(root, core, file), 'utf8'))) {
        // The entry scripts only start node: they mirror nothing.
        if (['scripts/executors', 'scripts/auto-run', 'scripts/next-step', 'scripts/ui-lint', 'scripts/ui-proof'].includes(name)) continue;
        const path = `plugins/${plugin}/scripts/${name.replace(/^scripts\//, '')}`;
        named.add(path);
        assert.ok(MAP[path], `${core}/${file} names ${path}, which the map lacks`);
      }
    }
  }
  assert.ok(named.has('plugins/dforge/scripts/lib/session-live.sh'));
  assert.ok(named.has('plugins/dagents/scripts/lib/session-live.sh'));
  for (const [shell, modules] of Object.entries(MAP)) {
    assert.ok(modules.length > 0, shell);
    for (const path of [shell, ...modules]) assert.ok(existsSync(join(root, path)), `${path} does not exist`);
  }
});
