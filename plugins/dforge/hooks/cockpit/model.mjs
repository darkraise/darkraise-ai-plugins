// What the cockpit reads from a dforge plan, its handoff note and its
// verification report. Pure: no engine, no files; the mod hands it text.

/** Where dforge keeps its plans, under the repository root: fixed by the plugin. */
export const PLANS_FOLDER = 'docs/dforge/plans';

// A byte-order mark, which some Windows editors write, is not part of the first line.
const lines = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
// An item starts its line with -, * or 1.; an indented one belongs to the item above it.
const item = line => /^(?:[-*]|\d+\.)\s+([^]*)$/.exec(line)?.[1];
// A field nobody has filled yet: empty, a dash, or the template's hint, which a model may write without its <>.
const isPlaceholder = value => /^[-–—]?$/.test(value) || /^<[^>]*>$/.test(value) || /^filled (after|at|when)\b/i.test(value);

// A pattern that starts anew at every character of a long run takes the square
// of its length, and a plan is any text: these readers pass over a line once.
function withoutSlashes(path) {
  let end = path.length;
  while (path[end - 1] === '/') end -= 1;
  return path.slice(0, end);
}

// The value after a `**Field:**` line's label, or null when the line is missing.
function field(rows, name) {
  const prefix = `**${name}:**`;
  const row = rows.find(line => line.startsWith(prefix));
  return row === undefined ? null : row.slice(prefix.length).trim();
}

