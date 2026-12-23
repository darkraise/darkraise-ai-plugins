// What dforge's Codex hooks decide for an auto run in one long Codex session
// (dforge:handoff's codex-run.md). Pure: hook.mjs reads the files and writes
// what comes back. Every decision takes ({ input, run, owner, plan, note, items,
// reportExists, reportError, now }) and gives { answer, run, owner, log }:
// `items` is the text of the plan's deferred.md, null for none, `reportError` is why the report that is there cannot be read (null when it
// can), `answer` what the hook prints (null for nothing), `run` the session's
// file, `owner` the plan's owner record and `log` the line for runs.log (null
// for none). A start line also gets `planPath`, and `beside`, what the cockpit
// keeps of the auto run in that checkout (refuseBeside).
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import { timeWords } from '../cockpit/claims.mjs';
import { itemsPath, parseItems } from '../cockpit/deferred.mjs';
import { withoutControls } from '../cockpit/meter.mjs';
import { currentPhases, parseHandoff, parsePlan, placeOf, settledPhases, stuckOf, stuckWords, withItems } from '../cockpit/model.mjs';
import { STALE_MS, isLimitWait, isTurnElsewhere, isUnderWay, limitWaitWords, runFrom } from '../cockpit/run.mjs';

/**
 * The plan's path in the owner's start line, `Auto run <plan> (dforge:handoff).`, the prompt's first line, also
 * alone in backticks as the session gives it, and whatever the owner writes under it; null for any other prompt.
 */
export function parseStart(prompt) {
  const first = String(prompt ?? '').trim().split(/\r?\n/, 1)[0].trim();
  const line = /^`([^`]+)`$/.exec(first)?.[1].trim() ?? first;
  const match = /^Auto run\s+`?([^`]+?)`?\s+\(dforge:handoff\)\.?$/.exec(line);
  return match ? match[1] : null;
}

/** The plan a start line's path names from the session's folder, as hook.mjs binds it: whole, forward slashes. */
export function resolveStart(started, cwd) {
  return resolve(cwd, started).replace(/\\/g, '/');
}

/** Where a plan's note and report are, as the cockpit has it: beside a plan.md in its folder, or `<plan>.handoff.md` and `<plan>.verify.md` beside an old one. */
export function placeOfPlan(planPath) {
  const at = Math.max(0, planPath.lastIndexOf('docs/dforge/'));
  const { note, report } = placeOf(planPath.slice(at));
  return { note: planPath.slice(0, at) + note, report: planPath.slice(0, at) + report };
}

/** Where the items a run left for the owner stand, beside the plan's other files. */
export function itemsOfPlan(planPath) {
  const at = Math.max(0, planPath.lastIndexOf('docs/dforge/'));
  return planPath.slice(0, at) + itemsPath(planPath.slice(at));
}

// A path as plans are compared: forward slashes, lower-cased on Windows.
function pathKey(path, platform = process.platform) {
  const slashed = path.replace(/\\/g, '/');
  return platform === 'win32' ? slashed.toLowerCase() : slashed;
}

/** The name of a plan's owner record: the sha1 of its resolved path, forward slashes, lower-cased on Windows. */
export function ownerKey(planPath, platform = process.platform) {
  return createHash('sha1').update(pathKey(planPath, platform)).digest('hex');
}

/** Why a start is refused, in the cockpit's words; null when the plan can be run. */
export function refuseStart(planText, planPath, reportExists = false) {
  if (planText === null) return `${planPath} cannot be read.`;
  const plan = parsePlan(planText);
  if (plan.phases === null || plan.phases.length === 0) return 'No "## Phases" read.';
  if (plan.closed !== null) return 'It is closed.';
  if (plan.approved === null) return 'Not approved.';
  if (reportExists) return 'It has a report.';
  return null;
}

/**
 * Why no run starts beside one of Claude Code's in the same checkout (plan 2026-12-22-2340-where-data-lives, D13); null when
 * none is in the way. `beside`: the `record` that the cockpit keeps of it, null for none; or, for a file that cannot be
 * read, its `path` and when it was last `writtenAt`. Whoever has a run in hand stamps that file each minute, so what has
 * stood there longer is nobody's.
 */
export function refuseBeside({ record = null, path = null, writtenAt = null }, now) {
  if (path !== null) return Math.abs(now - writtenAt) <= STALE_MS ? `${path} cannot be read and was written a moment ago, so an auto run of Claude Code may be on in this checkout. Three minutes will tell: send the line again then.` : null;
  const run = runFrom(record, now);
  if (run === null) return null;
  const plan = withoutControls(run.plan);
  if (isTurnElsewhere(run, now)) return `The auto run of ${plan} was stopped in Claude Code, and its last session still finishes its turn in this checkout. Send the line again once that has ended.`;
  if (!isUnderWay(run)) return null;
  const startedAt = run.sessions[0]?.startedAt;
  const since = Number.isFinite(startedAt) ? `, since ${timeWords(startedAt, now)}` : '';
  const waits = isLimitWait(run) ? `: it ${limitWaitWords(run, now).join(' and ')}` : '';
  return `An auto run of ${plan} is on in this checkout in Claude Code${since}${waits}. Stop it there first, with /dforge:cockpit stop, then send the line again.`;
}

const NOTHING = run => ({ answer: null, run, owner: null, log: null });
const context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });

