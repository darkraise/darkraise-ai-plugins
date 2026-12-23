// Where the cockpit keeps what it keeps, and what stands in its files (plan
// 2026-12-22-2340-where-data-lives): the owner's settings once for every
// session, a project's data with the project. Pure: storage.tsx reads and
// writes the files.
import { keyName, timeWords } from './claims.mjs';
import { sizesFrom } from './handoff.mjs';
import { folderKey } from './model.mjs';
import { STALE_MS, asideKey, asideRuns, keptAt, recordsAt, runFrom, setAside } from './run.mjs';

/** The settings of every session, under the owner's home. */
export const SETTINGS_FILE = '.darkraise/dforge/settings.json';
/** The folder of a project's data, in its main checkout. */
export const STATE_FOLDER = '.dforge';
/** What all the checkouts of a project share (D3). */
export const cockpitFile = mainRoot => `${mainRoot}/${STATE_FOLDER}/cockpit.json`;
/** The auto runs of the checkout that goes by `name`. */
export const runsFile = (mainRoot, name) => `${mainRoot}/${STATE_FOLDER}/runs/${name}.json`;
/** Beside it the same as of its last change: what a power cut hits is the stamp of each minute (D6). */
export const copyFile = path => path.replace(/\.json$/, '.last.json');

/**
 * The name that the files of the checkout at `at` go by (D2), both paths as
 * the disk names them: `main` for the main checkout, else the worktree's folder
 * with eight digits of its place there, so that a project which moves finds
 * them again. A worktree outside it goes by its whole path.
 */
export function checkoutName(mainRoot, at) {
  const [main, own] = [folderKey(mainRoot), folderKey(at)];
  if (own === main) return 'main';
  const place = own.startsWith(`${main}/`) ? own.slice(main.length + 1) : own;
  return `${own.split('/').pop()}-${keyName(place).slice(0, 8)}`;
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What a file holds; null for a text that is empty, cut off or zeros, as a power cut leaves it, and for one that is no object. */
export function parseKept(text) {
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, ''));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** The text of a file, for a person to read too. */
export const keptText = value => `${JSON.stringify(value, null, 2)}\n`;

/** What stands with a project (D3), each value checked: the plan picked in each checkout, by the name it goes by, the sizes of built phases, and when it was last fetched for good. */
export function cockpitFrom({ picked, sizes, fetchedAt }) {
  return {
    picked: isRecord(picked) ? Object.fromEntries(Object.entries(picked).filter(([, plan]) => typeof plan === 'string')) : {},
    sizes: sizesFrom(sizes),
    fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : null,
  };
}

/** When each thing that dforge does by itself last came in the project (plan 2026-12-23-0010-cockpit-layout, D20): by the project's file, or by what this session saw, whichever is later. */
export function actedFrom({ acted }, seen = {}) {
  const kept = Object.entries(isRecord(acted) ? acted : {}).filter(([, ms]) => Number.isFinite(ms));
  return { ...seen, ...Object.fromEntries(kept.map(([key, ms]) => [key, Math.max(ms, seen[key] ?? 0)])) };
}

/** `sizes`, and ahead of them those of `older` that they lack; of a phase that both have the larger one, for a phase only grows. */
function withSizes(sizes, older) {
  const byPlan = new Map(sizes.map(one => [one.plan, one.phases]));
  const lacking = new Map();
  for (const { plan, phases } of older) {
    const at = byPlan.has(plan) ? byPlan : lacking;
    const kept = at.get(plan) ?? {};
    const more = Object.entries(phases).filter(([n, one]) => !(kept[n]?.tokens >= one.tokens)).map(([n, one]) => [n, kept[n]?.done ? { ...one, done: true } : one]);
    at.set(plan, { ...kept, ...Object.fromEntries(more) });
  }
  return [...lacking, ...byPlan].map(([plan, phases]) => ({ plan, phases }));
}

/**
 * What the store of an older dforge, one a profile, holds of the project whose
 * main checkout is `main` (D12): the plan picked in the checkout at `at`, which
 * goes by `name`, the sizes of that one, of the main one and of the worktrees
 * under it, standing or not, and the last good fetch; and the keys all that
 * stands under. Null for nothing.
 */
export function olderCockpit({ plans, sizes, fetched }, { main, at, name }) {
  const [here, own] = [folderKey(main), folderKey(at)];
  // Any other checkout under the main one is a repository of its own, as a submodule is.
  const isOurs = key => key === here || key === own || key.startsWith(`${here}/.claude/worktrees/`);
  const keys = {
    plans: Object.keys(plans).filter(key => folderKey(key) === own),
    sizes: Object.keys(sizes).filter(key => isOurs(folderKey(key))),
    fetched: Object.keys(fetched).filter(key => folderKey(key) === `${here}/.git`),
  };
  const value = cockpitFrom({
    picked: { [name]: keptAt(plans, at) },
    sizes: keys.sizes.reduceRight((all, key) => withSizes(all, sizesFrom(sizes[key])), []),
    fetchedAt: keys.fetched.map(key => fetched[key])[0],
  });
  const isNone = Object.keys(value.picked).length === 0 && value.sizes.length === 0 && value.fetchedAt === null;
  return isNone ? null : { value, keys };
}

