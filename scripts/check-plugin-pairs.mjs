import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renamePath, renameText } from './dagents-rename.mjs';

const PINS = 'scripts/plugin-pairs.json';
const PIN_HINT = path => `node scripts/check-plugin-pairs.mjs --pin ${path} --reason "<why>"`;
const DIRS = ['plugins/dforge/scripts', 'plugins/dforge/hooks'];

// null for a tree outside git (an archive copy, a test fixture): it tracks nothing.
function tracked(root) {
  if (spawnSync('git', ['-C', root, 'rev-parse', '--git-dir'], { stdio: 'ignore' }).status !== 0) return null;
  const r =spawnSync('git', ['-C', root, 'ls-files', '-z', '--', ...DIRS], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`plugin-pairs: git ls-files failed in ${root}: ${r.stderr.trim()}`);
  return r.stdout.split('\0').filter(Boolean);
}

function pair(root, path) {
  const other = renamePath(path);
  if (other === path || !existsSync(join(root, other))) return null;
  const a = Buffer.from(renameText(readFileSync(join(root, path), 'utf8')), 'utf8');
  const b = readFileSync(join(root, other));
  return { path, other, a, b, same: a.equals(b) };
}

// The lengths keep ("ab", "c") and ("a", "bc") apart.
function pinOf({ a, b }) {
  return createHash('sha256').update(`${a.length}\n`).update(a).update(`${b.length}\n`).update(b).digest('hex');
}

function readPins(root) {
  const file = join(root, PINS);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

export function pairFailures(root) {
  const paths = tracked(root);
  if (paths === null) return [];
  const pins = readPins(root);
  const failures = [];
  const live = new Set();
  for (const path of paths) {
    const p = pair(root, path);
    if (!p) continue;
    live.add(path);
    const entry = pins[path];
    if (p.same) {
      if (entry) failures.push(`plugin-pairs: ${path} is now identical to ${p.other}; remove its entry from ${PINS}`);
    } else if (!entry) {
      failures.push(`plugin-pairs: ${path} differs from ${p.other} and is not listed; review it, then run: ${PIN_HINT(path)}`);
    } else if (entry.pin !== pinOf(p)) {
      failures.push(`plugin-pairs: ${path} changed since its pin; sync the pair, or review it and run: ${PIN_HINT(path)}`);
    }
  }
  for (const path of Object.keys(pins)) {
    if (!live.has(path)) failures.push(`plugin-pairs: ${path} is listed but is no longer a tracked pair; remove its entry from ${PINS}`);
  }
  return failures;
}

export function pinPair(root, path, reason) {
  if (!DIRS.some(dir => path.startsWith(`${dir}/`))) throw new Error(`plugin-pairs: ${path} is not under ${DIRS.join(' or ')}`);
  const p = pair(root, path);
  if (!p) throw new Error(`plugin-pairs: ${path} has no dagents counterpart`);
  const pins = { ...readPins(root), [path]: { reason, pin: pinOf(p) } };
  const sorted = Object.fromEntries(Object.keys(pins).sort().map(key => [key, pins[key]]));
  writeFileSync(join(root, PINS), `${JSON.stringify(sorted, null, 2)}\n`);
  return p;
}

function main(args) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = top.status === 0 ? top.stdout.trim() : process.cwd();
  if (args.length === 0) {
    const failures = pairFailures(root);
    for (const line of failures) console.log(line);
    return failures.length ? 1 : 0;
  }
  const at = name => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : undefined);
  const path = at('--pin');
  const reason = at('--reason');
  if (!path || !reason) {
    console.error('usage: node scripts/check-plugin-pairs.mjs [--pin <dforge path> --reason <text>]');
    return 2;
  }
  let p;
  try {
    p = pinPair(root, path, reason);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const dir = mkdtempSync(join(tmpdir(), 'plugin-pairs-'));
  try {
    const renamed = join(dir, 'renamed');
    writeFileSync(renamed, p.a);
    const diff = spawnSync('git', ['diff', '--no-index', '--', renamed, join(root, p.other)], { encoding: 'utf8' });
    process.stdout.write(diff.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
