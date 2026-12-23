// The pictures the cockpit is held to while its cards move to the new layout one after the other (plan
// 2026-12-23-0010-cockpit-layout): today's, and of each card that has moved the new one. With the last card this file goes.
import LAYOUT from './layout.fixture.mjs';
import TODAY from './mockups.fixture.mjs';

/** The cards that have moved, by their key. */
export const MOVED = new Set(['account', 'context', 'agents', 'repo']);

const isMoved = one => one.kind === 'card' && MOVED.has(one.key);

/**
 * What a state draws at so many columns: today's records, each card that has moved taken from the new pictures, by its
 * place among its kind. Of a state that only the new pictures have, the cards that have moved.
 */
export function mockOf(state, columns) {
  const cards = LAYOUT[state][columns].filter(isMoved);
  if (!(state in TODAY)) return cards;
  const today = TODAY[state][columns];
  const nth = today.map((one, at) => today.slice(0, at).filter(other => other.kind === 'card' && other.key === one.key).length);
  return today.map((one, at) => (isMoved(one) ? cards.filter(card => card.key === one.key)[nth[at]] : one));
}
