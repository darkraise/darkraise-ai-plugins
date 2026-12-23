// The conversation's agents as the mod counts them from the engine's events
// (D19), what the session waits for (D20), and what an idle one does before its
// prompt cache expires: it is woken while work runs, and hands off when its
// owner has not answered. Pure.
import { duration, withoutControls } from './meter.mjs';
import { folderKey, insideOf } from './model.mjs';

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
  const status = new Map(list.map(one => [one?.id, one?.status]));
  return keep(agents, one => one.isWorkflow === true || one.startedAt >= askedAt || (status.has(one.id) && !OVER.includes(status.get(one.id))));
}

/** What the card draws and a run's record keeps: the agents started, the types that were called, the most called first, the tokens of all, and the running ones but a workflow's. */
export function agentTotals({ types, running }) {
  const sum = key => types.reduce((total, one) => total + one[key], 0);
  return {
    count: sum('count'),
    types: types.filter(one => one.count > 0).sort((a, b) => b.count - a.count),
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

/** An agent by what it does, else by its kind. The judges are dforge's own: the name alone says it, seven cells shorter. */
export const agentName = ({ description = '', type }) => nameOf(description) || nameOf(type.replace(/^dforge:/, ''));

// ---- A command's name (plan 2026-12-20-1946-cockpit-bugs, D8) ----

// So much of a command is read for its name.
const READ = 2000;
// A line's end, what parts two commands, or a word with its quoted parts; a quote left open runs to the end.
const TOKEN = /\n|&&|\|\|?|;|(?:"(?:[^"\\]|\\[^])*(?:"|$)|'[^']*(?:'|$)|[^\s"';|])+/g;
const PARTS = new Set(['\n', '&&', '||', '|', ';']);
// What stands before a program, its options and numbers with it.
const BEFORE = new Set(['timeout', 'nohup', 'env', 'command', 'exec', 'sudo', 'nice', 'time', 'if', 'elif', 'while', 'until', 'then', 'do', 'else', '!', '&']);
// What says nothing of the work where another command follows.
const ASIDE = new Set(['cd', 'pushd', 'popd', 'set-location', 'export', 'set', 'unset', 'source', '.', 'for', 'case', 'trap', 'umask', 'echo', 'printf', 'sleep', 'mkdir', 'done', 'fi', 'esac']);
const WORD = /^[A-Za-z][\w:.-]*$/;
const WORDS = 3;

// The commands of a script, each as its words, without the brackets around them and without comments.
function commandsIn(script) {
  const commands = [[]];
  let isComment = false;
  for (const [token] of script.matchAll(TOKEN)) {
    if (token === '\n') isComment = false;
    else if (token.startsWith('#')) isComment = true;
    if (isComment) continue;
    if (PARTS.has(token)) commands.push([]);
    else {
      const word = token.replace(/^[({]+/, '').replace(/[)}]+$/, '');
      if (word !== '') commands.at(-1).push(word);
    }
  }
  return commands;
}

const fileOf = path => path.replace(/^["']|["']$/g, '').split(/[\\/]/).pop();

// A command's words from its program on; none for one that only sets a variable.
function fromProgram(words) {
  let at = 0;
  while (at < words.length) {
    const word = words[at];
    if (BEFORE.has(word)) {
      at += 1;
      while (/^(?:-|\d)/.test(words[at] ?? '')) at += 1;
    } else if (/^[A-Za-z_]\w*=/.test(word)) at += 1;
    else if (/^\$\w+$/.test(word) && words[at + 1] === '=' && WORD.test(words[at + 2] ?? '')) at += 2;
    else return word.startsWith('$') ? [] : words.slice(at);
  }
  return [];
}

// The program and the first words after it: options before them are passed over, and a file's name ends them.
function wordsOf([first, ...rest]) {
  const words = [fileOf(first).replace(/\.(?:exe|cmd|bat)$/i, '')];
  // What the name takes when no word follows: a file that may be an option's value, then an option.
  let file = null;
  let option = null;
  let isAfterOption = false;
  for (const word of rest) {
    if (words.length === WORDS || /^(?:\d*>|<|&)/.test(word)) break;
    const isOption = word.startsWith('-');
    const isPath = !isOption && /[\\/]/.test(word) && WORD.test(fileOf(word));
    if (words.length > 1 && (isPath || !WORD.test(word))) break;
    if (isOption && /^--?[A-Za-z][\w-]*$/.test(word)) option ??= word;
    if (isPath && isAfterOption) file ??= fileOf(word);
    else if (isPath || WORD.test(word)) {
      words.push(fileOf(word));
      if (isPath || /\.\w+$/.test(word)) break;
    }
    isAfterOption = isOption;
  }
  const other = file ?? option;
  return words.length > 1 || other === null ? words : [...words, other];
}

/** A background command's name: the description given with it, else its program and first words, by rule; no model is asked. */
export function shellName({ description, command }) {
  const given = nameOf(description ?? '');
  if (given !== '') return given;
  const programs = commandsIn(String(command ?? '').slice(0, READ)).map(fromProgram).filter(words => words.length > 0 && !ASIDE.has(words[0].toLowerCase()));
  return nameOf(programs.length === 0 ? (command ?? '') : wordsOf(programs[0]).join(' ')) || 'a background command';
}

// ---- A judge at work (plan 2026-12-20-1946-cockpit-bugs, D5, D6) ----

// How long after its start a judge holds the files at most.
const JUDGE_MS = 45 * MINUTE;

/** Whether an agent is one of dforge's judges. */
export const isJudge = agent => /^dforge[:]judge-/.test(agent.type);

/** The judge that reads the checkout now, the one that started first; null for none. */
export const readingJudge = (agents, now) => agents.running.find(one => isJudge(one) && now - one.startedAt < JUDGE_MS) ?? null;

/** A whole path with its `.` and `..` taken out. */
export function plainPath(path) {
  const parts = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '..' && parts.length > 1) parts.pop();
    else if (part !== '.' && part !== '..') parts.push(part);
  }
  return parts.join('/');
}

/** Whether a file has to stay as it is while a judge reads the checkout at `root`: all of it but a work's `evidence/`. */
export function isHeldFile(path, root) {
  const file = insideOf(folderKey(path), root);
  return file !== null && !/^docs\/dforge\/(?:.+\/)?evidence\//.test(file);
}

/** What the session reads when it would change such a file. */
export const readingWords = judge => `dforge: ${judge.type.replace(/^dforge:/, '')} still reads this checkout. Change nothing in it until it has answered; evidence/ is free.`;

// ---- What is left running at a hand-off, a stop or a report (plan 2026-12-20-1946-cockpit-bugs, D7) ----

/** What the session reads, once, when it ends with commands of its own still running: each with its id, name and age. */
export function leftoverText(work, now) {
  const rows = work.map(one => `- ${one.id} · ${nameOf(one.name)} · ${waitAge(now - one.since)}`);
  return [
    'dforge: these commands of yours still run in the background:',
    ...rows,
    'Stop each with TaskStop. For one that has to run on write a line `Stays: <id> — <why>`; dforge stops what no such line names. Your answer stands: do not write it again, a line is enough.',
  ].join('\n');
}

const unmarked = text => withoutControls(String(text)).replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();
const STAYS = /^[\s>*_`-]*(?:\d+[.)][\s*_`]+)?Stays[*_`]*:(.*)$/i;
// What ends a name, and what parts it from its reason.
const ENDS = /^(?:$|[\s,:;.()/–—])/;
const DASH = /\s[–—-]+\s|[:;]\s/;
// A line that names nothing: it says so, or it is the form itself, quoted.
const NAMELESS = /^(?:<(?:(?:its|the|an?)\s)?(?:id|name|command)s?\b[^<>]*>|<\W|[–—-]|(?:none|nothing|n\/a)\b)/i;

// One Stays line's text: the keys it names, why, and the words that name nothing, null when all do.
function readStays(text, keys) {
  const named = [];
  let rest = text;
  const keyAt = said => keys.find(one => said.startsWith(one) && ENDS.test(said.slice(one.length)));
  // The brackets of the form, left round a name.
  const bare = said => said.replace(/^<([^<>]*)>/, '$1');
  for (;;) {
    if (keyAt(rest) === undefined) rest = bare(rest);
    const key = keyAt(rest);
    if (key === undefined) {
      // After a comma, words with no dash behind them are the reason.
      if (named.length > 0 && !DASH.test(rest)) return { named, why: rest, unknown: null };
      return { named, why: '', unknown: rest.split(DASH)[0].trim() };
    }
    named.push(key);
    rest = rest.slice(key.length).trim();
    // The name beside its id.
    const aside = /^\(([^)]*)\)\s*/.exec(rest);
    if (aside !== null) rest = rest.slice(aside[0].length) || aside[1];
    const next = /^(?:,(?:\s*and\b)?|and\b|&)\s*/.exec(rest);
    // After another mark, or none, only what is on the list is a name: the rest is the reason.
    const after = rest.slice(next?.[0].length ?? /^[;/]?\s*/.exec(rest)[0].length);
    if (next === null && keyAt(after) === undefined && keyAt(bare(after)) === undefined) return { named, why: rest, unknown: null };
    rest = after;
  }
}

/**
 * What comes of the commands left running, by the `Stays: <id> — <why>` lines
 * of an answer: the ones `kept`, each with its reason, and the ones to be
 * `stopped`. A line counts by the id or the exact name. When one names nothing
 * on the list nothing is stopped, since what was meant to stay cannot be
 * brought back: all are kept, and `unknown` says what the line named. A command
 * whose id the answer names in other words is kept as well: in doubt it runs on
 * (plan 2026-12-22-2351-runs-and-sessions, D8). What a line of the answer
 * `before` the list named is kept too; its words that name nothing were written
 * without the list and count for nothing.
 */
export function settleLeftover(work, answer, before = '') {
  const keysOf = one => [one.id, unmarked(nameOf(one.name))].filter(key => key !== '');
  // The longest first: a name may begin with another.
  const keys = [...new Set(work.flatMap(keysOf))].sort((a, b) => b.length - a.length);
  const whys = new Map();
  const unknown = [];
  const rows = [before, answer].flatMap((said, n) => String(said).split(/\r?\n/).map(row => ({ row, hasList: n === 1 })));
  for (const { row, hasList } of rows) {
    const text = unmarked(STAYS.exec(row)?.[1] ?? '');
    const read = text === '' ? null : readStays(text, keys);
    if (read === null || (read.named.length === 0 && NAMELESS.test(text))) continue;
    for (const key of read.named) whys.set(key, nameOf(read.why.replace(/^[\s–—:;.-]+/, '').replace(/[\s.]+$/, '')));
    if (read.unknown !== null && hasList) unknown.push(nameOf(read.unknown));
  }
  const words = new Set(String(answer).match(/[\w-]+/g) ?? []);
  const isNamed = one => words.has(one.id) || keysOf(one).some(key => whys.has(key));
  const withWhy = one => ({ ...one, why: keysOf(one).map(key => whys.get(key)).find(why => why !== undefined) ?? '' });
  const isAllKept = unknown.length > 0;
  return { kept: work.filter(one => isAllKept || isNamed(one)).map(withWhy), stopped: work.filter(one => !isAllKept && !isNamed(one)), unknown };
}

/** The rows the owner reads of it; none when nothing was left. */
export function leftoverRows({ kept, stopped, unknown }) {
  const names = work => work.map(one => `${nameOf(one.name)}${one.why ? ` (${one.why})` : ''}`).join(', ');
  return [
    ...unknown.slice(0, 1).map(what => `nothing was stopped: "Stays: ${what}" names nothing on the list`),
    ...(stopped.length === 0 ? [] : [`stopped what was left running: ${names(stopped)}`]),
    ...(kept.length === 0 ? [] : [`left running: ${names(kept)}`]),
  ];
}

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
  const agents = running.map(one => ({ kind: 'agent', name: agentName(one), since: one.startedAt }));
  const waits = isTurnLive ? open.filter(one => now - one.since >= OPEN_MS) : [...agents, ...left];
  if (waits.length === 0) return null;
  return {
    counts: countsOf(waits),
    kept: isTurnLive ? 0 : kept,
    shown: [...waits].sort((a, b) => a.since - b.since).slice(0, NAMED).map(one => ({ kind: one.kind, name: nameOf(one.name), age: waitAge(now - one.since) })),
  };
}

/**
 * What the Shells card names (plan 2026-12-23-0010-cockpit-layout, D2), the
 * longest first: the `work` in the background but the agents, while a turn runs
 * too, and what is `open` in the foreground for ten seconds.
 */
export const shellsOf = ({ work, open }, now) =>
  [...work, ...open.filter(one => now - one.since >= OPEN_MS)]
    .filter(one => kindOf(one.kind) !== 'agent')
    .map(({ kind, name, since }) => ({ kind, name: nameOf(name), since }))
    .sort((a, b) => a.since - b.since);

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

/** What the model is told as it is woken, `idleMs` after the last turn of its own: counts, and no command's text. A server that was forgotten is waited for until a line names it. */
export function wakeText(work, idleMs) {
  const stays = work.every(one => kindOf(one.kind) === 'agent') ? '' : ' A command that is meant to run on, such as a dev server, you name in a line `Stays: <id> — <why>`: nothing waits for it from then on.';
  return `dforge: still waiting after ${Math.round(idleMs / MINUTE)} minutes (${workWords(work)}). This turn only keeps the prompt cache from expiring. Look once whether the work still moves, say so in one line and end the turn. Nobody is here: do not stop, restart, change or commit anything. If it looks stuck, say that.${stays}`;
}

// A fenced block, closed or not, and a code span.
const FENCED = /^ *(`{3,}|~{3,})[\s\S]*?(?:^ *\1[`~]* *$|$(?![\s\S]))/gm;
const CODE = /(`+)[^`][\s\S]*?\1/g;
const ASKS = /[^\s?？](?:？|\?+!*(?=$|[\s)\]"'*_”’».,:;…]))/u;

const withoutCode = text => text.replace(FENCED, '').replace(CODE, 'x');

/** An answer that asks its reader something: a question mark at the end of a word, outside code. */
export const asksOwner = answer => ASKS.test(withoutCode(String(answer)));

// What an answer only quotes, in one line: a test's title, a step's words. An apostrophe opens nothing.
const QUOTED = /"[^"\n]*"|[“„][^“”\n]*[“”]|«[^»\n]*»|(?<![\p{L}\p{N}])['‘][^'‘’\n]*['’](?![\p{L}\p{N}])/gu;

/** Whether an answer that hands off asks something above its last line, the prompt of the next session: nobody reads it there (plan 2026-12-22-2351-runs-and-sessions, D4). */
export function asksAbove(answer) {
  const rows = String(answer).split(/\r?\n/);
  let last = rows.length - 1;
  while (last >= 0 && /^\s*(?:(?:```|~~~).*)?$/.test(rows[last])) last -= 1;
  return ASKS.test(withoutCode(rows.filter((_, index) => index !== last).join('\n')).replace(QUOTED, 'x'));
}

