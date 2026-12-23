// What a run left for the owner: the items of a plan's deferred.md, the plans
// that take them, and what became of each (plan 2026-12-22-0422-runs-to-the-end,
// D1, D14). Pure: the mod hands it the text.
import { isClosed, linesOf, namesSeat, numbersOf, pieceName, placeOf } from './model.mjs';

/** The kinds of an item. */
export const KINDS = ['your check', 'approval', 'only yours', 'push or release', 'your file', 'not done', 'later'];
/** The list the owner kept by hand before plans had one each: a piece of its own by this name. */
export const OLD_LIST = 'docs/dforge/deferred.md';
const OLD_PIECE = 'deferred.md';

/** Where a plan's items stand: `deferred.md` in its folder, or `<plan>.deferred.md` beside one of the older layout. */
export function itemsPath(planPath) {
  const { folder, isOld } = placeOf(planPath);
  return isOld ? planPath.replace(/(?:\.md)?$/, '.deferred.md') : `${folder}/${OLD_PIECE}`;
}

const HEADING = /^##\s+(?:~~\s*)?(\d{1,6})\.\s+(\S[^]*)$/;
const LABELS = { kind: 'kind', why: 'why', 'why it is left': 'why', affects: 'affects', 'closing it takes': 'closing', judged: 'judged', state: 'state' };
const FIELD = /^(?:[-*]\s+)?(?:\*\*)?(kind|why it is left|why|affects|closing it takes|judged|state)(?::\*\*|\*\*:|:)\s*([^]*)$/i;
// What ends a line's text: another heading, or a line of a list.
const isBreak = line => /^(?:#|[-*]\s)/.test(line);

// The lines of one item: each label's words, with those of the lines that go on under it.
function fieldsIn(rows) {
  const found = {};
  let last = null;
  for (const line of rows) {
    const [, label, value] = FIELD.exec(line) ?? [];
    if (label !== undefined) {
      last = LABELS[label.toLowerCase()];
      if (Object.hasOwn(found, last)) last = null;
      else found[last] = [value];
    } else if (line.trim() === '' || isBreak(line)) last = null;
    else if (last !== null) found[last].push(line);
  }
  return name => (Object.hasOwn(found, name) ? found[name].map(one => one.trim()).filter(Boolean).join(' ') || null : null);
}

const kindOf = value => {
  const said = (value ?? '').split(/\s[—–-]/, 1)[0].replace(/[`*_.]/g, '').trim().toLowerCase();
  return KINDS.includes(said) ? said : null;
};

// The seat that confirmed an item's kind (plan 2026-12-22-2350-what-lands, D1a); null for none, and for one that says no.
const judgedBy = value => {
  const said = (value ?? '').replace(/^by\s+/i, '');
  return namesSeat(said) && !/\b(?:not|refuted)\b/i.test(said) ? said : null;
};

const listAfter = (text, word) => [...text.matchAll(word)].flatMap(match => numbersOf(match[1]));

// The phases and asks an Affects line names; null when it names neither and does not say nothing.
function affectsOf(value) {
  if (value === null) return null;
  // "nothing later; asked 2": no phase waits, and the ask does.
  const isNothing = /^(?:nothing|none|no\s)/i.test(value);
  const phases = isNothing ? [] : listAfter(value, /\bphases?\s+((?:[\d\s,–—-]|and|to)+)/gi);
  const asks = listAfter(value, /\bask(?:ed|s)?\s+((?:[\d\s,–—-]|and|to)+)/gi);
  return !isNothing && phases.length + asks.length === 0 ? null : { phases, asks };
}

/** The items of a deferred.md, each with the line it begins on, from 0, for the cockpit's check (check.mjs). */
export function readItems(text) {
  const rows = linesOf(text);
  const heads = rows.flatMap((line, at) => {
    const match = line.startsWith('##') ? HEADING.exec(line) : null;
    return match === null ? [] : [{ at, n: Number(match[1]), line, what: match[2] }];
  });
  const ends = rows.flatMap((line, at) => (line.startsWith('## ') ? [at] : []));
  let k = 0;
  return heads.map(({ at, n, line, what }) => {
    while (ends[k] <= at) k += 1;
    const field = fieldsIn(rows.slice(at + 1, ends[k] ?? rows.length));
    const state = /^dropped\b[\s—–:-]*([^]*)$/i.exec(field('state') ?? '');
    const dropped = state !== null ? state[1] || 'no reason given' : line.includes('~~') ? 'struck out' : null;
    return { at, item: { n, what: what.replaceAll('~~', '').trim(), kind: kindOf(field('kind')), why: field('why'), affects: affectsOf(field('affects')), closing: field('closing'), judged: judgedBy(field('judged')), dropped } };
  });
}

/** The items of a deferred.md, each as it stands there; `dropped` is why the owner ended one by hand, null while they did not. */
export const parseItems = text => readItems(text).map(one => one.item);

/** Whether a line begins an item. */
export const isItemHead = line => HEADING.test(line);

// The piece a Takes line means, by its folder's name or the path of its list.
function pieceFrom(name) {
  const path = name.replace(/\\/g, '/');
  if (path === OLD_LIST || path === OLD_PIECE) return OLD_PIECE;
  return path.replace(/\/deferred\.md$|\.deferred\.md$|\/$/, '').split('/').pop();
}

/** What a Takes line names, `<piece> 1, 3 · <piece> 2`: the items by their piece, and the words that name none. */
export function takesOf(value) {
  const takes = [];
  const unread = [];
  for (const part of (value ?? '').replace(/`/g, '').split(/[·;]/)) {
    const said = part.trim();
    if (/^[-–—]?$/.test(said)) continue;
    const match = /^(\S+)(?:\s+items?)?\s+(\d(?:[\d\s,&–-]|and|to)*)$/i.exec(said);
    if (match === null) unread.push(said);
    else takes.push({ piece: pieceFrom(match[1]), items: numbersOf(match[2]) });
  }
  return { takes, unread };
}

/**
 * What a plan does with the items its Takes line names: 'taken' from its
 * approval on, 'over' once it has landed or closed, 'open' before the one and
 * after the owner gave it up, which is a Closed line with neither a report nor
 * a Landed line.
 */
export function takerOf(piece, plan, report) {
  const isRead = report !== null && !('error' in report);
  const isOver = plan.landed !== null || (plan.closed !== null ? isRead : isClosed(plan, report));
  const state = plan.approved === null ? 'open' : isOver ? 'over' : plan.closed !== null ? 'open' : 'taken';
  return { piece, takes: takesOf(plan.takes).takes, state };
}

/** The lists with the state of each item: 'open', 'taken', 'over', or 'dropped' by the owner's hand. `takers`: takerOf's. */
export function itemStates(sources, takers) {
  const states = new Map();
  for (const { takes, state } of takers) {
    if (state === 'open') continue;
    for (const { piece, items } of takes) for (const n of items) if (states.get(`${piece} ${n}`) !== 'over') states.set(`${piece} ${n}`, state);
  }
  return sources.map(source => ({ ...source, items: source.items.map(one => ({ ...one, state: one.dropped !== null ? 'dropped' : (states.get(`${source.piece} ${one.n}`) ?? 'open') })) }));
}

// ---- The Deferred list: the open items of every plan, picked and planned (D14) ----

const isRead = report => report !== null && !('error' in report);

/**
 * Every plan here once. `main`: those of the main checkout; `places`: the
 * branches of dforge's that have not landed, each with the folder it is checked
 * out in, null for none, and the plans found there. A branch counts for the
 * piece of its name and for a plan whose Branch line names it, so that old
 * copies of others are passed over; what the main checkout says has landed or
 * closed is as it stands there.
 */
export function plansOnce(main, places) {
  const plans = new Map(main.map(one => [pieceName(one.path), one]));
  const isOver = one => one !== undefined && (one.plan.landed !== null || one.plan.closed !== null);
  for (const { branch, found } of places) {
    for (const one of found) {
      const piece = pieceName(one.path);
      if ((branch === `dforge/${piece}` || one.plan.branch === branch) && !isOver(plans.get(piece))) plans.set(piece, one);
    }
  }
  return [...plans.values()];
}

// The items' file as the main checkout finds it, where it was read in the worktree or on the branch of `place`.
const listFrom = (path, place) => (place === undefined ? itemsPath(path) : place.folder === null ? `${itemsPath(path)} on the branch ${place.branch}` : `${place.folder}/${itemsPath(path)}`);

/**
 * The open items by their plan, the old list's last. `isBuilt`: nothing of the
 * plan is left to build or verify, so that its items wait for a plan of their
 * own; `isKept`: its `branch` has not landed, and is out in `folder`. Of a plan
 * that is not finished only those put off for later are planned, in the main
 * checkout (plan 2026-12-22-2352-removing-pressing-showing, D3a).
 */
export function deferredGroups(plans, places, old) {
  const folders = new Map(places.map(one => [one.branch, one.folder]));
  const sources = plans.flatMap(one => {
    const { path, plan, report, items } = one;
    if (!items?.length) return [];
    const isBuilt = plan.landed !== null || plan.closed !== null || isRead(report);
    const isKept = isBuilt && plan.landed === null && plan.branch !== null && folders.has(plan.branch);
    const list = isBuilt ? itemsPath(path) : listFrom(path, places.find(place => place.found.includes(one)));
    return [{ piece: pieceName(path), title: plan.title, list, isKept, branch: isKept ? plan.branch : null, folder: isKept ? folders.get(plan.branch) : null, isBuilt, items }];
  });
  if (old.length > 0) sources.push({ piece: OLD_PIECE, title: OLD_LIST, list: OLD_LIST, isKept: false, branch: null, folder: null, isBuilt: true, items: old });
  const takers = plans.filter(one => one.plan.takes !== null).map(one => takerOf(pieceName(one.path), one.plan, one.report));
  return itemStates(sources, takers)
    .map(group => ({ ...group, items: group.items.filter(one => one.state === 'open').map(({ n, what, kind }) => ({ n, what, kind })) }))
    .filter(group => group.items.length > 0)
    .sort((a, b) => (a.piece < b.piece ? -1 : 1));
}

/** How many items the list has, in how many plans, and how many of them are those of the plan on show, `piece`. */
export const deferredCount = (groups, piece) => ({
  own: groups.find(one => one.piece === piece)?.items.length ?? 0,
  items: groups.reduce((sum, one) => sum + one.items.length, 0),
  plans: groups.length,
});

/** The numbers of each list by its piece, open or not: what a Takes line may name. */
export const itemNumbers = (plans, old) =>
  new Map([...plans.map(one => [pieceName(one.path), one.items ?? []]), [OLD_PIECE, old]].filter(([, items]) => items.length > 0).map(([piece, items]) => [piece, items.map(one => one.n)]));

/** An item by its piece and number: what a pick names. */
export const pickKey = (piece, n) => `${piece} ${n}`;

/** The picked items by their plan; one that is open no more is no pick. */
export const pickedGroups = (groups, picks) =>
  groups.map(group => ({ ...group, items: group.items.filter(one => picks.includes(pickKey(group.piece, one.n))) })).filter(group => group.items.length > 0);

/** The picks after a press on the item `key`: those of a kept branch are planned by themselves, so a pick lets go of those of another branch (UX-3). */
export function pickOne(groups, picks, key) {
  if (picks.includes(key)) return { picks: picks.filter(one => one !== key), hasLetGo: false };
  const [own] = pickedGroups(groups, [key]);
  const stay = picks.filter(one => pickedGroups(groups, [one])[0]?.branch === own?.branch);
  return { picks: [...stay, key], hasLetGo: stay.length < picks.length };
}

/** The prompt that plans the picked items, named as a Takes line names them. `isAway`: this checkout stands on another branch than their kept one. */
export function planItemsPrompt(groups, isAway = false) {
  const names = groups.map(({ piece, items }) => `${piece === OLD_PIECE ? OLD_LIST : piece} ${items.map(one => one.n).join(', ')}`).join(' · ');
  const [{ branch }] = groups;
  const place = isAway
    ? `Their branch ${branch} was kept: the plan is written and built on it. This checkout stands on another, so go there first with \`git switch ${branch}\`, forcing nothing; where Git refuses, change nothing and say why.`
    : `Their branch ${branch} was kept, and this checkout stands on it: the plan is written and built here.`;
  return [
    `Plan these deferred items as one small plan with dforge:planning, as dforge:handoff's deferred.md says under "Planning the items": ${names}.`,
    ...(branch === null ? [] : [place]),
    `They stand in ${groups.map(one => one.list).join(' and ')}.`,
  ].join('\n');
}
