// The cockpit's own options: their defaults and the check each stored value
// passes, a value that fails read as its default; and what dforge does by
// itself, which most of them turn on and off. Pure.
import { SETS } from './icons.mjs';

export const OPEN_AT_START = ['never', 'with-plan', 'always'];

/** Where the focus lands after Escape or Back, by the view left: on the control that led into it (UX-3, UX-4, UX-8). */
export const ESCAPE_FOCUS = Object.freeze({ reset: 'options-reset', icons: 'settings-icons', automatic: 'settings-automatic', settings: 'pane-settings', run: 'run-ask' });

/** Where Escape and Back lead in the pane: from a page behind the settings to them, from the settings or the auto run's question to the cards; null lets the key go on. */
export function escapeStep(view) {
  if (['reset', 'icons', 'automatic'].includes(view)) return 'settings';
  return view === 'settings' || view === 'run' ? 'cards' : null;
}

/** The cards, in their fixed order. */
export const CARDS = Object.freeze(['account', 'context', 'shells', 'agents', 'plans', 'repo']);
/** Those that can be hidden: with Shells nothing would say what the session waits for (plan 2026-12-23-0010-cockpit-layout, Decision 9). */
export const HIDEABLE = Object.freeze(CARDS.filter(key => key !== 'shells'));
/** The handoff budget, in percent of the context window. */
export const BUDGET = Object.freeze({ least: 20, most: 90, step: 5, half: 50 });

/**
 * What dforge does with no press, group by group (plan
 * 2026-12-23-0010-cockpit-layout, D18): each row by its key, with its name and
 * when it acts, `lines` being the budget's two in words. A new act gets its row
 * here. Those under Safety are always on.
 */
export const MECHANISMS = Object.freeze([
  {
    group: 'Context',
    rows: [
      { key: 'handOff', name: ({ first }) => `Hand off at ${first}`, when: () => 'at a phase end, or earlier if the next won’t fit' },
      { key: 'handOffInside', name: ({ second }) => (second === null ? 'Hand off inside a phase' : `Hand off by ${second}`), when: ({ second, noSecond }) => (second === null ? noSecond : 'in the middle of a phase, with a note') },
      { key: 'offerHandoff', name: () => 'Offer a handoff without a plan', when: ({ first }) => `a talk or art session past ${first}` },
      { key: 'keepWarm', name: () => 'Keep the cache warm', when: () => 'idle 50 min with work running, 3 at most' },
      { key: 'away', name: () => 'Hand off when you are away', when: () => 'a question open for 50 min' },
    ],
  },
  {
    group: 'Auto run',
    rows: [
      { key: 'carryOn', name: () => 'Carry on by itself', when: () => 'after a limit or a full context; an error, for 7 hours' },
      { key: 'defer', name: () => 'Defer what only you can do', when: () => 'and finish the rest of the plan' },
      { key: 'land', name: () => 'Land as agreed in the plan', when: () => 'merge, pull request or keep the branch' },
    ],
  },
  { group: 'Commands', rows: [{ key: 'holdShell', name: () => 'Hold a command to 2 minutes', when: () => 'a longer one goes on in the background' }] },
  {
    group: 'Safety',
    isAlways: true,
    rows: [
      { key: 'checkPlan', name: () => 'Check plans when saved', when: () => 'names the line that is wrong' },
      { key: 'judgeReads', name: () => 'No edits while a judge reads', when: () => 'until it has answered, 45 min at most' },
      { key: 'noPush', name: () => 'No push in an auto run', when: () => 'but in its landing, or where you approved it' },
      { key: 'leftovers', name: () => 'Stop leftover shells', when: () => 'what a finished run started and did not keep' },
      { key: 'noQuestions', name: () => 'No questions in an auto run', when: () => 'it decides and lists it; a start that cannot be is asked anew' },
      { key: 'strays', name: () => 'Stop a run that strays', when: () => 'on another branch, a changed plan or no progress' },
      { key: 'secondBuild', name: () => 'Ask before a second build', when: () => 'one more session on a plan asks you before it changes a file' },
      { key: 'removeEnds', name: () => 'Remove ends the session too', when: () => 'the one in the background that built in the worktree' },
      { key: 'informs', name: () => 'Keep the session informed', when: () => 'at a skill, a Close, a compaction, and near the budget' },
      { key: 'waits', name: () => 'Tell you what waits', when: () => 'at a start; when a run stops, ends or waits for you' },
    ],
  },
  { group: 'Repository', rows: [{ key: 'fetch', name: () => 'Fetch from the remote', when: () => 'every 15 min, for the behind count; asks no password' }] },
]);
/** The rows that can be turned off, each an option under its key. */
export const SWITCHES = Object.freeze(MECHANISMS.filter(one => !one.isAlways).flatMap(one => one.rows.map(row => row.key)));
/** Those whose act asks its option already: a row whose switch did nothing would be worse than one without, so the others are drawn without (phase 7b brings them). */
export const WIRED = Object.freeze(['fetch']);

export const DEFAULT_OPTIONS = Object.freeze({
  hidden: [], limits: true, openAtStart: 'always', collapsed: [], budget: BUDGET.half,
  icons: 'picture', ...Object.fromEntries(SWITCHES.map(key => [key, true])), fetch: false,
});
/** The options that a profile's old store may hold: any other came with the settings file, and is asked for nowhere else. */
export const OLDER_KEYS = Object.freeze(['hidden', 'limits', 'openAtStart', 'collapsed', 'budget', 'fetch']);

const isSwitch = value => typeof value === 'boolean';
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
    limits: isSwitch(stored.limits) ? stored.limits : DEFAULT_OPTIONS.limits,
    openAtStart: OPEN_AT_START.includes(stored.openAtStart) ? stored.openAtStart : DEFAULT_OPTIONS.openAtStart,
    collapsed: known(stored.collapsed, CARDS),
    budget: isBudget(stored.budget) ? stored.budget : DEFAULT_OPTIONS.budget,
    icons: SETS.includes(stored.icons) ? stored.icons : DEFAULT_OPTIONS.icons,
    ...Object.fromEntries(SWITCHES.map(key => [key, isSwitch(stored[key]) ? stored[key] : DEFAULT_OPTIONS[key]])),
  };
}

// ---- The one settings file, and the options that each profile's old store holds (plan 2026-12-22-2340-where-data-lives, D12) ----

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The options that the owner had set in an old store, a default too; none that fails its check, and of a list the cards that still are. */
export function givenOptions(stored) {
  const options = optionsFrom(stored);
  const isSet = key => same(options[key], stored[key]) || (Array.isArray(options[key]) && options[key].length > 0);
  return Object.fromEntries(OLDER_KEYS.filter(isSet).map(key => [key, options[key]]));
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

/** When something was last done, seen from `now`: `today 11:20`, `yesterday 23:10`, `12-18 09:00`, or `never` (D20). */
export function whenWords(ms, now) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'never';
  const two = n => String(n).padStart(2, '0');
  const at = new Date(ms);
  const midnight = back => new Date(new Date(now).setHours(0, 0, 0, 0)).setDate(new Date(now).getDate() - back);
  const day = ms >= midnight(0) ? 'today' : ms >= midnight(1) ? 'yesterday' : `${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  return `${day} ${two(at.getHours())}:${two(at.getMinutes())}`;
}
