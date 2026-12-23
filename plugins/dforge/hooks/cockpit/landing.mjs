// How a plan's branch lands, and the destructive or paid steps its owner
// approved: the answers as they stood in a session of the owner's own, kept in
// one small file a plan that the cockpit alone writes, and what the end of a
// report does with the branch (plan 2026-12-22-0422-runs-to-the-end, D5-D10).
// Pure: the mod reads and writes the file.
import { MERGE_STALE_MS, keyName } from './claims.mjs';
import { withoutControls } from './meter.mjs';
import { askWordsOf, asksWithoutRow, codeSpans, folderKey, gatesHeld, hasGates, headingAt, inWords, isSameCommit, isToLand, linesOf, parsePlan, phaseWords, section } from './model.mjs';

/** Where those files stand, under the owner's home: every profile sees them. */
export const LANDINGS_FOLDER = '.darkraise/dforge/landings';

/** The file of the plan `piece` of the main checkout at `mainRoot`, its real path. */
export const landingName = (mainRoot, piece) => `${keyName(`${folderKey(mainRoot)}\n${piece}`)}.json`;

const isText = value => typeof value === 'string';
const isApproval = one => typeof one === 'object' && one !== null && Number.isFinite(one.used) && (one.times === null || Number.isFinite(one.times)) && (isText(one.command) || isText(one.tool)) && Array.isArray(one.words) && isText(one.limit);

// What each state says beside itself.
const FIELDS = { landing: ['by', 'into'], asked: ['by', 'into'], moved: ['by', 'into'], landed: ['by', 'into'], waiting: ['why'], 'not landed': ['why'], kept: ['why'], open: ['why'], 'pull request': [], left: [] };
const isGroup = one => typeof one === 'object' && one !== null && (one.since === null || isText(one.since)) && Array.isArray(one.files) && one.files.every(isText);
const isLanding = value => typeof value === 'object' && value !== null && Object.hasOwn(FIELDS, value.state) && Number.isFinite(value.at) && FIELDS[value.state].every(name => isText(value[name]));

/** A landing's file as read, its text or what that holds; null for one that is empty, half written or something else. */
export function landingFrom(kept) {
  try {
    const record = typeof kept === 'string' ? JSON.parse(kept) : kept;
    if (!(isText(record.root) && isText(record.piece) && isText(record.path) && Array.isArray(record.approvals) && record.approvals.every(isApproval))) return null;
    const read = { ...record };
    for (const name of ['branch', 'worktree', 'asks']) if (read[name] !== undefined && !isText(read[name])) read[name] = null;
    if (read.landing !== undefined && !isLanding(read.landing)) read.landing = null;
    if (!Array.isArray(read.theirs) || !read.theirs.every(isGroup)) delete read.theirs;
    return read;
  } catch {
    return null;
  }
}

// ---- The plan's Approvals ----

