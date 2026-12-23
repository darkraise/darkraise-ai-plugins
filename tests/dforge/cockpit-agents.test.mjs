// The cockpit's own count of a conversation's agents (D19) and what the
// session waits for (D20), as the mod feeds them from the engine's events.
import assert from 'node:assert/strict';
import test from 'node:test';

import { NO_AGENTS, addAgent, addUse, agentTotals, agentsFrom, asksAbove, asksOwner, awayText, endAgent, idleStep, isWatch, keepRunning, leftoverRows, leftoverText, settleLeftover, shellName, shellsOf, waitAge, waitingOf, wakeText, watchText, workWords } from '../../plugins/dforge/hooks/cockpit/agents.mjs';

const use = (input, cached, output) => ({ input, cached, output });
const spawn = (agents, id, over = {}) => addAgent(agents, { id, type: 'Explore', description: `Look ${id}`, startedAt: 1000, ...over });
const SEC = 1000;
const MIN = 60 * SEC;

test('an agent counts once, its requests by its type, and they stay when it ends', () => {
  let agents = spawn(spawn(NO_AGENTS, 'a'), 'b', { type: 'general-purpose', startedAt: 2000 });
  agents = addUse(addUse(addUse(agents, 'a', use(100, 80, 5)), 'a', use(200, 190, 7)), 'b', use(50, 0, 1));
  assert.deepEqual(agents.running.map(one => [one.id, one.input, one.output]), [['a', 300, 12], ['b', 50, 1]]);
  agents = endAgent(agents, 'a');
  const totals = agentTotals(agents);
  assert.equal(totals.count, 2);
  assert.deepEqual(totals.total, use(350, 270, 13));
  assert.deepEqual(totals.types.map(one => [one.type, one.count, one.input]), [['Explore', 1, 300], ['general-purpose', 1, 50]]);
  assert.deepEqual(totals.running.map(one => one.id), ['b']);
  assert.equal(endAgent(agents, 'gone'), agents);
  assert.deepEqual(NO_AGENTS, { types: [], running: [] });
});

test('a resumed agent runs again and is not counted again', () => {
  let agents = endAgent(addUse(spawn(NO_AGENTS, 'a'), 'a', use(100, 0, 5)), 'a');
  agents = addUse(spawn(agents, 'a', { isResumed: true, startedAt: 9000 }), 'a', use(40, 0, 2));
  assert.deepEqual(agents.running.map(one => [one.startedAt, one.input]), [[9000, 40]]);
  assert.deepEqual([agentTotals(agents).count, agentTotals(agents).total.input], [1, 140]);
  // One that was started before this conversation's count began is still an agent of it.
  assert.equal(agentTotals(spawn(NO_AGENTS, 'a', { isResumed: true })).count, 1);
  // Heard twice, it runs once.
  assert.equal(spawn(agents, 'a'), agents);
});

test("a request of an agent that does not run goes to the type given, else to other, which is no agent", () => {
  const agents = addUse(addUse(NO_AGENTS, 'x', use(10, 0, 1)), 'y', use(20, 0, 2), 'Explore');
  const totals = agentTotals(agents);
  assert.deepEqual(agents.types.map(one => [one.type, one.count, one.input]), [['other', 0, 10], ['Explore', 0, 20]]);
  assert.deepEqual([totals.count, totals.types, totals.total], [0, [], use(30, 0, 3)]);
});

test('the kinds stand by how often they were called, the first called first among equals; one that was never called is none', () => {
  let agents = spawn(spawn(spawn(NO_AGENTS, 'a', { type: 'Plan' }), 'b'), 'c', { type: 'judge-fable' });
  agents = addUse(addUse(spawn(agents, 'd', { type: 'judge-fable' }), 'd', use(1, 0, 1)), 'fork', use(9000, 0, 1));
  const totals = agentTotals(agents);
  assert.deepEqual(totals.types.map(one => [one.type, one.count]), [['judge-fable', 2], ['Plan', 1], ['Explore', 1]]);
  assert.deepEqual([totals.count, totals.total.input], [4, 9001]);
});

