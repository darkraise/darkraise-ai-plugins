// What the model is told after it writes a plan, a design, a report or a list
// of deferred items that the cockpit does not read whole (plan
// 2026-12-20-1946-cockpit-bugs, D3): each problem with its line and the right
// form. Pure: the mod hands it the text.
import { KINDS as ITEM_KINDS, isItemHead, readItems, takesOf } from './deferred.mjs';
import { approvalLines, approvalsOf, cutTo, neverLands, ranElsewhere, stepKey } from './landing.mjs';
import { PLANS_FOLDER, REVIEW_LINES, WORK_FOLDER, asksWithoutPart, codeSpans, fieldAt, gatesUnreadIn, gatesWithoutRow, hasGates, headingAt, isReadByNobody, isSameCommit, isToLand, linesOf, needsIn, phaseWords, readPlan, readReport, reportProblems, section } from './model.mjs';

const KINDS = { 'plan.md': 'plan', 'design.md': 'design', 'verify.md': 'verify', 'deferred.md': 'deferred' };

/** What a file is, by its path from the repository root: 'plan', 'design', 'verify' or 'deferred' in a folder of its own; null for any other. */
export function kindOf(path) {
  const parent = [WORK_FOLDER, PLANS_FOLDER].find(one => path.startsWith(`${one}/`));
  const [, name, ...rest] = parent === undefined ? [] : path.slice(parent.length + 1).split('/');
  return name !== undefined && rest.length === 0 && Object.hasOwn(KINDS, name) ? KINDS[name] : null;
}

// The right form of what the reader says it did not read, by the start of its words.
const FORMS = [
  ['"**Approved:**"', 'begin it with the date: "**Approved:** 2026-12-20"'],
  ['"**Closed:**"', 'begin it with the date: "**Closed:** 2026-12-20 — why"'],
  ['No "## Phases"', 'write "## Phases", and under it "### Phase 1: <name>"'],
  ['"## Sessions"', 'write "Session 1: phases 1-2 · Session 2: Verify"'],
];
const withForm = words => {
  const form = FORMS.find(([start]) => words.startsWith(start))?.[1];
  return form === undefined ? words : `${words.replace(/\.$/, '')}; ${form}`;
};

const FIELDS = ['Asked', 'Design', 'Panel', 'Approved', 'Closed', 'Branch', 'From', 'Worktree', 'Lands by', 'Takes'];
const LABEL = new RegExp(`^(?:#+\\s|[-*_]|\\s)*(${FIELDS.join('|')})\\**_*\\s?:`, 'i');

// Asked may hold in brackets what its owner changed, which the reader takes on purpose.
const isNoted = line => /^\*\*Asked \([^)*]{1,200}\):\*\*/.test(line);

// The fields above the first section (`top`) whose label is not in its one right form, read or not; `fields`: those read there.
function labelProblems(top, fields) {
  // The first line of each label in any form, in one pass: a label has its colon, a line without one is none.
  const labelled = new Map();
  top.forEach((line, at) => {
    const name = line.includes(':') ? LABEL.exec(line)?.[1].toLowerCase() : undefined;
    if (name !== undefined && !labelled.has(name)) labelled.set(name, at);
  });
  return FIELDS.flatMap(name => {
    const read = fields.get(name)?.at;
    const at = read ?? labelled.get(name.toLowerCase()) ?? -1;
    if (at < 0 || top[at].startsWith(`**${name}:**`) || (name === 'Asked' && isNoted(top[at]))) return [];
    return [{ at, words: `${read === undefined ? 'a label that is not read' : 'a label in another form'}: write "**${name}:**" at the start of the line` }];
  });
}

