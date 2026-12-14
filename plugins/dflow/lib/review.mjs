import fs from 'node:fs';
import path from 'node:path';
import { amendedAcceptance, approvedPlan } from './approval.mjs';
import { parseBoard } from './board.mjs';
import { carriedPlans, closedRow, diffStat, lastOfProgramme, lineCount, parseNumstat, programme, readRange, rowList } from './carry.mjs';
import { parsePlan, sectionText } from './plan.mjs';
import { baseCommit, relative } from './repo.mjs';
import { findingsFile, loadFindings } from './status.mjs';
import { weakenedTests } from './tests-check.mjs';
import { fail, git, gitList, gitOut, matchesAny, readText, shortSha, withLock, writeJson } from './util.mjs';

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
  const output = gitOut(ctx.root, ['diff', '--numstat', '-z', '--no-renames', `${range.base}..${range.head}`, '--', '.', OWN]);
  // An empty answer would understate the change and so the review tier.
  if (output === null) fail(`git cannot diff ${range.base}..${range.head}; the commits a review covers have to exist`);
  return parseNumstat(output);
}

// The plan's board row, the other rows of its milestone, and every row.
export function milestoneOf(ctx, active) {
  const text = readText(ctx.paths.board);
  const rows = text === null ? [] : parseBoard(text).rows;
  const row = rows.find(candidate => String(candidate.number) === String(active.plan.fields.board)) ?? null;
  const mates = row?.milestone ? rows.filter(candidate => candidate.milestone === row.milestone && candidate.number !== row.number) : [];
  return { row, mates, rows };
}

// The carried plans a review of this plan covers: those of its milestone,
// and those of another milestone with no open row left, which no later plan
// of their own would review.
export function coveredPlans(ctx, active) {
  const { row, rows } = milestoneOf(ctx, active);
  if (!row?.milestone) return [];
  const finished = name => rows.every(candidate => candidate.milestone !== name || closedRow(candidate));
  return carriedPlans(ctx, rows.filter(candidate => candidate.number !== row.number && candidate.milestone
    && (candidate.milestone === row.milestone || finished(candidate.milestone))));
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
  const open = mates.some(mate => !closedRow(mate));
  const carry = !risky(active) && open && lines < ctx.config.review.minLines;
  return { action: carry ? 'carry' : 'review', lines, carried };
}

export function requiredTier(ctx, active, files) {
  const lines = lineCount(files);
  const limits = ctx.config.review;
  if (risky(active) || lines > limits.tier2Lines || files.length > limits.tier2Files || lines > limits.maxLines) return 2;
  return lines <= limits.tier0Lines ? 0 : 1;
}

// A pack over review.maxLines in parts: split by plan, then a plan over the
// limit by top-level path, then a path over it by file; consecutive pieces
// share a part while they fit. Only a single file can make a part too big.
export function splitParts(groups, max) {
  const pieces = [];
  for (const group of groups.filter(entries => entries.length)) {
    if (lineCount(group) <= max) {
      pieces.push(group);
      continue;
    }
    const byTop = new Map();
    for (const entry of group) {
      const top = entry.file.split('/')[0];
      byTop.set(top, [...(byTop.get(top) ?? []), entry]);
    }
    for (const entries of byTop.values()) {
      if (lineCount(entries) <= max) pieces.push(entries);
      else pieces.push(...entries.map(entry => [entry]));
    }
  }
  const parts = [];
  for (const piece of pieces) {
    const last = parts.at(-1);
    if (last && lineCount(last) + lineCount(piece) <= max) last.push(...piece);
    else parts.push([...piece]);
  }
  return parts.map((entries, index) => ({ n: index + 1, files: entries.map(entry => entry.file), lines: lineCount(entries) }));
}

const resolves = (ctx, sha) => git(ctx.root, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]).ok;

