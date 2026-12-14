// The cockpit's own options: their defaults and the check each stored value
// passes, a value that fails read as its default. Pure.
import { CARDS } from './view.mjs';

export const OPEN_AT_START = ['never', 'with-plan', 'always'];
export const DEFAULTS = Object.freeze({ cards: [...CARDS], limits: true, openAtStart: 'always', collapsed: [] });

/** The options as stored, each one checked. */
export function optionsFrom(stored) {
  const known = value => (Array.isArray(value) ? CARDS.filter(key => value.includes(key)) : null);
  const cards = known(stored.cards);
  return {
    cards: cards === null || cards.length === 0 ? [...DEFAULTS.cards] : cards,
    limits: typeof stored.limits === 'boolean' ? stored.limits : DEFAULTS.limits,
    openAtStart: OPEN_AT_START.includes(stored.openAtStart) ? stored.openAtStart : DEFAULTS.openAtStart,
    collapsed: known(stored.collapsed) ?? [],
  };
}
