// Where the cockpit keeps what it keeps, and what stands in its files (plan
// 2026-12-22-2340-where-data-lives): the owner's settings once for every
// session, a project's data with the project. Pure: storage.tsx reads and
// writes the files.
import { keyName } from './claims.mjs';
import { folderKey } from './model.mjs';
import { asideKey, asideRuns } from './run.mjs';

/** The settings of every session, under the owner's home. */
export const SETTINGS_FILE = '.darkraise/dforge/settings.json';
/** The folder of a project's data, in its main checkout. */
export const STATE_FOLDER = '.dforge';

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
