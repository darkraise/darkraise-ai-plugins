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

// The sessions of `## Sessions`: its table, else its first line, `Session 1: phases 1-2 · Session 2: Verify`.
function parseSessions(body) {
  const line = body?.find(row => row.trim() !== '');
  if (line === undefined) return [];
  const parts = sessionsTable(body) ?? beforeDash(line).split('·').flatMap(part => {
    const match = /Session (\d+):([^]*)$/.exec(part);
    return match ? [{ k: Number(match[1]), what: match[2] }] : [];
  });
  let room = PHASES_READ;
  return parts.map(({ k, what }) => {
    const phases = /verify/i.test(what) ? 'verify' : phaseNumbers(what, room);
    if (phases !== 'verify') room -= phases.length;
    return { k, phases };
  });
}

/** The plan problem of a `## Sessions` with text and no session read: the cockpit counts one session a phase. */
export const SESSIONS_NOT_READ = '"## Sessions" not read: one session a phase';

/** Everything the Plans card reads from a plan. */
export function parsePlan(text) {
  const rows = lines(text);
  const title = rows.find(line => line.startsWith('# '))?.slice(2).trim() ?? '';
  const phases = parsePhases(rows);
  const problems = phases === null ? ['No "## Phases" heading: phases not shown.'] : [];
  const sessionRows = section(rows, 'Sessions');
  const sessions = parseSessions(sessionRows);
  if (sessions.length === 0 && (sessionRows ?? []).some(row => row.trim() !== '')) problems.push(SESSIONS_NOT_READ);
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
    branch: parseBranch(field(top, 'Branch')),
    phases,
    marked: isMarked(phases),
    sessions,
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

/**
 * What a plan's path says of its piece (D7, D11): its name, as the owner says
 * it, its folder, and where its note and report go. The name is the folder's,
 * or in the older layout the file's without its ending.
 */
export function placeOf(path) {
  const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
  if (folder.startsWith(`${WORK_FOLDER}/`)) return { name: folder.slice(WORK_FOLDER.length + 1), folder, note: `${folder}/handoff.md`, report: `${folder}/verify.md`, isOld: false };
  const stem = path.replace(/\.md$/, '');
  return { name: stem.split('/').pop(), folder, note: `${stem}.handoff.md`, report: `${stem}.verify.md`, isOld: true };
}

/** The name of a plan's piece of work. */
export const pieceName = path => placeOf(path).name;

/**
 * The pieces of work in these folders (D23): one for each folder in work/,
 * its `plan` null while there is none, and one for each plan in plans/. A
 * listing's `heads` holds the text of its Markdown files, by name. A folder in
 * plans/ is no place of dforge's: only its note counts (notesIn).
 */
export function piecesIn(listings) {
  return listings.flatMap(({ folder, files, heads = {} }) => {
    if (folder.startsWith(`${PLANS_FOLDER}/`)) return [];
    const times = new Map(files.map(one => [one.name, one.mtimeMs]));
    const at = name => (times.has(name) ? { path: `${folder}/${name}`, mtimeMs: times.get(name) } : null);
    const isPlanFile = name => isPlan(name, heads[name] ?? '');
    if (folder.startsWith(`${WORK_FOLDER}/`)) {
      const plan = isPlanFile('plan.md') ? at('plan.md') : null;
      return [{ name: folder.slice(WORK_FOLDER.length + 1), plan, note: at('handoff.md'), report: at('verify.md'), isOld: false }];
    }
    const names = [...times.keys()];
    return names.filter(isPlanFile).map(name => {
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
  const found = sessions.find(one => (current === 'built' ? one.phases === 'verify' : Array.isArray(one.phases) && one.phases.includes(current)));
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
  const line = /^\*\*Where:\*\*(.*)$/m.exec(text ?? '')?.[1] ?? '';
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
  const folder = where.folder ?? (plan?.branch == null ? (plan?.folder ?? null) : null);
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
  const given = found[1].replace(/\\/g, '/');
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
