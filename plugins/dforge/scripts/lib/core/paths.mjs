// Path spellings across Git Bash and native Windows, and line-based files.
import childProcess from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const native = new Map();
let batched = false;

function cygpath(paths) {
  const result = childProcess.spawnSync('cygpath', ['-m', '--', ...paths], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`cygpath -m failed: ${result.stderr.trim()}`);
  const lines = result.stdout.split(/\r?\n/);
  paths.forEach((p, i) => native.set(p, lines[i]));
}

// The form a native program opens, as dr_native_path gives it. On win32 the
// first call converts every POSIX path in argv, HOME, TMPDIR and
// CLAUDE_PROJECT_DIR with it in one cygpath, so later calls start no process.
export function toNative(posixPath) {
  if (process.platform !== 'win32') return posixPath;
  if (!native.has(posixPath)) {
    const wanted = new Set([posixPath]);
    if (!batched) {
      batched = true;
      for (const value of [...process.argv.slice(2), process.env.HOME, process.env.TMPDIR, process.env.CLAUDE_PROJECT_DIR]) {
        if (value && value.startsWith('/') && !native.has(value)) wanted.add(value);
      }
    }
    cygpath([...wanted]);
  }
  return native.get(posixPath);
}

const msys = new Map();

// The spelling `cd -P DIR && pwd -P` gives in the calling shell, from the
// MSYS bash on PATH with node's environment, so /tmp and the drive's case
// resolve as they do for lib/lock.sh. cygpath -u, process.cwd() and
// realpathSync.native each spell some directory differently on Git Bash.
export function msysDir(dir) {
  if (!msys.has(dir)) {
    const result = childProcess.spawnSync('bash', ['-c', 'cd -P -- "$1" && pwd -P', '_', dir], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`cannot resolve the directory ${dir}: ${result.stderr.trim()}`);
    msys.set(dir, result.stdout.replace(/[\r\n]+$/, ''));
  }
  return msys.get(dir);
}

// Files a Windows tool wrote end lines with \r\n.
export function readLines(file) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function writeText(file, text) {
  writeFileSync(file, text.replace(/\r\n/g, '\n'));
}
