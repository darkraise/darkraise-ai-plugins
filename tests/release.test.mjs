import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../scripts/release.mjs');

function repo(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'a@b.c');
  git('config', 'user.name', 'a');
  mkdirSync(resolve(dir, '.claude-plugin'), { recursive: true });
  mkdirSync(resolve(dir, 'plugins/foo/.claude-plugin'), { recursive: true });
  mkdirSync(resolve(dir, 'scripts'), { recursive: true });
  cpSync(script, resolve(dir, 'scripts/release.mjs'));
  writeFileSync(resolve(dir, '.claude-plugin/marketplace.json'), JSON.stringify({ plugins: [{ name: 'foo' }] }));
  const commit = (file, subject) => {
    writeFileSync(resolve(dir, 'plugins/foo', file), subject);
    git('add', '-A');
    git('commit', '-q', '-m', subject);
    return git('rev-parse', 'HEAD');
  };
  const dryRun = () => execFileSync(process.execPath, ['scripts/release.mjs', '--dry-run'], { cwd: dir, encoding: 'utf8' });
  return { git, commit, dryRun, dir };
}

test('the first release of a plugin with no tag is its current version at HEAD, not its first commit', t => {
  const { git, commit, dryRun } = repo(t);
  commit('.claude-plugin/plugin.json', '{"version":"1.0.0"}');
  commit('lib.mjs', 'feat(foo): the rest');
  const head = git('rev-parse', '--short=7', 'HEAD');
  const out = dryRun();
  assert.match(out, new RegExp(`^tag foo-v1\\.0\\.0 at ${head}$`, 'm'));
  assert.doesNotMatch(out, /^release foo/m);
});

test('commits after that first tag make the next release, and none leaves nothing to do', t => {
  const { git, commit, dryRun } = repo(t);
  commit('.claude-plugin/plugin.json', '{"version":"1.0.0"}');
  commit('lib.mjs', 'feat(foo): the rest');
  git('tag', '-a', 'foo-v1.0.0', '-m', 'first');
  assert.match(dryRun(), /^Nothing to tag or release\.$/m);
  commit('more.mjs', 'fix(foo): one more');
  const out = dryRun();
  assert.match(out, /^release foo 1\.0\.0 -> 1\.0\.1$/m);
  assert.doesNotMatch(out, /the rest/);
});

test('--validated releases nothing once main has moved past the validated commit', t => {
  const { git, commit, dir } = repo(t);
  const old = commit('.claude-plugin/plugin.json', '{"version":"1.0.0"}');
  commit('lib.mjs', 'feat(foo): more');
  const head = git('rev-parse', 'HEAD');
  const out = execFileSync(process.execPath, ['scripts/release.mjs', '--validated', old], { cwd: dir, encoding: 'utf8' });
  assert.match(out, new RegExp(`^::warning::main moved past the validated commit ${old}; the next full run releases it\\.$`, 'm'));
  assert.equal(git('tag', '--list'), '');
  assert.equal(git('rev-parse', 'HEAD'), head);
  const same = execFileSync(process.execPath, ['scripts/release.mjs', '--validated', head, '--dry-run'], { cwd: dir, encoding: 'utf8' });
  assert.match(same, /^tag foo-v1\.0\.0 at /m);
});

test('release.yml is dispatched with the validated commit and has no workflow_run trigger', () => {
  const yml = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../.github/workflows/release.yml'), 'utf8');
  assert.doesNotMatch(yml, /workflow_run/);
  assert.match(yml, /^ {6}validated:$/m);
  assert.match(yml, /--validated/);
});

const publisher = resolve(dirname(fileURLToPath(import.meta.url)), '../scripts/publish-antigravity.mjs');
const builderScript = resolve(dirname(fileURLToPath(import.meta.url)), '../scripts/build-antigravity.mjs');

