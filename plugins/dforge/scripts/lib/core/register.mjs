// Item register reading (lib/register.sh) and the row write `register set`
// makes, under the register's lock. Rows come back as the shell prints them:
// tab-separated strings.
import fs from 'node:fs';
import { locked, lockBase, replace } from './lock.mjs';
import { ExitError, captured, dforgeDocsRoot, dforgeNameKey } from './plan.mjs';

export const REGISTER_STATES = 'open planned doing verify done deferred n/a';
export const REGISTER_UNRESOLVED = 'open planned doing verify';
export const REGISTER_NOTE_REQUIRED = 'verify deferred n/a';

function closeMarker(line, open) {
  const t = line.replace(/^ ? ? ?/, '').replace(/[ \t]+$/, '');
  return /^(`+|~+)$/.test(t) && t[0] === open[0] && t.length >= open.length;
}

// _PLAN_AWK's in_fence, as lib/plan.sh defines it.
function fenceReader() {
  let fence = '';
  return (line) => {
    if (fence !== '') {
      if (closeMarker(line, fence)) fence = '';
      return true;
    }
    const match = /^ ? ? ?(`+|~+)/.exec(line);
    if (match) {
      const marker = match[0].replace(/^ +/, '');
      if (marker.length >= 3) {
        fence = marker;
        return true;
      }
    }
    return false;
  };
}

// `tr -d '\r' < FILE`, split into lines; none when FILE cannot be read.
function fileLines(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const lines = text.replace(/\r/g, '').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// reg_cells: the cells of a table line, 1-based as awk's split fills them
// (index 0 unused), or null for no table line. An escaped pipe stays in its cell.
function regCells(text) {
  const line = text.replace(/^[ \t]+|[ \t]+$/g, '');
  if (!line.startsWith('|')) return null;
  return [undefined, ...line.replace(/\\\|/g, '\x01').split('|').map((cell) => cell.replace(/^[ \t]+|[ \t]+$/g, '').replace(/\x01/g, '|'))];
}

// awk's == on two strings: numeric when both read as numbers.
function awkEqual(a, b) {
  const number = /^[ \t\n]*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?[ \t\n]*$/;
  return number.test(a) && number.test(b) ? Number(a) === Number(b) : a === b;
}

// The first "**LABEL:**" value outside fences, or null.
export function registerField(file, label) {
  const want = `**${label}:**`;
  const inFence = fenceReader();
  for (const line of fileLines(file)) {
    if (!inFence(line) && line.startsWith(want)) return line.slice(want.length).replace(/^[ \t]+|[ \t]+$/g, '');
  }
  return null;
}

export function registerScan(file) {
  const inFence = fenceReader();
  const out = [];
  fileLines(file).forEach((line, i) => {
    if (inFence(line)) return;
    const c = regCells(line);
    if (!c) return;
    if (c[2] === '#' || /^:?-+:?$/.test(c[2] ?? '')) return;
    out.push([i + 1, c.length - 1, ...[2, 3, 4, 5, 6, 7].map((k) => c[k] ?? '')].join('\t'));
  });
  return out;
}

export function registerCells(text) {
  return text.replace(/\t/g, '\x1f');
}

export function registerRows(file) {
  return registerScan(file).map((line) => line.split('\t'))
    .filter((f) => awkEqual(f[1], '8') && /^[0-9]+$/.test(f[2] ?? ''))
    .map((f) => f.slice(2, 8).map((cell) => cell ?? '').join('\t'));
}

export function registerOpen(file) {
  const unresolved = ` ${REGISTER_UNRESOLVED} `;
  const states = ` ${REGISTER_STATES} `;
  return registerRows(file).filter((row) => {
    const state = row.split('\t')[4] ?? '';
    return unresolved.includes(` ${state} `) || !states.includes(` ${state} `);
  });
}

export function registerCovers(file) {
  const value = registerField(file, 'Covers');
  if (!value || value === '-') return [];
  return value.split(',')
    .map((part) => part.replace(/^[ \t\n\v\f\r]*/, '').replace(/[ \t\n\v\f\r]*$/, '').replace(/^`/, '').replace(/`$/, ''))
    .filter((part) => part !== '');
}

export function registerFiles(root) {
  const dir = `${captured(() => dforgeDocsRoot(root))}/registers`;
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => !name.startsWith('.') && name.endsWith('.md'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => `${dir}/${name}`)
    .filter((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
}

export function registerForSpec(root, ...specs) {
  if (specs.length === 0) return [];
  const wanted = specs.map(dforgeNameKey);
  return registerFiles(root).filter((file) => registerCovers(file).some((cov) => wanted.includes(dforgeNameKey(cov))));
}

// `register set FILE ID STATE`'s read, check and write (set_row), under the
// register's lock as `register` takes it: a row changed by a concurrent writer
// is never overwritten with the copy read before it. OPTIONS: note, assigned,
// acceptance; a note not given keeps the row's own. ExitError 2 where
// set_row exits 2.
export function registerSet(file, id, state, options = {}) {
  return locked(lockBase(file), () => {
    const rows = registerRows(file).filter((row) => awkEqual(row.split('\t')[0], id));
    if (rows.length === 0) throw new ExitError(2, `no row with identifier ${id} in ${file}`);
    const note = options.note ?? rows.map((row) => row.split('\t')[5] ?? '').join('\n');
    if (` ${REGISTER_NOTE_REQUIRED} `.includes(` ${state} `) && (note === '' || note === '-')) {
      throw new ExitError(2, `state ${state} needs --note`);
    }
    const escape = (s) => s.replace(/\|/g, '\\|');
    const inFence = fenceReader();
    const text = fileLines(file).map((line) => {
      if (inFence(line)) return line;
      const c = regCells(line);
      if (!c || c.length - 1 !== 8 || !awkEqual(c[2], id)) return line;
      const assigned = options.assigned ?? c[4];
      const acceptance = options.acceptance ?? c[5];
      return `| ${c[2]} | ${escape(c[3])} | ${escape(assigned)} | ${escape(acceptance)} | ${state} | ${escape(note)} |`;
    }).map((line) => `${line}\n`).join('');
    replace(file, text);
  });
}
