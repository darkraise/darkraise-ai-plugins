import path from 'node:path';
import { parsePlan } from './plan.mjs';
import { fail, gitOut, readText } from './util.mjs';

// The plans, the board and the living docs: what a review never reads.
export const docsMarkdown = file => file.startsWith('docs/dflow/') && file.endsWith('.md');

// The lines and files changed from `base` to HEAD, leaving out the Markdown
// under docs/dflow/; within `files` when given.
export function diffStat(ctx, base, files) {
  if (files && !files.length) return [];
  const output = gitOut(ctx.root, ['diff', '--numstat', '--no-renames', `${base}..HEAD`, '--', ...(files ?? ['.'])]);
  if (output === null) fail(`git cannot diff ${base}..HEAD; the base a review counts from has to exist`);
  return output.split('\n').filter(Boolean).map(line => {
    const [added, deleted, file] = line.split('\t');
    return { file, added: Number(added) || 0, deleted: Number(deleted) || 0 };
  }).filter(entry => !docsMarkdown(entry.file));
}

export const lineCount = stat => stat.reduce((sum, entry) => sum + entry.added + entry.deleted, 0);

// `**Range:** base <sha>; <file>, <file>` as dflow ship writes it.
export function readRange(value) {
  const match = /^base ([0-9a-f]{7,40});[ \t]*(.*)$/.exec(value ?? '');
  return match ? { base: match[1], files: match[2].split(',').map(file => file.trim()).filter(Boolean) } : null;
}

export function formatRange(base, files) {
  return `base ${base}; ${files.join(', ')}`;
}

// The board rows whose plan shipped carried, with the range each recorded.
export function carriedPlans(ctx, rows) {
  return rows.flatMap(row => {
    if (!row.assigned || row.assigned === '-') return [];
    const text = readText(path.join(ctx.root, row.assigned));
    if (text === null) return [];
    const { fields } = parsePlan(text);
    if (fields.carried !== 'yes') return [];
    const range = readRange(fields.range) ?? { base: null, files: [] };
    return [{ row: row.number, plan: row.assigned, base: range.base, files: range.files }];
  });
}
