import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SCRIPT = fileURLToPath(new URL('../scripts/ci-scope.mjs', import.meta.url));
const CHECK_TWINS = fileURLToPath(new URL('../scripts/check-twins.mjs', import.meta.url));

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-scope-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  const commit = (file, subject) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), `${subject}\n`);
    git('add', '--', file);
    git('commit', '-q', '-m', subject);
    return git('rev-parse', 'HEAD');
  };
  let n = 0;
  const gh = (runs, fail = false) => {
    const file = join(dir, `gh-${++n}.cjs`);
    writeFileSync(file, fail
      ? 'process.stderr.write("HTTP 403: Resource not accessible\\n"); process.exit(1);'
      : `process.stdout.write(${JSON.stringify(JSON.stringify(runs))});`);
    return file;
  };
  const plan = env => {
    const out = join(dir, `out-${++n}`);
    writeFileSync(out, '');
    const result = spawnSync(process.execPath, [SCRIPT, 'plan'], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT ?? '', GITHUB_OUTPUT: out, REPOSITORY: 'o/r', REF: 'refs/heads/main', ...env } });
    const outputs = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    return { status: result.status, notice: result.stdout.split('\n').filter(line => line.startsWith('::notice::')), outputs };
  };
  return { repo, commit, gh, plan };
}
const full = sha => ({ databaseId: 11, displayTitle: 'Validate marketplace (full)', headSha: sha });
const slice = sha => ({ databaseId: 12, displayTitle: 'Validate marketplace (slice)', headSha: sha });
const SHARDS = JSON.stringify(Array.from({ length: 3 }, (_, i) => i + 1));
const LINUX = { linux: '["1/3","2/3","3/3"]', linux_mod: '["1/3","2/3","3/3"]', linux_dagents: '["1/2","2/2"]' };

test('a push and a pull request run the slice', t => {
  const { commit, gh, plan } = scratch(t);
  const before = commit('a.txt', 'feat: a');
  const sha = commit('b.txt', 'feat: b');
  for (const [EVENT, env, twins] of [['push', { BEFORE: before }, `judge:${before}`], ['pull_request', { REF: 'refs/pull/7/merge', BASE_SHA: before }, `judge:${before}`]]) {
    const r = plan({ EVENT, SHA: sha, CI_SCOPE_GH: gh([]), ...env });
    assert.equal(r.status, 0);
    assert.deepEqual(r.outputs, { scope: 'slice', run: 'true', windows: '["slice"]', ...LINUX, last_full: '', twins }, EVENT);
    assert.equal(r.notice.length, 1);
  }
});

test('a dispatch is full unless it asks for the slice', t => {
  const { commit, gh, plan } = scratch(t);
  const sha = commit('a.txt', 'feat: a');
  assert.equal(plan({ EVENT: 'workflow_dispatch', SCOPE_INPUT: 'slice', SHA: sha, CI_SCOPE_GH: gh([]) }).outputs.scope, 'slice');
  const r = plan({ EVENT: 'workflow_dispatch', SCOPE_INPUT: '', SHA: sha, CI_SCOPE_GH: gh([full(sha)]) });
  assert.deepEqual(r.outputs, { scope: 'full', run: 'true', windows: SHARDS, ...LINUX, last_full: sha, twins: `judge:${sha}` }, 'a full dispatch never skips');
});

test('a full run names the last green full run for dagents-changes, or none when it cannot', t => {
  const { commit, gh, plan } = scratch(t);
  const base = commit('a.txt', 'feat: a');
  const head = commit('b.txt', 'fix: b');
  for (const EVENT of ['workflow_dispatch', 'schedule']) {
    assert.equal(plan({ EVENT, SHA: head, CI_SCOPE_GH: gh([slice(head), full(base)]) }).outputs.last_full, base, EVENT);
    assert.equal(plan({ EVENT, SHA: head, CI_SCOPE_GH: gh([slice(head)]) }).outputs.last_full, '', `${EVENT}: no full run`);
    assert.equal(plan({ EVENT, SHA: head, CI_SCOPE_GH: gh([], true) }).outputs.last_full, '', `${EVENT}: lookup failed`);
  }
});

test('a scheduled run skips a commit the last full run validated', t => {
  const { commit, gh, plan } = scratch(t);
  const sha = commit('a.txt', 'feat: a');
  const r = plan({ EVENT: 'schedule', SHA: sha, CI_SCOPE_GH: gh([slice('0'.repeat(40)), full(sha)]) });
  assert.equal(r.outputs.run, 'false');
  assert.match(r.notice[0], /11/);
});