test("a workflow's agents are in the totals and not among the running ones", () => {
  const agents = addUse(spawn(NO_AGENTS, 'w', { type: 'workflow-subagent', isWorkflow: true }), 'w', use(10, 0, 1));
  const totals = agentTotals(agents);
  assert.deepEqual([totals.count, totals.running.length, totals.types[0].type], [1, 0, 'workflow-subagent']);
  // The engine's list never names one: that says nothing of it.
  assert.equal(keepRunning(agents, [], 5000), agents);
});

test('the engine\'s list drops an agent that ended unheard, and none that started since it was asked', () => {
  const agents = ['run', 'killed', 'gone', 'rest'].reduce((all, id) => spawn(all, id), spawn(NO_AGENTS, 'new', { startedAt: 8000 }));
  const list = [{ id: 'run', status: 'running' }, { id: 'killed', status: 'killed' }, { id: 'rest', status: 'idle' }];
  assert.deepEqual(keepRunning(agents, list, 5000).running.map(one => one.id), ['new', 'run']);
  const same = spawn(NO_AGENTS, 'run');
  assert.equal(keepRunning(same, list, 5000), same);
  // One that is no object costs only itself (G3.200).
  assert.equal(keepRunning(same, [null, 7, ...list], 5000), same);
});

test('the kept count is checked as it is read back: the transcript can be edited', () => {
  for (const bad of [null, undefined, 7, [], { types: 'x', running: {} }, { types: [null, { type: 3 }], running: [{ id: 1 }] }]) assert.deepEqual(agentsFrom(bad), NO_AGENTS);
  const agents = addUse(spawn(NO_AGENTS, 'a'), 'a', use(5, 1, 1));
  assert.deepEqual(agentsFrom(JSON.parse(JSON.stringify(agents))), agents);
  assert.deepEqual(agentsFrom({ types: [{ type: 'A', count: -1, input: 'x', cached: NaN, output: 3 }], running: [] }).types, [{ type: 'A', count: 0, input: 0, cached: 0, output: 3 }]);
});

test('waitAge: to the nearest five seconds under an hour, then in minutes', () => {
  assert.deepEqual([-5, 0, 43, 200, 362, 365, 3490].map(one => waitAge(one * SEC)), ['0s', '0s', '45s', '3m20s', '6m00s', '6m05s', '58m10s']);
  assert.deepEqual([3599, 72 * 60 + 59, 25 * 3600].map(one => waitAge(one * SEC)), ['1h00m', '1h12m', '1d1h']);
});

const NOW = 100 * MIN;
const shell = (name, ago) => ({ kind: 'shell', name, since: NOW - ago });
const waiting = over => waitingOf({ isTurnLive: false, isAsking: false, open: [], left: [], running: [], ...over }, NOW);

test('between turns the session waits for what runs in the background, the oldest first, three by name', () => {
  assert.equal(waiting({}), null);
  assert.deepEqual(waiting({ left: [shell('npm test', 200 * SEC)] }), { counts: [['shell', 1]], kept: 0, shown: [{ kind: 'shell', name: 'npm test', age: '3m20s' }] });
  const running = [['Build 3', 365], ['Build 4', 360]].map(([description, ago]) => ({ id: description, type: 't', description, startedAt: NOW - ago * SEC }));
  const both = waiting({ left: [shell('npm run build', 45 * SEC), { kind: 'workflow', name: 'review', since: NOW - MIN }], running });
  assert.deepEqual(both.counts, [['agent', 2], ['shell', 1], ['workflow', 1]]);
  assert.deepEqual(both.shown.map(one => [one.kind, one.name, one.age]), [['agent', 'Build 3', '6m05s'], ['agent', 'Build 4', '6m00s'], ['workflow', 'review', '1m00s']]);
});

test("an agent without a description is waited for by its kind, dforge's own by its bare name, as in Agents", () => {
  const named = (type, description) => waiting({ running: [{ id: 'a', type, description, startedAt: NOW - MIN }] }).shown[0].name;
  assert.deepEqual([named('dforge:judge-opus', ''), named('Explore', ' '), named('dforge:judge-opus', 'Read the diff')], ['judge-opus', 'Explore', 'Read the diff']);
});

