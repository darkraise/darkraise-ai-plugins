// dforge's Codex hook: `node hook.mjs <event>`, the event's input on stdin, its
// answer on stdout. It reads the session's file, the plan's owner record, the
// plan, the note, the deferred items and the report, by absolute path, and
// starts no process. Each decision of a bound session is a line in
// ${PLUGIN_DATA}/runs.log; an error of its own is a line there too, and then it
// prints nothing and exits 0.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { parseReport } from '../cockpit/model.mjs';
import { decideInterrupt, decidePrompt, decideStart, decideStop, itemsOfPlan, ownerKey, parseStart, placeOfPlan, resolveStart } from './run.mjs';

const DECIDE = { UserPromptSubmit: decidePrompt, Stop: decideStop, SessionStart: decideStart, Interrupt: decideInterrupt };

const event = process.argv[2];
const data = process.env.PLUGIN_DATA;
let input = {};

// Null for what is not there, and for a folder: a start line may name one.
const readText = path => (statSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, 'utf8') : null);
const readJson = path => {
  const text = readText(path);
  return text === null ? null : JSON.parse(text);
};
function writeJson(path, value) {
  mkdirSync(resolve(path, '..'), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}
function log(line) {
  // Codex need not have made the data folder yet: a refused start writes no other file.
  mkdirSync(data, { recursive: true });
  const who = typeof input.session_id === 'string' ? input.session_id : '-';
  appendFileSync(join(data, 'runs.log'), `${new Date().toISOString()} ${who} ${event} ${line.replace(/\s*\n\s*/g, ' ')}\n`);
}

function main() {
  const decide = DECIDE[event];
  if (!data || !decide) return;
  const stdin = readFileSync(0, 'utf8');
  input = stdin.trim() === '' ? {} : JSON.parse(stdin);
  if (typeof input.session_id !== 'string' || !/^[\w-]+$/.test(input.session_id)) return;
  const runPath = join(data, 'runs', `${input.session_id}.json`);
  const run = readJson(runPath);
  const started = event === 'UserPromptSubmit' && !input.agent_id ? parseStart(input.prompt) : null;
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();
  const planPath = started === null ? run?.plan ?? null : resolveStart(started, cwd);
  if (planPath === null) return;
  const ownerPath = join(data, 'plans', `${ownerKey(planPath)}.json`);
  const place = placeOfPlan(planPath);
  const report = readText(place.report);
  const out = decide({
    input, run, owner: readJson(ownerPath), plan: readText(planPath), note: readText(place.note), items: readText(itemsOfPlan(planPath)),
    reportExists: report !== null, reportError: report === null ? null : (parseReport(report).error ?? null),
    now: new Date().toISOString(), planPath: started === null ? null : planPath,
  });
  if (out.run !== null && out.run !== run) writeJson(runPath, out.run);
  if (out.owner !== null) writeJson(ownerPath, out.owner);
  // The answer first: a log that cannot be written does not take it away.
  if (out.answer !== null) process.stdout.write(JSON.stringify(out.answer));
  if (out.log !== null) log(out.log);
}

try {
  main();
} catch (error) {
  try {
    if (data) log(`error: ${error?.message ?? error}`);
  } catch {
    // Nothing more can be told: the hook stays silent.
  }
}
process.exitCode = 0;