test('a scheduled run skips when only release commits follow the last full run', t => {
  const { commit, gh, plan } = scratch(t);
  const base = commit('plugins/foo/lib.mjs', 'feat(foo): x');
  commit('plugins/foo/.claude-plugin/plugin.json', 'chore(foo): release 1.2.0');
  const head = commit('plugins/foo/.codex-plugin/plugin.json', 'chore(foo): release 1.2.1');
  assert.equal(plan({ EVENT: 'schedule', SHA: head, CI_SCOPE_GH: gh([full(base)]) }).outputs.run, 'false');
});

test('a scheduled run proceeds on a real change, no earlier run, an unknown commit or a failed lookup', t => {
  const { commit, gh, plan } = scratch(t);
  const base = commit('a.txt', 'feat: a');
  const sneaky = commit('plugins/foo/lib.mjs', 'chore(foo): release 9.9.9');
  const head = commit('b.txt', 'fix: b');
  for (const [name, file] of [['a real change', gh([full(base)])], ['a release subject touching code', gh([full(base)])], ['no earlier full run', gh([slice(base)])], ['an unknown commit', gh([full('f'.repeat(40))])]]) {
    const sha = name === 'a release subject touching code' ? sneaky : head;
    const r = plan({ EVENT: 'schedule', SHA: sha, CI_SCOPE_GH: file });
    const { last_full: _, twins: __, ...outputs } = r.outputs;
    assert.deepEqual(outputs, { scope: 'full', run: 'true', windows: SHARDS, ...LINUX }, name);
  }
  const failed = plan({ EVENT: 'schedule', SHA: head, CI_SCOPE_GH: gh([], true) });
  assert.equal(failed.outputs.run, 'true');
  assert.match(failed.notice[0], /HTTP 403/);
});

test('A6: plan emits the twins range', t => {
  const { commit, gh, plan } = scratch(t);
  const F = commit('a.txt', 'feat: a');
  const X = commit('b.txt', 'feat: b');
  const head = commit('c.txt', 'fix: c');
  const green = gh([slice(head), full(F)]);
  const none = gh([slice(head)]);
  for (const [name, env, twins] of [
    ['a push of main with a green full run', { EVENT: 'push', BEFORE: X, CI_SCOPE_GH: green }, `judge:${F}`],
    ['a schedule with a green full run', { EVENT: 'schedule', CI_SCOPE_GH: green }, `judge:${F}`],
    ['a slice dispatch of main with from', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'slice', FROM: X, CI_SCOPE_GH: green }, `judge:${X}`],
    ['a full dispatch of main with from', { EVENT: 'workflow_dispatch', FROM: X, CI_SCOPE_GH: green }, `judge:${X}`],
    ['a pull request', { EVENT: 'pull_request', REF: 'refs/pull/7/merge', BASE_SHA: X, CI_SCOPE_GH: green }, `judge:${X}`],
    ['a push of main with no green full run', { EVENT: 'push', BEFORE: X, CI_SCOPE_GH: none }, `judge:${X}`],
    ['a schedule with no green full run', { EVENT: 'schedule', CI_SCOPE_GH: none }, 'skip'],
    ['a dispatch of main with no from and no green full run', { EVENT: 'workflow_dispatch', CI_SCOPE_GH: none }, 'skip'],
    ['a dispatch off main with no from', { EVENT: 'workflow_dispatch', REF: 'refs/heads/feature', CI_SCOPE_GH: green }, 'skip'],
    ['a dispatch off main with from', { EVENT: 'workflow_dispatch', REF: 'refs/heads/feature', FROM: X, CI_SCOPE_GH: green }, `judge:${X}`],
  ]) {
    const r = plan({ SHA: head, ...env });
    assert.equal(r.status, 0, name);
    assert.equal(r.outputs.twins, twins, name);
  }
});

test('A20: a lookup error fails twins', t => {
  const { commit, gh, plan } = scratch(t);
  const before = commit('a.txt', 'feat: a');
  const sha = commit('b.txt', 'feat: b');
  for (const EVENT of ['push', 'schedule']) {
    const r = plan({ EVENT, SHA: sha, BEFORE: before, CI_SCOPE_GH: gh([], true) });
    assert.equal(r.status, 0, EVENT);
    assert.equal(r.outputs.twins, 'fail:last green full run lookup failed (HTTP 403: Resource not accessible)', EVENT);
  }
});

