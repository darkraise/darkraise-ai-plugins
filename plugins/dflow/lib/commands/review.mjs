import { parseArgs } from 'node:util';
import { head, relative } from '../repo.mjs';
import { addFinding, buildPack, checkpoint, factLines, finalScope, findingLine, milestoneOf, quotePresent, reviewScope, updateFindings, writeFinalPack, writePack } from '../review.mjs';
import { appendEvent, loadState, planState, updateState } from '../state.mjs';
import { loadFindings, refreshHud } from '../status.mjs';
import { LENSES, planHash } from '../plan.mjs';
import { lastOfProgramme } from '../carry.mjs';
import { fail, nowIso, readText } from '../util.mjs';
import { requireActive } from './next.mjs';

function taskOption(value) {
  if (value === undefined) return undefined;
  if (!/^[0-9]+$/.test(value)) fail('--task takes a task number');
  return Number(value);
}

const PARTS_HINT = (ctx, file, scope, flag) => `Over the ${ctx.config.review.maxLines}-line limit, in ${scope.parts.length} part(s): run the deep-review workflow with \`args: { "pack": "${file}", "parts": <the parts of \`dflow review pack${flag} --json\`>, "risk": ${Boolean(scope.risk)} }\`, then \`dflow review record${flag} --part <n>\` for each part it reviewed, then \`dflow review verify\`.`;

const TIER_HINT = flag => [`Tier 0: check the diff against Acceptance yourself, then \`dflow review record${flag} --tier 0\`.`,
  'Tier 1: dispatch one dflow:reviewer with the pack path, then `dflow review verify`.',
  'Tier 2: run the deep-review workflow with the pack path, then `dflow review verify`.'];