/** A start that does not come about, and why: `run`, what the session's file holds then; `said`, more than that for the session alone. */
export const notStarted = (run, why, said = why) => ({ answer: context('UserPromptSubmit', `Auto run not started: ${said}`), run, owner: null, log: `Auto run not started: ${why}` });

/** The answer to the owner's words in a session whose own file, at `path`, cannot be read: nobody knows whether a run is on here, and the start line begins that file anew. */
export const lostRun = path =>
  context('UserPromptSubmit', `dforge's Codex hooks cannot read ${path}, where they keep this session's auto run, so they hold none here. If one was on, tell the owner so, and that the start line goes on with it: \`Auto run <the plan's path> (dforge:handoff).\``);
// A phase left out for an item is settled: a run made progress with it (plan 2026-12-22-0422-runs-to-the-end, D3).
const doneCount = plan => settledPhases(plan.phases).length;

// Whether this event is the bound session's own: its transcript, and no sub-agent's. Codex may give no transcript's
// path, at the start or later: then the missing agent_id alone says so.
const isOwn = (input, run) => run !== null && !input.agent_id && (!input.transcript_path || !run.transcript || input.transcript_path === run.transcript);

// A bound session whose plan's owner record names another session lets every turn end from now on.
function superseded(run, owner) {
  if (owner === null || owner.session === run.session) return null;
  if (run.state === 'superseded') return { answer: null, run, owner: null, log: null };
  return { answer: null, run: { ...run, state: 'superseded' }, owner: null, log: `superseded by ${owner.session}` };
}

const isOn = run => run.state === 'on' || run.state === 'waiting';

// A bound session lets go of a plan that is over, `on` or `waiting`: its report can be read, or it is closed.
function letGo(run, { plan, reportExists, reportError = null }) {
  const gone = (state, log) => ({ answer: null, run: { ...run, state }, owner: null, log: `${state}: ${log}` });
  if (reportExists && reportError === null) return gone('finished', 'the report is written');
  return plan !== null && parsePlan(plan).closed !== null ? gone('stopped', 'the plan is closed') : null;
}

// Where the build goes on with no note to say so, in deferred.md's words: a phase left out for an item is not done, and is not to be built.
const TO_BUILD = 'first phase that is neither done, deferred nor waiting';
const WAITING = 'The owner wrote during the auto run: answer them. The run waits until they write go on; if they ask to stop it, stop it as codex-run.md says.';

