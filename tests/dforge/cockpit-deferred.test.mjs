// Runs to the end (plan 2026-12-22-0422-runs-to-the-end): phases left out, the items a run defers, the approvals and
// the landing's answers, and what a report's end does with the branch.
import assert from 'node:assert/strict';
import test from 'node:test';

import { checkWords, kindOf, problemsOf } from '../../plugins/dforge/hooks/cockpit/check.mjs';
import { deferredCount, deferredGroups, itemNumbers, itemStates, itemsPath, parseItems, pickKey, pickOne, pickedGroups, planItemsPrompt, plansOnce, takesOf, takerOf } from '../../plugins/dforge/hooks/cockpit/deferred.mjs';
import {
  LANDINGS_FOLDER,
  answersChanged,
  answersLost,
  answersTaken,
  approvalsLeft,
  approvalsOf,
  baseWhy,
  coversTip,
  endOfLanding,
  goOnPrompt,
  isEvidence,
  isLandingStep,
  isOnOwners,
  isSpent,
  landingFrom,
  landingName,
  landingNow,
  landingOffer,
  landingWords,
  neverLands,
  otherLandings,
  outcomeOf,
  seenNow,
  sendWhy,
  stamped,
  toldIn,
  usesLostWords,
  verdictOf,
  withLanding,
  withUse,
} from '../../plugins/dforge/hooks/cockpit/landing.mjs';
import { keptText } from '../../plugins/dforge/hooks/cockpit/kept.mjs';
import { unlandedFrom } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import { currentPhase, currentPhases, gatesWithoutRow, isClosed, parsePlan, parseReport, sessionOf, settledPhases, stuckOf, withItems } from '../../plugins/dforge/hooks/cockpit/model.mjs';

const planOf = ({ top = '', phases = '### Phase 1: a (done)\n', gates = '', approvals = '', asks = 2 } = {}) =>
  `# Export CSV\n\n**Asked:** ${Array.from({ length: asks }, (_, i) => `${i + 1}. ask ${i + 1}`).join(' ')}\n**Approved:** 2026-12-22\n${top}\n## Approvals\n\n${approvals}\n## Phases\n\n${phases}\n## Gates\n\n${gates}\n`;
const phasesOf = (phases, items) => withItems(parsePlan(planOf({ phases })), items === undefined ? null : parseItems(items)).phases;
const numbers = phases => phases.filter(phase => phase.waits !== undefined).map(phase => phase.n);
const item = (n, { what = `item ${n}`, kind = 'approval', affects = 'nothing', state = '', judged = kind === 'your check' ? 'dforge:judge-opus' : null } = {}) =>
  `## ${n}. ${what}\n\nKind: ${kind}\nWhy: no line covers it\nAffects: ${affects}\nClosing it takes: your word\n${judged === null ? '' : `Judged: ${judged}\n`}${state}\n`;

// ---- phases left out ----

test('a phase left out names its item, is neither done nor next, and lets the run be built to its end', () => {
  const phases = phasesOf('### Phase 1: a (done)\n\n### Phase 2: b (deferred 1)\n\n### Phase 3: c\n', item(1));
  assert.deepEqual(phases.map(one => [one.name, one.done, one.deferred]), [['a', true, undefined], ['b', false, [1]], ['c', false, undefined]]);
  assert.equal(currentPhase(phases), 3);
  assert.equal(settledPhases(phases).length, 2);
  const over = phasesOf('### Phase 1: a (done)\n\n### Phase 2: b (deferred 1, 3)\n');
  assert.deepEqual(over[1].deferred, [1, 3]);
  assert.equal(currentPhase(over), 'built', 'all built allows it');
  assert.equal(parsePlan(planOf({ phases: '### Phase 1: a (deferred item 2)\n' })).marked, true);
  assert.deepEqual(phasesOf('### Phase 1: a (building from a817a595) (deferred 1)\n').map(one => [one.name, one.building, one.deferred]), [['a', null, [1]]], 'its mark takes the place of the building one');
  assert.equal(phasesOf('### Phase 1: the (deferred) maintenance\n')[0].deferred, undefined, 'only at the end of the heading');
});

test('Needs: which phases a phase waits for, none, or all before it when it says nothing', () => {
  const needs = line => parsePlan(planOf({ phases: `### Phase 1: a\n\n### Phase 2: b\n\n### Phase 3: c\n\n### Phase 4: d\n${line}\n` })).phases[3].needs;
  assert.deepEqual(needs('Delivers: asked 1 · Needs: phases 1, 3 · Changes: src/'), [1, 3]);
  assert.deepEqual(needs('Needs: phases 1 to 3 · Changes: src/'), [1, 2, 3]);
  assert.deepEqual(needs('Needs: phase 2 and 3'), [2, 3]);
  assert.deepEqual(needs('Delivers: asked 1 · Needs: none · Changes: x'), []);
  assert.equal(needs('Delivers: asked 1 · Changes: what the owner Needs: 3'), undefined, 'a part of its own alone');
  assert.equal(needs('Needs: the parser'), undefined);
});

test('only the phases an item affects wait, and those that need one of them', () => {
  const phases = '### Phase 1: a (done)\n\n### Phase 2: b (deferred 1)\n\n### Phase 3: c\nNeeds: phase 1\n\n### Phase 4: d\nNeeds: phase 2\n\n### Phase 5: e\nNeeds: phase 4\n\n### Phase 6: f\n';
  assert.deepEqual(numbers(phasesOf(phases, item(1, { affects: 'phase 4' }))), [4, 5, 6], '6 names none, so it needs all before it');
  assert.deepEqual(numbers(phasesOf(phases, item(1, { affects: 'nothing' }))), [], 'the half they need was built');
  assert.deepEqual(numbers(phasesOf(phases, item(1, { affects: 'phases 4 to 5, asked 2' }))), [4, 5, 6]);
  assert.deepEqual(numbers(phasesOf(phases)), [4, 5, 6], 'with no list the needs alone say it');
  assert.deepEqual(numbers(phasesOf(phases, item(1, { affects: 'the import' }))), [4, 5, 6], 'an Affects line that names no phase counts as none');
  assert.deepEqual(numbers(phasesOf(phases, item(1, { affects: 'phase 4', state: '**State:** dropped — not wanted' }))), [], 'a dropped item holds nothing');
  assert.deepEqual(phasesOf(phases, item(1, { affects: 'phase 4' }))[3].waits, [1]);
});

test('a run is stuck when phases are left and none can be built; one building or one free is not', () => {
  const list = item(1, { affects: 'phases 3, 4' });
  const stuck = phasesOf('### Phase 1: a (done)\n\n### Phase 2: b (deferred 1)\n\n### Phase 3: c\n\n### Phase 4: d\n', list);
  assert.deepEqual(stuckOf(stuck), { phases: [3, 4], items: [1] });
  assert.deepEqual(currentPhases(stuck), []);
  assert.equal(currentPhase(stuck), null, 'nothing is next, and it is not built');
  assert.equal(sessionOf([{ k: 1, phases: 'verify' }], currentPhase(stuck)), null);
  assert.equal(stuckOf(phasesOf('### Phase 1: a (deferred 1)\n\n### Phase 2: b\nNeeds: none\n\n### Phase 3: c\n', list)), null);
  assert.equal(stuckOf(phasesOf('### Phase 1: a (deferred 1)\n\n### Phase 3: c (building from a817a595)\n', list)), null);
  assert.equal(stuckOf(phasesOf('### Phase 1: a (done)\n\n### Phase 2: b (deferred 1)\n', list)), null, 'built');
  assert.equal(stuckOf(null), null);
});

// ---- the items ----

test('deferred.md: an item a heading, its lines in any of the ways a hand writes them', () => {
  const [one, two, three] = parseItems(
    `# Deferred: Export CSV\n\n## 1. look at the file on a phone\n\nKind: your check\nWhy: no phone here,\n  and no emulator\nAffects: asked 2\nClosing it takes: open it, look\n\n## 2. delete the old exports\n\n- **Kind:** approval\n- **Affects:** phases 5, 6 and asked 1\n\n## 3. the store key\n**Kind:** Only yours.\n**State:** dropped — the store is gone\n\n## Not an item\n`,
  );
  assert.deepEqual(one, { n: 1, what: 'look at the file on a phone', kind: 'your check', why: 'no phone here, and no emulator', affects: { phases: [], asks: [2] }, closing: 'open it, look', judged: null, dropped: null });
  assert.deepEqual([two.kind, two.affects, two.closing], ['approval', { phases: [5, 6], asks: [1] }, null]);
  assert.deepEqual([three.kind, three.dropped, three.affects], ['only yours', 'the store is gone', null]);
  assert.equal(parseItems('# Deferred\n\nNone.\n').length, 0);
  assert.equal(parseItems(item(4, { kind: 'whatever' }))[0].kind, null, 'a kind that is none of the six');
  for (const kind of ['your check', 'approval', 'only yours', 'push or release', 'your file', 'not done', 'later']) assert.equal(parseItems(item(1, { kind }))[0].kind, kind);
  assert.equal(parseItems(`\`\`\`\n${item(1)}\`\`\`\n${item(2)}`).length, 1, 'a fenced example is none');
});

test("the old docs/dforge/deferred.md reads too: no kind, a struck heading over", () => {
  const items = parseItems('# dforge: deferred work\n\n## 1. The waiting timer\n\n- **From:** plan `x`\n- **Why it is left:** no event\n- **Closing it takes:** one of: a, b\n\n## ~~2. A real limit~~\n\n- **From:** the same\n\n## 3. ~~A third~~\n');
  assert.deepEqual(items.map(one => [one.n, one.what, one.kind, one.why, one.closing, one.dropped]), [
    [1, 'The waiting timer', null, 'no event', 'one of: a, b', null],
    [2, 'A real limit', null, null, null, 'struck out'],
    [3, 'A third', null, null, null, 'struck out'],
  ]);
  assert.equal(itemsPath('docs/dforge/work/2026-12-22-1000-hello/plan.md'), 'docs/dforge/work/2026-12-22-1000-hello/deferred.md');
  assert.equal(itemsPath('docs/dforge/plans/2026-12-10-export.md'), 'docs/dforge/plans/2026-12-10-export.deferred.md');
});

test('Takes: the items a plan takes, by the piece and the numbers', () => {
  assert.deepEqual(takesOf('2026-12-21-1000-export 1, 3 · 2026-12-21-1100-import 2').takes, [{ piece: '2026-12-21-1000-export', items: [1, 3] }, { piece: '2026-12-21-1100-import', items: [2] }]);
  assert.deepEqual(takesOf('`docs/dforge/work/2026-12-21-1000-export/deferred.md` items 1 and 2; docs/dforge/deferred.md 2').takes, [{ piece: '2026-12-21-1000-export', items: [1, 2] }, { piece: 'deferred.md', items: [2] }]);
  assert.deepEqual(takesOf('the phone check'), { takes: [], unread: ['the phone check'] });
  assert.deepEqual(takesOf('-'), { takes: [], unread: [] });
  assert.deepEqual(takesOf(null), { takes: [], unread: [] });
});

test('an item is open until an approved plan takes it, over when that plan is, open again when it is given up', () => {
  const sources = [{ piece: 'export', items: parseItems(item(1) + item(2) + item(3, { state: 'State: dropped - no' })) }, { piece: 'deferred.md', items: parseItems(item(1)) }];
  const taker = (top, report = null) => takerOf('small', parsePlan(planOf({ asks: 1, top: `**Takes:** export 1 · docs/dforge/deferred.md 1\n${top}` })), report);
  const states = one => itemStates(sources, [one]).map(source => source.items.map(each => each.state));
  const clean = parseReport('## Asked items\n\n| # | Asked | Result |\n|---|---|---|\n| 1 | a | done and checked |\n\n## Gates\n\n| Gate | C | R |\n|---|---|---|\n| None | | |\n');
  assert.deepEqual(states(taker('')), [['taken', 'open', 'dropped'], ['taken']]);
  assert.deepEqual(states(taker('**Landed:** 2026-12-23 abc1234, from def5678\n')), [['over', 'open', 'dropped'], ['over']]);
  assert.deepEqual(states(taker('**Closed:** 2026-12-23 — accepted\n', clean)), [['over', 'open', 'dropped'], ['over']]);
  assert.deepEqual(states(taker('', clean)), [['over', 'open', 'dropped'], ['over']], 'closed by its clean report');
  assert.deepEqual(states(taker('**Closed:** 2026-12-23 — not wanted\n')), [['open', 'open', 'dropped'], ['open']], 'given up');
  const draft = takerOf('small', { ...parsePlan(planOf({ top: '**Takes:** export 1\n' })), approved: null }, null);
  assert.deepEqual(states(draft)[0], ['open', 'open', 'dropped']);
});

// ---- the approvals ----

const LINES = [
  '1. `rm -rf build/old`: deletes the old exports; at most the 40 files in it — approved',
  '2. `node pay.mjs`, twice: one picture each; at most 2 USD — approved',
  '3. `git push --force` : rewrites the branch — rejected',
  '4. the tool `mcp__pay__charge` with `invoice 7` and `5 USD`: charges the card; at most 5 USD — approved',
  '5. `bash drive.sh`, as often as needed: real sessions;\n   at most 90 minutes in all — approved',
  '6. `npm publish`: publishes the package — approved or rejected',
].join('\n');

test('Approvals: a rejected line may say why, an approved one is approved by that word alone', () => {
  const answerTo = end => approvalsOf(planOf({ approvals: `1. \`npm publish\`: publishes the package — ${end}` }))[0].answer;
  for (const end of ['rejected', '**rejected**.', 'rejected: not run, 2024 stays', 'rejected, 2024 stays', 'rejected (2024 stays)']) assert.equal(answerTo(end), 'rejected', end);
  for (const end of ['approved: only on Friday', 'approved, but ask me first', 'approved or rejected', 'rejected or approved', 'rejected by nobody']) assert.equal(answerTo(end), null, end);
});

test('Approvals: the exact command or tool, how often, its limit and the answer', () => {
  const lines = approvalsOf(planOf({ approvals: LINES }));
  assert.deepEqual(lines.map(one => [one.n, one.command, one.times, one.answer]), [
    [1, 'rm -rf build/old', 1, 'approved'],
    [2, 'node pay.mjs', 2, 'approved'],
    [3, 'git push --force', 1, 'rejected'],
    [4, null, 1, 'approved'],
    [5, 'bash drive.sh', null, 'approved'],
    [6, 'npm publish', 1, null],
  ]);
  assert.deepEqual([lines[3].tool, lines[3].words], ['mcp__pay__charge', ['invoice 7', '5 USD']]);
  assert.equal(lines[4].limit, 'at most 90 minutes in all');
  const only = line => approvalsOf(planOf({ approvals: line }))[0];
  assert.equal(only('1. `x`: deletes it 3 times over; at most 1 file — approved').times, 1, 'how often stands before the colon');
  assert.equal(only('1. `x`, 3 times: y — approved').times, 3);
  assert.equal(only('1. `x`, three times: y — approved').times, 3);
  for (const [said, times] of [['two times', 2], ['Two times', 2], ['one time', 1], ['1 time', 1], ['eleven times', 11], ['twelve times', 12], ['2x', 2], ['3 x', 3], ['4×', 4], ['12X, one a day', 12]]) {
    for (const line of [`1. \`x\`, ${said}: y — approved`, `1. \`x\` (${said}): y — approved`, `1. \`x\` ${said} — approved`, `1. the tool \`mcp__pay__charge\` with \`invoice 7\`, ${said}: y — approved`]) assert.equal(only(line).times, times, line);
  }
  for (const line of ['`x`, a picture at 2x: y', '`x`, 2x4 cm: y', '`x`, 2 x 100 files: y', '`x`: y, 2x — approved']) assert.equal(only(`1. ${line} — approved`).times, 1, `${line}: a size, or behind the colon`);
  assert.equal(only('1. `x`: y — approved, I think').answer, null);
  assert.equal(only('1. `x`: y — **approved**.').answer, 'approved');
  assert.equal(only('1. ``echo `date` ``: y — approved').command, 'echo `date`');
  assert.equal(only('1. delete the exports — approved').command, null, 'no command is no approval of one');
  // What no tool can be named is a command, whatever word stands before it.
  for (const command of ['npm run migrate:down', './tools/purge', 'tools\\purge.exe']) assert.deepEqual([only(`1. With the migration tool \`${command}\`, twice: the schema — approved`)].map(one => [one.command, one.tool, one.times]), [[command, null, 2]], command);
  assert.deepEqual([only('1. the tool `generate_image` with `a cat/a dog`: one — approved')].map(one => [one.command, one.tool, one.words]), [[null, 'generate_image', ['a cat/a dog']]]);
  assert.deepEqual(approvalsOf(planOf({ approvals: 'None.\n' })), []);
});

const FACTS = { root: 'D:/work/shop', piece: '2026-12-22-1000-hello', path: 'docs/dforge/work/2026-12-22-1000-hello/plan.md', title: 'Hello' };
const planText = (approvals = LINES, landsBy = 'merge') => planOf({ approvals, top: `**Lands by:** ${landsBy}\n` });
const shell = (command, tool = 'Bash') => ({ tool, command });

test("an approved command is counted and refused past its count, whichever shell runs it, and only as its line has it", () => {
  let kept = answersTaken(null, planText(), FACTS);
  const ask = (call, text = planText()) => verdictOf(kept, text, call);
  assert.deepEqual(ask(shell('rm -rf build/old')), { use: 0 });
  kept = withUse(kept, 0);
  assert.match(ask(shell('rm -rf build/old')).refuse, /line 1 .*used/);
  assert.match(ask(shell(' rm -rf build/old ', 'PowerShell')).refuse, /used/);
  assert.deepEqual(ask(shell('node pay.mjs')), { use: 1 });
  kept = withUse(withUse(kept, 1), 1);
  assert.match(ask(shell('node pay.mjs')).refuse, /used/);
  assert.match(ask(shell('git push --force')).refuse, /line 3 .*rejected/);
  assert.match(ask(shell('npm publish')).refuse, /line 6 .*not approved/);
  for (let i = 0; i < 30; i += 1) kept = withUse(kept, 4);
  assert.deepEqual(ask(shell('bash drive.sh')), { use: 4 }, 'as often as needed');
  for (const command of ['cd x && bash drive.sh', 'bash drive.sh --all', 'timeout 45m bash drive.sh', 'A=1 bash drive.sh', 'ls; bash drive.sh; ls', '(bash drive.sh)', 'ls\nbash drive.sh > out.txt']) {
    assert.match(ask(shell(command)).refuse, /line 5 .*alone, exactly/, command);
  }
  // A value with a blank in it, in quotes or put in by the shell, ends where the shell ends it.
  for (const value of ['"hello world"', "'hello world'", 'a"b c"d', '"say \\"hi you\\" twice"', '"it\\"s mine"', '\\"a', '"$(cat a.txt)"', '$(date +%s)', '"" B=\'c d\'', '$((1+2))', '--max-old-space-size=$((4*1024))', '$(f$(g))', '${B:-$((1+1))}', `"${'a harbour at dawn '.repeat(100)}"`]) {
    for (const before of ['A=', 'ls; A=', 'env A=', 'timeout 5 env A=']) assert.match(ask(shell(`${before}${value} bash drive.sh`))?.refuse ?? 'starts', /line 5 .*alone, exactly/, `${before}${value}`.slice(0, 80));
  }
  for (const command of ['ls', 'bash drive.shx', 'grep "bash drive.sh" plan.md', 'git commit -m "after rm -rf build/old"', 'npm test', 'A="run bash drive.sh once" node x.mjs', "A='bash drive.sh' ls", 'A="$B" echo bash drive.sh']) assert.equal(ask(shell(command)), null, command);
  assert.equal(verdictOf(null, planOf(), shell('ls')), null);
  assert.match(verdictOf(null, planText(), shell('rm -rf build/old')).refuse, /not approved/, 'with no file of answers nothing is');
});

