import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gateStates } from '../checks.mjs';
import { head, relative, uncommitted } from '../repo.mjs';
import { runCommand } from '../run.mjs';
import { loadState, planState, updateState } from '../state.mjs';
import { activePlan, refreshHud } from '../status.mjs';
import { fail, nowIso, shortSha, tail } from '../util.mjs';

// Runs the gates in order and records each result against the head commit.
// Without names it runs only the gates that are due: a pass still stands
// while nothing the gate covers has changed, and a gate with `paths` that
// this branch does not touch has nothing to prove. It stops running at the
// first gate that fails, since the gates are listed cheapest first.
// A check CI cannot run has no default budget, and says why it is local.
export function gateConfigProblems(ctx) {
  return ctx.config.gates.filter(gate => gate.ci === false).flatMap(gate => [
    ...(gate.why ? [] : [`gate ${gate.name} has "ci": false but no "why": say why CI cannot run it`]),
    ...(gate.timeout ? [] : [`gate ${gate.name} has "ci": false but no "timeout": give it its own budget in seconds`]),
  ]);
}

export async function runGates(ctx, { names = [], force = false, keepGoing = false, final = false, since, out }) {
  const all = ctx.config.gates;
  const misconfigured = gateConfigProblems(ctx);
  if (misconfigured.length) fail(misconfigured[0]);
  const unknown = names.filter(name => !all.some(gate => gate.name === name));
  if (unknown.length) fail(`no gate named ${unknown.join(', ')}; configured: ${all.map(gate => gate.name).join(', ') || 'none'}`);
  const state = loadState(ctx.paths);
  const active = activePlan(ctx, state);
  const states = gateStates(ctx, active && planState(state, active.slug), head(ctx.root), { final: final || names.length > 0, since });
  const selected = names.length ? states.filter(entry => names.includes(entry.gate.name)) : states;
  const results = [];
  const changes = () => uncommitted(ctx).map(entry => `${entry.code} ${entry.file}`);
  const shaBefore = head(ctx.root);
  const changesBefore = changes();
  // A pass on uncommitted changes says nothing about the commit.
  const dirty = changesBefore.length > 0;
  let stopped = null;
  let waiting = 0;
  for (const { gate, run, state: standing } of selected) {
    if (!names.length && !force && standing === 'held') {
      out(`held  ${gate.name} (passed at ${shortSha(run.sha)}; nothing it covers has changed)`);
      continue;
    }
    if (!names.length && !force && standing === 'unaffected') {
      out(`n/a   ${gate.name} (this branch changes none of its paths)`);
      continue;
    }
    const logFile = path.join(ctx.paths.logs, active?.slug ?? '_', `gate-${gate.name}.log`);
    fs.rmSync(logFile, { force: true });
    let green = null;
    if (gate.green !== undefined) {
      try {
        if (typeof gate.green !== 'string') throw new Error(`a ${typeof gate.green}, not a string`);
        green = new RegExp(gate.green, 'm');
      } catch (error) {
        results.push({ name: gate.name, ok: false, seconds: 0 });
        out(`FAIL  ${gate.name}: green is not a valid pattern (${error.message})`);
        continue;
      }
    }
    if (stopped) {
      waiting += 1;
      out(`skip  ${gate.name} (not run: ${stopped} failed)`);
      continue;
    }
    const budget = gate.timeout ?? ctx.config.gateTimeout;
    const result = await runCommand(gate.cmd, { cwd: ctx.root, timeoutSeconds: budget, logFile, env: ctx.env });
    const matched = !green || !result.ok || green.test(result.output);
    results.push({ name: gate.name, ok: result.ok && matched, seconds: Number(result.seconds.toFixed(1)) });
    if (result.ok && matched) {
      out(`ok    ${gate.name} (${result.seconds.toFixed(1)}s)`);
      continue;
    }
    if (!keepGoing) stopped = gate.name;
    out(result.ok
      ? `FAIL  ${gate.name}: output does not match green /${gate.green}/ (${result.seconds.toFixed(1)}s)`
      : `FAIL  ${gate.name}: \`${gate.cmd}\` ${result.timedOut ? `timed out after ${budget}s${gate.timeout ? '' : '; set `timeout` (seconds) on the gate in docs/dflow/config.json if it needs longer'}` : `exited ${result.status}`} (${result.seconds.toFixed(1)}s)`);
    for (const line of tail(result.output, 30)) out(`      ${line}`);
    out(`      full log: ${relative(ctx.root, logFile)}`);
  }
  const sha = head(ctx.root);
  const changesAfter = changes();
  const edited = [...new Set([...changesBefore, ...changesAfter].filter(entry => !changesBefore.includes(entry) || !changesAfter.includes(entry)).map(entry => entry.slice(3)))];
  const moved = sha !== shaBefore ? 'the head commit moved' : edited.length ? `the working tree changed (${edited.join(', ')})` : null;
  if (moved) {
    out(`${moved} while the gates ran; nothing was recorded, since the gates did not run on one tree. Run \`dflow gate\` again once nothing else is changing the checkout; a file a gate writes itself belongs in .gitignore.`);
    refreshHud(ctx);
    return false;
  }
  if (results.length) {
    if (active) {
      const at = nowIso(ctx.env);
      updateState(ctx.paths, fresh => {
        const record = planState(fresh, active.slug);
        record.gateRuns ??= {};
        for (const result of results) {
          const gate = all.find(candidate => candidate.name === result.name);
          record.gateRuns[result.name] = { sha, at, ok: result.ok, dirty, seconds: result.seconds, cmd: gate.cmd, ...(gate.green === undefined ? {} : { green: gate.green }) };
        }
      });
    }
  }
  if (!all.length) out('No gates are configured; add them with `dflow init --gate "<name>=<command>"`.');
  else if (!results.length && !waiting) out(`Nothing to run at ${shortSha(sha)}: every gate's pass still stands. \`dflow gate --force\` runs them all again.`);
  refreshHud(ctx);
  return results.every(result => result.ok) && !waiting;
}

export async function run(ctx, argv, { out }) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { force: { type: 'boolean' }, 'keep-going': { type: 'boolean' }, final: { type: 'boolean' } },
  });
  return (await runGates(ctx, { names: positionals, force: values.force, keepGoing: values['keep-going'], final: values.final, out })) ? 0 : 1;
}
