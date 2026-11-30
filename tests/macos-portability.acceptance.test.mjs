// Acceptance tests for the macos-portability spec's repository-level
// statements: lint-portability's rules (A14, A15), the repository's own gates
// (A16) and validate.yml's macos job (A17).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const LINT = join(ROOT, 'scripts/lint-portability.mjs');
const yml = readFileSync(join(ROOT, '.github/workflows/validate.yml'), 'utf8').replace(/\r\n/g, '\n');

const cleanEnv = (extra = {}) => {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name === 'NODE_TEST_CONTEXT' || name.startsWith('GITHUB_')) delete env[name];
  return { ...env, ...extra };
};
const scratch = (t, prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// lintFixture(t, {path: text}) — lint-portability's own command on a
// repository holding just those files; its hits as {file, line, rule}.
function lintFixture(t, files) {
  const root = scratch(t, 'macqa-lint-');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const run = spawnSync(process.execPath, [LINT, root], { encoding: 'utf8', timeout: 60000, env: cleanEnv() });
  const hits = run.stdout.split('\n').filter(Boolean).map(line => {
    const m = /^(\S+):(\d+) (\S+) /.exec(line);
    return m ? { file: m[1], line: Number(m[2]), rule: m[3] } : { file: line, line: 0, rule: 'unparsed' };
  });
  return { status: run.status, hits, out: run.stdout, err: run.stderr };
}
const script = (...lines) => ['#!/usr/bin/env bash', ...lines, ''].join('\n');
const PLUGINS = ['dforge', 'dagents'];

test('A14: lint-portability reports each GNU-only sed, grep and timeout form in a shipped script', t => {
  const cases = [
    ['sed-grep-escape', String.raw`sed 's/a[ \t]b//' "$file"`],
    ['sed-grep-escape', String.raw`grep -E 'x\s' "$file"`],
    ['sed-label', String.raw`sed 's/a/b/; t; s/c/d/' "$file"`],
    ['bare-timeout', 'timeout 5 cmd'],
  ];
  for (const plugin of PLUGINS) {
    for (const [rule, line] of cases) {
      const file = `plugins/${plugin}/scripts/case.sh`;
      const { status, hits, out } = lintFixture(t, { [file]: script(line) });
      assert.equal(status, 1, `${plugin}: ${line} must fail the lint: ${out}`);
      assert.ok(hits.some(h => h.file === file && h.line === 2 && h.rule === rule), `${plugin}: ${line} must be reported as ${rule}; got ${JSON.stringify(hits)}`);
    }
  }
});

test('A14: lint-portability reports a bare timeout everywhere in a shipped script but lib/timeout.sh', t => {
  for (const plugin of PLUGINS) {
    const helper = `plugins/${plugin}/scripts/lib/timeout.sh`;
    const other = `plugins/${plugin}/scripts/lib/other.sh`;
    const text = script('if command -v timeout >/dev/null 2>&1; then', '  timeout 5 cmd', 'fi');
    const { hits } = lintFixture(t, { [helper]: text, [other]: text });
    assert.deepEqual(hits.filter(h => h.file === helper), [], `${helper} is the helper and may name timeout`);
    assert.ok(hits.some(h => h.file === other && h.rule === 'bare-timeout' && h.line === 3), `${other} must be reported for its bare timeout call: ${JSON.stringify(hits)}`);
  }
});

test('A15: lint-portability reports none of the forms that work on macOS too', t => {
  const forms = [
    String.raw`tr -d '\r' < "$file"`,
    String.raw`awk -F'\t' '{ print $1 }' "$file"`,
    String.raw`IFS=$'\t' read -r a b <<<"$line"`,
    String.raw`printf 'a\tb\n'`,
    String.raw`jq -r '[.a, .b] | join("\t")' "$file"`,
    String.raw`jq -n '"a\tb"'`,
    '"$DFORGE_TIMEOUT" 5 cmd',
    '"$DAGENTS_TIMEOUT" 5 cmd',
  ];
  for (const plugin of PLUGINS) {
    for (const line of forms) {
      const { status, hits, out } = lintFixture(t, { [`plugins/${plugin}/scripts/ok.sh`]: script(line) });
      assert.deepEqual(hits, [], `${plugin}: ${line} must not be reported: ${out}`);
      assert.equal(status, 0, `${plugin}: ${line} must pass the lint`);
    }
  }
});

test('A16: the repository validates, lints clean, and no shipped script carries a portability exemption', () => {
  const validate = spawnSync(process.execPath, [join(ROOT, 'scripts/validate-repository.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 120000, env: cleanEnv() });
  assert.equal(validate.status, 0, `validate-repository: ${validate.stdout}${validate.stderr}`);
  const lint = spawnSync(process.execPath, [LINT], { cwd: ROOT, encoding: 'utf8', timeout: 120000, env: cleanEnv() });
  assert.equal(lint.status, 0, `lint-portability: ${lint.stdout}${lint.stderr}`);
  assert.equal(lint.stdout.trim(), '');
  const exempt = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(path); }
      else if (entry.isFile() && /portability: ok/.test(readFileSync(path, 'utf8'))) exempt.push(path.slice(ROOT.length));
    }
  };
  for (const plugin of readdirSync(join(ROOT, 'plugins'))) {
    for (const sub of ['scripts', 'skills']) if (existsSync(join(ROOT, 'plugins', plugin, sub))) walk(join(ROOT, 'plugins', plugin, sub));
  }
  assert.deepEqual(exempt, [], 'a shipped script carries a "portability: ok" exemption');
});

// --- A17: validate.yml's macos job ---
const jobBlock = name => new RegExp(`\\n  ${name}:\\n((?:    .*\\n|\\n)+)`).exec(yml)?.[1] ?? '';
const macos = jobBlock('macos');
const steps = macos.split(/\n {6}- /).slice(1).map(step => `- ${step}`);
const runOf = step => {
  const lines = step.split('\n');
  const at = lines.findIndex(line => /^ {8}run:/.test(line));
  if (at < 0) return null;
  const inline = /^ {8}run:[ \t]+(?!\|[ \t]*$)(\S.*)$/.exec(lines[at]);
  if (inline) return inline[1];
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() !== '' && !/^ {10}/.test(line)) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
};
const stepWith = needle => steps.find(step => (runOf(step) ?? '').includes(needle));
const shellOf = step => (/^ {8}shell:\s*(\S+)/m.exec(step)?.[1] === 'bash' ? ['-eo', 'pipefail'] : ['-e']);