test('A19: a later push re-judges an unpaired change', t => {
  const { repo, commit, gh, plan } = scratch(t);
  commit('plugins/dagents/scripts/lib/core/session.mjs', 'feat: session module');
  const F = commit('plugins/dagents/scripts/lib/session-live.sh', 'feat: session shell');
  const S = commit('plugins/dagents/scripts/lib/session-live.sh', 'fix: shell only');
  const U = commit('README.md', 'docs: unrelated');
  const r = plan({ EVENT: 'push', SHA: U, BEFORE: S, CI_SCOPE_GH: gh([full(F)]) });
  assert.equal(r.outputs.twins, `judge:${F}`);
  const checkTwins = (from, to) => spawnSync(process.execPath, [CHECK_TWINS, from, to], { cwd: repo, encoding: 'utf8' });
  const judged = checkTwins(F, U);
  assert.equal(judged.status, 1, judged.stdout + judged.stderr);
  assert.match(judged.stdout, /plugins\/dagents\/scripts\/lib\/session-live\.sh changed without/);
  assert.equal(checkTwins(S, U).status, 0, 'the pushed range alone misses the earlier change');
});

test('A14: a push to main names the last green full run', t => {
  const { commit, gh, plan } = scratch(t);
  const before = commit('a.txt', 'feat: a');
  const sha = commit('b.txt', 'feat: b');
  const push = (lookup, env = {}) => plan({ EVENT: 'push', SHA: sha, BEFORE: before, CI_SCOPE_GH: lookup, ...env }).outputs;
  const found = push(gh([slice(sha), full('abc123')]));
  assert.equal(found.scope, 'slice');
  assert.equal(found.last_full, 'abc123', 'a green full run');
  assert.equal(push(gh([slice(sha)])).last_full, '', 'no green full run');
  assert.equal(push(gh([], true)).last_full, '', 'a lookup error');
  assert.equal(push(gh([full('abc123')]), { REF: 'refs/heads/feature' }).last_full, '', 'a push off main');
});

test('plan without EVENT or GITHUB_OUTPUT is a usage error', () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'plan'], { encoding: 'utf8', env: { PATH: process.env.PATH } }).status, 2);
});

