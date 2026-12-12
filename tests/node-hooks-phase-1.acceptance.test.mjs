// Spec A11 of docs/dforge/specs/2026-12-11-node-hooks-design.md: the bash
// hooks and libraries phase 1 replaced are gone, nothing still names them,
// and every library a script sources exists.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PLUGINS = ['dforge', 'dagents'];
const SELF = relative(ROOT, fileURLToPath(import.meta.url)).replace(/\\/g, '/');
const GONE = ['scripts/turn-end.sh', 'scripts/ui-turn-end.sh', 'scripts/ui-edit-hook.sh', 'scripts/lib/last-message.sh', 'scripts/lib/next-ending.sh', 'scripts/lib/ui-lint.awk'];
const NAMES = ['turn-end.sh', 'ui-edit-hook.sh', 'lib/last-message.sh', 'lib/next-ending.sh', 'ui-lint.awk'];
const FUNCTIONS = ['last_message', 'ending_released_any', 'ending_turn_record', '_ending_field'];

const rel = (path) => relative(ROOT, path).replace(/\\/g, '/');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const isScript = (path) => {
  if (/\.(sh|mjs|js|ts|tsx)$/.test(path) || /(^|[\\/])hooks\.json$/.test(path)) return true;
  if (/\.[A-Za-z0-9]+$/.test(path.slice(path.lastIndexOf('/') + 1))) return false;
  return readFileSync(path, 'utf8').startsWith('#!');
};
const isComment = (line) => /^\s*(#|\/\/|\*)/.test(line);

test('A11 files gone', () => {
  const present = PLUGINS.flatMap((p) => GONE.map((f) => `plugins/${p}/${f}`)).filter((f) => existsSync(join(ROOT, f)));
  assert.deepEqual(present, []);
});

test('A11 no callers', () => {
  const files = [...walk(join(ROOT, 'plugins')), ...walk(join(ROOT, 'tests'))]
    .filter((path) => rel(path) !== SELF && !rel(path).startsWith('tests/fixtures/history/'))
    .filter(isScript);
  const named = [];
  const functions = [];
  const fnRe = new RegExp(`(^|[^A-Za-z0-9_])(${FUNCTIONS.join('|')})([^A-Za-z0-9_]|$)`);
  for (const path of files) {
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (isComment(line)) return;
      for (const name of NAMES) if (line.includes(name)) named.push(`${rel(path)}:${i + 1}: ${name}`);
      if (path.endsWith('.sh') || !/\.[A-Za-z0-9]+$/.test(path)) {
        const m = fnRe.exec(line);
        if (m) functions.push(`${rel(path)}:${i + 1}: ${m[2]}`);
      }
    });
  }
  assert.deepEqual(named, []);
  assert.deepEqual(functions, []);
});

test('A11 sources resolve', () => {
  const missing = [];
  for (const p of PLUGINS) {
    const scripts = join(ROOT, 'plugins', p, 'scripts');
    for (const path of walk(scripts)) {
      if (!path.endsWith('.sh') && /\.[A-Za-z0-9]+$/.test(path)) continue;
      readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
        const m = /^\s*(?:\.|source)\s+"\$(?:\{)?(SCRIPT_DIR|HERE|lib)\}?\/([^"$]+)"/.exec(line);
        if (!m) return;
        const candidates = m[1] === 'lib' ? [join(scripts, 'lib', m[2])] : [join(scripts, m[2]), join(scripts, 'lib', m[2])];
        if (!candidates.some((c) => existsSync(c))) missing.push(`${rel(path)}:${i + 1}: ${m[2]}`);
      });
    }
  }
  assert.deepEqual(missing, []);
});
