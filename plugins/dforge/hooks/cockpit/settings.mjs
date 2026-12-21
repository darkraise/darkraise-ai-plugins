// The cockpit's own options: their defaults and the check each stored value
// passes, a value that fails read as its default. Pure.

export const OPEN_AT_START = ['never', 'with-plan', 'always'];

/** Where the focus lands after Escape or Back, by the view left: on the control that led into it (UX-3, UX-4, UX-8). */
export const ESCAPE_FOCUS = Object.freeze({ reset: 'options-reset', settings: 'pane-settings', run: 'run-ask' });

/** What Escape does in the pane: leave the Reset question, the settings or the auto run's question; null lets the key go on. */
export function escapeStep(view) {
  if (view === 'reset') return 'settings';
  return view === 'settings' || view === 'run' ? 'cards' : null;
}

/** The cards, in their fixed order. */
export const CARDS = Object.freeze(['account', 'context', 'agents', 'plans', 'repo']);
/** The handoff budget, in percent of the context window. */
export const BUDGET = Object.freeze({ least: 20, most: 90, step: 5, half: 50 });
export const DEFAULT_OPTIONS = Object.freeze({ hidden: [], limits: true, openAtStart: 'always', collapsed: [], budget: BUDGET.half, fetch: false });

const isBudget = value => Number.isInteger(value) && value >= BUDGET.least && value <= BUDGET.most && value % BUDGET.step === 0;

/**
 * The options as stored, each one checked. `hidden` names the cards not shown,
 * so a card added later shows; the old `cards`, `folders` and `plans` are ignored.
 */
export function optionsFrom(stored) {
  const known = value => (Array.isArray(value) ? CARDS.filter(key => value.includes(key)) : []);
  const hidden = known(stored.hidden);
  return {
    hidden: hidden.length === CARDS.length ? [] : hidden,
    limits: typeof stored.limits === 'boolean' ? stored.limits : DEFAULT_OPTIONS.limits,
    openAtStart: OPEN_AT_START.includes(stored.openAtStart) ? stored.openAtStart : DEFAULT_OPTIONS.openAtStart,
    collapsed: known(stored.collapsed),
    budget: isBudget(stored.budget) ? stored.budget : DEFAULT_OPTIONS.budget,
    fetch: typeof stored.fetch === 'boolean' ? stored.fetch : DEFAULT_OPTIONS.fetch,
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

/** How far past the budget a build stops inside its phase, in percent of the window (plan 2026-12-20-2304-handoff-in-time, D4). */
const SECOND = 10;
/** From here on a full context has its own rule. */
const NEARLY_FULL = 95;

/**
 * The two lines, in percent of the window: the budget in force, where a
 * session is told to hand off, and the one where a build stops inside its
 * phase; null where auto-compaction comes first, or the window is all but full.
 */
export function handoffLines(budget, compactPct) {
  const first = effectiveBudget(budget, compactPct);
  const second = first + SECOND;
  const isCompacted = typeof compactPct === 'number' && Number.isFinite(compactPct) && compactPct <= second;
  return { first, second: second >= NEARLY_FULL || isCompacted ? null : second };
}