// The lines under a `## heading`, up to the next `## `; null when it is missing.
function section(rows, heading) {
  const at = rows.findIndex(line => line.trim() === `## ${heading}`);
  if (at < 0) return null;
  const end = rows.findIndex((line, index) => index > at && /^## /.test(line));
  return rows.slice(at + 1, end < 0 ? rows.length : end);
}

// What tells a plan or a report apart is in its first lines: only this much of a file is split.
const HEAD = 4000;

/** Whether a file is a dforge plan: Markdown, not a note, report or mockup, with an Asked line near its top. */
export function isPlan(name, head) {
  if (!name.endsWith('.md') || /\.(handoff|verify|mockups)\.md$/.test(name)) return false;
  return lines(head.slice(0, HEAD)).slice(0, 20).some(line => line.startsWith('**Asked:**'));
}

// Asks are numbered 1., 2., … in the owner's words: counting them in sequence
// keeps "Node 22." from reading as a 22nd ask.
function countAsks(rows) {
  const at = rows.findIndex(line => line.startsWith('**Asked:**'));
  if (at < 0) return 0;
  const parts = [rows[at].slice('**Asked:**'.length)];
  for (const line of rows.slice(at + 1)) {
    if (line.trim() === '' || line.startsWith('**')) break;
    parts.push(line);
  }
  let n = 0;
  let from = 0;
  for (const match of ` ${parts.join(' ')}`.matchAll(/\s(\d+)\.(?=\s)/g)) {
    if (match.index < from || match[1] !== String(n + 1)) continue;
    n += 1;
    // The space after the number is its own: the next number has another before it.
    from = match.index + match[0].length + 1;
  }
  return n;
}

function parsePanel(value) {
  if (value === null || isPlaceholder(value)) return null;
  const match = /(?<!\d)(\d+) confirmed and fixed, (\d+) refuted/.exec(value);
  return match ? { confirmed: Number(match[1]), refuted: Number(match[2]) } : 'done';
}

function parseApproved(value) {
  if (value === null || isPlaceholder(value)) return null;
  return /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? value;
}

// The line that closes a plan: its date and why; null when the plan is open.
function parseClosed(value) {
  if (value === null || isPlaceholder(value)) return null;
  const match = /^(\d{4}-\d{2}-\d{2})\s*(?:[—–-]+\s*)?([^]*)$/.exec(value);
  return match ? { date: match[1], why: match[2] } : { date: null, why: value };
}

// The folder a plan is built in, from the main checkout; null when it is built in place.
function parseWorktree(value) {
  const path = withoutSlashes((value ?? '').replace(/^`|`$/g, '').replace(/\\/g, '/'));
  return isPlaceholder(path) ? null : path;
}

const DONE = '(done)';

// A heading's name and its `(building …)` mark; the mark is null when there is none.
function buildingMark(heading) {
  const at = heading.endsWith(')') ? heading.lastIndexOf('(') : -1;
  const mark = at < 0 ? null : /^building(?: from ([^()]*))?$/.exec(heading.slice(at + 1, -1));
  return mark === null ? { name: heading, mark } : { name: heading.slice(0, at).trimEnd(), mark };
}

// A phase's heading carries its state after its name: building, with the commit it started from, then done.
function parsePhases(rows) {
  const body = section(rows, 'Phases');
  if (body === null) return null;
  return body.flatMap(line => {
    const match = /^### Phase (\d+):(.*)$/.exec(line);
    if (!match) return [];
    const heading = match[2].trim();
    const done = heading.endsWith(DONE);
    const { name, mark } = buildingMark(done ? heading.slice(0, -DONE.length).trimEnd() : heading);
    const from = /^[0-9a-f]{7,40}$/.exec(mark?.[1] ?? '')?.[0] ?? true;
    return [{ n: Number(match[1]), name, done, building: done || mark === null ? null : from }];
  });
}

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
      const range = /\s*-\s*(\d+)/y;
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

// A Sessions line up to the dash after its last session, the first one with a space before it.
function beforeDash(line) {
  for (let at = line.indexOf('—'); at >= 0; at = line.indexOf('—', at + 1)) if (/\s/.test(line[at - 1] ?? '')) return line.slice(0, at).trimEnd();
  return line;
}

function parseSessions(rows) {
  const body = section(rows, 'Sessions');
  const line = body?.find(row => row.trim() !== '');
  if (line === undefined) return [];
  let room = PHASES_READ;
  return beforeDash(line).split('·').flatMap(part => {
    const match = /Session (\d+):([^]*)$/.exec(part);
    if (!match) return [];
    const phases = /verify/i.test(match[2]) ? 'verify' : phaseNumbers(match[2], room);
    if (phases !== 'verify') room -= phases.length;
    return [{ k: Number(match[1]), phases, parallel: /\bin parallel\b/i.test(match[2]) }];
  });
}

/** Everything the Plans card reads from a plan. */
export function parsePlan(text) {
  const rows = lines(text);
  const title = rows.find(line => line.startsWith('# '))?.slice(2).trim() ?? '';
  const phases = parsePhases(rows);
  const problems = phases === null ? ['No "## Phases" heading: phases not shown.'] : [];
  // A plan's fields stand above its first section; the same words further down are its text.
  const body = rows.findIndex(line => /^## /.test(line));
  const top = body < 0 ? rows : rows.slice(0, body);
  return {
    title,
    asks: countAsks(rows),
    panel: parsePanel(field(top, 'Panel')),
    approved: parseApproved(field(top, 'Approved')),
    closed: parseClosed(field(top, 'Closed')),
    worktree: parseWorktree(field(top, 'Worktree')),
    phases,
    marked: isMarked(phases),
    sessions: parseSessions(rows),
    problems,
  };
}

// Whether the build has said anything of the phases yet.
const isMarked = phases => (phases ?? []).some(phase => phase.done || phase.building !== null);

/** The phases marked building. */
export const buildingPhases = phases => (phases ?? []).filter(phase => phase.building !== null).map(phase => phase.n);

/** The phases in hand: those marked building, else the first not done; none when all are done or none is marked. */
export function currentPhases(phases) {
  if (!isMarked(phases)) return [];
  const building = buildingPhases(phases);
  return building.length > 0 ? building : phases.filter(phase => !phase.done).slice(0, 1).map(phase => phase.n);
}

/** The first phase in hand, 'built' when all are done, null when none is marked or there are none. */
export function currentPhase(phases) {
  return isMarked(phases) ? (currentPhases(phases)[0] ?? 'built') : null;
}

/** Phases as words: "phase 3", "phases 2-4", "phases 2, 4". */
export function phaseWords(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  if (sorted.length === 1) return `phase ${sorted[0]}`;
  const isRun = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return isRun ? `phases ${sorted[0]}-${sorted[sorted.length - 1]}` : `phases ${sorted.join(', ')}`;
}

/** A plan's name, as the owner says it: its file's, without the folder and the ending. */
export const planName = path => path.split('/').pop().replace(/\.md$/, '');

const slashed = path => withoutSlashes(path.replace(/\\/g, '/'));
// Windows spells one folder in more than one case.
const folderKey = path => (/^[A-Za-z]:/.test(path) ? slashed(path).toLowerCase() : slashed(path));

/** The folder a plan's Worktree line names, under the main checkout. */
export const worktreeFolder = (plan, mainRoot) => `${slashed(mainRoot)}/${plan.worktree.replace(/^(\.\/)+/, '')}`;

/**
 * Where a plan is built, seen from the checkout at `root` (D16): 'here',
 * 'elsewhere' in its worktree, or 'gone' when that is no checkout any more,
 * `isThere` being whether `<folder>/.git` exists.
 */
export function standsIn(plan, root, mainRoot, isThere) {
  if (plan.worktree === null) return 'here';
  if (!isThere) return 'gone';
  return folderKey(worktreeFolder(plan, mainRoot)) === folderKey(root) ? 'here' : 'elsewhere';
}

/** The session that holds the current phase, or the Verify session once every phase is built. */
export function sessionOf(sessions, current) {
  if (current === null || sessions.length === 0) return null;
  const found = sessions.find(one => (current === 'built' ? one.phases === 'verify' : Array.isArray(one.phases) && one.phases.includes(current)));
  return found ? { ...found, of: sessions.length } : null;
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
    return lines(head.slice(0, HEAD)).some(line => line.startsWith('**Plan:**') && line.includes(planName));
  }) ?? null;
}