test('in a turn it waits only for a call open in the foreground for ten seconds, and never while the owner is asked', () => {
  const left = [shell('server', MIN)];
  assert.equal(waiting({ isTurnLive: true, left }), null);
  assert.equal(waiting({ isTurnLive: true, open: [shell('npm test', 9 * SEC)] }), null);
  assert.deepEqual(waiting({ isTurnLive: true, left, open: [shell('npm test', 10 * SEC), shell('ls', SEC)] }), { counts: [['shell', 1]], kept: 0, shown: [{ kind: 'shell', name: 'npm test', age: '10s' }] });
  assert.equal(waiting({ isAsking: true, left }), null);
  assert.equal(waiting({ isTurnLive: true, isAsking: true, open: [shell('npm test', MIN)] }), null);
});

test('Shells names what runs beside the session, in a turn too, the longest first: the background without its agents, and a call in the foreground after ten seconds (plan 2026-12-23-0010-cockpit-layout, D2)', () => {
  const runs = over => shellsOf({ work: [], open: [], ...over }, NOW);
  assert.deepEqual(runs({}), []);
  const work = [shell('npm run build', 45 * SEC), { kind: 'workflow', name: 'review', since: NOW - MIN, id: 'w1' }, { kind: 'subagent', name: 'Build 3', since: NOW - 5 * MIN }];
  assert.deepEqual(runs({ work }), [{ kind: 'workflow', name: 'review', since: NOW - MIN }, shell('npm run build', 45 * SEC)]);
  assert.deepEqual(runs({ open: [shell('npm test', 10 * SEC - 1), { kind: 'agent', name: 'Review', since: NOW - MIN }] }), []);
  assert.deepEqual(runs({ work: work.slice(0, 1), open: [shell('npm test', 10 * SEC)] }).map(one => one.name), ['npm run build', 'npm test']);
  assert.equal(runs({ work: [shell('cd a &&\n\tnpm test\u001b[31m', MIN)] })[0].name, 'cd a && npm test');
});

test('a name is one short line: a script of many lines does not join its words, nor is it kept whole', () => {
  const [one] = waiting({ left: [shell(`cd a &&\n\tnpm test\u001b[31m ${'x'.repeat(5000)}`, MIN)] }).shown;
  assert.match(one.name, /^cd a && npm test x+$/);
  assert.ok(one.name.length <= 200);
});

// ---- The wake-up that keeps the prompt cache (D6) ----

const HOUR = 60 * MIN;
const one = (kind, name = 'x') => ({ kind, name, since: 0 });

const idle = (over = {}) => ({ work: [one('shell')], cache: { ttl: '1h', expiresAt: HOUR }, count: 0, isAsked: false, ...over });

test('idleStep: ten minutes before a one-hour cache expires, then at once, and never once it did', () => {
  for (const [act, over] of [['wake', {}], ['handoff', { work: [], isAsked: true }]]) {
    const at = (now, more = {}) => idleStep(idle({ ...over, ...more }), now);
    assert.deepEqual(at(0), { act, at: 50 * MIN });
    assert.deepEqual(at(50 * MIN - 1), { act, at: 50 * MIN });
    assert.deepEqual(at(50 * MIN), { act, at: 50 * MIN });
    assert.deepEqual(at(59 * MIN), { act, at: 59 * MIN });
    assert.equal(at(HOUR), null);
    assert.equal(at(3 * HOUR), null);
    // A request since moved it.
    assert.deepEqual(at(50 * MIN, { cache: { ttl: '1h', expiresAt: 2 * HOUR } }), { act, at: 110 * MIN });
    for (const cache of [{ ttl: '5m', expiresAt: 5 * MIN }, { ttl: '1h' }, undefined, null]) assert.equal(at(0, { cache }), null);
  }
});

test('idleStep: work is waited for with three wake-ups, then a question that stands open is handed off; with neither nothing is done', () => {
  const act = over => idleStep(idle(over), 0)?.act ?? null;
  assert.equal(act({ count: 2 }), 'wake');
  assert.equal(act({ count: 3 }), null);
  assert.equal(act({ work: [] }), null);
  assert.equal(act({ isAsked: true, count: 2 }), 'wake');
  assert.equal(act({ isAsked: true, count: 3 }), 'handoff');
  assert.equal(act({ isAsked: true, work: [] }), 'handoff');
});