/** A project's file with what an `older` store held of it and the file lacks; one that lacks nothing is as it was. */
export function withOlderCockpit(file, older) {
  const { sizes, fetchedAt } = cockpitFrom(file);
  const picked = isRecord(file.picked) ? file.picked : {};
  const lacking = Object.entries(older.picked).filter(([name]) => !Object.hasOwn(picked, name));
  return {
    ...file,
    ...(lacking.length === 0 ? {} : { picked: { ...picked, ...Object.fromEntries(lacking) } }),
    ...(older.sizes.length === 0 ? {} : { sizes: withSizes(sizes, older.sizes) }),
    ...(older.fetchedAt === null ? {} : { fetchedAt: Math.max(older.fetchedAt, fetchedAt ?? 0) }),
  };
}

/** What a checkout's file holds as the map that run.mjs works on: the run under the checkout's root, those set aside beside it. */
export function runsFromFile({ run, aside }, root) {
  const asides = isRecord(aside) ? Object.entries(aside) : [];
  return { ...(isRecord(run) ? { [root]: run } : {}), ...Object.fromEntries(asides.map(([plan, record]) => [asideKey(root, plan), record])) };
}

/** The same map as the checkout's file holds it: `run` is null once it was dismissed (D3). */
export const runsToFile = (runs, root) => ({ run: runs[root] ?? null, aside: asideRuns(runs, root) });

const unstamped = value => JSON.stringify(value, (key, one) => (key === 'stampedAt' ? undefined : one));
/** Whether two values of a checkout's file tell the same but for when their runs were stamped. */
export const isOnlyStamped = (before, after) => unstamped(before) === unstamped(after);

/**
 * A run as the copy of a file has it that cannot be read (D6), `writtenAt` being
 * when that file was last written: for three minutes somebody may be at work
 * there, so it counts as on in another session.
 */
export const standIn = (run, writtenAt, now) => (Math.abs(now - writtenAt) <= STALE_MS ? { ...run, state: 'running', stampedAt: writtenAt } : run);

// ---- The runs that a session of an older dforge keeps in its profile's store, beside the file's (D12) ----

const DAY_MS = 86_400_000;
const stateOf = (record, now) => runFrom(record, now)?.state;
const isLiveAt = (record, now) => ['running', 'waiting'].includes(stateOf(record, now));
const isSame = (a, b) => a.owner === b.owner && a.stampedAt === b.stampedAt;
/** Whether the run `was` is `now` a few sessions back. */
const isEarlier = (was, now) => now?.plan === was.plan && now.sessions.some(one => one?.id === was.owner);

/**
 * The runs of the checkout at `root` as run.mjs takes them: those of its `file`,
 * and beside them those of an older dforge's store. Of two of one plan the live
 * one counts, else the later. Of those that stand as the checkout's run the same
 * is it, a live one of the file's before one of the store's, and any other that
 * has stopped shows as set aside. With `isOurs` the file's run is this
 * process's, which is never stale. Answers the `runs`, whence each one is, by
 * its key there, and which of the store's stand behind another, `hidden`.
 */
export function joinRuns(file, stored, root, now, isOurs = false) {
  const own = runsFromFile(file, root);
  const kept = recordsAt(stored, root).filter(({ record }) => runFrom(record, 0) !== null);
  const all = [...recordsAt(own, root).map(one => ({ ...one, at: 'file' })), ...kept.map(one => ({ ...one, at: 'store' }))];
  if (kept.length === 0) return { file: own, runs: own, origins: Object.fromEntries(all.map(one => [one.key, one])), hidden: [] };
  const isLive = one => isLiveAt(one.record, isOurs && one.at === 'file' && !one.isAside ? 0 : now);
  const fileFirst = (a, b) => Number(b.at === 'file') - Number(a.at === 'file');
  const order = (a, b) => Number(isLive(b)) - Number(isLive(a)) || (isLive(a) ? fileFirst(a, b) : 0) || b.record.stampedAt - a.record.stampedAt || fileFirst(a, b);
  const seen = new Set();
  const first = all
    .filter(({ record }) => runFrom(record, 0) !== null)
    .sort(order)
    .filter(({ record }) => !seen.has(record.plan) && seen.add(record.plan));
  const run = first.find(one => !one.isAside);
  const shown = first.filter(one => one !== run && (one.isAside || (!isLive(one) && stateOf(one.record, now) !== 'finished')));
  const origins = Object.fromEntries([...(run === undefined ? [] : [[root, run]]), ...shown.map(one => [asideKey(root, one.record.plan), one])]);
  const byKey = Object.fromEntries(Object.entries(origins).map(([key, one]) => [key, one.record]));
  return { file: own, runs: byKey, origins, hidden: all.filter(one => one.at === 'store' && !Object.values(origins).includes(one)) };
}

