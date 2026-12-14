import fs from 'node:fs';
import path from 'node:path';
import { amendedAcceptance } from './approval.mjs';
import { boardCounts, parseBoard } from './board.mjs';
import { carriedPlans, lastOfProgramme } from './carry.mjs';
import { gateStates, gateSummary } from './checks.mjs';
import { contextSize, formatTokens } from './context.mjs';
import { nextTask, parsePlan, sectionText, taskStates, taskText } from './plan.mjs';
import { currentBranch, head, listPlans, relative } from './repo.mjs';
import { loadState, planState } from './state.mjs';
import { capLines, nowIso, readJson, readText, shortSha, writeJson } from './util.mjs';

export function loadPlan(ctx, file) {
  const text = readText(file);
  if (text === null) return null;
  return { file, rel: relative(ctx.root, file), slug: path.basename(file, '.md'), text, plan: parsePlan(text) };
}

export function openPlans(ctx) {
  return listPlans(ctx.paths).map(file => loadPlan(ctx, file)).filter(entry => entry && !entry.plan.fields.shipped);
}

// The plan this checkout is building: the unshipped plan naming this branch,
// else the one last chosen with `dflow plan use`.
export function activePlan(ctx, state = loadState(ctx.paths)) {
  const open = openPlans(ctx);
  const branch = currentBranch(ctx.root);
  const onBranch = open.filter(entry => entry.plan.fields.branch === branch);
  if (onBranch.length === 1) return onBranch[0];
  const chosen = open.find(entry => entry.rel === state.plan);
  if (chosen && (onBranch.length === 0 || onBranch.includes(chosen))) return chosen;
  return onBranch[0] ?? null;
}

export function findingsFile(ctx, slug) {
  return path.join(ctx.paths.stateDir, 'review', slug, 'findings.json');
}

export function loadFindings(ctx, slug) {
  return readJson(findingsFile(ctx, slug), []);
}

export function buildModel(ctx) {
  const state = loadState(ctx.paths);
  const active = activePlan(ctx, state);
  const sha = head(ctx.root);
  const boardText = readText(ctx.paths.board);
  const board = boardText === null ? null : parseBoard(boardText);
  const model = {
    at: nowIso(ctx.env),
    branch: currentBranch(ctx.root),
    head: sha,
    plan: null,
    gates: null,
    review: null,
    board: board && { counts: boardCounts(board), row: null },
    context: null,
    workers: Object.values(state.workers ?? {}),
    // Plans that shipped carried, whose review a later plan of the milestone owes.
    carried: board ? carriedPlans(ctx, board.rows).map(({ row, plan }) => ({ row, plan })) : [],
    checks: [],
    next: '/dflow:plan — no plan is active on this branch',
  };
  const size = contextSize(ctx, state);
  if (size) model.context = { ...size, resetAt: ctx.config.context.resetAt };
  if (!active) return model;

  const record = planState(state, active.slug);
  const tasks = taskStates(active.plan);
  const upcoming = nextTask(tasks);
  const done = tasks.filter(task => task.done).length;
  const findings = loadFindings(ctx, active.slug);
  const open = findings.filter(finding => finding.status === 'open');
  model.plan = {
    file: active.rel,
    slug: active.slug,
    title: active.plan.title,
    approved: active.plan.fields.approved ?? null,
    total: tasks.length,
    done,
    blocked: tasks.filter(task => task.state === 'blocked').map(task => ({ number: task.number, reason: task.blockedReason })),
    current: upcoming && { number: upcoming.number, title: upcoming.title, state: upcoming.state },
    tasks: tasks.map(task => ({ number: task.number, title: task.title, state: task.state, run: task.run })),
    allDone: tasks.length > 0 && done === tasks.length,
  };
  model.gates = gateSummary(gateStates(ctx, record, sha), sha);
  model.review = {
    recorded: record.review ?? null,
    final: record.finalReview ?? null,
    open: open.length,
    blocking: open.filter(finding => finding.severity === 'blocking').length,
  };
  if (board) {
    const row = board.rows.find(candidate => String(candidate.number) === String(active.plan.fields.board));
    if (row) model.board.row = { number: row.number, state: row.state };
    // The programme's last open row ends with the final in place of its ship.
    if (lastOfProgramme(ctx, board.rows, row)) model.final = { row: row.number };
  }

  for (const change of amendedAcceptance(ctx, active).filter(entry => !entry.logged)) model.checks.push(`Acceptance ${change.id} changed after approval with no record of the owner agreeing; ship refuses it`);
  model.next = recommend(model, ctx);
  return model;
}

