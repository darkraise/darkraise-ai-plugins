import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as I from '../../../plugins/dforge/scripts/lib/core/in-flight.mjs';
import * as PF from '../../../plugins/dforge/scripts/lib/core/preflight.mjs';
import { canonical, caseEnv, FIXED_NOW, HOSTS, REPO_ROOT, runBatch, twins, VERSION } from './shell-diff.mjs';

const win32 = process.platform === 'win32';
const slash = (p) => (win32 ? p.replace(/\\/g, '/') : p);
const PLUGIN = slash(fileURLToPath(new URL('../../../plugins/dforge', import.meta.url)));
const LIB = `${PLUGIN}/scripts/lib`;

// Every lib/in-flight.sh and lib/preflight.sh function the inventory places
// in in-flight.mjs or preflight.mjs.
const FUNCTIONS = `inflight_mtime inflight_idle inflight_scan inflight_text inflight_list inflight_source inflight_since
_preflight_space _preflight_first preflight_run`.split(/\s+/);

const NOW = FIXED_NOW;
const SID = 's-flight';
let tmp;
let BASE;
let TP;
const F = {};
const covered = new Set();

const write = (file, text, mtime) => {
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, mtime ?? NOW, mtime ?? NOW);
};
const GIT_DATES = { GIT_AUTHOR_DATE: `@${FIXED_NOW} +0000`, GIT_COMMITTER_DATE: `@${FIXED_NOW} +0000` };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_DATES } }).trim();

// Transcript entries as Claude Code records them.
const use = (id, description, input = {}) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Agent', input: { description, ...input } }] } });
const result = (id, content, timestamp) => ({ type: 'user', ...(timestamp === undefined ? {} : { timestamp }), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
const note = (body) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt: `<task-notification>\n${body}</task-notification>` } });
const notify = (id, status, extra = '') => note(`<task-id>x</task-id>\n<tool-use-id>${id}</tool-use-id>\n<output-file>/tmp/x.output</output-file>\n<status>${status}</status>\n${extra}`);
const LINGER = '<note>This agent stopped with background work of its own still running. It may resume on its own when that work completes or reports.</note>\n';
const agent = (use_, id, file = '') => result(use_, `Async agent launched successfully.\nagentId: ${id} (internal ID)${file ? `\noutput_file: ${file}` : ''}`);
const shell = (use_, id, file, ts) => result(use_, `Command running in background with ID: ${id}. Output is being written to: ${file}.`, ts);
const line = (e) => (typeof e === 'string' ? e : JSON.stringify(e));

function inProcess(cwd, env, fn) {
  const saved = { ...process.env };
  const savedCwd = process.cwd();
  const reset = (to) => {
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, to);
  };
  let stderr = '';
  const write2 = process.stderr.write;
  process.stderr.write = (chunk) => {
    stderr += chunk;
    return true;
  };
  reset({ ...env, PWD: cwd });
  process.chdir(cwd);
  try {
    return { value: fn(), stderr };
  } finally {
    process.chdir(savedCwd);
    reset(saved);
    process.stderr.write = write2;
  }
}

