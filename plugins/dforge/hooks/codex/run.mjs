// What dforge's Codex hooks decide for an auto run in one long Codex session
// (dforge:handoff's codex-run.md). Pure: hook.mjs reads the files and writes
// what comes back. Every decision takes ({ input, run, owner, plan, note,
// reportExists, now }) and gives { answer, run, owner, log }: `answer` is what
// the hook prints (null for nothing), `run` the session's file, `owner` the
// plan's owner record and `log` the line for runs.log (null for none).
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import { parseHandoff, parsePlan, WORK_FOLDER } from '../cockpit/model.mjs';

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

/** Where a plan's note and report are: beside a work-folder plan, or `<plan>.handoff.md` and `<plan>.verify.md` beside an old one. */
export function placeOfPlan(planPath) {
  const folder = planPath.slice(0, Math.max(0, planPath.lastIndexOf('/')));
  if (planPath.endsWith('/plan.md') && folder.slice(0, folder.lastIndexOf('/')).endsWith(WORK_FOLDER)) return { note: `${folder}/handoff.md`, report: `${folder}/verify.md` };
  const stem = planPath.replace(/\.md$/, '');
  return { note: `${stem}.handoff.md`, report: `${stem}.verify.md` };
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

const NOTHING = run => ({ answer: null, run, owner: null, log: null });
const context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });
const doneCount = plan => (plan.phases ?? []).filter(phase => phase.done).length;

// Whether this event is the bound session's own: its transcript, and no sub-agent's.
const isOwn = (input, run) => run !== null && !input.agent_id && input.transcript_path === run.transcript;

// A bound session whose plan's owner record names another session lets every turn end from now on.
function superseded(run, owner) {
  if (owner === null || owner.session === run.session) return null;
  if (run.state === 'superseded') return { answer: null, run, owner: null, log: null };
  return { answer: null, run: { ...run, state: 'superseded' }, owner: null, log: `superseded by ${owner.session}` };
}

const WAITING = 'The owner wrote during the auto run: answer them. The run waits until they write go on; if they ask to stop it, stop it as codex-run.md says.';

/** UserPromptSubmit: the owner's start line binds this session; another prompt of theirs is D4's. */
export function decidePrompt({ input, run, owner, plan, note, reportExists, now, planPath = null }) {
  if (input.agent_id) return NOTHING(run);
  if (parseStart(input.prompt) !== null && planPath !== null) return start({ input, owner, plan, note, reportExists, now, planPath, run });
  if (!isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (run.state === 'on') return { answer: context('UserPromptSubmit', WAITING), run: { ...run, state: 'waiting' }, owner: null, log: 'waiting: the owner wrote' };
  if (run.state !== 'waiting') return NOTHING(run);
  if (/^go on\b/i.test(String(input.prompt ?? '').trim())) {
    const text = note === null
      ? `dforge auto run of ${run.plan}: the run goes on from the plan's first phase not done (there is no note yet).`
      : `dforge auto run of ${run.plan}: the run goes on from the note's \`## Next\` (${run.note}).`;
    return { answer: context('UserPromptSubmit', text), run: { ...run, state: 'on', counted: 0, lastReason: null }, owner: null, log: 'on: go on' };
  }
  return { answer: context('UserPromptSubmit', WAITING), run, owner: null, log: 'waiting: the owner wrote' };
}

function start({ input, owner, plan, note, reportExists, now, planPath, run }) {
  const why = refuseStart(plan, planPath, reportExists);
  if (why !== null) return { answer: context('UserPromptSubmit', `Auto run not started: ${why}`), run, owner: null, log: `Auto run not started: ${why}` };
  const place = placeOfPlan(planPath);
  const bound = {
    session: input.session_id, plan: planPath, transcript: input.transcript_path ?? null, note: place.note, report: place.report,
    since: now, state: 'on', counted: 0, done: doneCount(parsePlan(plan)), noteText: note, lastReason: null,
  };
  // With no note yet a session told "the note is …" goes looking for it and stops: say there is none, and where it goes.
  let text = note === null
    ? `dforge's Codex hooks hold this auto run of ${planPath}: read dforge:handoff's codex-run.md; there is no note yet, which is no stop: build from the plan's first phase not done, and write the note at ${place.note} at its end.`
    : `dforge's Codex hooks hold this auto run of ${planPath}: read dforge:handoff's codex-run.md; the note is ${place.note}.`;
  if (owner !== null && owner.session !== input.session_id) text += ` ${owner.session} held this run; it stops at its next turn end.`;
  return { answer: context('UserPromptSubmit', text), run: bound, owner: { session: input.session_id }, log: `start ${planPath}` };
}

const MAX_COUNTED = 20;
const STOP_LINE = /^\s*`?Auto run stopped: (.*)$/m;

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

// A waiting run talks with the owner, who may ask how a stop is written: there the stop line counts only where
// codex-run.md puts it, the message's last line or the one above this run's own last start line, the stop line bare
// or in backticks, the start line bare, in backticks or alone in a closed fence. Another plan's start line or a
// placeholder is not dropped, and a stop line inside a fence is not read.
function endingStopReason(message, planPath, cwd) {
  const lines = String(message ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => line !== '');
  const n = lines.length;
  if (n > 3 && FENCE_OPEN.test(lines[n - 3]) && lines[n - 1] === lines[n - 3].slice(0, 3) && isOwnStart(lines[n - 2], planPath, cwd)) lines.splice(-3);
  else if (n > 1 && isOwnStart(lines[n - 1], planPath, cwd)) lines.pop();
  const last = lines.at(-1) ?? '';
  const reason = /^(`?)Auto run stopped: (.+)\1$/.exec(last)?.[2].trim();
  return reason && reason !== '<reason>' ? reason : null;
}

