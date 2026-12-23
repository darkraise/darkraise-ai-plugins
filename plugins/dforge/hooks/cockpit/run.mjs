// What an auto run does next, and the words it says it with. Pure: the mod
// hands in what it saw and carries out the answer. The session's own words are
// only ever shown: no prompt holds them.
import { effortText, modelName } from './account.mjs';
import { duration, withoutControls } from './meter.mjs';
import { PLANS_FOLDER, WORK_FOLDER, currentPhase, folderKey, itemsIn, namesNote, phaseWords, pieceName, placeOf, sessionOf, settledPhases, stuckOf, withDrive } from './model.mjs';

/** A running record whose session has not stamped it for this long belongs to a session that is gone. */
export const STALE_MS = 3 * 60_000;
/** How far the session cap lies past the plan: written for an older dforge's reader alone, since no run stops at it (plan 2026-12-18-2202-cockpit-run-stops, D4). */
export const MORE_SESSIONS = 3;
/** How long after each of the first API errors in a row the turn is tried again (D12). */
export const RETRY_WAITS = [1, 5, 15, 30].map(minutes => minutes * 60_000);
/** From there on it is tried once an hour, so often: an outage in the night passes, and so does a 5-hour limit that the figures did not show (plan 2026-12-22-2351-runs-and-sessions, D2). */
const HOUR_MS = 3_600_000;
const HOURLY_TRIES = 6;
const STATES = ['running', 'waiting', 'stopped', 'finished'];
const REASON = 200;
const STATUS_REASON = 100;
const FILES = 100;

export const RETRY = 'Continue.';
export const NUDGE =
  'This is an auto run, and nobody is at the prompt. Finish the step in hand, then end your last message with one of these lines, as dforge:handoff\'s "In an auto run" says: `Continue from <path to the note>: <the next step>.` or `Auto run stopped: <reason>`.';

/** The same while work of the session's own still runs, `what` by its kinds: told to finish, it would hand off, and what it waits for would be stopped with that (plan 2026-12-22-2351-runs-and-sessions, D2). */
export const waitingNudge = what => `${NUDGE} If you still wait for what runs in the background (${what}), say that in one line and end the turn: the run waits for it.`;

export const cutText = (text, length) => (text.length <= length ? text : `${text.slice(0, length - 1)}…`);

/** The sessions a plan still needs, Verify included. */
export function plannedSessions(plan) {
  const { sessions } = plan;
  const current = currentPhase(plan.phases);
  if (current === 'built') return 1;
  // No session read: one a phase still to build, then Verify; a plan with no phases, a build and a Verify.
  if (sessions.length === 0) return (plan.phases?.length ?? 0) === 0 ? 2 : plan.phases.length - settledPhases(plan.phases).length + 1;
  // Phases that wait for an item are still its sessions'.
  const at = sessionOf(sessions, current ?? stuckOf(plan.phases)?.phases[0] ?? null);
  return at === null ? sessions.length : sessions.length - sessions.findIndex(one => one.k === at.k);
}

// What the owner had uncommitted, group by group: from the commit `since` on none of it may stand in a commit of the run (plan 2026-12-22-2350-what-lands, D6). `ownerFiles` is today's list, and forgets a file that a commit took.
const withTheirs = (groups, since, files) => (files.length === 0 ? groups : [...groups, { since, files }]);

/** The same of a record: one from before those were kept has today's list alone. */
export const theirFiles = run => run.theirs ?? withTheirs([], null, run.ownerFiles);

/** The record of a run that starts now, in the session `owner`. `isNewWorktree`: in a worktree just made for its plan, where what is uncommitted came with the set-up or is the owner's. */
export function newRun({ plan, owner, now, planned, phasesDone, head, ownerFiles, isNewWorktree = false }) {
  return {
    plan,
    owner,
    stampedAt: now,
    state: 'running',
    planned,
    cap: planned + MORE_SESSIONS,
    sessions: [{ id: owner, startedAt: now }],
    phasesDone,
    head,
    ownerFiles,
    // What a new worktree's set-up wrote is the build's to commit, as its sessions are told.
    theirs: withTheirs([], head, isNewWorktree ? [] : ownerFiles),
    ...(isNewWorktree && ownerFiles.length > 0 ? { setUp: ownerFiles } : {}),
    retries: 0,
    nudged: false,
  };
}

/** A stored record, checked; null for anything else. A running one whose session is gone reads as stopped. A state that only a later dforge knows is one of a run that goes on (A3.42). */
export function runFrom(value, now) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const isSound =
    typeof value.plan === 'string' &&
    typeof value.owner === 'string' &&
    Number.isFinite(value.stampedAt) &&
    typeof value.state === 'string' &&
    Array.isArray(value.sessions) &&
    Number.isFinite(value.cap) &&
    Number.isFinite(value.planned) &&
    Array.isArray(value.ownerFiles);
  if (!isSound) return null;
  const run = STATES.includes(value.state) ? value : { ...value, state: 'running' };
  const isLive = run.state === 'running' || run.state === 'waiting';
  const isStale = now - run.stampedAt > STALE_MS;
  if (isLive && isStale) return { ...run, state: 'stopped', kind: 'closed' };
  // A wait its session no longer stamps promises nothing: a plain stop (plan 2026-12-18-2202-cockpit-run-stops, D7).
  if (run.state === 'stopped' && run.auto === true && isStale) {
    const { auto, waitsIn, ...plain } = run;
    return plain;
  }
  return run;
}

/** Whether a run is live, or stopped in a way that the cockpit carries on by itself: a limit's wait, a full context (plan 2026-12-18-2202-cockpit-run-stops, D6); false for none. */
export const isUnderWay = run => run !== null && (run.state === 'running' || run.state === 'waiting' || (run.state === 'stopped' && run.auto === true));

/** Whether a stopped run's last turn still runs in the session that holds it, by what that session last said. */
export const isTurnElsewhere = (run, now) => run.state === 'stopped' && run.isTurnOn === true && now - run.stampedAt <= STALE_MS;

/** The usage window that is full, the one that resets last when several are; null when none is. A window whose reset is past at `now` is full no more (D7, F2). */
export function fullLimit(limits, now = -Infinity) {
  const full = limits.filter(one => one.percent >= 100 && !(typeof one.resetsAt === 'number' && one.resetsAt <= now)).sort((a, b) => (b.resetsAt ?? 0) - (a.resetsAt ?? 0));
  return full.length === 0 ? null : { kind: full[0].kind, resetsAt: full[0].resetsAt };
}

// The last two lines of an answer, the last one first, out of the fence, quotes or bold a model may put them in.
function lastLines(answer) {
  const rows = answer.split(/\r?\n/).map(row => row.trim()).filter(row => row !== '' && !/^(```|~~~)/.test(row));
  const bare = row => (row ?? '').replace(/^[`*_]+|[`*_]+$/g, '').trim();
  return [bare(rows.at(-1)), bare(rows.at(-2))];
}

// A hand-off's last line: the prompt of the next session, or what dforge 6.6 and before ended with.
const HANDED = /^(Continue from .*handoff\.md\b|Handoff ready:)/i;
const STOPPED = /^Auto run stopped:\s*(.*)$/;

// Markdown's bold, and not the two stars of a glob.
const BOLD = /(^|[\s(["'])\*\*(?=\S)([^*]*[^\s*])\*\*(?!\w)/g;

/** The prompt that starts the next session: the note's full path, so that it means one file wherever it is pasted (D18), and its first next `step`, whole. */
export function handoffPrompt(note, step) {
  const path = note.replace(/\\/g, '/');
  const words = withoutControls((step ?? '').replace(/\s+/g, ' ')).split(' ').filter(Boolean).join(' ').replace(BOLD, '$1$2');
  return words === '' ? `Continue from ${path}` : `Continue from ${path}: ${words.replace(/\.$/, '')}.`;
}

// PowerShell takes each of these for a quote. Its single ones end a text in single quotes, and Windows PowerShell 5.1 hands a program a text with a plain double one in two.
const SINGLE_QUOTES = /['\u2018\u2019\u201a\u201b]/g;
const DOUBLE_QUOTES = /["\u201c\u201d\u201e]/g;
// No backslash for a quote inside: the answer of a command is drawn as Markdown, which eats it.
const bashQuoted = text => `'${text.replace(/'/g, `'"'"'`)}'`;
const psQuoted = text => `'${text.replace(SINGLE_QUOTES, '$&$&')}'`;
const slashed = path => String(path).replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * What to paste to start a session in `folder`, `args` being the words behind
 * `claude` in a shell's quotes: one line that is the same in both shells, or
 * one for bash and one for PowerShell where a quote needs it, or where this
 * session's `profile` is named: a plain claude may start another one (plan
 * 2026-12-22-2351-runs-and-sessions, D7a).
 */
export function claudeLines(folder, args, profile) {
  const isSame = bashQuoted(folder) === psQuoted(folder) && args(bashQuoted) === args(psQuoted);
  if (!profile && isSame) return [`cd '${folder}'; claude ${args(bashQuoted)}`];
  const dir = profile ? slashed(profile) : null;
  return [
    `cd ${bashQuoted(folder)} && ${dir === null ? '' : `CLAUDE_CONFIG_DIR=${bashQuoted(dir)} command `}claude ${args(bashQuoted)}`,
    `cd ${psQuoted(folder)}; ${dir === null ? 'claude' : `$env:CLAUDE_CONFIG_DIR=${psQuoted(dir)}; claude.exe`} ${args(psQuoted)}`,
  ];
}

/** How a session is told to give `lines`, which follow, at the end of its message. */
export const endingWith = lines => (lines.length === 1 ? 'this line, last and alone in backticks' : 'these two lines, last, each alone in backticks, bash first, then PowerShell');

/** What a session with a profile of its own is told as it loads a skill whose lines to paste start a plain claude (the same D7a). */
export const profileWords = profile =>
  ['This session has a profile of its own. A line to paste that starts `claude` names it, or another account and another cockpit answer there. Give it twice, each alone in backticks, for bash and for PowerShell, with no quote mark of any kind inside the prompt:', ...claudeLines('<folder>', () => "'<prompt>'", profile)].join('\n');

/**
 * The line to paste in the note's own `folder` (plan 2026-12-20-1505-resume-button,
 * D3), said in one row, for a line in the transcript draws no break: one for both
 * shells, or one for each as claudeLines has it. A model reads the step: letters
 * that no shell takes for a quote serve it. A path stays as it is.
 */
