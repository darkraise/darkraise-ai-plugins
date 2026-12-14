import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { amendedAcceptance, approvedPlan } from '../approval.mjs';
import { parseBoard, rewriteRow } from '../board.mjs';
import { gateStates, passHolds, settled } from '../checks.mjs';
import { blockedTasks, setField } from '../plan.mjs';
import { proofStatus } from '../proof.mjs';
import { baseCommit, changedSince, defaultBranch, head, relative, uncommitted } from '../repo.mjs';
import { diffStat, formatRange, lastOfProgramme, rowList } from '../carry.mjs';
import { checkpoint, finalScope, milestoneOf, reviewScope } from '../review.mjs';
import { runCommand } from '../run.mjs';
import { appendEvent, loadState, planState, updateState } from '../state.mjs';
import { loadFindings, refreshHud } from '../status.mjs';
import { git, gitOut, mustGit, readText, shortSha, tail, today } from '../util.mjs';
import { diagnose } from './doctor.mjs';
import { gateConfigProblems, runGates } from './gate.mjs';
import { requireActive } from './next.mjs';

const PROMOTED = { D: 'decisions.md', G: 'gotchas.md' };

const sameCommands = (known, line) => Array.isArray(known?.commands) && known.commands.join('\n') === line.commands.join('\n');

// Runs the acceptance commands whose pass does not stand at this commit. A
// pass stands while only the living docs have changed since, and a command a
// gate has just passed is not run a second time. Under --check, or when
// `hold` says a cheaper condition is unmet, nothing is run: those lines are
// returned as pending, since only running them can show whether they hold.
async function acceptance(ctx, active, record, sha, hold, out, final) {
  const problems = [];
  const pending = [];
  record.acceptance ??= {};
  const byGate = new Map(gateStates(ctx, record, sha, { final }).filter(entry => passHolds(ctx, entry.run, null, { sha })).map(entry => [entry.gate.cmd, entry.gate.name]));
  for (const line of active.plan.acceptance.filter(candidate => !candidate.ui)) {
    const known = record.acceptance[line.id];
    if (sameCommands(known, line) && passHolds(ctx, known, null, { sha })) continue;
    if (hold) {
      pending.push(`${line.id}: ${line.commands.map(command => `\`${command}\``).join(', ')}`);
      continue;
    }
    for (const command of line.commands) {
      if (byGate.has(command)) {
        record.acceptance[line.id] = { ok: true, sha, commands: line.commands };
        out(`held  ${line.id}: \`${command}\` passed as the gate ${byGate.get(command)}`);
        continue;
      }
      const logFile = path.join(ctx.paths.logs, active.slug, `acceptance-${line.id}.log`);
      fs.rmSync(logFile, { force: true });
      const result = await runCommand(command, { cwd: ctx.root, timeoutSeconds: ctx.config.gateTimeout, logFile, env: ctx.env });
      record.acceptance[line.id] = { ok: result.ok, sha, commands: line.commands };
      if (result.ok) continue;
      problems.push(`${line.id} fails: \`${command}\` ${result.timedOut ? `timed out after ${ctx.config.gateTimeout}s` : `exited ${result.status}`}`);
      for (const text of tail(result.output, 15)) out(`      ${text}`);
      break;
    }
  }
  return { problems, pending };
}

// What keeps a recorded review from standing for `scope`: none recorded, a
// lower tier, a carried plan it did not cover, or code changed after it.
function reviewProblems(ctx, review, scope, { name, skill, flag }) {
  if (!review) return [`no ${name} is recorded; this diff needs tier ${scope.tier} (${skill})`];
  const problems = [];
  if (review.tier < scope.tier) problems.push(`the recorded ${name} is tier ${review.tier}; this diff needs tier ${scope.tier}`);
  const uncovered = scope.carried.map(entry => entry.row).filter(row => !(review.covers ?? []).includes(row));
  if (uncovered.length) problems.push(`the recorded ${name} does not cover the carried plan(s) of ${rowList(uncovered)}; review them and run \`dflow review record${flag}\` again`);
  // Fixes made after the review are expected, so the review is recorded
  // once they are in. Code committed after that has been seen by nobody.
  const since = changedSince(ctx, review.sha)?.filter(file => !(file.startsWith('docs/dflow/') && file.endsWith('.md')));
  if (!since) problems.push(`the recorded ${name} is of ${shortSha(review.sha)}, which git cannot compare with HEAD any more; review again and run \`dflow review record${flag}\``);
  else if (since.length) problems.push(`${since.length} file(s) changed after the recorded ${name} (${since.slice(0, 5).join(', ')}${since.length > 5 ? ', …' : ''}); review them and run \`dflow review record${flag}\` again`);
  return problems;
}