function finalPack(ctx, active, json, out) {
  const scope = finalScope(ctx, active);
  if (json) {
    out(JSON.stringify(scope, null, 2));
    return 0;
  }
  const file = writeFinalPack(ctx, active, scope);
  out(`Final review of the programme ${scope.rows.map(row => `#${row}`).join(' ')}, tier ${scope.tier}: ${scope.files.length} files, ${scope.lines} changed lines from ${scope.range.base.slice(0, 7)}.`);
  out(`Pack: ${file}`);
  out(scope.parts ? PARTS_HINT(ctx, file, scope, ' --final') : `${TIER_HINT(' --final')[scope.tier]} Record it with \`dflow review record --final --tier ${scope.tier}\`.`);
  return 0;
}

function pack(ctx, active, argv, out) {
  const { values } = parseArgs({ args: argv, options: { json: { type: 'boolean' }, final: { type: 'boolean' } } });
  if (values.final) return finalPack(ctx, active, values.json, out);
  const point = checkpoint(ctx, active);
  if (point.action === 'carry') {
    if (values.json) out(JSON.stringify(point, null, 2));
    else out(`carried: ${point.lines} unreviewed line(s) in milestone ${milestoneOf(ctx, active).row.milestone}, under the ${ctx.config.review.minLines}-line minimum, and another row of it is open. No pack: \`dflow ship\` ships this plan without a review, and the milestone's last plan reviews it.`);
    return 0;
  }
  const built = buildPack(ctx, active);
  if (values.json) {
    out(JSON.stringify(built, null, 2));
    return 0;
  }
  const file = writePack(ctx, active, built);
  out(`Review tier ${built.tier}: ${built.files.length} files, ${built.lines} changed lines.`);
  if (built.carried.length) out(`It covers the carried plans of rows ${built.carried.map(entry => `#${entry.row}`).join(' ')}, from ${built.range.base.slice(0, 7)}.`);
  for (const line of factLines(built)) out(`- ${line}`);
  out(`Pack: ${file}`);
  out(built.parts ? PARTS_HINT(ctx, file, built, '') : TIER_HINT('')[built.tier]);
  return 0;
}

function add(ctx, active, argv, out) {
  const { values } = parseArgs({
    args: argv,
    options: {
      file: { type: 'string' }, line: { type: 'string' }, severity: { type: 'string' }, claim: { type: 'string' }, breaks: { type: 'string' },
      cmd: { type: 'string' }, quote: { type: 'string' }, task: { type: 'string' }, lens: { type: 'string' },
    },
  });
  const finding = addFinding(ctx, active.slug, {
    file: values.file, line: Number(values.line), severity: values.severity, claim: values.claim, breaks: values.breaks,
    command: values.cmd, quote: values.quote, task: taskOption(values.task), lens: values.lens,
  });
  out(`${finding.id} recorded (${finding.severity}, ${finding.evidence.kind} evidence)`);
  refreshHud(ctx);
  return 0;
}

function list(ctx, active, argv, out) {
  const { values } = parseArgs({ args: argv, options: { all: { type: 'boolean' }, json: { type: 'boolean' } } });
  const findings = loadFindings(ctx, active.slug).filter(finding => values.all || finding.status === 'open');
  if (values.json) out(JSON.stringify(findings, null, 2));
  else if (!findings.length) out(values.all ? 'No findings.' : 'No open findings.');
  else {
    for (const finding of findings) {
      out(findingLine(finding));
      out(`   breaks: ${finding.breaks}`);
      out(`   ${finding.evidence.kind}: ${finding.evidence.value}${finding.note ? ` · note: ${finding.note}` : ''}`);
    }
  }
  return 0;
}

// A command finding is proven while its command fails, and fixed once it
// passes after having failed; one that never failed proves nothing. 126 and
// 127 are the shell's own: the command could not run, which shows nothing
// about the code.
export function evidenceResult(finding, status) {
  if (status === 126 || status === 127) return { note: `the evidence command could not run (exit ${status}); correct it with the reviewer, or resolve the finding` };
  if (status !== 0) return { reproduced: true, note: null };
  if (finding.reproduced) return { status: 'fixed' };
  return { status: 'unproven', note: 'the evidence command passes, so it does not show the defect' };
}

function summary(findings, out) {
  const open = findings.filter(finding => finding.status === 'open');
  const proven = open.filter(finding => finding.reproduced);
  out(`${open.length} open (${open.filter(finding => finding.severity === 'blocking').length} blocking); fix the ${proven.length} with reproduced evidence, then run verify again.`);
}

// A reviewer wrote the evidence commands, so dflow never runs them: the
// session runs each with its own shell tool, where the permission checks see
// the command, and records the exit status with `check`. A quote is only
// read, so it is checked here.
function verify(ctx, active, argv, out) {
  const selected = loadFindings(ctx, active.slug).filter(finding => finding.status === 'open' && (!argv[0] || finding.id === argv[0]));
  if (argv[0] && !selected.length) fail(`no open finding ${argv[0]}`);
  const quotes = selected.filter(finding => finding.evidence.kind === 'quote');
  const commands = selected.filter(finding => finding.evidence.kind === 'command');
  const results = new Map(quotes.map(finding => [finding.id, quotePresent(ctx, finding)
    ? { reproduced: true }
    : { note: 'the quoted text is no longer at that place; confirm the fix with `dflow review resolve`' }]));
  const findings = updateFindings(ctx, active.slug, current => {
    for (const finding of current) Object.assign(finding, results.get(finding.id) ?? {});
    return current;
  });
  for (const finding of findings.filter(entry => results.has(entry.id))) out(findingLine(finding));
  if (commands.length) {
    out(`${commands.length} finding(s) carry an evidence command a reviewer wrote. Read each one, run it from ${ctx.root} with your shell tool, then record its exit status:`);
    for (const finding of commands) {
      out(`  ${finding.id}: ${finding.evidence.value}`);
      out(`      dflow review check ${finding.id} --exit <status>`);
    }
  }
  summary(findings, out);
  refreshHud(ctx);
  return 0;
}

function check(ctx, active, argv, out) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { exit: { type: 'string' } } });
  const id = positionals[0];
  if (!id || !/^[0-9]+$/.test(values.exit ?? '')) fail('usage: dflow review check <id> --exit <status>');
  let finding;
  const findings = updateFindings(ctx, active.slug, current => {
    finding = current.find(entry => entry.id === id);
    if (!finding) fail(`no finding ${id}`);
    if (finding.evidence.kind !== 'command') fail(`${id} carries quote evidence, which \`dflow review verify\` checks`);
    if (finding.status !== 'open') fail(`${id} is already ${finding.status}`);
    Object.assign(finding, evidenceResult(finding, Number(values.exit)));
    return current;
  });
  out(findingLine(finding));
  if (finding.note) out(`   ${finding.note}`);
  summary(findings, out);
  refreshHud(ctx);
  return 0;
}

function settle(ctx, active, argv, out, { statuses, verb }) {
  const [id, status, ...words] = argv;
  const note = words.join(' ').trim();
  if (!id || !statuses.includes(status)) fail(`usage: dflow review ${verb} <id> ${statuses.join('|')} "<note>"`);
  if (status !== 'fixed' && status !== 'confirmed' && !note) fail(`${status} needs a note saying why`);
  const finding = updateFindings(ctx, active.slug, findings => {
    const found = findings.find(entry => entry.id === id);
    if (!found) fail(`no finding ${id}`);
    if (status !== 'confirmed') found.status = status;
    if (note) found.note = note;
    return found;
  });
  out(findingLine(finding));
  refreshHud(ctx);
  return 0;
}

function recordPanel(ctx, active, lenses, out) {
  const named = (lenses ?? '').split(',').map(lens => lens.trim()).filter(Boolean);
  if (!named.length) fail(`usage: dflow review record --plan --lenses <${LENSES.join(',')}>`);
  const unknown = named.filter(lens => !LENSES.includes(lens));
  if (unknown.length) fail(`no lens named ${unknown.join(', ')}; the lenses are ${LENSES.join(', ')}`);
  const entry = { hash: planHash(readText(active.file)), lenses: [...new Set(named)], at: nowIso(ctx.env) };
  updateState(ctx.paths, state => {
    planState(state, active.slug).panel = entry;
  });
  appendEvent(ctx, { plan: active.slug, event: 'panel', lenses: entry.lenses });
  out(`Recorded the plan panel of ${relative(ctx.root, active.file)} (${entry.lenses.join(', ')}).`);
  refreshHud(ctx);
  return 0;
}