// What a review of this plan covers: its own diff and, from the oldest base
// any of them recorded, the files of the carried plans it covers; the tier
// that needs, and the parts when it is over review.maxLines.
export function reviewScope(ctx, active) {
  const own = reviewRange(ctx, active);
  const ownFiles = numstat(ctx, own);
  const carried = coveredPlans(ctx, active);
  let range = own;
  let files = ownFiles;
  if (carried.length) {
    const base = oldestBase(ctx, [{ row: '(this plan)', plan: active.rel, base: own.base }, ...carried]);
    range = { base, head: own.head };
    files = diffStat(ctx, base, [...new Set([...ownFiles.map(entry => entry.file), ...carried.flatMap(entry => entry.files)])]);
  }
  return withParts(ctx, { own, ownFiles, range, carried, files, lines: lineCount(files), tier: requiredTier(ctx, active, files) });
}

// The parts of a scope over review.maxLines: each carried plan's files, then
// the rest.
function withParts(ctx, scope) {
  const max = ctx.config.review.maxLines;
  if (scope.lines <= max) return scope;
  const taken = new Set();
  const take = names => scope.files.filter(entry => names.includes(entry.file) && !taken.has(entry.file) && taken.add(entry.file));
  const groups = scope.carried.map(entry => take(entry.files));
  groups.push(scope.files.filter(entry => !taken.has(entry.file)));
  return { ...scope, parts: splitParts(groups, max) };
}

// The oldest of the bases, each of which git has to resolve.
function oldestBase(ctx, entries) {
  for (const entry of entries) {
    if (!entry.base || !resolves(ctx, entry.base)) fail(`board row ${entry.row}'s plan ${entry.plan} records the base ${entry.base ?? '(none)'}, which git cannot resolve; the review that covers it counts from that base`);
  }
  const base = gitOut(ctx.root, ['merge-base', '--octopus', ...entries.map(entry => entry.base)]);
  if (!base) fail(`git finds no common base for ${entries.map(entry => shortSha(entry.base)).join(', ')}`);
  return base;
}

