// Where the cockpit keeps what it keeps (plan 2026-12-22-2340-where-data-lives):
// the names of its files, what stands in them, and what an old store gives to them.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  actedFrom, asideWords, brokenName, checkoutName, cockpitFile, cockpitFrom, copyFile, goneWords, isInUse, isOnlyStamped, joinRuns, keptText, lostWords, olderCockpit, olderUnreadWords, parseKept,
  runsFile, runsFromFile, runsToFile, runsUnreadWords, splitRuns, standIn, staysThere, withOlderCockpit,
} from '../../plugins/dforge/hooks/cockpit/kept.mjs';
import { STALE_MS, advance, asideKey, asideRuns, runFrom, setAside, takeBack } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { OLDER_KEYS, differWords, givenOptions, optionsFrom, unreadWords, withGiven } from '../../plugins/dforge/hooks/cockpit/settings.mjs';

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

test('runsFile, copyFile: a file for each checkout, with its copy beside it that no checkout can go by', () => {
  assert.equal(runsFile('/srv/shop', 'csv-1a2b3c4d'), '/srv/shop/.dforge/runs/csv-1a2b3c4d.json');
  assert.equal(copyFile('/srv/shop/.dforge/runs/main.json'), '/srv/shop/.dforge/runs/main.last.json');
});

test('isOnlyStamped: the minute\'s stamp, of the run or one set aside, is no change of the file; anything else is', () => {
  const file = { run: RUN, aside: { [OTHER.plan]: OTHER } };
  assert.equal(isOnlyStamped(file, { run: { ...RUN, stampedAt: 9 }, aside: { [OTHER.plan]: { ...OTHER, stampedAt: 9 } } }), true);
  assert.equal(isOnlyStamped(file, { ...file, run: { ...RUN, state: 'waiting' } }), false);
  assert.equal(isOnlyStamped(file, { ...file, run: null }), false);
  assert.equal(isOnlyStamped({}, { run: null, aside: {} }), false);
});

test('standIn: the run of a copy counts as on in another session while the file it stands in for is under three minutes old (D6)', () => {
  const at = 10_000_000;
  for (const run of [RUN, { ...RUN, state: 'waiting' }, OTHER, { ...RUN, state: 'finished' }]) {
    assert.deepEqual([standIn(run, at, at + STALE_MS).state, runFrom(standIn(run, at, at + STALE_MS), at + STALE_MS).state], ['running', 'running'], run.state);
    assert.equal(standIn(run, at, at + STALE_MS + 1), run);
  }
  assert.equal(runFrom(standIn(RUN, at, at + STALE_MS + 1), at + STALE_MS + 1).kind, 'closed', 'then it reads as what it is: one that nobody stamps');
  // A clock that was set back since makes no dead session live for ever.
  assert.equal(standIn(RUN, at, at - STALE_MS - 1), RUN);
});

test('brokenName: beside the file, by the time and the session, so that no two sessions take one name', () => {
  const at = new Date(2026, 11, 3, 9, 5, 7).getTime();
  assert.equal(brokenName('/home/dev/.darkraise/dforge/settings.json', at, '1a2b3c4d-5e6f-7a8b'), '/home/dev/.darkraise/dforge/settings.json.broken-20261203-090507-1a2b3c4d');
  assert.notEqual(brokenName('/a.json', at, 's1'), brokenName('/a.json', at, 's2'));
});

// ---- The runs that a session of an older dforge keeps in its profile's store (D12) ----

const NOW = 1_797_000_000_000;
const ROOT = 'D:/Repo';
const MINUTE = 60_000;
const DAY = 86_400_000;
const live = (over = {}) => ({ ...RUN, stampedAt: NOW - 30_000, ...over });
const stopped = (over = {}) => ({ ...OTHER, stampedAt: NOW - 20 * MINUTE, ...over });
const plan = name => `docs/dforge/work/${name}/plan.md`;
const joined = (file, stored, over) => joinRuns(file, stored, ROOT, NOW, over);
/** What a change of joined runs makes of the file and takes from the store: `change` gets the runs. */
const changes = (file, stored, change) => {
  const all = joined(file, stored);
  const { file: next, taken, spent, lost } = splitRuns(all, change(all.runs), ROOT, NOW);
  return { ...next, taken: [...taken, ...spent].map(one => one.key), lost };
};