test('asksOwner: a question mark at the end of a word, outside code', () => {
  for (const answer of ['Comma or semicolon?', 'Which one? I recommend the comma.', '1. **Where from?**\n2. Print it.', 'Is it (the file)?', 'Do you want "both"?', 'Really?!', 'Dùng dấu phẩy à?', '用逗号吗？', 'Keep `out.csv`?']) assert.equal(asksOwner(answer), true, answer);
  for (const answer of ['Done.', '', 'It is at https://example.com/a?b=1 now.', 'Run `grep -E "a?"` first.', 'Added:\n\n```js\nconst a = b ? c : d; // why?\n```\n', '~~~\nready?\n~~~', 'An open fence:\n```\nready?', 'The ? key opens help.']) assert.equal(asksOwner(answer), false, answer);
});

test('asksAbove: of a hand-off, what stands above its last line asks, and not what is only quoted there (B3.35, D3.83)', () => {
  const line = '`Continue from docs/x/handoff.md: phase 3, answer "what now?" in the export?`';
  const ends = [line, line.replaceAll('`', ''), `**${line.replaceAll('`', '')}**`, `\`\`\`\n${line.replaceAll('`', '')}\n\`\`\`\n`];
  for (const end of ends) {
    assert.equal(asksAbove(`Phase 2 is done. Should the old export table be dropped, or kept for a release?\n\n${end}`), true, end);
    for (const above of ['Phase 2 is done.', 'The test "does it export?" passes.', 'Its title is “Which delimiter?” now.', "The step 'what now?' is the owner's.", '`a ? b : c` is gone, and so is\n\n```js\nwhy?\n```']) assert.equal(asksAbove(`${above}\n\n${end}`), false, `${above} / ${end}`);
  }
  assert.equal(asksAbove(line), false);
  assert.equal(asksAbove(`Do you want "both"?\n\n${line}`), true, 'the mark is not in the quotes');
});

test('awayText: the minutes are the real ones, and a closed dialog says that it was closed', () => {
  const rest = 'Run dforge:handoff now, its part "When the owner is away". If nothing waits for their answer, write nothing and say so in one line.';
  assert.equal(awayText(50 * MIN + 20 * SEC, false), `dforge: the owner has not answered for 50 minutes, and the prompt cache expires soon. ${rest}`);
  assert.equal(awayText(57 * MIN, true), `dforge: the owner has not answered for 57 minutes, and the prompt cache expires soon. The question was closed. ${rest}`);
});

test("workWords: each kind with its count, the agents first, the engine's name for one too", () => {
  assert.equal(workWords(['monitor', 'shell', 'subagent', 'shell', 'agent'].map(kind => ({ kind }))), '2 agents, 2 shells, 1 monitor');
});

test('wakeText: the minutes and the counts are the real ones, and no command or name is in it', () => {
  const work = [one('shell', 'deploy --token s3cret'), one('agent', 'Build phase 3'), one('shell', 'npm test'), one('monitor', 'logs')];
  assert.equal(
    wakeText(work, 100 * MIN + 20 * SEC),
    'dforge: still waiting after 100 minutes (1 agent, 2 shells, 1 monitor). This turn only keeps the prompt cache from expiring. Look once whether the work still moves, say so in one line and end the turn. Nobody is here: do not stop, restart, change or commit anything. If it looks stuck, say that. A command that is meant to run on, such as a dev server, you name in a line `Stays: <id> — <why>`: nothing waits for it from then on.',
  );
  // The turn ends some seconds after the request that the cache counts from.
  assert.match(wakeText([one('agent')], 50 * MIN - 20 * SEC), /^dforge: still waiting after 50 minutes \(1 agent\)\. .* If it looks stuck, say that\.$/);
});

test('the wake-ups show with what is waited for between turns, and not in a turn', () => {
  assert.equal(waiting({ left: [one('shell')], kept: 2 }).kept, 2);
  assert.equal(waiting({ left: [one('shell')] }).kept, 0);
  assert.equal(waiting({ isTurnLive: true, open: [one('shell')], kept: 2 }).kept, 0);
  assert.equal(waiting({ kept: 2 }), null);
});