function proofProblems(ctx, active, sha) {
  const problems = [];
  for (const line of proofStatus(ctx, active, sha)) {
    if (line.state === 'missing') problems.push(`${line.id} (UI) has no proof; drive it in the running app and record it with \`dflow proof ${line.id}\``);
    if (line.state === 'stale' && !line.touched) problems.push(`${line.id} (UI) was proven at ${shortSha(line.proof.sha)}, which git cannot compare with HEAD any more; prove it again`);
    else if (line.state === 'stale') problems.push(`${line.id} (UI) was proven at ${shortSha(line.proof.sha)}, before ${line.touched.join(', ')} changed; prove it again`);
  }
  return problems;
}

function docsDelta(ctx, active, base) {
  const problems = [];
  for (const name of active.plan.docs) {
    const file = path.join(ctx.paths.docs, name);
    if (!fs.existsSync(file)) {
      problems.push(`Docs names ${name}, which does not exist in docs/dflow`);
      continue;
    }
    const kind = Object.keys(PROMOTED).find(key => PROMOTED[key] === name);
    if (kind && active.plan.log.some(entry => entry.kind === kind)) continue;
    const changed = gitOut(ctx.root, ['diff', '--name-only', `${base}..HEAD`, '--', relative(ctx.root, file)]);
    if (!changed) problems.push(kind ? `Docs names ${name}, but the plan log has no \`${kind}:\` line to promote and the file is unchanged` : `Docs names ${name}, but this branch does not change it`);
  }
  return problems;
}

function promote(ctx, active) {
  const date = today(ctx.env);
  const source = `plans/${path.basename(active.file)}`;
  const written = [];
  const decisions = active.plan.log.filter(entry => entry.kind === 'D');
  if (decisions.length) {
    const file = path.join(ctx.paths.docs, 'decisions.md');
    let text = readText(file) ?? '# Decisions\n';
    // Numbered within the plan: plans built side by side on separate branches
    // both append here, and a counter over the file would give two entries
    // the same number.
    decisions.forEach((entry, index) => {
      text = `${text.replace(/\s*$/, '')}\n\n## D-${active.slug}/${index + 1} · ${date}\n\n${entry.text}\n\nSource: ${source}${entry.task ? `, Task ${entry.task}` : ''}\n`;
    });
    fs.writeFileSync(file, text);
    written.push(`${decisions.length} decision(s) to decisions.md`);
  }
  const gotchas = active.plan.log.filter(entry => entry.kind === 'G');
  if (gotchas.length) {
    const file = path.join(ctx.paths.docs, 'gotchas.md');
    const text = readText(file) ?? '# Gotchas\n';
    fs.writeFileSync(file, `${text.replace(/\s*$/, '')}\n${gotchas.map(entry => `\n- ${entry.text} (${source}, ${date})`).join('')}\n`);
    written.push(`${gotchas.length} gotcha(s) to gotchas.md`);
  }
  return { written, decisions };
}