const JOBS = ['scope', 'validate', 'validate-shards', 'validate-dforge-mod', 'dagents-changes', 'twins', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos'];
const needs = (over = {}, drop = []) => JSON.stringify(Object.fromEntries(JOBS.filter(job => !drop.includes(job)).map(job => [job, { result: over[job] ?? 'success', outputs: {} }])));
const release = env => spawnSync(process.execPath, [SCRIPT, 'release'], { encoding: 'utf8', env: { PATH: process.env.PATH, SCOPE: 'full', REF: 'refs/heads/main', ...env } });

test('release: a full run of main where every job passed releases', () => {
  assert.equal(release({ NEEDS: needs() }).status, 0);
});

test('release: every shard job must pass', () => {
  for (const job of ['validate-shards', 'validate-dforge-mod', 'validate-dagents-shards']) {
    for (const [name, over, drop] of [
      ['a shard failed', { [job]: 'failure' }, []],
      ['a shard skipped', { [job]: 'skipped' }, []],
      ['a shard missing', {}, [job]],
    ]) {
      const r = release({ NEEDS: needs(over, drop) });
      assert.equal(r.status, 1, `${job}: ${name}`);
      assert.match(r.stdout, new RegExp(` ${job} is `), `${job}: ${name}`);
    }
  }
});

test('release: dagents\' Windows shards may be skipped only where dagents-changes found no change', () => {
  const withDagents = (result, dagents) => {
    const all = JSON.parse(needs({ 'windows-dagents': result }));
    if (dagents !== undefined) all['dagents-changes'].outputs = { dagents };
    return JSON.stringify(all);
  };
  assert.equal(release({ NEEDS: withDagents('skipped', 'false') }).status, 0, 'unchanged dagents, shards skipped');
  for (const [name, result, dagents] of [['changed dagents, shards skipped', 'skipped', 'true'], ['no answer, shards skipped', 'skipped', undefined], ['unchanged dagents, shards failed', 'failure', 'false']]) {
    const r = release({ NEEDS: withDagents(result, dagents) });
    assert.equal(r.status, 1, name);
    assert.match(r.stdout, /windows-dagents is /, name);
  }
});

test('release: another ref, or any job of a full run not passing, does not', () => {
  const cases = [
    ['a branch', { REF: 'refs/heads/feature', NEEDS: needs() }],
    ['validate failed', { NEEDS: needs({ validate: 'failure' }) }],
    ['a Windows shard cancelled', { NEEDS: needs({ windows: 'cancelled' }) }],
    ['dagents skipped', { NEEDS: needs({ 'validate-dagents': 'skipped' }) }],
    ['windows-dagents missing', { NEEDS: needs({}, ['windows-dagents']) }],
    ['macos failed', { NEEDS: needs({ macos: 'failure' }) }],
    ['macos missing', { NEEDS: needs({}, ['macos']) }],
  ];
  for (const [name, env] of cases) {
    const r = release(env);
    assert.equal(r.status, 1, name);
    assert.ok(r.stdout.trim().length > 0, `${name}: says why`);
  }
  assert.equal(release({ NEEDS: 'not json' }).status, 2);
});

// A push slice: windows-dagents never runs, and the dagents Linux jobs run only
// when dagents-changes found a change.
const sliceNeeds = (dagents, over = {}) => {
  const all = JSON.parse(needs({ 'windows-dagents': 'skipped', ...(dagents === 'false' ? { 'validate-dagents': 'skipped', 'validate-dagents-shards': 'skipped' } : {}), ...over }));
  all['dagents-changes'].outputs = { dagents };
  return JSON.stringify(all);
};
const lastFull = (conclusion, sha = 'f'.repeat(40)) => ({ databaseId: 31, displayTitle: 'Validate marketplace (full)', headSha: sha, conclusion });
const sliceRelease = (t, runs, env = {}) => {
  const { gh } = scratch(t);
  return release({ SCOPE: 'slice', REPOSITORY: 'o/r', CI_SCOPE_GH: runs === 'fail' ? gh([], true) : gh(runs), NEEDS: sliceNeeds('true'), ...env });
};

test('release: a green slice of main releases when the last full run passed', t => {
  const r = sliceRelease(t, [{ ...lastFull('failure'), displayTitle: 'Validate marketplace (slice)' }, lastFull('success')]);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(sliceRelease(t, [lastFull('success')], { NEEDS: sliceNeeds('false') }).status, 0, 'dagents unchanged, its Linux jobs skipped');
});

test('release: a failed last full run holds a green slice back, naming the run', t => {
  const r = sliceRelease(t, [lastFull('failure', 'abcdef1'.padEnd(40, '0')), lastFull('success')]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /No release: full run 31 on abcdef1 failed; the next green full run releases\./);
});

test('release: a cancelled full run does not hide the red one behind it, and a slice needs a green one', t => {
  const runs = (...conclusions) => conclusions.map((conclusion, i) => ({ ...lastFull(conclusion, `${9 - i}`.repeat(40)), databaseId: 39 - i }));
  for (const [conclusions, why] of [
    [['cancelled', 'failure', 'success'], 'full run 38 on 8888888 failed'],
    [['cancelled', 'cancelled', 'timed_out', 'success'], 'full run 37 on 7777777 timed out'],
    [['timed_out', 'success'], 'full run 39 on 9999999 timed out'],
    [['startup_failure', 'success'], 'full run 39 on 9999999 did not start'],
    [['cancelled'], 'no full run among the last 50 runs of main passed or failed'],
    [[], 'no full run among the last 50 runs of main passed or failed'],
  ]) {
    const r = sliceRelease(t, runs(...conclusions));
    assert.equal(r.status, 1, `${conclusions}: ${r.stdout}`);
    assert.equal(r.stdout.trim(), `No release: ${why}; the next green full run releases.`, `${conclusions}`);
  }
  for (const conclusions of [['cancelled', 'success', 'failure'], ['stale', 'success']]) {
    const r = sliceRelease(t, runs(...conclusions));
    assert.equal(r.status, 0, `${conclusions}: ${r.stdout}`);
  }
});

test('release: a slice whose full-run lookup fails does not release', t => {
  const r = sliceRelease(t, 'fail');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /No release: .*HTTP 403/);
});

test('release: a slice needs its dagents Linux jobs unless dagents is unchanged', t => {
  for (const [name, needsJson, job] of [
    ['changed dagents, its jobs skipped', sliceNeeds('true', { 'validate-dagents': 'skipped' }), 'validate-dagents'],
    ['no answer, its jobs skipped', sliceNeeds(undefined, { 'validate-dagents': 'skipped', 'validate-dagents-shards': 'skipped' }), 'validate-dagents'],
    ['the Windows slice failed', sliceNeeds('true', { windows: 'failure' }), 'windows'],
    ['macos failed', sliceNeeds('true', { macos: 'failure' }), 'macos'],
    ['dagents unchanged, and the shards of the mod skipped', sliceNeeds('false', { 'validate-dforge-mod': 'skipped' }), 'validate-dforge-mod'],
  ]) {
    const r = sliceRelease(t, [lastFull('success')], { NEEDS: needsJson });
    assert.equal(r.status, 1, name);
    assert.match(r.stdout, new RegExp(`${job} is `), name);
  }
});

