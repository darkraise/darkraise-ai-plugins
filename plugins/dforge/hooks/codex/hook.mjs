// dforge's Codex hook: `node hook.mjs <event>`, the event's input on stdin, its
// answer on stdout. It reads the session's file, the plan's owner record, the
// plan, the note, the deferred items and the report, by absolute path, and
// starts no process. Each decision of a bound session is a line in
// ${PLUGIN_DATA}/runs.log, and an error of its own is a line there too. A turn
// that gets no answer ends, and the run with it: a file that is held for a
// moment is asked for again, and one that cannot be written takes no answer
// away. It always exits 0.
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { parseKept } from '../cockpit/kept.mjs';
import { parseReport } from '../cockpit/model.mjs';
import { decideInterrupt, decidePrompt, decideStart, decideStop, itemsOfPlan, lostRun, notStarted, ownerKey, parseStart, placeOfPlan, resolveStart } from './run.mjs';

const DECIDE = { UserPromptSubmit: decidePrompt, Stop: decideStop, SessionStart: decideStart, Interrupt: decideInterrupt };

const event = process.argv[2];
const data = process.env.PLUGIN_DATA;
let input = {};

// The waits before another try: a scanner, a backup or an editor holds a file for a moment, and Windows then lets nobody read it, or put another in its place.
const READ_WAITS = [50, 150, 400];
const WRITE_WAITS = [50, 80, 120];
function tried(act, waits) {
  for (const wait of waits) {
    try {
      return act();
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
  return act();
}

// Null for what is not there, and for a folder: a start line may name one.
const readText = path => tried(() => (statSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, 'utf8') : null), READ_WAITS);

function log(line) {
  const who = typeof input.session_id === 'string' ? input.session_id : '-';
  try {
    // Codex need not have made the data folder yet: a refused start writes no other file.
    mkdirSync(data, { recursive: true });
    appendFileSync(join(data, 'runs.log'), `${new Date().toISOString()} ${who} ${event} ${line.replace(/\s*\n\s*/g, ' ')}\n`);
  } catch {
    // Nothing more can be told.
  }
}

/** One of its own files: `value` null for none, and for one that cannot be read, which the log tells; `isBroken` where that is for good, as a power cut leaves it. */
function readOwn(path) {
  const unread = (why, isBroken) => {
    log(`error: ${path} cannot be read and counts as none: ${why}`);
    return { value: null, isBroken };
  };
  try {
    const text = readText(path);
    const value = text === null ? null : parseKept(text);
    return text === null || value !== null ? { value, isBroken: false } : unread('it is cut short', true);
  } catch (error) {
    return unread(error.message, false);
  }
}

/** Puts a file of its own in the place of the one that stands there, in one step; false, with a line in the log, when the system will not have it. */
function keep(path, value) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
    tried(() => renameSync(temporary, path), WRITE_WAITS);
    return true;
  } catch (error) {
    log(`error: ${error.message}`);
  }
  try {
    rmSync(temporary, { force: true });
  } catch {
    // It was never made, or it is held as well.
  }
  return false;
}

const answer = said => said !== null && process.stdout.write(JSON.stringify(said));

function main() {
  const decide = DECIDE[event];
  if (!data || !decide) return;
  const stdin = readFileSync(0, 'utf8');
  input = stdin.trim() === '' ? {} : JSON.parse(stdin);
  if (typeof input.session_id !== 'string' || !/^[\w-]+$/.test(input.session_id)) return;
  const runPath = join(data, 'runs', `${input.session_id}.json`);
  const { value: run, isBroken } = readOwn(runPath);
  const isOwners = event === 'UserPromptSubmit' && !input.agent_id;
  const started = isOwners ? parseStart(input.prompt) : null;
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();
  const planPath = started === null ? run?.plan ?? null : resolveStart(started, cwd);
  if (planPath === null) {
    if (!isBroken || !isOwners) return;
    answer(lostRun(runPath));
    // Told once: from here on it is a session with no run.
    renameSync(runPath, `${runPath}.broken`);
    return;
  }
  const ownerPath = join(data, 'plans', `${ownerKey(planPath)}.json`);
  const place = placeOfPlan(planPath);
  const report = readText(place.report);
  let out = decide({
    input, run, owner: readOwn(ownerPath).value, plan: readText(planPath), note: readText(place.note), items: readText(itemsOfPlan(planPath)),
    reportExists: report !== null, reportError: report === null ? null : (parseReport(report).error ?? null),
    now: new Date().toISOString(), planPath: started === null ? null : planPath,
  });
  // A run is held once it is written down, and only then is the session told so. Any other answer goes out first: a record that cannot be written costs a record, and not the answer that keeps the run going.
  if (out.owner !== null) out = keep(ownerPath, out.owner) && keep(runPath, out.run) ? { ...out, run } : notStarted(run, 'its record could not be written. Send the line again.');
  answer(out.answer);
  if (out.run !== null && out.run !== run) keep(runPath, out.run);
  if (out.log !== null) log(out.log);
}

try {
  main();
} catch (error) {
  if (data) log(`error: ${error?.message ?? error}`);
}
process.exitCode = 0;