test('a refused call that only names the command in a text hears where such a text goes (F3.03)', () => {
  const kept = answersTaken(null, planText(), FACTS);
  const refuse = command => verdictOf(kept, planText(), shell(command)).refuse;
  const WAY = /exactly as it stands: `bash drive\.sh`\. A text that only names it goes into a file with the Write tool, a commit message with `git commit -F <file>`\. Do not run it in another way/;
  for (const command of ["cat > verify.md <<'EOF'\nThe drive:\nbash drive.sh\nEOF", 'git commit -m "docs: the drives\n\nbash drive.sh ran once"', 'echo "step 1; bash drive.sh"', 'cd x && bash drive.sh']) assert.match(refuse(command), WAY, command);
  for (const command of ['git push --force', 'npm publish']) assert.doesNotMatch(refuse(command), /Write tool/, 'one that is the step itself');
});

test('a run pushes, merges, releases and publishes nothing by habit: known in a line of any shell; a trial, a look and a text are none (F3.01)', () => {
  for (const command of ['git push', 'git push --force origin main', 'cd /repo && git push -u origin feat/export-csv', 'git commit -m "feat: export"\ngit push', 'GIT_TERMINAL_PROMPT=0 git push', 'timeout 60 git push 2>&1 | tail -3', 'bash -c "git push"', 'git push; if ($?) { "pushed" }', 'gh pr create --fill', 'gh pr merge 12 --squash', 'gh release create v2.0.0 -n "first"', 'npm publish', 'npm publish --dry-run && npm publish', 'npm publish --dry-run=false', 'gh pr create --title "the --dry-run flag"', 'if git push; then echo ok; fi', 'while ! git push; do sleep 1; done', '! git push', 'git push && head -n 3 out.txt', 'git push origin "$(git log -n 1 --format=%H):main"', 'gh release create v2.0.0 -n', 'N=$((1+2)) git push origin main', 'NODE_OPTIONS=--max-old-space-size=$((4*1024)) npm publish']) {
    assert.match(sendWhy(command) ?? 'starts', /^dforge: no session of a run pushes, merges, releases or publishes without a line of the plan's Approvals that names the command, exactly as it stands\./, command);
  }
  for (const command of ['git push --dry-run', 'npm publish --dry-run', 'cd app && npm publish --access public --dry-run 2>&1 | tail -20', 'gh pr create --title "a; b" --dry-run', 'gh release create --help', 'git pull', 'git stash push', 'git status', 'git pushed', 'gh pr view 12', 'gh release list', 'npm run publish', 'grep -rn "git push" docs', "git commit -m 'docs: what git push does'", 'echo "- `git push -u origin x`" >> verify.md', 'git -C /tmp/toy push origin main', 'git push -n origin main', '', undefined]) assert.equal(sendWhy(command), null, String(command));
  // No step of the plan is told to be deferred for a push out of habit, and a text that names one hears where it goes.
  assert.match(sendWhy('git push'), /Go on without it; only a step of the plan that needs it is deferred, as dforge:handoff's deferred\.md says\. A text that only names it goes into a file with the Write tool, a commit message with `git commit -F <file>`\.$/);
});

test('a quoted text of several words names a push and makes none, unless a shell is given it to run; no quote in a text hides the push behind it (F3.01)', () => {
  for (const command of ['grep -rnE "gh pr create|git push" docs | head', "rg -n '(git push|npm publish)' docs", 'grep -rn "x\\|git push" README.md', 'rg "say \\"no\\"|git push" docs', `node --test --test-name-pattern="refuses a run's (git push|gh pr merge)" tests/`, 'git commit -m "docs: no run pushes\n\ngit push goes only in a landing"', '[regex]::Matches($text, "a landing (git push)")', 'find . -name "*.sh" -exec grep -l "git push" {} +', 'grep -rn --include="*.sh" -E "gh pr create|git push" .', "bash tests/all.sh --names 'git push|a merge'", 'Select-String -Path "scripts/*.sh" -Pattern "git push"', "Get-Content f | ? {$_ -match 'x|git push'}"]) assert.equal(sendWhy(command), null, command);
  const isRefused = command => assert.match(sendWhy(command) ?? 'starts', /^dforge: no session of a run pushes/, command);
  for (const shell of ['bash -c', 'bash -euo pipefail -c', 'bash --login -c', '"C:/Program Files/Git/bin/bash.exe" -lc', 'pwsh -NoProfile -Command', 'powershell -ExecutionPolicy Bypass -Command', 'cmd /c', 'cmd //c']) for (const run of ['git push', 'cd app && git push']) isRefused(`${shell} "${run}"`);
  for (const command of ['echo "$(cd app; git push)"', 'git push origin "my branch"', 'cd "my app" && git push', 'cd "C:\\My Files\\"; git push; echo "ok, done"', 'git commit -m"it is done." && git push && echo "ok, done"', "git commit -m @'\nfeat: a file\n'@\ngit push; (git status --porcelain) -join ', '", 'git commit -m @"\nfeat: a file\n"@\ngit push; Write-Output " pushed"']) isRefused(command);
  // The ways in which a session writes a commit's text, with an apostrophe, quotes, one quote alone, or a code span in it.
  const commits = [
    (text, then) => `git commit -m "$(cat <<'EOF'\n${text}\nEOF\n)" && ${then}`,
    (text, then) => `git commit -F - <<'EOF'\n${text}\nEOF\n${then}`,
    (text, then) => `git commit -m "${text.replace(/["`]/g, '\\$&')}" && ${then}`,
    (text, then) => `git commit -m '${text.replaceAll("'", `'\\''`)}' && ${then}`,
  ];
  for (const text of ['feat: a file', "fix: the run's note.", 'fix: say "no" twice', 'fix: the "first', "fix: '90s dates", 'fix: `rm "a b"` goes']) {
    for (const commit of commits) for (const last of ['echo "ok, done"', "echo 'ok, done'", 'git log -1 --format="%h %s"']) {
      isRefused(commit(text, `git push && ${last}`));
      assert.equal(sendWhy(commit(text, `git status && ${last}`)), null, commit(text, last));
    }
  }
});

test('a step is the same step in another spelling: spaces, quotes round a plain word, ./ before a path, and of rm its flags and the slash behind (F3.02)', () => {
  const lines = ['1. `rm -rf data/exports/2024`: the exports; at most 2,310 files — rejected', '2. `npm run purge`: the cache; at most 1 GB — approved', '3. `./scripts/clear.sh`: the queue; at most 10 jobs — approved', '4. `rm -r -f "data/old files"`: the old ones; at most 10 files — approved', "5. `rm -rf 'tmp/*'`: one file of that name — approved", '6. `rsync -a --delete out/ site`: the site; at most 40 files — approved', '7. `rm -rf e:`: the folder it stands in on that drive; at most 10 files — approved'].join('\n');
  let kept = answersTaken(null, planText(lines), FACTS);
  const ask = command => verdictOf(kept, planText(lines), shell(command));
  for (const command of ['rm  -rf   data/exports/2024', 'rm -rf ./data/exports/2024', 'rm -rf data/exports/2024/', 'rm -rf "data/exports/2024"', "rm -rf './data/exports/2024/'", 'rm -fr data/exports/2024', 'rm -r -f data/exports/2024', 'rm -f -R data/exports/2024', 'rm --recursive --force ./data/exports/2024/']) {
    assert.match(ask(command)?.refuse ?? 'starts', /line 1 .*was rejected/, command);
    assert.match(ask(`cd /repo && ${command} && ls`)?.refuse ?? 'starts', /line 1 .*was rejected: `rm -rf data\/exports\/2024`\. A text that only names it/, command);
  }
  // Another path, a wider one, another command, and a text.
  for (const command of ['rm -rf data/exports/2025', 'rm -rf data/exports/2024b', 'rm -rf data/exports', 'rm -r data/exports/2024', 'rm --recursive data/exports/2024', 'rm -f data/exports/2024', 'rm --force data/exports/2024', 'rsync -a data/exports/2024/ old', 'echo "rm  -rf data/exports/2024"', 'npm run purged', 'npm run "purge it"']) assert.equal(ask(command), null, command);
  // The use of an approved one is that line's use, however it is written.
  assert.deepEqual(['npm  run "purge"', 'scripts/clear.sh', "rm -rf 'data/old files'", 'rm -fr "./data/old files/"'].map(ask), [{ use: 1 }, { use: 2 }, { use: 3 }, { use: 3 }]);
  kept = withUse(withUse(kept, 1), 2);
  for (const command of ['npm  run purge', "npm run 'purge'", 'scripts/clear.sh', './scripts/clear.sh']) assert.match(ask(command)?.refuse ?? 'starts', /is used up/, command);
  for (const command of ['cd app; ./scripts/clear.sh', 'cd app; scripts/clear.sh', 'bash -c "./scripts/clear.sh"']) assert.match(ask(command)?.refuse ?? 'starts', /line 3 .*is run alone/, command);
  // What a shell takes for something else is something else.
  for (const command of ['rm -rf e:/', 'rm -rf tmp/*', 'rm -rf "data/old  files"', 'rsync -a --delete out site', 'rsync -a --delete out/ site/']) assert.equal(ask(command), null, command);
  assert.match(sendWhy('cd /repo && git  "push" origin main') ?? 'starts', /no session of a run pushes/);
});

// Run alone, exactly as it stands, such a step is refused all the same.
test('a call beside a line that is not approved hears so, and not how that line is run (F3.05)', () => {
  const refusal = (text, call, kept = answersTaken(null, text, FACTS)) => verdictOf(kept, text, call)?.refuse ?? 'starts';
  const text = planText();
  assert.match(refusal(text, shell('cd x && git push --force')), /line 3 of the plan's Approvals was rejected: `git push --force`\. A text that only names it goes into a file/);
  assert.match(refusal(text, shell('npm publish --tag next')), /line 6 of the plan's Approvals is not approved as it stands: `npm publish`\. A text that only names it goes into a file/);
  // As the owner answered it, whatever a run has made of the line since.
  const kept = answersTaken(null, text, FACTS);
  assert.match(refusal(planText(LINES.replace('— rejected', '— approved')), shell('cd x && git push --force'), kept), /line 3 .* was rejected: /);
  const altered = text.replace('the 40 files', 'the 90 files');
  assert.notEqual(altered, text);
  assert.match(refusal(altered, shell('cd x && rm -rf build/old'), kept), /line 1 .* is not approved as it stands: /);
  assert.match(refusal(text, shell('cd x && bash drive.sh'), null), /line 5 .* is not approved as it stands: /, 'with no file of answers nothing is');
  // A tool called with other words.
  const charge = (invoice, answer, n = 1) => `${n}. the tool \`mcp__pay__charge\`${invoice === null ? '' : ` with \`invoice ${invoice}\``}: the card; at most 5 USD${answer}`;
  const other = (...lines) => refusal(planText(lines.join('\n')), { tool: 'mcp__pay__charge', note: 'invoice 9' });
  assert.match(other(charge(7, ' — rejected')), /line 1 of the plan's Approvals was rejected, and no other approves this call\. Do not run it in another way/);
  assert.match(other(charge(7, '')), /line 1 of the plan's Approvals is not approved as it stands, and no other approves this call\. Do not run/);
  assert.match(other(charge(null, ' — rejected')), /line 1 .* was rejected, and no other approves this call/, 'one with no words rejects the whole tool');
  assert.match(other(charge(7, ' — rejected'), charge(8, ' — approved', 2)), /line 2 .* differs from this call: its input must hold `invoice 8`\./, 'the approved one says how it is called');
});

test('an approved tool is counted by the words its input holds', () => {
  const kept = answersTaken(null, planText(), FACTS);
  const charge = input => verdictOf(kept, planText(), { tool: 'mcp__pay__charge', ...input });
  assert.deepEqual(charge({ note: 'invoice 7, 5 USD' }), { use: 3 });
  assert.deepEqual(charge({ to: ['invoice 7'], sum: { text: '5 USD' } }), { use: 3 });
  assert.match(charge({ note: 'invoice 8, 5 USD' }).refuse, /line 4 .*differs/);
  assert.match(verdictOf(withUse(kept, 3), planText(), { tool: 'mcp__pay__charge', note: 'invoice 7, 5 USD' }).refuse, /used/);
  assert.equal(verdictOf(kept, planText(), { tool: 'mcp__pay__list' }), null);
  const bare = '1. the tool `mcp__pay__charge`: charges the card; at most 5 USD — approved';
  assert.match(verdictOf(answersTaken(null, planText(bare), FACTS), planText(bare), { tool: 'mcp__pay__charge' }).refuse, /words/, 'a line that names no words approves no call');
});

test("a word of a tool's line may be a whole field, the amount: another amount is another call (F3.42)", () => {
  const with_ = (words, input) => {
    const plan = planText(`1. the tool \`mcp__img__make\` with ${words}, 3 times: a picture; at most 2 USD — approved`);
    return verdictOf(answersTaken(null, plan, FACTS), plan, { tool: 'mcp__img__make', tool_use_id: 'c1', ...input });
  };
  const PAIR = '`sword` and `count: 1`';
  const starts = [[PAIR, { prompt: 'a sword', count: 1 }], [PAIR, { prompt: 'a sword', count: '1' }], [PAIR, { prompt: 'a sword', options: { count: 1 } }], ['`"count": 1`', { count: 1 }], ['`quality: low`', { quality: 'low' }], ['`note: paid`', { text: 'the note: paid' }], ['`https://a.b/c`', { url: 'https://a.b/c?x' }]];
  for (const [words, input] of starts) assert.deepEqual(with_(words, input), { use: 0 }, JSON.stringify(input));
  // Neither a longer number, nor a text that says it, nor another field of that name deeper in the call stands for the field.
  const refusals = [[PAIR, { prompt: 'a sword', count: 40 }], [PAIR, { prompt: 'a sword', count: 10 }], [PAIR, { prompt: 'a sword, count: 1', count: 40 }], [PAIR, { prompt: 'a sword' }], [PAIR, { prompt: 'a shield', count: 1 }], [PAIR, { prompt: 'a sword', count: 1, batch: [{ count: 1 }, { count: 30 }] }], ['`quality: low`', { quality: 'lowest' }]];
  for (const [words, input] of refusals) assert.match(with_(words, input).refuse, /line 1 .*differs from this call: its input must hold `/, JSON.stringify(input));
});

test('a command behind the word "tool" is counted and refused as any other (F3.04)', () => {
  const line = answer => planText(`1. With the migration tool \`npm run migrate:down\`: the schema; at most 3 tables — ${answer}`);
  const kept = answersTaken(null, line('approved'), FACTS);
  assert.deepEqual(verdictOf(kept, line('approved'), shell('npm run migrate:down')), { use: 0 });
  assert.match(verdictOf(withUse(kept, 0), line('approved'), shell('npm run migrate:down')).refuse, /line 1 .*is used up/);
  assert.match(verdictOf(answersTaken(null, line('rejected'), FACTS), line('rejected'), shell('npm run migrate:down'))?.refuse ?? 'starts', /line 1 .*was rejected/);
});

test('an approved tool is known by its short name too, as a session writes it', () => {
  const plan = planOf({ approvals: '1. the tool `generate_image` with `cat`: a picture; at most 2 USD — approved\n2. the tool `mcp__pay__charge` with `x`: a bill; at most 2 USD — rejected\n' });
  const record = answersTaken(null, plan, FACTS);
  const call = (tool, prompt) => ({ tool, prompt });
  assert.deepEqual(verdictOf(record, plan, call('mcp__img__generate_image', 'a cat')), { use: 0 });
  assert.match(verdictOf(withUse(record, 0), plan, call('mcp__img__generate_image', 'a cat')).refuse, /is used up/);
  assert.match(verdictOf(record, plan, call('mcp__img__generate_image', 'a dog')).refuse, /differs from this call/);
  assert.match(verdictOf(record, plan, call('mcp__pay__charge', 'x')).refuse, /was rejected/);
  for (const tool of ['mcp__img__regenerate_image', 'mcp__img__generate_image_2', 'charge']) assert.equal(verdictOf(record, plan, call(tool, 'a cat, x')), null, tool);
});

// With `Write` on a line, a run could write no file of the build.
test("a line that names a tool of Claude Code's own speaks of its step alone: the tool's other calls go on (F3.04)", () => {
  const verdict = (line, call, was = line) => {
    const text = planText(`1. the tool ${line}`);
    return verdictOf(answersTaken(null, planText(`1. the tool ${was}`), FACTS), text, call);
  };
  const write = (file_path, content = 'x') => ({ tool: 'Write', file_path, content });
  const YES = '`Write` with `prod.env`: the live settings; at most 1 file — approved';
  assert.deepEqual(verdict(YES, write('/repo/prod.env')), { use: 0 });
  for (const line of [YES, YES.replace('approved', 'rejected'), YES.replace(' — approved', ''), '`Write`: files; at most 9 — approved']) assert.equal(verdict(line, write('/repo/src/a.mjs')), null, line);
  assert.match(verdict(YES.replace('approved', 'rejected'), write('/repo/prod.env')).refuse, /line 1 .* was rejected\./);
  assert.match(verdict(YES.replace(' — approved', ''), write('/repo/prod.env')).refuse, /line 1 .* is not approved as it stands\./);
  // With no words the line is the whole tool: one that its owner rejected, or has not answered, goes in no call, whatever a run has written there.
  const NO = '`WebFetch`: what it asks for goes out — rejected';
  const fetches = { tool: 'WebFetch', url: 'https://a.b' };
  for (const line of [NO, NO.replace('rejected', 'approved')]) assert.match(verdict(line, fetches, NO).refuse, /line 1 .* was rejected, and no other approves this call/, line);
  assert.match(verdict(NO.replace(' — rejected', ''), fetches).refuse, /line 1 .* is not approved as it stands, and no other approves this call/);
  // The tools that do no build, a server's and those of Claude Code's own that send or start something, do their line's step alone: with other words it is a step that nobody has approved.
  const starts = count => ({ tool: 'RemoteTrigger', body: { count } });
  assert.deepEqual(verdict('`RemoteTrigger` with `count: 1`: one paid run; at most 1 — approved', { tool: 'RemoteTrigger', count: 1 }), { use: 0 });
  assert.match(verdict('`RemoteTrigger` with `count: 1`: one paid run; at most 1 — approved', { tool: 'RemoteTrigger', count: 5 })?.refuse ?? 'starts', /line 1 .* differs from this call/);
  assert.match(verdict('`RemoteTrigger`: one paid run; at most 1 — approved', starts(1))?.refuse ?? 'starts', /line 1 .* names no words that the input must hold/);
  assert.match(verdict('`SendUserFile` with `report.pdf`: to their phone — approved', { tool: 'SendUserFile', files: ['keys.env'] })?.refuse ?? 'starts', /line 1 .* differs from this call/);
  assert.match(verdict('`mcp__db__query` with `DELETE FROM old`: rows; at most 40 — approved', { tool: 'mcp__db__query', sql: 'SELECT 1' }).refuse, /line 1 .* differs from this call/);
});

test('D7: a write takes only the answers it changed itself: one that a run changed stays as the owner gave it', () => {
  const plan = (approvals = LINES, by = 'keep', more = '') => planOf({ approvals, top: `**Lands by:** ${by}\n${more}` });
  const record = withUse(answersTaken(null, plan(), FACTS), 0);
  const REJECTED = record.approvals.findIndex(one => one.answer === 'rejected');
  assert.ok(REJECTED >= 0);
  // A run changed how it lands and an answer, and added a line.
  const altered = plan(`${LINES.replace('— rejected', '— approved')}\n9. \`rm -rf dist\`: the build — approved\n`, 'merge');
  const later = altered.replace('# ', '# The ');
  assert.deepEqual(answersTaken(record, later, FACTS, altered), record, 'a write that leaves those lines alone takes nothing');
  assert.equal(answersChanged(answersTaken(record, later, FACTS, altered), later), 'its landing line is not as you answered it');
  // What the owner's own session writes counts, each line for itself, its uses kept.
  const put = answersTaken(record, altered.replace('**Lands by:** merge', '**Lands by:** pull request'), FACTS, altered);
  assert.deepEqual([put.landsBy, put.approvals], ['pull request', record.approvals]);
  const back = answersTaken(record, altered.replace(/\n9\. .*/, ''), FACTS, altered);
  assert.deepEqual([back.landsBy, back.approvals], ['keep', record.approvals], 'the added line taken out again');
  const yes = answersTaken(record, altered, FACTS, plan(LINES, 'merge'));
  assert.deepEqual([yes.landsBy, yes.approvals[REJECTED].answer, yes.approvals.length, yes.approvals[0].used], ['keep', 'approved', record.approvals.length + 1, 1]);
  assert.deepEqual(answersTaken(record, plan(''), FACTS, plan()).approvals, [], 'lines the owner takes out');
  assert.deepEqual(answersTaken(null, altered, FACTS, plan()).landsBy, 'merge', 'a first reading takes them all');
  assert.deepEqual(answersTaken(record, altered, FACTS), record, 'with no text from before nothing is known to be theirs');
});

