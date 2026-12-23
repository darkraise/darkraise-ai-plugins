// What the model is told after it writes a plan, a design or a report that the
// cockpit does not read whole (plan 2026-12-20-1946-cockpit-bugs, D3): each
// problem with its line and the right form. Pure: the mod hands it the text.
import { takesOf } from './deferred.mjs';
import { approvalsOf, cutTo, ranElsewhere } from './landing.mjs';
import { PLANS_FOLDER, WORK_FOLDER, fieldAt, gatesUnreadIn, gatesWithoutRow, hasGates, headingAt, isToLand, needsIn, readPlan, readReport, reportProblems, section } from './model.mjs';

const KINDS = { 'plan.md': 'plan', 'design.md': 'design', 'verify.md': 'verify' };

/** What a file is, by its path from the repository root: 'plan', 'design' or 'verify' in a folder of its own; null for any other. */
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
    if (at < 0 || top[at].startsWith(`**${name}:**`)) return [];
    return [{ at, words: `${read === undefined ? 'a label that is not read' : 'a label in another form'}: write "**${name}:**" at the start of the line` }];
  });
}

const PHASE = /^#{1,6}\s+Phase\s+(\d+)/i;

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

// The lines of the Gates that name none: a gate there would never be asked for in the report (D8).
const gatesProblems = rows => gatesUnreadIn(rows).map(({ at, said }) => ({ at, words: `"${said}" names no gate: write "- <name>: \`<command>\`", and a note under its gate with spaces before it` }));

const ASK = 'ask the owner, never fill it in';

// The answers an approved plan lacks, which are the owner's alone: how its branch lands, unless it is built on a branch of theirs, and each step of its Approvals (D15).
function ownerProblems(text, plan, fields) {
  if (plan.approved === null || plan.closed !== null || plan.landed !== null) return [];
  const steps = approvalsOf(text).filter(one => one.answer === null).map(one => ({ at: one.at, isOwners: true, words: `line ${one.n} of the Approvals ends in neither "approved" nor "rejected": ${ASK}` }));
  if (plan.landsBy !== null || (plan.branch !== null && plan.from === null)) return steps;
  const line = fields.get('Lands by');
  return [{ at: (line ?? fields.get('Approved')).at, isOwners: true, words: `${line === undefined ? 'No "**Lands by:**" line, which is merge, pull request or keep' : '"**Lands by:**" is not merge, pull request or keep alone'}: ${ASK}` }, ...steps];
}

function planProblems(text, { known, isOwnerHere }) {
  const { rows, top, fields, plan, problems } = readPlan(text);
  const labels = labelProblems(top, fields);
  // Asks that go unread for their label are told once, by the label.
  const isLabelled = one => one.words.startsWith('No asks read') && labels.some(label => label.words.includes('**Asked:**'));
  return [...labels, ...problems.filter(one => !isLabelled(one)).map(one => ({ ...one, words: withForm(one.words) })), ...phaseProblems(rows, plan.phases), ...needsProblems(rows, plan.phases), ...takesProblems(fields, known), ...gatesProblems(rows), ...(isOwnerHere ? ownerProblems(text, plan, fields) : [])];
}

function designProblems(text) {
  const { rows, plan } = readPlan(text);
  const problems = [];
  const status = fieldAt(rows, 'Status');
  if (status === null) problems.push({ at: 0, words: 'No "**Status:**" line: write "**Status:** not planned" under the title' });
  else if (!rows[status.at].startsWith('**Status:**')) problems.push({ at: status.at, words: 'a label in another form: write "**Status:**" at the start of the line' });
  if (plan.askNumbers.length === 0) problems.push({ at: Math.max(0, headingAt(rows, 'Asked')), words: 'No asks read: write "## Asked", and under it "1. …", one a line' });
  return problems;
}

const ROW_WORDS = {
  number: ({ row }) => `"${row.label}" names no ask: begin the row with the ask's number`,
  twice: ({ row }) => `a second row "${row.label}": one row an ask, or ${row.n}a and ${row.n}b for its parts`,
  result: ({ said }) => `"${said}" is no result: write "done and checked", "not verified" or "gap" alone, the rest under the evidence`,
};

/** How much of a cell is quoted: its right form has to stand behind it. */
const SAID = 60;

// The gates whose cell is in none of the forms there are, and a run of CI for another commit. A plan that lands nothing is not held to what a pass may say behind it.
function gateProblems(plan, report, isLanding) {
  const words = ({ name, result, said }) => {
    if (said === '') return `No result for the gate "${name}": write "pass", "fail", "not run: <why>" or "on CI"`;
    const cell = `"${cutTo(said, SAID)}" for the gate "${name}"`;
    if (result === 'fail') return `${cell}: begin it with "pass", "fail", "not run: <why>" or "on CI"; what more there is to say goes beside its command`;
    return `${cell}: write "pass" or "pass, known failures only", with counts in brackets at most, "pass (run <id> on <sha7>)" for CI, or "pass on retry: <test>"; the rest goes beside its command`;
  };
  return [
    ...report.gateRows.filter(row => row.isUnread === true && (isLanding || row.result === 'fail')).map(words),
    ...(isLanding ? ranElsewhere(plan, report) : []).map(({ name, commit }) => `the gate "${name}" ran on ${commit} and the report is for ${report.head}: read the run of that commit, or write "on CI" until there is one`),
  ];
}

function verifyProblems(text, plan) {
  const { report, at, items, gatesAt, headAt } = readReport(text);
  const isLanding = plan !== null && isToLand(plan);
  if ('error' in report) return [{ at, words: `${report.error} that can be read: write "| # | Asked | Result | Evidence or what is missing |", one row an ask` }];
  return [
    ...reportProblems(report, plan?.askNumbers ?? []).map(words => (words.startsWith('No gate') ? { at: gatesAt, words: `${words}: under "## Gates" a row for each, or one that says none` } : { at, words })),
    ...(plan === null || !hasGates(report) ? [] : gatesWithoutRow(plan, report)).map(name => ({ at: gatesAt, words: `No row for the gate "${name}": one row a gate of the plan, by the name it has there` })),
    ...gateProblems(plan, report, isLanding).map(words => ({ at: gatesAt, words })),
    // Only a plan that lands is held to this.
    ...(isLanding && report.head === null ? [{ at: headAt, words: '"**Head:**" names no commit, and without one the branch does not land: write "**Head:** <sha7>", the commit the gates\' results hold for' }] : []),
    ...items.filter(one => one.unread !== null).map(one => ({ at: one.at, words: ROW_WORDS[one.unread](one) })),
  ];
}

const LONGEST = 300;

/**
 * What the cockpit does not read of a file, or reads although it is not in its
 * right form, by line from 1. `plan`: for a report, the plan it answers; null
 * when it is not known. For a plan, `known`: the items there are, their numbers
 * by the piece whose list holds them; `isOwnerHere`: also the answers it lacks,
 * marked `isOwners`, which nobody is told in a run (D15).
 */
export function problemsOf(kind, text, { plan = null, known = null, isOwnerHere = false } = {}) {
  const found = kind === 'plan' ? planProblems(text, { known, isOwnerHere }) : kind === 'design' ? designProblems(text) : verifyProblems(text, plan);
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