/** What the model is told when its question has stood open for `idleMs`: in chat, or in a dialog that was closed for it. */
export function awayText(idleMs, isDialog) {
  return `dforge: the owner has not answered for ${Math.round(idleMs / MINUTE)} minutes, and the prompt cache expires soon. ${isDialog ? 'The question was closed. ' : ''}Run dforge:handoff now, its part "When the owner is away". If nothing waits for their answer, write nothing and say so in one line.`;
}

/**
 * The Claude sessions of `claude agents --json`, its text or its list, that
 * stand in `folder` or under it, but in no worktree inside it (plan
 * 2026-12-21-2012-worktrees): `id` is the short one that claude attach and
 * claude stop take: a background session's own `id`, which outlives its
 * conversation (each clear gives a new sessionId), else the first eight of
 * `sessionId`. Only this profile's are listed.
 */
export function sessionsIn(agentsJson, folder) {
  let list = agentsJson;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter(one => typeof one?.cwd === 'string' && typeof one.sessionId === 'string' && insideOf(one.cwd, folder) !== null)
    .map(one => ({ id: typeof one.id === 'string' && one.id !== '' ? one.id : one.sessionId.slice(0, 8), sessionId: one.sessionId, kind: String(one.kind ?? ''), status: String(one.status ?? ''), cwd: one.cwd }));
}
