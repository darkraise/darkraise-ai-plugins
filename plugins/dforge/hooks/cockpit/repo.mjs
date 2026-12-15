// The Repo card's reading, from what the engine answers: `$.session.repo()`,
// `$.vcs.detect` and `$.vcs.status`. The mod runs no process. `repoName` is
// ported from dflow's hooks/hud/repo.mjs: plugins never import each other.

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
 * `detect` and `status` are undefined until they answer.
 */
export function repoFrom(repo, detect, status) {
  const working = detect && typeof detect === 'object' && !isUnknown(detect) ? detect : null;
  if (repo === null && (detect === null || working === null)) return { repo: null, state: detect === undefined ? 'reading' : 'none' };
  if (detect === null) return { repo: null, state: 'none' };
  const name = repo?.name ?? repoName(repo?.remote ?? working?.remote ?? null, repo?.root ?? working?.root ?? '');
  if (isUnknown(detect) || isUnknown(status)) return { repo: { name }, state: 'untrusted' };
  if (working === null || !status || !Array.isArray(status.changes)) return { repo: { name }, state: 'reading' };
  const counts = Object.fromEntries(CHANGE_STATES.map(state => [state, status.changes.filter(change => change.state === state).length]));
  return {
    repo: { name, branch: working.branch, revision: working.revision, unpublished: Number(status.unpublished) || 0, counts },
    state: null,
  };
}