test('joinRuns: with nothing in the store the runs are the file\'s, whatever another checkout has there', () => {
  const file = { run: live(), aside: { [plan('b')]: stopped() } };
  assert.deepEqual(joined(file, {}).runs, runsFromFile(file, ROOT));
  assert.deepEqual(joined(file, { 'D:/Repo-2': live({ plan: plan('c') }), 'D:/Repo-2#aside:x': stopped(), '/repo': live() }).runs, runsFromFile(file, ROOT));
  assert.deepEqual(joined(file, { [ROOT]: 'damaged', 'd:/repo': { plan: 7 } }).runs, runsFromFile(file, ROOT));
});

test('joinRuns: a store\'s run and those set aside show, in whatever spelling of the checkout they were kept', () => {
  const [run, aside] = [stopped({ plan: plan('a') }), stopped({ plan: plan('b') })];
  assert.deepEqual(joined({}, { 'd:/repo': run, [`D:/Repo#aside:${plan('b')}`]: aside }).runs, { [ROOT]: run, [asideKey(ROOT, plan('b'))]: aside });
  assert.deepEqual(joinRuns({}, { '/srv/repo': live() }, '/srv/Repo', NOW).runs, {}, 'two folders, not on Windows');
});

test('joinRuns: of several that stand as the checkout\'s run the live one is it, the file\'s before the store\'s, else the latest; a stopped one shows as set aside', () => {
  const [a, b] = [plan('a'), plan('b')];
  const of = (file, stored, over) => {
    const { runs } = joined({ run: file }, stored, over);
    return [runs[ROOT]?.plan, Object.keys(asideRuns(runs, ROOT))];
  };
  assert.deepEqual(of(stopped({ plan: a }), { 'd:/repo': live({ plan: b }) }), [b, [a]], 'the live one');
  assert.deepEqual(of(live({ plan: a }), { [ROOT]: live({ plan: b, stampedAt: NOW }) }), [a, []], 'of two live ones the file\'s, and the other is none set aside');
  assert.deepEqual(of(live({ plan: a }), { [ROOT]: stopped({ plan: b, stampedAt: NOW }) }), [a, [b]]);
  assert.deepEqual(of(stopped({ plan: a, stampedAt: NOW - 5 }), { 'd:/repo': stopped({ plan: b, stampedAt: NOW - 9 }) }), [a, [b]], 'the latest');
  assert.deepEqual(of(stopped({ plan: a, stampedAt: NOW - 9 }), { 'd:/repo': stopped({ plan: b, stampedAt: NOW - 5 }) }), [b, [a]]);
  assert.deepEqual(of(stopped({ plan: a, stampedAt: NOW - 5 }), { 'd:/repo': live({ plan: b, stampedAt: NOW - STALE_MS - 1 }) }), [a, [b]], 'a live one that nobody stamps is a stopped one');
  assert.deepEqual(of('damaged', { 'd:/repo': stopped({ plan: b }) }), [b, []]);
  assert.deepEqual(of(null, { 'd:/repo': stopped({ plan: a, stampedAt: 1 }), 'D:/Repo': stopped({ plan: b, stampedAt: 2 }) }), [b, [a]], 'two spellings in one store');
  assert.deepEqual(of({ ...live({ plan: a }), state: 'finished' }, { [ROOT]: stopped({ plan: b, stampedAt: NOW }) }), [b, []], 'a finished one is nothing set aside');
});

test('joinRuns: the run that this process holds is never stale, and none of the store\'s takes its place', () => {
  const slept = live({ stampedAt: NOW - 60 * MINUTE });
  const stored = { [ROOT]: stopped({ stampedAt: NOW - 59 * MINUTE }) };
  assert.equal(joined({ run: slept }, stored).runs[ROOT].plan, OTHER.plan);
  assert.equal(joined({ run: slept }, stored, true).runs[ROOT], slept);
});

test('joinRuns: of two of one plan the live one counts, else the later, wherever the two stand', () => {
  const at = stampedAt => stopped({ stampedAt });
  assert.deepEqual(joined({ run: at(5) }, { [ROOT]: at(4) }).runs, { [ROOT]: at(5) });
  assert.deepEqual(joined({ run: at(4) }, { [ROOT]: at(5) }).runs, { [ROOT]: at(5) });
  assert.deepEqual(joined({ run: null, aside: { [OTHER.plan]: at(5) } }, { [ROOT]: at(4) }).runs, { [asideKey(ROOT, OTHER.plan)]: at(5) });
  assert.deepEqual(joined({ run: null, aside: { [OTHER.plan]: at(5) } }, { [ROOT]: { ...live(), plan: OTHER.plan } }).runs[ROOT].state, 'running');
  assert.deepEqual(joined({}, { [`${ROOT}#aside:${OTHER.plan}`]: at(4), [`d:/repo#aside:${OTHER.plan}`]: at(6) }).runs, { [asideKey(ROOT, OTHER.plan)]: at(6) });
});

