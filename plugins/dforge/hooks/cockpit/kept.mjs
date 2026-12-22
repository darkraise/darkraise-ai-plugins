// Where the cockpit keeps what it keeps, and what stands in its files (plan
// 2026-12-22-2340-where-data-lives): the owner's settings once for every
// session, a project's data with the project. Pure: storage.tsx reads and
// writes the files.
import { keyName } from './claims.mjs';
import { sizesFrom } from './handoff.mjs';
import { folderKey } from './model.mjs';
import { asideKey, asideRuns, keptAt } from './run.mjs';

/** The settings of every session, under the owner's home. */
export const SETTINGS_FILE = '.darkraise/dforge/settings.json';
/** The folder of a project's data, in its main checkout. */
export const STATE_FOLDER = '.dforge';
/** What all the checkouts of a project share (D3). */
export const cockpitFile = mainRoot => `${mainRoot}/${STATE_FOLDER}/cockpit.json`;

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
 * goes by `name`, the sizes of every checkout at or under the main one, standing
 * or not, and the last good fetch; and the keys all that stands under. Null for
 * nothing.
 */
export function olderCockpit({ plans, sizes, fetched }, { main, at, name }) {
  const [here, own] = [folderKey(main), folderKey(at)];
  const isOurs = key => key === here || key === own || key.startsWith(`${here}/`);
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

/** What the owner is told of a project's file that cannot be read. */
export const cockpitUnreadWords = path => `${path} cannot be read. Until it can be, or you step to another plan, the cockpit keeps no pick, no size of a phase and no fetch time there.`;
