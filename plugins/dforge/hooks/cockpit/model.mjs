// What the cockpit reads from a dforge plan, its handoff note and its
// verification report. Pure: no engine, no files; the mod hands it text.

/** Where dforge keeps each piece of work in a folder of its own, under the repository root: fixed by the plugin. */
export const WORK_FOLDER = 'docs/dforge/work';
/** Where dforge 6.7 and before kept every plan, its files beside it: read until the last of them is closed. */
export const PLANS_FOLDER = 'docs/dforge/plans';

// A byte-order mark, which some Windows editors write, is not part of the first line.
const lines = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
// An item starts its line with -, * or 1.; an indented one belongs to the item above it.
const item = line => /^(?:[-*]|\d+\.)\s+([^]*)$/.exec(line)?.[1];
// A field nobody has filled yet: empty, a dash, or the template's hint, which a model may write without its <>.
const isPlaceholder = value => /^[-–—]?$/.test(value) || /^<[^>]*>$/.test(value) || /^filled (after|at|when)\b/i.test(value);

// A pattern that starts anew at every character of a long run takes the square
// of its length, and a plan is any text: these readers pass over a line once.
function withoutEnd(text, char) {
  let end = text.length;
  while (text[end - 1] === char) end -= 1;
  return end;
}
const withoutSlashes = path => path.slice(0, withoutEnd(path, '/'));

// A fence's opening: backticks or tildes, three at least; backticks have none in what follows them.
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;

// The lines with those of fenced blocks emptied, each in its place: an example is no heading, field or
// phase. A fence that nothing closes is none: the rest of the file would be lost to it.
function unfenced(rows) {
  // Copied only when a block closes: most files have none, and a long one is copied once.
  let out = rows;
  // The shortest fence of each kind known to stay open: no longer one after it closes either.
  const open = { '`': Infinity, '~': Infinity };
  // A fence of a kind opens only where three of its marks stand together, and only while a fence of three may still open.
  const mayOpen = row => (open['`'] > 3 && row.includes('```')) || (open['~'] > 3 && row.includes('~~~'));
  for (let at = 0; at < rows.length; at += 1) {
    const mark = mayOpen(rows[at]) ? FENCE.exec(rows[at])?.[1] : undefined;
    if (mark === undefined || mark.length >= open[mark[0]]) continue;
    const isEnd = line => {
      const text = line.trim();
      return text.length >= mark.length && text.startsWith(mark) && withoutEnd(text, mark[0]) === 0;
    };
    let end = at + 1;
    while (end < rows.length && !isEnd(rows[end])) end += 1;
    if (end === rows.length) open[mark[0]] = mark.length;
    else {
      if (out === rows) out = [...rows];
      out.fill('', at, end + 1);
      at = end;
    }
  }
  return out;
}

/** A file's lines as its fields, headings and phases are read from them. */
export const linesOf = text => unfenced(lines(text));

// A field's line, its label written in any of the ways a hand writes it: `**Asked:**`, `**Asked**`, `**Asked**:`, and after a `- `. Asked may say more in brackets: a session noted there what the owner changed.
const FIELDS = new Map(['Asked', 'Design', 'Panel', 'Approved', 'Closed', 'Landed', 'Branch', 'From', 'Worktree', 'Lands by', 'Pull request', 'Takes', 'Run', 'Where', 'Plan', 'Status', 'Reviewed', 'Confirmed and not fixed', 'Not confirmed by the review'].map(name => [name, new RegExp(`^(?:[-*]\\s+)?\\*\\*${name}${name === 'Asked' ? '(?: \\([^)*]{1,200}\\))?' : ''}(?::\\*\\*|\\*\\*:|\\*\\*(?=\\s|$))`, 'i')]));
const FIELD_PATTERNS = [...FIELDS.values()];
// Every label begins its line with - or *: any other line is read no further.
const mayBeField = line => line[0] === '-' || line[0] === '*';
const isField = line => mayBeField(line) && FIELD_PATTERNS.some(pattern => pattern.test(line));

/** Where a field stands in these lines and what its line says after the label; null when it is missing. */
export function fieldAt(rows, name) {
  const pattern = FIELDS.get(name);
  for (let at = 0; at < rows.length; at += 1) {
    if (mayBeField(rows[at]) && pattern.test(rows[at])) return { at, value: rows[at].replace(pattern, '').trim() };
  }
  return null;
}

const field = (rows, name) => fieldAt(rows, name)?.value ?? null;

/** Every field of these lines by its name, as fieldAt finds each, in one pass over them. */
export function fieldsAt(rows) {
  const found = new Map();
  for (let at = 0; at < rows.length && found.size < FIELDS.size; at += 1) {
    if (!mayBeField(rows[at])) continue;
    for (const [name, pattern] of FIELDS) {
      if (!found.has(name) && pattern.test(rows[at])) found.set(name, { at, value: rows[at].replace(pattern, '').trim() });
    }
  }
  return found;
}

/** The lines under a `## heading`, up to the next `## `; null when it is missing. */
export function section(rows, heading) {
  const at = headingAt(rows, heading);
  if (at < 0) return null;
  const end = rows.findIndex((line, index) => index > at && line.startsWith('## '));
  return rows.slice(at + 1, end < 0 ? rows.length : end);
}

/** The line of a `## heading`; -1 when it is missing. */
export function headingAt(rows, heading) {
  const wanted = `## ${heading}`;
  // A line without the heading's words is not trimmed: a long file has many.
  return rows.findIndex(line => line.includes(wanted) && line.trim() === wanted);
}

// A plan's fields stand above its first section; the same words further down are its text.
function topOf(rows) {
  const body = rows.findIndex(line => line.startsWith('## '));
  return body < 0 ? rows : rows.slice(0, body);
}

// What tells a plan or a report apart is in its first lines: only this much of a file is split.
const HEAD = 4000;

/**
 * Whether a file is a dforge plan: Markdown, not a note, report or mockup, with
 * its asks near its top. `isOwn`: a `plan.md` in a folder of its own, where an
 * Approved line alone is enough.
 */
export function isPlan(name, head, isOwn = false) {
  if (!name.endsWith('.md') || /\.(handoff|verify|mockups)\.md$/.test(name)) return false;
  const rows = linesOf(head.slice(0, HEAD)).slice(0, 20);
  return fieldAt(rows, 'Asked') !== null || headingAt(rows, 'Asked') >= 0 || (isOwn && fieldAt(topOf(rows), 'Approved') !== null);
}

// The lines that may hold the asks under a label: to a heading or another field, and once a number was read, to an empty line that neither an ask nor an indented line follows.
function underLabel(rows, { at, value }) {
  const out = [value];
  let isStarted = /^\d+\.\s/.test(value) || /\s1\.\s/.test(value);
  const under = rows.slice(at + 1);
  // Whether the list is past its last empty line, by the next line that says something, read from the end.
  let goesOn = false;
  const isGoing = under.map(() => false);
  for (let i = under.length - 1; i >= 0; i -= 1) {
    if (under[i].trim() !== '') goesOn = ASK.test(under[i]) || /^\s/.test(under[i]);
    isGoing[i] = goesOn;
  }
  for (const [i, line] of under.entries()) {
    if (line.startsWith('**') || line[0] === '#' || isField(line) || (isStarted && line.trim() === '' && !isGoing[i])) break;
    isStarted ||= ASK.test(line);
    out.push(line);
  }
  return out;
}

// An ask at the start of its line; a list under one is indented.
const ASK = /^ {0,2}(\d{1,6})\.(?=\s)/;

// The numbers of a list of asks. One that begins its line may leave a gap and begin above 1, when `isLoose`;
// one inside a line counts only as the next of them, which keeps "Node 22." from reading as a 22nd ask.
function numbersIn(rows, isLoose) {
  const found = [];
  let last = 0;
  for (const row of rows) {
    // A line with no full stop holds no number of an ask.
    if (!row.includes('.')) continue;
    const first = isLoose ? Number(ASK.exec(row)?.[1] ?? 0) : 0;
    // A number that begins an indented line is a step of the ask above it.
    const isStep = isLoose && first === 0 && /^\s+\d+\.\s/.test(row);
    let from = 0;
    for (const match of ` ${row}`.matchAll(/\s(\d{1,6})\.(?=\s|$)/g)) {
      const n = Number(match[1]);
      const isNext = match[1] === String(last + 1) || (n === first && n > last);
      if (match.index < from || !isNext || (isStep && row.slice(0, match.index).trim() === '')) continue;
      found.push(n);
      last = n;
      // The space after the number is its own: the next number has another before it.
      from = match.index + match[0].length + 1;
    }
  }
  return found;
}

// The lines of a `## Asked` without its notes: a paragraph that begins with no ask is one, and the "2." of its "these are part 2." is none.
function withoutNotes(rows) {
  let isNote = false;
  return rows.filter((row, at) => {
    if (row.trim() === '') isNote = false;
    else if ((rows[at - 1] ?? '').trim() === '') isNote = !ASK.test(row) && !/^\s/.test(row);
    return !isNote;
  });
}

/** The numbers of a file's asks: from its Asked line and the list under it, or from its `## Asked`. */
export function askNumbersOf(rows, top = topOf(rows)) {
  // With as many numbers either way, a list under a heading has those that begin its lines.
  const read = (text, isList = false) => {
    const [strict, loose] = [numbersIn(text, false), numbersIn(text, true)];
    return loose.length > strict.length || (isList && loose.length === strict.length) ? loose : strict;
  };
  const atTop = fieldAt(top, 'Asked');
  const own = atTop === null ? [] : read(underLabel(rows, atTop));
  if (own.length > 0) return own;
  const body = section(rows, 'Asked') ?? [];
  const list = read(withoutNotes(body), true);
  const listed = list.length > 0 ? list : read(body);
  const label = atTop === null && listed.length === 0 ? fieldAt(rows, 'Asked') : null;
  return label === null ? listed : read(underLabel(rows, label));
}

/** The words of a plan's asks, whatever lines they stand on: what the owner approved. */
export function askWordsOf(text) {
  const rows = linesOf(text);
  const top = topOf(rows);
  const label = fieldAt(top, 'Asked');
  return [...(label === null ? [] : underLabel(top, label)), ...(section(rows, 'Asked') ?? [])].join(' ').replace(/\s+/g, ' ').trim();
}

// A line that says that nobody has read the plan, and mostly why (plan 2026-12-22-2350-what-lands, D11).
const NO_PANEL = /^[\W_]*(?:not|none|nobody|never|skipped|left out|self-reviewed|no (?:panel|review\w*|agents?|one))\b/i;

