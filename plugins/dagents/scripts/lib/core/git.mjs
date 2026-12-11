// What one git call says about the checkout holding a directory.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnFound, toNative } from './paths.mjs';
import { registerReset } from './reset.mjs';

const cache = new Map();
registerReset(() => cache.clear());

function head(gitDir) {
  const text = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').replace(/\r?\n$/, '');
  const ref = /^ref: (.*)$/.exec(text);
  if (!ref) return { branch: null, detachedHead: text };
  // An unborn branch names its ref here too, before its first commit.
  return { branch: ref[1].startsWith('refs/heads/') ? ref[1].slice('refs/heads/'.length) : null, detachedHead: null };
}

// facts(dir) -> { top, commonDir, gitDir, objectFormat, branch, detachedHead },
// or null outside any work tree (git exits 128). Cached per directory and mode.
// { native: true } passes DIR to git as given, so no cygpath starts.
export function facts(dir, { native = false } = {}) {
  const key = `${native ? 'native' : 'shell'}\0${dir}`;
  if (cache.has(key)) return cache.get(key);
  const result = spawnFound('git', ['-C', native ? dir : toNative(dir), 'rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir', '--git-dir', '--show-object-format'], { encoding: 'utf8' });
  if (result.error) throw result.error;
  let value = null;
  if (result.status !== 128) {
    if (result.status !== 0) {
      const error = new Error(`git rev-parse failed in ${dir}: ${result.stderr.trim()}`);
      error.stderr = result.stderr;
      error.status = result.status;
      throw error;
    }
    // Git for Windows can end its lines with \r.
    const [top, commonDir, gitDir, objectFormat] = result.stdout.split(/\r?\n/);
    value = { top, commonDir, gitDir, objectFormat, ...head(gitDir) };
  }
  cache.set(key, value);
  return value;
}
