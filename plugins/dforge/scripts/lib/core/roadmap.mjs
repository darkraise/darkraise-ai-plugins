// Roadmap parsing (lib/roadmap.sh): the registers a programme owns, which a
// feature workspace's ownership checks read. Rows come back as the shell
// prints them: tab-separated strings.
import fs from 'node:fs';
import { captured, dforgeNameKey, dforgeResolve, planHeaderLine, planTasks } from './plan.mjs';
import { registerCells, registerForSpec, registerRows, registerScan } from './register.mjs';

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// awk's == on two strings: numeric when both read as numbers.
function awkEqual(a, b) {
  const number = /^[ \t\n]*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?[ \t\n]*$/;
  return number.test(a) && number.test(b) ? Number(a) === Number(b) : a === b;
}

// awk '!seen[$0]++'
const unique = (lines) => [...new Set(lines)];

// IFS=$'\037' read -r with N names of one row: the last takes the rest, less
// one trailing separator after a single field.
function cells(row, n) {
  const parts = registerCells(row).split('\x1f');
  const out = parts.slice(0, n - 1);
  if (parts.length >= n) out.push(parts.length === n + 1 && parts[n] === '' ? parts[n - 1] : parts.slice(n - 1).join('\x1f'));
  while (out.length < n) out.push('');
  return out;
}

// NAME is a roadmap rather than an epic register.
export function roadmapIsRoadmap(name) {
  const key = dforgeNameKey(name);
  return key === 'docs/dforge/roadmap.md' || key.startsWith('docs/dforge/roadmaps/');
}

// The well-formed milestones, as "m\tname\texit\tregister\tstate\tnote", the
// register cell without surrounding backticks. register_scan lists the same
// rows as roadmap_scan but the header, whose first cell no milestone has.
export function roadmapRows(file) {
  return registerScan(file).map((line) => line.split('\t'))
    .filter((f) => awkEqual(f[1] ?? '', '8') && /^M[0-9]+$/.test(f[2] ?? ''))
    .map((f) => [f[2], f[3], f[4], (f[5] ?? '').replace(/^`|`$/g, ''), f[6], f[7]].map((cell) => cell ?? '').join('\t'));
}

// The register files a milestone reads: its own, then every register
// covering a spec one of its open or done epic rows is assigned to.
export function roadmapRegisters(root, reg) {
  const path = captured(() => dforgeResolve(reg, root));
  if (!isFile(path)) return [path];
  const found = [];
  for (const row of registerRows(path)) {
    const [, , assigned, , state] = cells(row, 6);
    if (state === 'n/a' || state === 'deferred') continue;
    const a = assigned.replace(/^`/, '').replace(/`$/, '');
    if (a === '' || a === '-') continue;
    found.push(...registerForSpec(root, a));
  }
  return [path, ...unique(found)];
}

// An Assigned cell without backticks; '' for an empty cell.
export function programmeCell(cell) {
  const a = cell.replace(/^`/, '').replace(/`$/, '');
  return a === '-' ? '' : a;
}

// The Spec of the plan FILE.
export function programmeSpec(file) {
  return (planHeaderLine(file, 'Spec') ?? '').replace(/^\*\*Spec:\*\*[ \t]*(`([^`]+)`|([^ \t]+))[^\n]*/, '$2$3');
}

// The registers a programme owns: a roadmap's milestone registers and the
// registers under their epics; an epic register itself, then the registers
// covering each spec its rows assign, directly or through an assigned plan's
// Spec.
export function programmeRegisters(root, programme) {
  const path = captured(() => dforgeResolve(programme, root));
  if (roadmapIsRoadmap(programme)) {
    if (!isFile(path)) return [];
    const found = [];
    for (const row of roadmapRows(path)) {
      const reg = cells(row, 6)[3];
      if (reg && reg !== '-') found.push(...roadmapRegisters(root, reg));
    }
    return unique(found);
  }
  const found = [path];
  if (isFile(path)) {
    for (const row of registerRows(path)) {
      const a = programmeCell(cells(row, 6)[2]);
      if (!a) continue;
      const f = captured(() => dforgeResolve(a, root));
      if (isFile(f) && planTasks(f).length > 0) {
        const spec = programmeSpec(f);
        if (spec) found.push(...registerForSpec(root, spec));
      } else found.push(...registerForSpec(root, a));
    }
  }
  return unique(found);
}
