import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAN, PLAN_FILE, dflow, git, makeProject, read, write } from './helpers.mjs';

test('doctor passes on a clean project', t => {
  const root = makeProject(t);
  const result = dflow(root, ['doctor']);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /dflow doctor: ok/);
});

test('doctor names an over-budget doc, a dead path, a bad board row and a plan that does not lint', t => {
  const root = makeProject(t, { config: { budgets: { 'project.md': 5 } } });
  write(root, 'src/real.mjs', '1\n');
  write(root, 'docs/dflow/project.md', ['# p', 'The parser is `src/real.mjs`, the meter `src/gone.mjs:12`.', 'States are `open/closed` and `n/a`; run `npm test`.', '```', '`src/in-a-fence.mjs`', '```', 'x'].join('\n'));
  write(root, 'docs/dflow/decisions.md', '# d\nThe old meter was `src/deleted-long-ago.mjs`.\n');
  write(root, 'docs/dflow/board.md', `${read(root, 'docs/dflow/board.md')}| 2 | Other | - | Passes | waiting | - |\n`);
  write(root, PLAN_FILE, read(root, PLAN_FILE).replace('**Goal:** Show the remaining rate limit.', '**Goal:** …'));
  const result = dflow(root, ['doctor']);
  assert.equal(result.status, 1);
  assert.deepEqual(result.stdout.trim().split('\n'), [
    'dflow doctor: 4 problem(s)',
    '- project.md: 7 lines, over its budget of 5; prune it',
    '- project.md:2: `src/gone.mjs:12` does not exist',
    '- board row 2: state "waiting" is not one of open, planned, doing, verify, done, deferred, n/a',
    `- ${PLAN_FILE}: Goal is empty`,
  ]);
});

// Row 2 shipped carried; row 3's review named it; row 4 shipped carried and
// nothing has named it yet. Row 5 keeps the programme open unless `finished`.
function notesProject(t, notes, { finished = false } = {}) {
  const plan = row => `docs/dflow/plans/2026-11-0${row}-row${row}.md`;
  const shipped = (row, header) => PLAN.replace('**Board:** 1', `**Board:** ${row}`).replace('# Rate-limit meter', `# Row ${row}`)
    .replace('**Risk:** none', `**Risk:** none\n**Approved:** 2026-11-01\n**Shipped:** 2026-11-01\n**Range:** base 0000000; x.txt${header}`);
  const board = `# board\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Meter | - | It works | open | - |\n${[2, 3, 4].map(row => `| ${row} | [M1] Row ${row} | ${plan(row)} | It works | done | ${notes[row]} |`).join('\n')}\n${finished ? '' : '| 5 | [M2] Later | - | It works | open | - |\n'}`;
  return makeProject(t, {
    board,
    onMain: main => {
      write(main, plan(2), shipped(2, '\n**Carried:** yes'));
      write(main, plan(3), shipped(3, '\n**Reviewed:** #2'));
      write(main, plan(4), shipped(4, '\n**Carried:** yes'));
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'feat: rows 2 to 4');
    },
  });
}

test('doctor reports a board Note that disagrees with its plan\'s header', t => {
  const consistent = notesProject(t, { 2: 'reviewed by #3', 3: 'shipped 2026-11-01; reviewed #2', 4: 'unreviewed 0000004' });
  assert.match(dflow(consistent, ['doctor']).stdout, /dflow doctor: ok/);

  const edited = notesProject(t, { 2: 'unreviewed 0000002', 3: 'shipped 2026-11-01; reviewed #2', 4: 'shipped 2026-11-01' });
  const result = dflow(edited, ['doctor']);
  assert.equal(result.status, 1);
  const lines = result.stdout.trim().split('\n');
  assert.equal(lines[0], 'dflow doctor: 2 problem(s)');
  assert.match(lines[1], /^- board row 2: its Note says unreviewed, but a \*\*Reviewed:\*\* or \*\*Final:\*\* line names it/);
  assert.match(lines[2], /^- board row 4: .*shipped carried.*Note does not say unreviewed/);
  // A plan branch writes only its own row, so ship does not hold another
  // row's Note against it.
  assert.doesNotMatch(dflow(edited, ['ship', '--check']).stdout, /board row/);
});

test('doctor reports a programme whose rows are all done with no final', t => {
  // Rows 2 to 4 are done and none of their plans ran the final: the last two
  // shipped side by side, each seeing the other open.
  const ended = notesProject(t, { 2: 'reviewed by #3', 3: 'shipped 2026-11-01; reviewed #2', 4: 'unreviewed 0000004' }, { finished: true });
  const result = dflow(ended, ['doctor']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /the programme of rows #2 #3 #4 is done, but no \*\*Final:\*\* names it/);
});