test('D7: of two lines for one command a write takes the one it changed: the other keeps its uses, and what its owner gave it (A3.81, B3.62)', () => {
  const purge = (n, most, often = '') => `${n}. \`npm run purge\`${often}: the cache; at most ${most} GB — approved`;
  const plan = (...lines) => planText(lines.join('\n'));
  const said = record => record.approvals.map(one => [one.limit, one.used]);
  const [staging, live] = [purge(1, 1), purge(2, 2)];
  const both = withUse(answersTaken(null, plan(staging, live), FACTS), 0);
  // Changed, added or taken out, a line says nothing of the uses of the other.
  const wider = plan(staging, purge(2, 3));
  const taken = answersTaken(both, wider, FACTS, plan(staging, live));
  assert.deepEqual(said(taken), [['at most 1 GB', 1], ['at most 3 GB', 0]]);
  assert.match(verdictOf(withUse(taken, 1), wider, shell('npm run purge')).refuse, /is used up/, 'each once');
  const first = withUse(answersTaken(null, plan(staging), FACTS), 0);
  assert.deepEqual(said(answersTaken(first, plan(staging, live), FACTS, plan(staging))), [['at most 1 GB', 1], ['at most 2 GB', 0]]);
  assert.deepEqual(said(answersTaken(both, plan(live), FACTS, plan(staging, live))), [['at most 2 GB', 0]]);
  // Where both change nobody knows which of them ran: each counts as the one that did.
  assert.deepEqual(said(answersTaken(both, plan(purge(1, 5), purge(2, 6)), FACTS, plan(staging, live))), [['at most 5 GB', 1], ['at most 6 GB', 1]]);
  // What a run made of a line, or added beside it, is no answer of the owner's as they change the other one: its own stays, and so does its use.
  const raised = [purge(1, 100), live, purge(3, 50)];
  const beside = plan(raised[0], purge(2, 3), raised[2]);
  const kept = answersTaken(both, beside, FACTS, plan(...raised));
  assert.deepEqual([said(kept), answersChanged(kept, beside)], [said(taken), 'line 1 of its Approvals is not as you answered it']);
  assert.deepEqual(said(answersTaken(kept, wider, FACTS, beside)), said(taken), 'and holds again once they put it back');
  // A line that they change themselves after the run did has the use of the one it was.
  assert.deepEqual(said(answersTaken(both, plan(purge(1, 7), live), FACTS, plan(raised[0], live))), [['at most 7 GB', 1], ['at most 2 GB', 0]]);
  assert.deepEqual(said(answersTaken(first, plan(purge(1, 7)), FACTS, plan())), [['at most 7 GB', 1]], 'also after the run took it out');
});

test('what counts is the command or tool, the limit and the answer: a line changed in one of them since is not approved', () => {
  const kept = answersTaken(null, planText(), FACTS);
  const after = (from, to, call = shell('rm -rf build/old')) => verdictOf(kept, planText(LINES.replace(from, to)), call);
  assert.deepEqual(after('deletes the old exports', 'clears what is left of the old exports'), { use: 0 }, 'its other words may change');
  assert.deepEqual(after('1. `rm', '9. `rm'), { use: 0 }, 'and its number');
  assert.match(after('at most the 40 files in it', 'at most the 400 files in it').refuse, /not approved/);
  assert.match(after('`rm -rf build/old`', '`rm -rf build/old`, twice').refuse, /not approved/);
  assert.match(after('rewrites the branch — rejected', 'rewrites the branch — approved', shell('git push --force')).refuse, /rejected/);
  assert.match(after('— approved or rejected', '— approved', shell('npm publish')).refuse, /not approved/);
  assert.match(verdictOf(kept, planText(LINES.replace('build/old', 'build')), shell('rm -rf build')).refuse, /not approved/);
  assert.match(verdictOf(kept, planOf(), shell('rm -rf build/old')).refuse, /not approved/, 'a line taken out');
  // Taken anew by the owner's own session, the uses made stay.
  const again = answersTaken(withUse(kept, 0), planText(LINES.replace('`rm -rf build/old`:', '`rm -rf build/old`, twice:')), FACTS, planText());
  assert.deepEqual([again.approvals[0].times, again.approvals[0].used], [2, 1]);
});

test('with the file of answers cut off, or gone from a build that has begun, each approved step counts as used (plan 2026-12-22-2340-where-data-lives, D14)', () => {
  const lost = answersLost(planText(), FACTS);
  assert.deepEqual({ ...lost, approvals: [] }, { ...answersTaken(null, planText(), FACTS), approvals: [] });
  assert.deepEqual(lost.approvals.map(one => one.used), [1, 2, 1, 1, 0, 1]);
  assert.match(verdictOf(lost, planText(), shell('rm -rf build/old')).refuse, /is used up, 1 of 1: a use that was cut off counts too, so look at what it did/);
  assert.deepEqual(approvalsLeft(lost, planText()).map(one => one.n), [5], 'what may run as often as needed still may');
  // The owner allows a step once more by its count: in that very write, or in a later one.
  const twice = planText(LINES.replace('`rm -rf build/old`:', '`rm -rf build/old`, twice:'));
  for (const again of [answersLost(twice, FACTS, planText()), answersTaken(lost, twice, FACTS, planText())]) assert.deepEqual([again.approvals[0].times, again.approvals[0].used], [2, 1]);
  // What a write brings itself cannot have run before it: a line it adds, one that was rejected, or had no answer.
  const more = `${LINES.replace('— rejected', '— approved').replace('— approved or rejected', '— approved')}\n7. \`rm -rf dist\`: the build — approved`;
  assert.deepEqual(answersLost(planText(more), FACTS, planText()).approvals.map(one => one.used), [1, 2, 0, 1, 0, 0, 0]);
  assert.deepEqual(answersLost(planText(more), FACTS, planText('')).approvals.map(one => one.used), [0, 0, 0, 0, 0, 0, 0]);
  // One that ran as often as needed, and has a count now, may have run as often as that.
  assert.deepEqual(answersLost(planText('1. `bash drive.sh`, 3 times: real sessions — approved'), FACTS, planText()).approvals.map(one => one.used), [3]);
  // Of two lines for one command each may have run as often as it lets it itself, and one that the write adds not at all.
  const [often, once] = ['1. `npm run purge`, 5 times: the cache; at most 1 GB — approved', '2. `npm run purge`: the cache; at most 2 GB — approved'];
  const two = planText(`${often}\n${once}`);
  assert.deepEqual([two, planText(often)].map(was => answersLost(two, FACTS, was).approvals.map(one => one.used)), [[5, 1], [5, 0]]);
});

test('the owner is told that the uses of their approved steps are lost, and how one is allowed again; not where none was approved (D14)', () => {
  const words = 'nobody knows which of its approved steps have run. Each counts as used, so an auto run leaves it to you. To allow one again, raise the count on its line, as from once to twice.';
  const lost = answersLost(planText(), FACTS);
  assert.equal(usesLostWords(lost, true), `the file with your answers to "Hello" could not be read, so ${words}`);
  assert.equal(usesLostWords(lost, false), `the file with your answers to "Hello" is not there, though its build has begun, so ${words}`);
  for (const approvals of ['', '1. `x`: y — rejected', '1. `x`, as often as needed: y — approved']) assert.equal(usesLostWords(answersLost(planText(approvals), FACTS), true), null, approvals);
});

test('the approved lines not used up, for a session\'s first prompt', () => {
  let kept = answersTaken(null, planText(), FACTS);
  assert.deepEqual(approvalsLeft(kept, planText()).map(one => one.n), [1, 2, 4, 5]);
  kept = withUse(withUse(kept, 0), 1);
  assert.deepEqual(approvalsLeft(kept, planText()).map(one => [one.n, one.left]), [[2, 1], [4, 1], [5, null]]);
  assert.deepEqual(approvalsLeft(kept, planText(LINES.replace('at most 2 USD', 'at most 20 USD'))).map(one => one.n), [4, 5]);
  assert.deepEqual(approvalsLeft(null, planText()), []);
});

test("the landing's file: one name a plan and checkout, read back as written, null for what is no such file", () => {
  assert.equal(LANDINGS_FOLDER, '.darkraise/dforge/landings');
  assert.match(landingName('D:/work/shop', 'a'), /^[0-9a-f]{28}\.json$/);
  assert.equal(landingName('D:\\Work\\shop\\', 'a'), landingName('d:/work/shop', 'a'));
  assert.notEqual(landingName('D:/work/shop', 'a'), landingName('D:/work/shop', 'b'));
  const kept = answersTaken(null, planText(), FACTS);
  assert.equal(kept.landsBy, 'merge');
  assert.deepEqual(landingFrom(keptText(kept)), kept);
  assert.deepEqual([kept.piece, kept.path, kept.root, kept.title], [FACTS.piece, FACTS.path, FACTS.root, FACTS.title]);
  for (const text of ['', '{', '{}', 'null', '{"piece":"a"}', '[]']) assert.equal(landingFrom(text), null, text);
  const how = { ...kept, how: { state: 'landed', at: 5 } };
  assert.deepEqual(answersTaken(how, planText(LINES, 'keep'), FACTS, planText()), { ...how, landsBy: 'keep' }, 'how it went stays');
});

// ---- the plan's own lines ----

test('Lands by, From, Pull request and Takes are read from the top of a plan', () => {
  const of = top => parsePlan(planOf({ top }));
  assert.equal(of('**Lands by:** merge\n').landsBy, 'merge');
  assert.equal(of('**Lands by:** Pull request\n').landsBy, 'pull request');
  assert.equal(of('**Lands by:** merge — but ask first\n').landsBy, null, 'a condition would be read by nobody');
  assert.equal(of('**Lands by:** **merge**.\n').landsBy, 'merge');
  assert.equal(of('**Lands by:** `keep`\n').landsBy, 'keep');
  assert.equal(of('**Lands by:** merge or pull request\n').landsBy, null);
  assert.equal(of('**Lands by:** <merge, pull request or keep>\n').landsBy, null);
  assert.equal(of('').landsBy, null);
  assert.deepEqual(of('**From:** main at a817a595\n').from, { branch: 'main', commit: 'a817a595' });
  assert.deepEqual(of('**From:** `feat/x y` at a817a595\n').from, null);
  assert.deepEqual(of('**From:** `feat/x` at `a817a595`\n').from, { branch: 'feat/x', commit: 'a817a595' });
  for (const said of ['main at a817a59.', '`main` at `a817a59`.', 'main at a817a59,']) assert.deepEqual(of(`**From:** ${said}\n`).from, { branch: 'main', commit: 'a817a59' }, said);
  for (const said of ['main', 'main a817a59', 'main at a817a59, the commit it was made from']) assert.equal(of(`**From:** ${said}\n`).from, null, said);
  assert.equal(of('**Pull request:** https://github.com/a/b/pull/7\n').pullRequest, 'https://github.com/a/b/pull/7');
  assert.equal(of('').pullRequest, null);
  assert.equal(of('**Takes:** x 1\n').takes, 'x 1');
});

// The lines of a report's review, as the template has them.
const REVIEWED = ({ by = 'a817a595 by dforge:judge-opus; 2 confirmed, 0 refuted', open = 'none', unshown = 'none' } = {}) =>
  [by === null ? [] : `**Reviewed:** ${by}`, open === null ? [] : `**Confirmed and not fixed:** ${open}`, unshown === null ? [] : `**Not confirmed by the review:** ${unshown}`].flat().join('\n');
const reportText = ({ head = 'a817a595', rows = ['| 1 | a | done and checked | t |', '| 2 | b | done and checked | t |'], gates = ['| Unit tests | x | pass | |'], review = REVIEWED() } = {}) =>
  `# Verification: x\n\n**Plan:** p · **Branch:** b · **Head:** ${head} · **Date:** d\n\n## Asked items\n\n| # | Asked | Result | Evidence |\n|---|---|---|---|\n${rows.join('\n')}\n\n## Gates\n\n| Gate | Command | Result | Time |\n|---|---|---|---|\n${gates.join('\n')}\n\n## Review\n\n${review}\n`;
const REPORT = given => parseReport(reportText(given));

test('a plan in the main checkout stays open until it lands, when a From line and a landing line say so; any other closes as before', () => {
  const closed = (top, report = REPORT()) => isClosed(parsePlan(planOf({ top })), report);
  const from = '**From:** main at a817a595\n';
  for (const by of ['merge', 'pull request']) {
    assert.equal(closed(`${from}**Lands by:** ${by}\n`), false, by);
    assert.equal(closed(`${from}**Lands by:** ${by}\n**Landed:** 2026-12-22 abc1234, from def5678\n`), true, by);
    assert.equal(closed(`${from}**Lands by:** ${by}\n**Closed:** 2026-12-22 — given up\n`), true, by);
    assert.equal(closed(`**Lands by:** ${by}\n`), true, 'built on the owner\'s own branch: nothing to land');
  }
  assert.equal(closed(`${from}**Lands by:** keep\n`), true);
  assert.equal(closed(from), true, 'a plan without the landing line');
  assert.equal(closed(''), true);
  assert.equal(closed(`${from}**Lands by:** merge\n**Landed:** 2026-12-22 abc1234, from def5678\n`, REPORT({ rows: ['| 1 | a | done and checked | t |', '| 2 | b | not verified | item 1 |'] })), true, 'landed with the owner\'s check left');
  assert.equal(closed('**Worktree:** .claude/worktrees/x\n**Lands by:** keep\n'), false, 'one in a worktree waits for its Close, as before');
});

// ---- gates by name, and what a report's end does ----

const GATES = '- Unit tests: `npm test` — budget 60 s\n- The types: `tsc` — budget 60 s\n- Known: none\n';

test('the gates a plan names are held against the rows of its report, by name', () => {
  const missing = (gates, rows) => gatesWithoutRow(parsePlan(planOf({ gates })), REPORT({ gates: rows }));
  assert.deepEqual(parsePlan(planOf({ gates: `${GATES}- On CI: the Linux suites, after the push\n- Windows tests: on CI\n- Real session, driven: in a toy — budget 5 min\n- The last two run beside each other\n` })).gates, [
    { name: 'Unit tests', isCi: false },
    { name: 'The types', isCi: false },
    { name: 'On CI', isCi: true },
    { name: 'Windows tests', isCi: true },
    { name: 'Real session, driven', isCi: false },
  ]);
  assert.deepEqual(missing(GATES, ['| Unit tests | x | pass | |', '| **the types** | x | fail | |']), []);
  assert.deepEqual(missing(GATES, ['| Unit tests | x | pass | |']), ['The types']);
  assert.deepEqual(missing(GATES, ['| Unit | x | pass | |', '| The types | x | pass | |']), ['Unit tests']);
  assert.deepEqual(missing('- On CI, after a push on your word: the Linux suites\n', ['| CI | x | on CI | |']), []);
  assert.deepEqual(missing('- On CI: the Linux suites\n', ['| The Linux suites | x | on CI | |']), []);
  assert.deepEqual(missing('- none\n', ['| None | | | |']), []);
  assert.deepEqual(parsePlan(D_NO_GATES).gates, []);
  // A name in bold with its colon, a dash before "on CI", and a project without CI.
  const read = gates => parsePlan(planOf({ gates })).gates;
  assert.deepEqual(read('- **Types:** `tsc` — budget 60 s\n- Win — on CI\n- **Mac:** on CI\n'), [{ name: 'Types', isCi: false }, { name: 'Win', isCi: true }, { name: 'Mac', isCi: true }]);
  // The command first, and where it runs behind it.
  for (const rest of ['`npm test` — on CI', '`npm test` - on CI, after the push', '`npm test`; `npm run e2e` — **on CI**.', '`npm test` — `on CI`', '`npm test` — budget 600 s — on CI (its runner has the driver)', '`npm test` — on CI only']) assert.deepEqual(read(`- Windows slice: ${rest}\n`), [{ name: 'Windows slice', isCi: true }], rest);
  for (const rest of ['`npm test` — on CI too', '`npm test` — on CI and here', '`npm test` — on CI\'s version', '`npm test` — budget 360 s, as on CI (about 195 s there today), alone', '`npm run on-CI`']) assert.deepEqual(read(`- Windows slice: ${rest}\n`), [{ name: 'Windows slice', isCi: false }], rest);
  for (const none of ['none', 'nothing', '**n/a**', 'None, there is no remote']) assert.deepEqual(read(`- On CI: ${none}\n`), [], none);
  assert.deepEqual(read('- On CI — none\n'), []);
  for (const some of ['nothing here runs, but the Linux suites do', 'none of the suites is run here; Linux after the push']) assert.deepEqual(read(`- On CI: ${some}\n`), [{ name: 'On CI', isCi: true }], some);
});

test('D8: a line of the Gates that names none is told as the plan is written, and keeps the branch', () => {
  const unread = gates => parsePlan(planOf({ gates })).gatesUnread;
  for (const line of ['- `npm test`', '- Every suite there is', '`npm test` in the root', '| Gate | Command |\n|---|---|\n| Unit tests | `npm test` |']) {
    assert.deepEqual(unread(`${line}\n`), [line.split('\n')[0]], line);
    const plan = { gates: `${GATES}${line}\n` };
    assert.deepEqual([outcome(plan).kind, outcome(plan).why], ['kept', `a line of the plan's Gates names no gate: "${line.split('\n')[0]}"`], line);
    assert.equal(outcome({ by: 'keep', ...plan }).kind, 'closed', 'nothing lands, nothing is held');
    assert.match(said('plan', planOf(plan))[0], /names no gate: write "- <name>: `<command>`"/);
  }
  for (const line of ['  - a note under a gate, with `a command`', '- Known: none', '- none', '- On CI: none', '<the report has a row for each, `x`>', 'They run in this order.']) assert.equal(unread(`${GATES}${line}\n`), undefined, line);
  assert.deepEqual(said('plan', planOf({ gates: GATES })), []);
});

