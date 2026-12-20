// The conversation's agents as the mod counts them from the engine's events
// (D19), what the session waits for (D20), and what an idle one does before its
// prompt cache expires: it is woken while work runs, and hands off when its
// owner has not answered. Pure.
import { duration, withoutControls } from './meter.mjs';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 3_600_000;
// How long a call in the foreground is open before the session is waiting for it.
const OPEN_MS = 10 * SECOND;
const NAMED = 3;
const NAME = 200;
/** Where the tokens go that no agent the conversation started used: the engine's own forks (compaction, memory). */
const OTHER = 'other';

/** No agent yet: `types` holds the totals by type, `running` an entry for each agent that runs now and no other. */
export const NO_AGENTS = Object.freeze({ types: Object.freeze([]), running: Object.freeze([]) });

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const amount = value => (Number.isFinite(value) && value > 0 ? value : 0);
const listOf = value => (Array.isArray(value) ? value.filter(isRecord) : []);

/** The kept count as read back: the transcript file can be edited, so each field is checked. */
export function agentsFrom(value) {
  const kept = isRecord(value) ? value : {};
  return {
    types: listOf(kept.types)
      .filter(one => typeof one.type === 'string')
      .map(one => ({ type: one.type, count: amount(one.count), input: amount(one.input), cached: amount(one.cached), output: amount(one.output) })),
    running: listOf(kept.running)
      .filter(one => typeof one.id === 'string' && typeof one.type === 'string')
      .map(one => ({ id: one.id, type: one.type, description: String(one.description ?? ''), startedAt: amount(one.startedAt), input: amount(one.input), output: amount(one.output), ...(one.isWorkflow === true ? { isWorkflow: true } : {}) })),
  };
}

// The totals with those of `type` changed, a type not seen before added.
function withType(types, type, change) {
  const none = { type, count: 0, input: 0, cached: 0, output: 0 };
  return types.some(one => one.type === type) ? types.map(one => (one.type === type ? change(one) : one)) : [...types, change(none)];
}

/** An agent that starts, or one that was counted before and runs again. */
export function addAgent(agents, { id, type, description, startedAt, isResumed = false, isWorkflow = false }) {
  if (agents.running.some(one => one.id === id)) return agents;
  return {
    types: withType(agents.types, type, one => ({ ...one, count: isResumed ? Math.max(1, one.count) : one.count + 1 })),
    running: [...agents.running, { id, type, description, startedAt, input: 0, output: 0, ...(isWorkflow ? { isWorkflow } : {}) }],
  };
}

/** One request's tokens, to the agent `id` and its type; `type` is that of an agent that does not run. */
export function addUse(agents, id, { input, cached, output }, type = OTHER) {
  const agent = agents.running.find(one => one.id === id);
  return {
    types: withType(agents.types, agent?.type ?? type, one => ({ ...one, input: one.input + input, cached: one.cached + cached, output: one.output + output })),
    running: agents.running.map(one => (one === agent ? { ...one, input: one.input + input, output: one.output + output } : one)),
  };
}

const keep = (agents, isKept) => {
  const running = agents.running.filter(isKept);
  return running.length === agents.running.length ? agents : { ...agents, running };
};

/** An agent's end: its tokens stay in the totals. */
export const endAgent = (agents, id) => keep(agents, one => one.id !== id);

const OVER = ['completed', 'failed', 'killed', 'idle'];

/**
 * Drops the agents that ended without a word, by the engine's own `list` as it
 * was asked for at `askedAt`: one that started since may not be in it, and a
 * workflow's agents never are.
 */
export function keepRunning(agents, list, askedAt) {
  const status = new Map(list.map(one => [one.id, one.status]));
  return keep(agents, one => one.isWorkflow === true || one.startedAt >= askedAt || (status.has(one.id) && !OVER.includes(status.get(one.id))));
}

/** What the card draws: the agents started, the totals by type, the most input first, and for all, and the running ones but a workflow's. */
export function agentTotals({ types, running }) {
  const sum = key => types.reduce((total, one) => total + one[key], 0);
  return {
    count: sum('count'),
    types: [...types].sort((a, b) => b.input - a.input),
    total: { input: sum('input'), cached: sum('cached'), output: sum('output') },
    running: running.filter(one => one.isWorkflow !== true),
  };
}

// ---- What the session waits for ----

