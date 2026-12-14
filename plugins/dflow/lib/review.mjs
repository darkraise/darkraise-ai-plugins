import fs from 'node:fs';
import path from 'node:path';
import { amendedAcceptance, approvedPlan } from './approval.mjs';
import { parseBoard } from './board.mjs';
import { carriedPlans, diffStat, lineCount } from './carry.mjs';
import { sectionText } from './plan.mjs';
import { baseCommit, relative } from './repo.mjs';
import { findingsFile, loadFindings } from './status.mjs';
import { weakenedTests } from './tests-check.mjs';
import { fail, gitList, gitOut, matchesAny, readText, shortSha, withLock, writeJson } from './util.mjs';

export const SEVERITIES = ['blocking', 'should', 'nit'];
const OWN = ':(exclude)docs/dflow';

// The commits a review covers: the plan's branch since it left the default
// branch (since approval, when built on the default branch).
export function reviewRange(ctx, active) {
  const base = baseCommit(ctx.root, ctx.config) ?? approvedPlan(ctx, active)?.commit;
  if (!base) fail('no base commit: the plan is neither on a branch off the default branch nor approved');
  return { base, head: 'HEAD' };
}

function numstat(ctx, range) {
  const output = gitOut(ctx.root, ['diff', '--numstat', '--no-renames', `${range.base}..${range.head}`, '--', '.', OWN]);
  // An empty answer would understate the change and so the review tier.
  if (output === null) fail(`git cannot diff ${range.base}..${range.head}; the commits a review covers have to exist`);
  return output.split('\n').filter(Boolean).map(line => {
    const [added, deleted, file] = line.split('\t');
    return { file, added: Number(added) || 0, deleted: Number(deleted) || 0 };
  });
}

// The plan's board row, and the other rows of its milestone.
export function milestoneOf(ctx, active) {
  const text = readText(ctx.paths.board);
  const rows = text === null ? [] : parseBoard(text).rows;
  const row = rows.find(candidate => String(candidate.number) === String(active.plan.fields.board)) ?? null;
  const mates = row?.milestone ? rows.filter(candidate => candidate.milestone === row.milestone && candidate.number !== row.number) : [];
  return { row, mates };
}

const risky = active => active.plan.risk !== 'none' || active.plan.tasks.some(task => task.risk !== 'none');

// Whether this plan carries its review to a later plan of its milestone:
// its row is tagged, no risk is set, another row of the milestone is not
// done, and the milestone's unreviewed lines (this plan's diff and the
// recorded diffs of its carried plans) are under review.minLines.
export function checkpoint(ctx, active) {
  const own = lineCount(diffStat(ctx, reviewRange(ctx, active).base));
  const { row, mates } = milestoneOf(ctx, active);
  if (!row?.milestone) return { action: 'review', lines: own, carried: [] };
  const carried = carriedPlans(ctx, mates);
  let lines = own;
  for (const entry of carried) {
    if (!entry.base) fail(`board row ${entry.row}'s plan ${entry.plan} carried with no **Range:** base`);
    lines += lineCount(diffStat(ctx, entry.base, entry.files));
  }
  const open = mates.some(mate => mate.state !== 'done');
  const carry = !risky(active) && open && lines < ctx.config.review.minLines;
  return { action: carry ? 'carry' : 'review', lines, carried };
}

export function requiredTier(ctx, active, files) {
  const lines = files.reduce((sum, entry) => sum + entry.added + entry.deleted, 0);
  const limits = ctx.config.review;
  if (active.plan.risk !== 'none' || active.plan.tasks.some(task => task.risk !== 'none') || lines > limits.tier2Lines || files.length > limits.tier2Files) return 2;
  return lines <= limits.tier0Lines ? 0 : 1;
}

// The tier the diff needs, without the rest of the pack.
export function diffTier(ctx, active) {
  return requiredTier(ctx, active, numstat(ctx, reviewRange(ctx, active)));
}

export function buildPack(ctx, active) {
  const range = reviewRange(ctx, active);
  const files = numstat(ctx, range);
  const tasks = active.plan.tasks;
  const planned = tasks.flatMap(task => task.files);
  const diffRange = `${range.base}..${range.head}`;
  const added = (gitOut(ctx.root, ['diff', '-U0', '--no-renames', diffRange, '--', '.', OWN]) ?? '').split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++'));
  const pack = {
    plan: active.rel,
    range,
    tier: requiredTier(ctx, active, files),
    files,
    lines: files.reduce((sum, entry) => sum + entry.added + entry.deleted, 0),
    facts: {
      outsidePlan: files.map(entry => entry.file).filter(file => !matchesAny(planned, file)),
      amendedAcceptance: amendedAcceptance(ctx, active),
      weakenedTests: weakenedTests(ctx, [diffRange]),
      todos: added.filter(line => /\b(TODO|FIXME|XXX)\b/.test(line)).length,
      configuration: gitList(ctx.root, ['diff', '--name-only', '--no-renames', '-z', diffRange, '--', 'docs/dflow']).filter(file => !file.endsWith('.md')),
      deviations: active.plan.log.filter(entry => 'XWVA'.includes(entry.kind)),
    },
  };
  return pack;
}