test('splitRuns: a change of the file\'s own run leaves the store alone, and what it holds stays out of the file', () => {
  const stored = { [ROOT]: stopped({ plan: plan('b') }), [`${ROOT}#aside:${plan('c')}`]: stopped({ plan: plan('c') }) };
  const stamped = live({ stampedAt: NOW });
  assert.deepEqual(changes({ run: live(), aside: {} }, stored, runs => ({ ...runs, [ROOT]: stamped })), { run: stamped, aside: {}, taken: [], lost: [] });
});

test('splitRuns: what a press does to a run of the store goes into the file, and the store gives it up: Go on, Dismiss, setting it aside, taking it back', () => {
  const [b, c] = [plan('b'), plan('c')];
  const [run, aside] = [stopped({ plan: b }), stopped({ plan: c })];
  const stored = { 'd:/repo': run, [`${ROOT}#aside:${c}`]: aside };
  const on = advance(run, { act: 'fresh' }, NOW, { session: 's9' });
  assert.deepEqual(changes({}, stored, runs => ({ ...runs, [ROOT]: on })), { run: on, aside: {}, taken: ['d:/repo'], lost: [] });
  assert.deepEqual(changes({}, stored, ({ [ROOT]: _, ...others }) => others), { run: null, aside: {}, taken: ['d:/repo'], lost: [] });
  assert.deepEqual(changes({}, stored, runs => setAside(runs, ROOT, live())), { run: live(), aside: { [b]: run }, taken: ['d:/repo'], lost: [] });
  assert.deepEqual(changes({ run: { ...live(), state: 'finished' } }, { [`${ROOT}#aside:${c}`]: aside }, runs => takeBack(runs, ROOT, c)), { run: aside, aside: {}, taken: [`${ROOT}#aside:${c}`], lost: [] });
  assert.deepEqual(changes({}, stored, ({ [asideKey(ROOT, c)]: _, ...others }) => others), { run: null, aside: {}, taken: [`${ROOT}#aside:${c}`], lost: [] });
});

test('splitRuns: into a file that holds a run the store\'s goes in its place when that is the one shown, and the file\'s own is set aside', () => {
  const [a, b] = [stopped({ plan: plan('a'), stampedAt: NOW - 9, then: 'x', auto: true }), stopped({ plan: plan('b'), stampedAt: NOW - 5 })];
  const { then, auto, ...old } = a;
  const on = { ...b, state: 'running' };
  assert.deepEqual(changes({ run: a }, { [ROOT]: b }, runs => ({ ...runs, [ROOT]: on })), { run: on, aside: { [a.plan]: old }, taken: [ROOT], lost: [] });
  // Left alone, neither moves: a change of something else keeps the file's run where it is.
  const c = stopped({ plan: plan('c') });
  assert.deepEqual(changes({ run: a, aside: { [c.plan]: c } }, { [ROOT]: b }, ({ [asideKey(ROOT, c.plan)]: _, ...others }) => others), { run: a, aside: {}, taken: [], lost: [] });
  // The file's own, shown as set aside, is dismissed there.
  assert.deepEqual(changes({ run: a }, { [ROOT]: b }, ({ [asideKey(ROOT, a.plan)]: _, ...others }) => others), { run: null, aside: {}, taken: [], lost: [] });
  // A finished one goes, as at any start.
  assert.deepEqual(changes({ run: { ...a, state: 'finished' } }, { [ROOT]: b }, runs => ({ ...runs, [ROOT]: on })), { run: on, aside: {}, taken: [ROOT], lost: [] });
});