export function pasteLine(folder, note, step, profile = null) {
  const plain = (step ?? '').replace(SINGLE_QUOTES, '\u02bc').replace(DOUBLE_QUOTES, '\u02ba');
  const [bash, ps] = claudeLines(folder, quote => quote(handoffPrompt(note, plain)), profile);
  return ps === undefined ? `Paste this: ${bash}` : `Paste this in bash: ${bash} · in PowerShell: ${ps}`;
}

const branchWords = branch => (branch === null ? 'a detached head' : withoutControls(branch));

/** Why a note is not for this checkout (D3), `stands` being noteStands' answer; null when it is. `profile`: this session's own, which the line to paste starts. */
export function standsRefusal(stands, note, step, profile = null) {
  if (stands.kind === 'folder') return `it belongs to another folder. ${pasteLine(stands.folder, note, step, profile)}`;
  if (stands.kind === 'branch') return `it belongs to ${stands.branch === null ? '' : 'branch '}${branchWords(stands.branch)}; this is ${branchWords(stands.now)}.`;
  return stands.kind === 'unknown' ? 'the note does not say which worktree it belongs to.' : null;
}

/** Whether an answer's last line is the prompt for the note at `path`. */
export function hasPrompt(answer, path) {
  const [last] = lastLines(answer);
  return last.includes('Continue from ') && namesNote(last, path);
}

// How an answer ends a session: a stop's own words, null for none, and whether it hands off.
function endOf(answer) {
  const [line, before] = lastLines(answer);
  const isHanded = HANDED.test(line);
  // A stop with the prompt under it is a stop: it waits for the owner.
  const stopped = STOPPED.exec(line) ?? (isHanded ? STOPPED.exec(before) : null);
  return { stop: stopped === null ? null : stopped[1], isHanded };
}

/** Whether an answer ends its session: a hand-off or a stop line (plan 2026-12-20-1946-cockpit-bugs, D7). */
export function isEnding(answer) {
  const { stop, isHanded } = endOf(answer);
  return stop !== null || isHanded;
}

/**
 * The answer that counts of a turn held once for what it left running (D7), or
 * of an ending and the turn it woke: the first, unless only the second stops,
 * or only it hands off.
 */
export function endingOf(first, second) {
  if (endOf(first).stop !== null) return first;
  return endOf(second).stop !== null || (!isEnding(first) && isEnding(second)) ? second : first;
}

// The next session, or a retried or nudged one, would build in a checkout that is not the run's (D16).
const MOVED = { act: 'stop', kind: 'moved' };
const UNREAD = { act: 'stop', kind: 'cockpit', reason: 'its plan could not be read.' };
/** Hand-offs in a row that finish no phase, and Verify's hand-offs without its report, after which a run stops (D5). */
const STILL_SESSIONS = 2;
const VERIFY_SESSIONS = 3;
/** Sessions that one phase may fill: at the third cut inside it the run stops (plan 2026-12-20-2304-handoff-in-time, decision 2). */
const CUT_SESSIONS = 3;
/** Cuts in a row that brought neither a commit nor a file, after which a run stops (the same plan, D8). */
const IDLE_CUTS = 2;
/** The plan's own usage windows: a run waits for their reset by itself, once (D7). A spend limit is never waited out. */
const WAITED = ['five_hour', 'seven_day'];
const CONTEXT_EXCEEDED = 'model_context_window_exceeded';

// What no waiting mends, as the host names a failure (ModelApiError): the first one stops the run, with its cause (plan 2026-12-22-2351-runs-and-sessions, D2, D3).
const HOPELESS = {
  authentication_failed: 'the login has run out or was refused: /login',
  oauth_org_not_allowed: "the login's organization has no access: /login",
  account_on_hold: 'the account is on hold',
  verification_required: 'the account has to be verified first',
  billing_error: 'the account has a billing problem',
  model_not_found: 'its model was not found: /model',
};
/** Why API errors stopped a run, by its `why`. A request the API refuses may be the turn's own: it gets the four waits, and no hour. */
const API_STOPS = { ...HOPELESS, invalid_request: 'the API refuses its request as invalid', outage: 'only API errors for nearly seven hours', alone: 'an API error, and carrying on by itself is off in Settings' };

// A turn that failed on the API: tried again, or the stop that says why it is not.
function failed(run, failure, carriesOn) {
  if (Object.hasOwn(HOPELESS, failure ?? '')) return { act: 'stop', kind: 'error', why: failure };
  const isRefused = failure === 'invalid_request';
  if (!carriesOn) return { act: 'stop', kind: 'error', why: isRefused ? failure : 'alone' };
  const wait = RETRY_WAITS[run.retries] ?? (!isRefused && run.retries < RETRY_WAITS.length + HOURLY_TRIES ? HOUR_MS : undefined);
  return wait === undefined ? { act: 'stop', kind: 'error', why: isRefused ? failure : 'outage' } : { act: 'retry', wait };
}

// A full limit stops the run; it waits for a reset ahead of the plan's own windows, one not taken up already (D7).
function limitStop(run, { kind, resetsAt }, carriesOn) {
  const isWaited = carriesOn && WAITED.includes(kind) && typeof resetsAt === 'number' && !(resetsAt <= (run.takenUp ?? -Infinity));
  return { act: 'stop', kind: 'limit', limit: kind, resetsAt, ...(isWaited ? { auto: true } : {}) };
}

// A full context: once since the last hand-off a fresh session goes on by itself, twice it is the owner's (D8).
const contextStop = (run, carriesOn) => (run.renewed === true || !carriesOn ? { act: 'stop', kind: 'context' } : { act: 'stop', kind: 'context', auto: true });

// A hand-off that moved something: how far the run went (D5). Nothing new is a stop of its own.
function onward(run, seen) {
  if (seen.phasesDone > run.phasesDone) return { act: 'relay' };
  if (seen.isBuilt) {
    const after = (run.after ?? 0) + 1;
    return after >= VERIFY_SESSIONS ? { act: 'stop', kind: 'progress', why: 'verify' } : { act: 'relay', after };
  }
  const still = (run.still ?? 0) + 1;
  return still >= STILL_SESSIONS ? { act: 'stop', kind: 'progress', why: 'still' } : { act: 'relay', still };
}

/**
 * A hand-off that the cockpit asked for inside a phase (plan
 * 2026-12-20-2304-handoff-in-time, D4, D8): it goes on with a commit or a file
 * written, and once with neither. It is no hand-off "that finished no phase":
 * the run counts the cuts of each phase instead. In Verify it is one of its three.
 */
function cut(run, seen) {
  const hasWork = seen.head !== run.head || seen.phasesDone > run.phasesDone || seen.hasWritten === true;
  const idle = hasWork ? undefined : (run.idle ?? 0) + 1;
  if (idle >= IDLE_CUTS) return { act: 'stop', kind: 'progress', why: 'idle' };
  if (seen.isBuilt) {
    const step = onward(run, seen);
    return step.act === 'relay' ? withoutUnset({ ...step, isCut: true, idle }) : step;
  }
  const phase = seen.phase ?? null;
  const n = run.cuts?.phase === phase ? run.cuts.n + 1 : 1;
  if (phase !== null && n >= CUT_SESSIONS) return { act: 'stop', kind: 'progress', why: 'cuts', phase };
  return withoutUnset({ act: 'relay', isCut: true, still: seen.phasesDone > run.phasesDone ? undefined : run.still, idle, cuts: phase === null ? undefined : { phase, n } });
}

// A hand-off goes on with a complete note (D8): told once what it lacks, a session that leaves it so again stops the run, but for a branch or a commit that is not there.
function withNote(run, seen, step) {
  const lacks = seen.lacks ?? null;
  if (step.act !== 'relay' || lacks === null) return step;
  if (run.mended !== true) return { act: 'mend' };
  return lacks.isSoft ? step : { act: 'stop', kind: 'note', reason: cutText(lacks.words, REASON) };
}

/**
 * Where a hand-off stands that must start no next session (plan
 * 2026-12-22-2351-runs-and-sessions, D3): on another branch than the plan
 * names, or, with none named, on the default one with a commit of the run's
 * on it, `before` being the last one ahead of the build. Only the first
 * session of a run that began with nothing built knows that one, for the head
 * of any other may lie past commits of the plan. Null where it may go on, and
 * where Git does not say.
 */
function strayed(run, { branch = null, head }) {
  if (branch === null) return null;
  const { on, plan, isDefault } = branch;
  if (plan !== null) return on === plan ? null : { act: 'stop', kind: 'branch', why: 'away', stray: { on, plan } };
  const isFirst = run.phasesDone === 0 && run.sessions.length === 1;
  return isDefault && run.head !== null && head !== run.head ? { act: 'stop', kind: 'branch', why: 'default', stray: { on, plan, before: isFirst ? run.head : null } } : null;
}

/** Whether a hand-off is one inside its phase (plan 2026-12-20-2304-handoff-in-time, D4): the session was told to stop there, in a phase still in hand or in Verify, and not after all at a phase's end. */
export const isInside = (run, seen) => seen.isCut === true && (seen.isBuilt ? seen.phasesDone === run.phasesDone : (seen.phase ?? null) !== null);

/**
 * What follows a main turn that ended, the session idle (D4): the first rule
 * that fits. `seen` is the turn's ending and what stands beside the plan;
 * its `carriesOn`, whether the owner lets a run go on by itself after a limit,
 * an error or a full context (plan 2026-12-23-0010-cockpit-layout, D19).
 */