export function factLines(pack) {
  const { facts } = pack;
  const lines = [];
  if (facts.outsidePlan.length) lines.push(`Changed outside every task's Files: ${facts.outsidePlan.join(', ')}`);
  for (const entry of facts.amendedAcceptance) lines.push(`Acceptance ${entry.id} changed after approval${entry.logged ? '' : ' WITHOUT a record of the owner agreeing'}: was ${entry.was ?? 'absent'}; now ${entry.now ?? 'removed'}`);
  for (const line of facts.weakenedTests) lines.push(`Weakened test: ${line}`);
  if (facts.configuration.length) lines.push(`dflow configuration changed (gates, test patterns, thresholds): ${facts.configuration.join(', ')} — read the change`);
  if (facts.todos) lines.push(`${facts.todos} added line(s) carry TODO, FIXME or XXX`);
  for (const entry of facts.deviations) lines.push(`Logged deviation, ${entry.task ? `Task ${entry.task}` : 'plan'} ${entry.kind}: ${entry.text}`);
  return lines;
}

export function writePack(ctx, active, pack) {
  const { plan } = active;
  const file = path.join(ctx.paths.stateDir, 'review', active.slug, 'pack.md');
  const scope = plan.title;
  const text = [
    `# Review pack: ${scope}`,
    '',
    `Plan: ${active.rel} · tier ${pack.tier} · ${pack.files.length} files, ${pack.lines} changed lines`,
    `Diff: \`git diff ${shortSha(pack.range.base)}..${pack.range.head} -- . '${OWN}'\``,
    '',
    `Goal: ${plan.fields.goal ?? ''}`,
    '',
    'Acceptance:',
    ...plan.acceptance.map(line => `- ${line.id}${line.ui ? ' UI' : ''}: ${line.text}`),
    '',
    '## Design',
    ...sectionText(plan, 'design'),
    '',
    '## Mechanical facts (computed; do not re-derive)',
    ...factLines(pack).map(line => `- ${line}`),
    '',
    '## Files',
    ...pack.files.map(entry => `- ${entry.file} (+${entry.added} −${entry.deleted})`),
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return relative(ctx.root, file);
}

function normalise(text) {
  return text.replace(/\s+/g, ' ').trim();
}

// A quote counts as present when it appears within five lines of the cited one.
export function quotePresent(ctx, finding) {
  const text = readText(path.join(ctx.root, finding.file));
  if (text === null) return false;
  const lines = text.split('\n');
  const from = Math.max(0, finding.line - 6);
  return normalise(lines.slice(from, finding.line + 5).join(' ')).includes(normalise(finding.evidence.value));
}

// Reviewers add findings side by side, so every read-modify-write of the
// findings file happens under a lock.
export function updateFindings(ctx, slug, mutate) {
  const file = findingsFile(ctx, slug);
  return withLock(`${file}.lock`, () => {
    const findings = loadFindings(ctx, slug);
    const result = mutate(findings);
    writeJson(file, findings);
    return result;
  });
}

// A path given from a subdirectory is taken as typed there, like every other
// path argument; otherwise from the repository root.
function repositoryPath(ctx, given) {
  if (!given) return null;
  for (const candidate of [path.resolve(ctx.cwd, given), path.resolve(ctx.root, given)]) {
    const inside = relative(ctx.root, candidate);
    if (!inside.startsWith('..') && fs.existsSync(candidate)) return inside;
  }
  return null;
}

export function addFinding(ctx, slug, fields) {
  const { line, severity, claim, breaks, command, quote } = fields;
  const file = repositoryPath(ctx, fields.file);
  if (!file) fail(`--file ${JSON.stringify(fields.file ?? '')} does not exist in the repository`);
  if (!Number.isInteger(line) || line < 1) fail('--line takes a line number');
  if (!SEVERITIES.includes(severity)) fail(`--severity is one of ${SEVERITIES.join(', ')}`);
  if (!claim?.trim()) fail('--claim is required: one sentence stating the defect');
  if (!breaks?.trim()) fail('--breaks is required: what goes wrong for whom');
  if (Boolean(command) === Boolean(quote)) fail('give exactly one piece of evidence: --cmd "<command that exits non-zero while the defect exists>" or --quote "<the exact text at file:line>"');
  const finding = {
    id: null,
    file, line, severity, claim: claim.trim(), breaks: breaks.trim(),
    evidence: command ? { kind: 'command', value: command } : { kind: 'quote', value: quote },
    task: fields.task ?? null, lens: fields.lens ?? null,
    status: 'open', reproduced: null, note: null,
  };
  if (finding.evidence.kind === 'quote' && !quotePresent(ctx, finding)) fail(`the quoted text is not within five lines of ${file}:${line}; quote the file exactly`);
  return updateFindings(ctx, slug, findings => {
    finding.id = `F${Math.max(0, ...findings.map(entry => Number(entry.id.slice(1)))) + 1}`;
    findings.push(finding);
    return finding;
  });
}

export function findingLine(finding) {
  const proof = finding.status !== 'open' ? finding.status : finding.reproduced === true ? 'reproduced' : 'unchecked';
  return `${finding.id} ${finding.severity.padEnd(8)} ${proof.padEnd(10)} ${finding.file}:${finding.line} ${finding.claim}`;
}