/** UserPromptSubmit: the owner's start line binds this session; another prompt of theirs is D4's. */
export function decidePrompt({ input, run, owner, plan, note, reportExists, reportError = null, now, planPath = null, beside = {} }) {
  if (input.agent_id) return NOTHING(run);
  if (parseStart(input.prompt) !== null && planPath !== null) return start({ input, owner, plan, note, reportExists, now, planPath, beside, run });
  if (!isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  const over = isOn(run) ? letGo(run, { plan, reportExists, reportError }) : null;
  if (over !== null) return over;
  if (run.state === 'on') return { answer: context('UserPromptSubmit', WAITING), run: { ...run, state: 'waiting' }, owner: null, log: 'waiting: the owner wrote' };
  if (run.state !== 'waiting') return NOTHING(run);
  if (/^go on\b/i.test(String(input.prompt ?? '').trim())) {
    const text = note === null
      ? `dforge auto run of ${run.plan}: the run goes on from the plan's ${TO_BUILD} (there is no note yet).`
      : `dforge auto run of ${run.plan}: the run goes on from the note's \`## Next\` (${run.note}).`;
    return { answer: context('UserPromptSubmit', text), run: { ...run, state: 'on', counted: 0, lastReason: null }, owner: null, log: 'on: go on' };
  }
  return { answer: context('UserPromptSubmit', WAITING), run, owner: null, log: 'waiting: the owner wrote' };
}

function start({ input, owner, plan, note, reportExists, now, planPath, beside, run }) {
  const why = refuseStart(plan, planPath, reportExists) ?? refuseBeside(beside, Date.parse(now));
  if (why !== null) {
    // The owner wrote: the run this session has in hand waits for them, and is not sent on over their words.
    const waits = isOwn(input, run) && isOn(run);
    return waits ? notStarted({ ...run, state: 'waiting' }, why, `${why} The auto run of ${run.plan} waits until the owner writes go on.`) : notStarted(run, why);
  }
  const place = placeOfPlan(planPath);
  const bound = {
    session: input.session_id, plan: planPath, transcript: input.transcript_path ?? null, note: place.note, report: place.report,
    since: now, state: 'on', counted: 0, done: doneCount(parsePlan(plan)), noteText: note, lastReason: null,
  };
  // With no note yet a session told "the note is …" goes looking for it and stops: say there is none, and where it goes.
  let text = note === null
    ? `dforge's Codex hooks hold this auto run of ${planPath}: read dforge:handoff's codex-run.md; there is no note yet, which is no stop: build from the plan's ${TO_BUILD}, and write the note at ${place.note} at its end.`
    : `dforge's Codex hooks hold this auto run of ${planPath}: read dforge:handoff's codex-run.md; the note is ${place.note}.`;
  if (owner !== null && owner.session !== input.session_id) text += ` ${owner.session} held this run; it stops at its next turn end.`;
  return { answer: context('UserPromptSubmit', text), run: bound, owner: { session: input.session_id }, log: `start ${planPath}` };
}

const MAX_COUNTED = 20;
// How much of the note's next step the hook quotes: the whole of it stands in the note.
const STEP_SAID = 300;
const stepSaid = step => (step.length > STEP_SAID ? `${step.slice(0, STEP_SAID - 1)}…` : step);

// A fence line alone: three backticks or three tildes, the opening one with an info string of no space or fence mark.
const FENCE_OPEN = /^(?:```|~~~)[^\s`~]*$/;

// Whether a line is this run's own start line: its path names the run's plan from the session's folder (`cwd`, null
// when the input has none), or is the plan's, relative, with `./` or whole.
function isOwnStart(line, planPath, cwd) {
  const named = parseStart(line);
  if (named === null) return false;
  const plan = pathKey(planPath);
  if (cwd !== null && pathKey(resolveStart(named, cwd)) === plan) return true;
  const start = pathKey(named).replace(/^\.\//, '');
  return start !== '' && (plan === start || plan.endsWith(`/${start}`));
}

// Whether a line is the start line of any plan, and not the skills' example of one.
const isAnyStart = line => !(parseStart(line) ?? '<').startsWith('<');

// A message may say how a stop is written, or quote the line from a file: the stop line counts only where
// codex-run.md puts it, the message's last line or the one above its last start line, the stop line bare or in
// backticks, the start line bare, in backticks or alone in a closed fence. `isStart` tells that start line: a waiting
// run talks with the owner about it, and takes its own plan's alone. A placeholder is not dropped, and a stop line
// inside a fence is not read.
function endingStopReason(message, isStart) {
  const lines = String(message ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => line !== '');
  const n = lines.length;
  if (n > 3 && FENCE_OPEN.test(lines[n - 3]) && lines[n - 1] === lines[n - 3].slice(0, 3) && isStart(lines[n - 2])) lines.splice(-3);
  else if (n > 1 && isStart(lines[n - 1])) lines.pop();
  const last = lines.at(-1) ?? '';
  const reason = /^(`?)Auto run stopped: (.+)\1$/.exec(last)?.[2].trim();
  return reason && reason !== '<reason>' ? reason : null;
}

// What the bound session's plan, one that is not over, leaves to do.
function leftOf(plan, note, items) {
  const parsed = withItems(parsePlan(plan), items === null ? null : parseItems(items));
  const phases = parsed.phases ?? [];
  const settled = settledPhases(phases);
  const left = phases.filter(phase => !settled.includes(phase));
  // The one that can be built: none is marked before the first.
  const n = currentPhases(phases)[0] ?? left.find(phase => phase.waits === undefined)?.n;
  const first = left.find(phase => phase.n === n);
  const next = (note === null ? null : parseHandoff(note)?.next) ?? (first ? `Phase ${first.n}: ${first.name}` : 'run dforge:verifying');
  return { parsed, left: left.length, next: next.replace(/\.$/, ''), stuck: stuckOf(phases) };
}

/**
 * Stop: an `on` run with a phase or the report left is sent on, with D7's cap; a stop line or the report ends it.
 * A `waiting` run is never sent on, but its stop line (the owner asked for the stop) and its report end it too.
 */
export function decideStop({ input, run, owner, plan, note, items = null, reportExists, reportError = null }) {
  if (!isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (!isOn(run)) return NOTHING(run);
  const waiting = run.state === 'waiting';
  const cwd = typeof input.cwd === 'string' ? input.cwd : null;
  const reason = endingStopReason(input.last_assistant_message, waiting ? line => isOwnStart(line, run.plan, cwd) : isAnyStart);
  const stopped = { answer: null, run: { ...run, state: 'stopped' }, owner: null, log: `stopped: ${reason}` };
  if (waiting && reason !== null) return stopped;
  if (plan === null) return { answer: null, run, owner: null, log: `error: ${run.plan} cannot be read` };
  if (reason !== null) return stopped;
  const over = letGo(run, { plan, reportExists, reportError });
  if (over !== null) return over;
  if (waiting) return NOTHING(run);
  const left = leftOf(plan, note, items);
  if (run.lastReason === 'no progress') return { answer: null, run: { ...run, state: 'stopped' }, owner: null, log: 'stopped: no progress' };
  const done = doneCount(left.parsed);
  const progress = done > run.done || note !== run.noteText;
  const counted = progress ? 0 : run.counted + 1;
  const next = { ...run, done, noteText: note, counted };
  if (counted > MAX_COUNTED) {
    const words = `dforge auto run of ${run.plan}: ${MAX_COUNTED} turns ended in a row with no phase done and no note rewritten. Now set the Run line stopped, write the note, and end with \`Auto run stopped: no progress\`.`;
    return { answer: { decision: 'block', reason: words }, run: { ...next, lastReason: 'no progress' }, owner: null, log: 'block: no progress, the last reason' };
  }
  if (left.stuck !== null) {
    const why = stuckWords(left.stuck);
    const words = `dforge auto run of ${run.plan}: ${why} of its deferred.md, and no other phase is left to build. Write the note and end with \`Auto run stopped: ${why}\`.`;
    return { answer: { decision: 'block', reason: words }, run: { ...next, lastReason: null }, owner: null, log: `block: ${why}` };
  }
  const what = left.left === 0 ? `every phase built, the report not ${reportError === null ? 'written' : `read: ${reportError}`}` : `${left.left} phase${left.left === 1 ? '' : 's'} left`;
  const read = note === null ? `Read ${run.plan} again and go on (there is no note yet)` : `Read ${run.note} and ${run.plan} again and go on from the note's \`## Next\``;
  // The rule first: a host that cuts a long text takes the quote and not it (plan 2026-12-22-2351-runs-and-sessions, D8a).
  const words = `dforge auto run of ${run.plan}: ${what}. End your turn only with the report written or with \`Auto run stopped: <reason>\`. ${read}: ${stepSaid(left.next)}.`;
  return { answer: { decision: 'block', reason: words }, run: { ...next, lastReason: null }, owner: null, log: `block: ${what} (counted ${counted})` };
}

/** SessionStart after a compaction: the rules again, under Stop's conditions. */
export function decideStart({ input, run, owner, plan, note, reportExists, reportError = null }) {
  if (input.source !== 'compact' || !isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (run.state !== 'on') return NOTHING(run);
  if (plan === null) return { answer: null, run, owner: null, log: `error: ${run.plan} cannot be read` };
  if (letGo(run, { plan, reportExists, reportError }) !== null) return NOTHING(run);
  const text = [
    `dforge auto run of ${run.plan}, after a compaction (dforge:handoff's codex-run.md):`,
    note === null
      ? `1. Read the plan ${run.plan} again, and go on from its ${TO_BUILD} (there is no note yet).`
      : `1. Read the note ${run.note} and the plan ${run.plan} again, and go on from the note's \`## Next\`.`,
    '2. Do not end your turn while a phase that can be built, or only the report, is left, and ask nothing: "phase done, shall I go on?" is no stop.',
    '3. At each phase end commit and rewrite the note; never push, merge or release.',
    '4. Stop only for what auto-run.md\'s "What to stop for" names: write the note and end with `Auto run stopped: <reason>`.',
  ].join('\n');
  return { answer: context('SessionStart', text), run, owner: null, log: 'compact: the rules again' };
}

/** Interrupt (Esc): an `on` run waits for the owner. */
export function decideInterrupt({ input, run, owner }) {
  if (!isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (run.state !== 'on') return NOTHING(run);
  return { answer: null, run: { ...run, state: 'waiting' }, owner: null, log: 'waiting: Esc' };
}