export function decide(run, seen) {
  const { carriesOn = true } = seen;
  if (seen.hasReport) return { act: 'finish' };
  // The owner closed its plan while the turn ran (plan 2026-12-20-1946-cockpit-bugs, D4).
  if (seen.isClosed) return { act: 'over' };
  if (seen.reason === 'aborted') return { act: 'stop', kind: 'interrupted' };
  if (seen.reason === 'refusal') return { act: 'stop', kind: 'refused' };
  // A step stopped by a full window, or a request refused at 95 % of it (D8, F5).
  const isFull = seen.stopReason === CONTEXT_EXCEEDED || (seen.reason !== 'answer' && seen.failure === 'invalid_request' && seen.isContextFull);
  if (seen.reason !== 'answer') {
    if (seen.limit !== null) return limitStop(run, seen.limit, carriesOn);
    if (seen.isMoved) return MOVED;
    if (isFull) return contextStop(run, carriesOn);
    return failed(run, seen.failure, carriesOn);
  }
  const { stop, isHanded } = endOf(seen.answer);
  // Phases are left and none can be built (plan 2026-12-22-0422-runs-to-the-end, D2): the next session would find nothing to do.
  const stuck = seen.stuck ?? null;
  const isStuck = { act: 'stop', kind: 'stuck', reason: cutText(stuck ?? '', REASON) };
  // Said by the session itself it is that same stop: a Go on after it is no yes to the item.
  if (stop !== null && stuck !== null && itemsIn(stop).some(n => itemsIn(stuck).includes(n))) return isStuck;
  if (stop !== null) return { act: 'stop', kind: 'session', reason: cutText(withoutControls(stop) || 'it gave no reason', REASON) };
  if (seen.isMoved) return MOVED;
  // What a hand-off is judged by is its plan and what stands beside it.
  if (isHanded && seen.isPlanRead === false) return UNREAD;
  if (isHanded && stuck !== null) return isStuck;
  if (isHanded) {
    const isCut = isInside(run, seen);
    const isOnward = seen.isNoteFresh && (isCut || seen.phasesDone > run.phasesDone || seen.head !== run.head);
    if (!isOnward) return { act: 'stop', kind: 'progress' };
    const step = isCut ? cut(run, seen) : onward(run, seen);
    // Ahead of its note, which would have to name the wrong branch.
    return (step.act === 'relay' ? strayed(run, seen) : null) ?? withNote(run, seen, step);
  }
  if (isFull) return contextStop(run, carriesOn);
  if (seen.isOwnerTurn) return { act: 'wait' };
  return run.nudged ? { act: 'stop', kind: 'lines' } : { act: 'nudge' };
}

// What a record forgets once the run goes on.
const RUNNING = { state: 'running', back: undefined, kind: undefined, why: undefined, stray: undefined, reason: undefined, limit: undefined, resetsAt: undefined, auto: undefined, waitsIn: undefined, stoppedAt: undefined, waitingFor: undefined, isTurnOn: undefined, leftFiles: undefined, phase: undefined, retries: 0, nudged: false };
/** A record without the fields that are undefined. */
export const withoutUnset = record => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

/**
 * What a hand-off leaves in the record of the counts (plan
 * 2026-12-20-2304-handoff-in-time, D8): a phase's cuts stay until it is done,
 * and `cutFiles` goes unless the next hand-off is a cut too.
 */
export const relayed = (run, step) => ({
  still: step.still,
  after: step.after,
  idle: step.idle,
  cuts: step.cuts ?? (step.still === undefined ? undefined : run.cuts),
  cutFiles: step.isCut === true ? run.cutFiles : undefined,
});

/** How many of the things that were done with a run its record keeps. */
const DEEDS = 20;

/** The record with one thing more that was done with the run, and why where that is known: a Go on wipes a stop, and a retry or a nudge leaves no other trace (plan 2026-12-22-2351-runs-and-sessions, D7). */
export const withDeed = (run, { why, ...deed }) => ({
  ...run,
  did: [...(Array.isArray(run.did) ? run.did : []), withoutUnset({ ...deed, why: why ? cutText(withoutControls(why), REASON) : undefined })].slice(-DEEDS),
});

/**
 * The record after a step: decide's, or the owner's `fresh`, `here` and
 * `unstop`. `at` names the new session, the phases and head of a hand-off,
 * from which the next session's own work counts, and `why`, the cause of a
 * step that does not say it itself.
 */
export function advance(run, step, now, at = {}) {
  const base = at.phasesDone === undefined ? {} : { phasesDone: at.phasesDone, head: at.head };
  const stamped = withDeed({ ...run, stampedAt: now, ...base }, { at: now, act: step.act, kind: step.kind, isAuto: step.isAuto, why: at.why ?? step.reason ?? step.why });
  const joined = () => [...run.sessions, { id: at.session, startedAt: now }];
  if (step.act === 'finish') return withoutUnset({ ...stamped, ...RUNNING, state: 'finished' });
  if (step.act === 'stop') {
    const { act, ...why } = step;
    // A stop the cockpit carries on by itself knows when it was made, and a wait the session that stamps it (D6, D7); a full context, that it was renewed (D8).
    const auto = step.auto === true ? { stoppedAt: now, ...(step.kind === 'limit' ? { waitsIn: run.owner } : {}), ...(step.kind === 'context' ? { renewed: true } : {}) } : {};
    // Your own stop drops the plan that was to follow it (D2).
    return withoutUnset({ ...stamped, ...RUNNING, state: 'stopped', ...why, ...auto, ...(step.kind === 'owner' ? { then: undefined } : {}) });
  }
  if (step.act === 'wait') return withoutUnset({ ...stamped, ...RUNNING, state: 'waiting', waitingFor: 'you' });
  if (step.act === 'retry') return { ...stamped, retries: run.retries + 1 };
  // A nudge also ends a wait for the owner: their Go on sends it (D6).
  if (step.act === 'nudge') return withoutUnset({ ...stamped, state: 'running', waitingFor: undefined, retries: 0, nudged: true });
  // Told once what its note lacks, a session is told no second time (plan 2026-12-20-2304-handoff-in-time, D8).
  if (step.act === 'mend') return withoutUnset({ ...stamped, state: 'running', waitingFor: undefined, retries: 0, mended: true });
  if (step.act === 'relay') return withoutUnset({ ...stamped, ...RUNNING, ...relayed(run, step), owner: at.session, sessions: joined(), renewed: undefined, mended: undefined });
  // The owner's Go on: they have looked, so the counts of sessions with nothing done start again (D8b). The cockpit's own keeps them.
  const looked = step.isAuto === true ? {} : { still: undefined, after: undefined, idle: undefined, cuts: undefined, renewed: undefined };
  if (step.act === 'fresh') {
    const cap = run.kind === 'cap' ? run.cap + MORE_SESSIONS : run.cap;
    // A limit is taken up once: the record keeps its reset through the run (D7).
    const taken = step.isAuto === true && run.kind === 'limit' && typeof run.resetsAt === 'number' ? { takenUp: run.resetsAt } : {};
    return withoutUnset({ ...stamped, ...RUNNING, ...looked, ...taken, owner: at.session, sessions: joined(), cap, mended: undefined });
  }
  return withoutUnset({ ...stamped, ...RUNNING, ...(step.act === 'here' ? { ...looked, mended: undefined } : {}) });
}

const FRESH_ONLY = ['context', 'cap', 'progress', 'stuck', 'note', 'closed', 'cleared', 'cockpit', 'moved', 'branch'];

/** How a stopped run can go on (D12): take the stop back, or here, or in a fresh session; null when it is not stopped. */
export function goOn(run, { isTurnRunning, isSessionOpen }) {
  if (run.state !== 'stopped') return null;
  if (isTurnRunning && isSessionOpen && !FRESH_ONLY.includes(run.kind)) return 'unstop';
  return { here: isSessionOpen && !FRESH_ONLY.includes(run.kind), fresh: true };
}

const folderOf = file => (file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : file);

// The owner's files as a prompt names them: past 100, their folders.
function filesText(files) {
  const clean = files.map(withoutControls);
  if (clean.length <= FILES) return clean.join(', ');
  const folders = [...new Set(clean.map(folderOf))];
  const more = folders.length - FILES;
  return `everything uncommitted under ${folders.slice(0, FILES).join(', ')}${more > 0 ? ` and ${more} more folders` : ''}`;
}

// Without a file's name behind it `git commit` takes the whole index along, and each of the others puts back or takes away what lies uncommitted (plan 2026-12-22-2350-what-lands, D6).
const BESIDE_THEM = "List them in the plan's Log and leave them alone: commit your own files by name, `git add -- <files> && git commit -- <files>`, never `-A`, `.` or a folder, and never use `git stash`, `checkout .`, `restore .`, `reset --hard` or `clean` here.";

// `left` is what the stopped session left: where the owner's files are named by their folders, its own in there are named apart.
function ownersLine(files, left = []) {
  const theirs = new Set(files);
  const folders = files.length > FILES ? [...new Set(files.map(folderOf))] : [];
  const own = left.filter(file => !theirs.has(file) && folders.some(folder => isIn(file, folder)));
  const but = own.length === 0 ? '' : ` Not among them: ${own.slice(0, FILES).map(withoutControls).join(', ')}${own.length > FILES ? ` and ${own.length - FILES} more` : ''}, which the last session of this run left.`;
  return `These files have uncommitted changes of the owner's, made outside the run: ${filesText(files)}. ${BESIDE_THEM}${but}`;
}

const isIn = (path, folder) => folder.endsWith('/') && path.startsWith(folder);

/** Whether a changed path is one of these, or in a folder of them. */
export const isPathIn = (path, files) => files.some(one => one === path || isIn(path, one));

/** What is uncommitted `now` and the record names neither as its session's nor as the owner's. */
export function unknownFiles(run, now) {
  const known = [...(run.leftFiles ?? []), ...run.ownerFiles];
  const files = new Set(known);
  const folders = known.filter(path => path.endsWith('/'));
  return now.filter(path => !files.has(path) && !folders.some(folder => isIn(path, folder)));
}

/**
 * A stopped run that goes on: what is uncommitted `now` and was not when its
 * session stopped is the owner's as well (D13). A file that session left half
 * done stays its own, and so does all of it when no list was kept. A file of
 * the owner's with nothing uncommitted any more is free for the run to change.
 * `head`: the checkout's commit, from which on what is theirs now is held
 * against the run's commits.
 */
export function withOwnerEdits(run, now, head = null) {
  // A folder too big to list is named for the files in it: either way it is the same change.
  const isHeld = path => now.some(one => one === path || isIn(path, one) || isIn(one, path));
  const still = run.ownerFiles.filter(isHeld);
  const edited = run.leftFiles === undefined ? [] : unknownFiles(run, now);
  return { ...run, ownerFiles: [...still, ...edited], theirs: withTheirs(theirFiles(run), head, edited) };
}

/** The commit a note was written at: the last part of its `**Where:**` line; null outside Git, or with no such line. */
export function noteHead(text) {
  const where = /^\*\*Where:\*\*(.*)$/m.exec(text ?? '')?.[1] ?? '';
  const parts = where.split(' · ');
  const last = parts.length < 2 ? '' : parts.at(-1).trim();
  return /^[0-9a-f]{7,40}$/i.test(last) ? last : null;
}

