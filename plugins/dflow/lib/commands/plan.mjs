import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { addRow, emptyBoard, parseBoard, rewriteRow } from '../board.mjs';
import { lintPlan, planHash, requiredLenses, setField, template } from '../plan.mjs';
import { currentBranch, relative } from '../repo.mjs';
import { appendEvent, loadState, planState, updateState } from '../state.mjs';
import { activePlan, loadFindings, loadPlan, openPlans, refreshHud } from '../status.mjs';
import { fail, git, mustGit, readText, today } from '../util.mjs';

function resolvePlan(ctx, name) {
  if (!name) {
    const active = activePlan(ctx);
    if (!active) fail('no plan is active on this branch; name the plan file');
    return active;
  }
  const candidates = [path.resolve(ctx.cwd, name), path.join(ctx.paths.plans, name), path.join(ctx.paths.plans, `${name}.md`)];
  const file = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (!file) fail(`no plan at ${name}`);
  return loadPlan(ctx, file);
}

export function linkBoardRow(ctx, { number, item, planRel, acceptance }) {
  let text = readText(ctx.paths.board) ?? emptyBoard(`${path.basename(ctx.root)} board`);
  if (number !== undefined) {
    const row = parseBoard(text).rows.find(candidate => candidate.number === number);
    if (!row) fail(`board row ${number} does not exist in ${relative(ctx.root, ctx.paths.board)}`);
    const owner = openPlans(ctx).find(entry => entry.rel === row.assigned && entry.rel !== planRel);
    if (owner) fail(`board row ${number} already belongs to the open plan ${owner.rel}; give this plan a row of its own`);
    const changes = { assigned: planRel };
    if (row.state === 'open') changes.state = 'planned';
    text = rewriteRow(text, number, changes);
  } else {
    ({ text, number } = addRow(text, { item, assigned: planRel, acceptance: acceptance ?? 'Every acceptance line of the plan passes', state: 'planned', note: '-' }));
  }
  fs.mkdirSync(path.dirname(ctx.paths.board), { recursive: true });
  fs.writeFileSync(ctx.paths.board, text);
  return number;
}

function create(ctx, argv, out) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { title: { type: 'string' }, board: { type: 'string' }, branch: { type: 'string' }, acceptance: { type: 'string' } },
  });
  const slug = positionals[0];
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail('usage: dflow plan new <slug> --title "<title>" [--board <row>]; the slug is lowercase letters, digits and dashes');
  if (!values.title) fail('--title is required');
  if (values.board !== undefined && !/^[0-9]+$/.test(values.board)) fail('--board takes a row number');
  const file = path.join(ctx.paths.plans, `${today(ctx.env)}-${slug}.md`);
  if (fs.existsSync(file)) fail(`${relative(ctx.root, file)} already exists`);
  const planRel = relative(ctx.root, file);
  const number = linkBoardRow(ctx, { number: values.board === undefined ? undefined : Number(values.board), item: values.title, planRel, acceptance: values.acceptance });
  fs.mkdirSync(ctx.paths.plans, { recursive: true });
  fs.writeFileSync(file, template({ title: values.title, branch: values.branch ?? currentBranch(ctx.root) ?? '…', board: number }));
  updateState(ctx.paths, state => {
    state.plan = planRel;
  });
  appendEvent(ctx, { plan: path.basename(file, '.md'), event: 'planned' });
  out(`Created ${planRel}, linked to board row ${number}. Fill it in, then run \`dflow plan check\`.`);
  refreshHud(ctx);
  return 0;
}

function check(ctx, argv, out) {
  const entry = resolvePlan(ctx, argv[0]);
  const { errors, warnings } = lintPlan(entry.plan);
  for (const warning of warnings) out(`warning: ${warning}`);
  if (!errors.length) {
    out(`${entry.rel}: ${entry.plan.tasks.length} tasks, ${entry.plan.acceptance.length} acceptance lines; no problems`);
    return 0;
  }
  out(`${entry.rel}: ${errors.length} problem(s)`);
  for (const error of errors) out(`- ${error}`);
  return 1;
}

function approve(ctx, argv, out) {
  const entry = resolvePlan(ctx, argv[0]);
  const { errors } = lintPlan(entry.plan);
  if (errors.length) fail(`${entry.rel} does not lint (${errors.length} problem(s)); run \`dflow plan check\``);
  if (entry.plan.fields.approved) fail(`${entry.rel} was approved on ${entry.plan.fields.approved}`);
  const required = requiredLenses(entry.plan);
  const panel = planState(loadState(ctx.paths), entry.slug).panel;
  if (!panel) fail(`no panel is recorded for ${entry.rel}; run the plan panel, then \`dflow review record --plan --lenses ${required.join(',')}\``);
  if (panel.hash !== planHash(entry.text)) fail(`${entry.rel} changed since the panel reviewed it; have the panel check the change, then record it again`);
  const missing = required.filter(lens => !panel.lenses.includes(lens));
  if (missing.length) fail(`the recorded panel lacks the lens(es) this plan needs: ${missing.join(', ')}`);
  const open = loadFindings(ctx, entry.slug).filter(finding => finding.status === 'open');
  if (open.length) fail(`${open.length} open finding(s) of the plan: ${open.map(finding => finding.id).join(', ')}; fix or decline each with \`dflow review resolve\``);
  const boardBefore = readText(ctx.paths.board);
  const committed = [entry.rel];
  const row = Number(entry.plan.fields.board);
  // The row is linked first: it is the step that can refuse, and nothing has
  // been written yet.
  if (Number.isInteger(row) && boardBefore !== null) {
    linkBoardRow(ctx, { number: row, planRel: entry.rel });
    committed.push(relative(ctx.root, ctx.paths.board));
  }
  fs.writeFileSync(entry.file, setField(entry.text, 'Approved', today(ctx.env)));
  mustGit(ctx.root, ['add', '--', ...committed]);
  const commit = git(ctx.root, ['commit', '-q', '-m', `docs(dflow): approve plan ${entry.slug}`.slice(0, 72), '--', ...committed]);
  if (!commit.ok) {
    // An approval without its commit would leave no baseline to compare
    // later verify edits against.
    fs.writeFileSync(entry.file, entry.text);
    if (boardBefore !== null) fs.writeFileSync(ctx.paths.board, boardBefore);
    git(ctx.root, ['reset', '-q', '--', ...committed]);
    fail(`the approval commit failed and the plan is not approved:\n${(commit.stderr || commit.stdout).trim()}`);
  }
  updateState(ctx.paths, state => {
    state.plan = entry.rel;
  });
  appendEvent(ctx, { plan: entry.slug, event: 'approved' });
  out(`Approved ${entry.rel} and committed it. Next: /dflow:build`);
  refreshHud(ctx);
  return 0;
}

function use(ctx, argv, out) {
  const entry = resolvePlan(ctx, argv[0] ?? fail('usage: dflow plan use <file>'));
  updateState(ctx.paths, state => {
    state.plan = entry.rel;
  });
  out(`Active plan: ${entry.rel}`);
  refreshHud(ctx);
  return 0;
}

export async function run(ctx, argv, { out }) {
  const [action, ...rest] = argv;
  if (action === 'new') return create(ctx, rest, out);
  if (action === 'check') return check(ctx, rest, out);
  if (action === 'approve') return approve(ctx, rest, out);
  if (action === 'use') return use(ctx, rest, out);
  fail('usage: dflow plan new|check|approve|use');
}