function parsePanel(value) {
  if (value === null || isPlaceholder(value) || NO_PANEL.test(value)) return null;
  const match = /(?<!\d)(\d+) confirmed and fixed, (\d+) refuted/.exec(value);
  return match ? { confirmed: Number(match[1]), refuted: Number(match[2]) } : 'done';
}

// The date an Approved or Closed line begins with, and what follows it; null when there is none, whatever else it says.
function dated(value) {
  const match = /^[*_`]*(\d{4}-\d{2}-\d{2})(?!\d)[*_`]*\s*(?:[—–-]+\s*)?([^]*)$/.exec(value ?? '');
  return match ? { date: match[1], why: match[2] } : null;
}

const bare = value => (value ?? '').replace(/^`|`$/g, '');

// The folder a plan is built in, from the main checkout; null when it is built in place.
function parseWorktree(value) {
  const path = withoutSlashes(bare(value).replace(/\\/g, '/'));
  return isPlaceholder(path) ? null : path;
}

// The branch a plan is built on; null when its build has not started, outside Git, and in a plan of dforge 6.7 or before.
function parseBranch(value) {
  const name = bare(value);
  return isPlaceholder(name) ? null : name;
}

// Where a plan built in a worktree landed (worktree.md, "Close it"); null before.
function parseLanded(value) {
  const text = bare(value).trim();
  return isPlaceholder(text) ? null : text;
}

const LANDINGS = ['merge', 'pull request', 'keep'];

