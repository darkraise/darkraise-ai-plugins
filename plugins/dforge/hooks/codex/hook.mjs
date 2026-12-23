// dforge's Codex hook: `node hook.mjs <event>`, the event's input on stdin, its
// answer on stdout. It reads the session's file, the plan's owner record, the
// plan, the note, the deferred items and the report, and at a start line what
// the cockpit keeps of the auto run in that checkout, by absolute path, and
// starts no process. Each decision of a bound session is a line in
// ${PLUGIN_DATA}/runs.log, and an error of its own is a line there too. A turn
// that gets no answer ends, and the run with it: a file that is held for a
// moment is asked for again, and one that cannot be written takes no answer
// away. It always exits 0.
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { checkoutName, parseKept, runsFile } from '../cockpit/kept.mjs';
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
const readAs = (path, read) => tried(() => (statSync(path, { throwIfNoEntry: false })?.isFile() ? read(readFileSync(path, 'utf8')) : null), READ_WAITS);
const readText = path => readAs(path, text => text);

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

/** One of its own files: `value` null for none, and for one that cannot be read, which the log tells. `isBroken`: a power cut left it cut short, and it stays so, since they are put in place in one step. */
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

/**
 * The checkout that a plan stands in, by its main checkout and the name it goes by there, as the engine tells the cockpit
 * (plan 2026-12-22-2340-where-data-lives, D2): the nearest folder at or above the one with docs/dforge that holds .git. In a
 * linked worktree that is a file, which leads to the git folder that all of them share: the main checkout's, or a bare
 * repository.
 */
function checkoutOf(planPath) {
  const at = planPath.lastIndexOf('docs/dforge/');
  const start = resolve(at < 0 ? dirname(planPath) : planPath.slice(0, at));
  const hasGit = folder => existsSync(join(folder, '.git'));
  let root = start;
  while (!hasGit(root) && dirname(root) !== root) root = dirname(root);
  if (!hasGit(root)) root = start;
  let main = root;
  const link = readText(join(root, '.git'));
  if (link !== null) {
    const own = resolve(root, /^gitdir:\s*(\S.*?)\s*$/m.exec(link)[1]);
    const shared = readText(join(own, 'commondir'));
    // A submodule has none, nor a repository whose git folder is kept elsewhere: each is its own main checkout.
    const common = shared === null ? null : resolve(own, shared.trim());
    if (common !== null) main = basename(common) === '.git' ? dirname(common) : common;
  }
  const [mainRoot, own] = [main, root].map(folder => realpathSync.native(folder).replace(/\\/g, '/'));
  return { main: mainRoot, name: checkoutName(mainRoot, own) };
}

/** What the cockpit keeps of the auto run in the checkout of a plan, as refuseBeside takes it. */
function besideAt(planPath) {
  let path;
  try {
    const { main, name } = checkoutOf(planPath);
    path = runsFile(main, name);
  } catch (error) {
    // The cockpit starts no run either where Git's own files lead nowhere.
    log(`error: which checkout ${planPath} stands in is not known: ${error.message}`);
    return {};
  }
  let writtenAt = Date.now();
  try {
    writtenAt = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? writtenAt;
    // One that does not parse may be in the middle of its writing: that throws, and it is asked for again.
    return { record: readAs(path, text => parseKept(text).run) ?? null };
  } catch {
    return { path, writtenAt };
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
  const [plan, report] = [readText(planPath), readText(place.report)];
  let out = decide({
    input, run, owner: readOwn(ownerPath).value, plan, note: readText(place.note), items: readText(itemsOfPlan(planPath)),
    reportExists: report !== null, reportError: report === null ? null : (parseReport(report).error ?? null),
    now: new Date().toISOString(), ...(started === null ? {} : { planPath, beside: plan === null ? {} : besideAt(planPath) }),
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