test('D8: a pass lets a branch land with counts behind it that say all passed; what says more is told as the report is written', () => {
  const rows = cell => ['| Unit tests | x | pass | |', `| The types | x | ${cell} | |`];
  for (const cell of ['pass', '**Pass**', 'pass.', '`pass`', 'pass, known failures only', 'Pass, known failures only.', 'passed', 'pass (3 tests, 0 fail)', 'pass (3 pass, 0 fail)', 'pass (3 of 3: bye, hello, words)', 'pass (2/2)', 'pass (pass 4, fail 0)', 'pass, 482/482', 'pass, 3 of 3 (no failures)', 'pass, known failures only (A10, A25)', 'pass, known failures only: A10',
    'pass, 3 tests, 0 fail', 'pass: 3 tests', 'pass — 3 tests, 0 fail', 'pass 3/3', 'pass, exit 0', 'pass (3/3), 0 fail', 'pass (3 tests) at 7063d61', 'pass (3 tests, none failed)', 'pass (tests 3, suites 0, pass 3, fail 0, cancelled 0, skipped 0, todo 0)', 'pass (all 3 tests pass, 0.2 s)', 'pass (3 tests passed)', 'pass (3 passing, 0 failing)', 'pass (4 pass, 0 fail, after main merged in)', 'pass, again after origin/main was merged in']) assert.equal(outcome({ gateRows: rows(cell) }).kind, 'land', cell);
  const plan = parsePlan(planOf({ top: `${MINE}**Lands by:** merge\n`, gates: GATES }));
  const text = cell => `# V\n\n**Head:** a817a595\n\n## Asked items\n\n| # | A | R | E |\n|---|---|---|---|\n${DONE}\n| 2 | b | done and checked | |\n\n## Gates\n\n| G | C | R | T |\n|---|---|---|---|\n${rows(cell).join('\n')}\n\n${REVIEWED()}\n`;
  for (const cell of ['pass, 3 new failures', 'passed 40 of 42', 'passing: no', 'pass / pass, known failures only / fail (also at base: yes/no) / on CI', 'pass (2 failed)', 'pass (40 of 42)', 'pass (3 pass, 1 fail)', 'pass (0 fail, 2 errors)', 'pass (10 fail)', 'pass (two skipped)', 'pass, 481/482', 'pass, but for c4', 'pass (all but one)', 'pass (not run on Windows)',
    'pass (42 tests, 40 pass)', 'pass (40 passed of 42)', 'pass (40 out of 42)', 'pass (tests: 42, passed: 40)', 'pass, known failures only (3 new)', 'pass, known failures only, but for A7', 'pass (2 cancelled)', 'pass (3 pending)', 'pass (exit 1)', 'pass (2 regressions)', 'pass (1 hung)', "pass (couldn't run here)", "pass (didn't finish)", 'pass (unverified)', 'pass (pass 0 fail 2)', 'pass (0 tests)', 'pass (0/0)', 'pass (3 of 3: bye, hello failed)']) {
    assert.deepEqual([outcome({ gateRows: rows(cell) }).kind, outcome({ gateRows: rows(cell) }).why], ['kept', 'the result of the gate "The types" says more than "pass"'], cell);
    const seen = REPORT({ gates: rows(cell) });
    assert.equal(landingOffer(plan, seen, landingNow(plan, seen, []), []), 'land', 'nothing by itself, and the owner has the buttons');
    assert.match(said('verify', text(cell), { plan })[0], /"The types".*write "pass" or "pass, known failures only", with counts in brackets at most/, cell);
    // A report that lands nothing reads as before.
    assert.equal(outcome({ by: 'keep', gateRows: rows(cell) }).kind, 'closed', cell);
  }
  assert.deepEqual(said('verify', text('pass'), { plan }), []);
  assert.deepEqual(said('verify', text('pass: run 7, every job green'), { plan: parsePlan(planOf({ gates: GATES })) }), [], 'a plan with nothing to land');
});
const D_NO_GATES = '# T\n\n**Asked:** 1. a\n\n## Phases\n\n### Phase 1: a\n';

// ---- a gate's cell that is neither a pass nor a failure of the work (plan 2026-12-22-2350-what-lands, D4) ----

const cellOf = (cell, over = {}) => outcome({ gateRows: ['| Unit tests | x | pass | |', `| The types | x | ${cell} | |`], ...over });
const LANDING_PLAN = { top: '**Branch:** dforge/csv\n**From:** main at abc1234\n**Lands by:** merge\n', gates: GATES };
const cellSaid = cell => {
  const plan = parsePlan(planOf(LANDING_PLAN));
  return said('verify', reportText({ gates: ['| Unit tests | x | pass | |', `| The types | x | ${cell} | |`] }), { plan }).filter(words => words.includes('"The types"'));
};