// A bare remote holding main and minimal dforge release tags, and a clone of it
// carrying the publisher and builder as untracked files, as the release job's
// checkout carries them.
function publishWorld(t, { tags = [['1.0.0', false], ['1.1.0', true]] } = {}) {
  const dir = realpathSync.native(mkdtempSync(resolve(tmpdir(), 'publish-agy-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = cwd => (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const src = resolve(dir, 'src');
  mkdirSync(src);
  const g = at(src);
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'a@b.c');
  g('config', 'user.name', 'a');
  writeFileSync(resolve(src, 'README.md'), 'main\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'main');
  const tagTree = (version, buildable, model = 'pro') => {
    g('checkout', '-q', '--orphan', `t-${version}`);
    g('rm', '-rfq', '--cached', '.');
    rmSync(resolve(src, 'README.md'), { force: true });
    const p = resolve(src, 'plugins/dforge');
    const put = (rel, text) => { mkdirSync(dirname(resolve(p, rel)), { recursive: true }); writeFileSync(resolve(p, rel), text); };
    put('.claude-plugin/plugin.json', JSON.stringify({ name: 'dforge', version, description: 'd', author: { name: 'Darkraise' } }));
    put('skills/x/SKILL.md', '---\nname: x\ndescription: Use when x\n---\nbody\n');
    put('README.md', 'readme\n');
    put('scripts/antigravity-session-start', '#!/usr/bin/env bash\necho {}\n');
    for (const d of ['reference', 'criteria', 'config', 'LICENSES']) put(`${d}/placeholder.md`, 'x\n');
    if (buildable) {
      put('antigravity/hooks.json', JSON.stringify({ dforge: { SessionStart: [{ type: 'command', command: 'bash ./scripts/antigravity-session-start', timeout: 10 }] } }));
      put('antigravity/agents/dforge-judge.md', `---\nname: dforge-judge\ndescription: judge\nmodel: ${model}\ntools:\n  - view_file\n---\nbody\n`);
    }
    g('add', '-A');
    g('commit', '-q', '-m', `dforge ${version}`);
    g('tag', '-a', `dforge-v${version}`, '-m', `- notes for ${version}`);
    rmSync(p, { recursive: true, force: true });
    g('checkout', '-q', '-f', 'main');
  };
  for (const [version, buildable, model] of tags) tagTree(version, buildable, model);
  const remote = resolve(dir, 'remote.git');
  execFileSync('git', ['clone', '-q', '--bare', src, remote]);
  const work = resolve(dir, 'work');
  execFileSync('git', ['clone', '-q', remote, work]);
  const w = at(work);
  w('config', 'user.email', 'bot@example.invalid');
  w('config', 'user.name', 'bot');
  mkdirSync(resolve(work, 'scripts'), { recursive: true });
  cpSync(publisher, resolve(work, 'scripts/publish-antigravity.mjs'));
  cpSync(builderScript, resolve(work, 'scripts/build-antigravity.mjs'));
  const ghLog = resolve(dir, 'gh.log');
  const ghStub = resolve(dir, 'gh-stub.mjs');
  writeFileSync(ghStub, `import { appendFileSync } from 'node:fs';\nconst args = process.argv.slice(2);\nappendFileSync(${JSON.stringify(ghLog)}, JSON.stringify(args) + '\\n');\nif (args[0] === 'release' && args[1] === 'view') process.stdout.write('existing notes');\n`);
  const r = at(remote);
  const refs = () => r('for-each-ref', '--format=%(refname) %(objectname)').split('\n').filter(Boolean).sort().join('\n');
  const refuse = pattern => {
    const hook = resolve(remote, 'hooks/pre-receive');
    writeFileSync(hook, `#!/bin/sh\nwhile read old new ref; do\n  case "$ref" in\n    ${pattern}) echo "refused $ref" >&2; exit 1 ;;\n  esac\ndone\nexit 0\n`, { mode: 0o755 });
  };
  const publish = (...args) => spawnSync(process.execPath, ['scripts/publish-antigravity.mjs', ...args], {
    cwd: work, encoding: 'utf8', timeout: 240000,
    env: { ...process.env, PUBLISH_ANTIGRAVITY_GH: JSON.stringify([process.execPath, ghStub]), GITHUB_REPOSITORY: 'owner/repo' },
  });
  const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  return { r, w, refs, refuse, publish, ghCalls, tagTree, g, remote };
}

test('publish-antigravity publishes the newest buildable tag', t => {
  const { r, w, publish, ghCalls } = publishWorld(t);
  const out = publish();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  const tagCommit = r('rev-parse', 'dforge-agy-v1.1.0^{commit}');
  assert.equal(r('rev-parse', 'refs/heads/antigravity'), tagCommit);
  assert.equal(r('rev-parse', `${tagCommit}^`), r('rev-parse', 'refs/heads/main'));
  const changed = r('diff', '--name-only', `${tagCommit}^`, tagCommit).split('\n');
  assert.ok(changed.length > 3);
  assert.deepEqual(changed.filter(p => !p.startsWith('antigravity/dforge/')), []);
  assert.ok(changed.includes('antigravity/dforge/plugin.json'));
  assert.equal(r('show', `${tagCommit}:antigravity/dforge/plugin.json`).includes('"version": "1.1.0"'), true);
  assert.equal(r('tag', '--list', 'dforge-agy-v1.0.0'), '');
  const edit = ghCalls().find(a => a[0] === 'release' && a[1] === 'edit');
  assert.ok(edit, JSON.stringify(ghCalls()));
  assert.equal(edit[2], 'dforge-v1.1.0');
  assert.equal(w('worktree', 'list', '--porcelain').split('\n').filter(l => l.startsWith('worktree ')).length, 1);
  const notes = edit[edit.indexOf('--notes') + 1];
  assert.equal(notes, 'existing notes\n\nAntigravity: https://github.com/owner/repo/tree/dforge-agy-v1.1.0/antigravity/dforge');
});

test('publish-antigravity rerun does nothing', t => {
  const { refs, publish } = publishWorld(t);
  assert.equal(publish().status, 0);
  const before = refs();
  const again = publish();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(refs(), before);
});

test('publish-antigravity branch move failure keeps the tag', t => {
  const { r, refuse, publish } = publishWorld(t);
  refuse('refs/heads/antigravity');
  const out = publish();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^::warning::/m);
  assert.notEqual(r('tag', '--list', 'dforge-agy-v1.1.0'), '');
  assert.throws(() => r('rev-parse', '--verify', '-q', 'refs/heads/antigravity'));
});

test('publish-antigravity rerun moves a branch the last run left behind', t => {
  const { r, refuse, publish, remote } = publishWorld(t);
  refuse('refs/heads/antigravity');
  assert.equal(publish().status, 0);
  rmSync(resolve(remote, 'hooks/pre-receive'));
  const out = publish();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.equal(r('rev-parse', 'refs/heads/antigravity'), r('rev-parse', 'dforge-agy-v1.1.0^{commit}'));
});

test('publish-antigravity refused tag warns', t => {
  const { r, refs, refuse, publish, ghCalls } = publishWorld(t);
  refuse('refs/tags/dforge-agy-*');
  const before = refs();
  const out = publish();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^::warning::.*dforge-agy-v1\.1\.0/m);
  assert.equal(refs(), before);
  assert.equal(ghCalls().some(a => a[1] === 'edit'), false);
  assert.throws(() => r('rev-parse', '--verify', '-q', 'refs/heads/antigravity'));
});

test('publish-antigravity build failure is red', t => {
  const { refs, publish } = publishWorld(t, { tags: [['1.1.0', true], ['1.2.0', true, 'gemini-4-hydrogen']] });
  const before = refs();
  const out = publish();
  assert.equal(out.status, 1, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /build-antigravity: model: agents\/dforge-judge\.md/);
  assert.equal(refs(), before);
});

test('publish-antigravity older gaps warn once', t => {
  const { r, publish } = publishWorld(t, { tags: [['1.0.0', false], ['1.1.0', true], ['1.2.0', true]] });
  const out = publish();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  const warnings = out.stdout.split('\n').filter(l => l.startsWith('::warning::'));
  assert.equal(warnings.length, 1, out.stdout);
  assert.match(warnings[0], /\b1 older\b/);
  assert.notEqual(r('tag', '--list', 'dforge-agy-v1.2.0'), '');
  assert.equal(r('tag', '--list', 'dforge-agy-v1.1.0'), '');
  assert.equal(r('rev-parse', 'refs/heads/antigravity'), r('rev-parse', 'dforge-agy-v1.2.0^{commit}'));
  const again = publish();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.doesNotMatch(again.stdout, /::warning::/, 'a gap below the newest package is not reported again');
});

test('publish-antigravity unexpected failure warns', t => {
  const { publish } = publishWorld(t);
  const out = publish('--remote', 'missing');
  assert.equal(out.status, 1, out.stdout + out.stderr);
  assert.match(out.stdout, /^::warning::publish-antigravity stopped: git fetch/m);
});

test('publish-antigravity --dry-run pushes nothing', t => {
  const { refs, publish } = publishWorld(t);
  const before = refs();
  const out = publish('--dry-run');
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /dforge-agy-v1\.1\.0/);
  assert.equal(refs(), before);
});