/** "45s", "3m20s", each to the nearest five seconds; from an hour on "1h02m". */
export function waitAge(ms) {
  const seconds = Math.round(Math.max(0, ms) / SECOND / 5) * 5;
  // The minutes in two digits, as the seconds are.
  if (seconds * SECOND >= HOUR) return duration(Math.max(HOUR, ms)).replace(/h(\d)m$/, 'h0$1m');
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`;
}

// A command may be a script: one line of it, without its control characters.
export const nameOf = text => withoutControls(String(text).slice(0, 5 * NAME).replace(/\s+/g, ' ')).trim().slice(0, NAME);

const KINDS = ['agent', 'shell'];
const rank = kind => (KINDS.includes(kind) ? KINDS.indexOf(kind) : KINDS.length);

/** How many of each kind, the agents first, then the shells. */
function countsOf(work) {
  const counts = new Map();
  for (const { kind } of work) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => rank(a) - rank(b));
}

/**
 * What the session waits for, or null: in a turn, the calls of it `open` in
 * the foreground for ten seconds; between turns, the work `left` in the
 * background and the `running` agents, with how often the session was woken
 * meanwhile, `kept`. A question to the owner is no wait. The answer changes
 * only when what is drawn of it does.
 */
export function waitingOf({ isTurnLive, isAsking, open, left, running, kept = 0 }, now) {
  if (isAsking) return null;
  const agents = running.map(one => ({ kind: 'agent', name: one.description || one.type, since: one.startedAt }));
  const waits = isTurnLive ? open.filter(one => now - one.since >= OPEN_MS) : [...agents, ...left];
  if (waits.length === 0) return null;
  return {
    counts: countsOf(waits),
    kept: isTurnLive ? 0 : kept,
    shown: [...waits].sort((a, b) => a.since - b.since).slice(0, NAMED).map(one => ({ kind: one.kind, name: nameOf(one.name), age: waitAge(now - one.since) })),
  };
}

// ---- What only watches (plan 2026-12-20-1505-resume-button, D10) ----

// How the engine describes the watch on an artifact's comments, followed by the artifact's link.
const ARTIFACT_WATCH = 'live updates for artifact ';

/**
 * Whether a background task only watches, so that nothing waits for it: a
 * monitor of an MCP server, or of an artifact's comments. One that runs a
 * command, a CI wait for instance, is work, and so is any the engine says
 * nothing more of.
 */
export function isWatch(task) {
  if (task.type !== 'monitor' || task.command !== undefined) return false;
  return task.server !== undefined || task.tool !== undefined || String(task.description ?? '').startsWith(ARTIFACT_WATCH);
}

/** What the watches look at, in one line; null for none. */
export function watchText(watches) {
  if (watches.length === 0) return null;
  const artifacts = watches.filter(one => String(one.description).startsWith(ARTIFACT_WATCH)).length;
  const names = watches.filter(one => !String(one.description).startsWith(ARTIFACT_WATCH)).map(one => nameOf(one.description || one.tool || one.server));
  const comments = artifacts === 0 ? [] : [`comments on ${artifacts === 1 ? 'an artifact' : `${artifacts} artifacts`}`];
  return [...comments, ...new Set(names)].join(', ');
}

// ---- What an idle session does before its prompt cache expires ----

/** How often a session is woken until its owner writes again. */
export const MOST_WAKES = 3;
// How long before the cache expires.
const AHEAD_MS = 10 * MINUTE;

/**
 * What to do next with an idle session, and when: `wake` it while it waits for
 * `work`, `count` being how often it was woken already, else `handoff` when a
 * question to its owner stands open. Null for neither: only a one-hour `cache`
 * that still holds is worth it, as the engine reports it.
 */
export function idleStep({ work, cache, count, isAsked }, now) {
  const isWaiting = work.length > 0 && count < MOST_WAKES;
  if (!isWaiting && !isAsked) return null;
  if (cache?.ttl !== '1h' || typeof cache.expiresAt !== 'number' || cache.expiresAt <= now) return null;
  return { act: isWaiting ? 'wake' : 'handoff', at: Math.max(now, cache.expiresAt - AHEAD_MS) };
}

// The engine's word for an agent.
const kindOf = kind => (kind === 'subagent' ? 'agent' : kind);

/** The work by kind, in one line: "1 agent, 2 shells". */
export const workWords = work =>
  countsOf(work.map(one => ({ kind: kindOf(one.kind) }))).map(([kind, n]) => `${n} ${kind}${n === 1 ? '' : 's'}`).join(', ');

/** What the model is told as it is woken, `idleMs` after the last turn of its own: counts, and no command's text. */
export function wakeText(work, idleMs) {
  return `dforge: still waiting after ${Math.round(idleMs / MINUTE)} minutes (${workWords(work)}). This turn only keeps the prompt cache from expiring. Look once whether the work still moves, say so in one line and end the turn. Nobody is here: do not stop, restart, change or commit anything. If it looks stuck, say that.`;
}

// A fenced block, closed or not, and a code span.
const FENCED = /^ *(`{3,}|~{3,})[\s\S]*?(?:^ *\1[`~]* *$|$(?![\s\S]))/gm;
const CODE = /(`+)[^`][\s\S]*?\1/g;
const ASKS = /[^\s?？](?:？|\?+!*(?=$|[\s)\]"'*_”’».,:;…]))/u;

/** An answer that asks its reader something: a question mark at the end of a word, outside code. */
export const asksOwner = answer => ASKS.test(String(answer).replace(FENCED, '').replace(CODE, 'x'));

/** What the model is told when its question has stood open for `idleMs`: in chat, or in a dialog that was closed for it. */
export function awayText(idleMs, isDialog) {
  return `dforge: the owner has not answered for ${Math.round(idleMs / MINUTE)} minutes, and the prompt cache expires soon. ${isDialog ? 'The question was closed. ' : ''}Run dforge:handoff now, its part "When the owner is away". If nothing waits for their answer, write nothing and say so in one line.`;
}