const COUNTS = { once: 1, twice: 2, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
// `2x` is a count right behind the step alone: further on it is a size, as of a picture.
const HOW_OFTEN = /\b(?:(as often as needed)|(once|twice)|(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) times?)\b|^[\s,(]*(\d{1,4}) ?[x×](?=\s*(?:$|[,;.)]))/i;

// How often an approved step may run: once unless its line says otherwise; null for as often as needed.
function timesOf(text) {
  const match = HOW_OFTEN.exec(text);
  if (match === null) return 1;
  if (match[1] !== undefined) return null;
  const said = (match[2] ?? match[3] ?? match[4]).toLowerCase();
  return COUNTS[said] ?? Number(said);
}

const oneLine = text => text.replace(/\s+/g, ' ').trim();

// A code span's words: a span of two backticks keeps a space beside a backtick of its own.
function wordsOf(text, { from, to }) {
  const span = text.slice(from, to);
  const mark = /^`+/.exec(span)[0].length;
  const inner = span.slice(mark, span.length - mark);
  return inner.length > 2 && inner.startsWith(' ') && inner.endsWith(' ') ? inner.slice(1, -1) : inner;
}

// Approved is that word alone, since a condition behind it would be read by nobody; a rejected line may say why.
const ANSWER = /^\s*\**(?:(approved)\**\.?|(rejected)\**(?:\.|\s*[:,;(][^]*)?)\s*$/i;
const DASH = /\s[—–-]+(?=\s)/g;

// The answer a line ends with after its last dash, and the text before it.
function answerOf(text) {
  const at = [...text.matchAll(DASH)].at(-1);
  const answer = at === undefined ? null : ANSWER.exec(text.slice(at.index + at[0].length));
  return answer === null ? { text, answer: null } : { text: text.slice(0, at.index), answer: (answer[1] ?? answer[2]).toLowerCase() };
}

// One line: the command, or the tool with the words its input must hold; how often; the most it may cost or delete, all that is said of it when no `at most` stands there; the answer.
function approvalFrom({ at, n, text: whole }) {
  const { text, answer } = answerOf(whole);
  const spans = codeSpans(text);
  const none = { at, n, command: null, tool: null, words: [], times: 1, limit: oneLine(text), answer };
  if (spans.length === 0) return none;
  const first = wordsOf(text, spans[0]).trim();
  // With a blank or a slash in it, it is no tool's name, whatever word stands before it; the template's `<its full name, …>` holds the place of one.
  const isTool = /^(?:<[^>]*>|[^\s/\\]*)$/.test(first) && /\btool\s*$/i.test(text.slice(Math.max(0, spans[0].from - 20), spans[0].from));
  let last = 0;
  if (isTool) while (last + 1 < spans.length && (last === 0 ? /^,?\s+with\s+$/i : /^\s*(?:,|,?\s*and)\s*$/i).test(text.slice(spans[last].to, spans[last + 1].from))) last += 1;
  const rest = text.slice(spans[last].to);
  const colon = rest.search(/:(?=\s|$)/);
  const most = rest.search(/\bat most\b/i);
  return {
    ...none,
    command: isTool ? null : first,
    tool: isTool ? first : null,
    words: spans.slice(1, last + 1).map(span => wordsOf(text, span)),
    times: timesOf(colon < 0 ? rest : rest.slice(0, colon)),
    limit: oneLine((most < 0 ? rest : rest.slice(most)).replace(/^[\s,:]+|[\s.;]+$/g, '')),
  };
}

const LINE = /^ {0,2}(\d{1,6})\.\s+([^]*)$/;

/** The numbered lines of a plan's `## Approvals`, each with its words on all its rows, `at` counted from 0. */
export function approvalLines(text) {
  const rows = linesOf(text);
  const start = headingAt(rows, 'Approvals');
  const found = [];
  let last = null;
  (section(rows, 'Approvals') ?? []).forEach((row, i) => {
    const match = LINE.exec(row);
    if (match !== null) {
      last = { at: start + 1 + i, n: Number(match[1]), parts: [match[2]] };
      found.push(last);
    } else if (last !== null && /^\s+\S/.test(row)) last.parts.push(row.trim());
    else last = null;
  });
  return found.map(({ parts, ...line }) => ({ ...line, text: parts.join(' ') }));
}

/** What each of them approves or refuses. */
export const approvalsOf = text => approvalLines(text).map(approvalFrom);

const keyOf = one => JSON.stringify([one.command, one.tool, one.words]);
// What counts of a line: the command or tool, how often, the limit and the answer (D7). Its number and other words do not.
const isSame = (a, b) => stepKey(a) === stepKey(b) && a.answer === b.answer;
/** What two lines of the Approvals have alike that count as one: the uses of both go by the first. */
export const stepKey = one => JSON.stringify([one.command, one.tool, one.words, one.times, one.limit]);

// The lines that name a command or a tool.
const stepsOf = text => approvalsOf(text).filter(one => one.command !== null || one.tool !== null);
const isAmong = (one, others) => others.some(other => isSame(one, other));
const isOf = one => other => keyOf(other) === keyOf(one);

// The kept lines after a write of the owner's that made `now` of `old`: one that stands in both stays as it was kept, and one that the write brought has the highest use among those of its command that went with it.
function linesAfter(kept, old, now) {
  const came = now.filter(one => !isAmong(one, old) && !isAmong(one, kept));
  const goes = one => {
    if (isAmong(one, now) || isAmong(one, old)) return !isAmong(one, now);
    // A run had changed its line: it goes with that one, the nearest of its command that is not kept, or as the write brings the command back.
    const its = old.filter(isOf(one));
    const [line] = its.filter(other => !isAmong(other, kept)).sort((a, b) => Math.abs(a.n - one.n) - Math.abs(b.n - one.n));
    return line === undefined ? its.length === 0 && came.some(isOf(one)) : !isAmong(line, now);
  };
  const went = kept.filter(goes);
  const brought = came.map(({ at: _, ...one }) => ({ ...one, used: Math.max(0, ...went.filter(isOf(one)).map(other => other.used)) }));
  return [...kept.filter(one => !went.includes(one)), ...brought].sort((a, b) => a.n - b.n);
}

/**
 * The plan's file with the answers its text gives now, which the mod takes in
 * a session of the owner's own and never in a run's (D7), and the words of its
 * asks as they approved them (plan 2026-12-22-2350-what-lands, D5). The uses
 * made and how the landing went stay. `was`: the text before the write that is
 * heard, null when it is not known. Only what that write changed is the
 * owner's: a line that a run had changed before it keeps the answer they gave,
 * and with no text from before every line does. A file from before the asks
 * were kept takes them as they stand.
 */
export function answersTaken(before, text, { root, piece, path, title }, was = null) {
  const now = stepsOf(text);
  const { landsBy } = parsePlan(text);
  const asks = askWordsOf(text);
  const facts = { ...before, root, piece, path, title };
  if (before === null) return { ...facts, landsBy, asks, approvals: linesAfter([], [], now) };
  if (was === null) return { ...facts, landsBy: before.landsBy, approvals: before.approvals };
  const approvals = linesAfter(before.approvals, stepsOf(was), now);
  return { ...facts, landsBy: parsePlan(was).landsBy === landsBy ? before.landsBy : landsBy, asks: isText(before.asks) && askWordsOf(was) === asks ? before.asks : asks, approvals };
}

/**
 * The same with no file to go by, although a step of the plan's may have run
 * (plan 2026-12-22-2340-where-data-lives, D14): it was cut off, or it is gone
 * from a build that has begun. Nobody knows what was used, so each step counts
 * as used, as often as its line lets it. What this very write approves, `was`
 * being the text before it, cannot have run yet: a new line, or a higher count.
 */
export function answersLost(text, facts, was = null) {
  const taken = answersTaken(null, text, facts);
  const before = was === null ? taken.approvals : stepsOf(was).filter(one => one.answer === 'approved');
  // One that stood there before counts by itself, one that this write made of others by the most of theirs.
  const were = one => (isAmong(one, before) ? [one] : before.filter(other => isOf(one)(other) && !isAmong(other, taken.approvals)));
  const usedUp = one => Math.max(0, ...were(one).map(other => other.times ?? one.times ?? 0));
  return { ...taken, approvals: taken.approvals.map(one => ({ ...one, used: usedUp(one) })) };
}

/** What the owner is told of a file that answersLost made; null where that holds no step back. `isBroken`: one was there, and cut off. */
export function usesLostWords({ title, approvals }, isBroken) {
  if (!approvals.some(one => one.answer === 'approved' && one.used > 0)) return null;
  const why = isBroken ? 'could not be read' : 'is not there, though its build has begun';
  return `the file with your answers to "${withoutControls(title)}" ${why}, so nobody knows which of its approved steps have run. Each counts as used, so an auto run leaves it to you. To allow one again, raise the count on its line, as from once to twice.`;
}

/** The file with one more use of the approval at `index`. */
export const withUse = (record, index) => ({ ...record, approvals: record.approvals.map((one, i) => (i === index ? { ...one, used: one.used + 1 } : one)) });

const LINE_CHANGED = 'its landing line is not as you answered it';

/**
 * Why nothing lands by itself for the owner's answers (D7), null when each
 * stands in the plan's `text` as they gave it: how it lands, the asks they
 * approved, and every line of the Approvals, none changed, added or taken out
 * since. A file from before the asks were kept has none to hold against it.
 */
export function answersChanged(record, text) {
  if (record === null) return 'your answer on how it lands is not kept here';
  if (parsePlan(text).landsBy !== record.landsBy) return LINE_CHANGED;
  if (isText(record.asks) && askWordsOf(text) !== record.asks) return 'its asks are not as you approved them';
  const now = stepsOf(text);
  const differs = (from, others) => from.find(one => !isAmong(one, others));
  const line = differs(now, record.approvals) ?? differs(record.approvals, now);
  return line === undefined ? null : `line ${line.n} of its Approvals is not as you answered it`;
}

const leftIn = one => (one.times === null ? null : Math.max(0, one.times - one.used));

/** The approved lines that stand as they were approved and are not used up, each with the uses `left`, null for no end. */
export function approvalsLeft(record, text) {
  return approvalsOf(text).flatMap(line => {
    const kept = record?.approvals.find(one => isSame(one, line));
    return kept === undefined || line.answer !== 'approved' || leftIn(kept) === 0 ? [] : [{ ...line, left: leftIn(kept) }];
  });
}

// A shell that is given a text to run: its name, the quote that ends its path, and its options, one with a word of its own too.
const SHELL = String.raw`(?<![\w.])(?:(?:ba|z)?sh|pwsh|powershell|cmd)(?:\.exe)?["']?(?: +(?:-[\w-]*|/{1,2}[\w:]+)(?: +\w+)?)+ +`;
// An environment variable's value: what stands in quotes or in `$(…)`, with brackets in it two deep, holds its blanks, and nothing in it can be read in two ways, which would freeze on a long one.
const VALUE = String.raw`(?:"(?:[^"\\]|\\[^])*"|'[^']*'|\\[^]|\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|(?!\$\()[^\s"'\\])*`;
// What may stand before a command that begins there: the text's start, a separator or a shell's own word, then words that only start another.
const BEGINS = new RegExp(String.raw`(?:^|[;&|({\n]|\b(?:then|do|else)\s|${SHELL}["'])\s*(?:(?:timeout(?:\s+[-\d]\S*){1,4}|nohup|env|sudo|time|exec|command|if|elif|while|until|!|[A-Za-z_]\w*=${VALUE})\s+)*$`);
// How far back that is looked for. Where it is not found near by, a value as long as a picture's prompt may stand there: so many commands of a line are looked at again, further back.
const NEAR = 200;
const FAR = 2000;
const FAR_LOOKS = 40;

// Whether `command` stands in a shell line as it is written, among others or with more words: where a command begins, not inside a quoted text or a longer word. `isSo`: whether what follows it lets it count.
function beginsIn(line, command, isSo = () => true) {
  // A line cut short does not begin where it was cut.
  const begins = (at, back) => BEGINS.test(at > back ? `x${line.slice(at - back, at)}` : line.slice(0, at));
  let looks = FAR_LOOKS;
  for (let at = line.indexOf(command); at >= 0; at = line.indexOf(command, at + 1)) {
    if (!/^(?:$|[\s;&|)<>}"'])/.test(line.slice(at + command.length, at + command.length + 1))) continue;
    if ((begins(at, NEAR) || (at > NEAR && looks-- > 0 && begins(at, FAR))) && isSo(line.slice(at + command.length))) return true;
  }
  return false;
}

// What a shell takes for the same words, for `bare`: one space between them, no quotes round a plain word, no `./` before a path. Quotes that keep something from the shell stay, with all that is in them.
const WORDS = /(?<![^\s;&|(])(["'])([\w./:=+ -]+)\1(?![^\s;&|)])|"[^"]*"|'[^']*'|[ \t]+|(?<![^\s;&|(])(?:\.\/)+(?=[\w.*])/g;
// For `rm` its flags too, and no slash behind a path, which means something to other commands; behind a glob too, for a wider call that is counted, or refused beside a rejected line, is better than one that no line speaks of.
const RM = /(?<![^\s;&|(])rm [^;&|\n]*/g;
function bareRm(text) {
  const flags = text.replace(/^rm((?: (?:-[rRf]{1,2}|--recursive|--force))+)(?= )/, (_, said) => {
    const short = said.replace(/--([rf])\w+/g, '-$1');
    return `rm -${/r/i.test(short) ? 'r' : ''}${short.includes('f') ? 'f' : ''}`;
  });
  return flags.replace(/([^\s/:])\/+(?="?(?:\s|$))/g, '$1');
}

// A shell line in the one form that all its spellings share (plan 2026-12-22-2350-what-lands, D9).
function bare(line) {
  const words = line.trim().replace(WORDS, (one, _, plain) => {
    if (plain === undefined) return /^[ \t]/.test(one) ? ' ' : one.startsWith('.') ? '' : one;
    const word = plain.replace(/^(?:\.\/)+(?=[\w.])/, '');
    return word.includes(' ') ? `"${word}"` : word;
  });
  return words.replace(RM, bareRm);
}

// Whether a shell line runs `command`, in whichever spelling. `plain`: the line's one form, made once for all that is asked of it.
const isWithin = (line, plain, command, isSo) => beginsIn(line, command, isSo) || beginsIn(plain, bare(command), isSo);

// Every text of a tool's input, whatever holds it.
const textsIn = value => (typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [String(value)]);
// The fields of that name, wherever they stand in it.
const fieldsIn = (value, name) => (typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, one]) => [...(key === name ? [String(one)] : []), ...fieldsIn(one, name)]) : []);

const FIELD = /^"?([\w.-]+)"?:\s*(.*)$/;
// Whether a tool's input holds a word of its line. One that names a field, `count: 1`, is an amount, and each field of that name has to hold it: 10 is another, and a text that says it is none (plan 2026-12-22-2350-what-lands, D9).
function isHeld(input, word) {
  const [, name, value] = FIELD.exec(word) ?? [];
  const fields = name === undefined ? [] : fieldsIn(input, name);
  return fields.length > 0 ? fields.every(one => one === value) : textsIn(input).some(one => one.includes(word));
}

// Whether a call's tool is the one a line names: by its whole name, or by the short one that a server's tool ends in.
const isTool = (line, tool) => line.tool !== null && (line.tool === tool || String(tool).endsWith(`__${line.tool}`));

const DEFER = "Do not run it in another way: defer the step as dforge:handoff's deferred.md says, and go on.";
const refused = (line, words) => ({ refuse: `dforge: line ${line.n} of the plan's Approvals ${words} ${DEFER}` });

/**
 * What the plan's Approvals say to a call before it starts (D5): the index in
 * `record` of the line whose use it is, why it is refused, or null when no line
 * speaks of it. `text` is the plan as it stands: a line that differs from the
 * record is not approved. `call`: its tool and its input's fields.
 */
export function verdictOf(record, text, { tool, tool_use_id: _, agentId: __, ...input }) {
  const now = approvalsOf(text);
  const kept = record?.approvals ?? [];
  const lines = [...now, ...kept.filter(one => !now.some(line => keyOf(line) === keyOf(one)))].filter(one => one.command !== null || one.tool !== null);
  if (lines.length === 0) return null;
  const command = isText(input.command) ? input.command.trim() : null;
  const plain = command === null ? null : bare(command);
  const isIt = line => (line.command !== null ? bare(line.command) === plain : isTool(line, tool) && line.words.length > 0 && line.words.every(word => isHeld(input, word)));
  const its = lines.filter(isIt);
  if (its.length === 0) return besideLine(lines, line => notApproved(line, now, kept), { command, plain, tool });
  const rejected = [...its, ...kept.filter(isIt)].find(one => one.answer === 'rejected');
  if (rejected !== undefined) return refused(rejected, 'was rejected.');
  const approved = its.flatMap(line => {
    const index = line.answer === 'approved' && now.includes(line) ? kept.findIndex(one => isSame(one, line)) : -1;
    return index < 0 ? [] : [{ line, index }];
  });
  if (approved.length === 0) return refused(its[0], 'is not approved as it stands.');
  const free = approved.find(({ index }) => leftIn(kept[index]) !== 0);
  if (free !== undefined) return { use: free.index };
  return refused(approved[0].line, `is used up, ${kept[approved[0].index].used} of ${approved[0].line.times}: a use that was cut off counts too, so look at what it did and never repeat it.`);
}

// Where a text goes that only names a command: in the shell it looks the same as one that runs it (plan 2026-12-22-2350-what-lands, D13).
const TEXT_GOES = 'A text that only names it goes into a file with the Write tool, a commit message with `git commit -F <file>`.';

// Why a line's step is refused run alone too, in the plan's words or by the answer on record; null for an approved one.
function notApproved(line, now, kept) {
  if ([line, ...kept.filter(one => keyOf(one) === keyOf(line))].some(one => one.answer === 'rejected')) return 'was rejected';
  return line.answer === 'approved' && now.includes(line) && isAmong(line, kept) ? null : 'is not approved as it stands';
}

// Claude Code's own tools that a build is done with, whatever a line says of one call of them.
const BUILDS = new Set(['Bash', 'PowerShell', 'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep', 'Agent', 'Task', 'Skill', 'WebFetch', 'WebSearch']);

// A call that is no line's own: one that holds a line's command, or calls its tool with other words, is refused. `whyNot`: how an approved line is run is said of no other.
function besideLine(lines, whyNot, { command, plain, tool }) {
  const held = command === null ? undefined : lines.find(line => line.command !== null && isWithin(command, plain, line.command));
  if (held !== undefined) return refused(held, `${whyNot(held) ?? 'is run alone, exactly as it stands'}: \`${held.command}\`. ${TEXT_GOES}`);
  // A tool that sends or starts something, a server's or one of Claude Code's own, does another step with other words. One of the build's does that whole build too: a line holds its other calls only where it names the whole tool and is not approved.
  const named = lines.filter(line => isTool(line, tool) && (!BUILDS.has(tool) || (line.words.length === 0 && whyNot(line) !== null)));
  if (named.length === 0) return null;
  const own = named.find(line => whyNot(line) === null);
  if (own === undefined) return refused(named[0], `${whyNot(named[0])}, and no other approves this call.`);
  return refused(own, own.words.length === 0 ? 'names no words that the input must hold, so it approves no call of this tool.' : `differs from this call: its input must hold ${own.words.map(word => `\`${word}\``).join(' and ')}.`);
}

const SENDS = ['git push', 'gh pr create', 'gh pr merge', 'gh release create', 'npm publish'];
// A text whose quotes stand where a word begins and where one ends: an apostrophe, or a quote inside a here-document, would hide the command behind it.
const TEXT = /(?<=^|[\s=(,])(?:"(?!@)(?:[^"\\]|\\[^])*"|'(?!@)[^']*')(?=$|[\s)}\],;|&>])/g;
const IS_GIVEN = new RegExp(`${SHELL}$`);
// Such a text names commands and runs none, so its last word alone stays, which may be a shell's own; but what a shell is given to run, or what holds a `$(`, stays whole.
const withoutTexts = line => line.replace(TEXT, (text, at) => (text.includes('$(') || IS_GIVEN.test(line.slice(Math.max(0, at - NEAR), at)) ? text : text.replace(/^(.)[^]*\s/, '$1')));
// What follows such a command, up to the next one, when it is only tried or asked about: by one of these `flags`.
const tried = flags => new RegExp(String.raw`^(?:"[^"]*"|'[^']*'|[^"';&|\n])*?\s(?:${flags})(?![\w=-])`);
const IS_TRIED = tried('--dry-run|--help');
const IS_PUSH_TRIED = tried('--dry-run|--help|-n');
const BEHIND = 2000;

/**
 * Why a run's shell line does not start, though no line of the Approvals speaks
 * of it (plan 2026-12-22-2350-what-lands, D9): it pushes, merges, releases or
 * publishes, and nothing calls that back. Null for every other. It stops the
 * habit, not the will: `git -C <folder> push` goes, which a repository that a
 * test has made needs.
 */
export function sendWhy(line) {
  const said = isText(line) ? withoutTexts(line) : '';
  const plain = bare(said);
  const isSent = SENDS.some(one => isWithin(said, plain, one, rest => !(one === 'git push' ? IS_PUSH_TRIED : IS_TRIED).test(rest.slice(0, BEHIND))));
  return isSent ? `dforge: no session of a run pushes, merges, releases or publishes without a line of the plan's Approvals that names the command, exactly as it stands. After the report the cockpit lands the branch. Go on without it; only a step of the plan that needs it is deferred, as dforge:handoff's deferred.md says. ${TEXT_GOES}` : null;
}

// ---- What the end of a report does ----

const askList = numbers => `ask${numbers.length === 1 ? '' : 's'} ${inWords(numbers)}`;
const isDone = (row, report) => row.result === 'done and checked' && !report.unread.includes(row.label);
/** The asks that a report leaves open: those not done, a row with no number and an acceptance line by its label, and those that it has no row for. */
export const asksLeft = (plan, report, isMet = isDone) => ({
  open: [...new Set(report.rows.filter(row => !isMet(row, report)).map(row => (row.isLine || row.n === null ? `"${row.label}"` : row.n)))],
  missing: asksWithoutRow(plan.askNumbers, report),
});
/** The same in words, empty for none. */
export const asksLeftWords = ({ open = [], missing = [] }) =>
  [open.length === 0 ? '' : `${askList(open)} ${open.length === 1 ? 'is' : 'are'} not done`, missing.length === 0 ? '' : `no row for ${askList(missing)}`].filter(Boolean).join(', ');
const isOwnCheck = one => one.kind === 'your check';
// The kind is the run's own word until a judge has confirmed it (plan 2026-12-22-2350-what-lands, D1a).
const unjudged = item => `no judge has confirmed item ${item.n} as your check`;

// Why the asks keep the branch, null when they do not. `isLanding`: a row that only waits for the owner's own check does not hold it (decision 1).
function askWhy(plan, report, items, isLanding) {
  // Of two items with one number each counts: else the owner's check would answer for the approval beside it.
  const standing = n => items.filter(one => one.n === n && one.dropped === null);
  const isTheirs = n => standing(n).length > 0 && standing(n).every(isOwnCheck);
  const waitsForThem = row => isLanding && row.result === 'not verified' && !report.unread.includes(row.label) && row.items !== undefined && row.items.every(isTheirs);
  const { open, missing } = asksLeft(plan, report, row => isDone(row, report) || waitsForThem(row));
  if (open.length > 0) return asksLeftWords({ open });
  if (isLanding && plan.askNumbers.length === 0) return "the plan's asks cannot be read";
  if (missing.length > 0) return asksLeftWords({ missing });
  const left = report.rows.filter(row => row.result === 'not verified').flatMap(row => row.items.flatMap(standing)).find(one => one.judged === null);
  return left === undefined ? null : unjudged(left);
}

// What the build itself says against a clean report (plan 2026-12-22-2350-what-lands, D1): a phase that nobody built, or left out for no item that is on the list; an open item that an ask or a phase waits for, or that does not say.
function buildWhy(plan, items) {
  const isLeftOut = phase => phase.deferred !== undefined && phase.deferred.length > 0 && phase.deferred.every(n => items.some(one => one.n === n));
  const left = (plan.phases ?? []).filter(phase => !phase.done && !isLeftOut(phase)).map(phase => phase.n);
  if (left.length > 0) return `${phaseWords(left)} ${left.length === 1 ? 'is' : 'are'} not built`;
  const isWaitedFor = one => one.affects === null || one.affects.phases.length + one.affects.asks.length > 0;
  const open = items.find(one => one.dropped === null && one.kind !== 'later' && isWaitedFor(one) && !(isOwnCheck(one) && one.judged !== null));
  return open === undefined ? null : isOwnCheck(open) ? unjudged(open) : `item ${open.n} is open`;
}

/** How much of a line is said again. */
const SAID = 80;
export const cutTo = (text, most) => (text.length > most ? `${text.slice(0, most)}…` : text);
const quoted = name => `the gate "${name}"`;

/** Why the gates keep the plan open, null when they do not: a failed one, one of the plan's with no row or no result, one left to CI that the plan runs here. */
export function gateWhy(plan, report) {
  if (!hasGates(report)) return 'no gate read';
  const { rows, missing } = gatesHeld(plan, report);
  const failed = rows.find(row => row.result === 'fail');
  if (failed !== undefined) return failed.said === '' ? `no result for ${quoted(failed.name)}` : `${quoted(failed.name)} failed`;
  if (missing.length > 0) return `no row for ${quoted(missing[0].name)}`;
  const left = rows.find(row => row.result === 'ci' && row.gate?.isCi !== true);
  return left === undefined ? null : `${quoted(left.name)} was left to CI, and the plan does not leave it there`;
}

// What a gate says in place of a pass, in its own words where they are one of the forms the report has for it.
function doubtOf({ name, result, said, isUnread }) {
  if (isUnread !== true) return `${quoted(name)}: ${cutTo(said, SAID)}`;
  return result === 'pass' ? `the result of ${quoted(name)} says more than "pass"` : `the result of ${quoted(name)} cannot be read: "${cutTo(said, SAID)}"`;
}

// Why the review keeps the branch (plan 2026-12-22-2350-what-lands, D1, D2), null when it does not: nobody but its builder has read it, or a confirmed finding that had to be fixed is left.
function reviewWhy({ review }) {
  // A report that the pane had read before an update has none.
  const { read = null, open = null } = review ?? {};
  if (read === null) return 'no review on record';
  if (open === null) return 'its report does not say what the review left open';
  return open === '' ? null : `a confirmed finding is not fixed: ${cutTo(open, SAID)}`;
}

/** The plan's gates that a run of CI for another commit than the report's `head` answers: it proves only its own. */
export const ranElsewhere = (plan, report) => (report.head === null ? [] : gatesHeld(plan, report).rows.filter(row => row.gate !== null && row.commit !== undefined && !isSameCommit(row.commit, report.head)));

/** What neither passed nor failed, or cannot be read of the gates on either side: nothing lands by itself with it, and the owner who has looked may still press. A pass with more behind it holds only a landing. */
export function gateDoubt(plan, report, isLanding) {
  const [unread] = isLanding ? (plan.gatesUnread ?? []) : [];
  if (unread !== undefined) return `a line of the plan's Gates names no gate: "${cutTo(unread, SAID)}"`;
  const loose = (report.gateRows ?? []).find(row => row.result === 'doubt' || (isLanding && row.result === 'pass' && row.said !== undefined));
  if (loose !== undefined) return doubtOf(loose);
  const [elsewhere] = isLanding ? ranElsewhere(plan, report) : [];
  return elsewhere === undefined ? null : `${quoted(elsewhere.name)} passed on ${elsewhere.commit}, and the report is for ${report.head}`;
}

/**
 * What the end of a report does with the plan's branch (D8, D10): 'land' as its
 * line says, `isOnCi` while a gate still runs there; 'closed' when it is clean
 * and nothing lands; 'kept' when an ask or a phase is not done, an item is
 * open, nobody else has read the change, a confirmed finding is left, or a gate
 * has no verdict or cannot be read; 'open' when a gate failed or is missing.
 * `why` says what kept it. Null for no report, or one that cannot be read: it
 * ends nothing.
 */
export function outcomeOf(plan, report, items) {
  if (report === null || 'error' in report) return null;
  const by = plan.landsBy;
  const isLanding = by === 'merge' || by === 'pull request';
  const end = (kind, why = null, isOnCi = false) => ({ kind, by, isOnCi, why });
  const gate = gateWhy(plan, report);
  if (gate !== null) return end('open', gate);
  const ask = askWhy(plan, report, items, isLanding);
  if (ask !== null) return end('kept', ask);
  const build = buildWhy(plan, items);
  if (build !== null) return end('kept', build);
  const review = isLanding ? reviewWhy(report) : null;
  if (review !== null) return end('kept', review);
  const doubt = gateDoubt(plan, report, isLanding);
  if (doubt !== null) return end('kept', doubt);
  const onCi = report.gateRows.find(row => row.result === 'ci');
  if (onCi === undefined) return end(isLanding ? 'land' : 'closed');
  if (by === 'pull request') return end('land', null, true);
  return end(isLanding ? 'kept' : 'open', `${quoted(onCi.name)} is still on CI`);
}

/** Whether a report written for the commit `head` covers the branch's last one, `tip`: the same, or every file changed since is in the plan's `folder`. `files` null when git could not say. */
export function coversTip(head, tip, files, folder) {
  if (head === null || !isText(tip)) return false;
  return tip.startsWith(head) || (files !== null && files.every(file => file.startsWith(`${folder}/`)));
}

// The default branch of the main checkout, `copy` as the engine reads it; null where it is not known. With no remote nothing names one: that which the plan's branch was made from is it, as landing.md says, but for another plan's, whose work would land along; else the one that is out, `on`.
const isPlans = branch => isText(branch) && branch.startsWith('dforge/');
const defaultOf = (plan, copy, on) => copy?.defaultBranch || (copy === null || copy.remote || isPlans(plan.from?.branch) ? null : (plan.from?.branch ?? on));

/** Whether a plan is built on a branch of the owner's, of which nothing lands: one with no branch yet is, where such a one is out, and else gets its own (dforge:using-dforge's work-folder.md, "Start a build"). */
export function isOnOwners(plan, copy, on) {
  const built = plan.from === null ? (plan.branch ?? on) : null;
  return built !== null && built !== defaultOf(plan, copy, on) && !isPlans(built);
}

export const NO_REMOTE = 'there is no remote to push its branch to';

/** Why a plan's branch does not land by itself for what it was made from, or will be; null for nothing (plan 2026-12-22-2350-what-lands, D11a). */
export function baseWhy(plan, copy, on) {
  const wanted = defaultOf(plan, copy, on);
  if (copy !== null && !wanted && isPlans(plan.from?.branch)) return `its branch was made from ${withoutControls(plan.from.branch)}, the branch of another plan`;
  if (!wanted) return 'the default branch is not known here';
  if (plan.landsBy === 'pull request' && !copy.remote) return NO_REMOTE;
  if (plan.from !== null) return plan.from.branch === wanted ? null : `its branch was made from ${withoutControls(plan.from.branch)}, not from ${withoutControls(wanted)}`;
  if (isOnOwners(plan, copy, on)) return `it is built on ${withoutControls(plan.branch ?? on)}, a branch of yours`;
  return plan.branch === null || plan.branch === wanted ? null : 'its plan has no "From" line';
}

/** What a pull request would take along of the default branch `into`, by its `commits` that the remote lacks, each its number and its subject; null for none. `commits` null: git could not say. */
export function alongWords(into, commits) {
  const branch = withoutControls(into);
  if (commits === null) return `git does not know ${branch} of the remote here, so what else would be pushed with it cannot be told`;
  if (commits.length === 0) return null;
  const named = commits.slice(0, 3).map(one => withoutControls(cutTo(one, SAID))).join(', ');
  return `${commits.length} ${commits.length === 1 ? 'commit' : 'commits'} of ${branch} that the remote does not have would be pushed with it: ${named}${commits.length > 3 ? `, and ${commits.length - 3} more` : ''}`;
}

/** Why a plan's own lines never land its branch by themselves, whatever its report says; null when they do. */
export function neverLands(plan) {
  if (plan.landsBy === null) return 'its plan has no "Lands by" line';
  const onCi = plan.landsBy === 'merge' ? plan.gates.find(gate => gate.isCi) : undefined;
  return onCi === undefined ? null : `${quoted(onCi.name)} runs on CI, and a merge waits for none`;
}

const EVIDENCE = ['Asked items', 'Gates', 'UI'];
/** Whether the report's evidence, its rows on the asks, the gates and the screens, names the file or folder at `path` by its whole path (plan 2026-12-22-2350-what-lands, D6). What it only noticed is no evidence. */
export function isEvidence(report, path) {
  const rows = linesOf(report);
  const plain = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = new RegExp(`(?<![\\w/.-])(?:\\./)?${plain}${path.endsWith('/') ? '' : '(?![\\w/-]|\\.\\w)'}`);
  return EVIDENCE.some(heading => (section(rows, heading) ?? []).some(row => named.test(row)));
}

// Git's options ahead of its command: `-C <folder>` and `-c <name>=<value>` take a word of their own. A text or a comment that names a step counts too: a call held wrongly costs one try, one let go wrongly is a merge that the owner stopped.
const STEP = /\bgit(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--[\w-]+(?:=\S+)?)*\s+(?:push|pull|merge(?![^;&|\n]*--abort))(?![\w-])|\bgh\s+pr\s+(?:create|merge)\b/;
/** Whether a shell line takes a step that lands a branch: a merge, a push, a pull or a pull request. */
export const isLandingStep = line => isText(line) && STEP.test(line);

// The four last lines of a landing's message (dforge:verifying's landing.md §4).
const ENDS = { landed: 'landed', 'pull request': 'pull request', 'brought up to date': 'moved', 'not landed': 'not landed' };
/** How much of why it did not land is kept: a row says a few words. */
const WHY = 200;
const END = /^(landed|pull request|brought up to date|not landed):\s*(\S.*)$/i;

/** How the message that ends a landing's turn says that it ended (D12), by its last line; null for one that says none of the four. What it says of a merge or a pull request counts only with the plan's own line. */
export function endOfLanding(answer) {
  const last = String(answer ?? '').trimEnd().split(/\r?\n/).at(-1);
  const found = END.exec(last.replace(/^\s*[-*]\s+/, '').replace(/[`*]/g, '').trim());
  return found === null ? null : { said: ENDS[found[1].toLowerCase()], what: withoutControls(found[2]).trim().replace(/\.$/, '').slice(0, WHY) };
}

/** How many files a note names. */
const FILES = 20;

/**
 * What a closing session is told beside where it stands (plan
 * 2026-12-22-2350-what-lands, D7), empty for nothing: the rules it lands by,
 * under `skills`, for a session that was cleared for one line has read none;
 * what speaks against the landing and the owner has not read on the card,
 * `doubts`; that the default branch, `into`, `hasMoved`; the `others` that lie
 * uncommitted where the plan was built. `isLate`: the look took too long, so the
 * session looks itself. The landing after a run has asked all but the last
 * itself, and its prompt names its own rules.
 */
export function closeLookWords({ landing, skills, branch = null, into = null, doubts = [], hasMoved = false, others = [], isPart = false, isAfterRun = false, isLate = false }) {
  const loose = others.length === 0 ? [] : [`Not committed where it was built, and so not in the branch: ${others.slice(0, FILES).join(', ')}${others.length > FILES ? `, and ${others.length - FILES} more` : ''}. Name that in your message and leave it as it is; it holds nothing up.`];
  const isIn = branch === null || into === null ? '' : `\`git merge-base --is-ancestor ${branch} ${into}\` or `;
  const bringUp = `first bring the branch up to date as §2 of \`${skills}/verifying/landing.md\` says, its gates too; once they pass land it in this same turn, else land nothing and say why.`;
  const rows = isAfterRun
    ? loose
    : [
        `Read \`${skills}/planning/worktree.md\`, "Close it", first, and look before each step: a Close that broke off may have done a part.`,
        ...(landing === 'pr' ? [`Its pull request is the step of that name in §3 of \`${skills}/verifying/landing.md\`: push, open it, write its line into the plan.`] : []),
        ...(landing === 'pr-merged' ? [`Write its Landed line only when, after the pull, ${isIn}\`gh pr view${branch === null ? '' : ` ${branch}`}\` says that it is merged; else write nothing and say so.`] : []),
        ...(isLate && landing !== 'pr-merged' ? [`The cockpit could not look at the branch in time: look yourself. When code was committed after the commits that the report's Head and Reviewed lines name, say so and ask the owner before you land anything. When the default branch has commits that the branch lacks, ${bringUp}`] : []),
        ...(doubts.length === 0 ? [] : [`The cockpit sees what the owner may not know: ${doubts.join('; ')}. Say so and ask them before you land anything.`]),
        ...(hasMoved ? [`${into} has commits that the branch lacks: ${bringUp}`] : []),
        ...loose,
        ...(isPart ? [`It is a part of a design: when it is the last one to land, take "The last part to land" of \`${skills}/planning/parts.md\` too.`] : []),
      ];
  return withoutControls(rows.join(' '));
}

// ---- Where a landing stands (D11) ----

// What the landing itself leaves, told as long as the report lets the branch land.
const OF_LANDING = ['landing', 'asked', 'moved', 'waiting', 'not landed'];
export const isLandingOn = view => view !== null && ['landing', 'asked', 'moved', 'waiting'].includes(view.state);
/** Why a landing ended at the owner's stop, and whether a plan's file says so: a stop said in another session stands there (plan 2026-12-22-2350-what-lands, D8). */
export const YOU_STOPPED = 'you stopped it';
export const isStopped = record => record?.landing?.state === 'not landed' && record.landing.why === YOU_STOPPED;

// The page that opens a request, whose link the push prints, is none that is open: GitHub's and GitLab's `/new`, Gitea's compare, Azure's form.
const TO_OPEN = /\/(?:pulls?|merge_requests|pull-requests)\/new(?![\w-])|\/compare\/\S*\.\.\.|pullrequestcreate/i;
/** Whether a plan's Pull request line says that one is open: it has the link of one. Else the branch is pushed, and its owner opens it. */
export const isOpened = line => isText(line) && /https?:\/\/\S/i.test(line) && !TO_OPEN.test(line);

/**
 * What Plans tells of a plan's landing, from the plan and its report as they
 * lie on the disk; null for nothing. `before` is what was told last: it stands
 * for a copy without a report that can be read, which may be an older one, and
 * what a landing left stands while the branch may land. `answered`: how it lands
 * by its owner's word, where that is kept.
 */
export function landingNow(plan, report, items, before = null, answered = plan.landsBy) {
  if (plan.landed !== null) return { state: 'landed', by: plan.pullRequest === null ? 'merge' : 'pull request', into: plan.from?.branch ?? 'the default branch' };
  if (plan.closed !== null) return null;
  if (plan.pullRequest !== null) return { state: 'pull request', ...(isOpened(plan.pullRequest) ? {} : { isUnopened: true }) };
  const outcome = outcomeOf(plan, report, items);
  if (outcome === null) return before;
  // A plan with no landing line, and one built on a branch of the owner's, have nothing to land.
  if (plan.from === null || plan.landsBy === null) return null;
  if (outcome.kind === 'open' || outcome.kind === 'kept') return { state: outcome.kind, why: outcome.why };
  // A line that a run has changed to keep is no keep of the owner's.
  if (outcome.kind === 'closed' && answered !== plan.landsBy) return { state: 'not landed', why: LINE_CHANGED };
  if (outcome.kind === 'closed') return plan.worktree === null ? { state: 'left' } : null;
  return before !== null && OF_LANDING.includes(before.state) ? before : null;
}

/** What the plan offers: 'land' for Merge and Pull request, 'pull request' for It is merged, null while it lands by itself, for a gate that is not passed, and when there is nothing to land. `view` is landingNow's. */
export function landingOffer(plan, report, view, items) {
  if (view?.state === 'pull request') return 'pull request';
  if (plan.landed !== null || plan.closed !== null || isLandingOn(view)) return null;
  if (view !== null) return view.state === 'kept' || view.state === 'not landed' ? 'land' : null;
  return isToLand(plan) && outcomeOf(plan, report, items)?.kind === 'land' ? 'land' : null;
}

const viewOf = ({ at: _, isDismissed: __, ...view }) => view;
const isSameView = (a, b) => a === b || (a !== null && b !== null && a.state === b.state && a.isUnopened === b.isUnopened && FIELDS[a.state].every(name => a[name] === b[name]));

const LOST = { state: 'not landed', why: 'its session ended in the middle of it' };
// One under way is stamped each minute by the session that carries it out: with no stamp for a claim's ten minutes that session has died.
const isLost = (landing, now) => isLandingOn(landing) && now - landing.at > MERGE_STALE_MS;

/** What a plan's file tells of its landing at `now`, null for nothing. */
export const toldIn = (record, now) => (record?.landing ? (isLost(record.landing, now) ? LOST : viewOf(record.landing)) : null);

/** The file with what is told now of its landing, a Dismiss standing until that changes; the same one when it is told already. */
export function withLanding(record, view, now) {
  if (isSameView(record.landing ? viewOf(record.landing) : null, view)) return record;
  return { ...record, landing: view === null ? null : { ...view, at: now } };
}

/** The file with `view`, which the landing's own session tells, and the time it is known to work at. */
export const stamped = (record, view, now) => ({ ...record, landing: { ...view, at: now } });

/**
 * The prompt that goes on with a plan whose branch was not landed, `path` the
 * plan's: for what a session can mend, which its report says or `isMendable`.
 * Null for the rest, which the owner's press lands (plan
 * 2026-12-22-2350-what-lands, D10).
 */
export function goOnPrompt(view, path) {
  const isForSession = view !== null && (view.state === 'kept' || view.state === 'open' || (view.state === 'not landed' && view.isMendable === true));
  return isForSession ? `Continue ${path}: ${withoutControls(view.why)}` : null;
}

/** What the owner is told of a landing that ended, or of a branch that a run's report keeps; `path` its plan's, for the prompt that goes on. */
export function landingWords(title, view, path) {
  const name = `"${withoutControls(title)}"`;
  if (view.state === 'landed') return view.by === 'merge' ? `${name} is merged into ${withoutControls(view.into)} on this machine; nothing is pushed.` : `${name}: its pull request is merged into ${withoutControls(view.into)}.`;
  if (view.isUnopened) return `${name}: its branch is pushed, and its pull request is yours to open. Press "It is merged" in the cockpit once it is.`;
  if (view.state === 'pull request') return `${name}: its pull request is open and its checks run now; /steward, typed in a session on its branch, watches them. Press "It is merged" in the cockpit once it is.`;
  const prompt = goOnPrompt(view, path);
  // The prompt ends with the reason: it is told once.
  if (prompt !== null) return `${name} is not landed, its branch is kept. To go on, say: ${prompt}`;
  return `${name} is not landed: ${withoutControls(view.why)}. Its branch is kept. To land it press Merge or Pull request in the cockpit.`;
}

/** The file with the plan as it is seen now: its title, where it is built, which a landed one says no more, and its landing. Never the owner's answers: answersTaken has those. The same file when nothing changed. */
export function seenNow(record, plan, report, items, now) {
  const next = withLanding(record, landingNow(plan, report, items, toldIn(record, now), record.landsBy), now);
  const place = { title: plan.title, branch: plan.branch ?? record.branch ?? null, worktree: plan.worktree };
  return Object.keys(place).every(name => next[name] === place[name]) ? next : { ...next, ...place };
}

const DAY_MS = 86_400_000;
/** Whether a file has done its work: its plan landed, or kept its branch by its own line, and that was told for a day or dismissed. */
export const isSpent = (record, now) => ['landed', 'left'].includes(record.landing?.state) && (record.landing.isDismissed === true || now - record.landing.at >= DAY_MS);

/** The rows of the other plans of the main checkout at `root`: every landing there is to tell of but those dismissed and that of the plan on show, `shown`. */
export function otherLandings(records, { root, shown, now }) {
  const isHere = one => folderKey(one.root) === folderKey(root) && one.piece !== shown;
  return records.filter(one => isHere(one) && one.landing && one.landing.isDismissed !== true && !isSpent(one, now)).map(one => ({ piece: one.piece, title: one.title, landing: toldIn(one, now) }));
}
