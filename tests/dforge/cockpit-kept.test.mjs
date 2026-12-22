// Where the cockpit keeps what it keeps (plan 2026-12-22-2340-where-data-lives):
// the names of its files and what stands in them.
import assert from 'node:assert/strict';
import test from 'node:test';

import { asideWords, brokenName, checkoutName, keptText, parseKept, runsFromFile, runsToFile } from '../../plugins/dforge/hooks/cockpit/kept.mjs';
import { asideKey, asideRuns, runKey, setAside, takeBack } from '../../plugins/dforge/hooks/cockpit/run.mjs';

test('parseKept: an object, and null for whatever a cut or another program can leave', () => {
  assert.deepEqual(parseKept('{"budget":35}'), { budget: 35 });
  assert.deepEqual(parseKept(keptText({ run: null, aside: {} })), { run: null, aside: {} });
  assert.deepEqual(parseKept('\uFEFF{"budget":35}'), { budget: 35 }, 'some editors write a mark ahead of the text');
  for (const broken of ['', '\0'.repeat(200), '{"budget":3', '{"budget":35,}', '[]', '7', 'null', '"x"']) assert.equal(parseKept(broken), null, JSON.stringify(broken.slice(0, 20)));
});

test('checkoutName: main for the main checkout, however it is spelled', () => {
  assert.equal(checkoutName('/home/dev/shop', '/home/dev/shop'), 'main');
  assert.equal(checkoutName('D:/Work/Shop', 'd:\\work\\shop\\'), 'main');
  assert.notEqual(checkoutName('/home/dev/shop', '/home/dev/Shop'), 'main', 'a disk may tell the two apart');
});

test('checkoutName: a worktree goes by its folder and its place under the main checkout', () => {
  const name = checkoutName('/home/dev/shop', '/home/dev/shop/.claude/worktrees/csv');
  assert.match(name, /^csv-[0-9a-f]{8}$/);
  assert.equal(checkoutName('/srv/shop', '/srv/shop/.claude/worktrees/csv'), name, 'a project that moved finds what it left');
  assert.notEqual(checkoutName('/home/dev/shop', '/home/dev/shop/other/csv'), name, 'two folders of one name are two');
  assert.match(checkoutName('/home/dev/shop', '/home/dev/shop/.claude/worktrees/main'), /^main-[0-9a-f]{8}$/, 'one that is called main is not the main checkout');
  const onWindows = checkoutName('D:/Work/Shop', 'D:/Work/Shop/.claude/worktrees/CSV');
  assert.equal(checkoutName('d:\\work\\shop', 'd:\\work\\shop\\.claude\\worktrees\\csv'), onWindows, 'one file, however Windows spells it');
});

test('checkoutName: a worktree outside the main checkout goes by its whole path', () => {
  const name = checkoutName('/home/dev/shop', '/home/dev/shop-csv');
  assert.match(name, /^shop-csv-[0-9a-f]{8}$/, 'a folder that only begins like the main one is not in it');
  assert.equal(checkoutName('/srv/shop', '/home/dev/shop-csv'), name);
  assert.notEqual(checkoutName('/home/dev/shop', '/srv/shop-csv'), name);
});

const RUN = { plan: 'docs/dforge/work/a/plan.md', owner: 's1', stampedAt: 1000, state: 'running', planned: 3, cap: 6, sessions: [{ id: 's1' }], phasesDone: 0, head: 'aaa', ownerFiles: [], retries: 0, nudged: false };
const OTHER = { ...RUN, plan: 'docs/dforge/work/b/plan.md', state: 'stopped', kind: 'owner' };

test('runsFromFile, runsToFile: a checkout\'s file is the map that the rules of the runs work on, and back', () => {
  const root = '/repo';
  const file = { run: RUN, aside: { [OTHER.plan]: OTHER } };
  const runs = runsFromFile(file, root);
  assert.deepEqual(runs, { [root]: RUN, [asideKey(root, OTHER.plan)]: OTHER });
  assert.equal(runKey(runs, root, 1000), root);
  assert.deepEqual(runsToFile(runs, root), file);
  // Set aside and taken back by those rules, the file follows.
  const swapped = runsToFile(setAside({ [root]: RUN }, root, OTHER), root);
  assert.deepEqual(swapped, { run: OTHER, aside: { [RUN.plan]: RUN } });
  assert.deepEqual(runsToFile(takeBack(runsFromFile({ run: null, aside: swapped.aside }, root), root, RUN.plan), root), { run: RUN, aside: {} });
});

test('runsFromFile: no run, and a file that holds something else, are no runs', () => {
  assert.deepEqual(runsFromFile({ run: null, aside: {} }, '/repo'), {});
  assert.deepEqual(runsToFile({}, '/repo'), { run: null, aside: {} });
  assert.deepEqual(runsFromFile({}, '/repo'), {});
  assert.deepEqual(asideRuns(runsFromFile({ run: 7, aside: ['x'] }, '/repo'), '/repo'), {});
});

test('brokenName: beside the file, by the time and the session, so that no two sessions take one name', () => {
  const at = new Date(2026, 11, 3, 9, 5, 7).getTime();
  assert.equal(brokenName('/home/dev/.darkraise/dforge/settings.json', at, '1a2b3c4d-5e6f-7a8b'), '/home/dev/.darkraise/dforge/settings.json.broken-20261203-090507-1a2b3c4d');
  assert.notEqual(brokenName('/a.json', at, 's1'), brokenName('/a.json', at, 's2'));
});

test('asideWords: names the file and where what stood in it is', () => {
  const words = asideWords('/home/dev/.darkraise/dforge/settings.json', '/home/dev/.darkraise/dforge/settings.json.broken-20261203-090507-1a2b3c4d');
  assert.equal(words, '/home/dev/.darkraise/dforge/settings.json could not be read and was written anew. What stood in it is kept as /home/dev/.darkraise/dforge/settings.json.broken-20261203-090507-1a2b3c4d.');
});
