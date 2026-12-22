// Where the cockpit keeps what it keeps (plan 2026-12-22-2340-where-data-lives):
// the names of its files, what stands in them, and what an old store gives to them.
import assert from 'node:assert/strict';
import test from 'node:test';

import { asideWords, brokenName, checkoutName, cockpitFile, cockpitFrom, keptText, olderCockpit, parseKept, runsFromFile, runsToFile, withOlderCockpit } from '../../plugins/dforge/hooks/cockpit/kept.mjs';
import { asideKey, asideRuns, runKey, setAside, takeBack } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { OPTION_KEYS, differWords, givenOptions, optionsFrom, unreadWords, withGiven } from '../../plugins/dforge/hooks/cockpit/settings.mjs';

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

// ---- What stands with a project: the picked plans, the sizes of built phases, the last good fetch (D3) ----

const sized = (plan, ...tokens) => ({ plan, phases: Object.fromEntries(tokens.map((one, k) => [k + 1, { tokens: one, done: true }])) });

test('cockpitFile: under the main checkout, in the folder that Git does not see', () => {
  assert.equal(cockpitFile('/home/dev/shop'), '/home/dev/shop/.dforge/cockpit.json');
});

test('cockpitFrom: each value checked, and nothing for a file that holds something else', () => {
  const value = { picked: { main: 'a.md', 'csv-1a2b3c4d': 'b.md' }, sizes: [sized('a.md', 40_000)], fetchedAt: 1000 };
  assert.deepEqual(cockpitFrom(value), value);
  const none = { picked: {}, sizes: [], fetchedAt: null };
  assert.deepEqual(cockpitFrom({}), none);
  assert.deepEqual(cockpitFrom({ picked: ['a.md'], sizes: { 'a.md': 1 }, fetchedAt: '2026-12-22' }), none);
  assert.deepEqual(cockpitFrom({ picked: { main: 7, other: 'b.md' }, sizes: [7, sized('a.md', 5)] }), { ...none, picked: { other: 'b.md' }, sizes: [sized('a.md', 5)] });
});

const HERE = { main: 'D:/Work/Shop', at: 'D:/Work/Shop', name: 'main' };
const STORE = {
  plans: { 'd:/work/shop': 'a.md', 'D:/Work/Shop/.claude/worktrees/csv': 'b.md', 'D:/Work/Shop-2': 'c.md' },
  sizes: { 'D:/Work/Shop': [sized('a.md', 40_000)], 'd:/work/shop/.claude/worktrees/gone': [sized('b.md', 90_000)], 'D:/Work/Shop-2': [sized('c.md', 1)] },
  fetched: { 'D:/Work/Shop/.git': 5000, 'D:/Work/Shop-2/.git': 9000 },
};

test('olderCockpit: what an old store holds of a project: this checkout\'s pick, and the sizes of every one at or under the main checkout, standing or not', () => {
  const { value, keys } = olderCockpit(STORE, HERE);
  assert.deepEqual(value, { picked: { main: 'a.md' }, sizes: [sized('a.md', 40_000), sized('b.md', 90_000)], fetchedAt: 5000 });
  assert.deepEqual(keys, { plans: ['d:/work/shop'], sizes: ['D:/Work/Shop', 'd:/work/shop/.claude/worktrees/gone'], fetched: ['D:/Work/Shop/.git'] });
});

test('olderCockpit: from a worktree its own pick, by its name; one outside the main checkout brings its own sizes', () => {
  const tree = olderCockpit(STORE, { ...HERE, at: 'D:/Work/Shop/.claude/worktrees/csv', name: 'csv-1a2b3c4d' });
  assert.deepEqual([tree.value.picked, tree.keys.plans], [{ 'csv-1a2b3c4d': 'b.md' }, ['D:/Work/Shop/.claude/worktrees/csv']]);
  const outside = olderCockpit(STORE, { ...HERE, at: 'D:/Work/Shop-2', name: 'shop-2-1a2b3c4d' });
  assert.deepEqual(outside.value.sizes.map(one => one.plan), ['a.md', 'b.md', 'c.md']);
});

test('olderCockpit: null where the store holds nothing of the project, or nothing that can be read', () => {
  assert.equal(olderCockpit({ plans: {}, sizes: {}, fetched: {} }, HERE), null);
  assert.equal(olderCockpit({ ...STORE, plans: { 'D:/Else': 'a.md' } }, { main: '/srv', at: '/srv', name: 'main' }), null);
  assert.equal(olderCockpit({ plans: { 'D:/Work/Shop': 7 }, sizes: { 'D:/Work/Shop': 'x' }, fetched: { 'D:/Work/Shop/.git': null } }, HERE), null);
});

test('olderCockpit: of two spellings of one checkout the pick under its own counts, and a phase that both have counts with its larger size', () => {
  const { value } = olderCockpit({ plans: { 'd:/work/shop': 'a.md', 'D:/Work/Shop': 'b.md' }, sizes: { 'd:/work/shop': [sized('a.md', 10, 80)], 'D:/Work/Shop': [sized('a.md', 30, 20, 5)] }, fetched: {} }, HERE);
  assert.deepEqual([value.picked, value.sizes], [{ main: 'b.md' }, [sized('a.md', 30, 80, 5)]]);
  const open = { plan: 'a.md', phases: { 1: { tokens: 90 } } };
  assert.deepEqual(withOlderCockpit({ sizes: [sized('a.md', 30)] }, { picked: {}, sizes: [open], fetchedAt: null }).sizes, [sized('a.md', 90)], 'done once is done');
});