// As classic.Stop listed them on 2.1.353 (plan 2026-12-20-1505-resume-button, evidence/probe/results.md).
const WATCH = { id: 's2mfbsnji', type: 'monitor', status: 'running', description: 'live updates for artifact https://claude.ai/artifact/VrEFTyV4n33MvUCAGEzYAC (watch requested)' };
const CI = { id: 'ba1co6j50', type: 'monitor', status: 'running', description: 'sleep 200 timer', command: 'sleep 200' };

test("watch: an artifact's comments and an MCP server's monitor only watch; a monitor with a command and an MCP task are work", () => {
  const server = { type: 'monitor', description: 'Comments on the mockup page', server: 'claude-artifacts', tool: 'watch' };
  assert.deepEqual([WATCH, server, { type: 'monitor', description: 'x', server: 's' }].map(isWatch), [true, true, true]);
  for (const task of [
    CI,
    { ...CI, description: 'live updates for artifact builds' },
    { type: 'monitor', description: 'deploy events' },
    { type: 'monitor' },
    { type: 'MCP task', description: 'render', server: 's', tool: 't' },
    { type: 'shell', description: WATCH.description, command: 'x' },
    { type: 'subagent', description: 'x' },
  ]) assert.equal(isWatch(task), false, JSON.stringify(task));
  assert.equal(watchText([]), null);
  assert.equal(watchText([WATCH]), 'comments on an artifact');
  assert.equal(watchText([WATCH, { ...WATCH, id: 'b' }, server, server]), 'comments on 2 artifacts, Comments on the mockup page');
  assert.equal(watchText([{ type: 'monitor', server: 's', tool: 'watch\u001b[2J' }]).includes('\u001b'), false);
});

// ---- A command's name, and what is left running at a hand-off (plan 2026-12-20-1946-cockpit-bugs, D7, D8) ----

test('name: the description given with the command, whatever the command is', () => {
  assert.equal(shellName({ description: 'Run the plugin tests', command: 'cd /d/x && node run.mjs' }), 'Run the plugin tests');
  assert.equal(shellName({ description: 'Watch\n the\u001b[31m CI ', command: 'gh run watch 12' }), 'Watch the CI');
  assert.equal(shellName({ description: '  ', command: 'npm test' }), 'npm test');
});

test('name: without a description, the program and its first words, with no folder, variable, limit or path', () => {
  for (const [command, name] of [
    ['cd /d/x && FOO=1 timeout 45m gh run watch 12', 'gh run watch'],
    ['npm test', 'npm test'],
    ['npm run build -- --watch', 'npm run build'],
    ['cd "D:/My Repos/shop"; npx -y tsc --noEmit -p .', 'npx tsc'],
    ['cd plugins/dforge && npx -y -p typescript@5 tsc --noEmit -p . | tail -3', 'npx tsc'],
    ['git -C /d/shop log --oneline', 'git log'],
    ['SCRATCH="C:/a b" node docs/dforge/work/x/evidence/ptest.mjs 10', 'node ptest.mjs'],
    ['node --test tests/dforge/*.test.mjs', 'node --test'],
    ['"C:\\Program Files\\Git\\bin\\bash.exe" run.sh', 'bash run.sh'],
    ['/usr/local/bin/python3 -I server.py --port 80', 'python3 server.py'],
    ['timeout -k 5 2700 docker compose up -d', 'docker compose up'],
    ['nohup env A=1 vite > out.log 2>&1 &', 'vite'],
    ['export A=1\n# wait for it\nset -e\nnpm ci', 'npm ci'],
    ['until gh run view 12 | grep -q done; do sleep 10; done', 'gh run view'],
    ['for i in 1 2 3; do npm test; done', 'npm test'],
    ['(cd a && pnpm dev)', 'pnpm dev'],
    ['$env:FOO = "1"; & "C:\\tools\\ffmpeg.exe" -i a.mp4 b.mp4', 'ffmpeg a.mp4'],
    ['$job = Start-Job { npm test }; Wait-Job $job -Timeout 2700', 'Start-Job npm test'],
    ["claude --bg 'a long prompt; with words'", 'claude --bg'],
    ["echo \"it's done\" && npm publish --token s3cret", 'npm publish'],
    ['sleep 60; gh pr checks 103', 'gh pr checks'],
  ]) assert.equal(shellName({ command }), name, command);
});