/** How a plan's branch lands, one of the three alone on its Lands by line (plan 2026-12-22-0422-runs-to-the-end, D6); null for anything else, since a condition behind it would be read by nobody. */
function parseLandsBy(value) {
  const said = (value ?? '').replace(/[`*_.]/g, '').trim().toLowerCase();
  return LANDINGS.includes(said) ? said : null;
}

// What dforge made the plan's branch from: `<branch> at <commit>`; null for a build on a branch of the owner's (D8).
function parseFrom(value) {
  const [branch, at, commit, ...rest] = (value ?? '').replace(/`/g, '').trim().replace(/[.,;]$/, '').split(/\s+/, 5);
  return at === 'at' && rest.length === 0 && /^[0-9a-f]{7,40}$/.test(commit ?? '') ? { branch, commit } : null;
}

// A line's words as they stand; null for one nobody has filled.
const parseWords = value => (value === null || isPlaceholder(bare(value).trim()) ? null : bare(value).trim());

// The Run line of an auto run that is on in Codex, as it stands (dforge:handoff's codex-run.md); null for one that stopped or finished, and for none.
function parseCodexRun(value) {
  const said = bare(value).trim();
  return /^auto run in Codex\b/i.test(said) && !/\b(?:stopped|finished)\b/i.test(said) ? said : null;
}

const DONE = '(done)';

// A heading's name and its `(building …)` mark; the mark is null when there is none.
function buildingMark(heading) {
  const at = heading.endsWith(')') ? heading.lastIndexOf('(') : -1;
  const mark = at < 0 ? null : /^building(?: from ([^()]*))?$/.exec(heading.slice(at + 1, -1));
  return mark === null ? { name: heading, mark } : { name: heading.slice(0, at).trimEnd(), mark };
}

// A heading's name and the items its `(deferred …)` mark names, none for a mark without a number; null for no such mark (D3).
function deferredMark(heading) {
  const at = heading.endsWith(')') ? heading.lastIndexOf('(') : -1;
  const mark = at < 0 ? null : /^deferred(?:\s+items?)?((?:[\d\s,]|and)*)$/.exec(heading.slice(at + 1, -1));
  return mark === null ? null : { name: heading.slice(0, at).trimEnd(), items: numbersOf(mark[1]) };
}

// A phase's heading carries its state after its name: building, with the commit it started from, then done, or left out for an item.
function phaseFrom(n, heading) {
  const left = deferredMark(heading);
  const done = left === null && heading.endsWith(DONE);
  const { name, mark } = buildingMark(left?.name ?? (done ? heading.slice(0, -DONE.length).trimEnd() : heading));
  const from = /^[0-9a-f]{7,40}$/.exec(mark?.[1] ?? '')?.[0] ?? true;
  return { n, name, done, building: done || left !== null || mark === null ? null : from, ...(left === null ? {} : { deferred: left.items }) };
}

/**
 * What a line of a phase says that it needs: `Needs: phases 1, 3`, alone or
 * between ` · `. Its phases, none for `none`; null `phases` when it names no
 * phase, and null for a line without it (D2).
 */
export function needsIn(line) {
  if (!line.includes('Needs:')) return null;
  const said = line.split(' · ').map(part => part.replace(/^\s*[-*]\s/, '').trim()).find(part => part.startsWith('Needs:'))?.slice('Needs:'.length).trim();
  if (said === undefined) return null;
  if (/^none\b/i.test(said)) return { said, phases: [] };
  const found = /^(?:phases?\s+)?(?=\d)/i.test(said) ? numbersOf(said) : [];
  return { said, phases: found.length === 0 ? null : found };
}

function parsePhases(rows) {
  const body = section(rows, 'Phases');
  if (body === null) return null;
  const phases = [];
  for (const line of body) {
    const match = /^### Phase (\d+):(.*)$/.exec(line);
    if (match) phases.push(phaseFrom(Number(match[1]), match[2].trim()));
    const needs = match || phases.length === 0 ? null : needsIn(line);
    if (needs !== null && needs.phases !== null) phases.at(-1).needs ??= needs.phases;
  }
  return withWaits(phases, null);
}

const union = (...lists) => [...new Set(lists.flat())];

/**
 * The phases, each that cannot be built yet with `waits`, the items it waits
 * for (D2). An item's Affects line names the phases that wait for it; for an
 * item that is not known, or whose line names none, each phase that needs the
 * one left out waits. A phase that says nothing needs all before it, and one
 * that needs a waiting phase waits too.
 */
function withWaits(phases, items) {
  const bare = phases.map(({ waits: _, ...phase }) => phase);
  const open = (items ?? []).filter(one => one.dropped === null);
  if (open.length === 0 && !bare.some(phase => phase.deferred !== undefined)) return bare;
  const known = new Map((items ?? []).map(one => [one.n, one]));
  const affected = new Map();
  for (const { n, affects } of open) for (const phase of affects?.phases ?? []) affected.set(phase, [...(affected.get(phase) ?? []), n]);
  // What each phase lays on those that need it, and all of them so far; 0 stands for an item with no number.
  const holds = new Map();
  let before = [];
  return bare.map(phase => {
    const isOut = phase.deferred !== undefined;
    let held = [];
    if (isOut) held = phase.deferred.length === 0 ? [0] : phase.deferred.filter(n => !known.has(n) || (known.get(n).dropped === null && known.get(n).affects === null));
    else if (!phase.done && phase.building === null) held = union(affected.get(phase.n) ?? [], phase.needs === undefined ? before : phase.needs.flatMap(n => holds.get(n) ?? []));
    holds.set(phase.n, held);
    if (held.some(n => !before.includes(n))) before = union(before, held);
    return isOut || held.length === 0 ? phase : { ...phase, waits: held.filter(n => n > 0).sort((a, b) => a - b) };
  });
}

/** The plan with its phases held against the items of its deferred.md; null for no such file. */
export const withItems = (plan, items) => (plan.phases === null ? plan : { ...plan, phases: withWaits(plan.phases, items) });

/** How many phase numbers a Sessions line gives in all: `1-100000000` is nobody's plan. */
const PHASES_READ = 500;

// The phase numbers of one session, `room` of them at most: of each part between commas its first range, else its first number.
function phaseNumbers(text, room) {
  const out = [];
  for (const part of text.split(',')) {
    if (out.length >= room) break;
    let first = null;
    let last = null;
    for (const { 0: digits, index } of part.matchAll(/\d+/g)) {
      first ??= Number(digits);
      const range = /\s*[-–—]\s*(\d+)/y;
      range.lastIndex = index + digits.length;
      const end = range.exec(part);
      if (end === null) continue;
      first = Number(digits);
      last = Number(end[1]);
      break;
    }
    if (first === null) continue;
    const count = last === null ? 1 : Math.max(0, last - first + 1);
    for (let i = 0; i < count && out.length < room; i += 1) out.push(first + i);
  }
  return out;
}

/** The numbers in a list a hand writes: `1, 3`, `1 and 3`, `4 to 7`, `4-7`; 500 at most. */
export const numbersOf = text => phaseNumbers(text.replace(/\band\b|&/g, ',').replace(/\bto\b/g, '-'), PHASES_READ);

// Whether a digit stands next to `at`, spaces passed over, before it (`step` -1) or after it (1).
function isDigitBeside(line, at, step) {
  let i = at + step;
  while (/\s/.test(line[i] ?? '')) i += step;
  return /\d/.test(line[i] ?? '');
}

// A Sessions line up to the dash after its last session: the first one with a space before it and
// not between two numbers, which is a range (`phases 1 — 2`).
function beforeDash(line) {
  for (let at = line.indexOf('—'); at >= 0; at = line.indexOf('—', at + 1)) {
    if (!/\s/.test(line[at - 1] ?? '')) continue;
    if (isDigitBeside(line, at, -1) && isDigitBeside(line, at, 1)) continue;
    return line.slice(0, at).trimEnd();
  }
  return line;
}

// The first two cells of a table row: only those are read, however many it has.
function firstCells(row) {
  const text = row.trim();
  return (text.startsWith('|') ? text.slice(1) : text).split('|', 3).slice(0, 2).map(cell => cell.trim());
}

const isTableRow = row => row.trimStart().startsWith('|');

// The section's first table, when its header is `| Session | Phases |`: one session a row, its number then its phases.
function sessionsTable(body) {
  const at = body.findIndex(isTableRow);
  if (at < 0) return null;
  const [first, second] = firstCells(body[at]);
  if (!/^sessions?$/i.test(first ?? '') || !/^phases?$/i.test(second ?? '')) return null;
  const end = body.findIndex((row, index) => index > at && !isTableRow(row));
  return body.slice(at + 1, end < 0 ? body.length : end).flatMap(row => {
    const [number, phases = ''] = firstCells(row);
    const k = /^(?:session\s+)?(\d+)$/i.exec(number ?? '');
    return k === null ? [] : [{ k: Number(k[1]), what: phases }];
  });
}

// What one session builds: its phases, 'verify', or both.
function sessionWork(what, room) {
  const at = what.search(/verify/i);
  if (at < 0) return { phases: phaseNumbers(what, room) };
  const phases = /phase/i.test(what.slice(0, at)) ? phaseNumbers(what.slice(0, at), room) : [];
  return phases.length === 0 ? { phases: 'verify' } : { phases, verify: true };
}

// The sessions of `## Sessions`: its table, else its lines, `Session 1: phases 1-2 · Session 2: Verify`, each session as it is first named.
function parseSessions(body, phases) {
  if (body === null) return [];
  const parts = sessionsTable(body) ?? body.flatMap(line => beforeDash(line).split('·')).flatMap(part => {
    const match = /Session (\d+)(?::|\*\*:)([^]*)$/.exec(part);
    return match ? [{ k: Number(match[1]), what: match[2] }] : [];
  });
  let room = PHASES_READ;
  const seen = new Set();
  const read = parts.flatMap(({ k, what }) => {
    if (seen.has(k)) return [];
    seen.add(k);
    const work = sessionWork(what, room);
    if (work.phases !== 'verify') room -= work.phases.length;
    return [{ k, ...work }];
  });
  // Verify alone has a line of its own where the rest says "one phase a session": read so when their numbers agree.
  if (read.length === 0 || read.some(one => one.phases !== 'verify')) return read;
  if (phases === null || read[0].k !== phases.length + 1 || phases.length > PHASES_READ) return [];
  return [...phases.map((phase, index) => ({ k: index + 1, phases: [phase.n] })), ...read];
}

/** The plan problem of a `## Sessions` with text and no session read: the cockpit counts one session a phase. */
export const SESSIONS_NOT_READ = '"## Sessions" not read: one session a phase';

/**
 * What a plan's lines leave unread, each with the line it stands in, counted
 * from 0: the words the Plans card shows.
 */
function planProblems(rows, fields, { askNumbers, phases, sessions }) {
  const problems = [];
  const labelled = fieldAt(rows, 'Asked')?.at ?? headingAt(rows, 'Asked');
  if (askNumbers.length === 0) problems.push({ at: Math.max(0, labelled), words: 'No asks read: write "## Asked" and under it "1. …"' });
  for (const [name, left] of [['Approved', 'not approved'], ['Closed', 'not closed']]) {
    const found = fields.get(name) ?? null;
    if (found !== null && !isPlaceholder(found.value) && dated(found.value) === null) problems.push({ at: found.at, words: `"**${name}:**" has no date: ${left}` });
  }
  if (phases === null) problems.push({ at: 0, words: 'No "## Phases" heading: phases not shown.' });
  const hasText = (section(rows, 'Sessions') ?? []).some(row => row.trim() !== '');
  if (sessions.length === 0 && hasText) problems.push({ at: headingAt(rows, 'Sessions'), words: SESSIONS_NOT_READ });
  return problems;
}

/** A plan's reading with its lines and its problems by line, for the cockpit's check (check.mjs). */
export function readPlan(text) {
  const rows = linesOf(text);
  const top = topOf(rows);
  const askNumbers = askNumbersOf(rows, top);
  const phases = parsePhases(rows);
  const sessions = parseSessions(section(rows, 'Sessions'), phases);
  const fields = fieldsAt(top);
  const fieldOf = name => fields.get(name)?.value ?? null;
  const problems = planProblems(rows, fields, { askNumbers, phases, sessions });
  const plan = {
    title: rows.find(line => line.startsWith('# '))?.slice(2).trim() ?? '',
    asks: askNumbers.length,
    askNumbers,
    isPart: fields.has('Design'),
    panel: parsePanel(fieldOf('Panel')),
    approved: dated(fieldOf('Approved'))?.date ?? null,
    closed: dated(fieldOf('Closed')),
    worktree: parseWorktree(fieldOf('Worktree')),
    branch: parseBranch(fieldOf('Branch')),
    landed: parseLanded(fieldOf('Landed')),
    from: parseFrom(fieldOf('From')),
    landsBy: parseLandsBy(fieldOf('Lands by')),
    pullRequest: parseWords(fieldOf('Pull request')),
    takes: parseWords(fieldOf('Takes')),
    codexRun: parseCodexRun(fieldOf('Run')),
    gates: gatesOf(rows),
    ...withUnread(gatesUnreadIn(rows).map(one => one.said)),
    ...uiLinesOf(rows),
    phases,
    marked: isMarked(phases),
    sessions,
    problems: problems.map(one => one.words),
  };
  return { rows, top, fields, plan, problems };
}

/** Everything the Plans card reads from a plan. */
export const parsePlan = text => readPlan(text).plan;

// Whether the build has said anything of the phases yet.
const isMarked = phases => (phases ?? []).some(phase => phase.done || phase.building !== null || phase.deferred !== undefined);

const isSettled = phase => phase.done || phase.deferred !== undefined;
/** The phases nobody builds any more: done, or left out for an item (D3). */
export const settledPhases = phases => (phases ?? []).filter(isSettled);

/** The phases marked building. */
export const buildingPhases = phases => (phases ?? []).filter(phase => phase.building !== null).map(phase => phase.n);

/** The phases in hand: those marked building, else the first that can be built; none when all are done or left out, the rest wait for an item, or none is marked. */
export function currentPhases(phases) {
  if (!isMarked(phases)) return [];
  const building = buildingPhases(phases);
  return building.length > 0 ? building : phases.filter(phase => !isSettled(phase) && phase.waits === undefined).slice(0, 1).map(phase => phase.n);
}

/** The first phase in hand, 'built' when all are done or left out, null when none is marked, there are none, or those left wait for an item. */
export function currentPhase(phases) {
  if (!isMarked(phases)) return null;
  return currentPhases(phases)[0] ?? (phases.every(isSettled) ? 'built' : null);
}

/** The phases left and the items they wait for, when none of them can be built: a run stops there (D2). Null else. */
export function stuckOf(phases) {
  const left = (phases ?? []).filter(phase => !isSettled(phase));
  if (left.length === 0 || left.some(phase => phase.waits === undefined)) return null;
  return { phases: left.map(phase => phase.n), items: union(...left.map(phase => phase.waits)).sort((a, b) => a - b) };
}

/** Numbers as words: "5", "5 and 6", "5, 6 and 9". */
export const inWords = numbers => (numbers.length < 2 ? numbers.join('') : `${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`);

/** Why a stuck run stops: "phases 5 and 6 need item 1". */
export function stuckWords({ phases, items }) {
  const wanted = items.length === 0 ? 'what was left out' : `item${items.length === 1 ? '' : 's'} ${inWords(items)}`;
  return phases.length === 1 ? `phase ${phases[0]} needs ${wanted}` : `phases ${inWords(phases)} need ${wanted}`;
}

/** Phases as words: "phase 3", "phases 2-4", "phases 2, 4". */
export function phaseWords(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  if (sorted.length === 1) return `phase ${sorted[0]}`;
  const isRun = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return isRun ? `phases ${sorted[0]}-${sorted[sorted.length - 1]}` : `phases ${sorted.join(', ')}`;
}

/**
 * What a plan's path says of its piece (D7, D11): its name, as the owner says
 * it, its folder, and where its note and report go. The name is the folder's,
 * or in the older layout the file's without its ending.
 */
export function placeOf(path) {
  const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
  if (folder.startsWith(`${WORK_FOLDER}/`) || (folder.startsWith(`${PLANS_FOLDER}/`) && path.endsWith('/plan.md'))) return { name: folder.split('/').pop(), folder, note: `${folder}/handoff.md`, report: `${folder}/verify.md`, isOld: false };
  const stem = path.replace(/\.md$/, '');
  return { name: stem.split('/').pop(), folder, note: `${stem}.handoff.md`, report: `${stem}.verify.md`, isOld: true };
}

/** The name of a plan's piece of work. */
export const pieceName = path => placeOf(path).name;

/**
 * The pieces of work in these folders (D23): one for each folder in work/ and
 * in plans/, its `plan` null while there is none, and one for each plan that
 * lies in plans/ itself. A listing's `heads` holds the text of its Markdown
 * files, by name.
 */
export function piecesIn(listings) {
  return listings.flatMap(({ folder, files, heads = {} }) => {
    const times = new Map(files.map(one => [one.name, one.mtimeMs]));
    const at = name => (times.has(name) ? { path: `${folder}/${name}`, mtimeMs: times.get(name) } : null);
    if ([WORK_FOLDER, PLANS_FOLDER].some(parent => folder.startsWith(`${parent}/`))) {
      const plan = isPlan('plan.md', heads['plan.md'] ?? '', true) ? at('plan.md') : null;
      return [{ name: folder.split('/').pop(), plan, note: at('handoff.md'), report: at('verify.md'), isOld: false }];
    }
    const names = [...times.keys()];
    return names.filter(name => isPlan(name, heads[name] ?? '')).map(name => {
      const stem = name.replace(/\.md$/, '');
      const report = findReport(name, names, heads);
      return { name: stem, plan: at(name), note: at(`${stem}.handoff.md`), report: report === null ? null : at(report), isOld: true };
    });
  });
}

// A piece's folder begins with its date, and its time since 6.8: no part of its name to a reader.
const withoutDate = name => name.replace(/^\d{4}-\d{2}-\d{2}-(?:\d{4}-)?(?=.)/, '');

// What a file's name says in its folder: the plan it is a note of, and whether it holds questions; null for no note.
function noteFile(name, names, isFlat) {
  if (!isFlat) return name === 'handoff.md' || name === 'questions.handoff.md' ? { planFile: 'plan.md', isQuestions: name !== 'handoff.md' } : null;
  const stem = /^(.+)\.handoff\.md$/.exec(name)?.[1];
  if (stem === undefined) return null;
  const asked = names.has(`${stem}.md`) ? undefined : /^(.+)-questions$/.exec(stem)?.[1];
  return { planFile: `${asked ?? stem}.md`, isQuestions: asked !== undefined };
}

/**
 * The handoff notes in these folders, the newest first (plan
 * 2026-12-20-1505-resume-button, D7): of a plan, of a folder with none, and the
 * questions ones; in work/, in plans/ and in a folder of plans/. `plans` says of
 * each plan that could be read, by path, its title and whether it is over,
 * closed or with a report: the notes of one that is are left out. `plan` is
 * null where no plan's file stands.
 */
export function notesIn(listings, plans) {
  const found = listings.flatMap(({ folder, files }) => {
    const isFlat = folder === PLANS_FOLDER;
    const names = new Set(files.map(one => one.name));
    return files.flatMap(({ name, mtimeMs }) => {
      const note = noteFile(name, names, isFlat);
      if (note === null) return [];
      const plan = names.has(note.planFile) ? `${folder}/${note.planFile}` : null;
      const known = plan !== null && Object.hasOwn(plans, plan) ? plans[plan] : null;
      if (known?.isOver) return [];
      const piece = isFlat ? note.planFile.replace(/\.md$/, '') : folder.split('/').pop();
      return [{ path: `${folder}/${name}`, mtimeMs, name: known?.title || withoutDate(piece), plan, isQuestions: note.isQuestions }];
    });
  });
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

const slashed = path => withoutSlashes(path.replace(/\\/g, '/'));
/** One spelling for a folder: Windows spells it in more than one case. */
export const folderKey = path => (/^(?:[A-Za-z]:|[\\/]{2})/.test(path) ? slashed(path).toLowerCase() : slashed(path));
/** A path that somebody wrote, a drive as Git Bash has it, `/d/work`, read as one where the checkout's own path has a drive: elsewhere it is a folder (plan 2026-12-22-2352-removing-pressing-showing, D4a). */
export const withDrive = (path, root) => (/^[A-Za-z]:/.test(root) ? path.replace(/^\/([A-Za-z])(?=\/)/, '$1:') : path);

/**
 * The path of `path` from the checkout at `root`, '' for the root itself; null
 * outside it, and in a worktree that lies inside it: what stands there belongs
 * to that one alone (plan 2026-12-22-2351-runs-and-sessions, D8a).
 */
export function insideOf(path, root) {
  const [inner, outer] = [folderKey(path), folderKey(root)];
  if (inner !== outer && !inner.startsWith(`${outer}/`)) return null;
  return /^\/\.claude\/worktrees\/[^/]/.test(inner.slice(outer.length)) ? null : slashed(path).slice(slashed(root).length + 1);
}

/** The folder a plan's Worktree line names, under the main checkout. */
export const worktreeFolder = (plan, mainRoot) => `${slashed(mainRoot)}/${plan.worktree.replace(/^(\.\/)+/, '')}`;

/**
 * Where a plan is built, seen from the checkout at `root` (D12): 'here' when
 * `branch`, the one checked out, is the one its Branch line names, else
 * 'elsewhere', or 'gone' when its worktree is no checkout any more, `isThere`
 * being whether `<folder>/.git` exists. `branch` is null on a detached head
 * and undefined outside Git, where the folder alone counts. A plan with no
 * Branch line stands here, unless it has the Worktree line of dforge 6.7.
 */
export function standsIn(plan, root, mainRoot, isThere, branch) {
  if (typeof plan.branch === 'string' && branch !== undefined) {
    if (plan.branch === branch) return 'here';
    return plan.worktree !== null && !isThere ? 'gone' : 'elsewhere';
  }
  if (plan.worktree === null) return 'here';
  if (!isThere) return 'gone';
  return folderKey(worktreeFolder(plan, mainRoot)) === folderKey(root) ? 'here' : 'elsewhere';
}

/**
 * The open plan in the way of starting `piece` in the checkout of `branch`
 * (D15): another without a report whose Branch line names that branch. Null
 * when there is none, and for a build in hand, which goes on beside any other.
 */
export function inTheWay(pieces, piece, branch) {
  if (typeof branch !== 'string' || piece.plan.marked || piece.plan.branch === branch) return null;
  return pieces.find(one => one.path !== piece.path && one.plan.branch === branch && one.plan.closed === null && one.report === null) ?? null;
}

/** The session that holds the current phase, or the Verify session once every phase is built. */
export function sessionOf(sessions, current) {
  if (current === null || sessions.length === 0) return null;
  const found = sessions.find(one => (current === 'built' ? one.phases === 'verify' || one.verify === true : Array.isArray(one.phases) && one.phases.includes(current)));
  return found ? { ...found, of: sessions.length } : null;
}

// ---- Where a note belongs (plan 2026-12-20-1505-resume-button, D3) ----

const isAbsolute = path => /^(?:[A-Za-z]:[\\/]|[\\/])/.test(path);
// What Git takes for a branch's name, near enough: no word of a sentence, and no path from home.
const isBranchName = part => /^[^\s~^:?*[\\-][^\s~^:?*[\\]*$/.test(part);

/**
 * A note's `**Where:**` line, each part by its kind: an absolute path is the
 * folder, a last part of 7 to 40 hex digits the commit, and what is left the
 * branch, `detached` for none. A part that is missing is null, and not guessed.
 */
export function whereOf(text) {
  const line = field(linesOf(text ?? ''), 'Where') ?? '';
  const parts = line.split(' · ').map(part => bare(part.trim())).filter(part => part !== '');
  const commit = /^[0-9a-f]{7,40}$/i.test(parts.at(-1) ?? '') ? parts.pop() : null;
  const folder = parts.find(isAbsolute) ?? null;
  const left = parts.filter(part => !isAbsolute(part));
  const isDetached = left[0] === 'detached';
  return { folder: folder === null ? null : slashed(folder), branch: isDetached ? null : (left.find(isBranchName) ?? null), isDetached, commit };
}

/**
 * Whether a note belongs to the checkout at `root`, whose `branch` was read
 * now: null on a detached head, undefined outside Git, where the folder alone
 * counts. `plan`: its plan's Branch line, which wins over the note's, and the
 * folder its Worktree line names; null with no plan. `worktrees`: how many the
 * repository has. The answer is 'here', or where it belongs, or 'unknown' when
 * neither the note nor its plan says which of the worktrees it is.
 */
export function noteStands({ where, plan, root, branch, worktrees }) {
  const folder = where.folder === null ? (plan?.branch == null ? (plan?.folder ?? null) : null) : withDrive(where.folder, root);
  if (folder !== null && folderKey(folder) !== folderKey(root)) return { kind: 'folder', folder };
  if (branch === undefined) return folder === null && worktrees > 1 ? { kind: 'unknown' } : { kind: 'here' };
  const named = plan?.branch ?? where.branch;
  if (named !== null && named !== branch) return { kind: 'branch', branch: named, now: branch };
  if (named === null && where.isDetached && branch !== null) return { kind: 'branch', branch: null, now: branch };
  return folder === null && named === null && worktrees > 1 ? { kind: 'unknown' } : { kind: 'here' };
}

// ---- The next step an answer ends with (D9) ----

/**
 * The prompt an answer offers as its next step: the last text in backticks of
 * the first step under its `## Next`, else its last line, alone; null for
 * none. `isCode`: it stood in backticks.
 */
export function nextPrompt(answer) {
  const rows = lines(String(answer));
  const at = rows.findLastIndex(line => line.trim() === '## Next');
  if (at >= 0) {
    const text = [...(firstStep(section(rows.slice(at), 'Next') ?? []) ?? '').matchAll(/`([^`]+)`/g)].at(-1)?.[1].trim();
    return text ? { text, isCode: true } : null;
  }
  const last = rows.filter(line => line.trim() !== '' && !/^\s*(```|~~~)/.test(line)).at(-1)?.trim() ?? '';
  const code = /^`([^`]+)`$/.exec(last)?.[1].trim();
  const text = code ?? last;
  return text === '' ? null : { text, isCode: code !== undefined };
}

const PLAN_LINE = /^Plan (.+\/design\.md)(?: part [\w.-]+)? with dforge:planning\.?$/;
const BUILD_LINE = /^(?:Build|Continue) (.+\/plan\.md)(?: \(dforge:using-dforge\))?\.?$/;
const COPIED = /^(?:Close|cd|git|gh) \S/;

/** Whether a prompt reads as one of the forms, wherever its file is: most answers end in none. */
export const hasForm = ({ text, isCode }) => PLAN_LINE.test(text) || BUILD_LINE.test(text) || (isCode && COPIED.test(text));

/**
 * What can be done with such a prompt in the checkout at `root`: `plan` and
 * `build` may be sent, when the file at `path`, from the root, is there and the
 * checkout is the right one; `copy` is a line for the owner to paste; null for
 * any other words. The whole text must be one of the forms.
 */
export function promptForm({ text, isCode }, root) {
  const found = PLAN_LINE.exec(text) ?? BUILD_LINE.exec(text);
  if (found === null) return isCode && COPIED.test(text) ? { kind: 'copy' } : null;
  const given = withDrive(found[1].replace(/\\/g, '/'), root);
  const isInRoot = isAbsolute(given) && folderKey(given).startsWith(`${folderKey(root)}/`);
  const path = isInRoot ? given.slice(slashed(root).length + 1) : given;
  if (!/^docs\/dforge\/(?:work|plans)\/(?!\.+\/)[^/`]+\/(?:design|plan)\.md$/.test(path)) return null;
  return { kind: text.startsWith('Plan ') ? 'plan' : 'build', path };
}

