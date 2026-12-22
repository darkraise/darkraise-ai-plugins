// What a run left for the owner: the items of a plan's deferred.md, the plans
// that take them, and what became of each (plan 2026-12-22-0422-runs-to-the-end,
// D1, D14). Pure: the mod hands it the text.
import { isClosed, linesOf, numbersOf, placeOf } from './model.mjs';

/** The kinds of an item. */
export const KINDS = ['your check', 'approval', 'only yours', 'push or release', 'your file', 'not done'];
/** The list the owner kept by hand before plans had one each: a piece of its own by this name. */
export const OLD_LIST = 'docs/dforge/deferred.md';
const OLD_PIECE = 'deferred.md';

/** Where a plan's items stand: `deferred.md` in its folder, or `<plan>.deferred.md` beside one of the older layout. */
export function itemsPath(planPath) {
  const { folder, isOld } = placeOf(planPath);
  return isOld ? planPath.replace(/(?:\.md)?$/, '.deferred.md') : `${folder}/${OLD_PIECE}`;
}

const HEADING = /^##\s+(?:~~\s*)?(\d{1,6})\.\s+(\S[^]*)$/;
const LABELS = { kind: 'kind', why: 'why', 'why it is left': 'why', affects: 'affects', 'closing it takes': 'closing', state: 'state' };
const FIELD = /^(?:[-*]\s+)?(?:\*\*)?(kind|why it is left|why|affects|closing it takes|state)(?::\*\*|\*\*:|:)\s*([^]*)$/i;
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

const listAfter = (text, word) => [...text.matchAll(word)].flatMap(match => numbersOf(match[1]));

// The phases and asks an Affects line names; null when it names neither and does not say nothing.
function affectsOf(value) {
  if (value === null) return null;
  if (/^(?:nothing|none|no\s)/i.test(value)) return { phases: [], asks: [] };
  const phases = listAfter(value, /\bphases?\s+((?:[\d\s,–—-]|and|to)+)/gi);
  const asks = listAfter(value, /\bask(?:ed|s)?\s+((?:[\d\s,–—-]|and|to)+)/gi);
  return phases.length + asks.length === 0 ? null : { phases, asks };
}

/** The items of a deferred.md, each as it stands there; `dropped` is why the owner ended one by hand, null while they did not. */
export function parseItems(text) {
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
    return { n, what: what.replaceAll('~~', '').trim(), kind: kindOf(field('kind')), why: field('why'), affects: affectsOf(field('affects')), closing: field('closing'), dropped };
  });
}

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