// The paths the Design's `Interfaces:` lines name: a token with a slash or a
// file extension, without a `:symbol` after it.
export function interfaceFiles(plan) {
  const files = [];
  let inside = false;
  for (const line of sectionText(plan, 'design')) {
    if (/^\s*[-*] /.test(line)) inside = /^\s*[-*] +Interfaces:/i.test(line);
    else if (!/^\s/.test(line)) inside = false;
    if (!inside) continue;
    for (const token of line.replace(/^\s*[-*] +Interfaces:/i, '').split(/[\s`,;()]+/)) {
      const file = token.split(':')[0].replace(/[.]+$/, '');
      if (/^[\w.-]+(\/[\w.-]+)*$/.test(file) && (file.includes('/') || /\.[A-Za-z0-9]+$/.test(file))) files.push(file);
    }
  }
  return files;
}

// The repository paths the named files stand for: a name that is no tracked
// path, such as one written from inside a package, is the one tracked path
// that ends with it.
function tracked(ctx, names) {
  const files = gitList(ctx.root, ['ls-files', '-z']);
  const known = new Set(files);
  return names.flatMap(name => {
    if (known.has(name)) return [name];
    const matches = files.filter(file => file.endsWith(`/${name}`));
    return matches.length === 1 ? matches : [name];
  });
}

// The final review of the programme, run on its last open row: from the
// oldest base of the programme's plans, the files more than one plan changed
// and the files their Designs name as interfaces, plus, whole, every carried
// plan no review has named.
export function finalScope(ctx, active) {
  const { row, rows } = milestoneOf(ctx, active);
  if (!row?.milestone) fail('an untagged plan is its own programme: `dflow ship` reviews it and runs every gate, so it has no final');
  const members = programme(ctx, rows);
  if (!lastOfProgramme(ctx, rows, row)) fail(`the final runs on the programme's last open row; ${rowList(members.filter(member => member.number !== row.number && member.state !== 'done').map(member => member.number))} still open`);
  const own = reviewRange(ctx, active);
  const plans = [{ row: row.number, plan: active.rel, parsed: active.plan, base: own.base, files: numstat(ctx, own).map(entry => entry.file) }];
  for (const member of members.filter(candidate => candidate.number !== row.number)) {
    const parsed = parsePlan(readText(path.join(ctx.root, member.assigned)) ?? '');
    const range = readRange(parsed.fields.range);
    if (!range) fail(`board row ${member.number}'s plan ${member.assigned} records no **Range:**; the final counts from it`);
    plans.push({ row: member.number, plan: member.assigned, parsed, base: range.base, files: range.files });
  }
  const base = oldestBase(ctx, plans);
  const counts = new Map();
  for (const file of plans.flatMap(entry => entry.files)) counts.set(file, (counts.get(file) ?? 0) + 1);
  const carried = carriedPlans(ctx, members.filter(member => member.number !== row.number));
  const wanted = new Set([
    ...[...counts].filter(([, count]) => count > 1).map(([file]) => file),
    ...tracked(ctx, plans.flatMap(entry => interfaceFiles(entry.parsed))),
    ...carried.flatMap(entry => entry.files),
  ]);
  const files = diffStat(ctx, base, [...wanted]);
  return withParts(ctx, {
    final: true,
    rows: members.map(member => member.number).sort((left, right) => left - right),
    plans: plans.map(({ row: number, plan }) => ({ row: number, plan })),
    range: { base, head: 'HEAD' },
    carried,
    files,
    lines: lineCount(files),
    tier: requiredTier(ctx, active, files),
    risk: plans.some(entry => entry.parsed.risk !== 'none' || entry.parsed.tasks.some(task => task.risk !== 'none')),
  });
}

export function writeFinalPack(ctx, active, scope) {
  const file = path.join(ctx.paths.stateDir, 'review', active.slug, 'final-pack.md');
  const text = [
    `# Final review pack: the programme of rows ${rowList(scope.rows)}`,
    '',
    `Run on ${active.rel} · tier ${scope.tier} · ${scope.files.length} files, ${scope.lines} changed lines`,
    `Diff: \`git diff ${shortSha(scope.range.base)}..${scope.range.head} -- <each file under Files>\``,
    '',
    'Each plan\'s own review read its whole diff. Look at the seams between the plans: the files more than one of them changed and the interfaces their Designs name. A carried plan below was never reviewed; read it whole.',
    '',
    '## Plans',
    ...scope.plans.map(entry => `- #${entry.row} ${entry.plan}`),
    '',
    ...(scope.carried.length ? ['## Carried plans no review has named', ...scope.carried.map(entry => `- #${entry.row} ${entry.plan}, from ${shortSha(entry.base)}: ${entry.files.join(', ')}`), ''] : []),
    ...(scope.parts ? ['## Parts (each within review.maxLines unless one file is over it)', ...scope.parts.map(part => `- Part ${part.n}, ${part.lines} lines: ${part.files.join(', ')}`), ''] : []),
    '## Files',
    ...scope.files.map(entry => `- ${entry.file} (+${entry.added} −${entry.deleted})`),
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return relative(ctx.root, file);
}

export function buildPack(ctx, active) {
  const scope = reviewScope(ctx, active);
  const { range, files } = scope;
  const tasks = active.plan.tasks;
  const planned = tasks.flatMap(task => task.files);
  // The facts are of this plan's own diff; the carried plans had theirs.
  const diffRange = `${scope.own.base}..${scope.own.head}`;
  const added = (gitOut(ctx.root, ['diff', '-U0', '--no-renames', diffRange, '--', '.', OWN]) ?? '').split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++'));
  const pack = {
    plan: active.rel,
    range,
    tier: scope.tier,
    risk: risky(active),
    files,
    lines: scope.lines,
    carried: scope.carried,
    ...(scope.parts ? { parts: scope.parts } : {}),
    facts: {
      outsidePlan: scope.ownFiles.map(entry => entry.file).filter(file => !matchesAny(planned, file)),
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
    pack.carried.length
      ? `Diff: \`git diff ${shortSha(pack.range.base)}..${pack.range.head} -- <each file under Files>\``
      : `Diff: \`git diff ${shortSha(pack.range.base)}..${pack.range.head} -- . '${OWN}'\``,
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
    ...(pack.carried.length ? [
      '## Carried plans this review covers',
      ...pack.carried.map(entry => `- #${entry.row} ${entry.plan}, from ${shortSha(entry.base)}: ${entry.files.join(', ')}`),
      '',
    ] : []),
    ...(pack.parts ? [
      '## Parts (each within review.maxLines unless one file is over it)',
      ...pack.parts.map(part => `- Part ${part.n}, ${part.lines} lines: ${part.files.join(', ')}`),
      '',
    ] : []),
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