export async function run(ctx, argv, { out }) {
  const { values } = parseArgs({ args: argv, options: { check: { type: 'boolean' }, final: { type: 'boolean' } } });
  const state = loadState(ctx.paths);
  const active = requireActive(ctx, state);
  const record = planState(state, active.slug);
  const sha = head(ctx.root);
  const problems = [];
  const pending = [];

  const open = active.plan.tasks.filter(task => !task.done);
  const blocked = blockedTasks(active.plan);
  if (open.length) problems.push(`not every task is done: ${open.map(task => `Task ${task.number}${blocked.has(task.number) ? ' (blocked)' : ''}`).join(', ')}`);
  // The programme's last open row ends with the final in place of its ship.
  const { row: ownRow, rows } = milestoneOf(ctx, active);
  const tagged = Boolean(ownRow?.milestone);
  const last = lastOfProgramme(ctx, rows, ownRow);
  if (values.final && !tagged) problems.push('an untagged plan is its own programme and has no final: run `dflow ship`, which reviews it and runs every gate');
  else if (values.final && !last) problems.push('the final runs on the programme\'s last open row, and another tagged row is still open: run `dflow ship`');
  else if (!values.final && last) problems.push(`row ${ownRow.number} is the programme's last open row, so the final takes the place of its ship: /dflow:review --final, then \`dflow ship --final\``);
  const final = Boolean(values.final) && last;
  // Ship runs the acceptance commands the plan holds now, so a line changed
  // after approval counts only once the owner's agreement is on record.
  for (const change of amendedAcceptance(ctx, active).filter(entry => !entry.logged)) {
    problems.push(`Acceptance ${change.id} changed after approval with no record of the owner agreeing (was: ${change.was ?? 'absent'}; now: ${change.now ?? 'removed'}); ask the owner, then \`dflow log - A "${change.id}: <what changed> — agreed by the owner"\`, naming each command it runs in backticks`);
  }

  // An untracked file outside docs/dflow/ may be one the gates used, and the
  // commit would ship without it.
  const dirty = uncommitted(ctx);
  if (dirty.length) problems.push(`uncommitted changes: ${dirty.map(entry => entry.file).join(', ')}`);
  // Gates and acceptance can run for minutes; what they passed is the tree at
  // `sha`, and nothing else may be recorded or shipped on their word.
  const moved = () => {
    if (head(ctx.root) !== sha) return 'the head commit moved while ship ran its checks; run `dflow ship` again';
    const changed = uncommitted(ctx);
    return changed.length ? `the working tree changed while ship ran its checks: ${changed.map(entry => entry.file).join(', ')} (a file a check writes itself belongs in .gitignore)` : null;
  };

  // The conditions that cost nothing to check come first: gates and acceptance
  // commands can run for minutes, and are not run for a plan that could not
  // ship whatever they said.
  const cheap = [];
  const early = problems.length > 0;
  if (!early) cheap.push(...proofProblems(ctx, active, sha));
  // A plan on a milestone's row ships without the final gates, and carries
  // its review to the milestone's last plan when it is small and safe.
  const carry = tagged && !early && checkpoint(ctx, active).action === 'carry';
  // A review covers the milestone's carried plans with this one.
  const scope = carry ? null : reviewScope(ctx, active);
  const covered = scope?.carried.map(entry => entry.row) ?? [];
  if (scope) cheap.push(...reviewProblems(ctx, record.review, scope, { name: 'review', skill: '/dflow:review', flag: '' }));
  const programmeScope = final ? finalScope(ctx, active) : null;
  if (programmeScope) cheap.push(...reviewProblems(ctx, record.finalReview, programmeScope, { name: 'final review', skill: '/dflow:review --final', flag: ' --final' }));
  // Every gate is due at the final, and at the ship of an untagged plan.
  const allGates = !tagged || final;
  const findings = loadFindings(ctx, active.slug);
  const blocking = findings.filter(finding => finding.status === 'open' && finding.severity === 'blocking');
  if (blocking.length) cheap.push(`${blocking.length} blocking finding(s) are open: ${blocking.map(finding => finding.id).join(', ')}`);

  const base = baseCommit(ctx.root, ctx.config) ?? approvedPlan(ctx, active)?.commit;
  if (base) cheap.push(...docsDelta(ctx, active, base));
  cheap.push(...diagnose(ctx, { plans: [active], notes: false }).map(problem => `doctor: ${problem}`));
  cheap.push(...gateConfigProblems(ctx));

  if (!early) {
    const hold = values.check || cheap.length > 0;
    // At the final a gate counts as unaffected only when no plan of the
    // programme touched its paths.
    const since = programmeScope?.range.base;
    const due = gateStates(ctx, record, sha, { final: allGates, since }).filter(entry => !settled(entry)).map(entry => entry.gate.name);
    if (due.length) {
      if (hold) pending.push(`the gates: ${due.join(', ')}`);
      else if (!await runGates(ctx, { final: allGates, since, out })) problems.push('a gate fails');
    }
    // runGates saved its own results meanwhile.
    record.gateRuns = planState(loadState(ctx.paths), active.slug).gateRuns;
    const accepted = await acceptance(ctx, active, record, sha, hold, out, allGates);
    problems.push(...accepted.problems);
    pending.push(...accepted.pending);
    const movedDuring = hold ? null : moved();
    if (movedDuring) problems.push(movedDuring);
    else if (!hold) {
      updateState(ctx.paths, latest => {
        planState(latest, active.slug).acceptance = record.acceptance;
      });
    }
  }
  problems.push(...cheap);

  if (problems.length) {
    out(`Not done: ${problems.length} condition(s) of the definition of done are unmet.`);
    for (const problem of problems) out(`- ${problem}`);
    if (pending.length) out(`Not yet run, \`dflow ship\` runs them: ${pending.join('; ')}`);
    return 1;
  }
  const declined = findings.filter(finding => finding.status === 'declined');
  if (values.check) {
    if (pending.length) out(`Nothing is unmet at ${shortSha(sha)}. \`dflow ship\` still has to run: ${pending.join('; ')}`);
    else out(`Ready to ship: every condition of the definition of done holds at ${shortSha(sha)}.`);
    return 0;
  }

  const movedLate = moved();
  if (movedLate) {
    out(`Not shipped: ${movedLate}.`);
    return 1;
  }

  // Everything ship writes, so that a refused closing commit can be undone
  // and so that nothing else under docs/dflow rides along.
  const boardText = readText(ctx.paths.board);
  const row = boardText && parseBoard(boardText).rows.find(candidate => String(candidate.number) === String(active.plan.fields.board));
  const touched = [active.file, path.join(ctx.paths.docs, 'decisions.md'), path.join(ctx.paths.docs, 'gotchas.md'), ...(row ? [ctx.paths.board] : [])];
  const before = new Map(touched.map(file => [file, readText(file)]));
  const restore = () => {
    git(ctx.root, ['reset', '-q', '--', ...touched.map(file => relative(ctx.root, file))]);
    for (const [file, text] of before) {
      if (text === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, text);
    }
  };

  const { written, decisions } = promote(ctx, active);
  const date = today(ctx.env);
  let planText = setField(readText(active.file), 'Shipped', date);
  if (tagged) {
    planText = setField(planText, 'Range', formatRange(base, diffStat(ctx, base).map(entry => entry.file)));
    if (carry) planText = setField(planText, 'Carried', 'yes');
    if (covered.length) planText = setField(planText, 'Reviewed', rowList(covered));
    if (programmeScope) planText = setField(planText, 'Final', `${sha} ${rowList(programmeScope.rows)}`);
  }
  fs.writeFileSync(active.file, planText);
  const note = carry ? `unreviewed ${shortSha(base)}`
    : programmeScope ? `final ${shortSha(sha)} ${rowList(programmeScope.rows)}`
      : `shipped ${date}${covered.length ? `; reviewed ${rowList(covered)}` : ''}`;
  if (row) fs.writeFileSync(ctx.paths.board, rewriteRow(boardText, row.number, { state: 'done', note }));
  const changed = touched.filter(file => readText(file) !== before.get(file)).map(file => relative(ctx.root, file));
  mustGit(ctx.root, ['add', '--', ...changed]);
  const commit = git(ctx.root, ['commit', '-q', '-m', `docs(dflow): ship ${active.slug}`.slice(0, 72), '--', ...changed]);
  if (!commit.ok) {
    restore();
    out(`The closing commit failed, so the plan is not shipped and nothing was changed:\n${(commit.stderr || commit.stdout).trim()}`);
    return 1;
  }
  appendEvent(ctx, { plan: active.slug, event: 'shipped', commit: head(ctx.root) });
  refreshHud(ctx);

  out(`Shipped ${active.rel} at ${shortSha(head(ctx.root))}${written.length ? `; promoted ${written.join(' and ')}` : ''}. Board row ${row ? row.number : '-'} is done.`);
  for (const finding of declined) out(`Declined finding for the owner to see: ${finding.id} ${finding.severity} ${finding.file}:${finding.line} ${finding.claim} — ${finding.note}`);
  if (decisions.length) {
    out('Durable facts to file in darkmem memory (one per entry), if its tools are available:');
    for (const entry of decisions) out(`- ${entry.text}`);
  }
  out(`Now offer the owner: open a pull request, or merge into ${defaultBranch(ctx.root, ctx.config)}. Push only after they say so.`);
  return 0;
}