test('release.yml runs the publisher after release.mjs', () => {
  const yml = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../.github/workflows/release.yml'), 'utf8');
  const release = yml.indexOf('scripts/release.mjs');
  const publish = yml.indexOf('timeout 180s node scripts/publish-antigravity.mjs');
  assert.ok(release > 0 && publish > release, 'the publisher step follows release.mjs');
});

test('publish-antigravity --probe pushes and deletes its refs', t => {
  const { r, refuse, publish } = publishWorld(t);
  const main = r('rev-parse', 'refs/heads/main');
  const older = r('rev-parse', 'dforge-v1.0.0^{commit}');
  r('branch', 'agy-probe-old', older);
  const before = r('for-each-ref', '--format=%(refname)').split('\n').sort();
  const out = publish('--probe');
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^probe tag=ok branch=ok$/m);
  const after = r('for-each-ref', '--format=%(refname)').split('\n').sort();
  assert.deepEqual(after, before.filter(ref => ref !== 'refs/heads/agy-probe-old'));
  assert.equal(r('rev-parse', 'refs/heads/main'), main);

  r('branch', 'agy-probe-old', older);
  refuse('refs/tags/agy-probe-*');
  const refused = publish('--probe');
  assert.equal(refused.status, 0, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /^probe tag=refused branch=ok$/m);
  assert.equal(r('tag', '--list', 'agy-probe-v0'), '');
  assert.throws(() => r('rev-parse', '--verify', '-q', 'refs/heads/agy-probe-old'));
  assert.equal(r('rev-parse', 'refs/heads/main'), main);
});

test('release.yml probe input', () => {
  const yml = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../.github/workflows/release.yml'), 'utf8');
  assert.match(yml, /^ {6}probe:\n(?: {8}.*\n)*? {8}type: boolean$/m);
  const steps = yml.split(/\n(?= {6}- )/);
  const step = text => steps.find(s => s.includes(text));
  assert.match(step('scripts/release.mjs'), /^ {8}if: \$\{\{ !inputs\.probe \}\}$/m);
  assert.match(step('publish-antigravity.mjs\n') ?? step('timeout 180s node scripts/publish-antigravity.mjs\n'), /^ {8}if: \$\{\{ !inputs\.probe \}\}$/m);
  assert.match(step('publish-antigravity.mjs --probe'), /^ {8}if: \$\{\{ inputs\.probe \}\}$/m);
  assert.match(step('publish-antigravity.mjs --probe'), /timeout 180s node scripts\/publish-antigravity\.mjs --probe/);
  assert.match(step('actions/checkout'), /ref: \$\{\{ inputs\.probe && github\.ref \|\| 'main' \}\}/);
});
