// Stop hook: reads the hook input once, builds the snapshot the checks share
// (the turn stamp, the checkout, the bound auto run's pending action, and the
// last message and in-flight scan on first use), then runs the turn-end check
// under its own catch. A failed snapshot read counts as no run bound.
// DFORGE_STOP_ONLY_FOR_TEST=turn-end|ui runs that one check alone.
import { readFileSync, statSync } from 'node:fs';
import { maybePending } from '../auto-run-quick.mjs';
import { lastMessage } from '../endings.mjs';
import { home, trAlnum } from '../env.mjs';
import { facts } from '../git.mjs';
import { readHookInput, stampPath, standDownActive } from '../hook-input.mjs';
import { nativePaths, toNative } from '../paths.mjs';
import { internalErrorLine } from '../run.mjs';
import { turnPrimary } from '../turn-refs.mjs';
import { stampRoot, turnEndCheck } from './turn-end-check.mjs';

const st = (p) => (p ? statSync(p, { throwIfNoEntry: false }) : undefined);
const isFile = (p) => Boolean(st(p)?.isFile());
const isDir = (p) => Boolean(st(p)?.isDirectory());

function memo(fn) {
  let done = false;
  let value;
  return () => {
    if (!done) {
      value = fn();
      done = true;
    }
    return value;
  };
}

// The pending action of the run bound to SESSION, resolved from ROOT as the
// auto-run command does with AR_RESOLVE=local; '' when none is bound.
async function pendingAt(root, session) {
  const { pending } = await import('../auto-run.mjs');
  return pending({ root, session, resolveLocal: true, native: true }) ?? '';
}

export async function snapshot(input) {
  const session = input.sessionId;
  const stamp = stampPath(session);
  let root = '';
  let primary = '';
  try {
    const found = facts(input.cwd || process.cwd().replace(/\\/g, '/'), { native: true });
    if (found) {
      root = found.top;
      primary = turnPrimary(found.commonDir);
    }
  } catch {}
  // A turn that removed its own worktree (finishing's merge) still has the
  // checkout the turn started in.
  if (!root) root = primary = stampRoot(stamp);

  let autoPending = '';
  try {
    if (root && maybePending({ primary: primary || root, session })) autoPending = await pendingAt(root, session);
  } catch {
    autoPending = '';
  }
  // A run of this session's in another repository: its binding names the
  // primary, which then stands in for the session's repository.
  if (!autoPending) {
    try {
      const runs = `${home()}/.claude/dforge/sessions/run`;
      const binding = `${runs}/${trAlnum(session)}.json`;
      if (isDir(runs) && isFile(binding)) {
        const value = JSON.parse(readFileSync(binding, 'utf8'));
        const given = value && typeof value === 'object' && typeof value.primary === 'string' ? value.primary.replace(/\r/g, '') : '';
        const bound = given ? nativePaths(() => toNative(given)) : '';
        if (bound && isDir(bound)) {
          const found = await pendingAt(bound, session);
          if (found) {
            root = bound;
            autoPending = found;
          }
        }
      }
    } catch {}
  }

  let scan = null;
  return {
    input,
    stamp,
    root,
    autoPending,
    message: memo(() => {
      try {
        return lastMessage(input);
      } catch {
        return '';
      }
    }),
    async inflight() {
      if (scan === null) {
        try {
          const { inflightList, inflightSince } = await import('../in-flight.mjs');
          const lines = nativePaths(() => inflightList(input.transcriptPath, inflightSince(session), session));
          scan = lines === null ? { ok: false } : { ok: true, rows: lines.filter((l) => l !== '').map((l) => l.split('\t')) };
        } catch {
          scan = { ok: false };
        }
      }
      return scan;
    },
  };
}

export async function main() {
  let text;
  try {
    text = readFileSync(0, 'utf8');
  } catch {
    return 0;
  }
  const input = readHookInput(text);
  if (input === null || !input.sessionId || standDownActive(input.sessionId)) return 0;
  const only = process.env.DFORGE_STOP_ONLY_FOR_TEST || '';
  const ctx = await snapshot(input);
  if (only === 'ui') return 0;
  let result;
  try {
    result = await turnEndCheck(ctx);
  } catch (error) {
    result = { stdout: '', stderr: '', error: internalErrorLine('dforge hook stop', error) };
  }
  process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (!result.error) return 0;
  process.stderr.write(`${result.error}\n`);
  return result.stdout ? 0 : 1;
}