/**
 * Whether a stopped run is clean at Go on (plan 2026-12-18-2202-cockpit-run-stops,
 * D3): its note was written at the checkout's head, no phase is marked
 * building, and nothing the run's sessions left is uncommitted beside the
 * owner's files. A note written at today's head is the last word on it.
 */
export function isCleanStop({ note, head, building, leftFiles, ownerFiles }) {
  const at = noteHead(note);
  if (at === null || typeof head !== 'string' || !head.toLowerCase().startsWith(at.toLowerCase())) return false;
  if (building.length > 0 || leftFiles === undefined) return false;
  const folders = ownerFiles.filter(path => path.endsWith('/'));
  return leftFiles.every(path => ownerFiles.includes(path) || folders.some(folder => isIn(path, folder)));
}

/**
 * The run's own rules, on the first row of every fresh prompt (Verify finding F10 of plan
 * 2026-12-19-1336-parallel-bg-sessions): a session that reads no skill file, in a background session under
 * bypassPermissions, has them still.
 */
const DEFERS = "What only the owner can settle is deferred, as dforge:handoff's deferred.md says.";
/** The same with deferring turned off in the settings (plan 2026-12-23-0010-cockpit-layout, D19). */
const STOPS_THERE =
  'The owner turned deferring off, whatever a file of a skill says of it: no step becomes an item. At the first one that only they can settle commit what is built, write the handoff note and end with `Auto run stopped: <what the owner has to do or settle>`.';
export const RUN_RULES =
  `No session of a run pushes, releases or merges into another branch: after the report the cockpit lands the branch as the plan's "Lands by" line says. ${DEFERS} ` +
  'Verify is dforge:verifying, and ends with its report written in the tables of its report-template.md: the cockpit reads them, and lands nothing by a report of another form. A red gate is never made green by asking less of it: no test is loosened, skipped or given a longer limit. One that is wrong is changed with a line in the plan\'s Log that says why.';

// With where the files are that they name: an update leaves the older versions beside this one, and a session that looked for a name on the disk took theirs.
function rulesFrom(skills, defers) {
  const rules = defers ? RUN_RULES : RUN_RULES.replace(DEFERS, STOPS_THERE);
  return skills === null ? rules : `${rules} The skills' files are in \`${skills}\`: read no other version's.`;
}

/** What a run's session hears once the owner has turned deferring off or on since its prompt. */
export const deferWords = defers => `dforge: ${defers ? `the owner turned deferring on again. ${DEFERS}` : STOPS_THERE}`;
/** What goes behind a refusal that speaks of deferring, while that is off. */
export const NOT_DEFERRED = 'Deferring is turned off: where this says to defer, end the run there with `Auto run stopped: <what the owner has to do or settle>`.';

// A command as Markdown shows it whole: one with backticks of its own in two.
const codeOf = text => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);

const ON_ITS_LINES = "Write nothing on the lines of the Approvals: the cockpit counts their uses, and what you found or did goes in the plan's Log.";

// The approved steps a session may still take (plan 2026-12-22-0422-runs-to-the-end, D7), none cut: a part of a command is another command.
function approvedRow(approvals, defers) {
  const owners = defers ? 'is deferred' : "is the owner's";
  if (approvals.length === 0) return `No approved step is left in the plan's Approvals: every destructive or paid step ${owners}, and one that is used up is never repeated. ${ON_ITS_LINES}`;
  const lines = approvals.map(({ n, command, tool, words, times, left }) => {
    const what = command !== null ? codeOf(command) : `the tool ${codeOf(tool)}${words.length === 0 ? '' : ` with ${words.map(codeOf).join(' and ')}`}`;
    const more = left !== null && left < times ? ' more' : '';
    return `line ${n}, ${what}, ${left === null ? 'as often as needed' : left === 1 ? `once${more}` : `${left}${more} times`}`;
  });
  return `Approved in the plan's Approvals and not used up: ${withoutControls(lines.join('; '))}. Run each alone and exactly as it stands there. Every other destructive or paid step ${owners}, and one that is used up is never repeated. ${ON_ITS_LINES}`;
}

// What a plan with no branch hears of the one it is to get (work-folder.md, "Start a build").
const makeBranch = branch =>
  `The plan has no "**Branch:**" line yet, and no file changes before it has one: first take "Start a build" of dforge:using-dforge's work-folder.md. On the default branch it makes \`${branch}\`, switches to it and writes the "**Branch:**" and "**From:**" lines. What a run builds on the default branch itself cannot land as the owner said.`;
// The same once something of it stands on the default branch: by its From line the review finds the whole of it.
const takeAlong = (branch, { on, before }) =>
  `Before anything else, ahead of "Resume": the plan has no "**Branch:**" line, and what is built of it stands on ${on}, the default branch. Make \`${branch}\` from the present commit, switch to it, and write under the plan's "**Approved:**" line \`**Branch:** ${branch}\` and \`**From:** ${on} at ${before === null ? '<the sha7 of the commit before its first one>' : before.slice(0, 7)}\`: what is built comes along and lands with the branch. Leave ${on} as it is.`;
// After a hand-off on another branch: its commits may be on either.
const lookFirst = ({ on, plan }) =>
  `This checkout stood on ${branchWords(on)} as the last session handed off, and the plan is built on ${withoutControls(plan)}: the run stopped for it. Look first where that session's commits are. Those that went to ${branchWords(on)} you bring over with git cherry-pick, and you change nothing on ${branchWords(on)}.`;

// A lock file that the install rewrote is nobody's: called the owner's, the phase that has to change it would wait for them.
const setUpLine = files =>
  `Uncommitted as the run began in this new worktree: ${filesText(files)}. What its set-up wrote (an install, a generator) is the build's: a phase may change it, and commits it then. Any other is the owner's: list it in the plan's Log and leave it alone.`;

// What holds for the whole of a run's session: the approved steps left, where they are known, and whose files are whose.
function heldRows(run, approvals, defers) {
  const atStart = new Set(run.setUp);
  const [setUp, theirs] = [run.ownerFiles.filter(path => atStart.has(path)), run.ownerFiles.filter(path => !atStart.has(path))];
  return [
    ...(approvals === null ? [] : [approvedRow(approvals, defers)]),
    ...(setUp.length === 0 ? [] : [setUpLine(setUp)]),
    ...(theirs.length === 0 ? [] : [ownersLine(theirs, run.leftFiles)]),
  ];
}

/**
 * What a run's session hears after a compaction beside the files to read again
 * (plan 2026-12-22-2351-runs-and-sessions, D6): what held for all of it stood in
 * its first prompt alone. `isAlone`: its owner has not written into its turn.
 */
export function rulesAgain(run, { approvals = null, skills = null, isAlone = true, defers = true } = {}) {
  return [
    `This is an auto run of ${run.plan}${isAlone ? ', and nobody is at the prompt: ask nothing' : ''}. ${rulesFrom(skills, defers)}`,
    ...heldRows(run, approvals, defers),
    "Your last message ends with the note's `Continue from …` line after dforge:handoff, or with `Auto run stopped: <reason>`; the one that follows Verify's report needs neither.",
  ].join('\n');
}

/**
 * The first prompt of a fresh session (D5, D13): from the note, or from the
 * plan when there is none; `isClean`, a stop judged clean at Go on (D3).
 * `approvals`: the approved lines not used up, null where they are not known.
 * `branch`: the one that a plan with no branch is to get, `built` the default
 * branch when phases of it stand there already, and the commit before them.
 * `skills`: the folder of this version's skills. `defers`: false where the
 * owner turned deferring off.
 */
export function freshPrompt(run, note, isClean = false, approvals = null, branch = null, built = null, skills = null, defers = true) {
  const rows = [
    `${note === null ? `Build ${run.plan} as an auto run (dforge:using-dforge; dforge:handoff, "In an auto run").` : `Continue from ${note} as an auto run (dforge:handoff, "Resume" and "In an auto run").`} ${rulesFrom(skills, defers)}`,
  ];
  if (branch !== null) rows.push(withoutControls(built === null ? makeBranch(branch) : takeAlong(branch, built)));
  if (run.state === 'stopped' && run.why === 'away') rows.push(lookFirst(run.stray));
  rows.push(...heldRows(run, approvals, defers));
  if (run.cutFiles !== undefined) rows.push(...cutRows(run, note));
  // Taken back from aside, its own commits end where it was set aside (D2).
  const { back } = run;
  if (run.state === 'stopped' && !isClean) {
    const from = back === undefined ? run.head : back.from;
    const commits = back !== undefined && back.from === back.to ? null : `${from === null ? 'Every commit' : `Commits after ${from}`}${back === undefined ? '' : ` up to ${back.to}`}`;
    rows.push(
      `The last session of this run ended early. ${commits === null ? 'Every uncommitted change is' : `${commits} and every other uncommitted change are`} its work: take them up as dforge:handoff's reconcile.md says, then finish or redo the phase in hand.`,
    );
  }
  if (back !== undefined && back.to !== run.head) {
    rows.push(`This run was set aside at ${back.to}: the commits after it, up to ${run.head}, are another plan's, made meanwhile. They are not its work: build on them as they are.`);
  }
  // The owner's Go on after a stop the session asked for: what it asked is done. Its words stay out, as all the model wrote (D2).
  if (run.state === 'stopped' && run.kind === 'session') rows.push(SESSION_DONE);
  return rows.join('\n');
}

const listed = files => `${files.slice(0, FILES).map(withoutControls).join(', ')}${files.length > FILES ? ` and ${files.length - FILES} more` : ''}`;

