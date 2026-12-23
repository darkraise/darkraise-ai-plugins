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
export const CARDS = Object.freeze(['account', 'context', 'shells', 'agents', 'plans', 'repo']);
/** Those that can be hidden: with Shells nothing would say what the session waits for (plan 2026-12-23-0010-cockpit-layout, Decision 9). */
export const HIDEABLE = Object.freeze(CARDS.filter(key => key !== 'shells'));
/** The handoff budget, in percent of the context window. */
export const BUDGET = Object.freeze({ least: 20, most: 90, step: 5, half: 50 });
export const DEFAULT_OPTIONS = Object.freeze({ hidden: [], limits: true, openAtStart: 'always', collapsed: [], budget: BUDGET.half, fetch: false });
/** The options by the names they are kept under. */
export const OPTION_KEYS = Object.freeze(Object.keys(DEFAULT_OPTIONS));

const isBudget = value => Number.isInteger(value) && value >= BUDGET.least && value <= BUDGET.most && value % BUDGET.step === 0;

/**
 * The options as stored, each one checked. `hidden` names the cards not shown,
 * so a card added later shows; the old `cards`, `folders` and `plans` are ignored.
 */
export function optionsFrom(stored) {
  const known = (value, cards) => (Array.isArray(value) ? cards.filter(key => value.includes(key)) : []);
  const hidden = known(stored.hidden, HIDEABLE);
  return {
    hidden: hidden.length === HIDEABLE.length ? [] : hidden,
    limits: typeof stored.limits === 'boolean' ? stored.limits : DEFAULT_OPTIONS.limits,
    openAtStart: OPEN_AT_START.includes(stored.openAtStart) ? stored.openAtStart : DEFAULT_OPTIONS.openAtStart,
    collapsed: known(stored.collapsed, CARDS),
    budget: isBudget(stored.budget) ? stored.budget : DEFAULT_OPTIONS.budget,
    fetch: typeof stored.fetch === 'boolean' ? stored.fetch : DEFAULT_OPTIONS.fetch,
  };
}

// ---- The one settings file, and the options that each profile's old store holds (plan 2026-12-22-2340-where-data-lives, D12) ----

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The options that the owner had set in an old store, a default too; none that fails its check, and of a list the cards that still are. */
export function givenOptions(stored) {
  const options = optionsFrom(stored);
  const isSet = key => same(options[key], stored[key]) || (Array.isArray(options[key]) && options[key].length > 0);
  return Object.fromEntries(OPTION_KEYS.filter(isSet).map(key => [key, options[key]]));
}

/** The settings file's `value` with the options it lacks from those `given`, none after a Reset; `differs`: those that both have and that differ, where the file's stands. */
export function withGiven(value, given) {
  if (value.reset === true) return { value, differs: [] };
  const options = optionsFrom(value);
  const isThere = key => Object.hasOwn(value, key);
  const lacking = Object.fromEntries(Object.entries(given).filter(([key]) => !isThere(key)));
  return { value: { ...value, ...lacking }, differs: Object.keys(given).filter(key => isThere(key) && !same(options[key], given[key])) };
}

const NAMES = { hidden: 'cards hidden', limits: 'usage limits', openAtStart: 'open at start', collapsed: 'cards folded', budget: 'handoff budget', fetch: 'fetch remote' };
function valueWords(value) {
  if (Array.isArray(value)) return value.length === 0 ? 'none' : value.join(', ');
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'number') return `${value}%`;
  return value === 'with-plan' ? 'with a plan' : value;
}

/** What the owner is told where a profile had other values than the settings file at `path`, whose `options` stand. */
export function differWords(path, options, given, differs) {
  const each = differs.map(key => `${NAMES[key]} ${valueWords(options[key])} (was ${valueWords(given[key])})`);
  return `this profile's own settings gave way to ${path}, which every profile shares now: ${each.join('; ')}.`;
}

/** What the owner is told of a settings file that cannot be read, `options` being what holds meanwhile (D9). */
export const unreadWords = (path, options) =>
  `${path} cannot be read. Until it can be, or you change a setting, ${same(options, DEFAULT_OPTIONS) ? 'the defaults hold' : 'this session keeps the settings it has'}.`;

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
