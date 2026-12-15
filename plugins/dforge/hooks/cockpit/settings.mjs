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

// ---- Version 2 (cockpit 2): register.tsx moves to these in its Phase 2, which removes the names above ----

/** The cards, in their fixed order. */
export const CARD_ORDER = Object.freeze(['account', 'context', 'plans', 'verify', 'repo']);
/** The handoff budget, in percent of the context window. */
export const BUDGET = Object.freeze({ least: 20, most: 90, step: 5, half: 50 });
export const DEFAULT_OPTIONS = Object.freeze({ hidden: [], limits: true, openAtStart: 'always', collapsed: [], budget: BUDGET.half });

const isBudget = value => Number.isInteger(value) && value >= BUDGET.least && value <= BUDGET.most && value % BUDGET.step === 0;

/**
 * The options as stored, each one checked. `hidden` names the cards not shown,
 * so a card added later shows; the old `cards`, `folders` and `plans` are ignored.
 */
export function readOptions(stored) {
  const known = value => (Array.isArray(value) ? CARD_ORDER.filter(key => value.includes(key)) : []);
  const hidden = known(stored.hidden);
  return {
    hidden: hidden.length === CARD_ORDER.length ? [] : hidden,
    limits: typeof stored.limits === 'boolean' ? stored.limits : DEFAULT_OPTIONS.limits,
    openAtStart: OPEN_AT_START.includes(stored.openAtStart) ? stored.openAtStart : DEFAULT_OPTIONS.openAtStart,
    collapsed: known(stored.collapsed),
    budget: isBudget(stored.budget) ? stored.budget : DEFAULT_OPTIONS.budget,
  };
}

/** The budget moved `by` percent, or why it stays: it never leaves 20–90%. */
export function stepBudget(budget, by) {
  const next = budget + by;
  if (next < BUDGET.least) return { refused: `${BUDGET.least}% is the least` };
  if (next > BUDGET.most) return { refused: `${BUDGET.most}% is the most` };
  return { budget: next };
}

/**
 * The budget in force: the setting, held one step under the compaction point
 * (percent of the window) when that is known, and never under 20%.
 */
export function effectiveBudget(budget, compactPct) {
  if (typeof compactPct !== 'number' || !Number.isFinite(compactPct)) return budget;
  const under = Math.ceil(compactPct / BUDGET.step) * BUDGET.step - BUDGET.step;
  return Math.max(BUDGET.least, Math.min(budget, under));
}
