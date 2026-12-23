// The pictures the cockpit is held to while its cards move to the new layout one after the other (plan
// 2026-12-23-0010-cockpit-layout): today's, and of each card that has moved the new one. With the last card this file goes.
import LAYOUT from './layout.fixture.mjs';
import TODAY from './mockups.fixture.mjs';

/** The cards that have moved, by their key; the header has too. */
export const MOVED = new Set(['account', 'context', 'shells', 'agents', 'repo']);
/** The states in which a list stands in Plans: it has moved there. */
export const LISTS = new Set(['H2', 'H2b', 'H2c', 'M5', 'DF10', 'DF10b', 'DF11', 'DF11b', 'DF11c', 'X17', 'X17b']);

const movedIn = state => one => one.kind === 'header' || (one.kind === 'card' && (MOVED.has(one.key) || (one.key === 'plans' && LISTS.has(state))));
const isLike = one => other => other.kind === one.kind && other.key === one.key;

/**
 * What a state draws at so many columns: today's records, the header and each card that has moved taken from the new
 * pictures, by its place among its kind. Of a state that only the new pictures have, and of one that today says in rows of
 * its own what runs, which Shells and Agents say now, what has moved.
 */
export function mockOf(state, columns) {
  const isMoved = movedIn(state);
  const moved = LAYOUT[state][columns].filter(isMoved);
  const today = TODAY[state]?.[columns];
  if (today === undefined || today.some(one => one.kind === 'waiting' || one.kind === 'watching')) return moved;
  const nth = today.map((one, at) => today.slice(0, at).filter(isLike(one)).length);
  return today.map((one, at) => (isMoved(one) ? moved.filter(isLike(one))[nth[at]] : one));
}
