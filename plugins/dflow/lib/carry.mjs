import path from 'node:path';
import { parsePlan } from './plan.mjs';
import { listPlans } from './repo.mjs';
import { fail, gitOut, readText } from './util.mjs';

// The plans, the board and the living docs: what a review never reads.
export const docsMarkdown = file => file.startsWith('docs/dflow/') && file.endsWith('.md');

// The lines and files changed from `base` to HEAD, leaving out the Markdown
// under docs/dflow/; within `files` when given.
export function diffStat(ctx, base, files) {
  if (files && !files.length) return [];
  const output = gitOut(ctx.root, ['diff', '--numstat', '-z', '--no-renames', `${base}..HEAD`, '--', ...(files ?? ['.'])]);
  if (output === null) fail(`git cannot diff ${base}..HEAD; the base a review counts from has to exist`);
  return parseNumstat(output).filter(entry => !docsMarkdown(entry.file));
}

// `git diff --numstat -z`: one `added\tdeleted\tpath` record per NUL, the
// path unquoted whatever letters it holds.
export function parseNumstat(output) {
  return output.split('\0').filter(Boolean).map(record => {
    const [added, deleted, ...file] = record.replace(/^\n/, '').split('\t');
    return { file: file.join('\t'), added: Number(added) || 0, deleted: Number(deleted) || 0 };
  });
}

export const lineCount = stat => stat.reduce((sum, entry) => sum + entry.added + entry.deleted, 0);

// `**Range:** base <sha>; <file>, <file>` as dflow ship writes it. Files are
// separated by a comma and a space, so a comma inside a name survives.
export function readRange(value) {
  const match = /^base ([0-9a-f]{7,40});[ \t]*(.*)$/.exec(value ?? '');
  return match ? { base: match[1], files: match[2].split(', ').map(file => file.trim()).filter(Boolean) } : null;
}

export function formatRange(base, files) {
  return `base ${base}; ${files.join(', ')}`;
}

// `#3 #5` as a **Reviewed:** or **Final:** line names rows.
export const rowList = rows => rows.map(row => `#${row}`).join(' ');
const namesIn = value => [...(value ?? '').matchAll(/#([0-9]+)/g)].map(match => Number(match[1]));

// The rows the plans' **Reviewed:** lines name, and those their **Final:**
// lines name, read from every plan file: the plan that wrote one may not be
// on its row yet.
export function namedRows(ctx) {
  const named = { reviewed: new Set(), final: new Set() };
  for (const file of listPlans(ctx.paths)) {
    const text = readText(file);
    if (text === null) continue;
    const { fields } = parsePlan(text);
    for (const row of namesIn(fields.reviewed)) named.reviewed.add(row);
    for (const row of namesIn(fields.final)) named.final.add(row);
  }
  return named;
}

export function planFields(ctx, row) {
  if (!row.assigned || row.assigned === '-') return null;
  const text = readText(path.join(ctx.root, row.assigned));
  return text === null ? null : parsePlan(text).fields;
}

// A row the owner set aside closes like a done one (the owner's ruling of
// 2026-12-14): it holds no milestone or programme open, and, having shipped
// no plan, is in no programme.
const SET_ASIDE = ['deferred', 'n/a'];
export const closedRow = row => row.state === 'done' || SET_ASIDE.includes(row.state);

// A plan shipped by dflow 2 records one of these; a dflow 1 plan none.
const MARKS = ['range', 'carried', 'reviewed', 'final'];

// The programme: every tagged row no **Final:** line names, leaving out a
// row set aside and a done row whose plan shipped under dflow 1.
export function programme(ctx, rows) {
  const { final } = namedRows(ctx);
  return rows.filter(row => row.milestone && !final.has(row.number) && !SET_ASIDE.includes(row.state)
    && (row.state !== 'done' || MARKS.some(mark => planFields(ctx, row)?.[mark])));
}

// Whether `row` is the programme's last row not done: its plan ends with the
// final in place of its ship.
export function lastOfProgramme(ctx, rows, row) {
  return Boolean(row?.milestone) && programme(ctx, rows).every(member => member.number === row.number || member.state === 'done');
}

// The board rows whose plan shipped carried and that no review has named
// since, with the range each recorded.
export function carriedPlans(ctx, rows) {
  const named = namedRows(ctx);
  return rows.flatMap(row => {
    if (!row.assigned || row.assigned === '-' || named.reviewed.has(row.number) || named.final.has(row.number)) return [];
    const text = readText(path.join(ctx.root, row.assigned));
    if (text === null) return [];
    const { fields } = parsePlan(text);
    if (fields.carried !== 'yes') return [];
    const range = readRange(fields.range) ?? { base: null, files: [] };
    return [{ row: row.number, plan: row.assigned, base: range.base, files: range.files }];
  });
}
