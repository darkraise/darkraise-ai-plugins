import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as plan from '../../../plugins/dforge/scripts/lib/core/plan.mjs';
import { resetForTest } from '../../../plugins/dforge/scripts/lib/core/reset.mjs';
import * as stores from '../../../plugins/dforge/scripts/lib/core/stores.mjs';

const entry = fileURLToPath(new URL('../../../plugins/dforge/scripts/lib/core/entry.mjs', import.meta.url));
const modules = fileURLToPath(new URL('fixtures/modules', import.meta.url));
const slash = (p) => p.replace(/\\/g, '/');

// Three repositories: local stores, a feature workspace (a linked worktree)
// and one whose home config maps it to darkmem with documents applied there.
const root = slash(realpathSync.native(mkdtempSync(join(tmpdir(), 'stores-'))));
after(() => rmSync(root, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'ignore' });
for (const name of ['local', 'primary', 'darkmem']) {
  git('init', '-q', '-b', 'main', `${root}/${name}`);
  git('-C', `${root}/${name}`, 'commit', '-q', '--allow-empty', '-m', 'init');
}
git('-C', `${root}/primary`, 'worktree', 'add', '-q', '-b', 'feat', `${root}/feature`);
mkdirSync(`${root}/home`);
mkdirSync(`${root}/dmhome/.dforge`, { recursive: true });
const repo = join(`${root}/darkmem`);
writeFileSync(`${root}/dmhome/.dforge/config.json`, JSON.stringify({
  darkmemEnabled: true, darkmem: { url: 'http://127.0.0.1:9', repos: { [repo]: { project: 'proj', documentStore: 'darkmem' } } },
}));
writeFileSync(`${root}/dmhome/.dforge/stores.json`, JSON.stringify({
  [repo]: { documents: 'darkmem', project: 'proj', mirror: join(`${root}/dmhome/.dforge/mirror/proj`) },
}));

function resolve(dir, home, options) {
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    resetForTest();
    const roots = stores.dforgeStoresInit(dir, options);
    return { docsRoot: roots.docsRoot, ledgerRoot: roots.ledgerRoot, docsStore: roots.docsStore, progressStore: roots.progressStore };
  } finally {
    process.env.HOME = saved;
  }
}

test('re-export', () => {
  assert.equal(plan.dforgeStoresInit, stores.dforgeStoresInit);
  assert.equal(plan.ExitError, stores.ExitError);
});

// Each expectation is what `bash scripts/dforge-path docs|ledger|store`
// printed on the same fixture at 1b799959.
test('resolves fixtures', () => {
  assert.deepEqual(resolve(`${root}/local`, `${root}/home`, { native: true }), {
    docsRoot: `${root}/local/docs/dforge`, ledgerRoot: `${root}/local/.dforge/sdd`, docsStore: 'local', progressStore: 'local',
  });
  assert.deepEqual(resolve(`${root}/feature`, `${root}/home`, { native: true }), {
    docsRoot: `${root}/feature/docs/dforge`, ledgerRoot: `${root}/feature/.dforge/sdd`, docsStore: 'local', progressStore: 'local',
  });
  assert.deepEqual(resolve(`${root}/darkmem`, `${root}/dmhome`, { native: true }), {
    docsRoot: `${root}/dmhome/.dforge/mirror/proj/dforge`, ledgerRoot: `${root}/darkmem/.dforge/sdd`, docsStore: 'darkmem', progressStore: 'local',
  });
});

test('native mode starts only git', () => {
  const log = `${root}/spawns.jsonl`;
  const env = { ...process.env, HOME: `${root}/dmhome`, DFORGE_CORE_DIR_FOR_TEST: modules, DFORGE_SPAWN_LOG_FOR_TEST: log };
  const result = spawnSync(process.execPath, [entry, 'hook', 'stores', `${root}/darkmem`], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.stderr, '');
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).docsRoot, `${root}/dmhome/.dforge/mirror/proj/dforge`);
  const records = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.ok(records.length >= 1);
  assert.deepEqual(records.filter((r) => r.file === undefined || basename(r.file).replace(/\.exe$/i, '') !== 'git'), []);
});

test('the CLI form resolves a /c/… path', { skip: process.platform !== 'win32' }, () => {
  const posix = `${root}/local`.replace(/^([A-Za-z]):/, (m, drive) => `/${drive.toLowerCase()}`);
  assert.equal(resolve(posix, `${root}/home`).docsRoot, `${root}/local/docs/dforge`);
});
