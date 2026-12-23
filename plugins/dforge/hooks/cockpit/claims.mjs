// Who goes on from a handoff note, kept as a file that one session alone can
// create (plan 2026-12-20-1505-resume-button, D4): its name, its text and its
// words. Pure: the mod writes and reads it.
import { folderKey } from './model.mjs';

/** Where the claims stand, under the owner's home. */
export const CLAIMS_FOLDER = '.darkraise/dforge/claims';
const KEPT_MS = 30 * 24 * 3_600_000;
const NAME = /^note-.*\.json$/;

// 53 bits of a text (cyrb53), in hex: two of them, from two seeds, tell one note's content from another's. No secret hangs on it.
function hash(text, seed) {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

/** A file name's part that tells one text from another: 28 hex digits. */
export const keyName = text => `${hash(text, 0)}${hash(text, 1)}`;

/** The claim's file name for the note at `path`, its real one, with this `content`: a note written anew has a new one. */
export function claimName(path, content) {
  return `note-${keyName(`${folderKey(path)}\n${content}`)}.json`;
}

/** The claim of `session`, made at `at`. */
export const claimText = (session, at) => `${JSON.stringify({ session, at })}\n`;

/** A claim as read; null for one that is empty or half written. */
export function claimFrom(text) {
  try {
    const { session, at } = JSON.parse(text);
    return typeof session === 'string' && session !== '' && Number.isFinite(at) ? { session, at } : null;
  } catch {
    return null;
  }
}

const two = n => String(n).padStart(2, '0');
const DAY = { month: 'short', day: 'numeric' };

/** The merge claim's file name for the main checkout at `mainRoot`, its real path (plan 2026-12-21-2012-worktrees, D6). */
export const mergeClaimName = mainRoot => `merge-${keyName(folderKey(mainRoot))}.json`;
/** A merge claim stamped longer ago than this is taken over: no session list decides it. */
export const MERGE_STALE_MS = 10 * 60_000;
/** Whether a merge claim may be taken over: unreadable, or stamped over ten minutes ago. */
export const isMergeStale = (claim, now) => claim === null || now - claim.at > MERGE_STALE_MS;

const clock = at => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`;
const holder = claim => `session ${claim.session.slice(0, 8)} is landing a plan in this checkout`;

/** Why the cockpit's own landing waits for another (plan 2026-12-22-0422-runs-to-the-end, D8). */
export const landingHereWords = claim => `session ${claim.session.slice(0, 8)} is landing here`;
/** Why a press of Merge, Pull request or It is merged lands nothing (WT2c). */
export const mergeClaimWords = claim => `${holder(claim)}, since ${clock(claim.at)}. Press again to land all the same.`;
/** The words a typed Close gets in its turn while another session lands (D6). */
export const mergeTurnWords = claim => `dforge: ${holder(claim)} since ${clock(claim.at)}: land nothing now; say so and stop.`;
/** What a closing session is told of the claim it takes over from one that never gave it back, null for one that cannot be read (plan 2026-12-22-2352-removing-pressing-showing, D5). */
export const mergeTakenWords = (claim, now) =>
  `dforge: ${claim === null ? 'a session was landing a plan in this checkout' : `session ${claim.session.slice(0, 8)} was landing a plan in this checkout at ${timeWords(claim.at, now)}`} and never said that it ended: look at git status and at the plans' files here before your first step, for its landing may be half done.`;
/** What it is told when another session took the claim that it holds: by the owner's second press there, or while this machine slept. */
export const mergeLostWords = claim =>
  `dforge: session ${claim.session.slice(0, 8)} took over the landing in this checkout at ${clock(claim.at)} and may be at work in it now: look at git status before your next step, undo nothing that is not yours, and say so to the owner.`;
const MORE_LINES = 10;
const LONGEST = 120;
const quoted = more =>
  `${more.slice(0, MORE_LINES).map(line => `"${line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line}"`).join(', ')}${more.length > MORE_LINES ? `, and ${more.length - MORE_LINES} more line${more.length === MORE_LINES + 1 ? '' : 's'}` : ''}`;
/** Why a plan that a worktree built does not land: what the main checkout's copy says more (ownersLines), which would go unseen (plan 2026-12-22-2352-removing-pressing-showing, D6); null for nothing. */
export const moreWords = more => (more.length === 0 ? null : `your copy of the plan in the main checkout says more: ${quoted(more)}`);
/** The same to a press, which lands all the same once it comes again. */
export const moreAgainWords = words => `${words}. Press again to land all the same.`;
/** The same to a session whose Close was typed; `copy`: that copy's path. */
export const moreTurnWords = (more, copy) =>
  `dforge: the copy of this plan in the main checkout, ${copy}, says more than the one that lands: ${quoted(more)}. Once the branch is in, that copy goes: before your first step name these words to the owner and ask what becomes of them.`;
/**
 * What a closing session is told once (phase 5's pr drive): it stands in the
 * main checkout, where its Close lands, whatever folder a cd of its own left
 * its shell in; a session that took the shell's folder for its own refused.
 */
export const closeWhereWords = mainRoot => `dforge: this session stands in the main checkout, ${mainRoot}, where this Close lands the plan. A cd of your shell into the worktree moved no session: take Close's steps from here.`;
const AGAIN = 'Press again to take it all the same.';

/** When something was, for the owner: the time, and the day when that was another one. */
export function timeWords(at, now) {
  const when = new Date(at);
  const isToday = new Date(now).toDateString() === when.toDateString();
  return `${clock(at)}${isToday ? '' : ` on ${when.toLocaleDateString('en-US', DAY)}`}`;
}

/** Why a note that another session took is not gone on from; `claim` null for one that cannot be read. */
export function claimWords(claim, now) {
  if (claim === null) return `another session is taking this note now. ${AGAIN}`;
  return `session ${claim.session.slice(0, 4)}… took this note at ${timeWords(claim.at, now)}. ${AGAIN}`;
}

/** Of the files in the claims' folder the names of those to delete: old claims of notes, and no other file. */
export const staleClaims = (files, now) => files.filter(one => one.kind === 'file' && NAME.test(one.name) && now - one.mtimeMs > KEPT_MS).map(one => one.name);