test('name: a command with no program in it is shown as it is, and none at all is a background command', () => {
  for (const command of ['cd /d/x', 'sleep 300']) assert.equal(shellName({ command }), command);
  assert.equal(shellName({ command: '', description: undefined }), 'a background command');
  assert.equal(shellName({}), 'a background command');
  // Read once, however long.
  const at = Date.now();
  assert.ok(shellName({ command: `A=${'"'.repeat(200_001)} ${'( '.repeat(100_000)}` }).length <= 200);
  assert.ok(Date.now() - at < 500);
});

const LEFT = [
  { id: 'bsa6k8nt7', name: 'gh run watch', since: 0 },
  { id: 'bj8o5nge1', name: 'npm test', since: 0 },
  { id: 'b77', name: 'vite', since: 0 },
];
const settled = answer => {
  const { kept, stopped, unknown } = settleLeftover(LEFT, answer);
  return { kept: kept.map(one => [one.id, one.why]), stopped: stopped.map(one => one.id), unknown };
};

test('leftover: the list the session reads names each command, and how to answer', () => {
  const text = leftoverText(LEFT.slice(0, 2), 200 * SEC);
  assert.match(text, /^dforge: /);
  assert.ok(text.includes('\n- bsa6k8nt7 · gh run watch · 3m20s\n- bj8o5nge1 · npm test · 3m20s\n'), text);
  assert.match(text, /`Stays: <id> — <why>`/);
  assert.match(text, /your answer stands/i);
});

test('leftover: what a Stays line names by its id or its exact name runs on, the rest is stopped', () => {
  assert.deepEqual(settled('Nothing to keep.'), { kept: [], stopped: ['bsa6k8nt7', 'bj8o5nge1', 'b77'], unknown: [] });
  for (const line of ['Stays: bsa6k8nt7 — it waits for CI', '- `Stays: bsa6k8nt7 — it waits for CI`', '**Stays:** `bsa6k8nt7` - it waits for CI.', 'Stays: gh run watch – it waits for CI', 'Stays: bsa6k8nt7 (gh run watch) — it waits for CI', 'Stays: bsa6k8nt7: it waits for CI', 'Stays: bsa6k8nt7, it waits for CI']) {
    const { kept, stopped, unknown } = settled(`Done.\n\n${line}\n\nContinue from D:/r/handoff.md: go on.`);
    assert.deepEqual([kept[0]?.[0], stopped, unknown], ['bsa6k8nt7', ['bj8o5nge1', 'b77'], []], line);
    assert.match(kept[0][1], /it waits for CI$/, line);
  }
  assert.deepEqual(settled('Stays: b77').kept, [['b77', '']]);
  assert.deepEqual(settled('Stays: bsa6k8nt7, npm test and b77 — the owner uses them'), { kept: LEFT.map(one => [one.id, 'the owner uses them']), stopped: [], unknown: [] });
  assert.deepEqual(settled('Stays: b77 — you use it\nStays: npm test — a gate').stopped, ['bsa6k8nt7']);
  // Two of one name: the line means either, so both run on.
  const twins = [{ id: 'a1', name: 'npm test', since: 0 }, { id: 'a2', name: 'npm test', since: 0 }];
  assert.deepEqual(settleLeftover(twins, 'Stays: npm test — gates').stopped, []);
  for (const none of ['Stays: none', 'Stays: nothing.', 'Stays: -', 'A line `Stays: <id> — <why>` keeps one.', 'Stays: <its id> — <why>']) assert.deepEqual(settled(none), { kept: [], stopped: LEFT.map(one => one.id), unknown: [] }, none);
});

