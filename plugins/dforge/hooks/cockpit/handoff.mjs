// The handoff that comes in time (plan 2026-12-20-2304-handoff-in-time): what a
// session is told and when, what its note must hold, how big phases were, and
// whose the uncommitted files are. Pure: the mod hands in what it read.
import { kTokens, withoutControls } from './meter.mjs';
import { PLANS_FOLDER, WORK_FOLDER, fieldAt, folderKey, parseHandoff, placeOf, section, settledPhases, whereOf, withDrive } from './model.mjs';
import { cutText, isPathIn, ownerFilesOf } from './run.mjs';

const slashed = path => String(path).replace(/\\/g, '/').replace(/\/+$/, '');
const clean = text => String(withoutControls(text));
const textLines = text => String(text ?? '').split(/\r?\n/);

// ---- D7: when a note is complete ----

const isGlob = token => token.includes('*') && token.includes('/');
const globPattern = token => new RegExp(`^${token.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*+/g, '.*')}$`);

// `a/{b,c}.mjs` as a hand shortens it: each of the names it stands for.
function unbraced(token) {
  const found = /^([^{}]*)\{([^{}]*)\}([^{}]*)$/.exec(token);
  return found === null ? [token] : found[2].split(',').map(one => `${found[1]}${one.trim()}${found[3]}`);
}

// A program's name, a script run, a setting before it, a variable; with something after it.
const COMMAND = /^(?:\w[\w-]*(?:\.\d+)?|\S+\.(?:sh|ps1|bat|cmd|exe)|\w+=\S*|\$\S+)\s+\S/i;
// `M src/a.ts` and `new file:   src/a.ts`, as Git lists them.
const GIT_ROW = /^(?:[MADRCU?]{1,2}\s|new file:)/;

/**
 * A note's text without its commands: the Commands part, and the code spans and
 * the fenced rows that are one. What a command works on says nothing of whose a
 * file is. `files`, the changed ones: a path with a space in it is no command.
 */
function withoutCommands(text, files, root) {
  const isChanged = path => files.some(file => file === path || `${slashed(root)}/${file}` === path || file.startsWith(`${path}/`));
  const isOne = code => {
    const row = code.trim().replace(/^[$>]\s+/, '');
    return COMMAND.test(row) && !GIT_ROW.test(row) && !isChanged(slashed(row)) && !isChanged(slashed(row.split(/\s/, 1)[0]));
  };
  const rows = [];
  // A code span may go on over a row's end, but not into the next item or paragraph.
  let prose = [];
  const flush = () => {
    if (prose.length > 0) rows.push(prose.join('\n').replace(/`([^`]+)`/g, (span, code) => (isOne(code) ? ' ' : span)));
    prose = [];
  };
  let fence = null;
  let part = 0;
  let isGoingOn = false;
  for (const row of textLines(text)) {
    // A row that closes its backticks too is a code span, not a fence.
    const mark = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(row)?.[1];
    if (mark !== undefined && (fence === null || mark.startsWith(fence))) {
      flush();
      fence = fence === null ? mark : null;
      isGoingOn = false;
      continue;
    }
    if (fence === null) {
      const level = /^(#{1,6})\s/.exec(row)?.[1].length ?? 0;
      if (level > 0 && (part === 0 || level <= part)) part = level > 1 && /^#+\s+commands\s*(?:$|[^\w\s])/i.test(row) ? level : 0;
      if (level > 0 || row.trim() === '' || /^\s*(?:[-*+]|\d+[.)])\s/.test(row)) flush();
      if (part === 0) prose.push(row);
      continue;
    }
    if (part > 0) continue;
    const isCommand = isGoingOn || isOne(row);
    isGoingOn = isCommand && /[\\`]\s*$/.test(row);
    if (!isCommand) rows.push(row);
  }
  flush();
  return rows.join('\n');
}

/**
 * The paths a note's text names, from the checkout's `root`: whole ones, the
 * folders, and the ends of paths by their file name.
 */
