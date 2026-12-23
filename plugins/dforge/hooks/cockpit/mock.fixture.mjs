// The pictures the cockpit is held to while its cards move to the new layout one after the other (plan
// 2026-12-23-0010-cockpit-layout): today's, and of each card that has moved the new one. With the last card this file goes.
import LAYOUT from './layout.fixture.mjs';
import TODAY from './mockups.fixture.mjs';

/** The cards that have moved, by their key; the header has too. */
export const MOVED = new Set(['account', 'context', 'shells', 'agents', 'repo']);

const isMoved = one => one.kind === 'header' || (one.kind === 'card' && MOVED.has(one.key));
const isLike = one => other => other.kind === one.kind && other.key === one.key;

/**
 * What a state draws at so many columns: a page of the settings and the auto run's question as the new pictures have them; else today's records, the header and each card that has moved taken from the new
 * pictures, by its place among its kind. Of a state that only the new pictures have, and of one that today says in rows of
 * its own what runs, which Shells and Agents say now, what has moved.
 */
export function mockOf(state, columns) {
  const pages = LAYOUT[state][columns].filter(one => one.kind === 'page');
  if (pages.length > 0) return pages;
  const moved = LAYOUT[state][columns].filter(isMoved);
  const today = TODAY[state]?.[columns];
  if (today === undefined || today.some(one => one.kind === 'waiting' || one.kind === 'watching')) return moved;
  const nth = today.map((one, at) => today.slice(0, at).filter(isLike(one)).length);
  return today.map((one, at) => (isMoved(one) ? moved.filter(isLike(one))[nth[at]] : one));
}