test('withOlderCockpit: the file\'s own picks and larger sizes stand, what it lacks is added ahead of it, and what a later dforge keeps there stays', () => {
  const older = { picked: { main: 'a.md', tree: 'b.md' }, sizes: [sized('a.md', 40), sized('old.md', 7)], fetchedAt: 5000 };
  const file = { picked: { main: 'z.md' }, sizes: [sized('a.md', 50, 60)], fetchedAt: 9000, later: { of: 'another version' } };
  assert.deepEqual(withOlderCockpit(file, older), { picked: { main: 'z.md', tree: 'b.md' }, sizes: [sized('old.md', 7), sized('a.md', 50, 60)], fetchedAt: 9000, later: { of: 'another version' } });
  assert.deepEqual(withOlderCockpit({}, older), older);
  assert.deepEqual(withOlderCockpit({ picked: { main: { a: 'later form' } } }, { ...older, sizes: [], fetchedAt: null }), { picked: { main: { a: 'later form' }, tree: 'b.md' } });
});

test('withOlderCockpit: a file that has it all is as it was, to the letter, so that nothing is written', () => {
  const file = { sizes: [sized('b.md', 9), sized('a.md', 50, 60)], picked: { tree: 'b.md', main: 'z.md' }, fetchedAt: 9000 };
  const older = { picked: { main: 'a.md' }, sizes: [sized('a.md', 50)], fetchedAt: 1 };
  assert.equal(JSON.stringify(withOlderCockpit(file, older)), JSON.stringify(file));
  assert.equal(JSON.stringify(withOlderCockpit({ fetchedAt: 3 }, { picked: {}, sizes: [], fetchedAt: null })), '{"fetchedAt":3}');
});

// ---- The options that a profile's old store gives to the settings file (D12) ----

test('OPTION_KEYS: every option that is checked, and no other', () => {
  assert.deepEqual([...OPTION_KEYS].sort(), Object.keys(optionsFrom({})).sort());
});

test('givenOptions: what the owner set there, a default too; no value that fails its check', () => {
  assert.deepEqual(givenOptions({}), {});
  assert.deepEqual(givenOptions({ budget: 35, limits: false, openAtStart: 'never', fetch: true, hidden: ['repo'], collapsed: [] }), { budget: 35, limits: false, openAtStart: 'never', fetch: true, hidden: ['repo'], collapsed: [] });
  assert.deepEqual(givenOptions({ budget: 50, openAtStart: 'always' }), { budget: 50, openAtStart: 'always' }, 'a default that was pressed is a choice');
  assert.deepEqual(givenOptions({ budget: 33, limits: 'yes', openAtStart: 'sometimes', fetch: 1, hidden: 'repo', cards: ['plan'], folders: {} }), {});
  // The cards of an older dforge: what is left of them is given, and nothing where none is.
  assert.deepEqual(givenOptions({ collapsed: ['plan', 'log', 'repo'], hidden: ['log', 'verify'] }), { collapsed: ['repo'] });
});

test('withGiven: a profile adds the options that the file lacks, and the file\'s own stand', () => {
  assert.deepEqual(withGiven({}, { budget: 35 }), { value: { budget: 35 }, differs: [] });
  assert.deepEqual(withGiven({ limits: false }, { budget: 35, limits: false }), { value: { limits: false, budget: 35 }, differs: [] });
  assert.deepEqual(withGiven({ budget: 50, later: 'x' }, { budget: 35, fetch: true }), { value: { budget: 50, later: 'x', fetch: true }, differs: ['budget'] }, 'a key of a later dforge stays');
  assert.deepEqual(withGiven({ hidden: ['repo'] }, { hidden: ['repo'] }).differs, []);
});

test('withGiven: after a Reset no profile adds anything, and nothing is said of what it had', () => {
  assert.deepEqual(withGiven({ reset: true }, { budget: 35 }), { value: { reset: true }, differs: [] });
  assert.deepEqual(withGiven({ reset: true, budget: 60 }, { budget: 35, fetch: true }), { value: { reset: true, budget: 60 }, differs: [] });
});

test('differWords: the file, and each option by its name with both values', () => {
  const kept = { budget: 50, openAtStart: 'with-plan', hidden: [], fetch: true, limits: true, collapsed: ['repo'] };
  const given = { budget: 35, openAtStart: 'never', hidden: ['agents', 'repo'], fetch: false, limits: false, collapsed: ['plans'] };
  assert.equal(
    differWords('/home/dev/.darkraise/dforge/settings.json', kept, given, ['budget']),
    "this profile's own settings gave way to /home/dev/.darkraise/dforge/settings.json, which every profile shares now: handoff budget 50% (was 35%).",
  );
  assert.equal(
    differWords('/s.json', kept, given, ['openAtStart', 'hidden', 'fetch', 'limits', 'collapsed']).split(': ').slice(1).join(': '),
    'open at start with a plan (was never); cards hidden none (was agents, repo); fetch remote on (was off); usage limits on (was off); cards folded repo (was plans).',
  );
});

test('unreadWords: the file, and what holds until it can be read', () => {
  assert.equal(unreadWords('/s.json', optionsFrom({})), '/s.json cannot be read. Until it can be, or you change a setting, the defaults hold.');
  assert.equal(unreadWords('/s.json', optionsFrom({ budget: 35 })), '/s.json cannot be read. Until it can be, or you change a setting, this session keeps the settings it has.');
});
