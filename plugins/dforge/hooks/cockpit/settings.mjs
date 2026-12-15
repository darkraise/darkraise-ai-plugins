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

/** The cards with `key` shown or hidden, in their fixed order; null when it would hide the last one. */
export function toggleCard(cards, key) {
  const next = cards.includes(key) ? cards.filter(one => one !== key) : CARDS.filter(one => one === key || cards.includes(one));
  return next.length === 0 ? null : next;
}

/** A typed plans folder: trimmed, forward slashes, no trailing slash; null when nothing was typed. */
export function cleanFolder(text) {
  const folder = text.trim().replace(/\\/g, '/');
  if (folder === '') return null;
  return folder.length > 1 ? folder.replace(/\/+$/, '') : folder;
}

/** Where the focus lands after each Escape step: on the control that led into what was left. */
export const ESCAPE_FOCUS = Object.freeze({ 'close-field': 'folder-change', settings: 'options-reset', cards: 'pane-settings' });

/** What Escape does in the pane: close the folder field, leave the Reset question, leave the settings; null lets the key go on. */
export function escapeStep(view, isFieldOpen) {
  if (isFieldOpen) return 'close-field';
  if (view === 'reset') return 'settings';
  if (view === 'settings') return 'cards';
  return null;
}