// The items under a heading; a lone item that starts None, Nothing or n/a
// stands for no items, and beside others one that says only so ("None known. …").
function countItems(rows, heading) {
  const items = (section(rows, heading) ?? []).map(item).filter(one => one !== undefined);
  const none = items.length === 1 ? /^(none|nothing|n\/a)(?![\w/])/i : /^((none|nothing)( known)?|n\/a)\s*([.,:;—–-]|$)/i;
  return items.filter(one => !none.test(one.trim())).length;
}

// The first item of a section, whole: its own lines and what is indented under it, up to the next item or heading, joined to one.
function firstStep(rows) {
  const at = rows.findIndex(line => item(line) !== undefined);
  if (at < 0) return null;
  const parts = [item(rows[at])];
  for (let i = at + 1; i < rows.length; i += 1) {
    const line = rows[i];
    if (item(line) !== undefined || /^#/.test(line) || (/^\S/.test(line) && rows[i - 1].trim() === '')) break;
    parts.push(line);
  }
  return parts.map(part => part.trim()).filter(Boolean).join(' ');
}

/** The Handoff card's reading of `<plan>.handoff.md`, `next` being the first line of its first next `step`; null for an empty file. */
export function parseHandoff(text) {
  if (text.trim() === '') return null;
  const rows = lines(text);
  const title = rows.find(line => line.startsWith('# ')) ?? '';
  const head = /handoff\s+(\d+)\s*[—–-]+\s*(\S+)/i.exec(title);
  const steps = section(rows, 'Next') ?? [];
  const next = steps.map(item).find(one => one !== undefined);
  return {
    n: head ? Number(head[1]) : null,
    date: head ? head[2] : null,
    next: next?.trim() ?? null,
    step: firstStep(steps),
    done: countItems(rows, 'Done and checked'),
    notVerified: countItems(rows, 'Not verified'),
    gaps: countItems(rows, 'Gaps against the ask'),
  };
}

/**
 * The report of a plan, by name in its folder: `<plan>.verify.md`, else any
 * file whose head starts `# Verification:` and whose Plan line names the plan.
 */
export function findReport(planName, entries, heads) {
  const own = planName.replace(/\.md$/, '.verify.md');
  if (entries.includes(own)) return own;
  return entries.find(name => {
    const head = heads[name];
    if (name === planName || !name.endsWith('.md') || !/^\uFEFF?# Verification:/.test(head ?? '')) return false;
    return namesFile(field(lines(head.slice(0, HEAD)), 'Plan') ?? '', planName);
  }) ?? null;
}

// Whether a text names a file by its whole name: `csv-export.md` does not name `export.md`.
function namesFile(text, name) {
  const isPart = char => /[\p{L}\p{N}_.-]/u.test(char ?? '');
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (!isPart(text[at - 1]) && !/[\p{L}\p{N}_-]/u.test(text[at + name.length] ?? '')) return true;
  }
  return false;
}

/** Where each code span of a row begins and ends: a run of backticks, to the next of the same length. */
export function codeSpans(row) {
  const runs = [...row.matchAll(/`+/g)].map(({ 0: run, index }) => ({ at: index, length: run.length }));
  const next = new Map();
  const closes = runs.map(() => null);
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    closes[i] = next.get(runs[i].length) ?? null;
    next.set(runs[i].length, i);
  }
  const spans = [];
  for (let i = 0; i < runs.length; i += 1) {
    if (closes[i] === null) continue;
    const end = runs[closes[i]];
    spans.push({ from: runs[i].at, to: end.at + end.length });
    i = closes[i];
  }
  return spans;
}

// A table row's cells. One with more than its header's `count` is split again with the pipes inside code
// kept: only that one, since a lone run of backticks in a cell would take the row's own pipes with it.
function cellsOf(line, count = Infinity) {
  const row = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const cells = splitAt(row, []);
  return (cells.length > count ? splitAt(row, codeSpans(row)) : cells).map(cell => cell.trim().replaceAll('\\|', '|'));
}

function splitAt(row, spans) {
  const cells = [];
  let from = 0;
  let span = 0;
  for (let at = row.indexOf('|'); at >= 0; at = row.indexOf('|', at + 1)) {
    while (span < spans.length && spans[span].to <= at) span += 1;
    if (row[at - 1] === '\\' || (span < spans.length && spans[span].from < at)) continue;
    cells.push(row.slice(from, at));
    from = at + 1;
  }
  return [...cells, row.slice(from)];
}

// The tables in these lines: the rows of each under its header, with the index of their line.
function tablesIn(rows) {
  const tables = [];
  let count = null;
  rows.forEach((line, at) => {
    if (!isTableRow(line)) {
      count = null;
      return;
    }
    if (count === null) {
      count = cellsOf(line).length;
      tables.push([]);
      return;
    }
    const cells = cellsOf(line, count);
    if (!cells.every(cell => /^:?-+:?$/.test(cell))) tables.at(-1).push({ at, cells });
  });
  return tables;
}

const RESULTS = ['done and checked', 'not verified', 'gap'];
// A cell's words, out of the bold or code they may be in.
const plain = cell => (cell ?? '').replace(/[`*_]/g, '').trim();

// One row of the asked items: which ask it answers, and its result. One that is not exactly one of the three
// words counts as not verified, but for a gap that says more; `unread` then says what is wrong with it.
function askedRow({ at, cells }, seen) {
  const label = plain(cells[0]);
  const said = plain(cells[2]).toLowerCase();
  const number = /^\D{0,2}(\d{1,6})(?!\d)/.exec(label)?.[1];
  const isTwice = label !== '' && seen.has(label);
  seen.add(label);
  const exact = RESULTS.find(one => one === said);
  const unread = number === undefined ? 'number' : isTwice ? 'twice' : exact === undefined ? 'result' : null;
  const result = exact !== undefined && unread === null ? exact : /^gap\b/.test(said) ? 'gap' : 'not verified';
  const items = itemsIn(cells[3] ?? '');
  return { at, unread, said: plain(cells[2]), row: { n: number === undefined ? null : Number(number), label, asked: cells[1] ?? '', result, ...(items.length === 0 ? {} : { items }) } };
}

// An acceptance line (`A3`) among the asks answers the ask of its number only when no other row does. Where every row is called so, they are the asks.
function apartFromLines(items) {
  const isLine = ({ row }) => row.n !== null && /^A\d/.test(row.label);
  const own = new Set(items.filter(one => one.row.n !== null && !isLine(one)).map(one => one.row.n));
  if (own.size === 0) return items;
  return items.map(one => (isLine(one) ? { ...one, row: { ...one.row, n: own.has(one.row.n) ? null : one.row.n, isLine: true } } : one));
}

// What stands between two numbers of a list; a dash with spaces only behind the plural, for `item 1 — 3 steps` is one item.
const ITEMS = /\bitem(?:s\s+(\d+(?:(?:[\s,&]+(?:and\s+)?|\s+to\s+|\s*[-–—]\s*)\d+)*)|\s+(\d+(?:(?:[\s,&]+(?:and\s+)?|\s+to\s+|[-–—])\d+)*))/gi;

/** The items of deferred.md that a text names: `item 2`, `items 1 and 3`, `items 1 to 3` (D4). */
export const itemsIn = text => union(...[...text.matchAll(ITEMS)].map(match => numbersOf(match[1] ?? match[2])));

// A gate's name as a plan and its report are compared by it.
const gateKey = name => name.replace(/[`*_"']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const ON_CI = /^[`*_]*on CI\b/i;
// The same behind the gate's command, with nothing said of it but what a mark of punctuation begins: `on CI too` runs here as well.
const THEN_ON_CI = /\s[—–-]+\s+[`*_]*on CI[`*_]*(?:\s+only)?\s*(?:$|[,.;:(])/i;

const NO_GATE = /^[`*_]*(?:known|none|n\/a)\b/i;
const NONE_ON_CI = /^[`*_]*on CI\b[\s:*,—–-]*(?:none|nothing|n\/a)\b[`*_]*\s*(?:$|[,.;:(—–-])/i;

/**
 * The gates a plan names, `isCi` for one it leaves to CI, before its command or
 * behind it: `- <name>: …` or `- <name> — …`, and `On CI` for `- On CI, …`. The known failures and `none`
 * are no gates, nor is what stands under one. Any other item, a table and a
 * line with a command have `name` null: a gate may stand there that no report
 * would be asked for (D8). `at` is counted from the section's heading.
 */
function gateLines(rows) {
  const lines = section(rows, 'Gates') ?? [];
  return lines.flatMap((line, at) => {
    const text = item(line)?.trim();
    if (text === undefined) {
      const isTable = line.startsWith('|') && !lines[at - 1]?.startsWith('|');
      const isCommand = /^[^\s|<#>]/.test(line) && codeSpans(line).length > 0 && !NO_GATE.test(line);
      return isTable || isCommand ? [{ at, name: null, said: line.trim() }] : [];
    }
    if (NO_GATE.test(text) || NONE_ON_CI.test(text)) return [];
    if (ON_CI.test(text)) return [{ at, name: 'On CI', isCi: true }];
    const spans = codeSpans(text);
    // A name in bold may hold its colon.
    const colon = [...text.matchAll(/:(?=\*{0,2}(?:\s|$))/g)].find(({ index }) => !spans.some(span => span.from < index && index < span.to))?.index ?? -1;
    const end = colon >= 0 ? colon : text.indexOf(' — ');
    const name = text.slice(0, Math.max(0, end)).replace(/\*\*/g, '').trim();
    const rest = text.slice(end + 1);
    return [name === '' ? { at, name: null, said: line.trim() } : { at, name, isCi: ON_CI.test(rest.replace(/^[\s*—–-]+/, '')) || THEN_ON_CI.test(rest) }];
  });
}

/** The lines of a plan's Gates that name no gate, `at` counted from 0. */
export const gatesUnreadIn = rows => gateLines(rows).filter(one => one.name === null).map(({ at, said }) => ({ at: headingAt(rows, 'Gates') + 1 + at, said }));

const gatesOf = rows => gateLines(rows).filter(one => one.name !== null).map(({ name, isCi }) => ({ name, isCi }));
// Only a plan that has such lines carries them.
const withUnread = said => (said.length === 0 ? {} : { gatesUnread: said });

const UI_LINE = /^[-*]\s+\**([A-Z]+-?\d+[a-z]?)\**\s+UI\b(?:\s*\((?:asked\s+([^);]*))?)?/;
/** The lines of a plan's Acceptance marked `UI`, each with the asks it answers; only a plan that has some carries them. */
function uiLinesOf(rows) {
  const uiLines = (section(rows, 'Acceptance') ?? []).flatMap(line => {
    const [, name, asks = ''] = UI_LINE.exec(line) ?? [];
    return name === undefined ? [] : [{ name, asks: numbersOf(asks) }];
  });
  return uiLines.length === 0 ? {} : { uiLines };
}

/** Each gate row of a report with the plan's gate it answers, null for one the plan does not name, and the plan's gates with no row. */
export function gatesHeld(plan, report) {
  const rows = (report.gateRows ?? []).map(row => ({ ...row, gate: null }));
  const take = (gate, fits) => {
    const row = rows.find(one => one.gate === null && fits(one));
    if (row !== undefined) row.gate = gate;
    return row !== undefined;
  };
  const byName = plan.gates.map(gate => take(gate, row => gateKey(row.name) === gateKey(gate.name)));
  // The default branch's own run, which a session tells beside the gates, says nothing of this branch.
  const local = name => name.replace(/^origin\//, '');
  const isOthers = row => plan.from != null && row.name.split(/[^\w./-]+/).some(word => local(word) === local(plan.from.branch));
  // What the push runs may have any name in the report: a row left to CI, or one that a run of it has answered, else the one that speaks of it.
  const isCis = row => row.result === 'ci' || (row.commit !== undefined && !isOthers(row));
  const missing = plan.gates.filter((gate, i) => !byName[i] && !(gate.name === 'On CI' && (take(gate, isCis) || take(gate, row => /\bci\b/.test(gateKey(row.name))))));
  // One line of the plan stands for all that runs there, and the report may have a row for each.
  const onCi = plan.gates.find(gate => gate.name === 'On CI');
  if (onCi !== undefined) for (const row of rows) if (row.gate === null && isCis(row)) row.gate = onCi;
  return { rows, missing };
}

/** The names of the plan's gates that a report has no row for. */
export const gatesWithoutRow = (plan, report) => gatesHeld(plan, report).missing.map(gate => gate.name);

// A gate's result, out of the code or bold it may be in: passed, left to CI,
// or anything else, which is no pass; 'none' for a row that says there is none.
function gateResult([name = '', , result = '']) {
  const said = result.replace(/^[`*_]+/, '');
  if (/^(none|n\/a)\b/i.test(said) || (said === '' && /^[`*_]*(none|n\/a)\b/i.test(name))) return 'none';
  return /^pass/i.test(said) ? 'pass' : /^on CI\b/i.test(said) ? 'ci' : 'fail';
}

// What may stand behind a pass, as test runners and sessions count: nothing else is taken for one, since nobody is there to read it (D8).
const COUNTED = 'fail|error|skip|cancel|todo|warning|output';
const ALL_WELL = [
  /^\d+ (?:suites?|files?|checks?|jobs?)$|^(?:suites?|files?|checks?|jobs?):? \d+$/,
  new RegExp(`^(?:0|no|zero|none) (?:new )?(?:${COUNTED})\\w*$|^(?:${COUNTED})\\w*:? 0$`),
  /^all(?: \d+)?(?: tests?)?(?: pass(?:ed)?| green)?$|^(?:every|all) jobs?(?: pass(?:ed)?| green)?$/,
  /^(?:each |both )?exit(?: code)? 0$|^\d+(?:\.\d+)? ?(?:ms|s|min)$|^(?:at|on|for) [0-9a-f]{7,40}$/,
  /^both(?: runs)?$|^before$|^(?:again )?after (?:the |both |all )?fix(?:es)?$/,
  // The file that has its output.
  /^(?:[\w.-]+\/)*evidence\/[\w./-]+$/,
  // A run of CI by its number: sessions name its commit with `on`, `at` or `for` (plan 2026-12-22-2350-what-lands, D4).
  /^run #?\d+(?: of (?:pr|pull request) #\d+)?(?: (?:on|at|for) [0-9a-f]{7,40})?$|^(?:pr|pull request) #\d+$/,
  // What a landing writes that brought the branch up to date (D9).
  /^(?:again )?after (?:the merge|merging [\w/.-]+|(?:the )?[\w/.-]+ (?:was )?merged(?: in)?)$/,
];
const TESTS = /^([1-9]\d*) tests?$|^tests?:? ([1-9]\d*)$/;
const PASSES = /^([1-9]\d*) (?:tests? )?pass(?:ed|ing)?$|^pass(?:ed|ing)?:? ([1-9]\d*)$/;
const COUNT = /^([1-9]\d*)$/;
const OF = /^([1-9]\d*) ?(?:of|\/) ?(\d+)(?: tests?)?(?: pass(?:ed)?)?$/;
const IN_DOUBT = /\b(?:new|but|except|also|plus|not|fail\w*|broke\w*|cancel\w*|skip\w*|timed out|time ?out|cut|hung|killed)\b/;

// Whether a gate's cell says that all of it passed: `pass`, `pass, known failures only` with their names, and the counts a session writes behind it, `pass (3 tests, 0 fail)` (D8).
function isPassed(said) {
  const rest = /^pass(?:ed)?(?![\w])([^]*)$/i.exec(said)?.[1].toLowerCase().replace(/\.$/, '').trim();
  if (rest === undefined) return false;
  const known = /^, known failures only(?![\w])([^]*)$/.exec(rest)?.[1];
  if (known !== undefined) return !IN_DOUBT.test(known.replace(/\b(?:0|no) new\b/g, ''));
  // The names of what passed, behind the whole count of them.
  const named = /^\(([1-9]\d*) ?(?:of|\/) ?(\d+): ([^()]*)\)$/.exec(rest);
  if (named !== null) return named[1] === named[2] && !IN_DOUBT.test(named[3]);
  // `29,410` is one number; a count may name the commit it was taken at.
  const parts = rest.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').split(/[(),;:—–]|\band\b/).map(part => part.trim().replace(/(?:^again|(?<=\d)) at [0-9a-f]{7,40}$/, ''));
  const counts = pattern => parts.flatMap(part => pattern.exec(part)?.slice(1).filter(Boolean) ?? []);
  const [tests, passes] = [counts(TESTS), [...counts(PASSES), ...counts(COUNT)]];
  if (tests.length > 0 && passes.some(n => n !== tests[0])) return false;
  return parts.every(part => {
    const whole = OF.exec(part);
    return part === '' || (whole !== null ? whole[1] === whole[2] : TESTS.test(part) || PASSES.test(part) || COUNT.test(part) || ALL_WELL.some(one => one.test(part)));
  });
}

// What is neither a pass nor a failure of the work (plan 2026-12-22-2350-what-lands, D4): the gate did not run or was cut off, the base is red too, a test passed on its second run.
const NO_VERDICT = /^(?:(?:could|did)(?: not|n't)|not (?:run|started|finished|applicable)|skipped|cut|timed out|hung|killed)\b/i;
const AT_BASE = /\b(?:also (?:\w+ )?at (?:the )?base|at (?:the )?base(?: \w+)? too|at (?:the )?base(?=\W*yes\b))\b(?:\W*(no\b))?/gi;
const isAtBase = said => {
  const found = [...said.matchAll(AT_BASE)];
  return found.length > 0 && found.every(match => match[1] === undefined);
};
const RETRIED = /^pass on retry: \S/i;
// A cell speaks of a failure with these words, but for the ones that say there is none.
const hasFailed = said => /\b(?:fail|broke|crash|error|red\b)|[❌✗✘]/i.test(said.replace(/\b(?:0|no|none|zero) (?:\w+ )?(?:fail|error)\w*|^known failures only\b/gi, ''));

/** Whether two names of a commit, each cut anywhere, are of one. */
export const isSameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);
// The commit that a named run of CI was for.
const runCommit = said => (/\brun #?\d/i.test(said) ? /\b(?:on|at|for) ([0-9a-f]{7,40})\b/i.exec(said)?.[1] : undefined);

// One gate of a report: 'doubt' for one that neither passed nor failed by the work, or that cannot be read. `said`: its words when they are no plain verdict, '' for an empty cell; `isUnread`: they are in none of the forms there are.
function gateRow(cells) {
  const row = { name: plain(cells[0]), result: gateResult(cells) };
  // The name of a test keeps its underscores.
  const words = (cells[2] ?? '').replace(/[`*]/g, '').replace(/^_+|_+$/g, '').trim();
  const said = isPlaceholder(words) ? '' : words;
  if (row.result === 'pass') {
    if (!isPassed(said)) return { ...row, said, ...(RETRIED.test(said) ? {} : { isUnread: true }) };
    const commit = runCommit(said);
    return commit === undefined ? row : { ...row, commit };
  }
  if (row.result !== 'fail') return row;
  if (NO_VERDICT.test(said) || isAtBase(said)) return { ...row, result: 'doubt', said };
  if (/^fail/i.test(said)) return row;
  return { ...row, result: said === '' || hasFailed(said) ? 'fail' : 'doubt', said, isUnread: true };
}

/**
 * The asks of a design that no part of its `## Roadmap` takes, by the column
 * Asks (plan 2026-12-22-2350-what-lands, D11); none without such a table, with
 * "all" or a hint that nobody has filled in it, or for an ask that is struck
 * out. Every number of a cell counts: a roadmap says `9 (4)` and `20's button`.
 */
export function asksWithoutPart(rows, askNumbers) {
  const body = section(rows, 'Roadmap') ?? [];
  const column = cellsOf(body.find(isTableRow) ?? '').findIndex(cell => /^ask(?:s|ed)?$/i.test(plain(cell)));
  if (column < 0) return [];
  const cells = tablesIn(body)[0].map(row => row.cells[column] ?? '');
  if (cells.some(cell => /\b(?:all|every|rest)\b|^</i.test(cell))) return [];
  const taken = new Set(cells.flatMap(cell => [...numbersOf(cell), ...[...cell.matchAll(/(?<!\w)\d{1,6}/g)].map(match => Number(match[0]))]));
  const struck = new Set((section(rows, 'Asked') ?? []).filter(line => line.includes('~~')).map(line => Number(/^\W*(\d{1,6})\./.exec(line)?.[1])));
  return askNumbers.filter(n => !taken.has(n) && !struck.has(n));
}

// A part's number or label, as its name begins: "8 The list", "A1 Bugs", "A — the cockpit", "Part 2: the store".
const PART = /^(?:[Pp]art\s+)?([A-Za-z]{0,2}\d{1,3}[a-z]?(?!\w|\.\d)|[A-Z](?=[—–]|[-:.)]?(?:\s|$)))/;
// A capital letter with a blank behind it is a word as well, "A settings page": a label only beside parts that all have one.
const MAYBE = /^[A-Z]\s+(?![\s—–:.-])/;

/**
 * What a design says of its planning (plan 2026-12-23-0010-cockpit-layout,
 * D5): a plan is still to be made only where its `**Status:**` begins so. Of a
 * roadmap the parts whose Folder is empty are left, and `next` is the first of
 * them that needs none that is left, else the first. One with no number or
 * label of its own goes by its place in the table.
 */
export function designOf(text) {
  const rows = linesOf(text);
  const name = rows.find(line => line.startsWith('# '))?.slice(2).trim() ?? '';
  const isPlanned = !/^(?:not|partly) planned\b/i.test(field(topOf(rows), 'Status') ?? '');
  const body = section(rows, 'Roadmap') ?? [];
  const heads = cellsOf(body.find(isTableRow) ?? '').map(cell => plain(cell).toLowerCase());
  const [part, folder, needs] = ['part', 'folder', 'depends on'].map(one => heads.indexOf(one));
  if (part < 0 || folder < 0) return { name, isPlanned, parts: null };
  const [table] = tablesIn(body);
  const labels = table.map(({ cells }) => plain(cells[part]));
  // Struck out a part keeps its label; two with the same letter have none.
  const marks = labels.map(one => PART.exec(one.replaceAll('~~', ''))?.[1]);
  const isEach = marks.length > 1 && !marks.includes(undefined) && new Set(marks).size === marks.length;
  const all = table.map(({ cells }, index) => {
    const label = labels[index];
    const isLeft = isPlaceholder(plain(cells[folder])) && !(cells[part] ?? '').includes('~~');
    return { label, id: (isEach || !MAYBE.test(label) ? PART.exec(label)?.[1] : null) ?? String(index + 1), isLeft, needs: (cells[needs] ?? '').replace(/\([^()]*\)/g, ' ').split(/\W+/) };
  });
  const left = all.filter(one => one.isLeft);
  const ids = new Set(left.map(one => one.id));
  const next = left.find(one => !one.needs.some(id => id !== one.id && ids.has(id))) ?? left[0];
  return { name, isPlanned: isPlanned || (all.length > 0 && left.length === 0), parts: left.length === 0 ? null : { left: left.map(one => one.label), all: all.length, next: next.id } };
}

// The commit a report was written for, on a line above its first section; null when none stands there. `at`: that line, else the first.
function headOf(rows) {
  const top = topOf(rows);
  const at = Math.max(0, top.findIndex(one => one.includes('**Head:**')));
  return { at, commit: /\*\*Head:\*\*\s*`?([0-9a-f]{7,40})(?![\w])/.exec(top[at] ?? '')?.[1] ?? null };
}

// ---- What a report says of its review (plan 2026-12-22-2350-what-lands, D2) ----

/** The lines under a report's `## Review` that have one form. */
export const REVIEW_LINES = ['Reviewed', 'Confirmed and not fixed', 'Not confirmed by the review'];

// What stands behind a label, or on the line under it, as a list does; null for a line that is missing, or that nobody has filled.
function saidBehind(rows, name) {
  const found = fieldAt(rows, name);
  if (found === null) return { at: null, said: null };
  const under = found.value === '' ? (rows.slice(found.at + 1).find(line => line.trim() !== '') ?? '') : '';
  const said = found.value || (/^(?:#|\*\*)/.test(under) ? '' : (item(under) ?? under)).trim();
  return { at: found.at, said: isPlaceholder(said) ? null : said };
}

// Who reads a change besides the one who built it: a judge, a reviewer, an agent or its model.
const SEAT = /\b(?:judge|reviewer|agent|fable|opus|sonnet|haiku|gpt|codex|gemini)/i;
const NOBODY = /^\W*(?:nobody|no|none|not|myself|me|itself|self(?:-\w+)?|(?:the|this) (?:builder|session|author)(?!'))\b/i;
/** Whether a text names somebody else than the builder as who read it; the template's hint, left as it is, names nobody. */
export const namesSeat = text => SEAT.test(text) && !NOBODY.test(text) && !text.includes('<');

/** How much of the line is looked at: it names a commit and who read it. */
const REVIEWED_READ = 500;
const reviewedWords = said => said.slice(0, REVIEWED_READ).replace(/[`*_]/g, '');
// How the work of a reviewer ended before its end, or that it has not come to it.
const GAVE_UP = String.raw`(?:\b(?:error|limit|failed|died|crash\w*|no (?:answer|reply|result|response|verdict)|time(?:d )?[ -]?out|cut (?:off|short)|g[ai]ve[ns]? up|ran out|ended|stopped|aborted|interrupted|killed|cancell?ed|unfinished|incomplete|partial\w*|still \w+ing|in progress|pending|planned)|(?:\b(?:not|never)|n['’]t)(?: \w+)? (?:(?:finish|answer|complet|start)\w*|end(?:ed)?|c[ao]me|beg[aiu]n|r[au]n|done))\b`;
const HAS_GIVEN_UP = new RegExp(GAVE_UP, 'i');
// Where the words on a reader end: at the next one, or at a `;` that neither "it" nor such an end follows.
const NEXT = new RegExp(String.raw`;(?!\s*(?:its?\b|(?:\w+ ?)?${GAVE_UP}))|\bby\b`, 'i');
// Each `by` of the line: where it stands, whom it names, and what else is said of them.
const readersIn = text => [...text.matchAll(/\bby\b/gi)].map(({ index }) => {
  const said = text.slice(index + 2).split(NEXT, 1)[0];
  return { at: index, who: said.split(/[,(;]/, 1)[0], said };
});

/** Whether a Reviewed line says that nobody but the builder has read the change. */
export function isReadByNobody(said) {
  const text = reviewedWords(said);
  return NOBODY.test(text) || readersIn(text).some(({ who }) => NOBODY.test(who));
}

// The last commit that somebody else has read, before the `by` that names them: a range counts by its end, a fix that the judge read by its own commit.
function commitRead(said) {
  const text = reviewedWords(said);
  if (NOBODY.test(text)) return null;
  let read = null;
  for (const { at, who, said: more } of readersIn(text)) {
    const commit = [...text.slice(0, at).matchAll(/(?<![\w-])[0-9a-f]{7,40}(?![\w-])/g)].at(-1);
    if (commit !== undefined && namesSeat(who) && !HAS_GIVEN_UP.test(more) && !/\b(?:not|never|nobody|unread|will|should|must|to be|being|yet|pending|planned)\b/i.test(text.slice(commit.index, at))) read = commit[0];
  }
  return read;
}

const NONE_LEFT = /^(?:none|nothing|no|n\/a|0)(?: (?:finding|one)s?)?(?: above low)?(?: (?:left|open|found|known|remain(?:s|ing)?|(?:is|are|was|were) (?:left|open|found)))?\s*(?:$|[.,:;(—–]|-\s)/i;
// Other words for none: "none of them is left", where "none of the two is fixed" is two; "all of them are fixed"; "no Blocker, High or Medium", and no word more.
const isNoneOf = said => /^none of\b/i.test(said) && /\b(?:left|open|remains?)\b/i.test(said) && !/\bfixed\b/i.test(said);
const isAllFixed = said => /^all\b(?: \w+){0,4} fixed\b/i.test(said);
const isNoGrade = said => /^no\b/i.test(said) && said.replace(/\b(?:no|nor|or|and|blockers?|highs?|mediums?|findings?)\b|[\s,.]/gi, '') === '';
function isNoneLeft(said) {
  const text = said.replace(/[`*_]/g, '');
  return [text => NONE_LEFT.test(text), isNoneOf, isAllFixed, isNoGrade].some(isIt => isIt(text)) && !/\b(?:but|except|apart from|other than|save for)\b/i.test(text);
}

// `read`: the last commit that somebody other than the builder has read, null for none. `open`: the confirmed findings that are left, '' for none, null when the report does not say.
function reviewOf(lines) {
  const [reviewed, open] = REVIEW_LINES.map(name => lines.get(name).said);
  return { read: reviewed === null ? null : commitRead(reviewed), open: open === null ? null : isNoneLeft(open) ? '' : open };
}

// The rows of a report's `## UI`: the lines each answers, and what it says of the mockup.
function uiRows(rows) {
  const uiAt = Math.max(0, headingAt(rows, 'UI'));
  return { uiAt, ui: tablesIn(section(rows, 'UI') ?? []).flat().map(({ at, cells }) => ({ at: uiAt + 1 + at, line: plain(cells[0]), said: plain(cells[3]) })) };
}

const NOT_READ = { items: [], gatesAt: 0, headAt: 0, reviewAt: 0, reviewLines: new Map(), uiAt: 0, ui: [] };

/** A report's reading with its asked rows, its UI rows and the lines of its review by line, for the cockpit's check (check.mjs). */
export function readReport(text) {
  const rows = linesOf(text);
  const at = headingAt(rows, 'Asked items');
  if (at < 0) return { ...NOT_READ, report: { error: 'No "## Asked items" table' }, at: 0 };
  // Only the first table holds the asks: a report may say more in a second one.
  const seen = new Set();
  const items = apartFromLines((tablesIn(section(rows, 'Asked items'))[0] ?? []).map(row => askedRow({ ...row, at: at + 1 + row.at }, seen)));
  if (items.every(one => one.row.n === null)) return { ...NOT_READ, report: { error: 'No "## Asked items" table' }, at, items };
  const gates = { pass: 0, fail: 0, ci: 0, none: 0 };
  const gateRows = tablesIn(section(rows, 'Gates') ?? []).flat().map(({ cells }) => gateRow(cells));
  for (const { result } of gateRows) gates[result === 'doubt' ? 'fail' : result] += 1;
  const head = headOf(rows);
  const reviewLines = new Map(REVIEW_LINES.map(name => [name, saidBehind(rows, name)]));
  const report = { rows: items.map(one => one.row), unread: items.filter(one => one.unread !== null).map(one => one.row.label), gates, gateRows: gateRows.filter(one => one.result !== 'none'), head: head.commit, review: reviewOf(reviewLines) };
  return { report, at, items, gatesAt: Math.max(0, headingAt(rows, 'Gates')), headAt: head.at, reviewAt: Math.max(0, headingAt(rows, 'Review')), reviewLines, ...uiRows(rows) };
}

/** A report's reading: its asked rows by result, the labels of those that do not read, its gates by what came of them. */
export const parseReport = text => readReport(text).report;

/** The asks of a plan that a report has no row for. */
export function asksWithoutRow(askNumbers, report) {
  const answered = new Set(report.rows.map(row => row.n));
  return askNumbers.filter(n => !answered.has(n));
}

/** Why a report with nothing open in its rows still leaves its plan open, in the words the Plans card shows. */
export function reportProblems(report, askNumbers) {
  const missing = asksWithoutRow(askNumbers, report);
  return [...(missing.length === 0 ? [] : [`No row for ${missing.length === 1 ? 'ask' : 'asks'} ${missing.join(', ')}`]), ...(hasGates(report) ? [] : ['No gate read'])];
}

/** Whether a report says what came of the gates: a row for one, or one that says there is none. */
export const hasGates = ({ gates }) => gates.pass + gates.fail + gates.ci + gates.none > 0;

/** The counts of a report. `finished` is its asked rows alone, all done and checked. */
export function reportSummary(report) {
  const count = result => report.rows.filter(row => row.result === result).length;
  const { pass, fail, ci } = report.gates;
  const summary = {
    done: count('done and checked'),
    notVerified: count('not verified'),
    gap: count('gap'),
    total: report.rows.length,
    gatesPass: pass,
    gatesOnCi: ci,
    gatesTotal: pass + fail + ci,
  };
  return { ...summary, finished: summary.total > 0 && summary.notVerified === 0 && summary.gap === 0 };
}

/**
 * Whether a plan is over: its Closed line has its date, or its report is clean
 * (plan 2026-12-20-1946-cockpit-bugs, D2): a row for every ask, each read and
 * done and checked, and every gate passed or said to be none.
 */
export function isClosed(plan, report) {
  if (plan.closed !== null) return true;
  // A plan in a worktree stays open until it lands: Close takes its Worktree line out (plan 2026-12-21-2012-worktrees, D3).
  if (plan.worktree !== null) return false;
  return isToLand(plan) ? plan.landed !== null : isClean(plan, report);
}

/** Whether a plan's branch has to land before the plan is over: dforge made the branch, and its line says a merge or a pull request (plan 2026-12-22-0422-runs-to-the-end, D11). */
export const isToLand = plan => (plan.from ?? null) !== null && (plan.landsBy === 'merge' || plan.landsBy === 'pull request');

function isClean(plan, report) {
  if (report === null || 'error' in report) return false;
  const { finished, gatesPass, gatesTotal } = reportSummary(report);
  return finished && report.unread.length === 0 && asksWithoutRow(plan.askNumbers, report).length === 0 && hasGates(report) && gatesPass === gatesTotal;
}

/** Whether a plan's work is over: closed, or its report clean, a Worktree line or not (D3): a run's record and line go then. */
export const isOver = (plan, report) => plan.closed !== null || isClean(plan, report);

/**
 * What a plan built in a worktree offers for its landing (D3, D4): 'land' for
 * Merge and Pull request, 'pull request' while one is open and not merged,
 * null for none. `main` is the main checkout's copy, `live` the worktree's,
 * `report` the live copy's; `track` is trackFrom's of `dforge/<piece>`. A
 * pull request is open when the live copy lost its Worktree line, the main
 * copy has it, and the branch is pushed: an upstream it is not ahead of, or
 * one the remote deleted. Read from the files and git, so every profile sees the same.
 */
export function landingState(main, live, report, track) {
  if (main === null || live === null || main.worktree === null || main.landed !== null) return null;
  if (report === null || 'error' in report) return null;
  const isPushed = Boolean(track?.upstream) && (track.isGone || track.ahead === 0);
  return live.worktree === null && isPushed ? 'pull request' : 'land';
}

// The head lines that dforge writes by itself, into one copy of a plan or both.
const OWN_LINE = /^\*\*(?:Design|Panel|Approved|Closed|Landed|Branch|From|Worktree|Landing|Lands by|Pull request|Takes|Where|Run|Stacked on|Status|Plan)\b/i;
// What a build puts another line in the place of: a hint of the template's, "None yet."
const NO_WORDS = /^(?:<.*>|(?:- )?none\b.{0,10}|\S*)$/i;
// The worktree's folder in a path into the plan's: its making writes each of them anew in its copy.
const TREE = /[\\/]\.claude[\\/]worktrees[\\/][^\\/\s]+(?=[\\/]docs[\\/]dforge[\\/])/g;
// A line without that, its tick and its spare spaces, and the words it is known by when it was changed: its label, else the first three.
const plainLine = line => line.trim().replace(/^([-*]|\d+\.)\s+\[[ x]\]\s+/i, '$1 ').replace(TREE, '').replace(/\s+/g, ' ');
const leadOf = line => /^.{1,40}?:(?= |$)/.exec(line)?.[0] ?? line.split(' ', 3).join(' ');
// An entry of the Log: it is added, and stands in no other line's place.
const ENTRY = /^[-*] \d{4}-\d\d-\d\d\b/;
// The asks of a head line stand each in a row of its own, as those of a list do.
const splitAsks = line => (/^\*\*Asked\b/i.test(line) ? line.split(/\s+(?=\d{1,3}\. )/) : [line]);

/**
 * What the main checkout's copy of a plan says more than the live one that a
 * worktree builds (plan 2026-12-22-2352-removing-pressing-showing, D6): the
 * owner wrote it into the copy they had open. A line counts that the live plan
 * has nowhere, however it is wrapped there, and no changed one in its place,
 * for a build ticks, marks and rewords, but never an ask or an entry of the
 * Log; of one that goes on where a live line ends, what is added. dforge's own
 * head lines do not count.
 */
export function ownersLines(main, live) {
  const [here, there] = [main, live].map(text => lines(text).flatMap(splitAsks).map(plainLine).filter(Boolean));
  const asks = new Set([...lines(main).flatMap(line => splitAsks(line).slice(1)), ...(section(lines(main), 'Asked') ?? [])].map(plainLine));
  const [all, base] = [there, here].map(rows => rows.join(' '));
  const changed = new Set(there.filter(line => !base.includes(line) && !ENTRY.test(line)).map(leadOf));
  return here.flatMap(line => {
    if (all.includes(line) || OWN_LINE.test(line) || NO_WORDS.test(line)) return [];
    const [from] = there.filter(one => one.includes(' ') && line.startsWith(one) && /^[^\p{L}\p{N}]/u.test(line.slice(one.length))).sort((a, b) => b.length - a.length);
    if (from !== undefined) return [line.slice(from.length).trim()];
    return changed.has(leadOf(line)) && !asks.has(line) ? [] : [line];
  });
}

/**
 * The landed worktrees to remove (D7): each `.claude/worktrees/<piece>` of the
 * main checkout, the first of `worktrees`, on `dforge/<piece>`, whose piece is
 * in `landed`, the pieces whose plan here has a Landed line.
 */
export function toRemove(worktrees, landed) {
  const [main, ...rest] = worktrees;
  if (main === undefined) return [];
  const pieces = new Set(landed);
  return rest.flatMap(({ folder, branch }) => {
    const piece = slashed(folder).split('/').pop();
    const isOwn = folderKey(folder) === folderKey(`${slashed(main.folder)}/.claude/worktrees/${piece}`);
    return isOwn && branch === `dforge/${piece}` && pieces.has(piece) ? [{ piece, folder: slashed(folder), branch }] : [];
  });
}

/**
 * The switcher's order of the open plans (UX-1): plans with a handoff note (newest note first),
 * then plans with no report (newest first), then the rest.
 */
export function planOrder(plans) {
  const rank = plan => (plan.noteMtimeMs !== undefined ? 0 : plan.report == null ? 1 : 2);
  const time = plan => plan.noteMtimeMs ?? plan.mtimeMs;
  return [...plans].sort((a, b) => rank(a) - rank(b) || time(b) - time(a)).map(plan => plan.path);
}

/**
 * Whether a plan is being built or verified: approved and not closed, with no
 * report yet, and a phase marked or a handoff note beside it.
 */
export function isInFlight(plan, report, hasNote) {
  if (plan.approved === null || plan.closed !== null || report !== null) return false;
  return hasNote || plan.marked;
}

/** The choices an auto run took for the owner, from the plan's Log: each one's number and the option's name. */
export function choicesOf(text) {
  const byNumber = new Map();
  for (const line of section(linesOf(text), 'Log') ?? []) {
    const match = /\bOwner choice (\d+) \(/.exec(line);
    const from = match === null ? 0 : match.index + match[0].length;
    const end = match === null ? -1 : line.indexOf('):', from);
    if (end >= 0) byNumber.set(Number(match[1]), line.slice(from, end).trim());
  }
  return [...byNumber].map(([n, name]) => ({ n, name })).sort((a, b) => a.n - b.n);
}

const NOTE_ENDING = 'handoff.md';
const NAME_LENGTH = 200;

// The folder named right before the name at `index`: null for none, or one a
// variable is part of; undefined for a glob.
function folderBefore(text, index) {
  if (!/[\\/]/.test(text[index - 1] ?? '')) return null;
  let from = index - 1;
  while (from > 0 && index - from <= NAME_LENGTH && /[\w.-]/.test(text[from - 1])) from -= 1;
  const folder = text.slice(from, index - 1);
  const before = text[from - 1] ?? '';
  if (/[*?]/.test(before)) return undefined;
  return /[$})%]/.test(before) || /^\.*$/.test(folder) ? null : folder;
}

/**
 * The handoff notes a call's input names, each with the folder it is named in,
 * null when that is not known. `isEnd`: a variable, or the end of an
 * expression, stands right before the name, or the name is cut, so that only
 * its end is known. A name behind a glob is none.
 */
export function noteNames(text) {
  const found = [];
  for (const { 0: word, index } of text.matchAll(/[\w.-]+/g)) {
    const at = word.toLowerCase().lastIndexOf(NOTE_ENDING);
    const before = text[index - 1] ?? '';
    if (at < 0 || before === '*') continue;
    // `$DAY-export.handoff.md`: what follows the variable's name.
    const variable = before === '$' ? Math.min(/^\w*/.exec(word)[0].length, at) : 0;
    const name = word.slice(variable, at + NOTE_ENDING.length);
    const isCut = name.length > NAME_LENGTH;
    const isEnd = variable > 0 || /[})%]/.test(before) || /^[.-]/.test(name) || isCut;
    const folder = folderBefore(text, index);
    if (folder !== undefined) found.push({ folder, name: isCut ? name.slice(-NAME_LENGTH) : name, isEnd });
  }
  return found;
}

// The names every piece's notes have: their folder tells them apart (D19). HANDOFF.md, the one at the root, is none of them.
const SHARED = ['handoff.md', 'questions.handoff.md'];

// How surely `named`, one of noteNames', is the note at `path`: 'whole', 'part' when its folder or the start of its name is not known, or null.
function fit(named, path) {
  const [name, folder = ''] = path.split(/[\\/]/).reverse();
  const isSame = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (named.isEnd) return name.toLowerCase().endsWith(named.name.toLowerCase()) ? 'part' : null;
  if (!SHARED.includes(name)) return isSame(named.name, name) && !SHARED.includes(named.name) ? 'whole' : null;
  if (named.name !== name) return null;
  if (named.folder === null) return 'part';
  return isSame(named.folder, folder) ? 'whole' : null;
}

/** Whether a text names the note at `path` by all that tells it from others. */
export const namesNote = (text, path) => noteNames(text).some(one => fit(one, path) === 'whole');

/**
 * Of the `fresh` notes the one these `names` mean (D19): the newest that is
 * named whole, else the only one that a part fits. Null for none.
 */
export function namedNote(fresh, names) {
  const fits = how => fresh.filter(note => names.some(one => fit(one, note.path) === how)).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const parts = fits('part');
  return fits('whole')[0] ?? (parts.length === 1 ? parts[0] : null);
}