function namesIn(text, root) {
  const base = folderKey(root);
  const fromRoot = path => (folderKey(withDrive(path, root).slice(0, base.length)) === base && path[base.length] === '/' ? path.slice(base.length + 1) : path);
  const bare = token => fromRoot(token.replace(/^[[*_]+(?=[\w.@/])|[\].:!?*_]+$/g, '').replace(/:\d+(?:-\d+)?$/, '')).replace(/^(?:\.\/)+/, '');
  const paths = new Set();
  const folders = new Set();
  const ends = new Map();
  const globs = [];
  const take = (given, isQuoted) => {
    // A glob keeps its last star, which is no bold.
    if (isGlob(given)) globs.push(globPattern(fromRoot(given.replace(/^\*\*(?=\w)/, '').replace(/^(?:\.\/)+/, '').replace(/[.,:;]+$/, ''))));
    const token = bare(given);
    if (token === '') return;
    const path = token.replace(/\/+$/, '');
    paths.add(path);
    // A word alone is a folder only where it is written as one.
    if (isQuoted || token.includes('/')) folders.add(path);
    const tail = path.replace(/^(?:…|\.\.\.)\/?/, '');
    const name = tail.slice(tail.lastIndexOf('/') + 1);
    ends.set(name, [...(ends.get(name) ?? []), tail]);
  };
  const all = String(text).replace(/\\/g, '/');
  for (const [, code] of all.matchAll(/`([^`\n]+)`/g)) for (const one of unbraced(code.trim())) take(one, true);
  for (const word of all.split(/[\s`"'“”‘’(),;<>|]+/)) take(word, false);
  return { all, paths, folders, ends, globs };
}