function tableRows(rows) {
  return rows
    .filter(line => line.trim().startsWith('|'))
    .map(line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()))
    .filter(cells => !cells.every(cell => /^:?-+:?$/.test(cell)))
    .slice(1);
}

// A gate's result, out of the code or bold it may be in: passed, left to CI,
// or anything else, which is no pass; null for a row that says there is none.
function gateResult([name = '', , result = '']) {
  const said = result.replace(/^[`*_]+/, '');
  if (/^(none|n\/a)\b/i.test(said) || (said === '' && /^(none|n\/a)\b/i.test(name))) return null;
  return /^pass/i.test(said) ? 'pass' : /^on CI\b/i.test(said) ? 'ci' : 'fail';
}

/** A report's reading: its asked rows by result, its gates by what came of them. */
export function parseReport(text) {
  const rows = lines(text);
  const asked = section(rows, 'Asked items');
  if (asked === null) return { error: 'No "## Asked items" table' };
  const results = ['done and checked', 'not verified', 'gap'];
  const items = tableRows(asked).flatMap(cells => {
    const result = results.find(one => cells[2]?.toLowerCase().startsWith(one));
    return result && /^\d+$/.test(cells[0]) ? [{ n: Number(cells[0]), asked: cells[1], result }] : [];
  });
  const gates = { pass: 0, fail: 0, ci: 0 };
  for (const result of tableRows(section(rows, 'Gates') ?? []).map(gateResult)) if (result !== null) gates[result] += 1;
  return { rows: items, gates };
}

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
 * Whether a plan is over: its Closed line is filled, or its report is clean,
 * with every asked row done and checked and every gate passed.
 */
export function isClosed(plan, report) {
  if (plan.closed !== null) return true;
  if (report === null || 'error' in report) return false;
  const { finished, gatesPass, gatesTotal } = reportSummary(report);
  return finished && gatesPass === gatesTotal;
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
  for (const line of section(lines(text), 'Log') ?? []) {
    const match = /\bOwner choice (\d+) \(/.exec(line);
    const from = match === null ? 0 : match.index + match[0].length;
    const end = match === null ? -1 : line.indexOf('):', from);
    if (end >= 0) byNumber.set(Number(match[1]), line.slice(from, end).trim());
  }
  return [...byNumber].map(([n, name]) => ({ n, name })).sort((a, b) => a.n - b.n);
}

const NOTE_ENDING = 'handoff.md';
const NAME_LENGTH = 200;

/**
 * The handoff notes a call's input names. `isEnd`: a variable, or the end of an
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
    found.push({ name: isCut ? name.slice(-NAME_LENGTH) : name, isEnd });
  }
  return found;
}
