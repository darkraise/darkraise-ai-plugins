import { baseCommit, head, uncommitted } from './repo.mjs';
import { git, matchesAny } from './util.mjs';

// The living docs, the plans and the board.
const living = file => file.startsWith('docs/dflow/') && file.endsWith('.md');

function paths(gate) {
  return Array.isArray(gate?.paths) ? gate.paths.filter(pattern => typeof pattern === 'string' && pattern) : [];
}

// The files a check's result depends on: a gate's `paths`, or without them
// every file but the living docs. A gate that reads those names them.
export function covers(gate, file) {
  const own = paths(gate);
  return own.length ? matchesAny(own, file) : !living(file);
}

// The files that differ between `since` and HEAD, or null when `since` is not
// an ancestor of HEAD: after a rebase the code beneath the change is new too,
// so nothing that passed before it is known to pass now.
export function changedFrom(root, since) {
  if (!since || !git(root, ['merge-base', '--is-ancestor', since, 'HEAD']).ok) return null;
  const files = git(root, ['diff', '--name-only', '--no-renames', '-z', `${since}..HEAD`]);
  return files.ok ? files.stdout.split('\0').filter(Boolean) : null;
}

// A recorded pass still stands when it was of a committed tree and nothing the
// check covers has changed since: not in a later commit, not in the working
// tree. `gate` is null for a check without paths of its own.
export function passHolds(ctx, run, gate, { sha = head(ctx.root), dirty = uncommitted(ctx).map(entry => entry.file), changedOf = since => changedFrom(ctx.root, since) } = {}) {
  if (!run?.ok || run.dirty) return false;
  if (dirty.some(file => covers(gate, file))) return false;
  if (run.sha === sha) return true;
  const changed = changedOf(run.sha);
  return changed !== null && !changed.some(file => covers(gate, file));
}

function sameCommand(run, gate) {
  return Boolean(run) && run.cmd === gate.cmd && (run.green ?? null) === (gate.green ?? null);
}

// Where each configured gate stands at the head commit:
//   held        its last pass still stands
//   unaffected  it names paths, and this branch changes none of them
//   failed      its last run failed
//   due         it has to run
// A gate marked `when: "final"` is left out unless `final` is true. `since`
// is the commit "unaffected" counts from: the branch's base, or at the final
// the programme's, so a gate only an earlier plan's files touch still runs.
export function gateStates(ctx, record, sha = head(ctx.root), { final = false, since } = {}) {
  const dirty = uncommitted(ctx).map(entry => entry.file);
  const base = since ?? baseCommit(ctx.root, ctx.config);
  // Gates that passed together share a commit: one comparison serves them all.
  const seen = new Map();
  const changedOf = since => {
    if (!seen.has(since)) seen.set(since, changedFrom(ctx.root, since));
    return seen.get(since);
  };
  let branch;
  return ctx.config.gates.filter(gate => final || gate.when !== 'final').map(gate => {
    const recorded = record?.gateRuns?.[gate.name];
    const run = sameCommand(recorded, gate) ? recorded : null;
    if (passHolds(ctx, run, gate, { sha, dirty, changedOf })) return { gate, run, state: 'held' };
    if (paths(gate).length && base) {
      branch ??= changedOf(base) ?? false;
      if (branch && ![...branch, ...dirty].some(file => covers(gate, file))) return { gate, run, state: 'unaffected' };
    }
    return { gate, run, state: run && !run.ok ? 'failed' : 'due' };
  });
}

export function settled(entry) {
  return entry.state === 'held' || entry.state === 'unaffected';
}

// What the status and the HUD show. Null until every gate has a result: a
// pass of some gates is not a pass of the gates.
export function gateSummary(states, sha) {
  if (!states.length) return null;
  const failed = states.filter(entry => entry.state === 'failed');
  if (!failed.length && states.some(entry => entry.state === 'due' && !entry.run)) return null;
  const due = states.filter(entry => entry.state === 'due').map(entry => entry.gate.name);
  const runs = states.map(entry => entry.run).filter(Boolean).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return {
    ok: failed.length === 0,
    sha: runs.at(-1)?.sha ?? null,
    stale: due.length > 0 || failed.some(entry => entry.run.sha !== sha || entry.run.dirty),
    failed: failed.map(entry => entry.gate.name),
    due,
  };
}