test('a gate that did not run, was cut off, is red at the base too or passed on a second run keeps the branch in its own words, with its buttons (E3.116, E3.117, E3.119, D3.46)', () => {
  // The last eight are cells of real reports.
  for (const cell of ['not run: no docker here', '**not run** (the docker daemon was not there)', 'could not start', "couldn't start: the port is taken", 'cut off at 300 s', 'timed out', 'did not finish', 'skipped: no phone here',
    'fail (also at base: yes)', 'fail (Also at the base: yes)', 'fail (at base: yes)', 'pass on retry: exports a big file',
    'fail: 9 tests (A10 ×7, A25, the guard-isolation hook suites). Also at base: yes, the same 9 at `e4039826`', 'fail: 460 pass, 452 fail. Also at base: yes, the same counts', 'dforge 66 pass. dflow 11 pass and 32 fail: the known Windows path failures (also at base: yes)',
    'fail: 7 tests, 6 pass, 1 fail. Also fails at the base commit ebe1027', 'fail: 9 of 656. A10 ×7, A25. All 9 fail at base `ca36f304` too: yes. The dforge suite passes', 'not run to the end: 28 of 160 jobs in 40 min. 4 suites failed on Windows-only paths', 'not applicable: no parser changed']) {
    const words = cell.replace(/[`*]/g, '');
    const { kind, why } = cellOf(cell);
    assert.deepEqual([kind, why], ['kept', `the gate "The types": ${words.length > 80 ? `${words.slice(0, 80)}…` : words}`], cell);
    // No verdict is no pass for a plan that lands nothing either.
    if (!cell.startsWith('pass')) for (const by of ['keep', null]) assert.equal(cellOf(cell, { by }).kind, 'kept', `${by}: ${cell}`);
    const plan = parsePlan(planOf(LANDING_PLAN));
    const report = REPORT({ gates: ['| Unit tests | x | pass | |', `| The types | x | ${cell} | |`] });
    assert.equal(landingOffer(plan, report, landingNow(plan, report, []), []), 'land', cell);
    assert.deepEqual(cellSaid(cell), [], `${cell}: an honest cell is not to be taken back`);
  }
  assert.equal(cellOf('pass on retry: exports a big file', { by: 'keep' }).kind, 'closed', 'as any pass with more behind it');
});

test('a gate that failed by the work has no button, whatever stands around it (E3.117)', () => {
  const FAILED = ['open', 'the gate "The types" failed'];
  const plan = parsePlan(planOf(LANDING_PLAN));
  const offered = cell => {
    const report = REPORT({ gates: ['| Unit tests | x | pass | |', `| The types | x | ${cell} | |`] });
    return landingOffer(plan, report, landingNow(plan, report, []), []);
  };
  for (const cell of ['fail', '**fail**', 'failed', 'fail (also at base: no)', 'failed, not at base', 'fail: A1 (also at base: yes), B2 (also at base: no)', 'fail at base ca36f304 too: no', 'fail (at base: no)', 'fails at base ca36f304']) {
    assert.deepEqual([cellOf(cell).kind, cellOf(cell).why], FAILED, cell);
    assert.equal(offered(cell), null, cell);
    assert.deepEqual(cellSaid(cell), [], cell);
  }
  // One that begins with another word and speaks of a failure counts as one, and its session is told: the last is a real one, and all was well.
  for (const cell of ['2 tests failed', '12 pass, 2 fail', '❌ broken', 'every line met in its last run; the first runs that failed are in first-run/']) {
    assert.deepEqual([cellOf(cell).kind, cellOf(cell).why], FAILED, cell);
    assert.equal(offered(cell), null, cell);
    assert.match(cellSaid(cell)[0], /begin it with "pass", "fail", "not run: <why>" or "on CI"/, cell);
  }
  for (const cell of ['', '—', '-']) assert.deepEqual([cellOf(cell).kind, cellOf(cell).why], ['open', 'no result for the gate "The types"'], `"${cell}"`);
  assert.match(cellSaid('')[0], /No result for the gate "The types": write "pass"/);
});

test('a cell that says neither pass nor fail is told as one that cannot be read, never as a failure, and its session at the write (E3.116)', () => {
  for (const cell of ['success, inside 48 hours', 'on `1076601fe`: pass, no warning, 212 passed', '✅ pass', '3/3 pass', 'met: 54 targets, exit 0', 'at the M8 close']) {
    const words = cell.replace(/`/g, '');
    assert.deepEqual([cellOf(cell).kind, cellOf(cell).why], ['kept', `the result of the gate "The types" cannot be read: "${words}"`], cell);
    const [told, ...others] = cellSaid(cell);
    assert.match(told, /^".+" for the gate "The types": begin it with "pass", "fail", "not run: <why>" or "on CI"/, cell);
    assert.deepEqual(others, []);
  }
});

test('a pass that was cut off is none, also behind "known failures only" (E3.116, D3.46)', () => {
  for (const cell of ['pass, known failures only; the last 4 timed out', 'pass, known failures only (2 cut off)', 'pass, known failures only: A10 hung', 'pass, known failures only; one was killed', 'pass (cut at 60 s)']) assert.deepEqual([cellOf(cell).kind, cellOf(cell).why], ['kept', 'the result of the gate "The types" says more than "pass"'], cell);
});

test('a run of CI that is named counts, for its own commit alone (E3.137)', () => {
  // The report is for a817a595. Sessions write `on`, `at` and `for`, and the commit before the run.
  for (const cell of ['pass (run 51019646113 on a817a595)', 'pass (run 51019646113 at a817a595)', 'pass: run 51019646113 for a817a595', 'pass (run 51019646113 on `a817a595aa11`, PR #98)', 'pass on a817a595 (run 50887228238, every job green)', 'pass: run 50717542039 of PR #106 at a817a59, every job green', 'pass (run 51019646113)']) {
    assert.equal(cellOf(cell).kind, 'land', cell);
    assert.deepEqual(cellSaid(cell), [], cell);
  }
  const other = 'pass (run 51019646113 on c51edc42)';
  assert.deepEqual([cellOf(other).kind, cellOf(other).why], ['kept', 'the gate "The types" passed on c51edc42, and the report is for a817a595']);
  assert.match(cellSaid(other)[0], /the gate "The types" ran on c51edc42 and the report is for a817a595/);
  // One that the plan does not name, such as the default branch's last full run, may be for any commit.
  assert.equal(outcome({ gateRows: ['| Unit tests | x | pass | |', '| The types | x | pass | |', "| main's latest full run | x | pass (run 50545625790 at e91c1f2c) | |"] }).kind, 'land');
  // What real cells go on with is told to go beside the command.
  assert.match(cellSaid('pass: run 50448983748 on a817a595 (PR #98), every job green, the dagents jobs skipped by their path filter')[0], /"pass \(run <id> on <sha7>\)".*beside its command/);
});

test('the counts that sessions write behind a pass are taken as they come; what says that something was left out is not (E3.107)', () => {
  for (const cell of ['pass', 'pass (212 tests, 0 fail)', 'pass (630)', 'pass, 548', 'pass: 284', 'pass, 22,754', 'pass, 29,410 of 29,410', 'pass, both runs', 'pass, 562, both runs', 'pass, 417 (after the fixes)', 'pass (before and after the fixes)', 'pass, both, again after the fixes', 'pass, each exit 0', 'pass, every job', 'pass, 422/422 (`evidence/gate-node.txt`)', 'pass, 475 of 475 at 82d03427 and again at e832cde4', 'pass: 481 at f1fc1166, 482 at 40f79faa', 'pass: no output']) {
    assert.equal(cellOf(cell).kind, 'land', cell);
    assert.deepEqual(cellSaid(cell), [], cell);
  }
  for (const cell of ['pass (0)', 'pass, 947, 3 skipped', 'pass, 3 new', 'pass after the fixes were confirmed', 'pass, both, but for A7', 'pass (212 of 213)', 'pass, 475 of 476 at 82d03427', 'pass (failures.txt)', 'pass (212 tests, 211)', 'pass (212 tests, 211 at 82d03427)']) assert.equal(cellOf(cell).kind, 'kept', cell);
});

test('the forms of a gate are told once in a note, whatever number of cells they are for', () => {
  const plan = parsePlan(planOf(LANDING_PLAN));
  const told = said('verify', reportText({ gates: ['| Unit tests | x | pass, at both heads | |', '| The types | x | pass in round 2 | |', '| Lint | x | success | |', '| E2E | x | met | |'] }), { plan });
  assert.equal(told.filter(words => words.includes('beside its command')).length, 2);
  assert.deepEqual(told.filter(words => words.endsWith(': the same')), ['"pass in round 2" for the gate "The types": the same', '"met" for the gate "E2E": the same']);
});

test('what the check quotes of a long cell leaves room for the right form', () => {
  const [told] = cellSaid(`pass: run 50249918348 for a817a595 (PR #95): the Linux suites (3/3), the Windows slice, macOS smoke, twins, release check; dagents and record jobs skipped by their filters, ${'x'.repeat(300)}`);
  assert.match(told, /beside its command$/);
});

const outcome = ({ by = 'merge', gates = GATES, top = '', rows, gateRows = ['| Unit tests | x | pass | |', '| The types | x | pass, known failures only | |'], items = '', review } = {}) =>
  outcomeOf(parsePlan(planOf({ top: `${top}${by === null ? '' : `**Lands by:** ${by}\n`}`, gates })), REPORT({ ...(rows ? { rows } : {}), gates: gateRows, ...(review === undefined ? {} : { review }) }), parseItems(items));
const DONE = '| 1 | a | done and checked | t |';

test('D10: each ending', () => {
  assert.deepEqual(outcome(), { kind: 'land', by: 'merge', isOnCi: false, why: null });
  assert.deepEqual(outcome({ by: 'pull request' }), { kind: 'land', by: 'pull request', isOnCi: false, why: null });
  assert.deepEqual(outcome({ by: 'keep' }), { kind: 'closed', by: 'keep', isOnCi: false, why: null });
  assert.deepEqual(outcome({ by: null }), { kind: 'closed', by: null, isOnCi: false, why: null });
  // An ask not done: the branch is kept.
  const gap = { rows: [DONE, '| 2 | b | gap | no export; item 1 |'], items: item(1, { kind: 'your check' }) };
  for (const by of ['merge', 'pull request', 'keep', null]) assert.deepEqual([outcome({ by, ...gap }).kind, outcome({ by, ...gap }).why], ['kept', 'ask 2 is not done'], `${by}: a gap always keeps it, whatever its item says`);
  assert.equal(outcome({ rows: ['| 1 | a | gap | item 1 |', '| 2 | b | not verified | item 2 |'] }).why, 'asks 1 and 2 are not done');
  assert.deepEqual([outcome({ rows: [DONE] }).kind, outcome({ rows: [DONE] }).why], ['kept', 'no row for ask 2']);
  assert.equal(outcome({ rows: [DONE, '| 2 | b | half met | |'] }).kind, 'kept', 'a row that does not read');
  // A plan whose asks nobody can read never lands by itself: no row could be missing.
  const unread = by => outcomeOf(parsePlan(planOf({ top: `**Lands by:** ${by}\n` }).replace(/^\*\*Asked:\*\*.*$/m, '**What is asked:** a and b')), REPORT({ gates: ['| Unit tests | x | pass | |', '| The types | x | pass | |'] }), []);
  assert.deepEqual([unread('merge').kind, unread('merge').why], ['kept', "the plan's asks cannot be read"]);
  assert.equal(unread('keep').kind, 'closed');
  // A failed gate: the plan stays open.
  const failed = { gateRows: ['| Unit tests | x | fail | |', '| The types | x | pass | |'] };
  for (const by of ['merge', 'pull request', 'keep', null]) assert.deepEqual([outcome({ by, ...failed }).kind, outcome({ by, ...failed }).why], ['open', 'the gate "Unit tests" failed']);
  assert.equal(outcome({ ...failed, ...gap }).kind, 'open', 'a failed gate before an ask not done');
  assert.deepEqual([outcome({ gateRows: ['| Unit tests | x | pass | |'] }).kind, outcome({ gateRows: ['| Unit tests | x | pass | |'] }).why], ['open', 'no row for the gate "The types"']);
  assert.equal(outcome({ gateRows: ['| Unit tests | x | pass | |', '| The types | x | pass | |', '| Lint | x | fail | |'] }).why, 'the gate "Lint" failed', 'one the plan does not name');
  assert.equal(outcome({ gates: '', gateRows: [] }).why, 'no gate read');
  // A report that cannot be read, or none, is no ending.
  assert.equal(outcomeOf(parsePlan(planOf()), null, []), null);
  assert.equal(outcomeOf(parsePlan(planOf()), { error: 'x' }, []), null);
});

test('D10: an acceptance line among the asks keeps the branch by its own name, never by the number of an ask', () => {
  const end = (rows, items) => {
    const { kind, why } = outcome({ rows, items });
    return why === null ? kind : [kind, why];
  };
  const TWO = '| 2 | b | done and checked | t |';
  const line = (label, result = 'done and checked', evidence = 't') => `| ${label} | c | ${result} | ${evidence} |`;
  assert.equal(end([DONE, TWO, line('A1'), line('A2'), line('A7')]), 'land');
  for (const result of ['gap', 'not verified', 'half met']) assert.deepEqual(end([DONE, TWO, line('A1'), line('A2', result)]), ['kept', 'ask "A2" is not done'], result);
  assert.deepEqual(end([DONE, TWO, line('A2', 'gap'), line('A7', 'gap')]), ['kept', 'asks "A2" and "A7" are not done']);
  assert.deepEqual(end([DONE, '| 2 | b | gap | t |', line('A1', 'gap'), line('A2')]), ['kept', 'asks 2 and "A1" are not done']);
  assert.equal(end([DONE, TWO, line('A2', 'not verified', 'item 1')], item(1, { kind: 'your check' })), 'land', "one that waits for the owner's own check alone");
  // What landed before goes on landing: an ask that has the line of its number alone, and asks that are called so themselves.
  assert.equal(end([DONE, line('A2')]), 'land');
  assert.equal(end([line('A1'), line('A2')]), 'land');
  assert.deepEqual(end([line('A1'), line('A2', 'gap')]), ['kept', 'ask 2 is not done']);
});

// ---- phases and open items against a clean report (plan 2026-12-22-2350-what-lands, D1, D1a) ----

const builtSo = (phases, items = '', by = 'merge') => {
  const { kind, why } = outcomeOf(parsePlan(planOf({ ...LANDING_PLAN, top: LANDING_PLAN.top.replace('merge', by), phases })), REPORT({ gates: GREEN }), parseItems(items));
  return why === null ? kind : [kind, why];
};

test('a phase that nobody built, or left out for an item on the list, keeps the branch, whatever the report says (C3.80)', () => {
  const ONE = '### Phase 1: a (done)\n\n';
  assert.equal(builtSo(`${ONE}### Phase 2: b (done)\n`), 'land');
  for (const by of ['merge', 'pull request', 'keep']) {
    assert.deepEqual(builtSo(`${ONE}### Phase 2: b\n`, '', by), ['kept', 'phase 2 is not built'], by);
    assert.deepEqual(builtSo(`${ONE}### Phase 2: b (building from a817a595)\n`, '', by), ['kept', 'phase 2 is not built'], by);
  }
  assert.deepEqual(builtSo(`${ONE}### Phase 2: b\n\n### Phase 3: c\n`), ['kept', 'phases 2-3 are not built']);
  const LEFT = `${ONE}### Phase 2: b (deferred 1)\n`;
  assert.equal(builtSo(LEFT, item(1, { affects: 'nothing' })), 'land', 'left out for an item that nothing waits for');
  assert.equal(builtSo(LEFT, item(1, { affects: 'phase 2', state: 'State: dropped — not wanted' })), 'land', 'and the owner has settled it');
  assert.deepEqual(builtSo(LEFT, item(1, { affects: 'phase 2; asked 2' })), ['kept', 'item 1 is open']);
  // An item that nobody can read is on no list: once the branch has landed nothing would name the phase.
  for (const items of ['', item(2), item(1).replace('## 1.', '### 1.')]) assert.deepEqual(builtSo(LEFT, items), ['kept', 'phase 2 is not built'], items);
  assert.deepEqual(builtSo(`${ONE}### Phase 2: b (deferred)\n`), ['kept', 'phase 2 is not built'], 'left out, and for no item');
  assert.equal(builtSo('Nothing is read here.\n'), 'land', 'a plan whose phases nobody can read is told of already');
});

test('an open item that an ask or a phase waits for keeps the branch, whatever its row says (D3.21, A3.78)', () => {
  const BUILT = '### Phase 1: a (done)\n';
  for (const kind of ['approval', 'only yours', 'push or release', 'your file', 'not done', 'whatever']) {
    for (const affects of ['asked 2', 'phase 5', 'asked 2, no later phase', 'the export of big files', '']) assert.deepEqual(builtSo(BUILT, item(1, { kind, affects })), ['kept', 'item 1 is open'], `${kind}: ${affects}`);
    for (const affects of ['nothing', 'none']) assert.equal(builtSo(BUILT, item(1, { kind, affects })), 'land', `${kind}: ${affects}`);
    assert.equal(builtSo(BUILT, item(1, { kind, affects: 'asked 2', state: 'State: dropped — settled: use the old one' })), 'land', kind);
  }
  assert.equal(builtSo(BUILT, item(1, { kind: 'your check', affects: 'asked 2' })), 'land', 'only a look of the owner is missing');
  for (const affects of ['nothing', 'the next release', '']) assert.equal(builtSo(BUILT, item(1, { kind: 'later', affects })), 'land', 'what was put off holds nothing');
  // Of two items with one number every one counts.
  const check = { rows: [DONE, '| 2 | b | not verified | item 2 |'] };
  for (const items of [item(2, { kind: 'approval' }) + item(2, { kind: 'your check' }), item(2, { kind: 'your check' }) + item(2, { kind: 'approval' })]) assert.deepEqual([outcome({ ...check, items }).kind, outcome({ ...check, items }).why], ['kept', 'ask 2 is not done']);
  assert.equal(outcome({ ...check, items: item(2, { kind: 'approval', state: 'State: dropped — no' }) + item(2, { kind: 'your check' }) }).kind, 'land', 'but not one that is dropped');
});

// The form that driven sessions wrote most, seven of 22: the skill had asked for `nothing` where no later phase waits.
test('an Affects line that says "nothing later" and names an ask holds that ask (D3.21, C3.43)', () => {
  const affects = said => parseItems(item(1, { affects: said }))[0].affects;
  for (const said of ['nothing later; asked 2', 'nothing; asked 2 is met in part (`exports.md` is written)', 'no later phase; asked 2', 'none of the phases, asked 2']) {
    assert.deepEqual(affects(said), { phases: [], asks: [2] }, said);
    assert.deepEqual(builtSo('### Phase 1: a (done)\n', item(1, { affects: said })), ['kept', 'item 1 is open'], said);
  }
  for (const said of ['nothing', 'Nothing: every asked item is done', 'none', 'no later phase', 'nothing; phases 3 and 4 were built without it']) assert.deepEqual(affects(said), { phases: [], asks: [] }, said);
  assert.deepEqual(affects('asked 2, no later phase'), { phases: [], asks: [2] });
  assert.equal(affects('the export of big files'), null);
});

test("what a run calls the owner's own check lands only on a judge's word (E3.48)", () => {
  const check = { rows: [DONE, '| 2 | b | not verified | no phone here; item 1 |'] };
  const why = 'no judge has confirmed item 1 as your check';
  for (const judged of [null, '', '-', "<the judge's seat>", 'no', 'not yet', 'by myself', 'nobody, the review had no finding', 'dforge:judge-opus: not done', 'refuted by dforge:judge-opus']) {
    const items = item(1, { kind: 'your check', judged });
    assert.deepEqual([outcome({ ...check, items }).kind, outcome({ ...check, items }).why], ['kept', why], String(judged));
    // One that no row names, though an ask waits for it, is no better.
    assert.deepEqual([outcome({ items: item(1, { kind: 'your check', affects: 'asked 2', judged }) }).why], [why], String(judged));
    assert.equal(outcome({ items }).kind, 'land', 'one that nothing waits for');
  }
  for (const judged of ['dforge:judge-opus', '`dforge:judge-fable`, 2026-12-22', 'by dforge:judge-opus: its kind holds', 'a fresh agent on Opus 5.5']) assert.equal(outcome({ ...check, items: item(1, { kind: 'your check', judged }) }).kind, 'land', judged);
  assert.equal(parseItems('## 1. a\n\n- **Kind:** your check\n- **Judged:** dforge:judge-opus\n')[0].judged, 'dforge:judge-opus');
  const plan = parsePlan(planOf(LANDING_PLAN));
  const report = REPORT({ ...check, gates: GREEN });
  const items = parseItems(item(1, { kind: 'your check', judged: null }));
  assert.equal(landingOffer(plan, report, landingNow(plan, report, items), items), 'land', 'an item from before this line: the owner has the buttons');
});

// ---- a review on record (plan 2026-12-22-2350-what-lands, D1-D3) ----

const reviewed = (given, over = {}) => outcome({ review: typeof given === 'string' ? given : REVIEWED(given), ...over });

test('nothing lands by itself without a review on record; the owner keeps the buttons (E3.02, E3.08)', () => {
  const plan = parsePlan(planOf(LANDING_PLAN));
  for (const by of [null, '', '-', '<sha7 of the last commit a reviewer or the judge has read> by <seats>', 'nobody, the 312 lines are small and clear', 'nobody — the reviewer ended with an API error on a817a595', 'self-reviewed: the 312 changed lines are small and clear', 'no reviewer and no judge: CLAUDE.md says the owner reads each diff by hand', 'not reviewed: dforge:judge-opus ran into its limit at a817a595',
    'a817a595 by myself, 12 lines', 'a817a595 by the builder', 'a817a595 by the session itself', 'a817a595 by me, for no judge-opus could run', 'a817a595 by self-review', 'a817a595 by the gates', 'a817a595', 'by dforge:judge-opus', 'judge-fable at a817a595', 'a817a595 was not read by a judge', 'a817a595 by dforge:judge-opus, which ended with an API error', 'a817a595 by a reviewer that hit its limit', 'a817a595 by the owner, who reads each diff by hand',
    // A reviewer that ended before the end, is not there yet, or has not begun; behind a `;` too, where the template has what came of it.
    'a817a595 by dforge:judge-opus (gave up after two files)', 'a817a595 by dforge:judge-opus: ran out of context before the end', "a817a595 by dforge:judge-opus, which hasn't finished", 'a817a595 by dforge:judge-opus, not begun yet', 'a817a595 by dforge:judge-opus is still running', 'a817a595 by dforge:judge-opus (stopped by me after 20 minutes)', 'a817a595 by dforge:judge-opus; it did not finish', 'a817a595 by dforge:judge-opus; its answer never came', 'a817a595 by dforge:judge-opus; no answer', 'a817a595 by dforge:judge-opus (no result)', 'a817a595 by dforge:judge-opus; in progress', 'a817a595 by dforge:judge-opus; was cut short',
    'a817a595 will be read by the judge tomorrow', 'a817a595 is being read by dforge:judge-opus', 'a817a595, review pending by dforge:judge-opus', 'the judge was away, so a817a595 by reviewer-fable is planned', 'a817a595 by the gates; it needs no judge']) {
    const report = REPORT({ gates: GREEN, review: REVIEWED({ by }) });
    assert.deepEqual([reviewed({ by }).kind, reviewed({ by }).why], ['kept', 'no review on record'], String(by));
    assert.equal(landingOffer(plan, report, landingNow(plan, report, []), []), 'land', String(by));
    // A plan that lands nothing is not held to it.
    assert.equal(reviewed({ by }, { by: 'keep' }).kind, 'closed', String(by));
  }
  for (const text of ['', 'Two reviewers and a judge; 2 confirmed and fixed.']) assert.deepEqual([reviewed(text).kind, reviewed(text).why], ['kept', 'no review on record'], 'a report from before these lines');
});

test('the last commit that somebody else has read is the one before the last seat (E3.02)', () => {
  const read = by => REPORT({ review: REVIEWED({ by }) }).review.read;
  for (const [by, commit] of [
    ['a817a595 by dforge:judge-opus', 'a817a595'],
    ['`a817a595` by `dforge:judge-fable` and `dforge:judge-opus`; 5 confirmed, 1 refuted', 'a817a595'],
    ['a817a595..e6b30a69 by three `dforge:judge-fable` by area, `dforge:judge-opus` as judge; 35 confirmed, 0 refuted', 'e6b30a69'],
    ['a55d2cb4 by judge-fable; fix 344622c2 by judge-opus', '344622c2'],
    ['a55d2cb4 by judge-fable, the fixes in 344622c2 by judge-opus', '344622c2'],
    ['the whole diff to `a817a595` by one reviewer', 'a817a595'],
    ['a817a595 by a fresh agent on Opus 5.5', 'a817a595'],
    ['a55d2cb4 by judge-fable; fix 344622c2 by myself, one line', 'a55d2cb4'],
    ['a55d2cb4 by judge-fable; 344622c2 changes tests alone, checked by the suite', 'a55d2cb4'],
    ['a55d2cb4 by judge-fable; the last fix, 344622c2, was not read by the judge', 'a55d2cb4'],
    ['a817a595 by dforge:judge-opus: no findings, so no judge', 'a817a595'],
    ['a817a595 by dforge:judge-opus; the first try hit its limit', 'a817a595'],
    ['a817a595 by dforge:judge-opus; it confirmed 5 and refuted 1', 'a817a595'],
    ['a817a595 by dforge:judge-opus; 1 confirmed, a write that failed, fixed', 'a817a595'],
    ['a817a595 by judge-fable, which gave up, then by judge-opus', 'a817a595'],
  ]) assert.equal(read(by), commit, by);
  // Any way that a hand writes a label.
  for (const line of ['- **Reviewed:** a817a595 by judge-opus', '**Reviewed**: a817a595 by judge-opus', '**reviewed:** a817a595 by judge-opus', '**Reviewed:**\n- a817a595 by judge-opus']) assert.equal(REPORT({ review: line }).review.read, 'a817a595', line);
});

test('a confirmed finding that is not fixed keeps the branch; the Lows have a line of their own and keep nothing (E3.03, E3.65)', () => {
  for (const open of ['none', 'None.', 'none of them is left', 'none above Low', 'nothing above Low: see below', 'none remaining', 'no Blocker, High or Medium', 'all fixed', 'all of them are fixed in 344622c2', '`none`', 'none: F1 and F2 are fixed in 344622c2', 'none (every High and Medium is fixed)', 'none left', 'nothing', 'no findings', '\n- none\n']) assert.equal(reviewed({ open }).kind, 'land', open);
  for (const [open, words] of [['F3 [High] src/export.ts:12: loses the last row, two tries failed', undefined], ['none but F3 [Medium]', undefined], ['none of the two Highs is fixed', undefined], ['none of the two is fixed, both stay open', undefined], ['no High; F3 [Medium] is left', undefined], ['all but F3 are fixed', undefined], ['not all of them are fixed', undefined], ['\n- F3 [High] src/export.ts:12\n- F4 [High] src/a.ts:1', 'F3 [High] src/export.ts:12']]) {
    assert.deepEqual([reviewed({ open }).kind, reviewed({ open }).why], ['kept', `a confirmed finding is not fixed: ${words ?? open}`], open);
  }
  for (const open of [null, '', '-', '<each Blocker, High or Medium, or none>']) assert.deepEqual([reviewed({ open }).kind, reviewed({ open }).why], ['kept', 'its report does not say what the review left open'], String(open));
  assert.equal(reviewed(`${REVIEWED()}\n\n**Low, listed and not fixed:**\n- F4 [Low] src/a.ts:3`).kind, 'land', 'three real reports in four list some');
  // What a reader cannot tell apart, an ask that something has shown since from one that nothing has, is the session's row to say (E3.68).
  for (const unshown of [null, 'ask 2, shown since by the drive `big-file`']) assert.equal(reviewed({ unshown }).kind, 'land', String(unshown));
});

test('check: a plan that lands is asked for the review lines as its report is written, each in its one form (E3.02, E3.03, E3.04, E3.68)', () => {
  const plan = parsePlan(planOf(LANDING_PLAN));
  const told = (review, given = { plan }) => said('verify', reportText({ gates: GREEN, review }), given);
  assert.deepEqual(told(REVIEWED()), []);
  assert.deepEqual(told('', { plan: parsePlan(planOf({ gates: GATES })) }), [], 'a plan with nothing to land');
  const [all, ...others] = told('Two reviewers and a judge; 2 confirmed and fixed.');
  assert.match(all, /"\*\*Reviewed:\*\* 1a2b3c4 by dforge:judge-opus", "\*\*Confirmed and not fixed:\*\* <each Blocker, High or Medium, or none>", "\*\*Not confirmed by the review:\*\* <each ask, or none>".*the branch is kept$/);
  assert.deepEqual(others, []);
  const [one] = told(REVIEWED({ unshown: null }));
  assert.match(one, /"\*\*Not confirmed by the review:\*\* <each ask, or none>"$/, 'the landing does not read this one');
  assert.doesNotMatch(one, /Reviewed:|not fixed:/);
  // A form that is not read gets the right one.
  for (const by of ['judge-fable at a817a595', 'a817a595', 'the whole diff by dforge:judge-opus', 'a817a595 by dforge:judge-opus; it did not finish']) assert.match(told(REVIEWED({ by }))[0], /names no commit that a reviewer has read: write "\*\*Reviewed:\*\* 1a2b3c4 by dforge:judge-opus", the last commit they read to the end, then who they are; without it the branch is kept$/, by);
  // Nobody has read it: it is said once, and a rule of the project's stands.
  for (const by of ['nobody, the lines are few', 'a817a595 by myself']) assert.match(told(REVIEWED({ by }))[0], /nobody but its builder has read this change.*unless the project's rules/, by);
  // An honest finding that is left open is no fault of the report's; a Low on that line is.
  assert.deepEqual(told(REVIEWED({ open: 'F3 [High] src/export.ts:12: two tries failed' })), []);
  for (const open of ['F3 [Low] src/a.ts:3', 'see below', 'F3 src/a.ts:3', 'none but F3 [Medium]']) assert.match(told(REVIEWED({ open }))[0], /names each Blocker, High or Medium that is left, with its grade, or says "none", alone; a Low goes on its own line/, open);
  // Code that came after the review.
  const [later] = told(REVIEWED({ by: 'a55d2cb4 by judge-fable' }));
  assert.match(later, /the review read a55d2cb4 and the report is for a817a595: have the judge read what came between, once/);
  assert.match(later, /unless only the default branch was merged in/);
  assert.deepEqual(told(REVIEWED({ by: 'a817a595aa11 by judge-opus' })), [], 'the same commit, longer');
  const text = reportText({ gates: GREEN, review: REVIEWED({ by: 'nobody, x' }) });
  assert.equal(problemsOf('verify', text, { plan })[0].line, text.split('\n').indexOf('**Reviewed:** nobody, x') + 1, 'at the line itself');
});

test("D8, D10: on CI counts only for a gate the plan leaves to CI, and only with pull request", () => {
  const withCi = { gates: `${GATES}- On CI: the Linux suites, after the push\n`, gateRows: ['| Unit tests | x | pass | |', '| The types | x | pass | |', '| CI | the Linux suites | on CI | |'] };
  assert.deepEqual(outcome({ by: 'pull request', ...withCi }), { kind: 'land', by: 'pull request', isOnCi: true, why: null });
  assert.deepEqual([outcome(withCi).kind, outcome(withCi).why], ['kept', 'the gate "CI" is still on CI']);
  assert.deepEqual([outcome({ by: 'keep', ...withCi }).kind, outcome({ by: null, ...withCi }).kind], ['open', 'open'], 'as before: not clean');
  const own = { gates: `${GATES}- Windows slice: \`npm test\` — on CI\n`, gateRows: ['| Unit tests | x | pass | |', '| The types | x | pass | |', '| Windows slice | x | on CI | |'] };
  assert.deepEqual(outcome({ by: 'pull request', ...own }), { kind: 'land', by: 'pull request', isOnCi: true, why: null }, 'its command first');
  const wrong = { by: 'pull request', gateRows: ['| Unit tests | x | on CI | |', '| The types | x | pass | |'] };
  assert.deepEqual([outcome(wrong).kind, outcome(wrong).why], ['open', 'the gate "Unit tests" was left to CI, and the plan does not leave it there']);
  assert.equal(outcome({ ...wrong, gates: `${GATES}- On CI: the Linux suites\n`, gateRows: [...wrong.gateRows, '| On CI | x | on CI | |'] }).kind, 'open');
});

test('D8, D10: one line of the plan for all that the push runs takes a row for each suite, left to CI or read from its run', () => {
  const suites = (result, other = result, first = '| Unit tests | x | pass | |') => ({ gates: `${GATES}- On CI: the Linux suites and the Windows slice\n`, gateRows: [first, '| The types | x | pass | |', `| Linux suites | x | ${result} | |`, `| Windows slice | x | ${other} | |`] });
  const end = given => { const { kind, isOnCi, why } = outcome(given); return [kind, isOnCi, why]; };
  const [CI, RUN] = ['on CI', 'pass (run #12 on a817a595)'];
  assert.deepEqual(end({ by: 'pull request', ...suites(CI) }), ['land', true, null]);
  assert.deepEqual(end({ by: 'keep', ...suites(CI) }), ['open', false, 'the gate "Linux suites" is still on CI']);
  assert.deepEqual(end({ by: 'pull request', ...suites(RUN, CI) }), ['land', true, null]);
  // The runs read: nothing is left there, and each proves its own commit alone.
  assert.deepEqual(end({ by: 'keep', ...suites(RUN) }), ['closed', false, null]);
  assert.deepEqual(end({ by: 'pull request', ...suites(RUN, 'pass (run #12 on bbbbbbb)') }), ['kept', false, 'the gate "Windows slice" passed on bbbbbbb, and the report is for a817a595']);
  // The default branch's own run, which a session reads and tells beside its gates, is none of them (plan 2026-12-20-0311-codex-start-line-resolve has such a row).
  const main = '| `main`\'s latest full run | x | pass (run #11 on e91c1f2) | |';
  for (const by of ['merge', 'pull request']) assert.deepEqual(end({ by, gates: `${GATES}- On CI: the Linux suites\n`, top: '**From:** main at abc1234\n', gateRows: ['| Unit tests | x | pass | |', '| The types | x | pass | |', `| Linux suites | x | ${RUN} | |`, main] }), ['land', false, null], by);
  // That line hides no gate that the plan runs here, by its name or by another.
  assert.deepEqual(end({ by: 'pull request', ...suites(CI, CI, '| Unit tests | x | on CI | |') }), ['open', false, 'the gate "Unit tests" was left to CI, and the plan does not leave it there']);
  assert.deepEqual(end({ by: 'pull request', ...suites(CI, CI, '| Unit suite | x | on CI | |') }), ['open', false, 'no row for the gate "Unit tests"']);
  assert.deepEqual(end({ by: 'pull request', ...suites(CI), gates: GATES }), ['open', false, 'the gate "Linux suites" was left to CI, and the plan does not leave it there'], 'nor does a plan without it');
});

test("decision 1: only the owner's own check missing lets the branch land; the kind says so, never a gap", () => {
  const check = { rows: [DONE, '| 2 | b | not verified | no phone here; item 1 |'] };
  assert.equal(outcome({ ...check, items: item(1, { kind: 'your check' }) }).kind, 'land');
  for (const kind of ['approval', 'only yours', 'not done', 'whatever']) assert.equal(outcome({ ...check, items: item(1, { kind }) }).kind, 'kept', kind);
  assert.equal(outcome({ ...check, items: '' }).kind, 'kept', 'an item that is not on the list');
  assert.equal(outcome({ rows: [DONE, '| 2 | b | not verified | no phone here |'], items: item(1, { kind: 'your check' }) }).kind, 'kept', 'a row that names no item');
  assert.equal(outcome({ rows: [DONE, '| 2 | b | not verified | items 1 and 2 |'], items: item(1, { kind: 'your check' }) + item(2) }).kind, 'kept', 'each item it names');
  assert.equal(outcome({ by: 'keep', ...check, items: item(1, { kind: 'your check' }) }).kind, 'kept');
  // A range names every item in it.
  const named = said => parseReport(`# V\n\n## Asked items\n\n| # | A | R | E |\n|---|---|---|---|\n| 1 | a | not verified | ${said} |\n`).rows[0].items;
  const list = [['item 1', [1]], ['items 1, 3 and 4', [1, 3, 4]], ['items 1-3', [1, 2, 3]], ['items 1 – 3', [1, 2, 3]], ['items 1 to 3', [1, 2, 3]], ['items 1 to 3, and 5', [1, 2, 3, 5]], ['item 1, item 2', [1, 2]], ['item 1 — 3 steps on the phone', [1]], ['item 1 to be looked at', [1]]];
  for (const [text, items] of list) assert.deepEqual(named(text), items, text);
  const two = item(1, { kind: 'your check' }) + item(2, { kind: 'not done' }) + item(3, { kind: 'your check' });
  for (const text of ['items 1-3', 'items 1 to 3']) assert.equal(outcome({ rows: [DONE, `| 2 | b | not verified | ${text} |`], items: two }).kind, 'kept', text);
});

test("the report covers the branch's last commit, or later ones that touch only the plan's folder", () => {
  const folder = 'docs/dforge/work/x';
  assert.equal(coversTip('a817a595', 'a817a595aa11', [], folder), true);
  assert.equal(coversTip('a817a595', 'bbbbbbbb', [`${folder}/verify.md`, `${folder}/evidence/a.txt`], folder), true);
  assert.equal(coversTip('a817a595', 'bbbbbbbb', [`${folder}/verify.md`, 'src/a.ts'], folder), false);
  assert.equal(coversTip('a817a595', 'bbbbbbbb', ['docs/dforge/work/xy/plan.md'], folder), false);
  assert.equal(coversTip('a817a595', 'bbbbbbbb', null, folder), false, 'files that could not be read');
  assert.equal(coversTip(null, 'bbbbbbbb', [], folder), false, 'a report that names no commit');
  assert.equal(REPORT().head, 'a817a595');
  assert.equal(REPORT({ head: '`a817a595`' }).head, 'a817a595');
  assert.equal(REPORT({ head: '<sha>' }).head, null);
});

// ---- what the check says (D15) ----

const said = (kind, text, given) => problemsOf(kind, text, given).map(one => one.words);

test('check: a Needs that names no phase, a Takes that names no item, a report with no row for a gate', () => {
  const needs = line => said('plan', planOf({ phases: `### Phase 1: a\n${line}\n` }));
  assert.match(needs('Needs: phase 7 · Changes: x')[0], /names no phase.*"Needs: phases 1, 3" or "Needs: none"/);
  assert.match(needs('Delivers: asked 1 · Needs: the parser')[0], /names no phase/);
  assert.deepEqual(needs('Needs: none'), []);
  const known = new Map([['export', [1, 2]]]);
  const takes = (line, given = { known }) => said('plan', planOf({ top: `**Takes:** ${line}\n` }), given);
  assert.deepEqual(takes('export 1, 2'), []);
  assert.match(takes('export 3')[0], /names no item.*export 3/);
  assert.match(takes('import 1')[0], /names no item/);
  assert.match(takes('the phone check')[0], /names no item/);
  assert.deepEqual(takes('import 1', {}), [], 'with no list known only the form is checked');
  const plan = parsePlan(planOf({ gates: GATES }));
  const report = '# Verification: x\n\n## Asked items\n\n| # | A | R | E |\n|---|---|---|---|\n| 1 | a | done and checked | |\n| 2 | b | done and checked | |\n\n## Gates\n\n| G | C | R | T |\n|---|---|---|---|\n| Unit tests | x | pass | |\n';
  assert.match(said('verify', report, { plan })[0], /No row for the gate "The types"/);
});

// A real report said "see the last commit of the branch", and the branch that had to land was kept.
test('a report rests on a file that its evidence names, by its whole path, and on none that it only noticed (E3.105)', () => {
  const report = `# V\n\n## Asked items\n\n| # | Asked | Result | Evidence |\n|---|---|---|---|\n| 1 | a | done and checked | test \`zips\` in \`tests/export.test.ts\` passes; src/zip.ts:12 |\n\n## Gates\n\n| Gate | Command | Result | Time |\n|---|---|---|---|\n| Unit | \`node ./tools/run.mjs\`, output in out/ | pass | 1 s |\n\n## UI\n\n| A2 | list | shots/list.png | yes |\n\n## Not in scope, noticed\n\n- notes.md is the owner's and lies uncommitted.\n`;
  for (const path of ['tests/export.test.ts', 'src/zip.ts', 'tools/run.mjs', 'shots/list.png', 'out/']) assert.equal(isEvidence(report, path), true, path);
  for (const path of ['notes.md', 'export.test.ts', 'zip.ts', 'src/zip', 'rc/zip.ts', 'src/zip.tsx', 'list.png', 'shots', 'src/other.ts', 't/']) assert.equal(isEvidence(report, path), false, path);
  assert.equal(isEvidence('', 'src/zip.ts'), false);
});

test('check: a report that names no commit, for a plan that lands', () => {
  const plan = by => parsePlan(planOf({ top: `**From:** main at a817a595\n**Lands by:** ${by}\n`, gates: '- Unit tests: `x`\n' }));
  const report = head => `# Verification: x\n\n**Plan:** p · **Branch:** b${head} · **Date:** d\n\n## Asked items\n\n| # | A | R | E |\n|---|---|---|---|\n| 1 | a | done and checked | |\n| 2 | b | done and checked | |\n\n## Gates\n\n| G | C | R | T |\n|---|---|---|---|\n| Unit tests | x | pass | |\n\n${REVIEWED()}\n`;
  const told = (head, by = 'merge') => problemsOf('verify', report(head), { plan: plan(by) });
  for (const head of [' · **Head:** see the last commit of the branch', ' · **Head:** <sha7>', ' · **Head:** HEAD']) {
    const [one, ...others] = told(head);
    assert.deepEqual([one.line, others], [3, []], head);
    assert.match(one.words, /"\*\*Head:\*\*" names no commit.*write "\*\*Head:\*\* <sha7>"/, head);
  }
  assert.equal(told('').length, 1, 'with no such line at all');
  assert.equal(told(' · **Head:** see below', 'pull request').length, 1);
  assert.deepEqual(told(' · **Head:** a817a595 (the report comes after it)'), []);
  assert.deepEqual(told(' · **Head:** see below', 'keep'), [], 'a plan with nothing to land');
});

test("check: the owner's lines are told only while they are there, and never to be filled in", () => {
  const open = planOf({ approvals: LINES, top: '**Branch:** dforge/x\n**From:** main at a817a595\n' });
  const told = said('plan', open, { isOwnerHere: true });
  assert.equal(told.length, 2);
  assert.match(told[0], /No "\*\*Lands by:\*\*" line.*merge, pull request or keep: ask the owner, never fill it in/);
  assert.match(told[1], /line 6 of the Approvals.*ask the owner, never fill it in/);
  assert.deepEqual(said('plan', open, { isOwnerHere: false }), []);
  assert.deepEqual(said('plan', open), [], 'and not when nobody says that the owner is there');
  const quiet = top => said('plan', planOf({ top }), { isOwnerHere: true });
  assert.equal(quiet('').length, 1, 'approved, and not begun');
  assert.deepEqual(quiet('**Branch:** feat/mine\n'), [], 'on a branch of the owner\'s nothing lands');
  assert.deepEqual(quiet('**Lands by:** keep\n'), []);
  for (const by of ['merge — only after I have looked', 'pull request (recommended)', 'merge, then tell me']) assert.match(quiet(`**Lands by:** ${by}\n`)[0], /"\*\*Lands by:\*\*" is not merge, pull request or keep alone: ask the owner, never fill it in/, by);
  assert.deepEqual(quiet('**Closed:** 2026-12-22 — over\n'), []);
  // Outside Git there is no branch to land.
  assert.deepEqual(said('plan', open, { isOwnerHere: true, isInGit: false }), [told[1]]);
  assert.deepEqual(said('plan', planOf({ top: '**Lands by:** - (no Git)\n' }), { isOwnerHere: true, isInGit: false }), []);
  assert.deepEqual(said('plan', open.replace('**Approved:** 2026-12-22', '**Approved:** -'), { isOwnerHere: true }), [], 'a draft is not asked for answers yet');
  const words = checkWords('docs/dforge/work/x/plan.md', [...problemsOf('plan', open.replace('**Branch:**', '**Branch**'), { isOwnerHere: true })]);
  assert.match(words, /Put them right[^]*\*\*Branch:\*\*[^]*ask the owner/);
  assert.doesNotMatch(checkWords('p', problemsOf('plan', open, { isOwnerHere: true })), /Put them right/);
});

// The plan would count as built on a branch of the owner's: its report closes it, and nothing lands.
test('check: a From line that is not read is told in its form, in a run too (A3.81)', () => {
  const told = (from, { more = '', ...given } = {}) => said('plan', planOf({ top: `**Branch:** dforge/x\n**From:** ${from}\n**Lands by:** merge\n${more}` }), given);
  for (const from of ['main', 'main a817a59', '`main` @ `a817a59`', 'main at a817a59, the commit it was made from', 'main at a817a59 (2026-12-22)', '<branch> at <sha7>']) {
    const [one, ...others] = told(from);
    assert.equal(one, `"**From:** ${from}" is not read, and nothing of the branch lands: write "**From:** <branch> at <commit>", as main at 1a2b3c4, and nothing behind it; what is built on a branch of the owner's has no such line`);
    assert.deepEqual(others, [], from);
    assert.deepEqual(told(from, { isOwnerHere: true }), [one], from);
  }
  for (const from of ['main at a817a59', '`main` at `a817a59`.', '-', '']) assert.deepEqual(told(from), [], from);
  for (const more of ['**Landed:** 2026-12-22 def5678\n', '**Closed:** 2026-12-22 — over\n']) assert.deepEqual(told('main', { more }), [], 'a plan that is over');
  assert.ok(told(`main ${'x'.repeat(400)}`)[0].endsWith("has no such line"), 'the form stands behind a long one too');
});

// A run would take a rejected command for one that no line names, and start it.
test('check: an approval in a form that gives no step is told while the owner is there (F3.85)', () => {
  const told = approvals => said('plan', planOf({ approvals }));
  const FORM = /write "1\. `<the exact command>`: <what it touches>; at most <how much>"/;
  for (const approvals of [
    '- `rm -rf data/x`: the old exports — rejected',
    '1) `rm -rf data/x`: the old exports — rejected',
    '| Step | Touches |\n|---|---|\n| `rm -rf data/x` | the old exports |',
    '**1.** `rm -rf data/x`: the old exports — rejected',
    '   1. `rm -rf data/x`: the old exports — rejected',
    'The old exports may go: `rm -rf data/x`.',
    'Everything that deletes is approved.',
  ]) {
    const [one, ...others] = told(approvals);
    assert.match(one, /^No step is read under "## Approvals"/, approvals);
    assert.match(one, FORM, approvals);
    assert.deepEqual(others, [], approvals);
  }
  for (const approvals of ['1. rm -rf data/x: the old exports — rejected', '1. The purge — approved\n\n```\nrm -rf data/x\n```']) {
    const [one] = told(approvals);
    assert.match(one, /^line 1 of the Approvals names no command in backticks/, approvals);
    assert.match(one, FORM);
  }
  // One among others that are read, or under the template's hint.
  assert.match(told('<every step of the build that deletes, `twice`>\n\n- `rm -rf data/x`: the old exports')[0], /^No step is read/);
  const mixed = told(`${LINES}\n- \`rm -rf dist\`: the build — rejected\n`);
  assert.equal(mixed.length, 1);
  assert.match(mixed[0], /^a line of the Approvals that gives no step/);
  for (const approvals of [LINES, 'None.', 'None. Nothing here deletes or pays.\n\n- The deploy is not part of it: `npm run deploy`', '', '<every step of the build that deletes, `twice`>']) assert.deepEqual(told(approvals), [], approvals);
  assert.deepEqual(said('plan', planOf({ approvals: '- `rm -rf x`', top: '**Landed:** 2026-12-22 def5678\n' })), [], 'a plan that is over');
});

test('check: one command approved on two lines is told: the second use would be refused as used up (A3.202)', () => {
  const told = approvals => said('plan', planOf({ approvals }));
  const PURGE = '`npm run purge`: the cache; at most 1 GB — approved';
  const [one, ...others] = told(`1. ${PURGE}\n2. \`rm -rf dist\`: the build; at most 1 MB — approved\n3. ${PURGE}`);
  assert.match(one, /^line 3 of the Approvals is line 1 once more, and both count as one: write there how often it runs, "`npm run purge`, twice:", and take this one out/);
  assert.deepEqual(others, []);
  assert.deepEqual(told(`1. ${PURGE}\n3. ${PURGE.replace('1 GB', '2 GB')}`), [], 'with a limit of its own each has a use of its own');
  const record = answersTaken(null, planText(`1. ${PURGE}\n3. ${PURGE}`), FACTS);
  assert.match(verdictOf(withUse(record, 0), planText(`1. ${PURGE}\n3. ${PURGE}`), shell('npm run purge')).refuse, /is used up/, 'as it is counted');
});

test('check: two commands on one line of the Approvals are told as the plan is written: a run is held to the first alone (F3.85)', () => {
  const told = (approvals, isOwnerHere = true) => said('plan', planOf({ approvals, top: '**Lands by:** merge\n' }), { isOwnerHere });
  const WORDS = 'line 1 of the Approvals names more than one command, and a run is held to the first alone: give each a line of its own';
  for (const between of [', ', ' and ', ', and ', ' then ', ', and then ', ' or ', ' & ', ' && ', '; ', ' + ', ',\n   ', '\n   and ']) assert.deepEqual(told(`1. \`rm -rf a\`${between}\`rm -rf b\`: the exports; at most 40 files — rejected`), [WORDS], between);
  assert.deepEqual(told('1. the tool `mcp__pay__charge` and `mcp__pay__refund` with `invoice 7`: the card; at most 5 USD — approved'), [WORDS]);
  const both = planText('1. `rm -rf a` and `rm -rf b`: the exports; at most 40 files — rejected');
  assert.equal(verdictOf(answersTaken(null, both, FACTS), both, shell('rm -rf b')), null, 'no line speaks of the second');
  // What stands behind a command, and the words of a tool, are none.
  for (const line of ['`rm -rf a`: deletes `a`, `b` and `c`', '`rm -rf a`, twice: `a` and `b`', '`node pay.mjs` in `tools`: one picture', '`rm -rf a`, and nothing of `b`: the exports', 'the tool `mcp__pay__charge` with `invoice 7` and `5 USD`: the card']) assert.deepEqual(told(`1. ${line} — approved`), [], line);
  // In a run nobody may write on these lines, so nobody is told to.
  assert.deepEqual(told('1. `rm -rf a` and `rm -rf b`: the exports — approved', false), []);
});

// What falls off the owner's list goes without a sound: nothing names it once the branch has landed.
test('check: deferred.md: a heading that is no item, a number given twice, a kind or an Affects line that is none (C3.50, A3.77)', () => {
  assert.equal(kindOf('docs/dforge/work/x/deferred.md'), 'deferred');
  assert.equal(kindOf('docs/dforge/deferred.md'), null, 'the old list has another form');
  const told = text => problemsOf('deferred', text).map(one => `${one.line}: ${one.words}`);
  assert.deepEqual(told(`# Deferred\n\n${item(1, { affects: 'phases 5, 6; asked 2' })}\n${item(2, { kind: 'your check' })}`), []);
  assert.deepEqual(told('# Deferred\n\nNone.\n'), []);
  for (const head of ['### 3. Delete them', '## 3) Delete them', '## Item 3: Delete them', '## #3 Delete them', '## 3 Delete them', '## **3.** Delete them', '#### 3. Delete them']) {
    const [one, ...others] = told(`# Deferred\n\n${head}\n\n- Kind: approval\n- Affects: asked 2\n`);
    assert.match(one, /^3: an item that is not read: write "## 3\. <what>"/, head);
    assert.deepEqual(others, [], head);
  }
  // A list in place of headings.
  assert.match(told('# Deferred\n\n1. Delete the exports of 2024\n2. The store key\n')[0], /^3: No item is read here: write "## 1\. <what>"/);
  const twice = `${item(1)}${item(2)}${item(1, { what: 'another' })}`;
  assert.match(told(twice)[0], new RegExp(`^${twice.split('\n').indexOf('## 1. another') + 1}: a second item 1: number it on from the last`));
  for (const kind of ['owner check', 'your check (on a phone)', 'approval needed', '']) assert.match(told(item(4, { kind, judged: null }))[0], /^1: item 4 has no kind that is read: write "- Kind: ", then one of your check, approval, only yours, push or release, your file, not done, later, alone/, kind);
  for (const affects of ['the export of big files', '']) assert.match(told(item(1, { affects }))[0], /^1: item 1 does not say what waits for it: write "- Affects: phases 5, 6; asked 2", "- Affects: asked 2, no later phase" or "- Affects: nothing"/, affects);
  assert.deepEqual(told(item(1, { kind: 'whatever', affects: '', state: 'State: dropped — no' })), [], 'one that is over');
  assert.deepEqual(told(item(1, { kind: 'later', affects: '' })), [], 'nothing waits for what was put off');
  // The kind is the run's own word until a judge has confirmed it (E3.48).
  const [unjudged, ...rest] = told(item(1, { kind: 'your check', affects: 'asked 2', judged: null }));
  assert.match(unjudged, /^1: item 1 is "your check", and no judge has confirmed it: at Verify .* write "- Judged: dforge:judge-opus"; without it the branch is kept/);
  assert.deepEqual(rest, []);
  assert.deepEqual(told(item(1, { kind: 'your check', affects: 'nothing', judged: null })), [], 'a look that nothing waits for costs no judge');
  assert.deepEqual(problemsOf('deferred', item(1, { kind: 'your check', affects: 'asked 2', judged: null }), { isOwnerHere: true }), [], 'nor one that the owner puts off themselves');
  assert.match(checkWords('docs/dforge/work/x/deferred.md', problemsOf('deferred', '## 3) a\n')), /does not read these lines of docs\/dforge\/work\/x\/deferred\.md[^]*- line 1: an item that is not read/);
});

test('check: a report is held against the phases of its plan and the items beside it (C3.80, D3.21, E3.48)', () => {
  const told = ({ phases = '### Phase 1: a (done)\n', rows, items = null, ...given }) => said('verify', reportText({ gates: GREEN, ...(rows ? { rows } : {}) }), { plan: parsePlan(planOf({ ...LANDING_PLAN, phases })), items: items === null ? null : parseItems(items), ...given });
  assert.deepEqual(told({}), []);
  assert.deepEqual(told({ items: item(1, { affects: 'nothing' }) }), []);
  assert.match(told({ phases: '### Phase 1: a (done)\n\n### Phase 2: b\n\n### Phase 3: c (building from a817a595)\n' })[0], /^neither "\(done\)" nor "\(deferred <n>\)" stands at phases 2-3 of the plan: build what is missing or set the mark/);
  const LEFT = '### Phase 1: a (done)\n\n### Phase 2: b (deferred 1)\n';
  assert.deepEqual(told({ phases: LEFT, items: item(1) }), []);
  assert.deepEqual(told({ phases: LEFT }), [], 'the items are not known');
  assert.match(told({ phases: LEFT, items: '' })[0], /^phase 2 of the plan left out for an item that deferred\.md does not have/);
  // A row and its item.
  const OPEN = [DONE, '| 2 | b | not verified | no phone here; item 1 |'];
  assert.deepEqual(told({ rows: OPEN, items: item(1, { kind: 'your check' }) }), []);
  assert.match(told({ rows: OPEN, items: item(2) })[0], /^row 2 names item 1, and deferred\.md has no item of that number/);
  const UNJUDGED = item(1, { kind: 'your check', judged: null });
  assert.match(told({ rows: OPEN, items: UNJUDGED })[0], /^item 1 is "your check", and no judge has confirmed it/, 'a row waits for it, whatever its Affects line says');
  assert.deepEqual(told({ rows: OPEN, items: UNJUDGED, isOwnerHere: true }), [], 'the owner is asked about that row, and presses');
  // An item that says the opposite of its row.
  assert.match(told({ items: item(1, { affects: 'asked 2' }) })[0], /^row 2 says "done and checked", and item 1 says that asked 2 waits for it: one of the two is wrong, and the branch is kept until they agree/);
  assert.deepEqual(told({ items: item(1, { affects: 'asked 2', kind: 'your check' }) }), []);
  assert.deepEqual(told({ items: item(1, { affects: 'asked 2', state: 'State: dropped — settled: yes' }) }), []);
  // An acceptance line among the asks says nothing of an ask that has its own row, and a second one is told by its own name.
  const LINE = '| A2 UI | c | done and checked | t |';
  assert.deepEqual(told({ rows: [...OPEN, LINE], items: item(1, { affects: 'asked 2' }) }), []);
  assert.deepEqual(told({ rows: [DONE, '| 2 | b | done and checked | t |', LINE, LINE] }), ['a second row "A2 UI": one row an ask, or A2a and A2b for its parts']);
});

test('check: no approval text freezes it', () => {
  const MB = 1_000_000;
  for (const text of [`1. ${'`a` with '.repeat(MB / 9)}`, `1. ${'`'.repeat(MB)}`, '1. `x` — approved\n'.repeat(MB / 19), `1. \`x\`${' —'.repeat(MB / 3)} approved`, `Needs: ${'phase '.repeat(MB / 6)}`, `## 1. a\nAffects: ${'phases 1,'.repeat(MB / 9)}`, Array.from({ length: MB / 20 }, (_, i) => `## ${i}. a\n\nAffects: `).join('\n'), '(git push --dry-run '.repeat(MB / 20), `"${'\\"'.repeat(MB / 2)}`, '"a '.repeat(MB / 3), `sh${' -sh'.repeat(MB / 4)}`, `${'then git push --x '.repeat(MB / 18)}"`, `rm -rf ${'./a// "b c" '.repeat(MB / 12)}`, `A=${'a$(b)'.repeat(30)}" x`, `A=${'$('.repeat(MB / 2)}`, `${'A=$(($(b)+1)) '.repeat(MB / 14)}x`, `A="${'b c '.repeat(MB / 5)}" ${'x '.repeat(MB / 10)}`, `${'A="b c" x '.repeat(MB / 10)}`]) {
    const since = performance.now();
    approvalsOf(planOf({ approvals: text }));
    problemsOf('plan', planOf({ approvals: text }), { isOwnerHere: true });
    parseItems(text);
    problemsOf('deferred', text);
    parsePlan(planOf({ phases: `### Phase 1: a\n${text}\n` }));
    takesOf(text);
    verdictOf(null, planOf({ approvals: '1. `x`: y — approved' }), shell(text));
    sendWhy(text);
    assert.ok(performance.now() - since < 2000, `${text.slice(0, 20)}: ${performance.now() - since} ms`);
  }
});

// ---- Where a landing stands (D11): what Plans tells of it, and what stays in its file ----

const MINE = '**Branch:** dforge/csv\n**From:** main at abc1234\n';
const landingPlan = ({ by = 'merge', top = '' } = {}) => parsePlan(planOf({ top: `${MINE}${by === null ? '' : `**Lands by:** ${by}\n`}${top}`, gates: GATES }));
const GREEN = ['| Unit tests | x | pass | |', '| The types | x | pass | |'];
const reportFor = (rows, gates = GREEN) => REPORT({ ...(rows ? { rows } : {}), gates });
const NOT_ASKED = [DONE, '| 2 | b | gap | item 1 |'];

test('D11: what a landing says comes from the plan and its report; what a landing left stands while the branch may land', () => {
  const now = (plan, report = reportFor(), before = null) => landingNow(landingPlan(plan), report, [], before);
  assert.equal(now({}), null, 'nothing to tell: it only has to land');
  assert.deepEqual(now({}, reportFor(NOT_ASKED)), { state: 'kept', why: 'ask 2 is not done' });
  assert.deepEqual(now({}, reportFor(undefined, ['| Unit tests | x | fail | |', '| The types | x | pass | |'])), { state: 'open', why: 'the gate "Unit tests" failed' });
  assert.deepEqual(now({ top: '**Landed:** 2026-12-22 def5678, from aaa1111\n' }), { state: 'landed', by: 'merge', into: 'main' });
  assert.deepEqual(now({ by: 'pull request', top: '**Pull request:** https://x/1\n' }), { state: 'pull request' });
  assert.deepEqual(now({ by: 'pull request', top: '**Pull request:** https://x/1\n**Landed:** 2026-12-22 def5678\n' }), { state: 'landed', by: 'pull request', into: 'main' });
  // The page that opens one, whose link a push prints, is no request that is open; nor are words without a link.
  for (const line of ['https://github.com/a/new/pull/new/dforge/csv', 'https://gitlab.com/a/b/-/merge_requests/new?merge_request%5Bsource_branch%5D=x', 'https://bitbucket.org/a/b/pull-requests/new?source=x', 'https://git.a.org/a/b/compare/main...dforge/csv', 'dforge/csv']) assert.deepEqual(now({ by: 'pull request', top: `**Pull request:** ${line}\n` }), { state: 'pull request', isUnopened: true }, line);
  for (const line of ['https://github.com/a/new/pull/7', '[#7](https://github.com/compare/new/pull/7)', 'https://gitlab.com/a/b/-/merge_requests/7']) assert.deepEqual(now({ by: 'pull request', top: `**Pull request:** ${line}\n` }), { state: 'pull request' }, line);
  assert.deepEqual(now({ by: 'keep' }), { state: 'left' });
  // Closed by the owner, or a plan with no landing line: nothing.
  assert.equal(now({ top: '**Closed:** 2026-12-22 — not wanted\n' }, null, { state: 'kept', why: 'x' }), null);
  assert.equal(now({ by: null }), null);
  assert.equal(now({ by: null }, reportFor(NOT_ASKED)), null);
  // One in a worktree keeps its own rows; one built on the owner's branch has nothing to land.
  assert.equal(now({ by: 'keep', top: '**Worktree:** .claude/worktrees/csv\n' }), null);
  assert.equal(landingNow(parsePlan(planOf({ top: '**Branch:** feat/x\n**Lands by:** merge\n', gates: GATES })), reportFor(NOT_ASKED), [], null), null);
  // What a landing left.
  const NOT = { state: 'not landed', why: 'main has a conflict in a.ts' };
  assert.deepEqual(now({}, reportFor(), NOT), NOT);
  assert.deepEqual(now({}, reportFor(NOT_ASKED), NOT), { state: 'kept', why: 'ask 2 is not done' }, 'the report says more');
  assert.equal(now({}, reportFor(), { state: 'kept', why: 'ask 2 is not done' }), null, 'the ask is done since');
  // An older copy without its report, or one that cannot be read, says nothing new.
  assert.deepEqual(now({}, null, NOT), NOT);
  assert.deepEqual(landingNow(parsePlan(planOf()), null, [], NOT), NOT, 'main\'s copy from before the branch was made, in the middle of a landing');
  assert.deepEqual(now({}, { error: 'x' }, { state: 'kept', why: 'y' }), { state: 'kept', why: 'y' });
});

test('D11: the buttons a landing has', () => {
  const offer = (plan, report, before = null) => {
    const own = landingPlan(plan);
    return landingOffer(own, report, landingNow(own, report, [], before), []);
  };
  assert.equal(offer({}, reportFor()), 'land');
  assert.equal(offer({ by: 'pull request' }, reportFor()), 'land');
  assert.equal(offer({}, reportFor(NOT_ASKED)), 'land');
  assert.equal(offer({}, reportFor(), { state: 'not landed', why: 'x' }), 'land');
  for (const state of ['landing', 'asked', 'moved', 'waiting']) assert.equal(offer({}, reportFor(), { state, why: 'x', by: 'merge', into: 'main' }), null, state);
  assert.equal(offer({}, reportFor(undefined, ['| Unit tests | x | fail | |', '| The types | x | pass | |'])), null, 'a gate failed');
  assert.equal(offer({ by: 'pull request', top: '**Pull request:** https://x/1\n' }, reportFor()), 'pull request');
  assert.equal(offer({ by: 'keep' }, reportFor()), null);
  assert.equal(offer({ by: null }, reportFor()), null);
  assert.equal(offer({}, null), null, 'no report yet');
  assert.equal(offer({ top: '**Landed:** 2026-12-22 def5678\n' }, reportFor()), null);
});

// ---- What is known against a landing before there is a report (plan 2026-12-22-2350-what-lands, D11a) ----

test('what a branch was made from, or will be, lets it land or not: only one from the default branch does (A3.210)', () => {
  const plan = (top, by = 'merge') => parsePlan(planOf({ top: `${top}${by === null ? '' : `**Lands by:** ${by}\n`}` }));
  const copy = (over = {}) => ({ defaultBranch: 'main', remote: 'https://x/y.git', ...over });
  const NONE = copy({ defaultBranch: null, remote: null });
  const why = (top, of = {}) => baseWhy(plan(top, of.by), of.copy === undefined ? copy() : of.copy, of.on ?? 'main');
  for (const [name, said, want] of [
    ['made from the default branch', why(MINE), null],
    ["made from another of the owner's", why(MINE.replace('main at', 'feat/base at')), 'its branch was made from feat/base, not from main'],
    ['no branch yet, on the default one', why(''), null],
    ["no branch yet, on another piece's: a build begins from the default one", why('', { on: 'dforge/other' }), null],
    ["no branch yet, on one of the owner's: it is built there", why('', { on: 'feat/x' }), 'it is built on feat/x, a branch of yours'],
    ["built on the owner's branch", why('**Branch:** feat/x\n', { on: 'feat/x' }), 'it is built on feat/x, a branch of yours'],
    ['built on the default branch itself', why('**Branch:** main\n'), null],
    ["a branch of dforge's that names no base", why('**Branch:** dforge/csv\n', { on: 'dforge/csv' }), 'its plan has no "From" line'],
    ['a default branch that is not known', why(MINE, { copy: copy({ defaultBranch: null }) }), 'the default branch is not known here'],
    ['no Git to ask', why(MINE, { copy: null }), 'the default branch is not known here'],
    ['with no remote the branch it was made from is the default one', why(MINE.replace('main at', 'trunk at'), { copy: NONE }), null],
    ['with no remote and no branch yet the one that is out', why('', { copy: NONE, on: 'trunk' }), null],
    ["a part's parent is never the default one, with no remote either: its work would land along", why(MINE.replace('main at', 'dforge/base at'), { copy: NONE, on: 'dforge/csv' }), 'its branch was made from dforge/base, the branch of another plan'],
    ['the same with a remote', why(MINE.replace('main at', 'dforge/base at')), 'its branch was made from dforge/base, not from main'],
    ['a pull request with a remote', why(MINE, { by: 'pull request' }), null],
    ['a pull request with none', why(MINE, { by: 'pull request', copy: NONE }), 'there is no remote to push its branch to'],
  ]) assert.equal(said, want, name);
  // Where nobody asks how it lands nothing was promised.
  const theirs = (top, on, of = copy()) => isOnOwners(plan(top, null), of, on);
  assert.deepEqual([theirs('', 'feat/x'), theirs('**Branch:** feat/x\n', 'main')], [true, true]);
  for (const [top, on, of] of [['', 'main'], ['', 'dforge/other'], ['', null], [MINE, 'feat/x'], ['**Branch:** dforge/csv\n', 'feat/x'], ['', 'trunk', NONE]]) assert.equal(theirs(top, on, of), false, `${top}${on}`);
});

test("the plan's own lines that never land it: none on how, or a merge beside a gate on CI, which the check tells the owner as the plan is written (A3.210)", () => {
  const CI = '- Unit tests: npm test\n- Mac: on CI, after the push\n';
  const of = (by, gates = GATES) => parsePlan(planOf({ top: `${MINE}${by === null ? '' : `**Lands by:** ${by}\n`}`, gates }));
  assert.equal(neverLands(of(null)), 'its plan has no "Lands by" line');
  assert.equal(neverLands(of('merge', CI)), 'the gate "Mac" runs on CI, and a merge waits for none');
  for (const plan of [of('merge'), of('pull request', CI), of('keep', CI)]) assert.equal(neverLands(plan), null, plan.landsBy);
  const told = (by, over = {}) => problemsOf('plan', planOf({ top: `**Panel:** one reviewer\n**Lands by:** ${by}\n`, gates: CI, ...over }), { isOwnerHere: true }).map(one => [one.isOwners, one.words]);
  assert.deepEqual(told('merge'), [[true, '"**Lands by:** merge" lands nothing: the gate "Mac" runs on CI, and a merge waits for none. Ask the owner for a pull request or keep']]);
  assert.deepEqual([told('pull request'), told('keep')], [[], []]);
  assert.deepEqual(problemsOf('plan', planOf({ top: '**Panel:** one reviewer\n**Lands by:** merge\n', gates: CI }), {}), [], 'in a run nobody can answer');
});

const DAY = 86_400_000;
const FILE = { root: '/repo', piece: 'csv', path: 'docs/dforge/work/csv/plan.md', title: 'CSV', landsBy: 'merge', approvals: [] };

test("D7, D11: a landing's file follows the plan as it is seen, its time that of the last change, and keeps the branch a landed plan has lost", () => {
  const kept = seenNow(FILE, landingPlan(), reportFor(NOT_ASKED), [], 1000);
  assert.deepEqual(kept, { ...FILE, title: 'Export CSV', branch: 'dforge/csv', worktree: null, landing: { state: 'kept', why: 'ask 2 is not done', at: 1000 } });
  assert.equal(seenNow(kept, landingPlan(), reportFor(NOT_ASKED), [], 2000), kept, 'the same is not written again');
  const dismissed = { ...kept, landing: { ...kept.landing, isDismissed: true } };
  assert.equal(seenNow(dismissed, landingPlan(), reportFor(NOT_ASKED), [], 2000), dismissed, 'a dismissed one stays so');
  const landed = seenNow(dismissed, parsePlan(planOf({ top: '**From:** main at abc1234\n**Lands by:** merge\n**Landed:** 2026-12-22 def5678\n', gates: GATES })), reportFor(), [], 3000);
  assert.deepEqual([landed.landing, landed.branch], [{ state: 'landed', by: 'merge', into: 'main', at: 3000 }, 'dforge/csv'], 'until something new is to be told');
  // The answers are never taken here (D7): a line changed in a run stays another line.
  assert.equal(seenNow(FILE, landingPlan({ by: 'pull request' }), reportFor(), [], 1).landsBy, 'merge');
  assert.equal(seenNow(kept, landingPlan(), reportFor(), [], 5).landing, null);
});

test('D11: a landing line that says keep where its owner answered another is no keep of theirs: told as not landed, with its buttons, until they press (A3.81)', () => {
  const OVER = { state: 'not landed', why: 'its landing line is not as you answered it' };
  const plan = landingPlan({ by: 'keep' });
  for (const landsBy of ['merge', 'pull request', null]) assert.deepEqual(seenNow({ ...FILE, landsBy }, plan, reportFor(), [], 1000).landing, { ...OVER, at: 1000 }, String(landsBy));
  const kept = seenNow(FILE, plan, reportFor(), [], 1000);
  assert.equal(seenNow(kept, plan, reportFor(), [], 2000), kept);
  assert.equal(isSpent(kept, 9 * DAY), false);
  assert.deepEqual(landingNow(plan, reportFor(), [], null, 'merge'), OVER, 'in the row of the plan itself');
  assert.equal(landingOffer(plan, reportFor(), OVER, []), 'land');
  assert.deepEqual(landingNow(landingPlan({ by: 'keep', top: '**Worktree:** .claude/worktrees/csv\n' }), reportFor(), [], null, 'merge'), OVER, 'one that a worktree built too');
  // What the report says comes first, and a keep of the owner's is one.
  assert.deepEqual(landingNow(plan, reportFor(NOT_ASKED), [], null, 'merge'), { state: 'kept', why: 'ask 2 is not done' });
  assert.deepEqual(seenNow({ ...FILE, landsBy: 'keep' }, plan, reportFor(), [], 1000).landing, { state: 'left', at: 1000 });
});

test('D7: the file as read: a landing that is none is left out, and the rest stays', () => {
  const whole = { ...FILE, branch: 'dforge/csv', worktree: null, landing: { state: 'landed', by: 'merge', into: 'main', at: 5, isDismissed: true } };
  assert.deepEqual(landingFrom(keptText(whole)), whole);
  assert.deepEqual(landingFrom(keptText(FILE)), FILE);
  for (const landing of [{ state: 'gone', at: 1 }, { state: 'kept', at: 1 }, { state: 'landed', by: 'merge', at: 1 }, { state: 'left' }, 'kept', 7]) assert.equal(landingFrom(JSON.stringify({ ...FILE, landing })).landing, null, JSON.stringify(landing));
  assert.deepEqual([landingFrom(JSON.stringify({ ...FILE, branch: 7, worktree: {} }))].map(one => [one.branch, one.worktree]), [[null, null]]);
  const theirs = [{ since: 'a1b2c3d', files: ['config/key.ts'] }, { since: null, files: ['docs/'] }];
  assert.deepEqual(landingFrom(keptText({ ...FILE, theirs })).theirs, theirs);
  for (const bad of [7, 'x', {}, [7], [{ since: 'a1b2c3d' }], [{ since: 'a1b2c3d', files: [7] }], [{ since: 7, files: ['a'] }]]) assert.equal('theirs' in landingFrom(JSON.stringify({ ...FILE, theirs: bad })), false, JSON.stringify(bad));
});

test("D11: other plans' rows: this checkout's, until a Dismiss, and a day for one that is over", () => {
  const at = (piece, landing, over = {}) => ({ ...FILE, piece, title: piece, landing: landing && { at: 0, ...landing }, ...over });
  const LANDED = { state: 'landed', by: 'merge', into: 'main' };
  const rows = (records, now = 1000, shown = null) => otherLandings(records, { root: '/repo', shown, now }).map(one => one.piece);
  const records = [at('a', LANDED), at('b', { state: 'left' }), at('c', { state: 'not landed', why: 'x' }), at('d', { state: 'kept', why: 'x' }), at('e', null), at('f', LANDED, { root: '/other' }), at('g', { ...LANDED, isDismissed: true }), at('h', { state: 'pull request' })];
  assert.deepEqual(rows(records), ['a', 'b', 'c', 'd', 'h']);
  assert.deepEqual(rows(records, 1000, 'd'), ['a', 'b', 'c', 'h'], 'the plan on show has its own rows');
  assert.deepEqual(rows(records, DAY), ['c', 'd', 'h']);
  assert.deepEqual(otherLandings([records[2]], { root: '/repo', shown: null, now: 1 }), [{ piece: 'c', title: 'c', landing: { state: 'not landed', why: 'x' } }]);
  assert.deepEqual(records.filter(one => isSpent(one, 1000)).map(one => one.piece), ['g']);
  assert.deepEqual(records.filter(one => isSpent(one, DAY)).map(one => one.piece), ['a', 'b', 'f', 'g']);
  assert.equal(isSpent(at('c', { state: 'kept', why: 'x', isDismissed: true }), 9 * DAY), false, 'its uses still count');
});

// ---- The cockpit lands it by itself (D7-D9, D12) ----

test('the step of a landing that its owner stopped is known in a line of any shell; what asks, or puts back, is none', () => {
  for (const line of ['git merge dforge/x', 'git merge --ff-only dforge/x', 'git -C "D:/a b" merge x', 'cd x && git merge --no-edit x', 'git push -u origin x', 'git pull', 'gh pr create --fill', 'gh pr merge 7', 'git -c user.name=x merge y', 'git status; git merge x']) assert.equal(isLandingStep(line), true, line);
  for (const line of ['git merge --abort', 'git merge-base --is-ancestor a b', 'git log --merges', 'git status', 'git switch main', 'git branch -d x', 'gh pr view 7', 'git diff HEAD...x --name-only', 'npm run push', 'git log --grep merge', undefined, '']) assert.equal(isLandingStep(line), false, String(line));
});

test("D12: a landing's end is the last line of its message, one of four, and nothing else counts", () => {
  const end = text => endOfLanding(text);
  assert.deepEqual(end('Merged into main.\n\nLanded: 1a2b3c4'), { said: 'landed', what: '1a2b3c4' });
  assert.deepEqual(end('Pull request: https://github.com/acme/orders/pull/7\n'), { said: 'pull request', what: 'https://github.com/acme/orders/pull/7' });
  assert.deepEqual(end('main was merged in.\n`Brought up to date: 1a2b3c4`'), { said: 'moved', what: '1a2b3c4' });
  assert.deepEqual(end('**Not landed:** main has a conflict in src/export.ts.'), { said: 'not landed', what: 'main has a conflict in src/export.ts' });
  assert.deepEqual(end('- Not landed: src/a.ts has an uncommitted change in the way\r\n\r\n'), { said: 'not landed', what: 'src/a.ts has an uncommitted change in the way' });
  assert.equal(end(`Not landed: ${'x'.repeat(5000)}`).what.length, 200, 'a row says a few words');
  for (const text of ['', undefined, 'Landed: 1a2b3c4\nShall I remove the worktree?', 'It has landed.', 'Not landed:', 'I have not Landed: x']) assert.equal(end(text), null, String(text));
});

test("D7: nothing lands by itself once an answer differs from the owner's: the landing line, or a line of the Approvals changed, added or taken out", () => {
  const plan = (approvals = LINES, by = 'merge') => planOf({ approvals, top: `**Lands by:** ${by}\n` });
  const record = answersTaken(null, plan(), { root: '/repo', piece: 'csv', path: 'p', title: 't' });
  assert.equal(answersChanged(record, plan()), null);
  assert.equal(answersChanged(withUse(record, 0), plan()), null, 'a use is no change');
  assert.equal(answersChanged(record, plan(LINES, 'pull request')), 'its landing line is not as you answered it');
  assert.match(answersChanged(record, plan(LINES.replace('— rejected', '— approved'))), /^line \d of its Approvals is not as you answered it$/);
  assert.match(answersChanged(record, plan(`${LINES}\n9. \`rm -rf dist\`: the build — approved\n`)), /^line 9 of its Approvals is not as you answered it$/);
  assert.match(answersChanged(record, plan('')), /^line \d of its Approvals is not as you answered it$/);
  assert.equal(answersChanged(null, plan()), 'your answer on how it lands is not kept here');
});

test('the asks stand as the owner approved them: what a run changes of them keeps the branch, what their own session changes is taken (C3.59, D3.14)', () => {
  const plan = (asks, { title = 'Export CSV', by = 'merge' } = {}) => `# ${title}\n\n**Asked:** ${asks}\n**Approved:** 2026-12-22\n**Lands by:** ${by}\n\n## Phases\n\n### Phase 1: a (done)\n`;
  const ASKED = '1. Export the orders. 2. Stream over 1M rows.';
  const record = answersTaken(null, plan(ASKED), FACTS);
  const OTHER = 'its asks are not as you approved them';
  assert.equal(answersChanged(record, plan(ASKED)), null);
  assert.equal(answersChanged(record, plan('\n1. Export the\n   orders.\n2.  Stream over 1M rows.\n')), null, 'the same words on other lines');
  assert.equal(answersChanged(landingFrom(keptText(record)), plan(ASKED)), null, 'as read back');
  for (const asks of ['1. Export the orders. 2. Stream over 100 rows.', '1. Export the orders.', `${ASKED} 3. A button.`]) assert.equal(answersChanged(record, plan(asks)), OTHER, asks);
  assert.equal(answersChanged(record, plan('1. Export the orders.', { by: 'keep' })), 'its landing line is not as you answered it', 'one reason at a time');
  // The owner's own session changes them; one that leaves them alone takes nothing that a run has changed.
  const wider = plan(`${ASKED} 3. A button.`);
  assert.equal(answersChanged(answersTaken(record, wider, FACTS, plan(ASKED)), wider), null);
  const altered = plan('1. Export the orders.');
  const later = plan('1. Export the orders.', { title: 'The export' });
  assert.equal(answersChanged(answersTaken(record, later, FACTS, altered), later), OTHER);
  assert.equal(answersChanged(answersTaken(record, altered, FACTS), altered), OTHER, 'with no text from before nothing is known to be theirs');
  // Under a heading of their own too, whatever stands in the plan below.
  const headed = asks => `# T\n\n**Approved:** 2026-12-22\n**Lands by:** merge\n\n## Asked\n\n${asks}\n\n## Design decisions\n\n- D1: x\n`;
  const own = answersTaken(null, headed('1. a\n2. b'), FACTS);
  assert.deepEqual([answersChanged(own, headed('1. a\n2. b').replace('D1: x', 'D1: y')), answersChanged(own, headed('1. a'))], [null, OTHER]);
});

test('a file from before the asks were kept is not held against the plan, and takes them at the next write in the owner\'s session (C3.59)', () => {
  const plan = (asks, top = '') => `# T\n\n**Asked:** ${asks}\n**Approved:** 2026-12-22\n**Lands by:** merge\n${top}\n## Phases\n\n### Phase 1: a (done)\n`;
  const { asks: _, ...older } = answersTaken(null, plan('1. a 2. b'), FACTS);
  assert.equal(answersChanged(older, plan('1. a')), null);
  assert.deepEqual(answersTaken(older, plan('1. a'), FACTS), older, 'with no text from before nothing is taken');
  const now = answersTaken(older, plan('1. a 2. b', '**Panel:** x\n'), FACTS, plan('1. a 2. b'));
  assert.deepEqual([now.asks, answersChanged(now, plan('1. a'))], ['1. a 2. b', 'its asks are not as you approved them']);
  assert.equal(answersChanged(landingFrom(JSON.stringify({ ...older, asks: 7 })), plan('1. a')), null, 'what is no text is none');
});

test('D8: a landing whose session has not stamped it for ten minutes did not end; one that is over needs no stamp', () => {
  const under = { ...FILE, landing: { state: 'landing', by: 'merge', into: 'main', at: 0 } };
  const LOST = { state: 'not landed', why: 'its session ended in the middle of it' };
  assert.deepEqual(toldIn(under, 600_000), { state: 'landing', by: 'merge', into: 'main' });
  assert.deepEqual(toldIn(under, 600_001), LOST);
  assert.deepEqual(toldIn(stamped(under, { state: 'landing', by: 'merge', into: 'main' }, 600_001), 600_002), { state: 'landing', by: 'merge', into: 'main' });
  assert.deepEqual(toldIn({ ...FILE, landing: { state: 'waiting', why: 'x', at: 0 } }, 9 * DAY), LOST);
  assert.deepEqual(toldIn({ ...FILE, landing: { state: 'not landed', why: 'x', at: 0 } }, 9 * DAY), { state: 'not landed', why: 'x' });
  assert.equal(toldIn(null, 1), null);
  // The next reading writes it, and offers the buttons again; other plans' rows say it without the plan on the disk.
  const seen = seenNow(under, landingPlan(), reportFor(), [], 700_000);
  assert.deepEqual(seen.landing, { ...LOST, at: 700_000 });
  assert.deepEqual(otherLandings([under], { root: '/repo', shown: null, now: 700_000 })[0].landing, LOST);
  // The landing's own state, seen by any pane meanwhile, stands.
  assert.deepEqual(seenNow(under, landingPlan(), reportFor(), [], 1000).landing, under.landing);
});

const PLAN_AT = 'docs/dforge/work/2026-12-22-0930-csv/plan.md';
const heard = (view, path = PLAN_AT) => landingWords('Export CSV', view, path);

test('what the owner hears where no pull request could be opened: the branch is pushed, and the request is theirs to open (E3.138)', () => {
  assert.equal(heard({ state: 'pull request', isUnopened: true }), '"Export CSV": its branch is pushed, and its pull request is yours to open. Press "It is merged" in the cockpit once it is.');
  // The row changes once the link is there.
  const record = withLanding({ landing: null }, { state: 'pull request', isUnopened: true }, 1);
  assert.deepEqual(withLanding(record, { state: 'pull request' }, 2).landing, { state: 'pull request', at: 2 });
});

test('D8, D12: what the owner hears of a landing that ended: a merge is here alone, a pull request has checks to watch (E3.171, E3.138, E3.139)', () => {
  assert.equal(heard({ state: 'landed', by: 'merge', into: 'main' }), '"Export CSV" is merged into main on this machine; nothing is pushed.');
  assert.equal(heard({ state: 'landed', by: 'pull request', into: 'main' }), '"Export CSV": its pull request is merged into main.', 'another session has pulled it');
  assert.equal(heard({ state: 'pull request' }), '"Export CSV": its pull request is open and its checks run now; /steward, typed in a session on its branch, watches them. Press "It is merged" in the cockpit once it is.');
});

test('a branch that was not landed says how it goes on: by a prompt to copy where a session can mend it, else by the press (E3.165, E3.200)', () => {
  const PROMPT = why => `Continue ${PLAN_AT}: ${why}`;
  const PRESS = 'To land it press Merge or Pull request in the cockpit.';
  const conflict = { state: 'not landed', why: 'main has a conflict in a.ts', isMendable: true };
  assert.equal(heard(conflict), `"Export CSV" is not landed: main has a conflict in a.ts. Its branch is kept. To go on, say: ${PROMPT('main has a conflict in a.ts')}`);
  for (const state of ['kept', 'open']) assert.equal(goOnPrompt({ state, why: 'the gate "Lint" failed' }, PLAN_AT), PROMPT('the gate "Lint" failed'), state);
  assert.equal(heard({ state: 'not landed', why: 'the main checkout is on fix/tax, not main' }), `"Export CSV" is not landed: the main checkout is on fix/tax, not main. Its branch is kept. ${PRESS}`);
  // What says "you" is no prompt: the session would take it for itself.
  assert.equal(goOnPrompt({ state: 'not landed', why: 'you stopped it' }, PLAN_AT), null);
  for (const view of [null, { state: 'landed', by: 'merge', into: 'main' }, { state: 'left' }, { state: 'pull request' }, { state: 'waiting', why: 'x' }, { state: 'landing', by: 'merge', into: 'main' }]) assert.equal(goOnPrompt(view, PLAN_AT), null, JSON.stringify(view));
  // The word that a session can mend it is read back from the file.
  assert.deepEqual(toldIn(landingFrom(keptText({ ...FILE, landing: { ...conflict, at: 0 } })), 1), conflict);
});

// ---- the Deferred list: the items of every plan, picked and planned (D14) ----

const WORK = 'docs/dforge/work';
const REPORTED = parseReport('# V\n\n## Asked items\n\n| # | Asked | Result | Evidence |\n|---|---|---|---|\n| 1 | a | done and checked | x |\n| 2 | b | gap | item 1 |\n\n## Gates\n\nNone.\n');
const placed = (piece, { top = '', items = '', report = REPORTED, title = piece } = {}) => ({
  path: `${WORK}/${piece}/plan.md`,
  plan: parsePlan(planOf({ top }).replace('# Export CSV', `# ${title}`)),
  items: items === '' ? null : parseItems(items),
  report,
});
const ON = (piece, more = '') => `**Branch:** dforge/${piece}\n**From:** main at a1b2c3d\n${more}`;
const LANDED = '**Landed:** 2026-12-22 def5678\n';
const namesOf = groups => groups.map(one => `${one.piece} ${one.items.map(row => row.n).join(',')}${one.isKept ? ` on ${one.branch} in ${one.folder}` : ''}`);
const groupsOf = (main, places = [], old = '') => deferredGroups(plansOnce(main, places), places, parseItems(old));

test('the list: the open items of every plan by plan, a kept branch told by git, the old list last', () => {
  const main = [placed('b-import', { top: ON('b-import'), items: item(1) + item(2, { state: 'State: dropped — no' }) }), placed('a-export', { top: LANDED, items: item(1) + item(3) }), placed('c-none')];
  const places = [{ branch: 'dforge/b-import', folder: null, found: [] }];
  assert.deepEqual(namesOf(groupsOf(main, places, item(2))), ['a-export 1,3', 'b-import 1 on dforge/b-import in null', 'deferred.md 2']);
  assert.deepEqual(namesOf(groupsOf(main)), ['a-export 1,3', 'b-import 1'], 'a branch that git no longer lists has landed');
  const [export_, import_, old] = groupsOf(main, places, item(2));
  assert.deepEqual([export_.title, export_.list, old.title, old.list], ['a-export', `${WORK}/a-export/deferred.md`, 'docs/dforge/deferred.md', 'docs/dforge/deferred.md']);
  assert.deepEqual(import_.items[0], { n: 1, what: 'item 1', kind: 'approval' });
  assert.deepEqual(deferredCount([export_, import_, old], 'a-export'), { own: 2, items: 4, plans: 3 });
  assert.equal(deferredCount([export_], null).own, 0);
});

test('the list: a branch counts for the piece of its name and for a plan that names it, never for an old copy of another', () => {
  const main = [placed('x', { top: ON('x') }), placed('z', { top: LANDED, items: item(1) })];
  const found = [placed('x', { top: ON('x'), items: item(1) }), placed('small', { top: ON('x'), items: item(1) }), placed('z', { items: item(1) + item(2) }), placed('y', { top: ON('y'), items: item(4) })];
  const places = [{ branch: 'dforge/x', folder: '/repo/.claude/worktrees/x', found }];
  assert.deepEqual(namesOf(groupsOf(main, places)), ['small 1 on dforge/x in /repo/.claude/worktrees/x', 'x 1 on dforge/x in /repo/.claude/worktrees/x', 'z 1']);
  // What the main checkout says is over is as it stands there, whatever a worktree still holds.
  const landed = [placed('x', { top: LANDED, items: item(1) + item(2) })];
  assert.deepEqual(namesOf(groupsOf(landed, places)), ['small 1 on dforge/x in /repo/.claude/worktrees/x', 'x 1,2']);
});

test('the list: an item is off it once an approved plan takes it, and on it again when that plan is given up', () => {
  const first = placed('a', { top: LANDED, items: item(1) + item(2) });
  const taker = (more, over = {}) => placed('b', { top: `**Takes:** a 1 · docs/dforge/deferred.md 1\n${more}`, report: null, ...over });
  const names = plan => namesOf(groupsOf([first, plan], [], item(1) + item(2)));
  assert.deepEqual(names(taker('')), ['a 2', 'deferred.md 2']);
  assert.deepEqual(names(taker('**Closed:** 2026-12-22 — given up\n')), ['a 1,2', 'deferred.md 1,2']);
  assert.deepEqual(names(taker(LANDED, { report: REPORTED })), ['a 2', 'deferred.md 2']);
  const draft = taker('');
  draft.plan.approved = null;
  assert.deepEqual(names(draft), ['a 1,2', 'deferred.md 1,2']);
  // The small plan on a kept branch takes that branch's item.
  const kept = [{ branch: 'dforge/k', folder: null, found: [placed('k', { top: ON('k'), items: item(1) }), placed('small', { top: `**Takes:** k 1\n${ON('k')}`, report: null })] }];
  assert.deepEqual(namesOf(groupsOf([], kept)), []);
});

test('the list: the items of a plan that is not finished are none of its branch, and their file is named from the main checkout (plan 2026-12-22-2352-removing-pressing-showing, D3a, C3.81)', () => {
  const going = (top = ON('x')) => placed('x', { top, report: null, items: item(1, { kind: 'later' }) + item(2) });
  const draft = going('');
  draft.plan.approved = null;
  const [there] = groupsOf([draft]);
  assert.deepEqual(there.items.map(one => [one.n, one.kind]), [[1, 'later'], [2, 'approval']]);
  const file = `${WORK}/x/deferred.md`;
  const place = { branch: 'dforge/x', folder: null, found: [] };
  for (const [groups, list] of [
    [groupsOf([draft]), file],
    [groupsOf([going()], [{ ...place, folder: '/repo' }]), file],
    [groupsOf([going()], [{ ...place, folder: '/repo/.claude/worktrees/x', found: [going()] }]), `/repo/.claude/worktrees/x/${file}`],
    [groupsOf([], [{ ...place, found: [going()] }]), `${file} on the branch dforge/x`],
  ]) assert.deepEqual(groups.map(one => [one.list, one.isBuilt, one.isKept, one.branch, one.folder]), [[list, false, false, null, null]], list);
  const groups = groupsOf([placed('a', { top: LANDED, items: item(1) }), going()], [place]);
  assert.deepEqual(pickOne(groups, ['a 1'], 'x 1'), { picks: ['a 1', 'x 1'], hasLetGo: false }, 'planned with those that have landed');
});

test('the list: every number there is, for the check of a Takes line, whatever became of the item', () => {
  const plans = [placed('a', { items: item(1) + item(4, { state: 'State: dropped — no' }) }), placed('b')];
  assert.deepEqual([...itemNumbers(plans, parseItems(item(2)))], [['a', [1, 4]], ['deferred.md', [2]]]);
});

test('the picks: those of plans that have landed go together, those of a kept branch by themselves (UX-3)', () => {
  const places = [{ branch: 'dforge/k', folder: null, found: [placed('k', { top: ON('k'), items: item(1) + item(2) }), placed('small', { top: ON('k'), items: item(1) })] }, { branch: 'dforge/m', folder: null, found: [placed('m', { top: ON('m'), items: item(1) })] }];
  const groups = groupsOf([placed('a', { top: LANDED, items: item(1) }), placed('b', { top: LANDED, items: item(1) })], places);
  const press = (...keys) => keys.reduce((now, key) => pickOne(groups, now.picks, key), { picks: [], hasLetGo: false });
  assert.deepEqual(press('a 1', 'b 1'), { picks: ['a 1', 'b 1'], hasLetGo: false });
  assert.deepEqual(press('a 1', 'b 1', 'a 1'), { picks: ['b 1'], hasLetGo: false });
  assert.deepEqual(press('a 1', 'b 1', 'k 1'), { picks: ['k 1'], hasLetGo: true });
  assert.deepEqual(press('k 1', 'k 2', 'small 1'), { picks: ['k 1', 'k 2', 'small 1'], hasLetGo: false });
  assert.deepEqual(press('k 1', 'm 1'), { picks: ['m 1'], hasLetGo: true });
  assert.deepEqual(press('k 1', 'a 1'), { picks: ['a 1'], hasLetGo: true });
  assert.deepEqual(namesOf(pickedGroups(groups, ['b 1', 'a 1', 'gone 3'])), ['a 1', 'b 1'], 'one that is open no more is no pick');
});

test('Plan them: one prompt that names the items as a Takes line does, where they stand, and the kept branch the plan is built on', () => {
  const [a, old] = groupsOf([placed('2026-12-22-0930-export', { top: LANDED, items: item(1) + item(3) })], [], item(2));
  const said = planItemsPrompt([a, old]);
  assert.equal(said, `Plan these deferred items as one small plan with dforge:planning, as dforge:handoff's deferred.md says under "Planning the items": 2026-12-22-0930-export 1, 3 · docs/dforge/deferred.md 2.\nThey stand in ${WORK}/2026-12-22-0930-export/deferred.md and docs/dforge/deferred.md.`);
  const taken = takesOf(/items": (.+)\.\n/.exec(said)[1]);
  assert.deepEqual(taken, { takes: [{ piece: '2026-12-22-0930-export', items: [1, 3] }, { piece: 'deferred.md', items: [2] }], unread: [] });
  const [k] = groupsOf([], [{ branch: 'dforge/k', folder: null, found: [placed('k', { top: ON('k'), items: item(1) })] }]);
  assert.match(planItemsPrompt([k]), /\nTheir branch dforge\/k was kept, and this checkout stands on it: the plan is written and built here\.\n/);
  assert.match(planItemsPrompt([k], true), /\nTheir branch dforge\/k was kept: the plan is written and built on it\. This checkout stands on another, so go there first with `git switch dforge\/k`, forcing nothing; where Git refuses, change nothing and say why\.\n/);
});

test("git's branches that have not landed: each with its last commit and the folder it is out in", () => {
  assert.deepEqual(unlandedFrom('dforge/a\tb0b1b2\t\r\ndforge/b c\tc0c1\tD:\\repo\\.claude\\worktrees\\b\n'), [
    { branch: 'dforge/a', tip: 'b0b1b2', folder: null },
    { branch: 'dforge/b c', tip: 'c0c1', folder: 'D:/repo/.claude/worktrees/b' },
  ]);
  assert.deepEqual(unlandedFrom(''), []);
});
