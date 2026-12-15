// What an auto run does next, and the words it says it with. Pure: the mod
// hands in what it saw and carries out the answer. The session's own words are
// only ever shown: no prompt holds them.
import { duration } from './meter.mjs';
import { currentPhase, sessionOf } from './model.mjs';
import { withoutControls } from './view.mjs';

/** A running record whose session has not stamped it for this long belongs to a session that is gone. */
export const STALE_MS = 3 * 60_000;
const MORE_SESSIONS = 3;
const STATES = ['running', 'waiting', 'stopped', 'finished'];
const REASON = 200;
const STATUS_REASON = 100;
const FILES = 100;

export const RETRY = 'Continue.';
export const NUDGE =
  'This is an auto run, and nobody is at the prompt. Finish the step in hand, then end your last message with one of these lines, as dforge:handoff\'s "In an auto run" says: `Handoff ready: <path to the note>` or `Auto run stopped: <reason>`.';

const cut = (text, length) => (text.length <= length ? text : `${text.slice(0, length - 1)}…`);

/** The sessions a plan still needs, Verify included. */
export function plannedSessions(plan) {
  const { sessions } = plan;
  const current = currentPhase(plan.phases);
  if (current === 'built') return 1;
  if (sessions.length === 0) return 2;
  const at = sessionOf(sessions, current);
  return at === null ? sessions.length : sessions.length - sessions.findIndex(one => one.k === at.k);
}

/** The record of a run that starts now, in the session `owner`. */
export function newRun({ plan, owner, now, planned, phasesDone, head, ownerFiles }) {
  return {
    plan,
    owner,
    stampedAt: now,
    state: 'running',
    planned,
    cap: planned + MORE_SESSIONS,
    sessions: [{ id: owner }],
    phasesDone,
    head,
    ownerFiles,
    retries: 0,
    nudged: false,
  };
}

/** A stored record, checked; null for anything else. A running one whose session is gone reads as stopped. */
export function runFrom(value, now) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const isSound =
    typeof value.plan === 'string' &&
    typeof value.owner === 'string' &&
    Number.isFinite(value.stampedAt) &&
    STATES.includes(value.state) &&
    Array.isArray(value.sessions) &&
    Number.isFinite(value.cap) &&
    Number.isFinite(value.planned) &&
    Array.isArray(value.ownerFiles);
  if (!isSound) return null;
  const isLive = value.state === 'running' || value.state === 'waiting';
  return isLive && now - value.stampedAt > STALE_MS ? { ...value, state: 'stopped', kind: 'closed' } : value;
}

/** The usage window that is full, the one that resets last when several are; null when none is. */
export function fullLimit(limits) {
  const full = limits.filter(one => one.percent >= 100).sort((a, b) => (b.resetsAt ?? 0) - (a.resetsAt ?? 0));
  return full.length === 0 ? null : { kind: full[0].kind, resetsAt: full[0].resetsAt };
}

// The last line of an answer, out of the quotes or bold a model may put it in.
function lastLine(answer) {
  const rows = answer.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
  return (rows[rows.length - 1] ?? '').replace(/^[`*_]+|[`*_]+$/g, '').trim();
}

/**
 * What follows a main turn that ended, the session idle (D4): the first rule
 * that fits. `seen` is the turn's ending and what stands beside the plan.
 */
export function decide(run, seen) {
  if (seen.hasReport) return { act: 'finish' };
  if (seen.reason === 'aborted') return { act: 'stop', kind: 'interrupted' };
  if (seen.reason === 'refusal') return { act: 'stop', kind: 'refused' };
  if (seen.reason !== 'answer') {
    if (seen.limit !== null) return { act: 'stop', kind: 'limit', limit: seen.limit.kind, resetsAt: seen.limit.resetsAt };
    if (seen.isContextFull) return { act: 'stop', kind: 'context' };
    return run.retries >= 2 ? { act: 'stop', kind: 'error' } : { act: 'retry' };
  }
  const line = lastLine(seen.answer);
  const stopped = /^Auto run stopped:\s*(.*)$/.exec(line);
  if (stopped) return { act: 'stop', kind: 'session', reason: cut(withoutControls(stopped[1]) || 'it gave no reason', REASON) };
  if (/^Handoff ready:/.test(line)) {
    const isOnward = seen.isNoteFresh && (seen.phasesDone > run.phasesDone || seen.head !== run.head);
    if (!isOnward) return { act: 'stop', kind: 'progress' };
    return run.sessions.length >= run.cap ? { act: 'stop', kind: 'cap' } : { act: 'relay' };
  }
  return run.nudged ? { act: 'stop', kind: 'lines' } : { act: 'nudge' };
}

// What a record forgets once the run goes on.
const RUNNING = { state: 'running', kind: undefined, reason: undefined, limit: undefined, resetsAt: undefined, waitingFor: undefined, retries: 0, nudged: false };
const without = record => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

/**
 * The record after a step: decide's, or the owner's `fresh`, `here` and
 * `unstop`. `at` names the new session, and the phases and head of a hand-off.
 */
