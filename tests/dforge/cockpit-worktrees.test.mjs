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
import { claimFrom, claimText, isMergeStale, landingHereWords, mergeClaimName, mergeClaimWords, mergeLostWords, mergeTakenWords, mergeTurnWords, MERGE_STALE_MS, moreAgainWords, moreTurnWords, moreWords, staleClaims } from '../../plugins/dforge/hooks/cockpit/claims.mjs';
import { closeLookWords } from '../../plugins/dforge/hooks/cockpit/landing.mjs';
import { insideOf, isClosed, isOver, landingState, parsePlan, parseReport, ownersLines, toRemove } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { LOOSE_FILES, SEES_ALL, committedArgs, committedFrom, ignoredIn, statusFrom, trackFrom, unreadArgs } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import { BACKGROUND_WHY, backgroundArgv, backgroundWords, closeOf, landingAsk, landingPrompt } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { changedSince, goesWith, sizeText, staysWords } from '../../plugins/dforge/hooks/cockpit/view.mjs';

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

test("ownersLines: what the owner wrote into the main checkout's copy of a plan that a worktree builds, and nothing that the build or a landing did (A3.48, R7)", () => {
  const main = withLines(PLAN).replace('## Phases', '- The notes: C:/src/orders/docs/dforge/work/x/notes.md\n- [ ] Write the reader\n- Check: `npm test`\n\nA paragraph that somebody\nwrapped by hand.\n\n<one line per decision made during the build>\n\n## Phases');
  const built = main
    .replace('**Worktree:**', '**Landing:** see worktree.md\n**Worktree:**')
    .replace('C:/src/orders/docs', 'C:/src/orders/.claude/worktrees/x/docs')
    .replace('- [ ] Write', '- [x] Write')
    .replace('- Check: `npm test`', '- Check: `npm test -- --run`')
    .replace('A paragraph that somebody\nwrapped by hand.', 'A paragraph that\nsomebody wrapped by hand.')
    .replace('<one line per decision made during the build>', '- 2026-12-21 phase 3: streams, not one string')
    .replace(/(### Phase 3: [^\n]+)/, '$1 (building from 1a2b3c4)');
  assert.notEqual(built, main);
  assert.deepEqual(ownersLines(main, main), []);
  assert.deepEqual(ownersLines(main, built), []);
  // A landing takes lines out of the live copy, and writes the pull request's into both.
  const pushed = main.replace(LINES, '').replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Pull request:** https://github.com/acme/orders/pull/7');
  assert.deepEqual(ownersLines(main.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Pull request:** https://github.com/acme/orders/pull/7'), pushed), []);
  // The owner's: a line of its own anywhere, an ask behind the others of its line, a clause behind a step.
  const added = (text, from, to) => text.replace(from, () => to);
  assert.deepEqual(ownersLines(added(main, '## Phases', '7. Leave out the test orders.\n\n## Phases'), built), ['7. Leave out the test orders.']);
  assert.deepEqual(ownersLines(`${main}\nP.S. the header stays bold`, built), ['P.S. the header stays bold']);
  assert.deepEqual(ownersLines(`${main}\nNone yet.\n\nNone of the test orders, please`, built), ['None of the test orders, please']);
  const asked = /\*\*Asked:\*\*[^\n]*/.exec(main)[0];
  assert.deepEqual(ownersLines(added(main, asked, `${asked} 9. And as PDF.`), built), ['9. And as PDF.']);
  assert.deepEqual(ownersLines(added(main, '- Check: `npm test`\n', '- Check: `npm test`\n- Later: ask Nam about the header\n'), built), ['- Later: ask Nam about the header']);
  assert.deepEqual(ownersLines(added(main, '- [ ] Write the reader', '- [ ] Write the reader, and keep the old one'), main), [', and keep the old one']);
});

test("ownersLines: an entry that the owner writes into the Log on a day of the build is theirs, in whatever form the build writes its own: an entry is added, and stands in no other line's place (D6, A3.48)", () => {
  const main = withLines(PLAN);
  for (const form of ['- 2026-12-21 · ', '- 2026-12-21 · phase 3 · ', '- 2026-12-21 phase 3: ', '- 2026-12-21: ', '* 2026-12-21 ']) {
    const built = `${main}${form}streams, not one string\n${form}the header is written once\n`;
    assert.deepEqual(ownersLines(main, built), [], form);
    assert.deepEqual(ownersLines(`${main}${form}do not land before Friday\n`, built), [`${form}do not land before Friday`]);
  }
  // So one that reads otherwise in the live plan is named too, whoever changed it: of 1,483 entries in the histories of 14 real plans one was.
  const [entry] = /^- 2026-12-11 .*$/m.exec(main);
  assert.deepEqual(ownersLines(main, main.replace(entry, entry.replace('keeps', 'still keeps'))), [entry]);
});

test('ownersLines: an ask that reads otherwise is the owner\'s, in the head line and in a list; one that a session added or struck out in the live plan is not (A3.48)', () => {
  const head = '# Export\n\n**Asked:** 1. Export the orders. 2. Keep the order of the columns. 3. Files of over 1M rows.\n**Approved:** 2026-12-10\n\n## Phases\n\n### Phase 1: All\n';
  assert.deepEqual(ownersLines(head.replace('over 1M', 'over 5M'), head), ['3. Files of over 5M rows.']);
  const list = head.replace(/\*\*Asked:\*\* .*\n/, '').replace('## Phases', '## Asked\n\n1. Export the orders.\n2. Keep the order of the columns.\n3. Files of over 1M rows.\n\n## Phases');
  assert.deepEqual(ownersLines(list.replace('over 1M', 'over 5M'), list), ['3. Files of over 5M rows.']);
  assert.deepEqual(ownersLines(head, head.replace(' 3. Files of over 1M rows.', ' 3. Files of over 1M rows. 4. And as PDF.')), []);
  assert.deepEqual(ownersLines(list, list.replace('3. Files of over 1M rows.', '~~3. Files of over 1M rows.~~ dropped: not now')), []);
});

test("ownersLines: a path into the plan's folder, which the making of a worktree writes anew in its copy, is no word of the owner's, in an ask neither (R7)", () => {
  const at = folder => `# Export\n\n**Asked:** 1. Export as in ${folder}/docs/dforge/work/x/mock.html. 2. Keep the order.\n**Approved:** 2026-12-10\n\n${folder}/docs/dforge/work/x/notes.md has the numbers\n\n## Phases\n\n### Phase 1: All\n`;
  for (const main of ['D:/src/orders', 'D:\\src\\orders', '/home/an/orders']) {
    const live = at(`${main}/.claude/worktrees/2026-12-10-export`);
    assert.deepEqual(ownersLines(at(main), live), [], main);
    assert.deepEqual(ownersLines(at(main).replace('Export as in', 'Export, sorted, as in'), live), [`1. Export, sorted, as in ${main}/docs/dforge/work/x/mock.html.`], 'what they changed beside one is');
  }
});

test("the words of what the main checkout's copy says more: each line quoted, ten at most, a long one cut (D6)", () => {
  assert.equal(moreWords([]), null);
  assert.equal(moreWords(['3. Leave out the test orders.', 'P.S. bold']), 'your copy of the plan in the main checkout says more: "3. Leave out the test orders.", "P.S. bold"');
  assert.equal(moreWords(Array.from({ length: 12 }, (_, i) => `line ${i}`)), `your copy of the plan in the main checkout says more: ${Array.from({ length: 10 }, (_, i) => `"line ${i}"`).join(', ')}, and 2 more lines`);
  assert.equal(moreWords(['x'.repeat(300)]), `your copy of the plan in the main checkout says more: "${'x'.repeat(120)}…"`);
  assert.equal(moreAgainWords(moreWords(['a b'])), 'your copy of the plan in the main checkout says more: "a b". Press again to land all the same.');
  assert.equal(moreTurnWords(['a b'], 'C:/src/orders/docs/dforge/work/x/plan.md'), 'dforge: the copy of this plan in the main checkout, C:/src/orders/docs/dforge/work/x/plan.md, says more than the one that lands: "a b". Once the branch is in, that copy goes: before your first step name these words to the owner and ask what becomes of them.');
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
  // A press of Pull request opens one, and writes the line that It is merged goes by.
  assert.equal(said({ landing: 'pr' }), `${RULES} Its pull request is the step of that name in §3 of \`D:/p/skills/verifying/landing.md\`: push, open it, write its line into the plan.`);
  assert.match(said({ hasMoved: true }), /main has commits that the branch lacks: first bring the branch up to date as §2 of `D:\/p\/skills\/verifying\/landing\.md` says, its gates too; once they pass land it in this same turn, else land nothing and say why\.$/);
  // With no look in time the session is told to look, and what to do as if the cockpit had seen it; a request that is merged has nothing to look for.
  assert.equal(
    said({ isLate: true, branch: null, into: null }),
    `${RULES} The cockpit could not look at the branch in time: look yourself. When code was committed after the commits that the report's Head and Reviewed lines name, say so and ask the owner before you land anything. When the default branch has commits that the branch lacks, first bring the branch up to date as §2 of \`D:/p/skills/verifying/landing.md\` says, its gates too; once they pass land it in this same turn, else land nothing and say why.`,
  );
  assert.equal(said({ landing: 'pr-merged', isLate: true }), said({ landing: 'pr-merged' }));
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
  // Who takes over a claim that lapsed hears whose it was, and who lost one that it holds hears who has it (plan 2026-12-22-2352-removing-pressing-showing, D5).
  assert.match(mergeTakenWords(claim, at + 86_400_000), /in this checkout at 14:02 on Dec 21 and never said/);
  assert.equal(mergeTakenWords(claim, at + 11 * 60_000), "dforge: session 7c1d0e2a was landing a plan in this checkout at 14:02 and never said that it ended: look at git status and at the plans' files here before your first step, for its landing may be half done.");
  assert.match(mergeTakenWords(null, at), /^dforge: a session was landing a plan in this checkout and never said that it ended: look at git status/);
  assert.equal(mergeLostWords(claim), 'dforge: session 7c1d0e2a took over the landing in this checkout at 14:02 and may be at work in it now: look at git status before your next step, undo nothing that is not yours, and say so to the owner.');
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

test('statusFrom: what a worktree holds that no commit has, each name whole and as the disk has it (A3.15, G3.50, H3.20)', () => {
  const said = ['R  packages/api/b.ts', 'packages/api/a.ts', ' M src/a.c', '?? tmp/', '?? tên có dấu.txt', '!! .env', '!! Dữ liệu/', '!! packages/api/v1/.env', '!! with space.db', '!! "quoted".db', ''].join('\0');
  assert.deepEqual(statusFrom(said), {
    status: [
      { path: 'packages/api/b.ts', state: 'changed' },
      { path: 'src/a.c', state: 'changed' },
      { path: 'tmp/', state: 'untracked' },
      { path: 'tên có dấu.txt', state: 'untracked' },
    ],
    ignored: ['.env', 'Dữ liệu/', 'packages/api/v1/.env', 'with space.db', '"quoted".db'],
  });
  assert.deepEqual(statusFrom(''), { status: [], ignored: [] });
});

test('ignoredIn: what a build makes again stands by itself, everything else is named (F3.59)', () => {
  const web = ['.cache/', '.env', '.next/', '.turbo/', 'coverage/', 'docs/dforge/', 'local.db', 'node_modules/'];
  assert.deepEqual(ignoredIn(web), { made: ['.cache/', '.next/', '.turbo/', 'coverage/', 'node_modules/'], named: ['.env', 'local.db', 'docs/dforge/'], more: [] });
  assert.deepEqual(ignoredIn([]), { made: [], named: [], more: [] });
  // By its name at the top alone: further down it may be the owner's, and a file is no folder.
  assert.deepEqual(ignoredIn(['data/.cache/', 'dist', 'packages/a/build/']), { made: [], named: ['dist', 'data/.cache/', 'packages/a/build/'], more: [] });
});

test('ignoredIn: twenty names, `.env` and then the rarest kinds first, of a kind that has no room three, the rest counted by the first folder they stand in (F3.59, R2)', () => {
  const objects = Array.from({ length: 2000 }, (_, i) => `src/${i % 40}/f${String(i).padStart(4, '0')}.o`);
  const built = ignoredIn([...objects, 'tests/a.o', 'a.o', 'packages/api/v1/.env', 'zz/secrets.json', 'local.db']);
  assert.deepEqual(built, { made: [], named: ['packages/api/v1/.env', 'local.db', 'zz/secrets.json', 'a.o', 'tests/a.o', 'src/0/f0000.o'], more: [{ folder: 'src/', count: 1999 }] });
  // A workspace of thirty packages: what each install and build made does not stand before the one file nobody can bring back.
  const packages = Array.from({ length: 30 }, (_, i) => `packages/p${String(i).padStart(2, '0')}`);
  const wide = ignoredIn(packages.flatMap(one => [`${one}/dist/`, `${one}/node_modules/`]).concat('packages/p07/.env', 'apps/web/node_modules/'));
  assert.deepEqual(wide.named, ['packages/p07/.env', 'packages/p00/dist/', 'packages/p01/dist/', 'packages/p02/dist/', 'apps/web/node_modules/', 'packages/p00/node_modules/', 'packages/p01/node_modules/']);
  assert.deepEqual(wide.more, [{ folder: 'packages/', count: 55 }]);
  // As many as git's answer holds before the host cuts it.
  assert.deepEqual(ignoredIn(Array.from({ length: 40_000 }, (_, i) => `src/${i % 97}/file${i}.o`)).more, [{ folder: 'src/', count: 39_997 }]);
  // Twenty-three kinds of one file each: twenty have a name. Those at the top stand in no folder.
  const kinds = ignoredIn(Array.from({ length: 23 }, (_, i) => `f.${String(i).padStart(2, '0')}`));
  assert.deepEqual([kinds.named.length, kinds.more], [20, [{ folder: '', count: 3 }]]);
});

test('ignoredIn: a `.env` has a name however many others are as rare and stand higher, and what an install wrote with no ending is one kind (F3.59)', () => {
  const endings = Array.from({ length: 25 }, (_, i) => `f.${String(i).padStart(2, '0')}`);
  assert.deepEqual(ignoredIn([...endings, 'packages/api/svc/.env']), { made: [], named: ['packages/api/svc/.env', ...endings.slice(0, 19)], more: [{ folder: '', count: 6 }] });
  // What husky's install writes, fifteen of its seventeen files with no ending, in a workspace with a web app.
  const hooks = ['applypatch-msg', 'commit-msg', 'h', 'post-applypatch', 'post-checkout', 'post-commit', 'post-merge', 'post-rewrite', 'pre-applypatch', 'pre-auto-gc', 'pre-commit', 'pre-merge-commit', 'pre-push', 'pre-rebase', 'prepare-commit-msg'];
  const husky = ['.gitignore', 'husky.sh', ...hooks].map(one => `.husky/_/${one}`);
  const web = ['.env', '.eslintcache', 'apps/api/data/local.db', 'apps/api/node_modules/', 'apps/web/.env', 'apps/web/.next/', 'apps/web/next-env.d.ts', 'apps/web/node_modules/', 'node_modules/', 'test-results/', 'tsconfig.tsbuildinfo'];
  assert.deepEqual(ignoredIn([...husky, ...web]), {
    made: ['node_modules/'],
    named: ['.env', 'apps/web/.env', '.eslintcache', 'test-results/', 'tsconfig.tsbuildinfo', '.husky/_/.gitignore', '.husky/_/husky.sh', 'apps/web/.next/', 'apps/web/next-env.d.ts', 'apps/api/data/local.db', 'apps/api/node_modules/', 'apps/web/node_modules/', '.husky/_/applypatch-msg', '.husky/_/commit-msg', '.husky/_/h'],
    more: [{ folder: '.husky/', count: 12 }],
  });
  // Each name of the sort is a kind of its own: the `.env` of twelve packages do not lose their room to as many `.env.local`.
  const packages = Array.from({ length: 12 }, (_, i) => `packages/p${String(i).padStart(2, '0')}`);
  const all = ignoredIn(packages.flatMap(one => [`${one}/.env`, `${one}/.env.local`]).concat('local.db'));
  const both = packages.slice(0, 5).flatMap(one => [`${one}/.env`, `${one}/.env.local`]);
  assert.deepEqual(all.named, [...both, 'local.db', ...packages.slice(5).map(one => `${one}/.env`), 'packages/p05/.env.local', 'packages/p06/.env.local']);
  assert.deepEqual(all.more, [{ folder: 'packages/', count: 5 }]);
});

test('ignoredIn: ten places at most go to `.env…` ahead of all, so that what there is only one of has a name beside them (F3.59)', () => {
  for (const count of [10, 20, 60]) {
    const envs = Array.from({ length: count }, (_, i) => `packages/p${String(i).padStart(2, '0')}`).flatMap(one => [`${one}/.env`, `${one}/.env.local`]);
    const { named } = ignoredIn([...envs, 'Dữ liệu/', 'local.db']);
    assert.deepEqual([named.slice(0, 10), named.slice(10, 12)], [envs.slice(0, 10), ['Dữ liệu/', 'local.db']], `${count}`);
  }
});

test("Remove's two questions, put to a real git: every name as it is, and no untracked file goes unasked, whatever the owner's setting (A2, A3.15, F3.58)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dforge-remove-')));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'none'), GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
  const git = (at, ...args) => spawnSync('git', args, { cwd: at, env, encoding: 'utf8', timeout: 30_000 });
  const put = (at, name, words = '1') => {
    fs.mkdirSync(path.dirname(path.join(at, name)), { recursive: true });
    fs.writeFileSync(path.join(at, name), words);
  };
  try {
    fs.writeFileSync(path.join(root, 'none'), '');
    const main = path.join(root, 'main');
    fs.mkdirSync(main);
    git(main, 'init', '-q', '-b', 'main');
    put(main, '.gitignore', 'Dữ liệu/\ndist/\n.env\n*.db\n');
    git(main, 'add', '-A');
    git(main, 'commit', '-q', '-m', 'one');
    git(main, 'config', 'status.showUntrackedFiles', 'no');
    const folder = path.join(main, '.claude/worktrees/p1');
    assert.equal(git(main, 'worktree', 'add', '-q', folder, '-b', 'dforge/p1').status, 0);
    for (const name of ['Dữ liệu/a.txt', 'dist/a.js', '.env', 'packages/api/.env', 'with space.db', 'ghi chú.txt']) put(folder, name);
    // A file touched and unchanged: a plain `git status` writes the index anew for it, with a lock that a git of the owner's would meet.
    const index = path.join(main, '.git/worktrees/p1/index');
    fs.utimesSync(path.join(folder, '.gitignore'), 1, 1);
    const before = fs.readFileSync(index);
    const asked = git(folder, ...LOOSE_FILES);
    assert.equal(asked.status, 0, asked.stderr);
    assert.deepEqual(fs.readFileSync(index), before, 'the look leaves the index as it was (A3.211)');
    const { status, ignored } = statusFrom(asked.stdout);
    assert.deepEqual(status, [{ path: 'ghi chú.txt', state: 'untracked' }]);
    assert.deepEqual([...ignored].sort(), ['.env', 'Dữ liệu/', 'dist/', 'packages/api/.env', 'with space.db'].sort());
    assert.deepEqual(ignoredIn(ignored), { made: ['dist/'], named: ['.env', 'Dữ liệu/', 'with space.db', 'packages/api/.env'], more: [] });
    for (const name of ignored) assert.ok(fs.existsSync(path.join(folder, name)), `${name} stands there under that name`);
    const refused = git(main, ...SEES_ALL, 'worktree', 'remove', folder);
    assert.match(refused.stderr, /contains modified or untracked files/);
    assert.ok(fs.existsSync(path.join(folder, 'ghi chú.txt')));
    fs.rmSync(path.join(folder, 'ghi chú.txt'));
    assert.equal(git(main, ...SEES_ALL, 'worktree', 'remove', folder).status, 0);
    assert.equal(fs.existsSync(folder), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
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
    { path: 'notes.txt', state: 'untracked', bytes: 2048 },
    { path: 'tmp/run.log', state: 'untracked', bytes: 14 * 1024 },
    { path: 'a.txt', state: 'untracked', bytes: 120 },
    { path: 'b.txt', state: 'untracked', bytes: 0 },
  ],
  ignored: [{ name: '.env', bytes: 1024, isOver: false }, { name: 'artifacts/', bytes: 1.2 * 1024 ** 3, isOver: false }],
  made: [{ name: 'dist/', bytes: 15 * 1024 ** 2, isOver: false }, { name: 'node_modules/', bytes: 330 * 1024 ** 2, isOver: true }],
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
    '  ? 4 untracked: notes.txt 2 KB, tmp/run.log 14 KB,',
    '    a.txt 120 B, b.txt 0 B',
    '  ◌ ignored: .env 1 KB, artifacts/ 1.2 GB',
    '  ◌ a build makes again: dist/, node_modules/, over',
    '    345 MB',
    '  ■ background session 5f3a9c1e will be stopped',
    '  🌿 its branch dforge/2026-12-21-0930-export-csv',
  ]);
  const changed = goesWith({ ...SEEN, status: [{ path: 'src/a.mjs', state: 'changed' }], ignored: [], made: [], sessions: [] }, 52);
  assert.equal(changed.button, 'Force remove', 'a changed file goes too');
  assert.deepEqual(text(changed.rows).slice(1, 2), ['  ● 1 changed: src/a.mjs']);
  const only = goesWith({ ...SEEN, status: [], sessions: [] }, 52);
  assert.equal(only.button, 'Remove', 'ignored files alone need no force');
  assert.deepEqual(text(goesWith({ ...SEEN, isUnseen: true }, 52).rows).at(-1), '  A terminal standing in it is not seen here.');
});

test('goesWith: untracked and changed files are named, twenty each, ahead of anything ignored; what is only counted says where (F3.59, R2, R4)', () => {
  const files = (state, n) => Array.from({ length: n }, (_, i) => ({ path: `${state[0]}${String(i).padStart(2, '0')}`, state, ...(state === 'untracked' && i < 20 ? { bytes: i } : {}) }));
  const { rows } = goesWith({ ...SEEN, status: [...files('untracked', 23), ...files('changed', 20)], more: [{ folder: 'src/', count: 1985 }, { folder: 'lib/', count: 12 }, { folder: '', count: 1 }], sessions: [] }, 400);
  assert.deepEqual(text(rows).slice(1, 4), [
    `  ? 23 untracked: ${files('untracked', 20).map((one, i) => `${one.path} ${i} B`).join(', ')}, and 3 more`,
    `  ● 20 changed: ${files('changed', 20).map(one => one.path).join(', ')}`,
    '  ◌ ignored: .env 1 KB, artifacts/ 1.2 GB, and 1,985 more in src/, 12 in lib/, 1 at the top',
  ]);
  const wide = goesWith({ ...SEEN, status: [], more: Array.from({ length: 23 }, (_, i) => ({ folder: `p${i}/`, count: 2 })) }, 900);
  assert.match(text(wide.rows)[1], /, and 2 more in p0\/, 2 in p1\/, .*, 2 in p19\/, 6 in 3 other folders$/);
  // A size that could not be read is said to be unknown, not nothing; a long name is broken after a slash or a dash, never cut, the branch's too (RM-8).
  const long = goesWith({ ...SEEN, status: [], sessions: [], made: [], ignored: [{ name: 'docs/dforge/work/2026-12-10-0930-export-csv/evidence/run.log', bytes: null, isOver: false }] }, 36);
  assert.deepEqual(text(long.rows).slice(1), ['  ◌ ignored: docs/dforge/work/2026-', '    12-10-0930-export-csv/evidence/', '    run.log size not read', '  🌿 its branch dforge/2026-12-21-', '     0930-export-csv']);
});

test("goesWith: the plan's files that the main checkout lacks, sessions that could not be listed, and a branch that stays (A3.46, R6, E3.173)", () => {
  const seen = { ...SEEN, status: [], ignored: [], made: [], sessions: [] };
  assert.deepEqual(text(goesWith({ ...seen, missing: ['verify.md', 'evidence/export.png'] }, 80).rows), [
    '  Goes with it:',
    '  ▲ the main checkout lacks, or has older: verify.md, evidence/export.png',
    '  🌿 its branch dforge/2026-12-21-0930-export-csv',
  ]);
  const unlisted = goesWith({ ...seen, sessions: null }, 80);
  assert.deepEqual([text(unlisted.rows).slice(1, 2), unlisted.button], [['  ▲ who stands in it could not be listed: no session is stopped'], 'Remove']);
  const stays = staysWords({ base: 'main', hasRemote: true, isAsked: true });
  assert.deepEqual(text(goesWith({ ...seen, stays }, 120).rows), [
    '  Goes with it: nothing but the folder.',
    '▲ Its branch stays: its commits are not in main or origin/main: not merged, or squashed into one new commit',
  ]);
  const kept = goesWith({ ...SEEN, stays }, 120);
  assert.deepEqual([text(kept.rows).at(-1), kept.button], [`▲ Its branch stays: ${stays}`, 'Force remove'], 'a branch that stays asks for no force: the untracked files do');
  assert.equal(staysWords({ base: 'main', hasRemote: false, isAsked: true }), 'its commits are not in main: not merged, or squashed into one new commit');
  assert.equal(staysWords({ base: 'trunk', hasRemote: true, isAsked: false }), 'whether trunk has its commits could not be asked');
  assert.equal(staysWords({ base: null, hasRemote: true, isAsked: false }), 'the default branch is not known here');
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
  // What the owner read is what goes: every row of the list counts.
  for (const other of [{ made: SEEN.made.slice(1) }, { made: SEEN.made.map(one => ({ ...one, bytes: 1 })) }, { more: [{ folder: 'src/', count: 1 }] }, { missing: ['verify.md'] }, { sessions: null }, { stays: 'the default branch is not known here' }]) assert.equal(changedSince(SEEN, { ...SEEN, ...other }), 'the list is not the same.', JSON.stringify(other));
  assert.equal(changedSince({ ...SEEN, sessions: null }, SEEN), '1 more session, 5f3a9c1e.');
  // The session that the press stops may write in one until then.
  assert.equal(changedSince(SEEN, { ...SEEN, status: SEEN.status.map(one => ({ ...one, bytes: 1 })) }), null, 'an untracked file that grows');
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
