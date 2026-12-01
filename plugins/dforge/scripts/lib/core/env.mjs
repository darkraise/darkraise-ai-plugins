// dforge's names, its home, its clock and the test seams lib/seams.sh also
// honours. The seam variables are read on every call, as the shell reads them.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const naming = Object.freeze({ plugin: 'dforge', stateDir: '.dforge', envPrefix: 'DFORGE', locksDir: 'dforge/locks' });

export function home() {
  return process.env.HOME || os.homedir();
}

// DFORGE_NOW when set, as dr_now.
export function now() {
  const fixed = process.env.DFORGE_NOW;
  return fixed ? Number(fixed) : Math.floor(Date.now() / 1000);
}

export function isoNow() {
  return new Date(now() * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));

// dr_pause: at the point DFORGE_PAUSE_AT names, create POINT.reached in
// DFORGE_PAUSE_DIR and wait for POINT.go there, 600 polls of 50 ms at most.
export function pause(point) {
  const at = process.env.DFORGE_PAUSE_AT;
  const dir = process.env.DFORGE_PAUSE_DIR;
  if (!at || at !== point || !dir) return;
  try {
    mkdirSync(dir, { recursive: true });
  } catch {}
  try {
    writeFileSync(path.join(dir, `${point}.reached`), '');
  } catch {
    return;
  }
  const go = path.join(dir, `${point}.go`);
  for (let i = 0; i < 600 && !existsSync(go); i++) Atomics.wait(sleeper, 0, 0, 50);
}

// dr_fail_at: true when DFORGE_FAIL_AT names the point, whose read then
// fails as a failed jq or awk read does in the shell.
export function failAt(point) {
  const at = process.env.DFORGE_FAIL_AT;
  return Boolean(at) && at === point;
}
