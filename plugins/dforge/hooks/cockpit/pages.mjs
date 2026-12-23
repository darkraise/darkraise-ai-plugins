// The pages of the settings as rows of runs, each cut to the pane's width: the
// settings, the question before a Reset, the icons, and what dforge does by
// itself (plan 2026-12-23-0010-cockpit-layout, D17, D18). Under the title of
// each, which the auto run's question shares. A run with `name` is a button
// that goes by that key, not by its label. Pure: the mod hands it readings.
import { SETS, iconsOf, setOn } from './icons.mjs';
import { cellWidth, kTokens, runsWidth } from './meter.mjs';
import { HIDEABLE, MECHANISMS, OPEN_AT_START, SWITCHES, handoffLines, whenWords } from './settings.mjs';
import { TITLES, button, dim, loud, run, spread, tone, windowLabel, wrap } from './view.mjs';

const heading = text => run(text, loud('cyan'));
/** A button in words and looks of its own; the ring and a press go by `name`. */
const own = (name, label, parts, more = {}) => ({ ...run(parts.map(one => one.text).join('')), button: label, name, parts, ...more });
/** Padded, it is one of a column: the app, whose letters are no cells, goes by that. */
const inColumn = (text, padded) => (padded === text ? {} : { kind: 'column' });
const plain = (name, label) => own(name, label, [run(label)]);
const named = (name, label) => ({ ...button(label), name });

// Not the dot for off, which parts words everywhere else (RM-11).
const markOf = isOn => run(isOn ? '✓ ' : '○ ', isOn ? loud('green') : { dim: true });
const toggle = (name, isOn, text, padded = text) => own(name, `${isOn ? '✓' : '○'} ${text}`, [markOf(isOn), isOn ? run(padded) : dim(padded)], inColumn(text, padded));

/** The two marks of a choice of one, picked and not. */
export const RADIOS = ['(•)', '( )'];
function radio(name, isOn, text, radios, padded = text) {
  const mark = radios[isOn ? 0 : 1];
  return own(name, `${mark} ${text}`, [run(`${mark} `, isOn ? loud('magenta') : { dim: true }), run(padded)], inColumn(text, padded));
}

// The cells that the host puts before a button's word in the whole view: its key, `b: `.
const KEYED = 3;
/** A page's title, the longest of `titles` that fits, and `back` at its right end; `isWhole`: in the whole view, where the host writes the key before it. */
export function titleRow(titles, back, width, isWhole = false) {
  const room = width - (isWhole ? KEYED : 0);
  const chips = titles.map(title => run(` ${title} `, { ...loud('ink'), on: 'magenta' }));
  return spread([chips.find(one => runsWidth([one, back]) < room) ?? chips.at(-1)], [back], room);
}
const pageTitle = (titles, { width, isWhole }) => titleRow(titles, plain('settings-back', 'Back'), width, isWhole);

const OPEN_LABELS = { never: 'Never', 'with-plan': 'With a plan', always: 'Always' };
const SET_NAMES = { picture: 'Picture icons', nerd: 'Nerd Font', plain: 'Plain shapes' };
const SAMPLE = ['account', 'plans', 'run', 'context'];
const NAMED = 16;