// What a session that starts inside a phase hears (plan 2026-12-20-2304-handoff-in-time, D8): the owner's files stand above.
function cutRows({ state, cutFiles: { phase, ours, unknown, isDead } }, note) {
  // A session that died has told nobody what it did: a note, if there is one, is older than its files.
  const whose =
    isDead === true
      ? `Its last session died before it could say which are its own. One that belongs to the phase in hand by the plan's text${note === null ? '' : ', or that the note claims for the run,'} is the run's: take it up, and throw none of it away. Any other is`
      : "The note says which of them are the run's. One it does not claim is";
  const notKnown = unknown.length === 0 ? [] : [`Uncommitted too, and not known whose: ${listed(unknown)}. ${whose} the owner's: list it with theirs in the plan's Log and leave it alone.`];
  // A later session of the run stopped since: what it left is told below.
  if (state === 'stopped') return notKnown;
  const start = `You start inside ${phase === null ? 'Verify' : `phase ${phase}`}: the last session stopped in it at the handoff budget. Before you build, take up what it left as dforge:handoff's reconcile.md says.`;
  return [`${start} ${ours.length === 0 ? "Beside the plan's own files it left no uncommitted file that is surely its own." : `Its uncommitted files, beside the plan's own: ${listed(ours)}.`}`, ...notKnown];
}

const SESSION_DONE = "The owner went on after the stop this run's last session asked for: what it asked of them is done.";

const LANDS_BY = { merge: 'lands by a merge', 'pull request': 'lands by a pull request' };
// How much of the approved steps the line at a start quotes: the run's first prompt, beside it in the transcript, has them whole.
const [STEPS_SAID, STEP_SAID] = [3, 80];

/**
 * What the owner reads once as a run starts (plan 2026-12-22-2351-runs-and-sessions,
 * D7): what it takes for their word, on what it builds, how much of the week's
 * limit is used, and that the checkout is the run's meanwhile. What could not be
 * read is left out. `against`: what keeps its branch from landing by itself as
 * things stand, null for nothing known.
 */
export function startWords({ approvals, landsBy, against = null, model, effort, week }) {
  const steps = (approvals ?? []).map(({ command, tool, left }) => `"${cutText(withoutControls(command ?? tool), STEP_SAID)}"${left === null ? ', as often as needed' : left === 1 ? '' : `, ${left} times`}`);
  const named = [...steps.slice(0, STEPS_SAID), ...(steps.length > STEPS_SAID ? [`and ${steps.length - STEPS_SAID} more`] : [])].join('; ');
  const takes = approvals === null ? null : steps.length === 0 ? 'may take no destructive or paid step' : `may take ${steps.length} approved step${steps.length === 1 ? '' : 's'}: ${named}`;
  const lands = against === null ? LANDS_BY[landsBy] ?? 'lands nothing by itself' : `lands nothing by itself as things stand: ${against}`;
  const builds = model === null ? [] : [`It builds on ${modelName(model)}${effort === null ? '' : ` at ${effortText(effort)}`}`];
  const goes = [...builds, ...(week === null ? [] : [`${Math.round(week)}% of the 7-day limit is used`])].join('; ');
  return `this run ${lands}${takes === null ? '' : against === null ? ` and ${takes}` : `. It ${takes}`}.${goes === '' ? '' : ` ${goes}.`} Leave this checkout alone while it builds.`;
}

/** The first prompt of the attended build the start question's New session starts (D14). */
export const newSessionPrompt = plan => `Build ${plan} (dforge:using-dforge).`;

const PICKS = { 'Auto run': 'auto', 'This session': 'here', 'New session': 'new' };
// Where another plan is being built in the checkout, Not now stands in the place of This checkout (D15).
// Background is a new worktree too, built there by a background session (plan 2026-12-19-1336-parallel-bg-sessions, D1).
const PLACES = { 'This checkout': false, 'New worktree': true, Background: true, 'Not now': null };

/** Background's description, which the cockpit holds and a main checkout's Where gives word for word (D1, D4). */
export const BACKGROUND_WHY =
  "A new worktree, built there by a background session as an auto run to the verification report, with no more questions. Its sessions never push or merge: after the report the branch lands as the plan's line says. They take the recommended option on a choice that is the owner's and report it. It runs in this session's permission mode, never a wider one, and waits at each prompt that mode raises until you answer it in claude attach; under bypassPermissions only its rules stop a deletion.";

/** The cockpit's line under dforge:planning: what it carries out, and the one description a dialog is sent back for (plan 2026-12-20-1946-cockpit-bugs, D9). */
export const PLANNING_LINE = `The dforge cockpit is on in this session: it carries out \`Auto run\` and \`New session\`, and when the turn that made a worktree ends it starts \`Background\`'s session there or moves this session into a \`New worktree\`. In a main checkout \`Where\` also offers \`Background\`, with this description, word for word: "${BACKGROUND_WHY}"`;

const isBackground = option => labelOf(option?.label ?? '') === 'Background' && String(option?.description ?? '').replace(/\s+/g, ' ').trim() === BACKGROUND_WHY;
// A model adds "(Recommended)" to the option it puts first, as its tool tells it to.
const labelOf = label => String(label).replace(/\s*\(Recommended\)\s*$/i, '').trim();
const pickOf = label => PICKS[labelOf(label)];

const buildQuestion = input => input?.questions?.find(one => one.header === 'Build' && one.options?.every(option => pickOf(option.label) !== undefined));
// Whether the second question, where to build, was answered with a worktree (D16): false when it was not asked, null for Not now, undefined for words of the owner's own.
function isWorktreePicked(input, result) {
  const asked = input.questions.find(one => one.header === 'Where');
  return asked === undefined ? false : PLACES[labelOf(result.answers[asked.question])];
}
// An answer the dialog gave itself, or one that only opens a follow-up, is no pick.
const isAnswered = result => Boolean(result?.answers) && result.afkTimeoutMs === undefined && !result.followUp;

// A plan's path in either layout, at the end of one that may begin anywhere.
const PLAN_PATH = /^(?:.*\/)?(docs\/dforge\/(?:plans\/[^/]+\.md|(?:work|plans)\/(?!\.+\/)[^/]+\/plan\.md))$/;

/**
 * A plan by its path as it was written, for the checkout at `root` (plan
 * 2026-12-20-1946-cockpit-bugs, D10): its path from a checkout's root, and the
 * folder that names another checkout; null for this one. Null for a path that
 * is no plan's.
 */
export function planAt(path, root) {
  const whole = path.replace(/\\/g, '/');
  const plan = PLAN_PATH.exec(whole)?.[1];
  if (plan === undefined) return null;
  const folder = slashed(whole.slice(0, -plan.length));
  const isHere = folder === '' ? whole === plan : folder === '.' || folderKey(withDrive(folder, root)) === folderKey(root);
  return { plan, folder: isHere ? null : folder || '/' };
}

/** Why a plan of another checkout does not start in this one. */
export const elsewhereWords = (path, folder) => `${withoutControls(path)} belongs to ${withoutControls(folder)}: start it there.`;

/**
 * What the owner picked in the start question (D14): an auto run or a new
 * session, the plan, and whether in a new worktree; null for this session, for any other question, for
 * words of their own, and for an answer the dialog gave itself.
 */
export function startPick(input, result) {
  const asked = buildQuestion(input);
  if (asked === undefined || !isAnswered(result)) return null;
  const path = /^How should [`"']?(.+?)[`"']? be built\?$/.exec(asked.question.trim())?.[1].replace(/\\/g, '/');
  const plan = path === undefined ? undefined : PLAN_PATH.exec(path)?.[1];
  const pick = pickOf(result.answers[asked.question]);
  const isWorktree = isWorktreePicked(input, result);
  if (plan === undefined || pick === undefined || pick === 'here' || typeof isWorktree !== 'boolean') return null;
  return { pick, plan, isWorktree };
}

/**
 * The pick in a question about building a plan that startPick could not read,
 * its words or options not the skill's: the model has ended its turn on it, so
 * the owner is told. Null when there is none.
 */
/** The plan a pick of Background in a Where question is for (D1, D4): nothing starts here; null for any other answer. */
export function backgroundPick(input, result) {
  const where = input?.questions?.find(one => one.header === 'Where');
  if (where === undefined || !isAnswered(result) || labelOf(result.answers[where.question] ?? '') !== 'Background') return null;
  return questionPlan(input);
}

/**
 * The plan a pick of New worktree in a Where question is for (D2), Where asked
 * alone as dforge:planning §5 asks it: this session moves in at the turn's
 * end. Null for any other answer.
 */
export function worktreePick(input, result) {
  const where = input?.questions?.find(one => one.header === 'Where');
  if (where === undefined || !isAnswered(result) || labelOf(result.answers[where.question] ?? '') !== 'New worktree') return null;
  return questionPlan(input);
}

// The modes a background session's line takes as they are; any other, or none, is manual: never wider than this session's (D3).
const LINE_MODES = new Set(['acceptEdits', 'auto', 'bypassPermissions']);
const pieceOf = plan => (plan.endsWith('/plan.md') ? plan.split('/').at(-2) : plan.split('/').at(-1).replace(/\.md$/, ''));
const BACKGROUND_SAID =
  "dforge: nothing starts in this session. Unless a part this plan's design says it Depends on has no report (dforge:planning's background.md), make the worktree as worktree.md says, steps 1-4, then end your message with";

/** What the model reads after a Background pick (D2, D4): the line that starts the plan's background session in its worktree, or the two of claudeLines. */
export function backgroundWords({ mainRoot, plan, mode, profile }, said = BACKGROUND_SAID) {
  const piece = pieceOf(plan);
  const worktree = `${slashed(mainRoot)}/.claude/worktrees/${piece}`;
  // The plan's whole path: a `cd` that failed starts nothing in another folder (plan 2026-12-20-1946-cockpit-bugs, D10).
  const [, bg, name, , flag, wide, prompt] = backgroundArgv({ piece, mode, plan: `${worktree}/${plan}` });
  const lines = claudeLines(worktree, quote => `${bg} ${name} ${quote(piece)} ${flag} ${wide} ${quote(prompt)}`, profile);
  const named = profile
    ? `, the profile too: this session's is ${slashed(profile)}, which the lines start; a plain claude may start another profile, and the run with it; claude agents, claude attach and claude stop too need that profile, set as the lines set it`
    : '';
  return [`${said} ${endingWith(lines)}, and say the rest as background.md says${named}.`, ...lines].join('\n');
}

/**
 * The call that starts a plan's background session in its worktree (plan
 * 2026-12-21-2012-worktrees, D1), run with the worktree as its folder: the
 * same as the line backgroundWords gives. `plan` is the plan's path there.
 */
export const backgroundArgv = ({ piece, mode, plan }) => ['claude', '--bg', '--name', piece, '--permission-mode', LINE_MODES.has(mode) ? mode : 'manual', `/dforge:cockpit run ${plan}`];

// A Close prompt's landings (worktree.md, "Close it"), by their key (D4).
const LANDINGS = { merge: 'merge', pr: 'pull request, before the push', 'pr-merged': 'pull request, merged' };

/**
 * The prompt that lands a plan from the main checkout: `planPath` is the plan's
 * absolute path where it was built. `rules`: landing.md's whole path, since a
 * session that was cleared looks for the name on the disk and may take another
 * version's. `isAfterRun`: the cockpit sends it by itself (plan
 * 2026-12-22-0422-runs-to-the-end, D8). `moved`: the default branch, when it has
 * commits that the plan's lacks, so that this turn lands nothing (D9). `branch`:
 * the plan's own, for a plan of this checkout that stands on another now, where
 * its file may be missing (D11).
 */
export const landingPrompt = (planPath, landing, { rules = null, isAfterRun = false, moved = null, branch = null } = {}) =>
  [
    `Close ${planPath}: ${LANDINGS[landing]}.`,
    ...(isAfterRun ? [`The cockpit sent this after the auto run's report, and nobody is at the prompt. Read \`${rules}\` (dforge:verifying's landing.md) first, then land the branch as it says.`] : []),
    ...(moved === null ? [] : [`${withoutControls(moved)} has commits that the plan's branch lacks: in this turn bring the branch up to date, as §2 there says, and land nothing.`]),
    ...(branch === null ? [] : [`The plan is on its branch ${withoutControls(branch)}, and this checkout stands on another: go there first, as §1 of \`${rules}\` (dforge:verifying's landing.md) says.`]),
  ].join('\n');

/** What the session of a landing is asked, once, when its message or the plan does not say how it ended (plan 2026-12-22-0422-runs-to-the-end, D12). */
export const landingAsk = (planPath, rules) =>
  `The landing of ${planPath} ended without one of the four last lines of §4 of \`${rules}\` (dforge:verifying's landing.md), or without the line that goes with it in the plan. Look at what was done and finish what is half done, as that file says; nobody is at the prompt. Then end with that line alone.`;

/**
 * The plan and landing of a Close prompt that merges into the main checkout
 * (D6), by its first line; null for any other text, and for `leave the branch`.
 */
export function closeOf(text) {
  const found = /^Close\s+(.+?):\s+(merge|pull request, before the push|pull request, merged)\.?$/.exec(String(text ?? '').trim().split(/\r?\n/, 1)[0].trimEnd());
  if (found === null) return null;
  const plan = found[1].trim().replace(/^(['"`])(.*)\1$/, '$2').replace(/\\/g, '/');
  const landing = Object.keys(LANDINGS).find(key => LANDINGS[key] === found[2]);
  return PLAN_PATH.test(plan) ? { plan, landing } : null;
}

/** `/dforge:cockpit run <plan>`'s plan (D5), its path as it was written: planAt says whose it is. Undefined for other words, null for a path that is no plan's. */
export function runPlanOf(args) {
  const found = /^run\s+(.+)$/s.exec(String(args ?? '').trim());
  if (found === null) return undefined;
  const path = found[1].trim().replace(/^(['"`])(.*)\1$/, '$2').replace(/\\/g, '/');
  return PLAN_PATH.test(path) ? path : null;
}

export function missedPick(input, result) {
  if (!isAnswered(result) || startPick(input, result) !== null || isWorktreePicked(input, result) === null) return null;
  for (const one of input?.questions ?? []) {
    const pick = pickOf(result.answers[one.question]);
    if ((pick === 'auto' || pick === 'new') && (one.header === 'Build' || [PLANS_FOLDER, WORK_FOLDER].some(folder => String(one.question).includes(folder)))) return pick;
  }
  return null;
}

/** What a plan built elsewhere answers to a start from this checkout (UX-1, UX-8); null for one built here. */
export function standsWords({ stands, worktree, branch = null, path }) {
  if (stands === 'gone') return `Its worktree is gone: say Continue ${pieceName(path)}.`;
  if (stands !== 'elsewhere') return null;
  return branch === null ? `Built in ${worktree}: start it there.` : `Built on ${withoutControls(branch)}: start it there.`;
}

// What a second start in a checkout is refused with (U3): `blocker` is the title of the plan being built in it.
const BLOCKED = ' is being built in this checkout. Build this one in a worktree, or finish or close that one first.';
const blockedWords = blocker => (blocker === null ? null : `"${withoutControls(blocker)}"${BLOCKED}`);

/** That the plan is on in Codex, by its Run line. */
export const codexSays = line => `the plan's Run line says "${withoutControls(line)}"`;

/**
 * What a press beside an auto run of the plan in Codex is refused with (plan 2026-12-22-2340-where-data-lives, D13): `line`, the plan's
 * own Run line. Nothing stamps it, so one that a dead session left stands for good, and the next press goes all the same.
 * `isResume`: in the words of a Resume.
 */
export const codexWords = (line, isResume = false) => `${isResume ? 't' : 'T'}${codexSays(line).slice(1)}. If that run is over, press again to ${isResume ? 'resume' : 'start'} all the same.`;

/** A refusal as the pane and the command say it: a second start, and one beside Codex, also name what did not happen (U3). */
export const refusalWords = why => (why.endsWith(BLOCKED) || why.startsWith("The plan's Run line") ? `Auto run not started: ${why}` : why);

/** Why no session can build a plan here, however it is started; null when one can. */
export const cannotBuild = plan => (plan.isClosed ? 'It is closed.' : (standsWords(plan) ?? blockedWords(plan.blocker ?? null)));

/**
 * Why a first auto run cannot start on a plan, in the command's words (UX-1);
 * null when it can. `building` is the phases marked so: a run would take the
 * half-built files for the owner's (D5).
 */
export function cannotRun({ isTerminal, path, approved, isClosed, hasReport, building, stands, worktree, branch = null, blocker = null }) {
  if (!isTerminal) return 'Only in the terminal.';
  const why = cannotBuild({ isClosed, stands, worktree, branch, path });
  if (why !== null) return why;
  if (approved === null) return 'Not approved.';
  if (hasReport) return 'It has a report.';
  if (blocker !== null) return blockedWords(blocker);
  if (building.length === 0) return null;
  const words = phaseWords(building);
  const [are, them] = building.length === 1 ? ['is', 'it'] : ['are', 'them'];
  return `${words[0].toUpperCase()}${words.slice(1)} ${are} half built: finish ${them}, or say Continue ${pieceName(path)}.`;
}

const MODES = { plan: 'Plan mode cannot build.', dontAsk: 'dontAsk mode denies what needs a prompt.' };

/** Why the permission mode refuses a run (D10); null when it does not. */
export const modeRefusal = mode => (Object.hasOwn(MODES, mode ?? '') ? `${MODES[mode]} Change it with shift+tab, then ask again.` : null);

/** Whether a changed path is a folder the plan is in: git names an untracked folder, not what it holds. */
export const holdsPlan = (path, plan) => plan.startsWith(`${path.replace(/\/$/, '')}/`);

/** The files with uncommitted changes, the plan and its piece's own files aside: the sessions write those (D13). */
export function ownerFilesOf(changes, plan) {
  const { folder, isOld } = placeOf(plan);
  const own = isOld ? plan.replace(/\.md$/, '.') : `${folder}/`;
  return (changes ?? []).map(one => one.path).filter(path => path !== plan && !path.startsWith(own));
}

const KINDS = {
  session: 'something the session left to the owner, who has seen it',
  interrupted: 'an interruption',
  refused: 'a refusal',
  limit: 'a usage limit',
  error: 'an API error',
  lines: 'a turn that ended without either of the two lines',
  owner: 'the owner',
};

/** The prompt that goes on in the stopped session; `edits` is what the owner changed since. */
export function herePrompt(run, edits = []) {
  const line = `Go on with the auto run. What stopped it was: ${KINDS[run.kind] ?? 'unknown'}.`;
  return edits.length === 0 ? line : `${line}\n${ownersLine(edits, run.leftFiles)}`;
}

const LIMITS = { five_hour: '5-hour limit', seven_day: '7-day limit' };
const WAITS = { 'permission prompt': 'a permission prompt is open', 'input needed': 'it asked a question', you: 'you are talking in its session' };
// Where the owner talks in the run's session, the run waits for their word (D6).
const TALKING = 'dforge auto run waits: you are talking in its session · type go on, or press a in the cockpit';
const STOPS = {
  interrupted: 'its turn was interrupted',
  refused: 'the model refused the turn',
  context: 'its context is full',
  error: 'five API errors in a row',
  lines: 'a session ended without saying why',
  progress: 'a session handed off with nothing new',
  cap: 'it reached its last allowed session',
  closed: 'its session closed',
  cleared: 'its conversation was cleared',
  cockpit: 'the cockpit could not start its next step',
  moved: "its session left the run's checkout",
  branch: "a session handed off on another branch than the plan's",
  owner: 'by you',
};

// Which progress stop it was (D5).
const PROGRESS = { still: 'two sessions in a row finished no phase', verify: 'Verify handed off three times without its report', idle: 'two sessions in a row stopped inside a phase and wrote nothing' };

// Where a hand-off stood that stopped the run (plan 2026-12-22-2351-runs-and-sessions, D3).
const strayWords = ({ on, plan }) => (plan === null ? `its commits stand on ${branchWords(on)}, and the plan has no Branch line` : `the checkout is on ${branchWords(on)}, and the plan is built on ${withoutControls(plan)}`);

const limitName = run => LIMITS[run.limit] ?? 'usage limit';

/** Why a run stopped, in one line; a limit counts down to its reset. */
export function stopWords(run, now) {
  if (run.kind === 'session' || run.kind === 'stuck') return run.reason;
  if (run.kind === 'note') return `its handoff note lacks ${run.reason}`;
  if (run.kind === 'progress' && run.why === 'cuts') return `phase ${run.phase} filled three sessions`;
  if (run.kind === 'progress' && Object.hasOwn(PROGRESS, run.why ?? '')) return PROGRESS[run.why];
  if (run.kind === 'error' && Object.hasOwn(API_STOPS, run.why ?? '')) return API_STOPS[run.why];
  if (run.kind === 'branch' && run.stray) return strayWords(run.stray);
  if (run.kind === 'cockpit' && run.reason) return `${STOPS.cockpit}: ${run.reason.replace(/\.$/, '')}`;
  if (run.kind !== 'limit') return STOPS[run.kind] ?? 'unknown';
  const name = limitName(run);
  if (typeof run.resetsAt !== 'number') return `${name} reached`;
  if (run.resetsAt <= now) return `${name} reached, has reset`;
  return `${name} reached, resets in ${duration(run.resetsAt - now) || 'under a minute'}`;
}

// The way on that every stop but yours and a wait shows (plan 2026-12-18-2202-cockpit-run-stops, D1).
const WITH_RUN = 'go on with /dforge:cockpit run';
// By their commands, which are heard in every seat: the card has the key of its own button alone.
const KEYS = '/dforge:cockpit run · Dismiss: /dforge:cockpit stop';
const WAY = `Go on: ${KEYS}`;
// The two stops of `branch` ask something of the owner first, or of the next session (plan 2026-12-22-2351-runs-and-sessions, D3).
const isAway = run => run.kind === 'branch' && run.why === 'away';
// A run whose phases wait for an item stops again until its owner has said what becomes of that.
const decideWords = run => (run.kind === 'stuck' ? `say what you decide on ${run.reason.split(/ needs? /).at(-1)}, then ` : '');
const goOnWords = run => (isAway(run) ? ` · switch to ${withoutControls(run.stray.plan)}, then ${WITH_RUN}` : ` · ${decideWords(run)}${WITH_RUN}`);
const strayRow = (run, why) =>
  isAway(run)
    ? { why, way: `Switch to ${withoutControls(run.stray.plan)}, then go on: ${KEYS}` }
    : { why: `${why} To build on there, write **Branch:** ${branchWords(run.stray.on)} under the plan's Approved line first.`, way: `Go on, and the next session makes the plan's branch from them: ${KEYS}` };
/** The row under a later hand-off while the run in the checkout stays stopped (D1). */
export const EARLIER = `Auto run stopped earlier. Go on with it: ${KEYS}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = n => String(n).padStart(2, '0');

/** The local clock time of `at`, with its day when that is not the day of `now`: a transcript row does not change. */
export function clockWords(at, now) {
  const when = new Date(at);
  const time = `${two(when.getHours())}:${two(when.getMinutes())}`;
  return new Date(now).toDateString() === when.toDateString() ? time : `${DAYS[when.getDay()]} ${time}`;
}

/**
 * The row a stop leaves in the transcript (D1): why, empty where the session's
 * own line says it, and the way on; null for none: a clear or a closed session,
 * whose conversation is gone, and a stop the cockpit carries on by itself, but
 * for a limit's wait. `root` is the run's checkout.
 */
export function stopRow(run, now, root) {
  if (run.state !== 'stopped' || run.kind === 'cleared' || run.kind === 'closed') return null;
  if (isLimitWait(run)) return { why: `Auto run waits for the ${limitName(run)}: it goes on by itself at ${clockWords(run.resetsAt, now)}, unless you type here.`, way: 'Go on now: /dforge:cockpit run · Stop: /dforge:cockpit stop' };
  if (run.auto === true) return null;
  if (run.kind === 'owner') return { why: '', way: 'Auto run stopped by you. Go on: /dforge:cockpit run' };
  if (run.kind === 'session') return { why: '', way: WAY };
  // A limit's countdown would be wrong a minute later.
  const why = `Auto run stopped: ${run.kind === 'limit' ? `${limitName(run)} reached` : stopWords(run, now)}.`;
  if (run.kind === 'branch' && run.stray) return strayRow(run, why);
  if (run.kind === 'stuck') return { why, way: `First ${decideWords(run)}go on: ${KEYS}` };
  return { why, way: run.kind === 'moved' ? `Go on from ${withoutControls(root)}: /dforge:cockpit run` : WAY };
}

/** The line at a start with the pane closed for the stopped run of this checkout, `title` its plan's: where nothing can go on, on the desktop, the pane shows it. */
export function stoppedWords(run, title, now, isTerminal) {
  // A limit's countdown would be wrong a minute later.
  const why = run.kind === 'owner' ? ' by you' : `: ${cutText(run.kind === 'limit' ? `${limitName(run)} reached` : stopWords(run, now), STATUS_REASON)}`;
  return `the auto run of "${title}" stopped${why}${isTerminal ? goOnWords(run) : ' · /dforge:cockpit shows it'}`;
}

/** Whether a stopped run waits for a usage limit's reset, to go on by itself (D7). */
export const isLimitWait = run => run.state === 'stopped' && run.kind === 'limit' && run.auto === true && typeof run.resetsAt === 'number';

/** A wait's two halves: what it waits for, and when it goes on (D7). */
export const limitWaitWords = (run, now) => [`waits for the ${limitName(run)}`, `goes on by itself in ${duration(run.resetsAt - now) || 'under a minute'}`];

/** The line the owner reads once a limit has reset and the run is theirs to go on with (D7). */
export const resetWords = run => `The ${limitName(run)} has reset: go on with /dforge:cockpit run`;

/** What a waiting run waits for. */
export const waitWords = run => WAITS[run.waitingFor] ?? 'a dialog is open';

/** What a run that tries again after an API error says, `retryAt` the time it does. */
export const retryWords = (retryAt, now) => `API error, tries again in ${duration(retryAt - now + 1000) || 'under a minute'}`;

/** "session 2 of 3", or "session 4 (3 planned)" past the plan. */
export function sessionWords(run) {
  const n = run.sessions.length;
  return n <= run.planned ? `session ${n} of ${run.planned}` : `session ${n} (${run.planned} planned)`;
}

export const choiceWords = n => `${n} ${n === 1 ? 'choice' : 'choices'}`;

/** The line under the prompt while a run exists; `retryAt` is when it tries again after an API error; `then` the title of the plan kept to follow a stopped one; `waits`, what work its last turn left holds the next step, and `by` when it goes on all the same (plan 2026-12-20-1505-resume-button, D14). */
export function statusText(run, choices, now, retryAt = null, then = null, waits = null) {
  if (run.state === 'waiting') return run.waitingFor === 'you' ? TALKING : `dforge auto run waits for you: ${waitWords(run)}`;
  const follows = then === null ? '' : ` · then "${withoutControls(then)}"`;
  if (isLimitWait(run)) return `dforge auto run ${limitWaitWords(run, now).join(' · ')}`;
  if (run.state === 'stopped') return run.kind === 'owner' ? `dforge auto run stopped by you${follows}` : `dforge auto run stopped: ${cutText(stopWords(run, now), STATUS_REASON)}${follows}${goOnWords(run)}`;
  if (run.state === 'finished') return `dforge auto run finished${choices > 0 ? ` · ${choiceWords(choices)} made for you, in the report` : ''}`;
  // To the next full minute: what it says is the latest.
  if (waits !== null) return `dforge auto run waits for ${waits.what} · goes on by ${clockWords(Math.ceil(waits.by / 60_000) * 60_000, now)} at the latest`;
  if (retryAt !== null) return `dforge auto run · ${retryWords(retryAt, now)}`;
  return `dforge auto run · ${sessionWords(run)}${choices > 0 ? ` · ${choiceWords(choices)}` : ''}`;
}

// The Build question, checked before the owner sees it (plan 2026-12-18-1153-auto-run-start, D1).
const START_PICKS = ['auto', 'new'];
const PLAN_IN = /docs\/dforge\/(?:plans\/[^/\s`"'*]+\.md|(?:work|plans)\/(?!\.+\/)[^/\s`"'*]+\/plan\.md)/;
const namesPlan = one => PLAN_IN.test(String(one.question ?? '').replace(/\\/g, '/'));
// Where, asked first and alone, is a start dialog too (plan 2026-12-19-1044-multi-plan-skills, D3).
const isStartDialog = input => (input?.questions ?? []).some(one => one.header === 'Build' || (one.header === 'Where' && namesPlan(one)) || (one.options ?? []).some(option => START_PICKS.includes(pickOf(option.label))));

/** The plan a start dialog names, anywhere in its questions; null for any other dialog, and for one that names none. */
export function questionPlan(input) {
  if (!isStartDialog(input)) return null;
  for (const one of input.questions) {
    const found = PLAN_IN.exec(String(one.question ?? '').replace(/\\/g, '/'));
    if (found) return found[0];
  }
  return null;
}

// A whole path before a plan's, up to its checkout's root: a folder's name may hold a space.
const FOLDER_BEFORE = /(?:^|[\s`"'*(])((?:[A-Za-z]:)?\/[^`"'*\n]*)\/$/;

/** The folder a start dialog names its plan in (D10), as it stands there; null when its path is not whole, or it names none. */
export function askedFolder(input) {
  for (const one of isStartDialog(input) ? input.questions : []) {
    const text = String(one.question ?? '').replace(/\\/g, '/');
    const found = PLAN_IN.exec(text);
    if (found !== null) return FOLDER_BEFORE.exec(text.slice(0, found.index))?.[1] ?? null;
  }
  return null;
}

// Whether startPick reads the dialog, whatever is picked in it.
function isReadable(input) {
  const asked = buildQuestion(input);
  const path = asked && /^How should [`"']?(.+?)[`"']? be built\?$/.exec(asked.question.trim())?.[1].replace(/\\/g, '/');
  if (!path || !PLAN_PATH.test(path)) return false;
  const where = input.questions.find(one => one.header === 'Where');
  return where === undefined || (where.options ?? []).every(option => Object.hasOwn(PLACES, labelOf(option.label)));
}

const quoted = labels => labels.map(label => `"${label}"`).join(labels.length === 2 ? ' and ' : ', ').replace(/, ([^,]+)$/, ' and $1');
const labelsIn = input => new Set((input?.questions ?? []).flatMap(one => (one.options ?? []).map(option => labelOf(option.label))));

/**
 * A start dialog that offers what the cockpit cannot carry out (D1), or asks
 * Build where Where comes first and alone (plan 2026-12-19-1044, D3): the deny
 * that sends it back, with the exact dialog to ask instead; null when it
 * passes. `denials` is how often this plan's dialog was sent back in the turn:
 * the third one passes as it is (F23).
 */
export function checkQuestion(input, facts, denials = 0) {
  const path = questionPlan(input);
  if (path === null || denials >= 2) return null;
  const sentBack = words => ({ deny: `dforge sent this question back: ${words}` });
  if (facts.approved === null) return sentBack(`${path} is not approved, or its **Approved:** line does not begin with the date. With the owner's yes write it so, then ask this again; without it ask them first, as dforge:planning §4 says.`);
  const offered = labelsIn(input);
  const offers = label => offered.has(label);
  const { folder = null } = facts;
  const noBuild = folder === null ? cannotBuild({ ...facts, path, blocker: null }) : elsewhereWords(`${slashed(folder)}/${path}`, folder);
  const noRun = noBuild ?? (facts.hasReport ? 'It has a report.' : facts.aside ? null : cannotRun({ ...facts, path, isTerminal: true, blocker: null }));
  const inTheWay = noBuild !== null ? null : facts.blocker !== null ? `"${withoutControls(facts.blocker)}" is being built in this checkout.` : facts.liveElsewhere !== null ? `An auto run of "${withoutControls(facts.liveElsewhere)}" is on in another session in this checkout.` : null;
  const startsAny = offers('Auto run') || offers('New session');
  const where = input.questions.find(one => one.header === 'Where');
  const hasBuild = input.questions.some(one => one !== where);
  const whereLabels = new Set((where?.options ?? []).map(option => labelOf(option.label)));
  // A main checkout's Where offers Background too, in the cockpit's words (plan 2026-12-19-1336-parallel-bg-sessions, D1, D4).
  const isMain = !facts.isLinked;
  const hasBackground = !isMain || (where?.options ?? []).some(isBackground);
  const wayLabels = isMain ? ['Background', 'New worktree', 'Not now'] : ['New worktree', 'Not now'];
  const isWayOut = where !== undefined && hasBackground && whereLabels.size === wayLabels.length && wayLabels.every(label => whereLabels.has(label));
  // A design's part, or another plan in the way, has Background first and recommended (D1): checked, as the model may not (Verify F9).
  const firstWhy = !isMain ? null : inTheWay !== null ? BACKGROUND_FIRST_WAY : facts.isPart ? BACKGROUND_FIRST_PART : null;
  const isFirst = labelOf(where?.options?.[0]?.label ?? '') === 'Background';
  const described = `"Background" with the description "${BACKGROUND_WHY}", word for word.`;
  const placesWords = firstWhy !== null ? `"Background" first, the recommended one; ${described}` : `the recommended one first, as dforge:planning §5 says: "Background" with uncommitted changes; ${described}`;
  // Where is asked first and alone, in a main checkout or with another plan in the way; Build only after This checkout (D3).
  const whereRow =
    inTheWay !== null
      ? `- Header "Where", the question "${inTheWay} Where should ${path} be built?", the options ${quoted(wayLabels)}, nothing else${isMain ? `, ${placesWords}` : '.'}`
      : isMain
        ? `- Header "Where", the question "Where should ${path} be built?", the options ${quoted(firstWhy !== null ? ['Background', 'This checkout', 'New worktree'] : ['This checkout', 'New worktree', 'Background'])}, ${placesWords}`
        : null;
  const isUnreadable = where === undefined && startsAny && !isReadable(input);
  const whys = [];
  let asksWhere = false;
  if (noBuild !== null) {
    if (offers('Auto run')) whys.push(`Auto run cannot start: ${noBuild}`);
    if (offers('New session') || where !== undefined) whys.push(`No session can build it here: ${noBuild}`);
  } else if (where !== undefined) {
    if (inTheWay !== null && !isWayOut) whys.push(inTheWay);
    else if (inTheWay === null && whereRow !== null && ![...whereLabels].every(label => Object.hasOwn(PLACES, label))) whys.push(READS_ONLY);
    else if (inTheWay === null && whereRow !== null && !(hasBackground && whereLabels.has('This checkout') && whereLabels.has('New worktree'))) whys.push(NO_BACKGROUND);
    else if (firstWhy !== null && !isFirst) whys.push(firstWhy);
    if (whereRow === null) whys.push('In a linked worktree ask "Build" alone.');
    else if (hasBuild) whys.push('Ask "Build" only after "This checkout".');
    asksWhere = whereRow !== null;
  } else {
    if (isUnreadable) whys.push(READS_ONLY);
    if (noRun !== null && offers('Auto run')) whys.push(`Auto run cannot start: ${noRun}`);
    if (inTheWay !== null && startsAny) whys.push(inTheWay);
    asksWhere = inTheWay !== null && startsAny;
  }
  if (whys.length === 0) return null;
  const picks = noBuild !== null ? ['This session', 'Not now'] : noRun !== null ? ['This session', 'New session'] : LABELS_OF_BUILD;
  const rows = asksWhere
    ? [whereRow]
    : [`- Header "Build", the question "How should ${path} be built?", the options ${quoted(picks)}${picks === LABELS_OF_BUILD ? ' with their descriptions from dforge:planning §5, the recommended one first.' : `; the description of "This session" says why there is no "Auto run": ${noRun}`}`];
  if (isUnreadable && !asksWhere) rows.push(`A reason of yours goes in the "Auto run" option's description, never in the question.`);
  return sentBack(`${whys.join(' ')} Ask it again at once as below, with no word of it to the owner.\n${rows.join('\n')}`);
}
const READS_ONLY = 'the cockpit reads only the words below.';
const NO_BACKGROUND = 'With the cockpit "Where" also offers "Background", in the words below.';
const BACKGROUND_FIRST_PART = 'For a design\'s part "Background" comes first, the recommended one.';
const BACKGROUND_FIRST_WAY = 'With another plan in the way "Background" comes first, the recommended one.';
const LABELS_OF_BUILD = ['Auto run', 'This session', 'New session'];

/** A plan path's count of dialogs sent back in this turn: one more when this one was, none when it passed. */
export function countDenials(counts, path, isDenied) {
  const { [path]: was = 0, ...rest } = counts;
  return isDenied ? { ...rest, [path]: was + 1 } : rest;
}

// The old run in this checkout, settled after the pick by the cockpit's own question (D2).
const shortTitle = title => withoutControls(title).split(':')[0].trim();
const fileWords = n => `${n} uncommitted ${n === 1 ? 'file' : 'files'}`;

/**
 * The cockpit's question about the run this checkout holds, asked once Auto
 * run is picked for another plan: `oldTitle` null when its plan cannot be read,
 * `files` the uncommitted files that stay its own.
 */
export function oldRunAsk(run, oldTitle, newTitle, now, files = 0) {
  const isLive = run.state === 'running' || run.state === 'waiting';
  const name = oldTitle === null ? run.plan : `"${withoutControls(oldTitle)}"`;
  const short = oldTitle === null ? pieceName(run.plan) : shortTitle(oldTitle);
  const next = `"${withoutControls(newTitle)}"`;
  const state = isLive ? `is on in this session, ${sessionWords(run)}` : run.kind === 'owner' ? 'was stopped by you' : `stopped: ${stopWords(run, now).replace(/\.$/, '')}`;
  const opening = `The auto run of ${name} ${state}${oldTitle === null ? '; its plan cannot be read here.' : '. Its plan stays open.'}`;
  const keeps = `${short} keeps its run${files > 0 ? ` and its ${fileWords(files)}` : ''} and goes on when you pick Auto run for it.`;
  const aside = isLive ? `Set it aside: it stops, and ${next} starts once this turn ends; ${keeps}` : `Set it aside: ${next} starts now; ${keeps}`;
  const first = `Go on with it first: it goes on ${isLive ? 'here once this turn ends' : 'now'}, and ${next} starts by itself once it finishes.`;
  return { question: `${opening} ${aside} ${first}`, options: ['Set it aside', 'Go on with it first', 'Not now'] };
}

/** Go on with it first: the run keeps the plan that starts once it finishes, and that plan's own files are the owner's to it, once. */
export function withThen(run, plan) {
  const { folder, isOld } = placeOf(plan);
  const own = isOld ? plan : `${folder}/`;
  return { ...run, then: plan, ownerFiles: run.ownerFiles.includes(own) ? run.ownerFiles : [...run.ownerFiles, own] };
}

/** The plan that starts now that this run finished; null for none. */
export const dueThen = run => (run.state === 'finished' ? (run.then ?? null) : null);

// A run set aside lives in the same map of runs, under its root and plan (D2).
const ASIDE = '#aside:';
export const asideKey = (root, plan) => `${root}${ASIDE}${plan}`;

const stampOf = record => (Number.isFinite(record?.stampedAt) ? record.stampedAt : -Infinity);

/** What a map by checkout holds for `root`, in whatever spelling it was kept, for `D:/Repo` and `d:/repo` are one (plan 2026-12-20-1505-resume-button, D11); its own first. */
export const keptAt = (map, root) => map[Object.hasOwn(map, root) ? root : Object.keys(map).find(key => folderKey(key) === folderKey(root))];

/** Every record kept for the checkout at `root`, in whatever spelling: its key, and whether it is one set aside. */
export const recordsAt = (runs, root) =>
  Object.entries(runs).flatMap(([key, record]) => {
    const at = key.indexOf(ASIDE);
    return folderKey(at < 0 ? key : key.slice(0, at)) === folderKey(root) ? [{ key, isAside: at >= 0, record }] : [];
  });

// Each run set aside in a checkout: its key, its plan and its record, the latest last.
function asidesAt(runs, root) {
  return recordsAt(runs, root)
    .filter(one => one.isAside)
    .map(({ key, record }) => ({ key, plan: key.slice(key.indexOf(ASIDE) + ASIDE.length), record }))
    .sort((a, b) => stampOf(a.record) - stampOf(b.record));
}

/** The key a plan's run set aside is kept under, in whatever spelling of the checkout; null when none is. */
export const asideKeyIn = (runs, root, plan) => asidesAt(runs, root).filter(one => one.plan === plan).at(-1)?.key ?? null;

/** The runs set aside in a checkout, by plan. */
export const asideRuns = (runs, root) => Object.fromEntries(asidesAt(runs, root).map(({ plan, record }) => [plan, record]));

/** The run kept under `root` set aside whole, its `then` dropped, and `next` in its place; `head`, the commit it is set aside at, when known. */
export function setAside(runs, root, next, head = null) {
  // A wait set aside is not taken up (D7): it is a plain stop.
  const { then, auto, waitsIn, ...old } = runs[root];
  return { ...runs, [asideKey(root, old.plan)]: head === null ? old : { ...old, asideAt: head }, [root]: next };
}

/**
 * The run of `plan` set aside, back at `root`; null when none is. Taken back
 * at `head`, its head is that commit and `back` keeps its own commits apart
 * from those made while it was aside; put back with no head, it is as it was.
 */
export function takeBack(runs, root, plan, head = null) {
  const key = asideKeyIn(runs, root, plan);
  if (key === null) return null;
  const { [key]: record, ...rest } = runs;
  const { asideAt, ...run } = record;
  const isMoved = head !== null && asideAt !== undefined;
  return { ...rest, [root]: isMoved ? { ...run, head, back: { from: run.head, to: asideAt } } : run };
}