// What the bound session's plan leaves: null when the hooks let every turn end (closed, or the report is there).
function leftOf(plan, note, reportExists) {
  const parsed = parsePlan(plan);
  if (parsed.closed !== null || reportExists) return null;
  const phases = parsed.phases ?? [];
  const left = phases.filter(phase => !phase.done);
  const first = left[0];
  const next = (note === null ? null : parseHandoff(note)?.next) ?? (first ? `Phase ${first.n}: ${first.name}` : 'run dforge:verifying');
  return { parsed, left: left.length, next: next.replace(/\.$/, '') };
}

/**
 * Stop: an `on` run with a phase or the report left is sent on, with D7's cap; a stop line or the report ends it.
 * A `waiting` run is never sent on, but its stop line (the owner asked for the stop) and its report end it too.
 */
export function decideStop({ input, run, owner, plan, note, reportExists }) {
  if (!isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (run.state !== 'on' && run.state !== 'waiting') return NOTHING(run);
  const waiting = run.state === 'waiting';
  const stopped = reason => ({ answer: null, run: { ...run, state: 'stopped' }, owner: null, log: `stopped: ${reason}` });
  if (waiting) {
    const reason = endingStopReason(input.last_assistant_message, run.plan, typeof input.cwd === 'string' ? input.cwd : null);
    if (reason !== null) return stopped(reason);
  }
  if (plan === null) return { answer: null, run, owner: null, log: `error: ${run.plan} cannot be read` };
  if (!waiting) {
    const stopLine = STOP_LINE.exec(String(input.last_assistant_message ?? ''));
    if (stopLine !== null) return stopped(stopLine[1].replace(/`+$/, '').trim());
  }
  if (reportExists) return { answer: null, run: { ...run, state: 'finished' }, owner: null, log: 'finished: the report is written' };
  if (waiting) return NOTHING(run);
  const left = leftOf(plan, note, reportExists);
  if (left === null) return { answer: null, run, owner: null, log: 'let end: the plan is closed' };
  if (run.lastReason === 'no progress') return { answer: null, run: { ...run, state: 'stopped' }, owner: null, log: 'stopped: no progress' };
  const done = doneCount(left.parsed);
  const progress = done > run.done || note !== run.noteText;
  const counted = progress ? 0 : run.counted + 1;
  const next = { ...run, done, noteText: note, counted };
  if (counted > MAX_COUNTED) {
    const reason = `dforge auto run of ${run.plan}: ${MAX_COUNTED} turns ended in a row with no phase done and no note rewritten. Now set the Run line stopped, write the note, and end with \`Auto run stopped: no progress\`.`;
    return { answer: { decision: 'block', reason }, run: { ...next, lastReason: 'no progress' }, owner: null, log: 'block: no progress, the last reason' };
  }
  const what = left.left === 0 ? 'every phase built, the report not written' : `${left.left} phase${left.left === 1 ? '' : 's'} left`;
  const read = note === null ? `Read ${run.plan} again and go on (there is no note yet)` : `Read ${run.note} and ${run.plan} again and go on from the note's \`## Next\``;
  const reason = `dforge auto run of ${run.plan}: ${what}. ${read}: ${left.next}. End your turn only with the report written or with \`Auto run stopped: <reason>\`.`;
  return { answer: { decision: 'block', reason }, run: { ...next, lastReason: null }, owner: null, log: `block: ${what} (counted ${counted})` };
}

/** SessionStart after a compaction: the rules again, under Stop's conditions. */
export function decideStart({ input, run, owner, plan, note, reportExists }) {
  if (input.source !== 'compact' || !isOwn(input, run)) return NOTHING(run);
  const taken = superseded(run, owner);
  if (taken !== null) return taken;
  if (run.state !== 'on') return NOTHING(run);
  if (plan === null) return { answer: null, run, owner: null, log: `error: ${run.plan} cannot be read` };
  if (leftOf(plan, note, reportExists) === null) return NOTHING(run);
  const text = [
    `dforge auto run of ${run.plan}, after a compaction (dforge:handoff's codex-run.md):`,
    note === null
      ? `1. Read the plan ${run.plan} again, and go on from its first phase not done (there is no note yet).`
      : `1. Read the note ${run.note} and the plan ${run.plan} again, and go on from the note's \`## Next\`.`,
    '2. Do not end your turn while a phase or the report is left, and ask nothing: "phase done, shall I go on?" is no stop.',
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