const sameFiles = (left, right) => left.join('\n') === right.join('\n');

// A part of the current pack is reviewed: the pack's files are split the
// same way when the tier 2 review is recorded.
function recordPart(ctx, active, value, final, out) {
  if (!/^[0-9]+$/.test(value)) fail('--part takes a part number');
  const { parts } = final ? finalScope(ctx, active) : reviewScope(ctx, active);
  if (!parts) fail('this pack is within review.maxLines and has no parts; record it with --tier');
  const part = parts.find(candidate => candidate.n === Number(value));
  if (!part) fail(`this pack has ${parts.length} part(s); there is no part ${value}`);
  const entry = { files: part.files, sha: head(ctx.root), at: nowIso(ctx.env) };
  updateState(ctx.paths, state => {
    const record = planState(state, active.slug);
    const key = final ? 'finalParts' : 'parts';
    record[key] = { ...record[key], [part.n]: entry };
  });
  out(`Recorded the ${final ? 'final ' : ''}review of part ${part.n} of ${parts.length} (${part.files.length} files, ${part.lines} lines).`);
  return 0;
}

function record(ctx, active, argv, out) {
  const { values } = parseArgs({ args: argv, options: { tier: { type: 'string' }, plan: { type: 'boolean' }, lenses: { type: 'string' }, part: { type: 'string' }, final: { type: 'boolean' } } });
  if (values.plan) return recordPanel(ctx, active, values.lenses, out);
  if (values.part !== undefined) return recordPart(ctx, active, values.part, values.final, out);
  if (!/^[012]$/.test(values.tier ?? '')) fail('usage: dflow review record [--final] --tier 0|1|2, [--final] --part <n>, or --plan --lenses <a,b,…>');
  const tier = Number(values.tier);
  const final = Boolean(values.final);
  const flag = final ? ' --final' : '';
  const scope = final ? finalScope(ctx, active) : reviewScope(ctx, active);
  const required = scope.tier;
  if (tier < required) fail(`this diff needs a tier ${required} review; tier ${tier} is not enough`);
  const recordedParts = planState(loadState(ctx.paths), active.slug)[final ? 'finalParts' : 'parts'] ?? {};
  const unreviewed = (scope.parts ?? []).filter(part => !recordedParts[part.n] || !sameFiles(recordedParts[part.n].files, part.files));
  if (unreviewed.length) fail(`${unreviewed.map(part => `part ${part.n}`).join(', ')} of the pack has no recorded review; review it and run \`dflow review record${flag} --part <n>\``);
  // The carried plans the review read: ship refuses one it did not.
  const entry = { tier, sha: head(ctx.root), at: nowIso(ctx.env), covers: scope.carried.map(carried => carried.row) };
  updateState(ctx.paths, state => {
    planState(state, active.slug)[final ? 'finalReview' : 'review'] = entry;
  });
  appendEvent(ctx, { plan: active.slug, event: final ? 'final-review' : 'review', tier });
  out(`Recorded a tier ${tier}${final ? ' final' : ''} review of ${relative(ctx.root, active.file)} at ${entry.sha.slice(0, 7)}.`);
  // On the programme's last row the final review follows the plan's own.
  const { row, rows } = milestoneOf(ctx, active);
  if (!final && lastOfProgramme(ctx, rows, row)) out('Next: the final review of the programme: `dflow review pack --final` (the dflow:review skill, The final), then `dflow ship --final`.');
  // Shipping closes the plan and promotes its decisions, so by default the
  // owner sees the review before it happens.
  else out(ctx.config.autoShip ? 'Next: continue with the dflow:ship skill.' : 'Next: report the review to the owner and end your turn; shipping is their call (/dflow:ship).');
  refreshHud(ctx);
  return 0;
}

export async function run(ctx, argv, { out }) {
  const [action, ...rest] = argv;
  const active = requireActive(ctx, loadState(ctx.paths));
  if (action === 'pack') return pack(ctx, active, rest, out);
  if (action === 'add') return add(ctx, active, rest, out);
  if (action === 'list') return list(ctx, active, rest, out);
  if (action === 'verify') return verify(ctx, active, rest, out);
  if (action === 'check') return check(ctx, active, rest, out);
  if (action === 'resolve') return settle(ctx, active, rest, out, { statuses: ['fixed', 'declined'], verb: 'resolve' });
  if (action === 'judge') return settle(ctx, active, rest, out, { statuses: ['confirmed', 'refuted'], verb: 'judge' });
  if (action === 'record') return record(ctx, active, rest, out);
  fail('usage: dflow review pack|add|list|verify|check|resolve|judge|record');
}