function recommend(model, ctx) {
  const { plan } = model;
  if (!plan.approved) return `dflow plan approve — ${plan.file} is not approved yet`;
  if (!plan.allDone) {
    if (plan.current) return `/dflow:build — Task ${plan.current.number}: ${plan.current.title}`;
    return `every remaining task is blocked or waits on a blocked task; resolve: ${plan.blocked.map(task => `Task ${task.number}`).join(', ')}`;
  }
  // The HUD draws this line too, so it names the step and no count.
  if (model.review.blocking) return 'fix the blocking findings (dflow review list), then dflow review verify';
  if (model.final && !model.review.recorded) return `/dflow:review --final, then dflow ship --final — row ${model.final.row} is the programme's last open row`;
  if (model.final && !model.review.final) return 'dflow review pack --final — the plan\'s own review is recorded; the final review of the programme is next (dflow:review skill, The final), then dflow ship --final';
  if (!model.review.recorded) return '/dflow:review — every task is done';
  if (model.checks.length) return `resolve before shipping: ${model.checks[0]}`;
  if (model.final) return 'dflow ship --final — it runs every gate, the final ones too';
  if (ctx.config.gates.length && (!model.gates || !model.gates.ok || model.gates.stale)) return '/dflow:ship — it runs the gates that have not passed on this code';
  return '/dflow:ship';
}

export function statusLines(model) {
  const lines = [];
  const { plan } = model;
  if (!plan) {
    lines.push(`dflow · no active plan on ${model.branch ?? 'a detached head'}`);
  } else {
    lines.push(`dflow · ${plan.title} · ${model.branch}`);
    const current = plan.current ? ` · Task ${plan.current.number} ${plan.current.state}` : '';
    const blocked = plan.blocked.length ? ` · ${plan.blocked.length} blocked` : '';
    lines.push(`Plan    ${plan.done}/${plan.total} done${current}${blocked} · ${plan.file}`);
    for (const task of plan.blocked) lines.push(`Blocked Task ${task.number}: ${task.reason}`);
    if (model.gates) lines.push(`Gates   ${model.gates.ok ? 'passed' : `failed (${model.gates.failed.join(', ')})`} at ${shortSha(model.gates.sha)}${model.gates.due.length ? ` · due again: ${model.gates.due.join(', ')}` : model.gates.stale ? ' · stale, the head moved' : ''}`);
    else lines.push('Gates   not run');
    const review = model.review.recorded ? `tier ${model.review.recorded.tier} at ${shortSha(model.review.recorded.sha)}` : 'not run';
    lines.push(`Review  ${review}${model.review.open ? ` · ${model.review.open} open, ${model.review.blocking} blocking` : ''}`);
  }
  if (model.board) {
    const counts = Object.entries(model.board.counts).map(([state, count]) => `${count} ${state}`).join(' · ') || 'empty';
    lines.push(`Board   ${model.board.row ? `#${model.board.row.number} ${model.board.row.state} · ` : ''}${counts}`);
  }
  for (const entry of model.carried ?? []) lines.push(`Carried #${entry.row} ${entry.plan}: unreviewed until its milestone's last plan reviews it`);
  if (model.context) lines.push(`Context ${formatTokens(model.context.tokens)}${model.context.window ? ` of ${formatTokens(model.context.window)}` : ''} · resets at ${formatTokens(model.context.resetAt)}`);
  for (const check of model.checks) lines.push(`Check   ${check}`);
  lines.push(`Next    ${model.next}`);
  return lines;
}

export function briefLines(model) {
  if (!model.plan) return [];
  const { plan } = model;
  return [
    `dflow: plan "${plan.title}" (${plan.file}) is ${plan.done}/${plan.total} done on ${model.branch}.`,
    `Next: ${model.next}`,
  ];
}

export function taskBrief(ctx, active, task, { designLimit = 40 } = {}) {
  const { plan } = active;
  const lines = [
    `Plan: ${plan.title} (${active.rel})`,
    `Goal: ${plan.fields.goal ?? ''}`,
  ];
  const design = designLimit > 0 ? sectionText(plan, 'design', designLimit) : [];
  if (design.length) lines.push('', '## Design', ...design);
  lines.push('', ...taskText(plan, task));
  const notes = plan.log.filter(entry => entry.task === task.number);
  if (notes.length) lines.push('', 'Log for this task:', ...notes.map(entry => `- ${entry.date} ${entry.kind}: ${entry.text}`));
  return capLines(lines, 90, more => `… ${more} more lines; read ${active.rel}`);
}

export function refreshHud(ctx, model) {
  // Only a repository that uses dflow gets a .dflow directory.
  if (!fs.existsSync(ctx.paths.docs)) return;
  try {
    writeJson(ctx.paths.hud, model ?? buildModel(ctx));
  } catch {
    // The HUD is a view; a failure to refresh it must not fail the command.
  }
}