test('splitRuns: of two of one plan the later stays, and the other is named, unless it is the same run a few sessions back', () => {
  const [early, late] = [stopped({ stampedAt: NOW - 9, owner: 'p1', sessions: [{ id: 'p1' }] }), stopped({ stampedAt: NOW - 5, owner: 'p2', sessions: [{ id: 'p2' }] })];
  const on = { ...late, state: 'running' };
  assert.deepEqual(changes({ run: early }, { [ROOT]: late }, runs => ({ ...runs, [ROOT]: on })), { run: on, aside: {}, taken: [ROOT], lost: [early] });
  const same = { ...late, sessions: [{ id: 'p1' }, { id: 'p2' }] };
  assert.deepEqual(changes({ run: early }, { [ROOT]: same }, runs => ({ ...runs, [ROOT]: { ...same, state: 'running' } })).lost, []);
  // One that is set aside meets an earlier one of its plan there; and one that gives way finds its own place taken.
  const aside = { [OTHER.plan]: early };
  assert.deepEqual(changes({ run: null, aside }, { [ROOT]: late }, runs => setAside(runs, ROOT, live())), { run: live(), aside: { [OTHER.plan]: late }, taken: [ROOT], lost: [early] });
  const c = stopped({ plan: plan('c'), stampedAt: NOW - 3 });
  assert.deepEqual(changes({ run: late, aside }, { [ROOT]: c }, runs => ({ ...runs, [ROOT]: { ...c, state: 'running' } })), { run: { ...c, state: 'running' }, aside: { [OTHER.plan]: late }, taken: [ROOT], lost: [early] });
});

test('splitRuns: what the store holds and nobody needs any more goes along: a record that the file has too at once, one that a later stands before after a day', () => {
  const file = { run: stopped({ stampedAt: NOW - 5 }) };
  const goes = (stampedAt, over = {}) => {
    const { taken, lost } = changes(file, { [ROOT]: stopped({ stampedAt, ...over }) }, runs => runs);
    return [taken, lost.length];
  };
  assert.deepEqual(goes(NOW - 5), [[ROOT], 0], 'the same record');
  assert.deepEqual(goes(NOW - 6), [[], 0]);
  assert.deepEqual(goes(NOW - DAY, { owner: 'else' }), [[ROOT], 1], 'and named as it goes');
  assert.deepEqual(goes(NOW - DAY), [[ROOT], 0], 'the same run, earlier');
});

test('isInUse: a record that another session stamped within three minutes, while something of it goes on there; none set aside', () => {
  const one = (record, over = {}) => ({ at: 'store', key: ROOT, isAside: false, record, ...over });
  for (const over of [{ state: 'running' }, { state: 'waiting' }, { state: 'finished' }, { state: 'stopped', isTurnOn: true }, { state: 'stopped', auto: true }]) assert.equal(isInUse(one(live(over)), NOW, 'me'), true, JSON.stringify(over));
  assert.equal(isInUse(one(live({ state: 'stopped', kind: 'closed' })), NOW, 'me'), false, 'its session was closed a moment ago, or stopped with its turn over');
  assert.equal(isInUse(one(live({ stampedAt: NOW - STALE_MS - 1 })), NOW, 'me'), false);
  assert.equal(isInUse(one(live({ owner: 'me' })), NOW, 'me'), false, 'this session\'s own, from before it loaded this version');
  assert.equal(isInUse(one(live(), { isAside: true }), NOW, 'me'), false);
  assert.equal(isInUse(one(live(), { at: 'file' }), NOW, 'me'), false);
  assert.equal(isInUse(undefined, NOW, 'me'), false);
});

test('staysThere: by itself the cockpit moves no record of another session within a day of its stamp, for that session may only be asleep; a press moves all but one in use', () => {
  const one = (stampedAt, over = {}) => ({ at: 'store', key: ROOT, isAside: false, record: stopped({ stampedAt }), ...over });
  const says = from => [staysThere(from, NOW, 'me', false), staysThere(from, NOW, 'me', true)];
  assert.deepEqual(says({ ...one(NOW), record: live() }), [true, true]);
  assert.deepEqual(says(one(NOW - MINUTE)), [true, false]);
  assert.deepEqual(says(one(NOW - 4 * MINUTE)), [true, false]);
  assert.deepEqual(says(one(NOW - DAY + 1)), [true, false]);
  assert.deepEqual(says(one(NOW - DAY)), [false, false]);
  assert.deepEqual(says(one(NOW - MINUTE, { isAside: true })), [true, false], 'one set aside is in nobody\'s hands');
  assert.deepEqual(says(one(NOW - MINUTE, { at: 'file' })), [false, false]);
  assert.deepEqual(says({ ...one(NOW), record: live({ owner: 'me' }) }), [false, false]);
  assert.deepEqual(says(undefined), [false, false]);
});