// Whether the note names a changed path: whole, by a folder it is in, or by a file name no other changed file has.
function isNamed(path, names, count) {
  const whole = path.replace(/\/+$/, '');
  if (names.paths.has(whole)) return true;
  // `view.gd.uid`, `a.png.meta`: what an engine keeps beside a file goes with it.
  const beside = /^(.+\.[^./]+)\.[^./]+$/.exec(whole)?.[1];
  if (beside !== undefined && names.paths.has(beside)) return true;
  for (let at = whole.lastIndexOf('/'); at > 0; at = whole.lastIndexOf('/', at - 1)) if (names.folders.has(whole.slice(0, at))) return true;
  if (names.globs.some(one => one.test(whole))) return true;
  // Git names a new folder, not what it holds: a file named in it names it.
  if (path.endsWith('/') && [...names.paths].some(one => one.startsWith(path))) return true;
  // A space or a bracket in it: no word of the text is the whole path.
  if (/[\s"'“”‘’(),;<>|{}]/.test(whole) && names.all.includes(whole)) return true;
  const name = whole.slice(whole.lastIndexOf('/') + 1);
  if (count.get(name) !== 1) return false;
  // `other/run.mjs` is another file of that name.
  return (names.ends.get(name) ?? []).some(tail => whole === tail || whole.endsWith(`/${tail}`));
}

const isTold = text => typeof text === 'string' && text.trim() !== '';

/**
 * What the note's `text` lacks (D7), in the order the note has it; none for a
 * complete one, null when Git could not be read. `facts`: the checkout's
 * `root`, its `branch` (null on a detached head, undefined outside Git) and
 * `head` (null with no commit); the `note`'s and the `plan`'s paths from the
 * root, the plan null for none, and the `planText` whose Log may list the owner's files; what is uncommitted, `changes`, null when it
 * cannot be read; and the `ownerFiles` a run lists. `isSoft`: a branch or a
 * commit that is not there, which alone stops no run.
 */
export function noteLacks(text, { root, branch, head, note, plan, planText = '', changes, ownerFiles = [] }) {
  const isGit = branch !== undefined;
  if (isGit && changes === null) return null;
  const gaps = [];
  const where = whereOf(text);
  const here = `${slashed(root)}${isGit ? ` · ${branch ?? 'detached'}${head === null ? '' : ` · ${head.slice(0, 7)}`}` : ''}`;
  const line = `its \`**Where:**\` line, which has to be: \`**Where:** ${clean(here)}\``;
  const lack = (words, isSoft = false) => gaps.push({ kind: 'where', words, detail: line, ...(isSoft ? { isSoft: true } : {}) });
  if (where.folder === null) lack('the folder');
  else if (folderKey(withDrive(where.folder, root)) !== folderKey(root)) lack('the right folder');
  if (isGit) {
    if (where.branch === null && !where.isDetached) lack('the branch', true);
    else if (where.branch !== branch) lack('the right branch');
    if (head !== null) {
      if (where.commit === null) lack('the commit', true);
      else if (!head.toLowerCase().startsWith(where.commit.toLowerCase())) lack('the right commit');
    }
    if (!/^(?:[-*]\s+)?\*\*Resume:?\*\*:?\s*\S/im.test(text)) gaps.push({ kind: 'resume', words: 'the Resume line', detail: "its `**Resume:**` line, as dforge:handoff's note.md has it" });
    const folder = note.slice(0, note.lastIndexOf('/') + 1);
    // The work's own files are the note's to point at, not to list.
    const own = plan ?? (/^docs\/dforge\/work\/[^/]+\/$/.test(folder) ? `${folder}plan.md` : null);
    const files = (own === null ? changes : ownerFilesOf(changes.map(path => ({ path })), own)).filter(path => path !== note && !isPathIn(path, ownerFiles));
    const count = new Map();
    for (const path of files) {
      const name = path.replace(/\/+$/, '').split('/').at(-1);
      count.set(name, (count.get(name) ?? 0) + 1);
    }
    // An attended build lists the owner's files in the plan's Log, and the note points at the plan.
    const names = namesIn([withoutCommands(text, files, root), ...textLines(planText).filter(line => /Owner's files:/i.test(line))].join('\n'), root);
    for (const path of files) if (!isNamed(path, names, count)) gaps.push({ kind: 'file', words: clean(path), detail: clean(path) });
  }
  const all = String(text).replace(/\\/g, '/');
  if (plan !== null) {
    const isBeside = plan.slice(0, plan.lastIndexOf('/')) === note.slice(0, note.lastIndexOf('/')) && /(^|[\s`"'([])plan\.md\b/.test(all);
    if (!all.includes(plan) && !isBeside) gaps.push({ kind: 'plan', words: 'the plan', detail: `the plan's path: ${clean(plan)}` });
  } else if (!/\bdesign\.md\b/.test(all) && !hasAsks(text)) {
    gaps.push({ kind: 'plan', words: 'the asks', detail: "the work's design.md by its path, or the asks in the owner's words under `## Asked`" });
  }
  if (!isTold(parseHandoff(text)?.step)) gaps.push({ kind: 'next', words: 'the next step', detail: 'the next step: the first item under `## Next`' });
  return gaps;
}

function hasAsks(text) {
  const rows = textLines(text);
  return (section(rows, 'Asked') ?? []).some(isTold) || isTold(fieldAt(rows, 'Asked')?.value);
}

const SHOWN = 3;
/** What a note lacks, as the cockpit shows it: three at most, and how many more (UX-3). */
export function lacksWords(gaps) {
  const words = [...new Set(gaps.map(one => one.words))];
  return words.length <= SHOWN ? words.join(', ') : `${words.slice(0, SHOWN).join(', ')}, +${words.length - SHOWN} more`;
}

const FILES = 100;
/** All a note lacks, a row each, for the session that writes it. */
export function lacksRows(gaps) {
  const files = gaps.filter(one => one.kind === 'file').map(one => one.words);
  const named = files.length === 0 ? [] : [`- uncommitted files it does not name, by path or by folder (in a command does not count), with whose they are: ${files.slice(0, FILES).join(', ')}${files.length > FILES ? ` and ${files.length - FILES} more` : ''}`];
  const rows = kind => [...new Set(gaps.filter(one => one.kind === kind).map(one => `- ${one.detail}`))];
  return [...rows('where'), ...rows('resume'), ...named, ...rows('plan'), ...rows('next'), ...rows('asked')].join('\n');
}

/** What an auto run's session asks in its last message counts as something its note lacks: the conversation is cleared, and nobody would read it (plan 2026-12-22-2351-runs-and-sessions, D4). Told once, it stops nothing. */
export const ASKED_GAP = { kind: 'asked', words: 'the question of its last message', detail: "what your last message asks, which nobody reads: write it under the note's `## Open questions`, its options with the one you recommend first", isSoft: true };

/** A note's gaps as the run's table takes them (D8): its words, and whether the run may go on without them; null for none, or with no reading. */
export const runLacks = gaps => (gaps === null || gaps.length === 0 ? null : { words: lacksWords(gaps.some(one => !one.isSoft) ? gaps.filter(one => !one.isSoft) : gaps), isSoft: gaps.every(one => one.isSoft === true) });

/** What an auto run's session is told, once, of the note it handed off with (D8). */
export function mendPrompt(note, gaps) {
  return `The next session of this auto run has not started: the handoff note ${clean(note)} lacks\n${lacksRows(gaps)}\nPut that in, change nothing else, commit nothing, and end your last message with the note's \`Continue from …\` line again.`;
}

/**
 * What the session is sent when its owner presses Hand off (D6). `plan`: the
 * path of the one it is on, null for none; `gaps`: what the note lacked that
 * the press before this one left.
 */
export function pressPrompt({ plan, transcript = '', gaps = [] }) {
  return [
    "Hand off now, with dforge:handoff: write this conversation's note, whole and anew, and start nothing else. The owner pressed for it: that stands, whatever a reminder of the budget beside this says.",
    plan === null
      ? "It is on no plan: commit nothing, name every uncommitted file with whose it is, and give the work's design.md by its path or, with none, the asks and the decisions."
      : `It is on the plan ${clean(plan)}: commit what stands on its own, leave a phase that is not done marked \`(building from …)\`, and name every other uncommitted file with whose it is.`,
    ...(gaps.length === 0 ? [] : [`The note before this one lacked\n${lacksRows(gaps)}`]),
    "Ask nothing: a question that stands open goes into the note's `## Open questions`. End with the note's `Continue from …` line: the cockpit then checks the note, clears this conversation and sends that line into a fresh one.",
    ...(transcript === '' ? [] : [transcriptWords(transcript)]),
  ].join('\n');
}

// ---- D2: which piece of work a session is on ----

const WORK_NAMED = new RegExp(`${WORK_FOLDER}/([\\w.-]*\\w)`, 'g');
const PLAN_NAMED = new RegExp(`${PLANS_FOLDER}/([\\w.-]*\\w)\\.md(?![\\w-])`, 'g');
/** A command that lists every piece asks for no more readings than this. */
const NAMED_MOST = 8;

/**
 * The pieces of work a call names: folders in work/, and plans that lie in
 * plans/, from the checkout's root. A file named alone, as one does who stands
 * in its folder, is the piece's the session is on: `current`, its folder or plan.
 */
export function workNamed(text, current = null) {
  const all = String(text).replace(/\\+/g, '/');
  const work = [...all.matchAll(WORK_NAMED)].map(([, name]) => `${WORK_FOLDER}/${name}`).filter(one => !/\/\.+$/.test(one));
  const plans = [...all.matchAll(PLAN_NAMED)].map(([, name]) => `${PLANS_FOLDER}/${name.replace(/(?:\.questions)?\.handoff$|\.verify$/, '')}.md`);
  if (current !== null && new RegExp(`(?:^|[^\\w.-])${(current.endsWith('.md') ? current.split('/').at(-1) : '(?:plan|design|handoff|verify|deferred).md').replace(/\./g, '\\.')}(?![\\w-])`).test(all)) (current.endsWith('.md') ? plans : work).push(current);
  return [...new Set([...work, ...plans])].slice(0, NAMED_MOST);
}

/** Whether a command names the folder of the pieces without naming one in it: it may make one whose name it builds, from the clock for instance. */
export const worksInWork = text => new RegExp(`${WORK_FOLDER}(?![\\w.-]|/[\\w.-]*\\w)`).test(String(text).replace(/\\+/g, '/'));

/** The piece such a command made: the folder that is new in work/, of `before` and `after`, and whose words it names; null with none. */
export function madeWork(text, before, after) {
  const words = name => name.replace(/^[\d-]+/, '').replace(/-\d+$/, '');
  const name = after.find(one => !before.includes(one) && words(one) !== '' && String(text).includes(words(one)));
  return name === undefined ? null : `${WORK_FOLDER}/${name}`;
}

/** The piece a prompt starts with, when it names one of the checkout at `root`, by its path or, after Continue, by its name alone, as the cockpit's own lines give it: a folder in work/, or a plan in plans/; null for any other words. */
export function promptWork(text, root) {
  const found = /^`?(?:Continue(?: from)?|Build|Plan|Auto run) (.*?)(docs\/dforge\/(?:work|plans)\/[^\n]*)/.exec(String(text).replace(/\\/g, '/'));
  if (found === null) {
    // A folder in work/ has the hour in its name, an older plan has none.
    const [, name, hour] = /^`?Continue (\d{4}-\d\d-\d\d-(\d{4}-)?[\w.-]*\w)`?[.]?\s*$/.exec(String(text)) ?? [];
    if (name === undefined) return null;
    return hour === undefined ? `${PLANS_FOLDER}/${name}.md` : `${WORK_FOLDER}/${name}`;
  }
  const before = withDrive(found[1].replace(/^["'`]/, ''), root);
  if (!['', './'].includes(before) && folderKey(before) !== folderKey(root)) return null;
  return workNamed(found[2])[0] ?? null;
}

/** The file of a piece as workNamed gives it. */
export const planIn = piece => (piece.endsWith('.md') ? piece : `${piece}/plan.md`);
/** The piece a plan is of, as workNamed gives it. */
export const pieceOf = plan => (placeOf(plan).isOld ? plan : placeOf(plan).folder);

/** What a change of a plan did to its phases' marks: the one now marked as being built that was not, and those now done or left out for an item. */
export function marksMade(before, after) {
  const was = new Map((before ?? []).map(one => [one.n, one]));
  const isBuilding = one => one !== undefined && one.building !== null && one.building !== undefined;
  const begun = (after ?? []).filter(one => isBuilding(one) && !isBuilding(was.get(one.n))).map(one => one.n);
  const had = new Set(settledPhases(before).map(one => one.n));
  return { begun: begun.at(-1) ?? null, ended: settledPhases(after).filter(one => !had.has(one.n)).map(one => one.n) };
}

// ---- D1: how big the phases were ----

/** For how many plans of a checkout the sizes are kept. */
const SIZED_PLANS = 20;
const isTokens = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The kept sizes of one checkout's plans, checked: the last one built is last. */
export function sizesFrom(stored) {
  if (!Array.isArray(stored)) return [];
  return stored
    .filter(one => typeof one?.plan === 'string' && one.phases !== null && typeof one.phases === 'object' && !Array.isArray(one.phases))
    .map(({ plan, phases }) => ({
      plan,
      phases: Object.fromEntries(Object.entries(phases).filter(([n, size]) => /^\d+$/.test(n) && isTokens(size?.tokens)).map(([n, size]) => [n, { tokens: size.tokens, ...(size.done === true ? { done: true } : {}) }])),
    }))
    .slice(-SIZED_PLANS);
}

/** The kept sizes with `tokens` more for a plan's phase `n`: a phase built over several sessions has the sum of them. */
export function withPhase(stored, { plan, n, tokens, isDone }) {
  const kept = sizesFrom(stored);
  const before = kept.find(one => one.plan === plan) ?? { plan, phases: {} };
  const old = before.phases[n];
  const sum = (old?.tokens ?? 0) + (isTokens(tokens) ? Math.round(tokens) : 0);
  if (sum === 0) return kept;
  const size = { tokens: sum, ...(isDone || old?.done ? { done: true } : {}) };
  return [...kept.filter(one => one.plan !== plan), { plan, phases: { ...before.phases, [n]: size } }].slice(-SIZED_PLANS);
}

const doneSizes = entry => Object.values(entry?.phases ?? {}).filter(one => one.done === true).map(one => one.tokens);

/** The middle and the largest size of the phases built in a repository; null with none. */
export function phaseSizes(stored) {
  const sizes = sizesFrom(stored).flatMap(doneSizes).sort((a, b) => a - b);
  if (sizes.length === 0) return null;
  const half = sizes.length >> 1;
  return { count: sizes.length, middle: sizes.length % 2 === 1 ? sizes[half] : Math.round((sizes[half - 1] + sizes[half]) / 2), largest: sizes.at(-1) };
}

/** The largest phase of this plan so far (D5); 0 with none done. */
export const largestPhase = (stored, plan) => Math.max(0, ...doneSizes(sizesFrom(stored).find(one => one.plan === plan)));

/** What the planner is told of the phases built here, with dforge:planning; null with none. */
export function sizesWords(stored, window) {
  const sizes = phaseSizes(stored);
  if (sizes === null) return null;
  const share = isTokens(window) ? ` (15% of this window is ${kTokens(window * 0.15)})` : '';
  return `dforge: the ${sizes.count === 1 ? 'one phase' : `last ${sizes.count} phases`} built in this repository took ${kTokens(sizes.middle)} tokens in the middle and ${kTokens(sizes.largest)} at most${share}. Size this plan's phases with that in mind.`;
}

// ---- D3 to D5, D10: what a session is told ----

const pastWords = (tokens, line) => `(${kTokens(tokens)} of ${kTokens(line)})`;
const NOTE_DUE = "When you write the note, dforge:handoff's note.md has what it holds.";

// How a session on no plan passes the word on: it never hands off by itself.
const duePlain = ({ isTerminal, isAttended }) =>
  isTerminal && isAttended
    ? 'finish the step in hand, then say in one line that a handoff is due: `Hand off` in the cockpit or /dforge:cockpit handoff does it in one press. Do not hand off by yourself.'
    : 'finish the step in hand, then say in one line that a handoff is due and offer to run dforge:handoff. Do not hand off by yourself.';

const NOT_OFFERED = 'go on, and say nothing of a handoff.';

const TITLE_SAID = 120;
const plansWords = titles => (titles.length > 2 ? `one of the ${titles.length} plans in flight here` : titles.map(title => `"${cutText(clean(title), TITLE_SAID)}"`).join(' or '));

/**
 * What a session is told once past the budget (D3). `plan`: the title of the
 * one it is on, null for none; `others`: the titles of those in flight here
 * when it is on none; `isVerify`: every phase of its plan is built;
 * `isOffered`: a session on no plan is told as well. Null for nothing to tell.
 */
export function budgetWords({ tokens, line, plan, isVerify = false, others = [], isTerminal, isAttended, isOffered = true }) {
  const past = `dforge: the context is past the handoff budget ${pastWords(tokens, line)}.`;
  const finish = isVerify ? 'Finish the step of Verify in hand, commit its fixes' : 'Finish the phase in hand, commit it';
  // The report alone is cheaper written here than by a session that reads the diff and every result again.
  const last = isVerify ? ' When only the report is left, write it now instead, and stop.' : '';
  if (plan !== null) return `${past} ${finish}, run dforge:handoff and stop.${last} ${NOTE_DUE}`;
  const plain = duePlain({ isTerminal, isAttended });
  if (others.length === 0) return isOffered ? `${past} ${plain[0].toUpperCase()}${plain.slice(1)}` : null;
  return `${past} If you are building or verifying ${plansWords(others)}, finish the phase in hand (or the Verify step), commit it, run dforge:handoff and stop. If not, ${isOffered ? plain : NOT_OFFERED}`;
}

/** What it is told at the budget plus 10% of the window (D4): a build stops inside its phase. */
export function secondWords({ tokens, line, plan, isVerify = false, others = [], isTerminal, isAttended, isOffered = true }) {
  const past = `dforge: the context is far past the handoff budget ${pastWords(tokens, line)}.`;
  const stop = isVerify
    ? 'Stop inside Verify now: commit its fixes, name in the note the gates and the findings that are done and those that are left, run dforge:handoff and stop.'
    : 'Stop inside the phase now, do not finish it: commit what stands on its own, leave the phase marked `(building from …)`, name every other uncommitted file in the note and say whose it is, run dforge:handoff and stop.';
  if (plan !== null) return `${past} ${stop}`;
  const plain = duePlain({ isTerminal, isAttended });
  if (others.length === 0) return isOffered ? `${past} Again: ${plain}` : null;
  return `${past} If you are building or verifying ${plansWords(others)}: ${stop[0].toLowerCase()}${stop.slice(1)} If not, ${isOffered ? plain : NOT_OFFERED}`;
}

/** Whether a phase like the largest one so far would not fit under the budget any more (D5). */
export const isNextTooBig = ({ tokens, largest, line }) => largest > 0 && tokens + largest > line;

/** What a session is told at a phase's end then (D5). */
export const phaseEndWords = ({ tokens, largest, line }) =>
  `dforge: the context is at ${kTokens(tokens)} and the largest phase of this plan so far took ${kTokens(largest)}: one more like it would pass the handoff budget (${kTokens(line)}). Commit this phase, start no other, run dforge:handoff and stop. ${NOTE_DUE}`;

/** What goes with any of these in an auto run: a session told to stop there once wrote the line that ends the run. */
export const RUN_GOES_ON = "This hands the auto run on, it does not stop it: end with the note's `Continue from …` line, and write no `Auto run stopped:` line.";

/** What a session is told after a compaction it did not ask dforge for (D10), by the paths of what it was on; null with none. */
export function compactedWords({ plan = null, note = null, design = null }) {
  const files = [plan === null ? null : `the plan ${clean(plan)}`, note === null ? null : `the handoff note ${clean(note)}`, design === null ? null : `the design ${clean(design)}`].filter(Boolean);
  return files.length === 0 ? null : `dforge: this conversation was compacted. Before you go on, read again what it was on: ${files.join(', ')}.`;
}

/** The old conversation's transcript, for the note (D9). */
export const transcriptWords = path => `This conversation's transcript, for the note: ${clean(slashed(path))}`;

// ---- D8: whose the uncommitted files are, at a cut ----

/**
 * The uncommitted files that are not the owner's, at a hand-off inside a
 * phase: `ours`, what a Write or an Edit of this session changed (`written`)
 * and what the run's session before it left (`before`); `unknown`, every other.
 * A new folder Git names whole is nobody's for certain: only the files the
 * session wrote in it are its own.
 */
export function groupFiles(changes, { ownerFiles, written, before }) {
  const known = [...written, ...before];
  const ours = [];
  const unknown = [];
  for (const path of changes) {
    if (isPathIn(path, ownerFiles)) continue;
    if (isPathIn(path, known)) ours.push(path);
    else {
      if (path.endsWith('/')) ours.push(...new Set(known.filter(one => one.startsWith(path))));
      unknown.push(path);
    }
  }
  return { ours, unknown };
}