export function advance(run, step, now, at = {}) {
  const stamped = { ...run, stampedAt: now };
  const joined = () => [...run.sessions, { id: at.session }];
  if (step.act === 'finish') return without({ ...stamped, ...RUNNING, state: 'finished' });
  if (step.act === 'stop') {
    const { act, ...why } = step;
    return without({ ...stamped, ...RUNNING, state: 'stopped', ...why });
  }
  if (step.act === 'retry') return { ...stamped, retries: run.retries + 1 };
  if (step.act === 'nudge') return { ...stamped, retries: 0, nudged: true };
  if (step.act === 'relay') return without({ ...stamped, ...RUNNING, owner: at.session, sessions: joined(), phasesDone: at.phasesDone, head: at.head });
  if (step.act === 'fresh') {
    const cap = run.kind === 'cap' ? run.cap + MORE_SESSIONS : run.cap;
    return without({ ...stamped, ...RUNNING, owner: at.session, sessions: joined(), cap });
  }
  return without({ ...stamped, ...RUNNING });
}

const FRESH_ONLY = ['context', 'cap', 'progress', 'closed', 'cleared'];

/** How a stopped run can go on (D12): take the stop back, or here, or in a fresh session; null when it is not stopped. */
export function goOn(run, { isTurnRunning, isSessionOpen }) {
  if (run.state !== 'stopped') return null;
  if (isTurnRunning && isSessionOpen && !FRESH_ONLY.includes(run.kind)) return 'unstop';
  return { here: isSessionOpen && !FRESH_ONLY.includes(run.kind), fresh: true };
}

// The owner's files as a prompt names them: past 100, their folders.
function filesText(files) {
  const clean = files.map(withoutControls);
  if (clean.length <= FILES) return clean.join(', ');
  const folders = [...new Set(clean.map(file => (file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : file)))];
  const more = folders.length - FILES;
  return `everything uncommitted under ${folders.slice(0, FILES).join(', ')}${more > 0 ? ` and ${more} more folders` : ''}`;
}

// Stops that came after a hand-off: its note is current, and nothing is left half done.
const HANDED_OFF = ['cap', 'progress'];

/** The first prompt of a fresh session (D5, D13): from the note, or from the plan when there is none. */
export function freshPrompt(run, note) {
  const rows = [
    note === null
      ? `Build ${run.plan} as an auto run (dforge:using-dforge; dforge:handoff, "In an auto run").`
      : `Continue from ${note} as an auto run (dforge:handoff, "Resume" and "In an auto run").`,
  ];
  if (run.ownerFiles.length > 0) {
    rows.push(`These files had uncommitted changes of the owner's before the run: ${filesText(run.ownerFiles)}. List them in the plan's Log and leave them alone.`);
  }
  if (run.state === 'stopped' && !HANDED_OFF.includes(run.kind)) {
    rows.push(
      `The last session of this run ended early. Commits after ${run.head} and every other uncommitted change are its work: read them against the plan, then finish or redo the phase in hand.`,
    );
  }
  return rows.join('\n');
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

/** The prompt that goes on in the stopped session. */
export function herePrompt(run) {
  return `Go on with the auto run. What stopped it was: ${KINDS[run.kind] ?? 'unknown'}.`;
}

const LIMITS = { five_hour: '5-hour limit', seven_day: '7-day limit' };
const WAITS = { 'permission prompt': 'a permission prompt is open', 'input needed': 'it asked a question' };
const STOPS = {
  interrupted: 'its turn was interrupted',
  refused: 'the model refused the turn',
  context: 'its context is full',
  error: 'three API errors in a row',
  lines: 'a session ended without saying why',
  progress: 'a session handed off with nothing new built',
  cap: 'it reached its last allowed session',
  closed: 'its session closed',
  cleared: 'its conversation was cleared',
  owner: 'by you',
};

/** Why a run stopped, in one line; a limit counts down to its reset. */
export function stopWords(run, now) {
  if (run.kind === 'session') return run.reason;
  if (run.kind !== 'limit') return STOPS[run.kind] ?? 'unknown';
  const name = LIMITS[run.limit] ?? 'usage limit';
  if (typeof run.resetsAt !== 'number') return `${name} reached`;
  if (run.resetsAt <= now) return `the ${name} has reset`;
  return `${name} reached, resets in ${duration(run.resetsAt - now) || 'under a minute'}`;
}

/** What a waiting run waits for. */
export const waitWords = run => WAITS[run.waitingFor] ?? 'a dialog is open';

/** "session 2 of 3", or "session 4 (3 planned)" past the plan. */
export function sessionWords(run) {
  const n = run.sessions.length;
  return n <= run.planned ? `session ${n} of ${run.planned}` : `session ${n} (${run.planned} planned)`;
}

export const choiceWords = n => `${n} ${n === 1 ? 'choice' : 'choices'}`;

/** The line under the prompt while a run exists. */
export function statusText(run, choices, now) {
  if (run.state === 'waiting') return `dforge auto run waits for you: ${waitWords(run)}`;
  if (run.state === 'stopped') return run.kind === 'owner' ? 'dforge auto run stopped by you' : `dforge auto run stopped: ${cut(stopWords(run, now), STATUS_REASON)}`;
  if (run.state === 'finished') return `dforge auto run finished${choices > 0 ? ` · ${choiceWords(choices)} made for you, in the report` : ''}`;
  return `dforge auto run · ${sessionWords(run)}${choices > 0 ? ` · ${choiceWords(choices)}` : ''}`;
}