test('the words of a run\'s file: which one, what stands in for it and since when, and what became of a run', () => {
  const at = new Date(2026, 11, 23, 14, 5).getTime();
  const path = '/srv/shop/.dforge/runs/main.json';
  assert.equal(runsUnreadWords(path, at, at + 60_000), `${path} cannot be read. The auto runs of this checkout are shown as /srv/shop/.dforge/runs/main.last.json has them, from 14:05.`);
  assert.equal(runsUnreadWords(path, at, at + DAY), `${path} cannot be read. The auto runs of this checkout are shown as /srv/shop/.dforge/runs/main.last.json has them, from 14:05 on Dec 23.`);
  assert.equal(runsUnreadWords(path, null, at), `${path} cannot be read, nor its copy, /srv/shop/.dforge/runs/main.last.json. Until it can be, or you start an auto run here, no earlier one of this checkout is known.`);
  assert.equal(goneWords(path), `${path} had gone, as \`git clean -fdx\` takes it. The auto run goes on, and its record was written anew.`);
  assert.equal(lostWords({ ...stopped({ stampedAt: at }), sessions: [{ id: 'a' }, { id: 'b' }] }, at), `two auto runs of ${OTHER.plan} were on record for this checkout. The later one counts; the other, last at work at 14:05 in its session 2, is gone.`);
});

test('olderUnreadWords: the file as the host names it, else the folder that it stands in (A3)', () => {
  const FOLDER = '/home/dev/.claude/plugins/store/';
  const words = said => olderUnreadWords(new Error(said), FOLDER);
  const rest = "cannot be read. Until it can be, what it holds of this profile's settings, picks and runs from dforge 6.16 or older is not taken over, and each start tries again. If you delete it, you go on without them.";
  // The host's own words: of zeros, of a file cut to nothing, of a list, and of one that another program holds.
  const file = 'C:\\Users\\Ann is here\\.claude\\plugins\\store\\dforge_darkraise-928d457ff48c.json';
  for (const why of ["malformed (JSON Parse error: Unrecognized token '\\')", 'malformed (JSON Parse error: Unexpected EOF)', 'malformed (the JSON is not an object)', 'unreadable (EBUSY)']) {
    assert.equal(words(`dforge@darkraise: store file ${file} is ${why}`), `C:/Users/Ann is here/.claude/plugins/store/dforge_darkraise-928d457ff48c.json ${rest}`, why);
  }
  for (const error of [new Error('not now'), new Error(), 'no words', undefined]) assert.equal(olderUnreadWords(error, FOLDER), `dforge's file in ${FOLDER} ${rest}`);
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

test('actedFrom: the later time of the file and of this session, and nothing of what is no time (D20)', () => {
  assert.deepEqual(actedFrom({ acted: { away: 5, land: 9, defer: '7', fetch: null, waits: NaN } }, { land: 12, away: 3, noPush: 1 }), { away: 5, land: 12, noPush: 1 });
  for (const acted of [undefined, null, 7, [1], 'x']) assert.deepEqual(actedFrom({ acted }), {}, String(acted));
});

const HERE = { main: 'D:/Work/Shop', at: 'D:/Work/Shop', name: 'main' };
const STORE = {
  plans: { 'd:/work/shop': 'a.md', 'D:/Work/Shop/.claude/worktrees/csv': 'b.md', 'D:/Work/Shop-2': 'c.md' },
  // The last one is a repository of its own, as a submodule is.
  sizes: { 'D:/Work/Shop': [sized('a.md', 40_000)], 'd:/work/shop/.claude/worktrees/gone': [sized('b.md', 90_000)], 'D:/Work/Shop-2': [sized('c.md', 1)], 'D:/Work/Shop/vendor/lib': [sized('d.md', 2)] },
  fetched: { 'D:/Work/Shop/.git': 5000, 'D:/Work/Shop-2/.git': 9000 },
};

test('olderCockpit: what an old store holds of a project: this checkout\'s pick, and the sizes of the main one and its worktrees, standing or not; another repository under it keeps its own', () => {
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

test('OLDER_KEYS: the six that an old store may hold; what came with the settings file is asked for nowhere else', () => {
  assert.deepEqual([...OLDER_KEYS].sort(), ['budget', 'collapsed', 'fetch', 'hidden', 'limits', 'openAtStart']);
  assert.deepEqual(OLDER_KEYS.filter(key => !Object.hasOwn(optionsFrom({}), key)), []);
  assert.deepEqual(givenOptions({ icons: 'nerd', handOff: false }), {});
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