/**
 * What `next`, a change of joined runs, makes of the checkout's file; the
 * store's records that it changed, `taken`; those hidden ones that nobody needs
 * any more, `spent`, since the file has them too or nobody stamped them for a
 * day; and the runs that are `lost` by that. What it left alone stays where it is.
 */
export function splitRuns({ file, runs, origins, hidden }, next, root, now) {
  let left = { ...file };
  const changed = [...new Set([...Object.keys(runs), ...Object.keys(next)])].filter(key => runs[key] !== next[key]);
  const taken = [];
  for (const key of changed) {
    const from = origins[key];
    if (from?.at === 'file') delete left[from.key];
    else if (from !== undefined) taken.push(from);
  }
  const lost = [];
  const loses = record => stateOf(record, now) === 'stopped' && lost.push(record);
  for (const key of changed) {
    if (next[key] === undefined) continue;
    // What still stands there had given way to one of the store's: the file's own run is set aside for that one now.
    const was = left[key];
    if (key === root && stateOf(was, now) === 'stopped' && was.plan !== next[root].plan) {
      loses(left[asideKey(root, was.plan)]);
      left = setAside(left, root, next[root]);
    } else loses(was);
    left[key] = next[key];
  }
  const kept = Object.values(left);
  const spent = hidden.filter(({ record }) => kept.some(one => isSame(one, record)) || now - record.stampedAt >= DAY_MS);
  for (const { record } of spent) loses(record);
  return { file: runsToFile(left, root), taken, spent, lost: lost.filter(was => !kept.some(one => isSame(one, was) || isEarlier(was, one))) };
}

/** Whether something of a run may go on in the session that stamped it: it builds, finishes its turn, waits to go on by itself, or lands what it finished. */
const goesOn = ({ state, isTurnOn, auto }) => state !== 'stopped' || isTurnOn === true || auto === true;

/** Whether a joined run, by whence it is, is one that a session of an older dforge has in hand: something of it goes on there, and another session than `session` stamped it within three minutes. */
export const isInUse = (from, now, session) => from?.at === 'store' && !from.isAside && goesOn(from.record) && from.record.owner !== session && Math.abs(now - from.record.stampedAt) <= STALE_MS;

/** Whether the cockpit leaves a joined run where it stands: one in use there; and, but at a press of the owner's, any that another session stamped within a day, for it may only be asleep. */
export const staysThere = (from, now, session, isPress) =>
  from?.at === 'store' && from.record.owner !== session && (isInUse(from, now, session) || (!isPress && now - from.record.stampedAt < DAY_MS));

const two = n => String(n).padStart(2, '0');

/** The name under which a file that cannot be read is kept (D5): by the moment and by `session`, so that no two sessions take one. */
export function brokenName(path, now, session) {
  const at = new Date(now);
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join('');
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map(two).join('');
  return `${path}.broken-${day}-${time}-${session.slice(0, 8)}`;
}

/** What the owner is told once a file was written anew that could not be read. */
export const asideWords = (path, aside) => `${path} could not be read and was written anew. What stood in it is kept as ${aside}.`;

/** What the owner is told of a checkout's file that cannot be read: its copy stands in, last changed at `copiedAt`, or, with null, nothing does. */
export function runsUnreadWords(path, copiedAt, now) {
  const copy = copyFile(path);
  if (copiedAt === null) return `${path} cannot be read, nor its copy, ${copy}. Until it can be, or you start an auto run here, no earlier one of this checkout is known.`;
  return `${path} cannot be read. The auto runs of this checkout are shown as ${copy} has them, from ${timeWords(copiedAt, now)}.`;
}

/** What the owner is told of a live run's file that was made anew (D7). */
export const goneWords = path => `${path} had gone, as \`git clean -fdx\` takes it. The auto run goes on, and its record was written anew.`;

/** What the owner is told of the earlier of two runs of one plan, where only the later is kept (D12). */
export const lostWords = (run, now) =>
  `two auto runs of ${run.plan} were on record for this checkout. The later one counts; the other, last at work at ${timeWords(run.stampedAt, now)} in its session ${run.sessions.length}, is gone.`;

/** What the owner is told of a profile's own store that cannot be read, which every dforge up to 6.16 wrote (D12): of its file, where the host's `error` names it, else of the `folder` it stands in. */
export function olderUnreadWords(error, folder) {
  const file = /\bstore file (.+?) is (?:malformed|unreadable)\b/.exec(error?.message)?.[1].replace(/\\/g, '/');
  return `${file ?? `dforge's file in ${folder}`} cannot be read. Until it can be, what it holds of this profile's settings, picks and runs from dforge 6.16 or older is not taken over, and each start tries again. If you delete it, you go on without them.`;
}

/** What the owner is told of a project's file that cannot be read. */
export const cockpitUnreadWords = path => `${path} cannot be read. Until it can be, or you step to another plan, the cockpit keeps no pick, no size of a phase and no fetch time there.`;