test('leftover: a Stays line that keeps the brackets of its form, a number before it or another mark between its ids still names them', () => {
  for (const line of ['Stays: <bsa6k8nt7> — it waits for CI', 'Stays: `<bsa6k8nt7>` — it waits for CI', 'Stays: <gh run watch> — it waits for CI', '1. Stays: bsa6k8nt7 — it waits for CI', '2) **Stays:** bsa6k8nt7 — it waits for CI', 'Stays: bsa6k8nt7; it waits for CI']) {
    assert.deepEqual(settled(line), { kept: [['bsa6k8nt7', 'it waits for CI']], stopped: LEFT.map(one => one.id).filter(id => id !== 'bsa6k8nt7'), unknown: [] }, line);
  }
  for (const ids of ['bsa6k8nt7; b77', 'bsa6k8nt7 / b77', 'bsa6k8nt7/b77', 'bsa6k8nt7 b77', '<bsa6k8nt7>, <b77>', '<bsa6k8nt7, b77>']) {
    const { kept, unknown } = settled(`Stays: ${ids} — both are in use`);
    assert.deepEqual([kept.map(([id]) => id).sort(), unknown], [['b77', 'bsa6k8nt7'], []], ids);
  }
  // Brackets round what is on no list are a name too, not the form's own words.
  assert.deepEqual(settled('Stays: <bj8o5ngel> — a gate').unknown, ['bj8o5ngel']);
});

test('leftover: a Stays line that names nothing on the list stops nothing, and says so', () => {
  for (const [answer, unknown] of [
    ['Stays: the render — it runs for hours', ['the render']],
    ['Stays: b7 — it runs on', ['b7']],
    ['Stays: npm — it runs on', ['npm']],
    ['Stays: b77 — you use it\nStays: bj8o5ngel — a gate', ['bj8o5ngel']],
    ['Stays: b77, bj8 — you use them', ['bj8']],
  ]) {
    const out = settled(answer);
    assert.deepEqual([out.stopped, out.unknown], [[], unknown], answer);
  }
});

test('leftover: the rows the owner reads', () => {
  const rows = answer => leftoverRows(settleLeftover(LEFT, answer));
  assert.deepEqual(rows(''), ['stopped what was left running: gh run watch, npm test, vite']);
  assert.deepEqual(rows('Stays: bsa6k8nt7 — it waits for CI.\nStays: b77'), ['stopped what was left running: npm test', 'left running: gh run watch (it waits for CI), vite']);
  // Then all of them run on, and are kept as what was named is.
  assert.deepEqual(rows('Stays: server — x'), ['nothing was stopped: "Stays: server" names nothing on the list', 'left running: gh run watch, npm test, vite']);
  assert.deepEqual(rows('Stays: b77 — x\nStays: server — x'), ['nothing was stopped: "Stays: server" names nothing on the list', 'left running: gh run watch, npm test, vite (x)']);
  assert.deepEqual(leftoverRows({ kept: [], stopped: [], unknown: [] }), []);
});

test('leftover: what the first answer named runs on too, and a name of its that fits nothing counts for nothing', () => {
  const { kept, stopped, unknown } = settleLeftover(LEFT, 'Stays: vite — you use it', 'Stays: bsa6k8nt7 — it waits for CI\nStays: the old server — x\n\nContinue from D:/r/handoff.md: go on.');
  assert.deepEqual([kept.map(one => [one.id, one.why]), stopped.map(one => one.id), unknown], [[['bsa6k8nt7', 'it waits for CI'], ['b77', 'you use it']], ['bj8o5nge1'], []]);
});

test('leftover: a command whose id the answer names in other words than the line runs on too: in doubt nothing is stopped (F3.74)', () => {
  for (const said of ['The watch (bsa6k8nt7) keeps running, CI needs four more hours.', 'bsa6k8nt7 stays: the owner asked for it.', 'Leaving `bsa6k8nt7` running, for CI is not done.']) {
    assert.deepEqual(settled(said), { kept: [['bsa6k8nt7', '']], stopped: ['bj8o5nge1', 'b77'], unknown: [] }, said);
  }
  assert.deepEqual(leftoverRows(settleLeftover(LEFT, 'b77 stays up for you.')), ['stopped what was left running: gh run watch, npm test', 'left running: vite']);
  // Words that name no id say nothing of which one is meant, and a part of one is another word.
  for (const said of ['The watch has to run on, it needs four more hours.', 'bsa6k8nt and b770 stay.']) assert.deepEqual(settled(said).stopped, LEFT.map(one => one.id), said);
  // Before the list was read an id only says what ran: it is asked about.
  assert.deepEqual(settleLeftover(LEFT, '', 'The watch runs as bsa6k8nt7.').stopped.map(one => one.id), LEFT.map(one => one.id));
});