// `rows` of the settings between the title and what stands below them. `figures` is null before the first reply, for the host's window is not the session's until then (RM-27).
function settingRows({ options, figures, radios }, width, ic, isNarrow) {
  const lead = run(' '.repeat(isNarrow ? 2 : NAMED));
  const row = (name, items, right = null) => {
    const ends = left => (right === null ? left : spread(left, [right], Math.max(width, runsWidth(left) + 1 + runsWidth([right]))));
    return isNarrow ? [[heading(name)], ends([lead, ...items])] : [ends([{ ...heading(name.padEnd(NAMED)), kind: 'column' }, ...items])];
  };
  const perRow = isNarrow ? 2 : 3;
  const cards = HIDEABLE.map(key => toggle(`card-${key}`, !options.hidden.includes(key), TITLES[key], TITLES[key].padEnd(10)));
  const choices = OPEN_AT_START.map(value => radio(`open-${value}`, options.openAtStart === value, OPEN_LABELS[value], radios));
  return [
    [heading('Cards shown')],
    ...Array.from({ length: Math.ceil(cards.length / perRow) }, (_, at) => cards.slice(at * perRow, (at + 1) * perRow).flatMap(one => [run('  '), one])),
    [],
    ...row('Usage limits', [toggle('option-limits', options.limits, 'shown in Account')]),
    ...row('Handoff budget', [named('budget-lower', 'lower'), run(` ${options.budget}% `, loud('yellow')), named('budget-raise', 'raise')]),
    ...(figures === null ? [] : wrap(budgetWords(options.budget, figures), width - runsWidth([lead])).map(text => [dim(`${lead.text}${text}`)])),
    ...(isNarrow ? [[heading('Open at start')], ...choices.map(one => [lead, one])] : row('Open at start', choices.flatMap((one, at) => (at === 0 ? [one] : [run('  '), one])))),
    ...row('Icons', [run(`${SET_NAMES[options.icons]}  ${isNarrow ? '' : SAMPLE.map(ic).join(' ')}`)], named('settings-icons', 'Change')),
    ...row('Automatic', [run(`${SWITCHES.filter(key => options[key]).length} of ${SWITCHES.length} on`)], named('settings-automatic', 'Show')),
  ];
}

// The budget in tokens of this session's window, and the compaction that it is held under.
function budgetWords(budget, { window, compact }) {
  const { first } = handoffLines(budget, compact);
  const at = compact === null ? '' : `, ${first === budget ? '' : 'held under '}compaction at ${compact}%`;
  return `${kTokens((first * window) / 100)} of ${windowLabel(window)}${at}`;
}

/** The settings (T1, T3, T5). Each name stands before what it names, or, where one row has no room for that, over it (RM-1). */
export function settingsRows(facts, room, ic = iconsOf()) {
  const { width } = room;
  const wide = settingRows(facts, width, ic, false);
  const rows = wide.some(row => runsWidth(row) > width) ? settingRows(facts, width, ic, true) : wide;
  const homeless = facts.hasHome ? [] : [[], ...said('▲ ', loud('yellow'), 'No home folder: these last as long as the session.', width)];
  return [pageTitle(['dforge · settings'], room), [], ...rows, ...homeless, [], spread([], [plain('options-reset', 'Reset options')], width)];
}

const said = (mark, look, text, width) => wrap(text, width - cellWidth(mark)).map((row, at) => [at === 0 ? run(mark, look) : run(' '.repeat(cellWidth(mark))), run(row)]);

/** The question before a Reset (T4). */
export function resetRows(room) {
  const words = wrap('Reset every option to the defaults? The handoff budget goes back to 50%.', room.width).map(row => [run(row)]);
  const buttons = [own('reset-confirm', 'Reset options', [run('Reset options', loud('red'))]), run('  '), named('reset-keep', 'Keep them')];
  return [pageTitle(['dforge · settings'], room), [], ...words, spread([], buttons, room.width)];
}

const SET_WORDS = { picture: 'the default, nothing to install', nerd: 'needs a Nerd Font, which you install yourself', plain: 'nothing to install' };
const SHOWN = ['account', 'plans', 'run', 'context', 'branch', 'wait', 'need'];
const APPS_WORDS = 'the app draws it as pictures';
const FONT_WORDS = 'Install one on the computer you sit at (nerdfonts.com) and choose it as the font of your terminal. dforge does neither.';

