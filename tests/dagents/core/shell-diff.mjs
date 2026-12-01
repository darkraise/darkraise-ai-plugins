// shellCall(lib, fn, args, opts) — FN from plugins/dagents/scripts/lib/LIB.sh,
// run in bash: what a library-level differential test compares a core
// module's function with. opts: cwd, env.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const libDir = fileURLToPath(new URL('../../../plugins/dagents/scripts/lib/', import.meta.url));

export function shellCall(lib, fn, args = [], opts = {}) {
  const result = spawnSync('bash', ['-c', '. "$1"; shift; "$@"', '_', `${libDir}${lib}.sh`, fn, ...args], {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.error) throw result.error;
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
}
