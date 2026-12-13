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

test('A3: antigravity-build.test.mjs validates strictly with agy 1.5.29+ and skips without agy', { skip: process.platform === 'win32' && 'a #!/bin/sh agy stub is not spawnable on win32, where node looks a command up only as .com or .exe; Linux and macOS cover it' }, (t) => {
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

const scripts = path.join(plugin, 'scripts');
const CONVERSATION = 'abcdef12-3456-7890-abcd-ef1234567890';
const SIBLING = 'abcdef12-ffff-0000-ffff-000000000000';

function sh(cwd, env, command, args = [], timeout = 60000) {
  return spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
}

// The system's tool directories, for a PATH that leaves the real agy out. Node
// on win32 cannot look a command up in /usr/bin, so Git Bash's cygpath spells
// it, with the directories of git and jq, which Windows keeps elsewhere.
function systemDirs() {
  if (process.platform !== 'win32') return ['/usr/bin', '/bin'];
  const r = spawnSync('bash', ['-c', 'cygpath -w /usr/bin; for tool in git jq; do cygpath -w "$(dirname "$(command -v "$tool")")"; done'], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

function gitWorld(t, prefix = 'agy-acc-world-') {
  const root = scratch(t, prefix);
  const home = path.join(root, 'home');
  const repoDir = path.join(root, 'repo');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(repoDir, 'docs', 'dforge', 'plans'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs', 'dforge', 'specs'), { recursive: true });
  const env = cleanEnv({
    HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', DFORGE_NO_SETTINGS: '',
  });
  for (const key of ['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'ANTIGRAVITY_CONVERSATION_ID', 'AR_SESSION', 'DFORGE_STORES_SHARED', 'DFORGE_REVIEW_SEAT']) delete env[key];
  for (const key of Object.keys(env)) if (key.startsWith('DFORGE_ANTIGRAVITY_')) delete env[key];
  assert.equal(sh(repoDir, env, 'git', ['init', '-q', '-b', 'main']).status, 0);
  return { root, home, repo: repoDir, env };
}

function commitAll(w) {
  assert.equal(sh(w.repo, w.env, 'git', ['add', '-A']).status, 0);
  const r = sh(w.repo, w.env, 'git', ['commit', '-qm', 'fixture']);
  assert.equal(r.status, 0, r.stderr);
}

// A plan in the Contracts form: Host antigravity, antigravity-v1, the Execution pair as given.
function agyPlan({ pair = 'gemini-4-carbon / high', evaluation = 'files=1, spec=1, coupling=1, risk=0; weighted routing score=3', header = null } = {}) {
  return `# Antigravity Demo Plan

Host: antigravity
Routing policy: antigravity-v1

**Goal:** Demo.

**Spec:** docs/dforge/specs/demo.md

${header ?? `**Execution:** inline — antigravity ${pair} — heaviest task scores`}

**Task check:** \`bash quick.sh\` — gate 1 has Tier: task

**Integration check:** \`bash test.sh\`

**CI:** none

**Plan review:** 2026-09-12 — antigravity gemini-4-neon / high — executability 18 / coherence 18 / coverage 18 / assumptions 18 (round 1)

## Global Constraints

- None.

## Contracts

None

## Assumptions (evidence)

- None.

## Task index

1. One

### Task 1: One

**Files:**
- Create: \`b.txt\`

**Implementer:** antigravity gemini-4-hydrogen / low
**Evaluation:** ${evaluation}
**Assignment source:** rubric
`;
}

test('A4: with ANTIGRAVITY_CONVERSATION_ID set every session script names agy-<id>', (t) => {
  const w = gitWorld(t);
  fs.writeFileSync(path.join(w.repo, 'docs/dforge/specs/demo.md'), '');
  fs.writeFileSync(path.join(w.repo, 'docs/dforge/plans/2026-12-01-demo.md'), agyPlan({ pair: 'gemini-4-carbon / high' }));
  fs.writeFileSync(path.join(w.repo, 'docs/dforge/specs/draft.md'), '# Draft\n');
  commitAll(w);
  const env = { ...w.env, ANTIGRAVITY_CONVERSATION_ID: CONVERSATION, CLAUDE_CODE_SESSION_ID: 'claudeid-0000-1111-2222' };
  const run = (script, args, extra = {}) => sh(w.repo, { ...env, ...extra }, 'bash', [path.join(scripts, script), ...args]);

  const plan = run('next-step', ['--host', 'antigravity', '--print', 'docs/dforge/plans/2026-12-01-demo.md']);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /agy --model gemini-4-carbon-high -i '/);
  assert.doesNotMatch(plan.stdout, /claude --model|codex -m/);

  const lighter = agyPlan({ pair: 'gemini-4-neon / xhigh' });
  fs.writeFileSync(path.join(w.repo, 'docs/dforge/plans/2026-12-02-other.md'), lighter);
  const other = run('next-step', ['--host', 'antigravity', '--print', 'docs/dforge/plans/2026-12-02-other.md']);
  assert.equal(other.status, 0, other.stderr);
  assert.match(other.stdout, /agy --model gemini-4-neon-xhigh -i '/);

  const design = run('next-step', ['--host', 'antigravity', '--print', '--draft', 'docs/dforge/specs/draft.md', '--next', 'review the draft']);
  assert.equal(design.status, 0, design.stderr);
  assert.match(design.stdout, /agy --model gemini-4-carbon-high -i '/);

  const adhoc = (id, extra = {}) => run('next-step', ['--host', 'antigravity', '--print', '--adhoc', '--phase', 'design', '--next', 'write the spec'], { ANTIGRAVITY_CONVERSATION_ID: id, ...extra });
  const first = adhoc(CONVERSATION);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /agy --model gemini-4-carbon-high -i '/);
  const keyOf = (r) => (r.stdout.match(/handoff\/(adhoc-[0-9a-f]{8})\.md/) || [])[1];
  const key = keyOf(first);
  assert.ok(key, first.stdout);
  assert.equal(keyOf(adhoc(CONVERSATION, { CLAUDE_CODE_SESSION_ID: 'different-claude-id' })), key, 'the Claude id must not enter the key');
  assert.notEqual(keyOf(adhoc(SIBLING)), key, 'two conversations sharing a prefix must not share an ad hoc key');
  assert.notEqual(key, `adhoc-${'claudeid'}`);

  const written = run('next-step', ['--host', 'antigravity', '--adhoc', '--phase', 'design', '--next', 'write the spec']);
  assert.equal(written.status, 0, written.stderr);
  const handoff = path.join(w.repo, '.dforge', 'handoff', `${key}.md`);
  assert.ok(fs.existsSync(handoff));
  const claim = run('handoff', ['claim', handoff]);
  assert.equal(claim.status, 0, claim.stdout + claim.stderr);
  const claimFile = fs.readFileSync(path.join(w.repo, '.dforge', 'handoff', 'claims', key), 'utf8');
  assert.match(claimFile, new RegExp(`^session=agy-${CONVERSATION}$`, 'm'));
  assert.doesNotMatch(claimFile, /claudeid/);

  const shown = run('antigravity-session', ['show']);
  assert.equal(shown.status, 0, shown.stderr);
  assert.equal(JSON.parse(shown.stdout).session, `agy-${CONVERSATION}`);
});

test('A4: scripts/ask exits 2 on Antigravity, and dforge-config workflow reads the Antigravity settings', (t) => {
  const w = gitWorld(t);
  fs.writeFileSync(path.join(w.repo, 'README.md'), 'x\n');
  commitAll(w);
  const env = { ...w.env, ANTIGRAVITY_CONVERSATION_ID: CONVERSATION, CLAUDE_CODE_SESSION_ID: 'claudeid-0000-1111-2222' };
  const run = (script, args, extra = {}) => sh(w.repo, { ...env, ...extra }, 'bash', [path.join(scripts, script), ...args]);

  const ask = run('ask', ['which one?']);
  assert.equal(ask.status, 2, ask.stdout + ask.stderr);
  const claudeAsk = run('ask', ['which one?'], { ANTIGRAVITY_CONVERSATION_ID: '' });
  assert.notEqual(claudeAsk.status, 2, 'Claude Code still gets its question channel');

  assert.equal(run('antigravity-config', ['set', '--scope', 'user', 'worktree', 'always']).status, 0);
  const agy = run('dforge-config', ['workflow', '--host', 'antigravity']);
  assert.equal(agy.status, 0, agy.stderr);
  assert.match(agy.stdout, /worktree=always/);
  for (const host of ['claude', 'codex']) {
    const other = run('dforge-config', ['workflow', '--host', host]);
    assert.doesNotMatch(other.stdout, /worktree=always/, `${host} must not read the Antigravity settings`);
  }
});

test('A5: antigravity-session-start injects the entry skill, and prints {} for a review seat or on failure', (t) => {
  const { pkg, result } = builtPackage();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const home = scratch(t, 'agy-acc-start-');
  const base = cleanEnv({ HOME: home });
  for (const key of ['DFORGE_REVIEW_SEAT', 'ANTIGRAVITY_ROOT_CONVERSATION_ID', 'PLUGIN_ROOT']) delete base[key];
  const start = (cwd, extra) => sh(cwd, { ...base, ...extra }, 'bash', ['./scripts/antigravity-session-start']);

  for (const root of [pkg, plugin]) {
    const r = spawnSync('bash', [path.join(root, 'scripts', 'antigravity-session-start')], { cwd: root, env: { ...base, PLUGIN_ROOT: root, ANTIGRAVITY_CONVERSATION_ID: CONVERSATION }, encoding: 'utf8', timeout: 30000, input: JSON.stringify({ conversationId: CONVERSATION, cwd: home }) });
    assert.equal(r.status, 0, r.stderr);
    const message = JSON.parse(r.stdout);
    assert.ok(Array.isArray(message.injectSteps) && message.injectSteps.length === 1);
    const text = message.injectSteps[0].systemMessage.systemMessage;
    assert.equal(typeof text, 'string');
    // The script appends /skills/... to the root it is given, whatever that root's separators.
    assert.ok(text.includes(`${root}/skills/using-dforge/SKILL.md`), text);
    assert.ok(text.includes(root), text);
    assert.ok(fs.existsSync(path.join(root, 'skills', 'using-dforge', 'SKILL.md')));
  }

  const seat = start(pkg, { PLUGIN_ROOT: pkg, DFORGE_REVIEW_SEAT: '1' });
  assert.equal(seat.status, 0, seat.stderr);
  assert.deepEqual(JSON.parse(seat.stdout), {});

  const missing = start(pkg, { PLUGIN_ROOT: path.join(home, 'no-such-root') });
  assert.equal(missing.status, 0, missing.stderr);
  assert.deepEqual(JSON.parse(missing.stdout), {});

  const unset = start(pkg, {});
  assert.equal(unset.status, 0, unset.stderr);
  assert.deepEqual(JSON.parse(unset.stdout), {});
});

const TABLE = [
  ['gemini-4-hydrogen', 'low'], ['gemini-4-hydrogen', 'medium'], ['gemini-4-hydrogen', 'high'], ['gemini-4-hydrogen', 'xhigh'],
  ['gemini-4-carbon', 'low'], ['gemini-4-carbon', 'medium'], ['gemini-4-carbon', 'high'],
  ['gemini-4-neon', 'medium'], ['gemini-4-neon', 'high'], ['gemini-4-neon', 'xhigh'],
];
const pairText = (rank) => `${TABLE[rank][0]} / ${TABLE[rank][1]}`;

// A task whose weighted score (files + spec + coupling + 2 x risk) is exactly `score`.
function evaluationFor(score) {
  const risk = Math.min(3, Math.floor(score / 2));
  let rest = score - 2 * risk;
  const files = Math.min(3, rest); rest -= files;
  const spec = Math.min(3, rest); rest -= spec;
  const coupling = rest;
  assert.equal(files + spec + coupling + 2 * risk, score);
  return `files=${files}, spec=${spec}, coupling=${coupling}, risk=${risk}; weighted routing score=${score}`;
}

function lintWorld(t) {
  const w = gitWorld(t, 'agy-acc-lint-');
  fs.writeFileSync(path.join(w.repo, 'docs/dforge/specs/demo.md'), '');
  const lint = (plan) => {
    const file = path.join(w.root, 'plan.md');
    fs.writeFileSync(file, plan);
    return sh(w.repo, w.env, 'bash', [path.join(scripts, 'plan-lint'), file]);
  };
  return { ...w, lint };
}

test('A6: plan-lint accepts the Contracts-form pair at the highest score and errors below it or on a malformed header', (t) => {
  const w = lintWorld(t);
  const score = 6;
  const evaluation = evaluationFor(score);

  const ok = w.lint(agyPlan({ pair: pairText(score), evaluation }));
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /0 errors/);

  const below = w.lint(agyPlan({ pair: pairText(score - 1), evaluation }));
  assert.equal(below.status, 1, below.stdout + below.stderr);
  assert.match(below.stdout, /ERROR header/);

  const higher = evaluationFor(9);
  const belowHigh = w.lint(agyPlan({ pair: pairText(6), evaluation: higher }));
  assert.equal(belowHigh.status, 1, belowHigh.stdout);
  assert.match(belowHigh.stdout, /ERROR header/);
  const atHigh = w.lint(agyPlan({ pair: pairText(9), evaluation: higher }));
  assert.equal(atHigh.status, 0, atHigh.stdout);

  const malformed = [
    '**Execution:** inline — antigravity gemini-4-carbon high — no slash',
    '**Execution:** inline — antigravity gemini-4-nonesuch / high — unknown model',
    '**Execution:** inline — claude --model sonnet --effort high — a Claude header on an Antigravity plan',
    '**Execution:** inline — gemini-4-carbon / high — no host word',
    '**Execution:** inline',
  ];
  for (const header of malformed) {
    const r = w.lint(agyPlan({ header, evaluation }));
    assert.equal(r.status, 1, `${header}\n${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /ERROR/);
  }
  const absent = agyPlan({ evaluation }).replace(/^\*\*Execution:\*\*.*\n\n/m, '');
  assert.ok(!absent.includes('**Execution:**'));
  const none = w.lint(absent);
  assert.equal(none.status, 1, none.stdout);
});

test('A7: antigravity-v1 maps weighted scores 0-9 to the Contracts table', (t) => {
  const w = lintWorld(t);
  const routing = JSON.parse(fs.readFileSync(path.join(plugin, 'reference', 'antigravity-routing.json'), 'utf8'));
  assert.equal(routing.version, 'antigravity-v1');
  assert.deepEqual(routing.execution.map(({ rank, model, effort }) => [rank, model, effort]),
    TABLE.map(([model, effort], rank) => [rank, model, effort]));

  for (let score = 0; score < TABLE.length; score++) {
    const evaluation = evaluationFor(score);
    const at = w.lint(agyPlan({ pair: pairText(score), evaluation }));
    assert.equal(at.status, 0, `score ${score} at ${pairText(score)}: ${at.stdout}`);
    if (score > 0) {
      const under = w.lint(agyPlan({ pair: pairText(score - 1), evaluation }));
      assert.equal(under.status, 1, `score ${score} under ${pairText(score - 1)} must error: ${under.stdout}`);
      assert.match(under.stdout, new RegExp(`rank ${score - 1}`));
    }
  }
});

test('A8: review-route, lens-route and the review gates on an Antigravity plan', (t) => {
  const w = gitWorld(t, 'agy-acc-route-');
  const bin = path.join(w.root, 'bin');
  fs.mkdirSync(bin);
  const calls = path.join(w.root, 'agy-calls');
  fs.writeFileSync(path.join(bin, 'agy'), `#!/bin/sh\necho "$*" >> "${calls}"\nexit 1\n`, { mode: 0o755 });
  const nodeDir = path.dirname(process.execPath);
  const env = { ...w.env, PATH: [bin, ...systemDirs(), nodeDir].join(path.delimiter), ANTIGRAVITY_CONVERSATION_ID: CONVERSATION, CLAUDE_CODE_SESSION_ID: 'claudeid-0000-1111-2222' };
  const run = (script, args) => sh(w.repo, env, 'bash', [path.join(scripts, script), ...args]);
  assert.equal(sh(w.repo, env, 'bash', [path.join(scripts, 'dforge-config'), 'set', 'agyReview', 'true']).status, 0);
  assert.equal(sh(w.repo, env, 'bash', [path.join(scripts, 'dforge-config'), 'set', 'codexReview', 'true']).status, 0);

  const planFile = (rank) => {
    const file = path.join(w.repo, `plan-${rank}.md`);
    fs.writeFileSync(file, agyPlan({ pair: pairText(rank), evaluation: evaluationFor(rank) }));
    return file;
  };
  const high = planFile(9);
  for (const args of [['--task', '1'], ['--ruling', 'final-residual'], ['--ruling', 'task-risk', '1'], ['--final']]) {
    const r = run('review-route', [high, ...args]);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
  for (const args of [['--task', '1'], ['--final', 'HEAD', 'HEAD']]) {
    const r = run('lens-route', [high, ...args]);
    assert.equal(r.status, 2, `lens-route ${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }

  for (let rank = 0; rank < TABLE.length; rank++) {
    const r = run('review-route', [planFile(rank), '--plan-round', '1']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const primary = rank >= 6 ? 'native:dforge-judge-inherit/inherit' : 'native:dforge-judge/pro';
    assert.match(r.stdout, new RegExp(`primary=${primary.replace(/[/]/g, '\\/')} .*cap=\\d+`), `rank ${rank}: ${r.stdout}`);
    assert.doesNotMatch(r.stdout, rank >= 6 ? /dforge-judge\/pro/ : /dforge-judge-inherit/);
  }

  for (const gate of ['agy-gate', 'codex-gate']) {
    const r = run(gate, []);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /usable=false/, r.stdout);
    assert.match(r.stdout, /review=false/, r.stdout);
  }
  assert.equal(fs.existsSync(calls), false, 'the gates must not invoke agy inside an Antigravity session');
});

function configWorld(t) {
  const w = gitWorld(t, 'agy-acc-config-');
  fs.writeFileSync(path.join(w.repo, 'README.md'), 'x\n');
  commitAll(w);
  const claudeSettings = path.join(w.home, '.claude', 'settings.json');
  const codexConfig = path.join(w.home, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
  fs.mkdirSync(path.dirname(codexConfig), { recursive: true });
  fs.writeFileSync(claudeSettings, '{"sentinel":"claude"}\n');
  fs.writeFileSync(codexConfig, 'sentinel = "codex"\n');
  const agy = (args, extra = {}) => sh(w.repo, { ...w.env, ...extra }, 'bash', [path.join(scripts, 'antigravity-config'), ...args]);
  const shared = (args) => sh(w.repo, w.env, 'bash', [path.join(scripts, 'dforge-config'), ...args]);
  const show = (extra = {}) => {
    const r = agy(['show'], extra);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  return { ...w, agy, shared, show, claudeSettings, codexConfig };
}

test('A9: antigravity-config resolves env, then repo file, then user file, then the shared setting, then the default', (t) => {
  const w = configWorld(t);
  const repoFile = path.join(w.repo, '.dforge', 'antigravity-config.json');
  const userFile = path.join(w.home, '.dforge', 'antigravity.json');
  const key = 'finishAction';

  assert.equal(w.show().values[key], 'ask');
  assert.equal(w.show().values.autoRun, 'ask', 'autoRun defaults to ask');
  assert.equal(w.shared(['get', 'autoRun']).stdout.trim(), 'on', 'the shared default differs, so the Antigravity default is its own');

  assert.equal(w.shared(['set', key, 'merge']).status, 0);
  assert.equal(w.show().values[key], 'merge');

  fs.mkdirSync(path.dirname(userFile), { recursive: true });
  fs.writeFileSync(userFile, JSON.stringify({ [key]: 'pr' }));
  assert.equal(w.show().values[key], 'pr');

  fs.mkdirSync(path.dirname(repoFile), { recursive: true });
  fs.writeFileSync(repoFile, JSON.stringify({ [key]: 'keep' }));
  assert.equal(w.show().values[key], 'keep');

  assert.equal(w.show({ DFORGE_ANTIGRAVITY_FINISH_ACTION: 'wait' }).values[key], 'wait');

  fs.rmSync(repoFile);
  assert.equal(w.show().values[key], 'pr');
  fs.rmSync(userFile);
  assert.equal(w.show().values[key], 'merge');
});

test('A9: antigravity-config refuses sandbox and networkAccess and writes neither Claude nor Codex settings', (t) => {
  const w = configWorld(t);
  const sharedFile = path.join(w.home, '.dforge', 'config.json');
  const before = {
    claude: fs.readFileSync(w.claudeSettings, 'utf8'),
    codex: fs.readFileSync(w.codexConfig, 'utf8'),
  };
  assert.equal(w.shared(['set', 'worktree', 'never']).status, 0);
  const sharedBefore = fs.readFileSync(sharedFile, 'utf8');

  for (const [setting, value] of [['sandbox', 'read-only'], ['sandbox', 'danger-full-access'], ['networkAccess', 'true']]) {
    for (const scope of ['repo', 'user']) {
      const r = w.agy(['set', '--scope', scope, setting, value]);
      assert.notEqual(r.status, 0, `${setting} (${scope}) was accepted: ${r.stdout}`);
    }
  }
  const shown = w.show({ DFORGE_ANTIGRAVITY_SANDBOX: 'read-only', DFORGE_ANTIGRAVITY_NETWORK_ACCESS: 'true' });
  assert.ok(!('sandbox' in shown.values) && !('networkAccess' in shown.values));
  assert.equal(fs.existsSync(path.join(w.repo, '.dforge', 'antigravity-config.json')) && /sandbox|networkAccess/.test(fs.readFileSync(path.join(w.repo, '.dforge', 'antigravity-config.json'), 'utf8')), false);

  assert.equal(w.agy(['set', '--scope', 'user', 'worktree', 'always']).status, 0);
  assert.equal(w.agy(['set', '--scope', 'repo', 'maxTurns', '7']).status, 0);
  assert.equal(w.agy(['unset', '--scope', 'repo', 'maxTurns']).status, 0);
  assert.equal(w.show().values.worktree, 'always');

  assert.equal(fs.readFileSync(w.claudeSettings, 'utf8'), before.claude);
  assert.equal(fs.readFileSync(w.codexConfig, 'utf8'), before.codex);
  assert.equal(fs.readFileSync(sharedFile, 'utf8'), sharedBefore, 'the shared dforge setting file is untouched');
  assert.equal(fs.existsSync(path.join(w.home, '.dforge', 'codex.json')), false);
  const listed = [];
  walk(w.home, (rel) => listed.push(rel));
  assert.deepEqual(listed.filter(rel => /(^|\/)(settings\.json|settings\.local\.json|config\.toml)$/.test(rel)).sort(), ['.claude/settings.json', '.codex/config.toml']);
});

function claimWorld(t) {
  const w = gitWorld(t, 'agy-acc-claim-');
  fs.writeFileSync(path.join(w.repo, 'README.md'), 'x\n');
  commitAll(w);
  const as = (id, script, args) => sh(w.repo, { ...w.env, ANTIGRAVITY_CONVERSATION_ID: id, CLAUDE_CODE_SESSION_ID: 'claudeid-0000-1111-2222' }, 'bash', [path.join(scripts, script), ...args]);
  // A handoff file claimed by `holder`; returns the file for a second session to claim.
  const claimed = (holder) => {
    const written = as(holder, 'next-step', ['--host', 'antigravity', '--adhoc', '--phase', 'design', '--next', 'carry on']);
    assert.equal(written.status, 0, written.stderr);
    const dir = path.join(w.repo, '.dforge', 'handoff');
    const files = fs.readdirSync(dir).filter(name => /^adhoc-[0-9a-f]{8}\.md$/.test(name));
    const file = path.join(dir, files.find(name => fs.readFileSync(path.join(dir, name), 'utf8').includes('carry on') && !fs.existsSync(path.join(dir, 'claims', name.replace(/\.md$/, '')))));
    assert.ok(file);
    const claim = as(holder, 'handoff', ['claim', file]);
    assert.equal(claim.status, 0, claim.stdout + claim.stderr);
    return file;
  };
  const record = (conversation, status) => {
    const dir = path.join(w.home, '.dforge', 'antigravity-runs', 'key', `run-${conversation}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ sessionId: conversation, status }));
  };
  const transcript = (product, conversation, ageSeconds) => {
    const dir = path.join(w.home, '.gemini', product, 'brain', conversation, '.system_generated', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(file, '{}\n');
    const when = new Date(Date.now() - ageSeconds * 1000);
    fs.utimesSync(file, when, when);
  };
  return { ...w, as, claimed, record, transcript };
}

test('A10: a conversation with a run record that is not stopped is live and its claim cannot be taken', (t) => {
  const w = claimWorld(t);
  for (const status of ['running', 'waiting', 'paused', 'failed', 'complete']) {
    const holder = `holder-${status}`;
    const file = w.claimed(holder);
    w.record(holder, status);
    const taker = w.as('taker-1', 'handoff', ['claim', file]);
    assert.equal(taker.status, 3, `${status}: ${taker.stdout}${taker.stderr}`);
    assert.ok((taker.stdout + taker.stderr).includes(`held by ${`agy-${holder}`.slice(-8)} (live`), `${status}: ${taker.stdout}${taker.stderr}`);
    if (status === 'running') {
      const key = path.basename(file, '.md');
      const write = w.as('taker-1', 'next-step', ['--host', 'antigravity', '--key', key, '--adhoc', '--phase', 'design', '--next', 'take over']);
      assert.equal(write.status, 7, write.stdout + write.stderr);
      assert.ok(write.stderr.includes(`handoff ${key} is held by ${`agy-${holder}`.slice(-8)} (live`), write.stderr);
    }
  }
  const file = w.claimed('holder-stopped');
  w.record('holder-stopped', 'stopped');
  const taker = w.as('taker-2', 'handoff', ['claim', file]);
  assert.equal(taker.status, 0, taker.stdout + taker.stderr);
  assert.match(taker.stdout, /took over the claim of .*\(gone:/);
});

test('A10: a transcript under any of the three product directories changed within the bound makes it live, none makes it gone', (t) => {
  const w = claimWorld(t);
  for (const product of ['antigravity-cli', 'antigravity', 'antigravity-ide']) {
    const holder = `holder-${product}`;
    const file = w.claimed(holder);
    w.transcript(product, holder, 60);
    const taker = w.as('taker-1', 'handoff', ['claim', file]);
    assert.equal(taker.status, 3, `${product}: ${taker.stdout}${taker.stderr}`);
    assert.match(taker.stdout + taker.stderr, /held by .*\(live/);

    const stale = `stale-${product}`;
    const staleFile = w.claimed(stale);
    w.transcript(product, stale, 14 * 24 * 3600);
    const takeover = w.as('taker-2', 'handoff', ['claim', staleFile]);
    assert.equal(takeover.status, 0, `${product}: ${takeover.stdout}${takeover.stderr}`);
    assert.match(takeover.stdout, /took over the claim of .*\(gone:/);
  }

  const bare = w.claimed('holder-bare');
  const none = w.as('taker-3', 'handoff', ['claim', bare]);
  assert.equal(none.status, 0, none.stdout + none.stderr);
  assert.match(none.stdout, /took over the claim of .*\(gone:/);
});

// The branch's merge base: the statements about unchanged Codex and Claude
// behaviour compare the tree against it.
const BASE = process.env.DFORGE_ACCEPTANCE_BASE || '333a002c60c4d9119f6f5d0589db075b176312e6';
function gitHere(args) {
  return spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
}
const baseKnown = () => gitHere(['cat-file', '-e', `${BASE}^{commit}`]).status === 0;

// The Antigravity branch's last commit (second parent of PR #78's merge). A19
// and A20 diff the branch's own range, so later work on the Codex tests or the
// Claude plugin's hooks (node-hooks rewrote hooks.json) does not count against it.
const AGY_TIP = '9e36223dfa7446d69ac3554373a4bd536dd2ac81';
const tipKnown = () => gitHere(['cat-file', '-e', `${AGY_TIP}^{commit}`]).status === 0;

const CODEX_SUITES = [
  ['controller', 'tests/dforge/codex-auto.acceptance.test.mjs'],
  ['session and config', 'tests/dforge/codex-native.acceptance.test.mjs'],
  ['statusline', 'tests/dforge/codex-statusline.test.mjs'],
  ['gate', 'tests/dforge/codex-gate.test.sh'],
  ['settings', 'tests/dforge/dforge-config.test.sh'],
  ['live sessions', 'tests/dforge/session-live.test.sh'],
  ['core session', 'tests/dforge/core/session.test.mjs'],
];

test('A19: no assertion in an existing Codex test changed', (t) => {
  if (!baseKnown()) return t.skip(`${BASE} is not in this clone`);
  if (!tipKnown()) return t.skip(`${AGY_TIP} is not in this clone`);
  for (const [, file] of CODEX_SUITES) {
    assert.equal(gitHere(['cat-file', '-e', `${BASE}:${file}`]).status, 0, `${file} existed at the base`);
    const diff = gitHere(['diff', '-U0', BASE, AGY_TIP, '--', file]);
    assert.equal(diff.status, 0, diff.stderr);
    const removed = diff.stdout.split('\n').filter(line => line.startsWith('-') && !line.startsWith('---'));
    assert.deepEqual(removed, [], `${file}: lines removed or changed since the base`);
  }
});

// test-all runs each Codex suite itself; rerunning them here doubled their cost
// and could pass this file's shard limit.
test('A19: test-all runs every Codex suite', () => {
  const r = spawnSync(process.execPath, ['scripts/test-all.mjs', '--list'], { cwd: repo, env: cleanEnv({}), encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(r.status, 0, r.stderr);
  const listed = new Set(r.stdout.split(/\s+/));
  for (const [name, file] of CODEX_SUITES) assert.ok(listed.has(file), `test-all does not run the Codex ${name} suite (${file})`);
});

test('A20: the Claude plugin agents, hooks and commands are byte-identical to the base', (t) => {
  if (!baseKnown()) return t.skip(`${BASE} is not in this clone`);
  if (!tipKnown()) return t.skip(`${AGY_TIP} is not in this clone`);
  for (const dir of ['agents', 'hooks', 'commands']) {
    const base = gitHere(['ls-tree', '-r', BASE, `plugins/dforge/${dir}`]);
    assert.ok(base.stdout.trim().length > 0, `plugins/dforge/${dir} existed at the base`);
    const diff = gitHere(['diff', '--name-status', BASE, AGY_TIP, '--', `plugins/dforge/${dir}`]);
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout.trim(), '', `plugins/dforge/${dir} changed since the base`);
  }
  const status = gitHere(['status', '--porcelain', '--', 'plugins/dforge/agents', 'plugins/dforge/hooks', 'plugins/dforge/commands']);
  assert.equal(status.stdout.trim(), '', 'uncommitted changes in the Claude plugin');
});

test('A20: claude plugin validate plugins/dforge passes', (t) => {
  const home = scratch(t, 'agy-acc-claude-');
  const env = cleanEnv({ HOME: home });
  const candidates = ['claude', path.join(os.homedir(), '.local', 'bin', 'claude')];
  const bin = candidates.find(candidate => {
    const probe = spawnSync(candidate, ['--version'], { env, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
    return !probe.error && probe.status === 0;
  });
  if (!bin) return t.skip('no claude CLI on this machine');
  const r = spawnSync(bin, ['plugin', 'validate', 'plugins/dforge'], { cwd: repo, env, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Validation passed/);
});

test('A21: no session-facing file outside the Codex ones tells a session to call spawn_agent, codex-auto, codex-session or codex-config', () => {
  const allowed = [
    'reference/native-codex.md', 'reference/codex-startup.md', 'reference/codex-auto-run.md', 'reference/codex-cockpit.md',
    'skills/using-dforge/references/codex-tools.md',
  ];
  const allowedDirs = ['skills/codex-auto-run/', 'skills/codex-cockpit/'];
  const skipTop = new Set(['scripts', 'tests', 'types', 'hooks', 'LICENSES', 'node_modules', '.claude-plugin', '.codex-plugin']);
  const pattern = /(?<![\w-])(spawn_agent|codex-auto|codex-session|codex-config)(?![\w-])/;
  const offenders = [];
  const examined = [];
  walk(plugin, (rel, entry) => {
    if (entry.isDirectory() || skipTop.has(rel.split('/')[0]) || rel === 'README.md') return;
    if (allowed.includes(rel) || allowedDirs.some(dir => rel.startsWith(dir))) return;
    if (!/\.(md|json|txt|yml|yaml|sh)$/.test(rel) && !/^(agents|commands|antigravity)\//.test(rel)) return;
    examined.push(rel);
    const lines = fs.readFileSync(path.join(plugin, rel), 'utf8').split('\n');
    lines.forEach((line, i) => { if (pattern.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  });
  assert.ok(examined.length > 50, `only ${examined.length} files examined`);
  assert.ok(examined.includes('skills/using-dforge/SKILL.md'));
  assert.deepEqual(offenders, []);
});

function publishWorld(t, { tags }) {
  const dir = scratch(t, 'agy-acc-publish-');
  const at = (cwd) => (...args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const src = path.join(dir, 'src');
  fs.mkdirSync(src);
  const g = at(src);
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'a@example.invalid');
  g('config', 'user.name', 'a');
  fs.writeFileSync(path.join(src, 'README.md'), 'main\n');
  fs.mkdirSync(path.join(src, 'docs'));
  fs.writeFileSync(path.join(src, 'docs', 'keep.md'), 'keep\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'main');

  for (const { version, buildable = true, agentModel = 'pro' } of tags) {
    g('checkout', '-q', '--orphan', `t-${version}`);
    g('rm', '-rfq', '--cached', '.');
    for (const entry of fs.readdirSync(src)) if (entry !== '.git') fs.rmSync(path.join(src, entry), { recursive: true, force: true });
    const put = (rel, text) => {
      const file = path.join(src, 'plugins/dforge', rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    put('.claude-plugin/plugin.json', JSON.stringify({ name: 'dforge', version, description: 'd', author: { name: 'Darkraise' } }));
    put('skills/x/SKILL.md', '---\nname: x\ndescription: Use when x\n---\nbody\n');
    put('README.md', 'readme\n');
    put('scripts/antigravity-session-start', '#!/usr/bin/env bash\necho {}\n');
    for (const d of ['reference', 'criteria', 'config', 'LICENSES']) put(`${d}/placeholder.md`, 'x\n');
    if (buildable) {
      put('antigravity/hooks.json', JSON.stringify({ dforge: { SessionStart: [{ type: 'command', command: 'bash ./scripts/antigravity-session-start', timeout: 10 }] } }));
      put('antigravity/agents/dforge-judge.md', `---\nname: dforge-judge\ndescription: judge\nmodel: ${agentModel}\ntools:\n  - view_file\n---\nbody\n`);
    }
    g('add', '-A');
    g('commit', '-q', '-m', `dforge ${version}`);
    g('tag', '-a', `dforge-v${version}`, '-m', `notes for ${version}`);
    g('checkout', '-q', '-f', 'main');
    g('clean', '-fdq');
  }

  const remote = path.join(dir, 'remote.git');
  assert.equal(spawnSync('git', ['clone', '-q', '--bare', src, remote], { encoding: 'utf8', timeout: 60000 }).status, 0);
  const log = path.join(dir, 'pushes.log');
  const hook = path.join(remote, 'hooks', 'pre-receive');
  const refuseFile = path.join(dir, 'refuse');
  fs.writeFileSync(hook, `#!/bin/sh
refs=""
while read old new ref; do
  refs="$refs $ref"
  if [ -f "${refuseFile}" ] && echo "$ref" | grep -q -E "$(cat "${refuseFile}")"; then echo "refused $ref" >&2; refuse=1; fi
done
echo "$refs" | sed 's/^ //' >> "${log}"
[ -z "$refuse" ] || exit 1
exit 0
`, { mode: 0o755 });
  const work = path.join(dir, 'work');
  assert.equal(spawnSync('git', ['clone', '-q', remote, work], { encoding: 'utf8', timeout: 60000 }).status, 0);
  const w = at(work);
  w('config', 'user.email', 'bot@example.invalid');
  w('config', 'user.name', 'bot');
  fs.mkdirSync(path.join(work, 'scripts'));
  fs.copyFileSync(path.join(repo, 'scripts', 'publish-antigravity.mjs'), path.join(work, 'scripts', 'publish-antigravity.mjs'));
  fs.copyFileSync(builder, path.join(work, 'scripts', 'build-antigravity.mjs'));
  const ghLog = path.join(dir, 'gh.log');
  const ghStub = path.join(dir, 'gh-stub.mjs');
  fs.writeFileSync(ghStub, `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(ghLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');\nif (process.argv[2] === 'release' && process.argv[3] === 'view') process.stdout.write('existing notes');\n`);
  const r = at(remote);
  const publish = () => spawnSync(process.execPath, ['scripts/publish-antigravity.mjs'], {
    cwd: work, encoding: 'utf8', timeout: 200000, stdio: ['ignore', 'pipe', 'pipe'],
    env: cleanEnv({ HOME: path.join(dir, 'home'), PUBLISH_ANTIGRAVITY_GH: JSON.stringify([process.execPath, ghStub]), GITHUB_REPOSITORY: 'owner/repo' }),
  });
  const refs = () => r('for-each-ref', '--format=%(refname) %(objectname)').split('\n').filter(Boolean).sort().join('\n');
  const pushes = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const refuse = (pattern) => fs.writeFileSync(refuseFile, pattern);
  const allow = () => fs.rmSync(refuseFile, { force: true });
  return { dir, r, refs, pushes, publish, refuse, allow };
}

test('A22: the publisher builds the newest buildable tag lacking its package tag, in two pushes, and then does nothing', (t) => {
  const w = publishWorld(t, { tags: [{ version: '1.0.0' }, { version: '1.1.0' }, { version: '1.2.0', buildable: false }] });
  const first = w.publish();
  assert.equal(first.status, 0, first.stdout + first.stderr);

  const remoteTags = w.r('tag', '--list').split('\n').sort();
  assert.deepEqual(remoteTags, ['dforge-agy-v1.1.0', 'dforge-v1.0.0', 'dforge-v1.1.0', 'dforge-v1.2.0']);
  assert.deepEqual(w.pushes(), ['refs/tags/dforge-agy-v1.1.0', 'refs/heads/antigravity'], 'the tag alone, then the branch');

  const tagCommit = w.r('rev-parse', 'dforge-agy-v1.1.0^{commit}');
  assert.equal(w.r('rev-parse', 'antigravity'), tagCommit);
  assert.equal(w.r('rev-parse', `${tagCommit}^`), w.r('rev-parse', 'main'), 'the parent is main');
  const changed = w.r('diff', '--name-only', `${tagCommit}^`, tagCommit).split('\n').filter(Boolean);
  assert.ok(changed.length > 0);
  assert.ok(changed.every(file => file.startsWith('antigravity/dforge/')), changed.join('\n'));
  const manifest = JSON.parse(w.r('show', `${tagCommit}:antigravity/dforge/plugin.json`));
  assert.equal(manifest.version, '1.1.0');
  assert.equal(w.r('show', `${tagCommit}:docs/keep.md`), 'keep');

  const before = w.refs();
  const pushesBefore = w.pushes().length;
  const again = w.publish();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(w.refs(), before);
  assert.equal(w.pushes().length, pushesBefore, 'a rerun pushes nothing');
});

test('A22: a failed branch move keeps the tag, and a refused tag push warns with exit 0', (t) => {
  const stuck = publishWorld(t, { tags: [{ version: '1.0.0' }] });
  stuck.refuse('^refs/heads/antigravity$');
  const kept = stuck.publish();
  assert.equal(kept.status, 0, kept.stdout + kept.stderr);
  assert.ok(stuck.r('tag', '--list', 'dforge-agy-v1.0.0'), 'the tag is kept');
  assert.equal(stuck.r('branch', '--list', 'antigravity'), '');
  assert.match(kept.stdout + kept.stderr, /warning/i);

  const refused = publishWorld(t, { tags: [{ version: '1.0.0' }] });
  refused.refuse('^refs/tags/dforge-agy-');
  const warned = refused.publish();
  assert.equal(warned.status, 0, warned.stdout + warned.stderr);
  assert.match(warned.stdout + warned.stderr, /::warning::/);
  assert.equal(refused.r('tag', '--list', 'dforge-agy-*'), '');
  assert.equal(refused.r('branch', '--list', 'antigravity'), '');
});

test('A22: a build failure exits non-zero and publishes nothing', (t) => {
  const w = publishWorld(t, { tags: [{ version: '1.0.0', agentModel: 'not-a-tier' }] });
  const before = w.refs();
  const r = w.publish();
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /build|model|tier/i);
  assert.equal(w.refs(), before);
  assert.deepEqual(w.pushes(), []);
});