/** Which icons (S2): a row of each set, and while the Nerd Font set is picked what its owner has to do, for no program can see the font. The app, `isApp`, has a font of its own: it says what it draws of that set (plan 2026-12-23-0011-cockpit-desktop, D8). */
export function iconsRows({ picked, radios = RADIOS, isApp = false }, room) {
  const { width } = room;
  const lookOf = set => SHOWN.map(iconsOf(setOn(isApp, set))).join('  ');
  const beside = 4 + NAMED;
  const isBeside = beside + Math.max(...SETS.map(set => cellWidth(lookOf(set)))) <= width;
  const each = SETS.flatMap(set => {
    const name = radio(`icons-${set}`, set === picked, SET_NAMES[set], radios, isBeside ? SET_NAMES[set].padEnd(NAMED) : SET_NAMES[set]);
    const look = isBeside ? [[name, run(lookOf(set))]] : [[name], [run(`    ${lookOf(set)}`)]];
    const words = [SET_WORDS[set], ...(isApp && set === 'nerd' ? [APPS_WORDS] : [])];
    return [...look, ...words.flatMap(one => wrap(one, width - 4)).map(row => [dim(`    ${row}`)])];
  });
  const under = (text, look) => wrap(text, width - 2).map(row => [run(`  ${row}`, look)]);
  const warning = [[], ...said('▲ ', loud('yellow'), 'You need a Nerd Font for this set.', width), ...under(FONT_WORDS), ...(isApp ? [] : under('Boxes or question marks above mean it is not in use yet.', { dim: true }))];
  return [pageTitle(['dforge · settings · icons'], room), [], [heading('Which icons do you want?')], [], ...each, ...(picked === 'nerd' ? warning : [])];
}

// The budget's two lines in this session's window, in percent before its first reply (RM-27), and why there is no second one.
function linesIn(budget, figures) {
  const { first, second } = handoffLines(budget, figures?.compact ?? null);
  const words = percent => (figures === null ? `${percent}%` : kTokens((percent * figures.window) / 100));
  const isCompacted = typeof figures?.compact === 'number' && handoffLines(first, null).second !== null;
  const noSecond = isCompacted ? `not here: compaction comes first, at ${figures.compact}%` : 'not here: the context is all but full by then';
  return { first: words(first), second: second === null ? null : words(second), noSecond };
}

/**
 * What dforge does by itself (S1, D1F): every act with when it comes, whether
 * it is on, and when it last came: `acted`, the times of the acts by their key;
 * `paused`: why nothing is fetched though that is on.
 */
export function automaticRows({ options, figures, acted, now, paused }, room) {
  const { width } = room;
  const lines = linesIn(options.budget, figures);
  const under = (text, look = { dim: true }) => wrap(text, width - 2).map(row => [run(`  ${row}`, look)]);
  const rowsOf = ({ key, name, when }, isAlways) => {
    const isOn = isAlways || options[key];
    const state = [run(isAlways ? 'always' : isOn ? 'on' : 'off', isOn ? tone('green') : { dim: true })];
    const [begins, ...more] = !isAlways ? [name(lines)] : wrap(name(lines), width - 3 - runsWidth(state));
    const look = isOn ? { bold: true } : { dim: true };
    const parts = [markOf(isOn), run(begins, look)];
    const last = isOn && key === 'fetch' && paused !== null
      ? under(`paused: Repo is ${paused}`, tone('yellow'))
      : [[dim('  last: '), acted[key] === undefined ? dim('never') : run(whenWords(acted[key], now), tone('cyan'))]];
    return [spread(isAlways ? parts : [own(`option-${key}`, begins, parts)], state, width), ...more.map(row => [run(`  ${row}`, look)]), ...under(when(lines)), ...last];
  };
  const groups = MECHANISMS.map(({ group, isAlways = false, rows }) => [[heading(group)], ...rows.flatMap(row => rowsOf(row, isAlways))]);
  return [pageTitle(['dforge · settings · automatic', 'dforge · automatic'], room), ...groups.flatMap(rows => [[], ...rows])];
}
