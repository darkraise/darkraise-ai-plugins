// Part B, worktrees without manual steps (plan 2026-12-21-2012-worktrees): the
// pure rules of the cockpit for a plan in a worktree, its landing and removal.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { sessionsIn } from '../../plugins/dforge/hooks/cockpit/agents.mjs';
import { claimFrom, claimText, isMergeStale, landingHereWords, mergeClaimName, mergeClaimWords, mergeTurnWords, MERGE_STALE_MS, staleClaims } from '../../plugins/dforge/hooks/cockpit/claims.mjs';
import { closeLookWords } from '../../plugins/dforge/hooks/cockpit/landing.mjs';
import { insideOf, isClosed, isOver, landingState, parsePlan, parseReport, toRemove } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { committedArgs, committedFrom, trackFrom, unreadArgs } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import { BACKGROUND_WHY, backgroundArgv, backgroundWords, closeOf, landingAsk, landingPrompt } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { changedSince, goesWith, sizeText } from '../../plugins/dforge/hooks/cockpit/view.mjs';

const fixture = name => fs.readFileSync(fileURLToPath(new URL(`fixtures/cockpit/${name}`, import.meta.url)), 'utf8');
const PLAN = fixture('export-csv.md');
const REPORT = fixture('export-csv.verify.md');
const CLEAN = parseReport(REPORT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |'));
const GAPS = parseReport(REPORT);
const LINES = '**Branch:** dforge/2026-12-21-0930-export-csv\n**Worktree:** .claude/worktrees/2026-12-21-0930-export-csv\n';
const withLines = text => text.replace('**Approved:** 2026-12-10\n', `**Approved:** 2026-12-10\n${LINES}`);
const landed = text => text.replace('**Approved:** 2026-12-10\n', '**Approved:** 2026-12-10\n**Landed:** 2026-12-22 a1b2c3d, from e4f5a6b\n');
const PLAIN = parsePlan(PLAN);
const IN_WT = parsePlan(withLines(PLAN));

test('isClosed: a clean report does not close a plan that still has its Worktree line; isOver does', () => {
  assert.equal(isClosed(PLAIN, CLEAN), true);
  assert.equal(isClosed(IN_WT, CLEAN), false, 'it stays open until Close takes the line out');
  assert.equal(isOver(IN_WT, CLEAN), true, "a finished run's record still goes at the report");
  assert.equal(isOver(PLAIN, CLEAN), true);
  assert.equal(isOver(IN_WT, GAPS), false);
  assert.equal(isOver(IN_WT, null), false);
  const closed = parsePlan(withLines(PLAN).replace('**Approved:** 2026-12-10\n', '**Approved:** 2026-12-10\n**Closed:** 2026-12-22 — landed on the owner\'s word\n'));
  assert.equal(isClosed(closed, null), true);
  assert.equal(isOver(closed, null), true);
});

test('parsePlan reads the Landed line', () => {
  assert.equal(PLAIN.landed, null);
  assert.equal(parsePlan(landed(PLAN)).landed, '2026-12-22 a1b2c3d, from e4f5a6b');
  assert.equal(parsePlan(PLAN.replace('**Approved:** 2026-12-10\n', '**Approved:** 2026-12-10\n**Landed:** -\n')).landed, null);
});

test('landingState: land, a pull request opened, a Close stopped after its step 1, landed', () => {
  const pushed = trackFrom('origin/dforge/2026-12-21-0930-export-csv\t\n');
  const gone = trackFrom('origin/dforge/2026-12-21-0930-export-csv\tgone\n');
  const ahead = trackFrom('origin/dforge/2026-12-21-0930-export-csv\tahead 1\n');
  const none = trackFrom('\t\n');
  assert.equal(landingState(IN_WT, IN_WT, CLEAN, none), 'land');
  assert.equal(landingState(IN_WT, IN_WT, GAPS, none), 'land', 'under a report with gaps too');
  assert.equal(landingState(IN_WT, IN_WT, CLEAN, pushed), 'land', 'the live copy still has its line: no Close ran');
  assert.equal(landingState(IN_WT, PLAIN, CLEAN, pushed), 'pull request');
  assert.equal(landingState(IN_WT, PLAIN, CLEAN, gone), 'pull request', 'the remote deleted the branch after its merge');
  assert.equal(landingState(IN_WT, PLAIN, CLEAN, none), 'land', 'a Close that stopped after its step 1, or leave the branch');
  assert.equal(landingState(IN_WT, PLAIN, CLEAN, ahead), 'land', 'a push that failed leaves the branch ahead');
  assert.equal(landingState(IN_WT, PLAIN, CLEAN, null), 'land');
  assert.equal(landingState(parsePlan(landed(withLines(PLAN))), PLAIN, CLEAN, pushed), null, 'landed');
  assert.equal(landingState(IN_WT, IN_WT, null, none), null, 'no report');
  assert.equal(landingState(IN_WT, IN_WT, { error: 'x' }, none), null);
  assert.equal(landingState(PLAIN, PLAIN, CLEAN, none), null, 'not a plan in a worktree');
  assert.equal(landingState(IN_WT, null, CLEAN, none), null, 'no live copy');
});

test('toRemove: landed worktrees of dforge, no other', () => {
  const main = 'C:/src/orders';
  const one = (piece, branch = `dforge/${piece}`, folder = `${main}/.claude/worktrees/${piece}`) => ({ folder, branch });
  const worktrees = [
    { folder: main, branch: 'main' },
    one('2026-12-21-0930-export-csv'),
    one('2026-12-20-1946-unlanded'),
    one('bgtry2', 'bgtry2'),
    one('2026-12-19-1336-elsewhere', 'dforge/2026-12-19-1336-elsewhere', 'C:/src/other/2026-12-19-1336-elsewhere'),
    one('2026-12-10-export-csv'),
    one('2026-12-18-1000-detached', null),
  ];
  const landedHere = ['2026-12-21-0930-export-csv', '2026-12-10-export-csv', 'bgtry2', '2026-12-19-1336-elsewhere', '2026-12-18-1000-detached'];
  assert.deepEqual(
    toRemove(worktrees, landedHere).map(one => one.piece),
    ['2026-12-21-0930-export-csv', '2026-12-10-export-csv'],
  );
  assert.deepEqual(toRemove(worktrees, landedHere)[0], { piece: '2026-12-21-0930-export-csv', folder: `${main}/.claude/worktrees/2026-12-21-0930-export-csv`, branch: 'dforge/2026-12-21-0930-export-csv' });
  const windows = [{ folder: 'C:\\src\\orders', branch: 'main' }, { folder: 'c:\\SRC\\orders\\.claude\\worktrees\\2026-12-21-0930-export-csv', branch: 'dforge/2026-12-21-0930-export-csv' }];
  assert.equal(toRemove(windows, landedHere).length, 1, 'a folder in either spelling');
  assert.deepEqual(toRemove([], landedHere), []);
});

test('landingPrompt and closeOf: the three landings, and look-alikes', () => {
  const path = 'D:/work/orders/.claude/worktrees/2026-12-21-0930-export-csv/docs/dforge/work/2026-12-21-0930-export-csv/plan.md';
  assert.equal(landingPrompt(path, 'merge'), `Close ${path}: merge.`);
  assert.equal(landingPrompt(path, 'pr'), `Close ${path}: pull request, before the push.`);
  assert.equal(landingPrompt(path, 'pr-merged'), `Close ${path}: pull request, merged.`);
  for (const landing of ['merge', 'pr', 'pr-merged']) assert.deepEqual(closeOf(landingPrompt(path, landing)), { plan: path, landing });
  assert.deepEqual(closeOf(`  Close ${path.replace(/\//g, '\\')}: merge  `), { plan: path, landing: 'merge' }, 'backslashes, no period');
  assert.deepEqual(closeOf(`Close '${path}': pull request, merged.`), { plan: path, landing: 'pr-merged' }, 'quoted');
  assert.equal(closeOf(`Close ${path}: leave the branch.`), null, 'nothing lands in the main checkout');
  assert.equal(closeOf('Close the door: merge.'), null);
  assert.equal(closeOf(`Close ${path}: merge it later.`), null);
  assert.equal(closeOf(`Please Close ${path}: merge.`), null);
  // A Close goes by its first line (plan 2026-12-22-0422-runs-to-the-end, D8): the cockpit's own after a run says more below it.
  assert.deepEqual(closeOf(`Close ${path}: merge.\nAnd more.`), { plan: path, landing: 'merge' });
  assert.equal(closeOf(`And more.\nClose ${path}: merge.`), null, 'only its first line');
  // The rules by their whole path: a session that was cleared looked for the name on the disk, and took another version's (Verify of that plan).
  const rules = 'C:/plugins/dforge 7/skills/verifying/landing.md';
  for (const landing of ['merge', 'pr']) {
    const text = landingPrompt(path, landing, { rules, isAfterRun: true });
    assert.deepEqual(closeOf(text), { plan: path, landing });
    assert.equal(text, `${landingPrompt(path, landing)}\nThe cockpit sent this after the auto run's report, and nobody is at the prompt. Read \`${rules}\` (dforge:verifying's landing.md) first, then land the branch as it says.`);
    // Where the default branch has moved, the turn is told that it lands nothing (D9).
    assert.equal(landingPrompt(path, landing, { rules, isAfterRun: true, moved: 'main' }), `${text}\nmain has commits that the plan's branch lacks: in this turn bring the branch up to date, as §2 there says, and land nothing.`);
  }
  // A plan of this checkout while it stands on another branch (D11): its branch is named, the file may be on it alone.
  const away = landingPrompt(path, 'pr', { rules, branch: 'dforge/csv' });
  assert.equal(away, `${landingPrompt(path, 'pr')}\nThe plan is on its branch dforge/csv, and this checkout stands on another: go there first, as §1 of \`${rules}\` (dforge:verifying's landing.md) says.`);
  assert.deepEqual(closeOf(away), { plan: path, landing: 'pr' });
  assert.equal(landingPrompt(path, 'pr', { rules, isAfterRun: true, branch: 'dforge/csv' }).split('\n').length, 3);
  // Asked once how it ended (D12): no Close of its own.
  assert.ok(landingAsk(path, rules).startsWith(`The landing of ${path} ended without one of the four last lines of §4 of \`${rules}\` (dforge:verifying's landing.md), or `));
  assert.equal(closeOf(landingAsk(path, rules)), null);
  assert.equal(closeOf(''), null);
  assert.equal(closeOf(undefined), null);
});

test('a Close is told the rules it lands by and what the cockpit sees of its branch: one question to the owner for all that speaks against it (E3.104, E3.156, E3.166, E3.154, E3.164, E3.167, E3.168)', () => {
  const said = over => closeLookWords({ landing: 'merge', skills: 'D:/p/skills', branch: 'dforge/csv', into: 'main', ...over });
  const RULES = 'Read `D:/p/skills/planning/worktree.md`, "Close it", first, and look before each step: a Close that broke off may have done a part.';
  assert.equal(said({}), RULES);
  assert.equal(
    said({ doubts: ["its report does not cover the branch's last commit", 'its branch was made from feat/base, not from main'] }),
    `${RULES} The cockpit sees what the owner may not know: its report does not cover the branch's last commit; its branch was made from feat/base, not from main. Say so and ask them before you land anything.`,
  );
  assert.match(said({ hasMoved: true }), /main has commits that the branch lacks: first bring the branch up to date as §2 of `D:\/p\/skills\/verifying\/landing\.md` says, its gates too; once they pass land it in this same turn, else land nothing and say why\.$/);
  assert.match(said({ landing: 'pr-merged' }), /Write its Landed line only when, after the pull, `git merge-base --is-ancestor dforge\/csv main` or `gh pr view dforge\/csv` says that it is merged; else write nothing and say so\.$/);
  // With a branch that the plan names no more, the request alone says it.
  assert.match(said({ landing: 'pr-merged', branch: null }), /only when, after the pull, `gh pr view` says that it is merged;/);
  assert.match(said({ others: ['notes.md', 'a.ts'] }), /Not committed where it was built, and so not in the branch: notes\.md, a\.ts\. Name that in your message and leave it as it is; it holds nothing up\.$/);
  assert.match(said({ others: Array.from({ length: 300 }, (_, i) => `out/${i}.txt`) }), /out\/19\.txt, and 280 more\. Name/);
  assert.match(said({ isPart: true }), /It is a part of a design: when it is the last one to land, take "The last part to land" of `D:\/p\/skills\/planning\/parts\.md` too\.$/);
  // The landing after a run has rules of its own, named in its prompt.
  assert.equal(said({ isAfterRun: true }), '');
  assert.match(said({ isAfterRun: true, others: ['notes.md'] }), /^Not committed where it was built/);
  assert.doesNotMatch(said({ doubts: ['x\u001b[2J'], others: ['y\u001b[2J'] }), /\u001b/);
});

test('backgroundArgv: the call the cockpit makes, the same as the line it gives', () => {
  const plan = 'C:/src/orders/.claude/worktrees/2026-12-21-0930-export-csv/docs/dforge/work/2026-12-21-0930-export-csv/plan.md';
  assert.deepEqual(backgroundArgv({ piece: '2026-12-21-0930-export-csv', mode: 'auto', plan }), ['claude', '--bg', '--name', '2026-12-21-0930-export-csv', '--permission-mode', 'auto', `/dforge:cockpit run ${plan}`]);
  assert.equal(backgroundArgv({ piece: 'x', mode: 'default', plan })[5], 'manual', 'never wider than the session');
  assert.equal(backgroundArgv({ piece: 'x', mode: undefined, plan })[5], 'manual');
  const words = backgroundWords({ mainRoot: 'C:/src/orders', plan: 'docs/dforge/work/2026-12-21-0930-export-csv/plan.md', mode: 'bypassPermissions', profile: null });
  const line = words.split('\n').at(-1);
  assert.equal(line, `cd 'C:/src/orders/.claude/worktrees/2026-12-21-0930-export-csv'; claude --bg --name '2026-12-21-0930-export-csv' --permission-mode bypassPermissions '/dforge:cockpit run ${plan}'`);
});

test("BACKGROUND_WHY: it runs in this session's mode", () => {
  assert.match(BACKGROUND_WHY, /It runs in this session's permission mode, never a wider one, and waits at each prompt that mode raises until you answer it in claude attach; under bypassPermissions only its rules stop a deletion\.$/);
  assert.doesNotMatch(BACKGROUND_WHY, /its line names/);
});

test('the merge claim: one file per main checkout, stale after ten minutes, words for a press and a turn', () => {
  assert.equal(mergeClaimName('C:/src/orders'), mergeClaimName('c:\\SRC\\orders\\'));
  assert.notEqual(mergeClaimName('C:/src/orders'), mergeClaimName('C:/src/other'));
  assert.match(mergeClaimName('C:/src/orders'), /^merge-[0-9a-f]{28}\.json$/);
  const at = new Date(2026, 11, 21, 14, 2).getTime();
  const claim = claimFrom(claimText('7c1d0e2a-1111-2222-3333-444455556666', at));
  assert.equal(MERGE_STALE_MS, 600_000);
  assert.equal(isMergeStale(claim, at + 10 * 60_000), false);
  assert.equal(isMergeStale(claim, at + 11 * 60_000), true);
  assert.equal(isMergeStale(null, at), true, 'one that cannot be read');
  assert.equal(mergeClaimWords(claim, at + 60_000), 'session 7c1d0e2a is landing a plan in this checkout, since 14:02. Press again to land all the same.');
  assert.equal(mergeTurnWords(claim, at + 60_000), 'dforge: session 7c1d0e2a is landing a plan in this checkout since 14:02: land nothing now; say so and stop.');
  assert.equal(landingHereWords(claim), 'session 7c1d0e2a is landing here');
  assert.deepEqual(staleClaims([{ name: mergeClaimName('C:/src/orders'), kind: 'file', mtimeMs: 0 }], at), [], 'not a note claim');
});

// Plan 2026-12-22-2351-runs-and-sessions, D8a.
test('insideOf: a path is one of the innermost checkout around it, never of the main one a worktree lies in (A3.201)', () => {
  assert.equal(insideOf('C:\\src\\Orders\\src\\Csv.ts', 'c:/src/orders/'), 'src/Csv.ts');
  assert.equal(insideOf('/repo', '/repo'), '');
  for (const path of ['/repo/.claude/worktrees/export-csv', '/repo/.claude/worktrees/export-csv/src/a.ts', '/repository/a.ts', '/other/a.ts']) assert.equal(insideOf(path, '/repo'), null, path);
  assert.equal(insideOf('/repo/.claude/worktrees/export-csv/src/a.ts', '/repo/.claude/worktrees/export-csv'), 'src/a.ts');
  assert.equal(insideOf('/repo/.claude/settings.json', '/repo'), '.claude/settings.json');
  assert.equal(insideOf('D:/Repo/.Claude/Worktrees/x/a.ts', 'D:/Repo'), null, 'Windows spells a folder in more than one case');
});

test('sessionsIn: the sessions that stand in a folder, in both spellings', () => {
  const json = JSON.stringify([
    { pid: 1, cwd: 'C:\\src\\orders\\.claude\\worktrees\\export-csv', kind: 'background', sessionId: '5f3a9c1e-aaaa-bbbb-cccc-dddddddddddd', name: 'export-csv', status: 'busy' },
    { pid: 2, cwd: 'c:/SRC/orders/.claude/worktrees/export-csv/src', kind: 'interactive', sessionId: '1a2b3c4d-aaaa-bbbb-cccc-dddddddddddd', name: 'x', status: 'idle' },
    { pid: 3, cwd: 'C:/src/orders', kind: 'interactive', sessionId: '99999999-aaaa', status: 'idle' },
    { pid: 4, cwd: 'C:/src/orders/.claude/worktrees/export-csv-2', kind: 'background', sessionId: '88888888-aaaa', status: 'idle' },
    { pid: 5, kind: 'background' },
  ]);
  const found = sessionsIn(json, 'C:/src/orders/.claude/worktrees/export-csv');
  assert.deepEqual(found.map(one => [one.id, one.kind, one.status]), [['5f3a9c1e', 'background', 'busy'], ['1a2b3c4d', 'interactive', 'idle']]);
  assert.deepEqual(sessionsIn('not json', 'C:/x'), []);
  assert.deepEqual(sessionsIn('{}', 'C:/x'), []);
  // A parsed list too; one without a cwd is nowhere, and one in a worktree is not in the main checkout around it (A3.201).
  assert.deepEqual(sessionsIn(JSON.parse(json), 'C:/src/orders').map(one => one.id), ['99999999']);
});

test('sessionsIn: a background session goes by the short id claude agents gives it, which outlives its conversation (phase 5, bg drive)', () => {
  // Claude Code 2.1.353: a background session's `id` is what claude --bg printed; its sessionId is the conversation's, new after each clear.
  const json = JSON.stringify([
    { pid: 3196, id: '49fea3d9', cwd: 'C:\\src\\orders\\.claude\\worktrees\\export-csv', kind: 'background', sessionId: 'ee4c40a0-05df-4eb7-aa4f-c22936124be2', status: 'busy', state: 'working' },
    { pid: 2, cwd: 'C:/src/orders/.claude/worktrees/export-csv', kind: 'interactive', sessionId: '1a2b3c4d-aaaa-bbbb-cccc-dddddddddddd', status: 'idle' },
  ]);
  assert.deepEqual(sessionsIn(json, 'C:/src/orders/.claude/worktrees/export-csv').map(one => one.id), ['49fea3d9', '1a2b3c4d']);
});

test('sizeText', () => {
  assert.equal(sizeText(0), '0 B');
  assert.equal(sizeText(512), '512 B');
  assert.equal(sizeText(1024), '1 KB');
  assert.equal(sizeText(1.2 * 1024 ** 3), '1.2 GB');
  assert.equal(sizeText(15.4 * 1024 ** 2), '15 MB');
});

const SEEN = {
  status: [
    { path: 'notes.txt', state: 'untracked' },
    { path: 'tmp/run.log', state: 'untracked' },
    { path: 'a.txt', state: 'untracked' },
    { path: 'b.txt', state: 'untracked' },
  ],
  ignored: [{ name: 'artifacts/', bytes: 1.2 * 1024 ** 3, isOver: false }, { name: 'node_modules/', bytes: 0, isOver: true }, { name: '.env', bytes: 1024, isOver: false }],
  sessions: ['5f3a9c1e'],
  branch: 'dforge/2026-12-21-0930-export-csv',
};
const text = rows => rows.map(row => row.map(one => one.text).join(''));

test('goesWith: what goes with a worktree, and which button removes it', () => {
  const nothing = goesWith({ status: [], ignored: [], sessions: [], branch: 'dforge/x' }, 52);
  assert.equal(nothing.button, 'Remove');
  assert.deepEqual(text(nothing.rows), ['  Goes with it: its branch, nothing else.']);
  const much = goesWith(SEEN, 52);
  assert.equal(much.button, 'Force remove');
  assert.deepEqual(text(much.rows), [
    '  Goes with it:',
    '  ? 4 untracked: notes.txt, tmp/run.log, a.txt, and',
    '    1 more',
    '  ◌ ignored: artifacts/ 1.2 GB, node_modules/ over',
    '    20,000 files, .env 1 KB',
    '  ■ background session 5f3a9c1e will be stopped',
    '  ▸ its branch dforge/2026-12-21-0930-export-csv',
  ]);
  const changed = goesWith({ ...SEEN, status: [{ path: 'src/a.mjs', state: 'modified' }], ignored: [], sessions: [] }, 52);
  assert.equal(changed.button, 'Force remove', 'a changed file goes too');
  assert.deepEqual(text(changed.rows).slice(1, 2), ['  ● 1 changed: src/a.mjs']);
  const only = goesWith({ ...SEEN, status: [], sessions: [] }, 52);
  assert.equal(only.button, 'Remove', 'ignored files alone need no force');
  const many = goesWith({ ...SEEN, status: [], sessions: [], ignored: Array.from({ length: 7 }, (_, i) => ({ name: `f${i}`, bytes: 1, isOver: false })) }, 80);
  assert.deepEqual(text(many.rows).slice(1, 2), ['  ◌ ignored: f0 1 B, f1 1 B, f2 1 B, f3 1 B, f4 1 B, and 2 more']);
  assert.deepEqual(text(goesWith({ ...SEEN, isUnseen: true }, 52).rows).at(-1), '  A terminal standing in it is not seen here.');
});

test('changedSince: nothing, a file that came, and other changes', () => {
  assert.equal(changedSince(SEEN, SEEN), null);
  assert.equal(changedSince(SEEN, structuredClone(SEEN)), null);
  const more = { ...SEEN, status: [...SEEN.status, { path: 'out.csv', state: 'untracked' }] };
  assert.equal(changedSince(SEEN, more), '1 more untracked file, out.csv.');
  const two = { ...SEEN, status: [...SEEN.status, { path: 'x', state: 'modified' }, { path: 'y', state: 'modified' }] };
  assert.equal(changedSince(SEEN, two), '2 more changed files, x, y.');
  assert.equal(changedSince(SEEN, { ...SEEN, sessions: ['5f3a9c1e', '1a2b3c4d'] }), '1 more session, 1a2b3c4d.');
  assert.equal(changedSince(SEEN, { ...SEEN, ignored: SEEN.ignored.slice(1) }), 'the list is not the same.');
  assert.equal(changedSince(SEEN, { ...SEEN, ignored: [{ ...SEEN.ignored[0], bytes: 2 * 1024 ** 3 }, ...SEEN.ignored.slice(1)] }), 'the list is not the same.');
});

// ---- What git is asked before a branch lands, of a repository there is (plan 2026-12-22-2350-what-lands, phase 2) ----

/** A repository with a plan's branch out, made from `main`; `write` changes a file, `commit` writes files and answers their commit's short name. */
function repository(t) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'dforge-lands-'));
  t.after(() => fs.rmSync(at, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Toy', '-c', 'user.email=toy@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=', ...args], { cwd: at, encoding: 'utf8', timeout: 20_000 }).trim();
  const write = file => {
    fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
    fs.appendFileSync(path.join(at, file), `${file}\n`);
  };
  const commit = (subject, ...files) => {
    files.forEach(write);
    git('add', '--', ...files);
    git('commit', '-q', '-m', subject);
    return git('rev-parse', '--short', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  commit('the project', 'src/old.ts');
  git('switch', '-q', '-c', 'dforge/csv');
  // As the cockpit asks: the answer, and how git ended.
  const asks = args => {
    const { status, stdout } = spawnSync('git', args, { cwd: at, encoding: 'utf8', timeout: 20_000 });
    return { status, stdout };
  };
  return { git, commit, asks, write };
}

test('git names the code that came after the review: not the plan\'s own files, not the default branch merged in (E3.04)', t => {
  const { git, commit, asks } = repository(t);
  commit('phase 1', 'src/export.ts');
  const read = commit('the fix of F1', 'src/export.ts');
  const unread = (from = read) => asks(unreadArgs(from, git('rev-parse', 'HEAD'), 'main'));
  assert.deepEqual(unread(), { status: 0, stdout: '' });
  commit('the report', 'docs/dforge/work/csv/verify.md');
  commit("the design's status", 'docs/dforge/work/orders/design.md');
  assert.deepEqual(unread(), { status: 0, stdout: '' }, 'no reviewer reads them');
  git('switch', '-q', 'main');
  commit('another plan', 'src/other.ts');
  git('switch', '-q', 'dforge/csv');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(unread(), { status: 0, stdout: '' }, 'the gates ran on it again');
  // The remote's default branch may be ahead of the one here.
  git('switch', '-q', 'main');
  const ahead = commit('a colleague', 'src/theirs.ts');
  git('update-ref', 'refs/remotes/origin/main', ahead);
  git('reset', '-q', '--hard', 'HEAD~1');
  git('switch', '-q', 'dforge/csv');
  git('merge', '-q', '--no-edit', 'origin/main');
  assert.deepEqual(unread(), { status: 0, stdout: '' });
  const gate = commit('the red gate', 'src/export.ts', 'docs/dforge/work/csv/plan.md');
  assert.deepEqual(unread(), { status: 0, stdout: `${gate}\n` });
  const drive = commit('what the drive found', 'tests/export.test.ts');
  assert.deepEqual(unread(), { status: 0, stdout: `${drive}\n${gate}\n` });
  assert.notEqual(unread('1234567').status, 0, 'a commit there is not says nothing, and lands nothing');
});

test("git names the files that a branch's own commits hold, from a commit on: a staged file of the owner's goes along with a bare commit, never with one by name (B3.92, F3.56, D3.02)", t => {
  const { git, commit, asks, write } = repository(t);
  const begun = commit('phase 1, with the owner there', 'src/export.ts');
  const files = (since = begun) => {
    const { status, stdout } = asks(committedArgs(git('rev-parse', 'HEAD'), 'main', since));
    return status === 0 ? committedFrom(stdout).sort() : status;
  };
  assert.deepEqual([files(), files(null)], [[], ['src/export.ts']], 'what was there as the run began is no fault of its own');
  // The owner's half change is staged, and another file of theirs new, its name not ASCII.
  write('config/key.ts');
  write('Dữ liệu.md');
  git('add', '--', 'config/key.ts');
  write('src/csv.ts');
  git('add', '--', 'src/csv.ts');
  git('commit', '-q', '-m', 'phase 2, by name', '--', 'src/csv.ts');
  assert.deepEqual([files(), git('diff', '--cached', '--name-only')], [['src/csv.ts'], 'config/key.ts'], 'as the prompt of a run says');
  write('src/csv.ts');
  git('add', '-A');
  git('commit', '-q', '-m', 'phase 3, all of it');
  assert.deepEqual(files(), ['Dữ liệu.md', 'config/key.ts', 'src/csv.ts']);
  // The default branch merged in brings files that are no commit of the run's.
  git('switch', '-q', 'main');
  commit('another plan', 'src/other.ts');
  git('switch', '-q', 'dforge/csv');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(files(), ['Dữ liệu.md', 'config/key.ts', 'src/csv.ts']);
  assert.notEqual(asks(committedArgs('1234567', 'main', null)).status, 0);
  assert.deepEqual(files('1234567'), ['Dữ liệu.md', 'config/key.ts', 'src/csv.ts', 'src/export.ts'], 'with no such commit every one of the branch counts');
});