test('A17: the macos job runs on macos-15 on every push and pull request', t => {
  assert.notEqual(macos, '', 'validate.yml has a macos job');
  assert.match(macos, /^ {4}runs-on: macos-15$/m);
  assert.match(macos, /^ {4}needs: scope$/m);
  assert.match(macos, /^ {4}if: needs\.scope\.outputs\.run == 'true'$/m);
  assert.doesNotMatch(macos, /continue-on-error/);
  assert.match(yml, /^ {2}push:\n {4}branches: \[main\]/m);
  assert.match(yml, /^ {2}pull_request:/m);
  for (const event of ['push', 'pull_request']) {
    const dir = scratch(t, 'macqa-scope-');
    const output = join(dir, 'out');
    writeFileSync(output, '');
    const run = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-scope.mjs'), 'plan'], {
      encoding: 'utf8', timeout: 60000,
      env: cleanEnv({ EVENT: event, GITHUB_OUTPUT: output, SHA: 'a'.repeat(40), REPOSITORY: 'o/r' }),
    });
    assert.equal(run.status, 0, `${event}: ${run.stdout}${run.stderr}`);
    assert.match(readFileSync(output, 'utf8'), /^run=true$/m, `${event} sets run=true, so the macos job runs`);
  }
});

test('A17: the macos job puts /bin/bash first on PATH and fails unless bash is 3.2 and sed is not GNU', { skip: process.platform === 'win32' && 'runs the macos job steps under /bin/bash; the validate job runs it on Linux and the macos job is A17 itself' }, t => {
  const putFirst = stepWith('GITHUB_PATH');
  const assertStep = stepWith('sed --version');
  assert.ok(putFirst, 'a step adds a bash directory to PATH');
  assert.ok(assertStep, 'a step checks sed --version');
  assert.ok(steps.indexOf(putFirst) < steps.indexOf(assertStep), 'PATH is set before it is checked');
  for (const name of ['tests/dforge/macos-smoke.test.sh', 'tests/dagents/macos-smoke.test.sh']) {
    assert.ok(steps.indexOf(assertStep) < steps.indexOf(stepWith(name)), `${name} runs after the check`);
  }

  // The step that puts bash first leaves a directory whose bash is /bin/bash.
  const home = scratch(t, 'macqa-home-');
  const runnerTemp = join(home, 'runner');
  mkdirSync(runnerTemp);
  const githubPath = join(home, 'github-path');
  writeFileSync(githubPath, '');
  const put = spawnSync('/bin/bash', [...shellOf(putFirst), '-c', runOf(putFirst)], {
    encoding: 'utf8', timeout: 60000, cwd: home,
    env: cleanEnv({ HOME: home, RUNNER_TEMP: runnerTemp, GITHUB_PATH: githubPath, GIT_CONFIG_GLOBAL: join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }),
  });
  assert.equal(put.status, 0, `${put.stdout}${put.stderr}`);
  const dirs = readFileSync(githubPath, 'utf8').split('\n').filter(Boolean);
  assert.equal(dirs.length, 1);
  assert.equal(realpathSync(join(dirs[0], 'bash')), realpathSync('/bin/bash'));

  // The check, run with each combination of bash and sed that a runner could have.
  const check = (t2, { bash, sedGnu }) => {
    const bin = scratch(t2, 'macqa-bin-');
    writeFileSync(join(bin, 'bash'), `#!/bin/sh\nif [ "$1" = --version ]; then echo "GNU bash, version ${bash}-release"; exit 0; fi\nexec /bin/bash "$@"\n`);
    const realSed = spawnSync('sh', ['-c', 'command -v sed'], { encoding: 'utf8' }).stdout.trim();
    writeFileSync(join(bin, 'sed'), `#!/bin/sh\nif [ "$1" = --version ]; then ${sedGnu ? 'echo "sed (GNU sed) 4.9"; exit 0' : 'echo "sed: illegal option -- -" >&2; exit 1'}; fi\nexec ${realSed} "$@"\n`);
    chmodSync(join(bin, 'bash'), 0o755);
    chmodSync(join(bin, 'sed'), 0o755);
    return spawnSync('/bin/bash', [...shellOf(assertStep), '-c', runOf(assertStep)], {
      encoding: 'utf8', timeout: 60000, env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` }),
    });
  };
  assert.equal(check(t, { bash: '3.2.57(1)', sedGnu: false }).status, 0, 'bash 3.2 and BSD sed pass');
  assert.notEqual(check(t, { bash: '5.2.26(1)', sedGnu: false }).status, 0, 'bash 5 fails the job');
  assert.notEqual(check(t, { bash: '3.2.57(1)', sedGnu: true }).status, 0, 'a sed that answers --version fails the job');
});

test('A17: the macos job fails when either smoke suite fails', { skip: process.platform === 'win32' && 'runs the macos job steps under /bin/bash; the validate job runs it on Linux' }, t => {
  for (const plugin of PLUGINS) {
    const name = `tests/${plugin}/macos-smoke.test.sh`;
    const step = stepWith(name);
    assert.ok(step, `a step runs ${name}`);
    assert.doesNotMatch(step, /continue-on-error/);
    for (const [code, ok] of [[1, false], [0, true]]) {
      const dir = scratch(t, 'macqa-smoke-');
      mkdirSync(join(dir, 'tests', plugin), { recursive: true });
      writeFileSync(join(dir, name), `exit ${code}\n`);
      const run = spawnSync('/bin/bash', [...shellOf(step), '-c', runOf(step)], { cwd: dir, encoding: 'utf8', timeout: 60000, env: cleanEnv() });
      assert.equal(run.status === 0, ok, `${name} exiting ${code}: the step exited ${run.status}`);
    }
  }
});