test('release: a slice on any ref but main does not', t => {
  for (const REF of ['refs/heads/feature', 'refs/pull/7/merge', '']) assert.equal(sliceRelease(t, [lastFull('success')], { REF }).status, 1, REF);
});

const WORKFLOW = fileURLToPath(new URL('../.github/workflows/validate.yml', import.meta.url));
// The top-level block of KEY at INDENT spaces: its line and every deeper one.
const block = (text, key, indent) => {
  const lines = text.split('\n');
  const start = lines.findIndex(line => line === `${' '.repeat(indent)}${key}:`);
  if (start < 0) return '';
  const end = lines.findIndex((line, i) => i > start && line.trim() !== '' && line.length - line.trimStart().length <= indent);
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
};

test('the workflow titles a record dispatch (record)', async () => {
  const text = readFileSync(WORKFLOW, 'utf8');
  const { RUN_TITLES } = await import('../scripts/ci-scope.mjs');
  assert.equal(RUN_TITLES.record, `${/^name: (.*)$/m.exec(text)[1]} (record)`);
  const inputs = block(block(text, 'workflow_dispatch', 2), 'inputs', 4);
  const record = block(inputs, 'record', 6);
  assert.ok(record, 'workflow_dispatch.inputs.record exists');
  assert.match(record, /^ {8}type: boolean$/m);
  assert.match(record, /^ {8}default: false$/m);
  const runName = /^run-name: (.*)$/m.exec(text)[1];
  // The expression uses only what JavaScript reads the same way: &&, ||, ==,
  // != and single-quoted strings.
  const expression = /^[^$]* \(\$\{\{ (.*) \}\}\)$/.exec(runName);
  assert.ok(expression, `run-name is one expression in the title: ${runName}`);
  const kind = new Function('inputs', 'github', `return ${expression[1]};`);
  for (const [inputs, event, want] of [
    [{ record: true, scope: 'full' }, 'workflow_dispatch', 'record'],
    [{ record: true, scope: 'slice' }, 'workflow_dispatch', 'record'],
    [{ record: false, scope: 'full' }, 'workflow_dispatch', 'full'],
    [{ record: false, scope: 'slice' }, 'workflow_dispatch', 'slice'],
    [{}, 'schedule', 'full'],
    [{}, 'push', 'slice'],
  ]) assert.equal(kind(inputs, { event_name: event }), want, `${event} ${JSON.stringify(inputs)}`);
  const releaseIf = /^ {4}if: (.*)$/m.exec(block(block(text, 'jobs', 0), 'release', 2));
  assert.ok(releaseIf, 'the release job has an if');
  assert.match(releaseIf[1], /!inputs\.record\b/);
});

test('A5: a failed twins blocks a slice release', t => {
  const failed = sliceRelease(t, [lastFull('success')], { NEEDS: sliceNeeds('true', { twins: 'failure' }) });
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout.trim(), 'No release: twins is failure, not success.');
  for (const result of ['cancelled', undefined]) {
    const all = JSON.parse(sliceNeeds('true'));
    if (result) all.twins.result = result; else delete all.twins;
    assert.equal(sliceRelease(t, [lastFull('success')], { NEEDS: JSON.stringify(all) }).status, 1, `twins ${result ?? 'missing'}`);
  }
  assert.equal(sliceRelease(t, [lastFull('success')], { NEEDS: sliceNeeds('true', { twins: 'skipped' }) }).status, 0, 'a skipped twins');
  assert.equal(release({ NEEDS: needs({ twins: 'skipped' }) }).status, 0, 'a skipped twins in a full run');
  const releaseNeeds = /^ {4}needs: \[(.*)\]$/m.exec(block(block(readFileSync(WORKFLOW, 'utf8'), 'jobs', 0), 'release', 2));
  assert.ok(releaseNeeds && releaseNeeds[1].split(/,\s*/).includes('twins'), 'the release job needs twins');
});

test('a record run is never the last full run', t => {
  const record = { databaseId: 41, displayTitle: 'Validate marketplace (record)', headSha: 'e'.repeat(40), conclusion: 'success' };
  const r = sliceRelease(t, [record, lastFull('failure', 'abcdef1'.padEnd(40, '0'))]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /No release: full run 31 on abcdef1 failed/);
  const { commit, gh, plan } = scratch(t);
  const sha = commit('a.txt', 'feat: a');
  const nightly = plan({ EVENT: 'schedule', SHA: sha, CI_SCOPE_GH: gh([{ ...record, headSha: sha }]) });
  assert.equal(nightly.outputs.run, 'true', 'a nightly does not skip a commit only a record run saw');
  assert.equal(nightly.outputs.last_full, '');
});
