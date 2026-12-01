// dagents' names, its home, its clock and the test seams lib/seams.sh also
// honours. The seam variables are read on every call, as the shell reads them.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const naming = Object.freeze({ plugin: 'dagents', stateDir: '.dagents', envPrefix: 'DAGENTS', locksDir: 'dagents/locks' });

export function home() {
  return process.env.HOME || os.homedir();
}

// DAGENTS_NOW when set, as dr_now.
export function now() {
  const fixed = process.env.DAGENTS_NOW;
  return fixed ? Number(fixed) : Math.floor(Date.now() / 1000);
}

export function isoNow() {
  return new Date(now() * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));

// dr_pause: at the point DAGENTS_PAUSE_AT names, create POINT.reached in
// DAGENTS_PAUSE_DIR and wait for POINT.go there, 600 polls of 50 ms at most.
export function pause(point) {
  const at = process.env.DAGENTS_PAUSE_AT;
  const dir = process.env.DAGENTS_PAUSE_DIR;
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

// dr_fail_at: true when DAGENTS_FAIL_AT names the point, whose read then
// fails as a failed jq or awk read does in the shell.
export function failAt(point) {
  const at = process.env.DAGENTS_FAIL_AT;
  return Boolean(at) && at === point;
}