const PHASE = /^#{1,6}\s+Phase\s+(\d+)/i;
// A heading that ends as if it had a mark: a mark's words in brackets or behind a dash, or a tick, with a commit after them or not.
const MARK = /(?:\((?:done|built|finished|completed?|in progress|deferred|building)\b[^()]*\)|\s[—–-]+\s*[*_`]*(?:done|built|finished|completed?|in progress|deferred))[^\p{L}]*(?:[0-9a-f]{7,40}\W*)?$|[✓✔✅☑]\W*$/iu;
const MARK_READ = 200;

// The marks that nobody reads: such a phase counts as not begun (plan 2026-12-22-2350-what-lands, D11).
function markProblems(rows, phases) {
  if (phases === null) return [];
  const start = headingAt(rows, 'Phases') + 1;
  const heads = section(rows, 'Phases').flatMap((line, i) => (/^### Phase \d+:/.test(line) ? [{ line, at: start + i }] : []));
  return heads.flatMap(({ line, at }, k) => {
    const { n, done, building, deferred } = phases[k];
    if (done || building !== null || deferred !== undefined || !MARK.test(line.slice(-MARK_READ))) return [];
    return [{ at, words: `a mark that is not read, so phase ${n} counts as not begun: end its heading with "(done)", "(deferred 1)" or "(building from <sha7>)"` }];
  });
}

function phaseProblems(rows, phases) {
  const wrong = rows.flatMap((line, at) => {
    const n = line[0] === '#' ? PHASE.exec(line)?.[1] : undefined;
    return n === undefined || /^### Phase \d+:/.test(line) ? [] : [{ at, words: `a phase that is not read: write "### Phase ${n}: <name>", its number a whole one` }];
  });
  const isEmpty = phases !== null && phases.length === 0 && section(rows, 'Phases').some(line => line.trim() !== '');
  if (wrong.length > 0 || !isEmpty) return phases === null ? [] : wrong;
  return [{ at: headingAt(rows, 'Phases'), words: 'No phase read under "## Phases": write "### Phase 1: <name>"' }];
}

// The Needs lines that name no phase of the plan (plan 2026-12-22-0422-runs-to-the-end, D15).
function needsProblems(rows, phases) {
  if (phases === null) return [];
  const numbers = new Set(phases.map(phase => phase.n));
  const start = headingAt(rows, 'Phases') + 1;
  let isIn = false;
  return section(rows, 'Phases').flatMap((line, i) => {
    isIn ||= line.startsWith('### Phase ');
    const needs = isIn ? needsIn(line) : null;
    if (needs === null || (needs.phases !== null && needs.phases.every(n => numbers.has(n)))) return [];
    return [{ at: start + i, words: `"Needs: ${needs.said}" names no phase of this plan: write "Needs: phases 1, 3" or "Needs: none"` }];
  });
}

// What a Takes line names that is no item. `known`: the numbers of each list by its piece; null when they were not read.
function takesProblems(fields, known) {
  const line = fields.get('Takes');
  if (line === undefined) return [];
  const { takes, unread } = takesOf(line.value);
  const missing = known === null ? [] : takes.flatMap(({ piece, items }) => items.filter(n => !known.get(piece)?.includes(n)).map(n => `${piece} ${n}`));
  return [...unread, ...missing].map(said => ({ at: line.at, words: `"**Takes:**" names no item with "${said}": write "**Takes:** <the plan's folder name> 1, 3"` }));
}

// A From line that nobody can read counts as none: the plan would close as one that is built on a branch of the owner's.
function fromProblems(fields, { from, closed, landed }) {
  const line = fields.get('From');
  if (line === undefined || from !== null || closed !== null || landed !== null || /^[-–—]?$/.test(line.value)) return [];
  return [{ at: line.at, words: `"**From:** ${cutTo(line.value, SAID)}" is not read, and nothing of the branch lands: write "**From:** <branch> at <commit>", as main at 1a2b3c4, and nothing behind it; what is built on a branch of the owner's has no such line` }];
}

// The lines of the Gates that name none: a gate there would never be asked for in the report (D8).
const gatesProblems = rows => gatesUnreadIn(rows).map(({ at, said }) => ({ at, words: `"${said}" names no gate: write "- <name>: \`<command>\`", and a note under its gate with spaces before it` }));

const STEP = 'write "1. `<the exact command>`: <what it touches>; at most <how much>"';
// What a hand means by a step: an item of a list, a row of a table, or a command.
const looksLikeStep = line => /^\s*(?:[-*+•]\s|\(?\d+[.)]|\*\*\d|\|)/.test(line) || codeSpans(line).length > 0;

// Whether a second command stands beside the first, with a sign or a word between them that only joins the two.
function isTwo({ text }) {
  const [one, other] = codeSpans(text);
  return other !== undefined && /^(?:[,;+]|&&?|,? ?(?:and|or|(?:and )?then))$/i.test(text.slice(one.to, other.from).replace(/\s+/g, ' ').trim());
}

// What stands under the Approvals and gives no step to count or to refuse: a run would take a rejected command for one that no line names (plan 2026-12-22-2350-what-lands, D11). `isOwnerHere`: a line that gives one step of two is written anew only while they can answer both.
function approvalProblems(text, rows, plan, isOwnerHere) {
  if (plan.closed !== null || plan.landed !== null) return [];
  const start = headingAt(rows, 'Approvals') + 1;
  const lines = section(rows, 'Approvals') ?? [];
  const steps = approvalsOf(text);
  // The template's hint begins with a `<`.
  const isSaid = line => line.trim() !== '' && line[0] !== '<';
  const first = lines.findIndex(isSaid);
  if (first < 0 || (steps.length === 0 && /^\W*(?:none|nothing|n\/a)\b/i.test(lines[first]))) return [];
  if (steps.length === 0) return [{ at: start + first, words: `No step is read under "## Approvals", and a run is held to none: ${STEP}, its number and a full stop first, or "None."` }];
  // A step goes on in the indented lines under it.
  const heads = new Set(steps.map(one => one.at));
  let isIn = false;
  const loose = lines.flatMap((line, i) => {
    isIn = heads.has(start + i) || (isIn && /^\s+\S/.test(line));
    return isIn || !isSaid(line) || !looksLikeStep(line) ? [] : [{ at: start + i, words: `a line of the Approvals that gives no step, and a run is not held to it: ${STEP}, its number and a full stop first` }];
  });
  const isNamed = one => one.command !== null || one.tool !== null;
  const firsts = new Map([...steps].reverse().map(one => [stepKey(one), one]));
  return [
    ...loose,
    ...(isOwnerHere ? approvalLines(text).filter(isTwo) : []).map(({ at, n }) => ({ at, words: `line ${n} of the Approvals names more than one command, and a run is held to the first alone: give each a line of its own` })),
    ...steps.filter(one => !isNamed(one)).map(({ at, n }) => ({ at, words: `line ${n} of the Approvals names no command in backticks, and a run is not held to it: ${STEP}` })),
    ...steps.filter(one => isNamed(one) && firsts.get(stepKey(one)) !== one).map(one => ({ at: one.at, words: `line ${one.n} of the Approvals is line ${firsts.get(stepKey(one)).n} once more, and both count as one: write there how often it runs, "\`${cutTo(one.command ?? one.tool, SAID)}\`, twice:", and take this one out` })),
  ];
}

const ASK = 'ask the owner, never fill it in';

// What only the owner can answer of an approved plan: how its branch lands, unless it is built on a branch of theirs or outside Git, and each step of its Approvals (D15); and, before it is built, that nobody has read it.
function ownerProblems(text, plan, fields, isInGit) {
  if (plan.approved === null || plan.closed !== null || plan.landed !== null) return [];
  const steps = approvalsOf(text).filter(one => one.answer === null).map(one => ({ at: one.at, isOwners: true, words: `line ${one.n} of the Approvals ends in neither "approved" nor "rejected": ${ASK}` }));
  const panel = plan.panel !== null || plan.marked ? [] : [{ at: (fields.get('Panel') ?? fields.get('Approved')).at, isOwners: true, words: 'no reviewer has read this plan: say so to the owner before it is built' }];
  const never = plan.landsBy === null ? null : neverLands(plan);
  if (never !== null) return [{ at: fields.get('Lands by').at, isOwners: true, words: `"**Lands by:** ${plan.landsBy}" lands nothing: ${never}. Ask the owner for a pull request or keep` }, ...steps, ...panel];
  if (!isInGit || plan.landsBy !== null || (plan.branch !== null && plan.from === null)) return [...steps, ...panel];
  const line = fields.get('Lands by');
  return [{ at: (line ?? fields.get('Approved')).at, isOwners: true, words: `${line === undefined ? 'No "**Lands by:**" line, which is merge, pull request or keep' : '"**Lands by:**" is not merge, pull request or keep alone'}: ${ASK}` }, ...steps, ...panel];
}

function planProblems(text, { known, isOwnerHere, isInGit }) {
  const { rows, top, fields, plan, problems } = readPlan(text);
  const labels = labelProblems(top, fields);
  // Asks that go unread for their label are told once, by the label.
  const isLabelled = one => one.words.startsWith('No asks read') && labels.some(label => label.words.includes('**Asked:**'));
  return [...labels, ...problems.filter(one => !isLabelled(one)).map(one => ({ ...one, words: withForm(one.words) })), ...phaseProblems(rows, plan.phases), ...markProblems(rows, plan.phases), ...needsProblems(rows, plan.phases), ...takesProblems(fields, known), ...fromProblems(fields, plan), ...gatesProblems(rows), ...approvalProblems(text, rows, plan, isOwnerHere), ...(isOwnerHere ? ownerProblems(text, plan, fields, isInGit) : [])];
}

function designProblems(text) {
  const { rows, plan } = readPlan(text);
  const problems = [];
  const status = fieldAt(rows, 'Status');
  if (status === null) problems.push({ at: 0, words: 'No "**Status:**" line: write "**Status:** not planned" under the title' });
  else if (!rows[status.at].startsWith('**Status:**')) problems.push({ at: status.at, words: 'a label in another form: write "**Status:**" at the start of the line' });
  if (plan.askNumbers.length === 0) problems.push({ at: Math.max(0, headingAt(rows, 'Asked')), words: 'No asks read: write "## Asked", and under it "1. …", one a line' });
  const left = asksWithoutPart(rows, plan.askNumbers);
  if (left.length > 0) problems.push({ at: headingAt(rows, 'Roadmap'), words: `no part of the roadmap takes ask ${left.join(', ')}: give each to one, or strike it out under "## Asked" with the reason` });
  return problems;
}

const ROW_WORDS = {
  number: ({ row }) => `"${row.label}" names no ask: begin the row with the ask's number`,
  twice: ({ row }) => {
    const name = row.isLine ? /^A\d+/.exec(row.label)[0] : row.n;
    return `a second row "${row.label}": one row an ask, or ${name}a and ${name}b for its parts`;
  },
  result: ({ said }) => `"${said}" is no result: write "done and checked", "not verified" or "gap" alone, the rest under the evidence`,
};

/** How much of a cell is quoted: its right form has to stand behind it. */
const SAID = 50;

// The gates whose cell is in none of the forms there are, and a run of CI for another commit. A plan that lands nothing is not held to what a pass may say behind it.
function gateProblems(plan, report, isLanding) {
  const PASSED = 'write "pass" or "pass, known failures only", with counts in brackets at most, "pass (run <id> on <sha7>)" for CI or "pass on retry: <test>"; the rest goes beside its command';
  const OTHER = 'begin it with "pass", "fail", "not run: <why>" or "on CI"; what more there is to say goes beside its command';
  // The forms are long, and a real report has six such cells.
  const told = new Set();
  const words = ({ name, result, said }) => {
    if (said === '') return `No result for the gate "${name}": write "pass", "fail", "not run: <why>" or "on CI"`;
    const form = result === 'pass' ? PASSED : OTHER;
    const isAgain = told.has(form);
    told.add(form);
    return `"${cutTo(said, SAID)}" for the gate "${name}": ${isAgain ? 'the same' : form}`;
  };
  return [
    ...report.gateRows.filter(row => row.isUnread === true && (isLanding || row.result !== 'pass')).map(words),
    ...(isLanding ? ranElsewhere(plan, report) : []).map(({ name, commit }) => `the gate "${name}" ran on ${commit} and the report is for ${report.head}: read the run of that commit, or write "on CI" until there is one`),
  ];
}

// A screen that is not as approved while its ask reads as done, and a plan with UI lines and no UI row at all (plan 2026-12-22-2350-what-lands, D11). `ui`: the rows there are.
function uiProblems({ uiLines = [] }, report, ui, heading) {
  if (uiLines.length > 0 && ui.length === 0) return [{ at: heading, words: `No row under "## UI", and the plan marks ${uiLines.map(one => one.name).join(', ')} as UI: one row each, with its screenshot, or "tests only: <why>"` }];
  const isDone = n => !report.rows.some(row => row.n === n && row.result !== 'done and checked');
  const asksOf = ({ line }) => {
    const names = line.split(/[^\w-]+/);
    const asks = uiLines.filter(one => names.includes(one.name)).flatMap(one => one.asks);
    return asks.length > 0 ? asks : report.rows.map(row => row.n);
  };
  return ui.filter(row => /^no\b/i.test(row.said) && asksOf(row).every(isDone))
    .map(({ at, line }) => ({ at, words: `"no" for ${line}, and its ask reads "done and checked": fix the screen, or write "gap" there, or "not verified" when only the owner's yes is missing` }));
}

const REVIEWED = '"**Reviewed:** 1a2b3c4 by dforge:judge-opus"';
const REVIEW_FORMS = { Reviewed: REVIEWED, 'Confirmed and not fixed': '"**Confirmed and not fixed:** <each Blocker, High or Medium, or none>"', 'Not confirmed by the review': '"**Not confirmed by the review:** <each ask, or none>"' };

// What the landing reads of the review and does not find (plan 2026-12-22-2350-what-lands, D2, D3). A finding that the report says is left is no fault of its own.
function reviewProblems({ review, head }, lines, heading) {
  const lacks = REVIEW_LINES.filter(name => lines.get(name).said === null);
  const reviewed = lines.get('Reviewed');
  const open = lines.get('Confirmed and not fixed');
  // It names none of the grades that have to be fixed, or begins as if there were none.
  const isLoose = review.open && (/^\W*(?:no|none|nothing)\b/i.test(review.open) || !/\b(?:blocker|high|medium)/i.test(review.open));
  return [
    ...(lacks.length === 0 ? [] : [{ at: heading, words: `missing here, where the review has lines of one form: write what is so, as ${lacks.map(name => REVIEW_FORMS[name]).join(', ')}${review.read === null || review.open === null ? '; without it the branch is kept' : ''}` }]),
    ...(reviewed.said === null || review.read !== null ? [] : [{ at: reviewed.at, words: isReadByNobody(reviewed.said) ? `nobody but its builder has read this change, and so the branch is kept: unless the project's rules want it so, have a reviewer read it (dforge:verifying, §1) and name the commit here, ${REVIEWED}` : `"${cutTo(reviewed.said, SAID)}" names no commit that a reviewer has read: write ${REVIEWED}, the last commit they read to the end, then who they are; without it the branch is kept` }]),
    ...(isLoose ? [{ at: open.at, words: '"**Confirmed and not fixed:**" names each Blocker, High or Medium that is left, with its grade, or says "none", alone; a Low goes on its own line below' }] : []),
    ...(review.read === null || head === null || isSameCommit(review.read, head) ? [] : [{ at: reviewed.at, words: `the review read ${review.read} and the report is for ${head}: have the judge read what came between, once, and name that commit here, or the branch is kept, unless only the default branch was merged in` }]),
  ];
}

const unjudged = n => `item ${n} is "your check", and no judge has confirmed it: at Verify the judge of the review does, as dforge:handoff's deferred.md says; then write "- Judged: dforge:judge-opus"; without it the branch is kept`;

// What the report says against the marks of the plan's phases (plan 2026-12-22-2350-what-lands, D1). `left`: the items beside it, null when they are not known.
function phaseWhy({ phases }, left) {
  const unbuilt = (phases ?? []).filter(phase => !phase.done && phase.deferred === undefined);
  const isUnknown = phase => phase.deferred !== undefined && (phase.deferred.length === 0 || phase.deferred.some(n => !left.some(one => one.n === n)));
  const lost = left === null ? [] : (phases ?? []).filter(isUnknown);
  const named = list => phaseWords(list.map(phase => phase.n));
  return [
    ...(unbuilt.length === 0 ? [] : [`neither "(done)" nor "(deferred <n>)" stands at ${named(unbuilt)} of the plan: build what is missing or set the mark, for the branch is kept until then`]),
    ...(lost.length === 0 ? [] : [`${named(lost)} of the plan left out for an item that deferred.md does not have: write it there, "## <n>. <what>", with that number in the phase's mark`]),
  ];
}

// What a row says against the items beside the report. With the owner here they are asked about it, and no judge is.
function itemWhy({ n, label, result, items = [] }, left, isOwnerHere) {
  const standing = left.filter(one => one.dropped === null);
  if (result === 'done and checked') {
    const open = standing.find(one => !['your check', 'later'].includes(one.kind) && one.affects?.asks.includes(n));
    return open === undefined ? [] : [`row ${label} says "done and checked", and item ${open.n} says that asked ${n} waits for it: one of the two is wrong, and the branch is kept until they agree`];
  }
  const own = result === 'not verified' && !isOwnerHere ? standing.filter(one => items.includes(one.n) && one.kind === 'your check' && one.judged === null) : [];
  return [...items.filter(k => !left.some(one => one.n === k)).map(k => `row ${label} names item ${k}, and deferred.md has no item of that number: write it there, "## ${k}. <what>"`), ...own.map(one => unjudged(one.n))];
}

function verifyProblems(text, plan, left, isOwnerHere) {
  const { report, at, items, gatesAt, headAt, reviewAt, reviewLines, uiAt, ui } = readReport(text);
  const isLanding = plan !== null && isToLand(plan);
  if ('error' in report) return [{ at, words: `${report.error} that can be read: write "| # | Asked | Result | Evidence or what is missing |", one row an ask` }];
  return [
    ...reportProblems(report, plan?.askNumbers ?? []).map(words => (words.startsWith('No gate') ? { at: gatesAt, words: `${words}: under "## Gates" a row for each, or one that says none` } : { at, words })),
    ...(plan === null || !hasGates(report) ? [] : gatesWithoutRow(plan, report)).map(name => ({ at: gatesAt, words: `No row for the gate "${name}": one row a gate of the plan, by the name it has there` })),
    ...(plan === null ? [] : phaseWhy(plan, left)).map(words => ({ at, words })),
    ...(left === null ? [] : items.flatMap(one => itemWhy(one.row, left, isOwnerHere).map(words => ({ at: one.at, words })))),
    ...(plan === null ? [] : uiProblems(plan, report, ui, uiAt)),
    ...gateProblems(plan, report, isLanding).map(words => ({ at: gatesAt, words })),
    // Only a plan that lands is held to these.
    ...(isLanding ? reviewProblems(report, reviewLines, reviewAt) : []),
    ...(isLanding && report.head === null ? [{ at: headAt, words: '"**Head:**" names no commit, and without one the branch does not land: write "**Head:** <sha7>", the commit the gates\' results hold for' }] : []),
    ...items.filter(one => one.unread !== null).map(one => ({ at: one.at, words: ROW_WORDS[one.unread](one) })),
  ];
}

// A heading that begins with a number: a hand meant an item by it.
const NUMBERED = /^#{2,6}\s+\W{0,4}(?:item\s+)?\W{0,2}\d/i;

// An item that is not read is on no list of the owner's (plan 2026-12-22-2350-what-lands, D11).
function itemProblems(text, isOwnerHere) {
  const rows = linesOf(text);
  const items = readItems(text);
  const unread = rows.flatMap((line, at) => (NUMBERED.test(line) && !isItemHead(line) ? [{ at, words: `an item that is not read: write "## ${/\d+/.exec(line)[0]}. <what>", and its lines under it` }] : []));
  const first = rows.findIndex(line => line.trim() !== '' && !/^#\s/.test(line));
  if (items.length + unread.length === 0) return first < 0 || /^\W*(?:none|nothing)\b/i.test(rows[first]) ? [] : [{ at: first, words: 'No item is read here: write "## 1. <what>", one heading an item, and its lines under it' }];
  const isWaitedFor = affects => affects !== null && affects.phases.length + affects.asks.length > 0;
  const firsts = new Map([...items].reverse().map(({ item }) => [item.n, item]));
  const told = item => {
    const { n, kind, affects, judged, dropped } = item;
    return [
      ...(firsts.get(n) !== item ? [`a second item ${n}: number it on from the last, for a number names one item`] : []),
      ...(dropped === null && kind === null ? [`item ${n} has no kind that is read: write "- Kind: ", then one of ${ITEM_KINDS.join(', ')}, alone`] : []),
      ...(dropped === null && kind !== 'later' && affects === null ? [`item ${n} does not say what waits for it: write "- Affects: phases 5, 6; asked 2", "- Affects: asked 2, no later phase" or "- Affects: nothing"`] : []),
      ...(dropped === null && kind === 'your check' && judged === null && isWaitedFor(affects) && !isOwnerHere ? [unjudged(n)] : []),
    ];
  };
  return [...unread, ...items.flatMap(({ at, item }) => told(item).map(words => ({ at, words })))];
}

const LONGEST = 300;

/**
 * What the cockpit does not read of a file, or reads although it is not in its
 * right form, by line from 1. For a report, `plan`: the one it answers, and
 * `items`: those of the deferred.md beside it, each null when it is not known.
 * For a plan, `known`: the items there are, their numbers by the piece whose
 * list holds them. `isOwnerHere`: also the answers a plan lacks, marked
 * `isOwners`, which nobody is told in a run (D15), and no word of a judge that a
 * run needs for what it leaves to them. `isInGit`: a plan outside Git has no
 * branch to land.
 */
export function problemsOf(kind, text, { plan = null, known = null, items = null, isOwnerHere = false, isInGit = true } = {}) {
  const found = kind === 'plan' ? planProblems(text, { known, isOwnerHere, isInGit }) : kind === 'design' ? designProblems(text) : kind === 'deferred' ? itemProblems(text, isOwnerHere) : verifyProblems(text, plan, items, isOwnerHere);
  return found.sort((a, b) => a.at - b.at).map(({ at, words, ...of }) => ({ line: at + 1, words: cutTo(words, LONGEST), ...of }));
}

const SHOWN = 12;

// The first rows of a list of problems under their opening, and how many more there are.
function told(opening, problems) {
  if (problems.length === 0) return [];
  const left = problems.length - SHOWN;
  return [opening, ...problems.slice(0, SHOWN).map(({ line, words }) => `- line ${line}: ${words}`), ...(left > 0 ? [`- and ${left} more`] : [])];
}

/** The note that goes with a Write's result; null when there is nothing to say. */
export function checkWords(path, problems) {
  if (problems.length === 0) return null;
  return [
    ...told(`dforge: the cockpit does not read these lines of ${path} as they stand. Put them right when the file is otherwise done; this is said once.`, problems.filter(one => !one.isOwners)),
    ...told(`dforge: these lines of ${path} wait for the owner's own answer. Ask for them in your next message to the owner; this is said once.`, problems.filter(one => one.isOwners)),
  ].join('\n');
}
