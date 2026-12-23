// The Repo card's reading, from what the engine answers: `$.session.repo()`,
// `$.vcs.detect` and `$.vcs.status`, with what `git branch --list` says of
// the upstream and the times of the repository's FETCH_HEAD files (part D1).
// Pure. `repoName` is ported from dagents' cockpit (hooks/cockpit/lib.ts):
// plugins never import each other.

function slashes(path) {
  return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * The repository's name: `owner/name` from its origin remote (scp-style or
 * URL, `.git` dropped), else the root folder's name.
 */
export function repoName(remote, root) {
  const path = (remote ?? '')
    .trim()
    .replace(/\.git\/?$/, '')
    .replace(/\/+$/, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*\//i, '')
    .replace(/^[^@/]+@[^:/]+:/, '');
  const parts = path.split('/').filter(Boolean);
  if (parts.length >= 2) return parts.slice(-2).join('/');
  if (parts.length === 1) return parts[0];
  const top = slashes(root);
  return top.slice(top.lastIndexOf('/') + 1) || top;
}

export const CHANGE_STATES = ['conflict', 'modified', 'added', 'deleted', 'untracked'];

const isUnknown = answer => answer !== null && typeof answer === 'object' && typeof answer.unknown === 'string';

/**
 * The reading the Repo card draws, and its state: 'none' outside a repository,
 * 'untrusted' when the engine keeps the status to a trusted workspace,
 * 'reading' before both answers came, else null with the whole reading.
 * `detect` and `status` are undefined until they answer; `track` is trackFrom's
 * and `fetch` fetchFrom's, null when git was not run or failed.
 */
export function repoFrom(repo, detect, status, track = null, fetch = null) {
  const working = detect && typeof detect === 'object' && !isUnknown(detect) ? detect : null;
  if (repo === null && (detect === null || working === null)) return { repo: null, state: detect === undefined ? 'reading' : 'none' };
  if (detect === null) return { repo: null, state: 'none' };
  const name = repo?.name ?? repoName(repo?.remote ?? working?.remote ?? null, repo?.root ?? working?.root ?? '');
  if (isUnknown(detect) || isUnknown(status)) return { repo: { name }, state: 'untrusted' };
  if (working === null || !status || !Array.isArray(status.changes)) return { repo: { name }, state: 'reading' };
  const counts = Object.fromEntries(CHANGE_STATES.map(state => [state, status.changes.filter(change => change.state === state).length]));
  return {
    repo: { name, path: working.root ? slashes(working.root) : null, branch: working.branch, revision: working.revision, unpublished: Number(status.unpublished) || 0, counts, track: track ?? null, fetch: fetch ?? null },
    state: null,
  };
}

/**
 * What `git branch --list <branch> --format=%(upstream:short)%09%(upstream:track,nobracket)`
 * prints: the upstream's name, or null without one, how far ahead and behind,
 * and whether the upstream is gone (D2).
 */
export function trackFrom(stdout) {
  const [upstream = '', track = ''] = String(stdout ?? '').split(/\r?\n/)[0].split('\t');
  const count = word => Number(new RegExp(`\\b${word} (\\d+)`).exec(track)?.[1] ?? 0);
  return { upstream: upstream.trim() || null, ahead: count('ahead'), behind: count('behind'), isGone: track.trim() === 'gone' };
}

/** The format of the listing that unlandedFrom reads: each branch, its last commit, and the folder it is checked out in. */
export const UNLANDED_FORMAT = '%(refname:short)%09%(objectname)%09%(worktreepath)';
/** What `git for-each-ref --no-merged=… --format=<that>` prints of the branches that have not landed; `folder` null for one checked out nowhere (plan 2026-12-22-0422-runs-to-the-end, D14). */
export const unlandedFrom = stdout =>
  String(stdout ?? '').split(/\r?\n/).filter(Boolean).map(line => {
    const [branch, tip = '', folder = ''] = line.split('\t');
    return { branch, tip, folder: folder === '' ? null : slashes(folder) };
  });

// What a branch has of its own is what neither default branch holds, the one here nor the remote's; one that is not there is passed over.
const beyond = into => ['--ignore-missing', '--not', `refs/heads/${into}`, `refs/remotes/origin/${into}`];

/**
 * What git is asked for the commits up to `tip` that came after `read`, the
 * last one that a review has read, and that no reviewer has seen (plan
 * 2026-12-22-2350-what-lands, D3): the default branch `into` merged in had its
 * gates again, and no review reads what is under docs/dforge. A commit that
 * git does not know fails, since it is named ahead of `--ignore-missing`.
 */
export const unreadArgs = (read, tip, into) => ['log', '--no-merges', '--format=%h', `${read}..${tip}`, ...beyond(into), '--', '.', ':(exclude)docs/dforge'];

/** What git is asked for the files in the branch's own commits up to `tip`, those from `since` back left out (the same plan, D6): no merge's, for the default branch may hold the same file. */
export const committedArgs = (tip, into, since) => ['log', '--no-merges', '--no-renames', '--name-only', '--format=', '-z', tip, ...beyond(into), ...(since === null ? [] : [since])];
/** Those files, each once. */
export const committedFrom = stdout => [...new Set(String(stdout).split('\0').filter(Boolean))];

/**
 * Git's settings for the two questions of a Remove (plan
 * 2026-12-22-2352-removing-pressing-showing, D1). An owner's
 * `status.showUntrackedFiles = no` has git refuse the first, and lets `git
 * worktree remove`, the second, take untracked files along with no word.
 */
export const SEES_ALL = ['-c', 'status.showUntrackedFiles=normal'];
/** The first: what a worktree holds that no commit has, each name whole and as the disk has it; submodules as `git worktree remove` asks for them. It only looks, so it leaves the index as it is (A3.211). */
export const LOOSE_FILES = [...SEES_ALL, '--no-optional-locks', 'status', '--porcelain', '-z', '--ignored=matching', '--ignore-submodules=none'];

/** What that prints: the untracked and the changed paths, and those git ignores, a folder with its slash. */
export function statusFrom(stdout) {
  const rows = String(stdout ?? '').split('\0');
  const status = [];
  const ignored = [];
  for (let at = 0; at < rows.length; at += 1) {
    const [code, path] = [rows[at].slice(0, 2), rows[at].slice(3)];
    if (path === '') continue;
    if (code === '!!') ignored.push(path);
    else status.push({ path, state: code === '??' ? 'untracked' : 'changed' });
    // The name that a renamed file had comes after its new one.
    if (/[RC]/.test(code)) at += 1;
  }
  return { status, ignored };
}

/** How many names of one sort the list of a Remove gives, and how many of a kind that has no room there. */
export const NAMED = 20;
const OF_MANY = 3;
// What an install or a build makes again, by its name: at the top of a checkout only, for further down it may be the owner's.
const MADE = /^(?:node_modules|\.next|\.turbo|\.cache|\.venv|__pycache__|coverage|dist|build|target)\/$/;
// What is written by hand, `.env.local` and the like too: it stands ahead of the rarest.
const BY_HAND = '.env';
// What sorts a name with others of its kind: what stands behind its last dot, all of a folder's or a `.env…`'s, and of one with no dot its folder, for an install writes fifteen of those at once (husky's).
function kindOf(name) {
  const at = name.lastIndexOf('/', name.length - 2) + 1;
  const last = name.slice(at);
  if (last.endsWith('/') || last.startsWith(BY_HAND)) return last;
  return last.includes('.') ? last.slice(last.lastIndexOf('.')) : name.slice(0, at);
}
// From the top down, then by name.
const byPlace = (a, b) => a.depth - b.depth || (a.name < b.name ? -1 : 1);

/**
 * The ignored entries as a Remove lists them (D1): `made`, what an install or a
 * build makes again; the `named` of the others, all of them while they are
 * twenty at most, else up to ten `.env…` and then the rarest kinds first, so
 * that neither stands behind 2,000 object files; and how many are left, by the
 * first folder they stand in, '' for the top.
 */
export function ignoredIn(names) {
  const made = names.filter(one => MADE.test(one)).sort();
  const others = names.filter(one => !MADE.test(one)).map(name => ({ name, depth: name.slice(0, -1).split('/').length })).sort(byPlace);
  if (others.length <= NAMED) return { made, named: others.map(one => one.name), more: [] };
  // Ten of the twenty at most go to these ahead of all: what there is only one of keeps its room.
  const named = others.filter(one => kindOf(one.name).startsWith(BY_HAND)).slice(0, NAMED / 2).map(one => one.name);
  const kinds = new Map();
  for (const one of others) {
    if (named.includes(one.name)) continue;
    const kind = kindOf(one.name);
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(one);
  }
  const left = new Map();
  for (const kind of [...kinds.values()].sort((a, b) => a.length - b.length || byPlace(a[0], b[0]))) {
    const room = NAMED - named.length;
    const shown = kind.length <= room ? kind.length : Math.min(room, OF_MANY);
    kind.forEach(({ name }, at) => {
      if (at < shown) return void named.push(name);
      const folder = name.slice(0, name.slice(0, -1).indexOf('/') + 1);
      left.set(folder, (left.get(folder) ?? 0) + 1);
    });
  }
  return { made, named, more: [...left].map(([folder, count]) => ({ folder, count })).sort((a, b) => b.count - a.count) };
}

// A path with forward slashes, its `.` and `..` parts resolved.
function normal(path) {
  const parts = [];
  const all = slashes(path).split('/');
  for (const [index, part] of all.entries()) {
    if (part === '.' || (part === '' && index > 0)) continue;
    if (part === '..' && parts.length > 1) parts.pop();
    else parts.push(part);
  }
  return parts.join('/') || '/';
}
const isAbsolute = path => /^([a-z]:)?[\\/]/i.test(path);
const joined = (base, path) => normal(isAbsolute(path) ? path : `${slashes(base)}/${path}`);

/**
 * The git folder of the checkout at `root`: its `.git` folder, or where the
 * text of a `.git` file (`gitdir: <dir>`, a linked worktree) points; null when
 * that text is no such line.
 */
export function gitDirOf(dotGitText, root) {
  if (dotGitText === null || dotGitText === undefined) return joined(root, '.git');
  const dir = /^gitdir:\s*(.+?)\s*$/m.exec(dotGitText)?.[1];
  return dir ? joined(root, dir) : null;
}

/**
 * Every FETCH_HEAD of the repository, which git keeps per worktree: the common
 * folder's (named by `<gitdir>/commondir`, relative to the git folder, when that
 * file is there) and each of `<common>/worktrees/*` (D4).
 */
export function fetchHeadPaths({ gitdir, commondir, worktrees }) {
  const common = typeof commondir === 'string' && commondir.trim() !== '' ? joined(gitdir, commondir.trim()) : normal(gitdir);
  return { common, paths: [`${common}/FETCH_HEAD`, ...worktrees.map(name => `${common}/worktrees/${name}/FETCH_HEAD`)] };
}

/**
 * The fetch the Repo card shows, from the FETCH_HEAD files' stats (null for
 * one not there), the newest good time the cockpit kept (a failed fetch empties
 * the file), this session's own fetch, the clock and the fetch shown last: the
 * last good one, a failure since then, and git's words when the failure is this
 * session's (D4, D5). An empty file that is not this session's and younger
 * than the longest a fetch of any cockpit runs is a fetch still running
 * elsewhere (`busyAt`): no failure, and a failure already shown stays, its
 * words too (follow-up F2, D1).
 */
export function fetchFrom(stats, kept, own, now, shown = null) {
  const times = isFull => stats.filter(one => one && Number.isFinite(one.mtimeMs) && (one.size > 0) === isFull).map(one => one.mtimeMs);
  const newest = list => (list.length === 0 ? null : Math.max(...list));
  const goodAt = newest([...times(true), ...(Number.isFinite(kept) ? [kept] : [])]);
  const after = at => Number.isFinite(at) && (goodAt === null || at > goodAt);
  const empty = newest(times(false));
  const failure = own?.failure ?? null;
  const isRunning = own?.isRunning === true;
  const isOwn = failure !== null && after(failure.at) && (empty === null || failure.at >= empty);
  const busyAt = !isOwn && after(empty) && Number.isFinite(now) && now - empty < FETCH_TIMEOUT_MS ? empty : null;
  if (busyAt === null) {
    const failedAt = isOwn ? failure.at : after(empty) ? empty : null;
    return { goodAt, failedAt, busyAt, isRunning, ...(isOwn ? { own: failure } : {}) };
  }
  // While it runs, the newest failure since the last good fetch stays: the one shown, or this session's.
  const stays = [shown && after(shown.failedAt) ? { at: shown.failedAt, own: shown.own ?? null } : null, failure && after(failure.at) ? { at: failure.at, own: failure } : null]
    .filter(one => one !== null)
    .sort((a, b) => b.at - a.at)[0];
  return { goodAt, failedAt: stays?.at ?? null, busyAt, isRunning, ...(stays?.own ? { own: stays.own } : {}) };
}

// The most that the host gives a program, and nobody waits for a fetch. One that is cut brings nothing and the
// next begins anew: one of 33 s, cut at 4 s, brought nothing in two tries (plan 2026-12-22-2352-removing-pressing-showing, D4a).
/** The longest a fetch runs before the cockpit gives it up (D5). */
export const FETCH_TIMEOUT_MS = 10 * 60_000;

/**
 * Why a fetch failed, in git's words: the first line of its error output that
 * is not blank and does not name the askpass path, `fatal: ` or `error: `
 * dropped; or, when `$.process.run` rejected, the clock's answer (D5).
 */
export function fetchWords(result, askpass) {
  if ('rejectedAfterMs' in result) return result.rejectedAfterMs >= FETCH_TIMEOUT_MS ? `no answer in ${FETCH_TIMEOUT_MS / 60_000} minutes` : 'git could not start';
  const line = String(result.stderr ?? '')
    .split(/\r?\n/)
    .map(one => one.trim())
    .find(one => one !== '' && !(askpass && one.includes(askpass)));
  return line === undefined ? `git ended with code ${result.exitCode}` : line.replace(/^(fatal|error): /, '');
}
