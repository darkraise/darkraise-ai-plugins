#!/usr/bin/env node
// Fails a range that changes a shell file the Node port mirrors without
// changing one of its modules or recordings: node scripts/check-twins.mjs
// FROM [TO]. A shell file's recordings are the files under
// tests/<plugin>/core/fixtures/recorded holding a case of a function it
// defines, read from this checkout. The range is judged by its net change
// since the merge base, so a port split over commits, a merge or a branch
// behind its base is judged by what the branch itself changed. Delete this
// script and its map with the last recorded shell function.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// recordings(plugin) — function name → the recording files with a case of it:
// a case id starts with its shell function's name.
function recordings(plugin) {
  const dir = `tests/${plugin}/core/fixtures/recorded`;
  const files = new Map();
  if (!existsSync(join(ROOT, dir))) {
    // Without its recordings a plugin's shell change would be judged by its module alone.
    if (existsSync(join(ROOT, `tests/${plugin}/core`))) throw new Error(`check-twins: ${dir} is missing`);
    return files;
  }
  for (const name of readdirSync(join(ROOT, dir)).filter(name => name.endsWith('.json')).sort()) {
    for (const id of Object.keys(JSON.parse(readFileSync(join(ROOT, dir, name), 'utf8')))) {
      const fn = id.split(/[: ]/, 1)[0];
      if (!files.has(fn)) files.set(fn, []);
      files.get(fn).push(`${dir}/${name}`);
    }
  }
  return files;
}

function defined(path) {
  if (!existsSync(join(ROOT, path))) return [];
  return [...readFileSync(join(ROOT, path), 'utf8').matchAll(/^[ \t]*([A-Za-z_][\w-]*)[ \t]*\(\)[ \t]*\{/gm)].map(match => match[1]);
}

function pluginMap(plugin, entries) {
  const recorded = recordings(plugin);
  const map = {};
  for (const [shells, modules] of entries) {
    for (const shell of shells) {
      const path = `plugins/${plugin}/scripts/${shell}`;
      const files = new Set(defined(path).flatMap(fn => recorded.get(fn) || []));
      map[path] = [...modules.map(name => `plugins/${plugin}/scripts/lib/core/${name}.mjs`), ...[...files].sort()];
    }
  }
  return map;
}

const same = names => names.map(name => [[`lib/${name}.sh`], [name]]);

export const MAP = {
  ...pluginMap('dforge', [
    [['in-flight', 'lib/in-flight.sh'], ['in-flight']],
    [['lib/auto-run.sh'], ['auto-run', 'session', 'context', 'preflight']],
    [['lib/session-live.sh', 'lib/session-state.sh'], ['session']],
    [['lib/finish-lock.sh'], ['finish-lock']],
    [['lib/lock.sh'], ['lock']],
    [['lib/roots.sh', 'lib/dforge-dir.sh'], ['plan', 'stores']],
    [['lib/plan.sh'], ['plan']],
    [['lib/stand-down.sh'], ['hook-input']],
    [['lib/turn-refs.sh'], ['turn-refs']],
    [['lib/fast-mode.sh'], ['fast-mode']],
    [['lib/ask-marker.sh'], ['endings']],
    [['lib/context.sh', 'lib/dforge-env.sh'], ['context']],
    [['lib/seams.sh'], ['env']],
    [['lib/native-path.sh'], ['paths', 'workspace']],
    ...same(['register', 'roadmap', 'ui-ux', 'usage-marker', 'workspace']),
  ]),
  ...pluginMap('dagents', [
    [['in-flight', 'lib/in-flight.sh'], ['in-flight']],
    [['lib/auto-run.sh'], ['auto-run', 'session', 'context']],
    [['lib/session-live.sh'], ['session']],
    [['lib/session-state.sh'], ['session']],
    [['lib/finish-lock.sh'], ['finish-lock']],
    [['lib/lock.sh'], ['lock']],
    [['lib/roots.sh', 'lib/dagents-dir.sh'], ['plan', 'stores']],
    [['lib/plan.sh'], ['plan']],
    [['lib/stand-down.sh'], ['hook-input']],
    [['lib/turn-refs.sh'], ['turn-refs']],
    [['lib/fast-mode.sh'], ['fast-mode']],
    [['lib/ask-marker.sh'], ['endings']],
    [['lib/context.sh', 'lib/dagents-env.sh'], ['context']],
    [['lib/seams.sh'], ['env']],
    [['lib/native-path.sh'], ['paths', 'workspace']],
    [['lib/depth.sh', 'lib/executor-session.sh'], ['route']],
    ...same(['register', 'roadmap', 'ui-ux', 'usage-marker', 'workspace']),
  ]),
};

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 64 * 1024 * 1024 });

const EXEMPT = /^Twin-exempt: (\S+) — (.*\S.*)$/;

export function check(from, to = 'HEAD') {
  let changed, messages;
  try {
    const base = git('merge-base', '--end-of-options', `${from}^{commit}`, `${to}^{commit}`).trim();
    changed = new Set(git('diff', '--name-only', '--no-renames', '-z', '--end-of-options', base, to).split('\0').filter(Boolean));
    messages = git('log', '--format=%B', '--end-of-options', `${from}..${to}`);
  } catch {
    return { status: 1, lines: [`check-twins: cannot read FROM ${from}`] };
  }
  const exempt = new Set(messages.split('\n').map(line => EXEMPT.exec(line.replace(/\s+$/, ''))?.[1]).filter(Boolean));
  const lines = Object.entries(MAP)
    .filter(([shell, modules]) => changed.has(shell) && !exempt.has(shell) && !modules.some(path => changed.has(path)))
    .map(([shell, modules]) => `check-twins: ${shell} changed without ${modules.join(', ')}`);
  return { status: lines.length ? 1 : 0, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, to, extra] = process.argv.slice(2);
  if (!from || extra !== undefined) {
    process.stderr.write('usage: check-twins.mjs FROM [TO]\n');
    process.exitCode = 2;
  } else {
    const { status, lines } = check(from, to);
    for (const line of lines) process.stdout.write(`${line}\n`);
    process.exitCode = status;
  }
}