before(() => {
  tmp = slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/inflight-`)));
  const home = `${tmp}/home`;
  TP = `${tmp}/${SID}.jsonl`;
  write(`${home}/.claude/dforge/sessions/by-id/${SID}.json`, JSON.stringify({ session_id: SID, transcript_path: TP }));
  write(`${home}/.claude/dforge/sessions/by-id/s-gone.json`, JSON.stringify({ session_id: 's-gone', transcript_path: `${tmp}/gone.jsonl` }));
  F.out = `${tmp}/out`;
  write(`${F.out}/b9.output`, 'x\n', NOW - 600);
  write(`${F.out}/future.output`, 'x\n', NOW + 600);
  write(`${tmp}/${SID}/subagents/agent-a5.jsonl`, '{}\n', NOW - 170);
  fs.symlinkSync(`${F.out}/b9.output`, `${F.out}/link.output`);
  fs.symlinkSync(`${F.out}/none`, `${F.out}/dangling.output`);
  // BSD date -r prints a dangling link's own mtime.
  fs.lutimesSync(`${F.out}/dangling.output`, NOW, NOW);
  fs.utimesSync(F.out, NOW, NOW);
  F.outside = `${tmp}/outside`;
  fs.mkdirSync(F.outside);
  BASE = caseEnv({ HOME: home, DFORGE_NOW: String(NOW), TZ: 'EST5EDT', CLAUDE_CODE_SESSION_ID: SID });
});

after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

// The values a case's result holds that differ from one run to the next.
const CTX = () => ({ tmp, home: BASE.HOME, host: HOSTS, version: VERSION, root: REPO_ROOT });
const T = twins(import.meta.url, [`${LIB}/in-flight.sh`]);

// ---- in-flight --------------------------------------------------------------

// The trusted session state file and its turn stamp, or none.
function stateFile(launches, { stale = false } = {}) {
  const dir = `${BASE.HOME}/.claude/dforge/sessions`;
  fs.rmSync(`${dir}/state`, { recursive: true, force: true });
  fs.rmSync(`${dir}/turns/${SID}`, { force: true });
  if (launches === null) return;
  write(`${dir}/turns/${SID}`, '', NOW - 100);
  write(`${dir}/state/${SID}.json`, JSON.stringify({ session: SID, partial: false, updated: (NOW - (stale ? 200 : 50)) * 1000, launches }));
}

function since(text) {
  const f = `${BASE.HOME}/.claude/dforge/sessions/turns/${SID}.since`;
  if (text === null) fs.rmSync(f, { force: true });
  else write(f, text);
}

// scripts/in-flight and inFlight() on the same transcript, environment and
// working directory: stdout, stderr and status equal.
function same(name, entries, { env = {}, cwd = F.outside, args = [], plugin = PLUGIN, mod = I, map = (s) => s } = {}) {
  if (entries !== null) fs.writeFileSync(TP, entries.map((e) => `${line(e)}\n`).join(''));
  const full = { ...BASE, ...env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete full[k];
  const sh = spawnSync('bash', [`${plugin}/scripts/in-flight`, ...args], { cwd, env: { ...full, PWD: cwd }, encoding: 'utf8', timeout: 60000 });
  const node = inProcess(cwd, full, () => mod.inFlight(args));
  const out = node.value.lines.map((l) => `${l}\n`).join('');
  assert.deepEqual(canonical({ stdout: out, stderr: node.stderr, status: node.value.status }, CTX()), canonical({ stdout: sh.stdout, stderr: map(sh.stderr), status: sh.status }, CTX()), name);
  return out;
}

test('diff: in-flight over transcripts', () => {
  stateFile(null);
  since(null);
  const launch = [use('toolu_impl', 'Implement task 3'), agent('toolu_impl', 'a3')];
  const linger = [...launch, notify('toolu_impl', 'completed', LINGER)];
  const quoted = [...linger, result('toolu_grep', '<task-notification><tool-use-id>toolu_impl</tool-use-id><status>completed</status></task-notification>')];
  const final = [...quoted, note('<task-id>a3</task-id>\n<status>completed</status>\n')];
  const sh = [use('toolu_sh', 'Run the suite', { command: 'npm test' }), shell('toolu_sh', 'b9', `${F.out}/b9.output`, '2026-01-05T03:04:05.123Z')];
  const stop = { message: 'Successfully stopped task: b9 (Run the suite)', task_id: 'b9' };
  assert.match(same('nothing launched', []), /nothing this session started/);
  assert.match(same('a running agent', launch), /^- agent a3 - idle - Implement task 3$/m);
  same('a reported agent with work left', linger);
  same('a quoted notification', quoted);
  assert.match(same('a final notification by task id', final), /nothing/);
  assert.match(same('a shell with its start and idle age', sh), /^- shell b9 22:04 idle 10m Run the suite$/m);
  same('a stopped shell', [...sh, result('toolu_stop', JSON.stringify(stop))]);
  same('a moved shell, one no longer tracked and a killed one', [
    use('toolu_t', 'Long build', { command: 'make' }),
    result('toolu_t', 'Command did not complete within its 120s timeout and was moved to the background (ID: b11). Output is being written to: /nonexistent/b11.output'),
    use('toolu_u', 'Gone', { command: 'x' }), shell('toolu_u', 'b12', '/tmp/b12.output'),
    result('toolu_v', '<tool_use_error>No task found with ID: b12</tool_use_error>'),
    use('toolu_w', 'Killed', { command: 'y' }), shell('toolu_w', 'b13', `${F.out}/link.output`),
    result('toolu_x', '{"message":"Successfully killed shell: b13"}'),
    use('toolu_y', 'Dangling', { command: 'z' }), shell('toolu_y', 'b14', `${F.out}/dangling.output`, '2026-01-05T03:04:05Z'),
  ]);
  const a21 = [use('toolu_a21', 'Implement task 7'), agent('toolu_a21', 'a21'), notify('toolu_a21', 'completed'),
    use('toolu_send', 'Fix round 1'), result('toolu_send', '{"success":true,"message":"Resuming agent a21","resumedAgentId":"a21","pin":{"id":"a21"}}')];
  same('a resumed agent', a21);
  same('a resumed agent finishes', [...a21, note('<task-id>a21</task-id>\n<tool-use-id>toolu_send</tool-use-id>\n<status>completed</status>\n')]);
  same('a resume after a stop', [use('toolu_a40', 'Review'), agent('toolu_a40', 'a40'), result('toolu_s40', 'Successfully stopped task: a40'),
    use('toolu_r40', 'Resume'), result('toolu_r40', '{"success":true,"message":"Resuming agent a40","resumedAgentId":"a40"}')]);
  same('a monitor', [use('toolu_m7', 'Watch the deploy'), result('toolu_m7', 'Monitor started (task m7, expires in 30m). You will be notified.')]);
  same('a pending notification, a queued one and user texts', [
    use('toolu_p', 'P'), agent('toolu_p', 'p1'), use('toolu_q', 'Q'), agent('toolu_q', 'q1'), use('toolu_r', 'R'), agent('toolu_r', 'r1'), use('toolu_z', 'Z'), agent('toolu_z', 'z1'),
    notify('toolu_p', 'pending'),
    { type: 'queue-operation', operation: 'enqueue', content: '<task-notification><tool-use-id>toolu_q</tool-use-id><status>killed</status></task-notification>' },
    { type: 'user', message: { content: '<task-notification><task-id>r1</task-id><status>failed</status></task-notification>' } },
    { type: 'user', message: { content: [{ type: 'text', text: '<task-notification>\r\n<task-id>z1</task-id><status>completed</status></task-notification><task-notification><task-id>z1</task-id><status>running</status></task-notification>' }] } },
  ]);
  same('agent idle ages: own transcript and a future file', [use('toolu_a5', 'Five'), agent('toolu_a5', 'a5', `${tmp}/none.output`),
    use('toolu_a6', 'Six'), agent('toolu_a6', 'a6', `${F.out}/future.output`), use('toolu_a7', 'Seven'), agent('toolu_a7', 'a7')]);
  same('services only', [use('toolu_d', 'Serve', { command: 'FOO=1 BAR=x npm run dev' }), shell('toolu_d', 'b20', '/tmp/b20.output'),
    use('toolu_e', 'Tail', { command: '  tail -f log && echo' }), shell('toolu_e', 'b21', '/tmp/b21.output')]);
  same('a timer, services and work', [
    use('toolu_f', 'Wait', { command: 'sleep 300' }), shell('toolu_f', 'b22', '/tmp/b22.output'),
    use('toolu_g', 'Compose', { command: 'docker compose up' }), shell('toolu_g', 'b23', '/tmp/b23.output'),
    use('toolu_h', 'Detached', { command: 'docker compose up -d' }), shell('toolu_h', 'b24', '/tmp/b24.output'),
    use('toolu_i', 'Build', { command: 'npm run build; vite build' }), shell('toolu_i', 'b25', '/tmp/b25.output'),
    use('toolu_j', 'Watch', { command: 'cd x || tsc --watch\nsecond line' }), shell('toolu_j', 'b26', '/tmp/b26.output'),
    use('toolu_k', 'Dash', { command: '-n x' }), shell('toolu_k', 'b27', '/tmp/b27.output'),
    use('toolu_l', 'Padded wait', { command: '  sleep 30  ' }), shell('toolu_l', 'b28', '/tmp/b28.output'),
  ]);
  same('one tool call, two launches', [use('toolu_dup', 'Twice', { command: 'a' }), shell('toolu_dup', 'b50', '/tmp/b50.output'), shell('toolu_dup', 'b51', '/tmp/b51.output')]);
  const stamps = ['2026-1-5T3:04:05Z', ' 2026-01-05T03:04:05Z', '2026-02-31T03:04:05Z', 'nope', 12345, '2026-01-05T03:04:05Z trailing', '99999-01-05T03:04:05Z',
    '2026-01-05T24:04:05Z', '2026-01-05T03:04:61Z', '2026-01-05T03:04:05.5Z\n', null, false];
  same('timestamps', stamps.flatMap((ts, i) => [use(`toolu_ts${i}`, `T${i}`, { command: `c${i}` }), shell(`toolu_ts${i}`, `t${i}`, '/tmp/t.output', ts)]));
  since('2026-01-05T03:00:00Z\r\nsecond\n');
  same('launches before the session started', [
    use('toolu_old', 'Old', { command: 'o' }), shell('toolu_old', 'b30', '/tmp/o.output', '2026-01-05T02:59:59Z'),
    use('toolu_new', 'New', { command: 'n' }), shell('toolu_new', 'b31', '/tmp/n.output', '2026-01-05T03:00:00Z'),
    use('toolu_num', 'Num', { command: 'u' }), shell('toolu_num', 'b32', '/tmp/u.output', 5),
    use('toolu_none', 'None', { command: 'v' }), shell('toolu_none', 'b33', '/tmp/v.output'),
    { ...shell('toolu_obj', 'b34', '/tmp/w.output'), timestamp: { a: 1 } },
  ]);
  // The notification pass reads every line: its failure on the last one fails
  // the scan, though the event pass left that line out by its time.
  same('a resume with no text string, last and before the session', [use('toolu_ok', 'Ok'), agent('toolu_ok', 'k1'),
    result('toolu_bad3', [{ text: 7 }], '2020-01-01T00:00:00Z')]);
  same('the same, not last', [use('toolu_ok', 'Ok'), agent('toolu_ok', 'k1'), result('toolu_bad3', [{ text: 7 }], '2020-01-01T00:00:00Z'), 'x']);
  since(null);
  const long = 'é'.repeat(90);
  same('odd entries', [
    'not json', '[1]', 'null', '"text"', '', `${line(use('toolu_cr', 'Carriage'))}\r`, shell('toolu_cr', 'b40', '/tmp/cr.output'),
    { ...use('toolu_side', 'Side'), isSidechain: true }, { ...shell('toolu_side', 'b41', '/tmp/s.output'), isSidechain: true },
    use('toolu_long', `${long}\tand\nmore`), shell('toolu_long', 'b42', '/tmp/l.output'),
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_cmd', input: { command: 'run\tit\r\nnext' } }] } }, shell('toolu_cmd', 'b43', '/tmp/c.output'),
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_none2', input: 'str' }, 'x', null, { type: 'tool_use' }] } }, shell('toolu_none2', 'b44', '/tmp/x.output'),
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_num2', input: { description: 42 } }] } }, shell('toolu_num2', 'b45', '/tmp/y.output'),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'Command running in background with ID: b46.' }] } },
    { type: 'user', message: { content: 'plain' } }, { type: 'user', message: 'str' }, { type: 'user' },
    result('toolu_arr', [{ type: 'text', text: 'Command running in background with ID: b47. Output is being written to: /tmp/z.output .  ' }]),
    result('toolu_empty', []), result('toolu_objc', { a: 1 }), result('toolu_nullc', null),
    result('toolu_noid', 'Async agent launched successfully. no id here'),
    result('toolu_tab\tx', 'Command running in background with ID: b48. Output is being written to: ..'),
    result('toolu_nl\ny', 'Command running in background with ID: b49.'),
  ]);
  same('a long transcript', [...Array.from({ length: 400 }, (_, i) => use(`toolu_bulk_${i}`, `routine step ${i} ${'x'.repeat(60)}`)),
    use('toolu_late', 'Watch the build'), shell('toolu_late', 'b10', '/tmp/b10.output')]);
  same('a result whose text is no string', [use('toolu_bad', 'Bad'), result('toolu_bad', [{ text: 5 }])]);
  same('a resume whose text is no string, before the session', [result('toolu_bad2', [{ text: { a: 1 } }], '2020-01-01T00:00:00Z'), use('toolu_ok', 'Ok'), agent('toolu_ok', 'k1')]);
  same('the scan fails at its seam', launch, { env: { DFORGE_FAIL_AT: 'inflight-scan' } });
  same('no session id and no record', launch, { env: { CLAUDE_CODE_SESSION_ID: undefined } });
  same('a record whose transcript is gone', null, { env: { CLAUDE_CODE_SESSION_ID: 's-gone' } });
  same('usage', [], { args: ['x'] });
});

test('diff: in-flight over the session state file', () => {
  since(null);
  const sh = [use('toolu_sh', 'Run the suite', { command: 'npm test' }), shell('toolu_sh', 'b9', `${F.out}/b9.output`)];
  const at = (NOW - 3600) * 1000;
  stateFile([{ kind: 'shell', id: 'b1', startedAt: at, outputFile: `${F.out}/b9.output`, what: 'Serve\tit', service: true }]);
  assert.match(same('a service in the session file', sh), /^in-flight: only services are running:\nin-flight: source session file$/m);
  stateFile([{ kind: 'shell', id: 'b1', startedAt: at, outputFile: '', what: 'Wait', timer: true }, { kind: 'agent', id: 'a5', startedAt: 'x', what: null }]);
  same('a timer and an agent in the session file', sh);
  stateFile([]);
  same('an empty session file', sh);
  stateFile([{ kind: 'shell', id: 'b1' }], { stale: true });
  same('a stale session file', sh);
  stateFile(null);
});

test('diff: services the shell cannot read', () => {
  const copy = `${tmp}/copy/dforge`;
  fs.cpSync(`${PLUGIN}/scripts`, `${copy}/scripts`, { recursive: true });
  fs.cpSync(`${PLUGIN}/config`, `${copy}/config`, { recursive: true });
  return import(pathToFileURL(`${copy}/scripts/lib/core/in-flight.mjs`).href).then((mod) => {
    const entries = [use('toolu_d', 'Serve', { command: 'npm run dev' }), shell('toolu_d', 'b20', '/tmp/b20.output')];
    // Inventory, Changed strings: the parse failure is named for node.
    // A missing file also draws bash's own redirect error, naming the
    // library's line, which node has no twin for.
    const map = (s) => s.replace('(jq failed on', '(could not parse').replace(/^.*\/lib\/in-flight\.sh: line [0-9]+: .*: No such file or directory\n/m, '');
    for (const [label, text] of [['no services file', null], ['an empty one', ''], ['one that is no JSON', '{'], ['a timer that is no string', '{"timer": 1, "services": []}'],
      ['services that are no list', '{"timer": "^x$", "services": null}'], ['services in an object', '{"timer": "^x$", "services": {"a": "^npm"}}']]) {
      fs.rmSync(`${copy}/config/services.json`, { force: true });
      if (text !== null) fs.writeFileSync(`${copy}/config/services.json`, text);
      same(label, entries, { plugin: copy, mod, map });
    }
  });
});

// One bash sources lib/in-flight.sh once and runs each case in a subshell;
// the module runs each in process. Output and status must be equal.
function compareMany(cases, cwd = F.outside) {
  const dir = slash(fs.mkdtempSync(`${tmp}/batch-`));
  const live = T.shell;
  if (live) runBatch([`${LIB}/in-flight.sh`], cases.map(([, script]) => script), { cwd, env: { ...BASE, PWD: cwd }, dir });
  cases.forEach(([label, script, fn], i) => {
    covered.add(label);
    const sh = live ? { stdout: fs.readFileSync(`${dir}/${i}.out`, 'utf8'), stderr: fs.readFileSync(`${dir}/${i}.err`, 'utf8'), status: Number(fs.readFileSync(`${dir}/${i}.st`, 'utf8')) } : undefined;
    const node = inProcess(cwd, BASE, fn);
    T.check({ id: canonical(`${label}: ${script}`, CTX()), fn: label, node: canonical({ ...node.value, stderr: node.stderr }, CTX()), shell: sh && canonical(sh, CTX()) });
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const opt = (v) => ({ stdout: v ?? '', status: v === null ? 1 : 0 });
const rows = (v) => ({ stdout: (v ?? []).map((l) => `${l}\n`).join(''), status: v === null ? 1 : 0 });

test('diff: lib/in-flight.sh functions', () => {
  stateFile(null);
  since('2026-01-05T03:00:00Z\n');
  const entries = [use('toolu_sh', 'Run', { command: 'npm run dev' }), shell('toolu_sh', 'b9', `${F.out}/b9.output`, '2026-01-05T03:04:05Z'),
    use('toolu_a', 'Agent'), agent('toolu_a', 'a5'), use('toolu_o', 'Old', { command: 'x' }), shell('toolu_o', 'b8', '/tmp/o', '2026-01-05T02:00:00Z')];
  fs.writeFileSync(TP, entries.map((e) => `${line(e)}\n`).join(''));
  const cases = [];
  for (const f of [`${F.out}/b9.output`, `${F.out}/link.output`, `${F.out}/dangling.output`, `${tmp}/none`, '', F.out]) {
    cases.push(['inflight_mtime', `inflight_mtime ${q(f)}`, () => opt(I.inflightMtime(f))]);
  }
  for (const [kind, id, out, tp] of [['agent', 'a5', '-', TP], ['shell', 'b9', `${F.out}/b9.output`, TP], ['agent', 'a5', `${tmp}/none`, TP], ['agent', 'a5', '-', ''],
    ['agent', 'a9', '-', TP], ['shell', 'b9', '', TP], ['agent', 'a5', '-', `${tmp}/${SID}`], ['shell', 'f', `${F.out}/future.output`, TP]]) {
    cases.push(['inflight_idle', `inflight_idle ${[kind, id, out, tp].map(q).join(' ')}`, () => ({ stdout: I.inflightIdle(kind, id, out, tp), status: 0 })]);
  }
  for (const [tp, s] of [[TP, ''], [TP, '2026-01-05T03:00:00Z'], ['', ''], [`${tmp}/none.jsonl`, ''], [F.out, '']]) {
    cases.push(['inflight_scan', `inflight_scan ${q(tp)} ${q(s)}`, () => rows(I.inflightScan(tp, s))]);
    cases.push(['inflight_list', `inflight_list ${q(tp)} ${q(s)} ${q(SID)}`, () => rows(I.inflightList(tp, s, SID))]);
  }
  cases.push(['inflight_list', `inflight_list ${q(TP)} '' ''`, () => rows(I.inflightList(TP, '', ''))]);
  const text = ['shell\tb9\t-\tidle -\tRun\tservice', 'agent\ta\t-\tidle 0m\tX\twork', 'shell\tb\t-\tidle -\tW\ttimer', 'a\tb', '', 'a\t\t\t\t\t\tservice', 'a\tb\tc\td\te\tf\tg'];
  cases.push(['inflight_text', `inflight_text <<<${q(text.join('\n'))}`, () => rows(I.inflightText(text))]);
  for (const sid of [SID, 'a/b é', '', 'none']) {
    cases.push(['inflight_since', `printf '%s\\n' "$(inflight_since ${q(sid)})"`, () => ({ stdout: `${I.inflightSince(sid)}\n`, status: 0 })]);
    cases.push(['inflight_source', `inflight_source ${q(sid)}`, () => ({ stdout: `${I.inflightSource(sid)}\n`, status: 0 })]);
  }
  write(`${BASE.HOME}/.claude/dforge/sessions/turns/a-b---.since`, 'x\n');
  cases.push(['inflight_since', `printf '%s\\n' "$(inflight_since ${q('a/b é')})"`, () => ({ stdout: `${I.inflightSince('a/b é')}\n`, status: 0 })]);
  compareMany(cases);
  stateFile([{ kind: 'agent', id: 'a5', startedAt: 0, what: 'Five' }]);
  compareMany([
    ['inflight_source', `inflight_source ${q(SID)}`, () => ({ stdout: `${I.inflightSource(SID)}\n`, status: 0 })],
    ['inflight_list', `inflight_list ${q(TP)} '' ${q(SID)}`, () => rows(I.inflightList(TP, '', SID))],
  ]);
  stateFile(null);
  since(null);
});

// ---- preflight --------------------------------------------------------------

// The scratch worktree is named for the process, which differs by design.
const pidless = (s) => s.replace(/dforge-preflight-[0-9]+/g, 'dforge-preflight-PID');

function preflightSame(name, cwd, iso, env = {}) {
  covered.add('preflight_run');
  const full = { ...BASE, DFORGE_NO_SETTINGS: '1', CLAUDE_CODE_SESSION_ID: undefined, ...env };
  for (const [k, v] of Object.entries(full)) if (v === undefined) delete full[k];
  const sh = spawnSync('bash', [`${PLUGIN}/scripts/auto-run`, 'preflight', '--isolation', iso], { cwd, env: { ...full, PWD: cwd }, encoding: 'utf8', timeout: 120000 });
  // auto-run exports AR_SESSION from the session id before preflight runs.
  const node = inProcess(cwd, { ...full, AR_SESSION: full.CLAUDE_CODE_SESSION_ID ?? '' }, () => PF.preflight(iso));
  const out = node.value.map((l) => `${l}\n`).join('');
  assert.deepEqual(canonical({ stdout: pidless(out), stderr: node.stderr, status: 0 }, CTX()), canonical({ stdout: pidless(sh.stdout), stderr: sh.stderr, status: sh.status }, CTX()), name);
  return out;
}

test('diff: preflight', () => {
  const repo = `${tmp}/repo`;
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
  const top = git(repo, 'rev-parse', '--show-toplevel');
  for (const [name, iso, env] of [['ok', 'in-place', { DFORGE_PREFLIGHT_FREE: '0' }], ['space', 'in-place', { DFORGE_PREFLIGHT_FREE: '101' }],
    ['space, a leading zero', 'worktree', { DFORGE_PREFLIGHT_FREE: '0101', TMPDIR: `${tmp}/none` }], ['space, not a number', 'in-place', { DFORGE_PREFLIGHT_FREE: '1x' }]]) {
    preflightSame(name, repo, iso, env);
    covered.add('_preflight_space');
  }
  fs.mkdirSync(`${repo}/.git/refs`, { recursive: true });
  write(`${repo}/.git/refs/dforge`, 'x\n');
  assert.match(preflightSame('a refused git write', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0' }), /^preflight: git write refused in /m);
  covered.add('_preflight_first');
  fs.rmSync(`${repo}/.git/refs/dforge`);
  write(`${repo}/.worktrees`, 'x\n');
  assert.match(preflightSame('a refused scratch worktree', repo, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' }), /^preflight: scratch worktree refused in /m);
  fs.rmSync(`${repo}/.worktrees`);
  write(`${repo}/worktrees`, 'x\n');
  preflightSame('the worktrees name', repo, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' });
  fs.rmSync(`${repo}/worktrees`);
  assert.match(preflightSame('a scratch worktree', repo, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' }), /^preflight: ok$/m);
  assert.equal(fs.existsSync(`${repo}/.worktrees`), false);
  assert.equal(git(repo, 'worktree', 'list').split('\n').length, 1);
  write(`${BASE.HOME}/.dforge/config.json`, '{"agyReview": true}\n');
  preflightSame('a setting that is on, a gate that cannot answer', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0', DFORGE_NO_SETTINGS: undefined, DR_AGY_POLICY: `${tmp}/no-policy.json` });
  fs.rmSync(`${BASE.HOME}/.dforge/config.json`);

  // Live runs in the way of a start, the caller's own left out.
  const beat = (sid) => write(`${BASE.HOME}/.claude/dforge/sessions/cockpit/${sid}`, `${NOW}\n`);
  const runs = `${repo}/.dforge/sdd/auto-run`;
  for (const sid of ['s-b', 's-c', 's-me', 's-lock']) beat(sid);
  write(`${runs}/b.json`, JSON.stringify({ runId: 'b', active: true, session: 's-b', phase: 'spec', spec: 'docs/b.md', workspace: top }));
  write(`${runs}/c.json`, JSON.stringify({ runId: 'c', active: true, session: 's-c', phase: 'plan', home: top }));
  write(`${runs}/me.json`, JSON.stringify({ runId: 'me', active: true, session: 's-me', workspace: top }));
  for (const iso of ['in-place', 'worktree']) {
    assert.match(preflightSame(`runs in the way, ${iso}`, repo, iso, { DFORGE_PREFLIGHT_FREE: '0', CLAUDE_CODE_SESSION_ID: 's-me' }), /would be refused: this checkout is the workspace of auto run b/);
  }
  fs.rmSync(runs, { recursive: true });

  // The finish lock: held by another session, failed, failed off its branch.
  const fl = (...args) => spawnSync('bash', [`${PLUGIN}/scripts/finish-lock`, '--session', 's-lock', ...args], { cwd: repo, env: { ...BASE, PWD: repo }, encoding: 'utf8', timeout: 60000 });
  assert.equal(fl('take', '--plan', 'docs/p.md', '--base', 'main').status, 0);
  preflightSame('a held finish lock', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0' });
  preflightSame('a held finish lock, worktree', repo, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' });
  fl('fail');
  assert.match(preflightSame('a failed finish lock', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0' }), /^preflight: the base main holds a failed merge of docs\/p.md at /m);
  git(repo, 'checkout', '-q', '-b', 'off');
  assert.match(preflightSame('a stranded primary', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0' }), /the primary is on off/);
  git(repo, 'checkout', '-q', 'main');
  fl('clear');
  write(`${repo}/.dforge/sdd/finish-lock.json`, '{');
  preflightSame('an unreadable finish lock', repo, 'in-place', { DFORGE_PREFLIGHT_FREE: '0' });
  fs.rmSync(`${repo}/.dforge/sdd/finish-lock.json`);

  // A feature workspace runs in place.
  write(`${repo}/.dforge/sdd/workspace.json`, JSON.stringify({ base: 'main' }));
  preflightSame('a feature workspace', repo, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' });
  preflightSame('outside a repository', F.outside, 'worktree', { DFORGE_PREFLIGHT_FREE: '0' });
});

test('diff: every listed function has a case', () => {
  for (const name of ['inflight_mtime', 'inflight_idle', 'inflight_scan', 'inflight_text', 'inflight_list', 'inflight_source', 'inflight_since']) {
    if (!covered.has(name)) return assert.fail(`run the lib/in-flight.sh functions test first: ${name}`);
  }
  assert.deepEqual(FUNCTIONS.filter((name) => !covered.has(name)), []);
});
