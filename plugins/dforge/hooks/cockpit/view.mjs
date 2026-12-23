// The cockpit's header, its cards and the auto run's question as rows of runs, each cut to
// its width, so what the tree holds is what a surface draws. A run with a
// `button` is that button, its text the cells it takes. Pure: the mod hands it readings.
import { billingLabel, modelName } from './account.mjs';
import { MOST_WAKES, agentName, waitAge, workWords } from './agents.mjs';
import { pickKey } from './deferred.mjs';
import { iconsOf } from './icons.mjs';
import { asksLeft } from './landing.mjs';
import { agoText, cellWidth, duration, kTokens, limitForecast, limitLabel, runsCut, runsWidth, stackedRuns, track, withoutControls } from './meter.mjs';
import { currentPhase, currentPhases, phaseWords, pieceName, reportSummary, settledPhases, stuckOf } from './model.mjs';
import { CHANGE_STATES, NAMED } from './repo.mjs';
import { choiceWords, plannedSessions } from './run.mjs';
import { LANDING_ORDER, deferredWords, otherPlan, statusOf } from './status.mjs';

export const TITLES = { account: 'Account', context: 'Context', shells: 'Shells', agents: 'Agents', plans: 'Plans', repo: 'Repo' };
export const COLORS = { account: 'gray', context: 'cyan', shells: 'yellow', agents: 'green', plans: 'magenta', repo: 'blue' };
/** Narrower than this, the headlines shorten and the settings rows split. */
const NARROW = 48;
/** Where the counting of a folder's files ends. */
export const FOLDER_COUNTED = 1000;

export const run = (text, look = {}) => ({ text, ...look });
export const dim = text => run(text, { dim: true });
export const tone = color => ({ color });
export const loud = color => ({ color, bold: true });
/** As the terminal draws a button; `at` tells one of several with the same label. */
export const button = (label, at) => run(`[ ${label} ]`, { button: label, ...(at === undefined ? {} : { at }) });

/** Words wrapped greedily to `width` cells, a word longer than the row cut. */
export function wrap(text, width) {
  const rows = [];
  let row = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = row === '' ? word : `${row} ${word}`;
    if (cellWidth(next) <= width || row === '') row = next;
    else {
      rows.push(row);
      row = word;
    }
  }
  if (row !== '') rows.push(row);
  return rows;
}

// Between two words, but not ahead of a size's unit.
const BETWEEN = /\s+(?![KMGT]?B\b)/;
/** Words over as many rows as they take, none cut: one longer than a row is broken after a slash or a dash. */
function wrapWhole(text, width) {
  const rows = [''];
  const add = (part, lead) => {
    const joined = `${rows[rows.length - 1]}${rows[rows.length - 1] === '' ? '' : lead}${part}`;
    if (cellWidth(joined) <= width) rows[rows.length - 1] = joined;
    else rows.push(part);
  };
  for (const word of String(withoutControls(text)).split(BETWEEN).filter(Boolean)) {
    if (cellWidth(word) <= width) add(word, ' ');
    else (word.match(/[^/-]*[/-]|[^/-]+/g) ?? []).flatMap(part => (cellWidth(part) <= width ? [part] : [...part])).forEach((part, index) => add(part, index === 0 ? ' ' : ''));
  }
  return rows.filter(row => row !== '');
}

/** A path kept to `width` cells by as many of its last folders as fit; by its end where not even its last part does. */
export function shortPath(path, width) {
  if (cellWidth(path) <= width) return path;
  const folders = path.split('/');
  const from = folders.findIndex((_, at) => cellWidth(`…/${folders.slice(at).join('/')}`) <= width);
  return from < 0 ? endOf(path, width) : `…/${folders.slice(from).join('/')}`;
}

/** A name kept to `width` cells by cutting its front: what tells it apart is at its end. */
export function endOf(name, width) {
  if (cellWidth(name) <= width) return name;
  const chars = [...name];
  let end = '';
  while (chars.length > 0 && cellWidth(`…${chars[chars.length - 1]}${end}`) <= width) end = chars.pop() + end;
  return `…${end}`;
}

/** 1000000 → "1M"; other windows as kTokens gives them. */
export function windowLabel(tokens) {
  return tokens % 1_000_000 === 0 ? `${tokens / 1_000_000}M` : kTokens(tokens);
}

const ownButton = (label, look = {}) => run(label, { ...look, button: label });
// The arrows of the header lead to another plan, from a list to any.
const hasArrows = ({ count, isList }) => count > (isList ? 0 : 1);

/**
 * The header, one row at every width from 36 on: the chip, the version, the
 * place of the plan on show among the open ones between its arrows, Settings
 * and Refresh. When room runs out the version goes first, then the words of the
 * place, last the place. `isList`: a list stands in the plans' place, and the
 * arrows lead to them.
 */
export function headerRow(input, width) {
  const { forms, right } = headerParts(input);
  return spread(forms.find(one => runsWidth(one) + 1 + runsWidth(right) <= width) ?? forms.at(-1), right, width);
}

/** The same in the whole view, where the host writes a key before each button (`s: Settings`, three cells each): too narrow for that, the two at the right take a row of their own (plan 2026-12-23-0010-cockpit-layout, F1). */
export function wholeHeaderRows(input, width) {
  const { forms, right } = headerParts(input);
  const [atLeft, atRight] = [hasArrows(input) ? 6 : 0, 6];
  const left = forms.find(one => runsWidth(one) + atLeft + 1 + runsWidth(right) + atRight <= width);
  return left === undefined ? [forms.at(-3), spread([], right, width - atRight)] : [spread(left, right, width - atLeft - atRight)];
}

/** The two ends of the header, the left one in its forms, the one that gives way least first. */
function headerParts({ version, index, count, isList }) {
  const [place, short] = isList ? [counted(count, 'plan'), String(count)] : [`${index + 1} of ${count}`, `${index + 1}/${count}`];
  const [previous, next] = ['◂', '▸'].map(label => ownButton(label, tone('magenta')));
  const left = (after, words) => [run(' dforge ', { ...loud('ink'), on: 'magenta' }), after, ...(hasArrows({ count, isList }) ? [previous, run(words), next] : [])];
  const right = [ownButton('Settings'), run('  '), ownButton('Refresh')];
  const forms = [...(version === null ? [] : [left(dim(` v${version}  `), ` ${place} `)]), left(run('  '), ` ${place} `), left(run(' '), ` ${short} `), left(run(' '), ' ')];
  return { forms, right };
}

/** The button that `key` presses in the dock, where none of the host's has it (plan 2026-12-23-0010-cockpit-layout, D13): one of the header over the cards, Back on a page; null for none. */
export function headKey({ key, view, count, isList }) {
  if (key === 'b') return view === 'cards' ? null : 'Back';
  if (view !== 'cards') return null;
  const label = { s: 'Settings', r: 'Refresh', '[': '◂', ']': '▸' }[key];
  return ['◂', '▸'].includes(label) && !hasArrows({ count, isList }) ? null : label;
}

/** The phases shown: at most 7, the current one with 3 before and 3 after. */
export function phaseWindow(phases, current) {
  const at = typeof current === 'number' ? phases.findIndex(phase => phase.n === current) : -1;
  if (phases.length <= 7 || at < 0) return { shown: phases.slice(0, 7), before: 0, after: Math.max(0, phases.length - 7) };
  const start = Math.max(0, Math.min(at - 3, phases.length - 7));
  return { shown: phases.slice(start, start + 7), before: start, after: phases.length - start - 7 };
}

const clean = one => ({ ...one, text: withoutControls(one.text) });

// The fewest cells a title of its own keeps beside its headline (D7), and the blanks between the two.
const TITLE_LEAST = 10;
const HEAD_GAP = 2;

const SEPARATOR = ' · ';

// As many parts of a headline as fit `room`: the last go first.
function fittingHead(headline, room) {
  let head = headline;
  while (runsWidth(head) > room) {
    const at = head.findLastIndex(one => one.text === SEPARATOR);
    if (at <= 0) return runsCut(head, Math.max(0, room));
    head = head.slice(0, at);
  }
  return head;
}

// A card: every run cleaned, every row cut to the width, the headline to what
// its title leaves. A title of its own (Account's email, Repo's name) is cut at
// its end so that the headline stays whole; with `isInk` it is drawn in the ink,
// and `titleColor` is '' then, else the card's colour.
function card(key, headline, rows, width, color, icon, own = null, isInk = false) {
  const beside = width - cellWidth(`▾ ${icon} `) - HEAD_GAP;
  const head = fittingHead((Array.isArray(headline) ? headline : [dim(headline)]).map(clean).filter(one => one.text !== ''), beside - (own === null ? cellWidth(TITLES[key]) : TITLE_LEAST));
  const title = own === null ? TITLES[key] : cutText(withoutControls(own), Math.max(TITLE_LEAST, beside - runsWidth(head)));
  return {
    key,
    title,
    titleColor: isInk ? '' : color,
    icon,
    color,
    headline: head,
    rows: rows.map(row => runsCut(row.map(clean).filter(one => one.text !== ''), width)),
  };
}

const BROKEN_ROWS = 3;
/** The card that `build` makes. One that throws, for the host may send a value it cannot take, has its name and the reason: it takes no other card down (plan 2026-12-22-2352-removing-pressing-showing, D7). */
export function builtCard(key, build, width, ic = iconsOf()) {
  try {
    return build();
  } catch (error) {
    const why = wrapWhole(String(error?.message ?? error), width).slice(0, BROKEN_ROWS);
    return card(key, [run('could not be drawn', loud('red'))], why.map(row => [dim(row)]), width, COLORS[key], ic(key));
  }
}

/** Parts laid on rows, as many on a row as fit `width`, `gap` between them. */
export function wrapParts(parts, width, gap = '  ') {
  const rows = [];
  let row = [];
  for (const part of parts) {
    if (row.length > 0 && runsWidth(row) + cellWidth(gap) + runsWidth(part) > width) {
      rows.push(row);
      row = [...part];
    } else row = row.length === 0 ? [...part] : [...row, run(gap), ...part];
  }
  rows.push(row);
  return rows;
}
// What stands between them in the cards of the new layout.
const GAP = '   ';

const cutText = (text, width) => runsCut([{ text }], width).map(one => one.text).join('');

/** The colour of a usage bar this near its end (1), by the rounded figure: green, yellow from 50%, orange from 75%, red from 90%. */
export function heatOf(share) {
  const percent = Math.round(share * 100);
  if (percent >= 90) return 'red';
  if (percent >= 75) return 'orange';
  return percent >= 50 ? 'yellow' : 'green';
}

const percentOf = share => Math.round(share * 100);

/** A bar's cells: the filled ones in its colour, the rest dim, `┃` at `mark`. Its first run says what it shows, for a surface that draws a bar as something else (plan 2026-12-23-0010-cockpit-layout, Interfaces). */
export function barRuns(share, color, width, mark = null) {
  const cells = width > 0 ? track(share, width, mark === null ? [] : [{ at: mark, glyph: '┃', name: 'yellow' }]) : [];
  const lookOf = cell => (cell.kind === 'fill' ? tone(color) : cell.kind === 'mark' ? loud(cell.mark) : { dim: true });
  return cells.map((cell, index) => run(cell.text, { ...lookOf(cell), kind: 'bar', ...(index === 0 ? { share, ...(mark === null ? {} : { mark }) } : {}) }));
}

// The cells of a bar's label, and of its figure: `▲ 100%` with a blank before it.
const LABELLED = 4;
const FIGURE = 7;

/** A bar with its label before it and its percent behind, `▲` before one that warns. A row too narrow for a bar keeps both. */
export function meterRow(label, share, color, width, isWarning = false) {
  const labelled = Math.max(LABELLED, cellWidth(label) + 1);
  return [run(label.padEnd(labelled), loud('gray')), ...barRuns(share, color, width - labelled - FIGURE), run(`${isWarning ? '▲ ' : ''}${percentOf(share)}%`.padStart(FIGURE), loud(color))];
}

// Buttons two spaces apart, as many on a row as fit.
const buttonRows = (labels, width) => (labels.length === 0 ? [] : wrapParts(labels.map(label => [button(label)]), width));

// ---- Account ----

const WINDOWED = ['five_hour', 'seven_day'];
// Its last figure is of the window before: the host tells the next one with the next reply.
const hasReset = (limit, now) => typeof limit.resetsAt === 'number' && limit.resetsAt <= now;

// How long before its reset a limit runs out at the pace so far, in words: none when it lasts, to the minute; null when nobody can say.
function earlyBy({ kind, percent, resetsAt }, now) {
  const forecast = limitForecast(kind, percent, resetsAt, now);
  return typeof forecast === 'number' ? duration(resetsAt - now - forecast) : forecast === 'pace' ? '' : null;
}

// One rate limit: its bar, then its time, that of the five hours always and that of the week only as it warns. Colour, mark
// and words go by the figure that stands there, 99.6% as 100%; only a real 100% is used up.
function limitRows(limit, now, width) {
  const label = limitLabel(limit.kind);
  if (hasReset(limit, now)) return [[run(`${label} `.padEnd(LABELLED), loud('gray')), dim('has reset since the last reply')]];
  const heat = heatOf(limit.percent / 100);
  const bar = meterRow(label, limit.percent / 100, heat, width, heat === 'red');
  if (!WINDOWED.includes(limit.kind) || typeof limit.resetsAt !== 'number') return [bar];
  const lead = run(' '.repeat(LABELLED));
  const left = duration(limit.resetsAt - now) || 'under a minute';
  if (limit.percent >= 100) return [bar, [lead, run(`used up, back in ${left}`, tone('red'))]];
  const early = earlyBy(limit, now);
  if (limit.kind !== 'five_hour' && heat !== 'red' && !early) return [bar];
  if (early === null) return [bar, [lead, dim(`${left} left`)]];
  const pace = early === '' ? run('on pace', tone('green')) : run(`runs out ${early} early`, tone(heat === 'red' ? 'red' : 'orange'));
  return [bar, [lead, dim(`${left} left  `), pace]];
}

// The model, the effort and Remote Control, of which there is no word before it was heard (D8).
function engineParts(engine, remote, ic) {
  const parts = [[engine?.model ? run(modelName(engine.model), loud('cyan')) : dim('model after the first request')]];
  if (engine?.model && (engine.effort ?? '') !== '') parts.push([run(`${ic('effort')} ${engine.effort}`, tone('yellow'))]);
  if (remote !== null) parts.push([run(`${ic('remote')} remote ${remote ? 'on' : 'off'}`, remote ? tone('green') : { dim: true })]);
  return parts;
}

/**
 * The Account card (C1, C2, C7, D1A): titled with the email, the model, the
 * effort and Remote Control, and the usage limits; without a login the folder
 * of the profile, which then stands for it. Framed in the account's colour,
 * gray without an email. The headline is the plan; from 90% it names the limit
 * nearest its end before that, and `account.isStale`, a last reread that
 * failed, before both: as many as leave the title its cells, in a narrow pane
 * the first alone, and that warning beside `stale`.
 */
export function accountCard({ account, engine, remote, limits, hasReply, now, showLimits }, width, ic = iconsOf()) {
  const color = account.email ? account.color : 'gray';
  const ordered = [...WINDOWED.flatMap(kind => limits.filter(one => one.kind === kind)), ...limits.filter(one => !WINDOWED.includes(one.kind))];
  const rows = wrapParts(engineParts(engine, remote, ic), width, GAP);
  if (!account.email) rows.push([dim(`${ic('path')} ${shortPath(account.key, width - cellWidth(`${ic('path')} `))}`)]);
  const isShowingLimits = showLimits && account.isRead;
  if (isShowingLimits) {
    if (!hasReply) rows.push([dim('limits after the first reply')]);
    else if (limits.length === 0) rows.push([dim('no usage limits on this account')]);
    else for (const limit of ordered) rows.push(...limitRows(limit, now, width));
  }
  const nearest = isShowingLimits && hasReply ? ordered.filter(one => !hasReset(one, now)).reduce((most, one) => (most === null || one.percent > most.percent ? one : most), null) : null;
  const isWarning = nearest !== null && heatOf(nearest.percent / 100) === 'red';
  const plan = account.plan?.replace(/^Claude /, '') ?? billingLabel(account.billing);
  const says = [
    account.isStale ? run('stale', loud('yellow')) : null,
    isWarning ? run(`▲ ${limitLabel(nearest.kind)} ${percentOf(nearest.percent / 100)}%`, loud('red')) : null,
    plan !== null ? run(plan, loud(color)) : account.isRead && !account.hasLogin ? dim('no claude.ai login') : null,
  ].filter(one => one !== null);
  const headline = says.slice(0, width >= NARROW - 4 ? says.length : account.isStale && isWarning ? 2 : 1).flatMap((one, index) => (index === 0 ? [one] : [dim(SEPARATOR), one]));
  return card('account', headline, rows, width, color, ic('account'), account.email || null, Boolean(account.email));
}

// ---- Context ----

// On no plan there is nothing to name but that.
const NO_PLAN_DUE = 'handoff due';

/**
 * What Context says under its bar past the budget (plan
 * 2026-12-20-2304-handoff-in-time, D6): of the plan the session is on, `plan`
 * null for none. `isFar`: past the second line, where a build stops inside its
 * phase; `isVerifying`: the session is in Verify, not before it.
 */
export function dueWords({ plan, isFar = false, isVerifying = false }) {
  if (plan === null) return NO_PLAN_DUE;
  const current = currentPhase(plan.phases);
  if (current === 'built') return isVerifying ? 'hand off after this step' : 'hand off before Verify';
  // Each phase is handed off at its end, a group `in parallel` too (D8).
  const phase = current === null ? 'this phase' : phaseWords([current]);
  return isFar ? `hand off now, inside ${phase}` : `hand off after ${phase}`;
}

/** What `h` does where no button has it (UX-1, UX-4): `busy`, a note is being written; `press`, Context is folded; null for nothing, Context hidden among it. */
export function handKey({ view, hidden, collapsed, isWriting, hasButton }) {
  if (view !== 'cards' || hidden.includes('context')) return null;
  if (isWriting) return 'busy';
  return hasButton && collapsed.includes('context') ? 'press' : null;
}

// A list broken after its commas: a thing stays whole on its row, but for one longer than a row.
function listRows(text, width) {
  const rows = [''];
  const parts = String(withoutControls(text)).split(', ');
  parts.forEach((one, index) => {
    const part = index < parts.length - 1 ? `${one},` : one;
    const joined = `${rows[rows.length - 1]} ${part}`.trim();
    if (cellWidth(joined) <= width) rows[rows.length - 1] = joined;
    else rows.push(...(cellWidth(part) <= width ? [part] : wrapWhole(part, width)));
  });
  return rows.filter(row => row !== '');
}

// What the session has to do, with Hand off at the end of its first row; in a narrow pane at the end of the next.
function handRows({ words = null, isWriting = false, lacks = null, hasButton }, width, ic) {
  const press = [button('Hand off')];
  const isBeside = hasButton && width >= NARROW - 4;
  const mark = isWriting ? run(`${ic('wait')} `, tone('cyan')) : run('▲ ', loud('yellow'));
  const lead = cellWidth(mark.text);
  const says = isWriting ? 'the session writes its note' : lacks === null ? words : `the note lacks: ${lacks}`;
  const rows = listRows(says, width - lead - (isBeside ? runsWidth(press) + 1 : 0)).map((text, index) => [index === 0 ? mark : run(' '.repeat(lead)), run(text, isWriting ? {} : loud('yellow'))]);
  if (isBeside) rows[0] = spread(rows[0], press, width);
  else if (hasButton) rows.push(spread([], press, width));
  return rows;
}

// How much of what the session sent the prompt cache had; nothing before a request was counted.
function cacheParts(spent, ic) {
  if (!spent || spent.input === 0) return [];
  const percent = Math.floor((spent.cached / spent.input) * 100);
  return [run(`${ic('cache')} ${percent}% cache hit`, tone(percent >= CACHE_WELL ? 'green' : 'yellow'))];
}
const CACHE_WELL = 80;

/**
 * The Context card (C1, C2, C3*, O1–O5): the whole window as a bar, `┃` at the
 * budget and its colour by how near the context is to that; what the session
 * has to do; and the share of its input that the prompt cache had. The headline
 * is the context of the budget, `▲` from 90% of it on. `effective` is the
 * budget in force. `hand`: the words of dueWords, drawn past the budget alone;
 * or, at any size, that the session writes its note after a press, or what that
 * note lacks. On no plan the figure says it already, and Hand off stands beside
 * the cache. `spent` is the session's token counts.
 */
export function contextCard({ context, effective, hand = null, spent = null }, width, ic = iconsOf()) {
  const isRead = typeof context?.tokens === 'number';
  const line = isRead ? (effective * context.window) / 100 : 0;
  const isPressed = hand !== null && (hand.isWriting === true || typeof hand.lacks === 'string');
  const isDue = !isPressed && hand !== null && isRead && context.tokens > line;
  const isBare = isDue && hand.hasButton && hand.words === NO_PLAN_DUE;
  const cache = cacheParts(spent, ic);
  const under = [
    ...(isPressed || (isDue && !isBare) ? handRows(hand, width, ic) : []),
    ...(isBare ? [spread(cache, [button('Hand off')], width)] : cache.length > 0 ? [cache] : []),
  ];
  const cardOf = (headline, first) => card('context', headline, [first, ...under], width, COLORS.context, ic('context'));
  if (!isRead) return cardOf('no reading yet', [dim('Shown after the first reply.')]);
  const { tokens, window } = context;
  const heat = heatOf(tokens / line);
  const size = ` ${windowLabel(window)}`;
  const stale = context.isStale ? [run('stale', loud('yellow')), dim(SEPARATOR)] : [];
  const figure = `${heat === 'red' ? '▲ ' : ''}${kTokens(tokens)}`;
  // The budget's own figure gives way first: the bar's mark shows it.
  const whole = `${figure} of ${kTokens(line)}`;
  const room = width - cellWidth(`▾ ${ic('context')} ${TITLES.context}`) - HEAD_GAP - runsWidth(stale);
  return cardOf([...stale, run(cellWidth(whole) <= room ? whole : figure, loud(heat))], [...barRuns(tokens / window, heat, width - cellWidth(size), effective / 100), dim(size)]);
}

// ---- What runs: Shells and Agents ----

const RUNNING_SHOWN = 3;
// The kinds that keep their name, the most called first; the rest are the others.
const HUES = ['blue', 'orange', 'green', 'magenta', 'cyan'];
const KIND = 26;

/** A name at the left, cut for what stands at the right end of the row. */
export function spread(left, right, width) {
  const cut = runsCut(left.map(clean), Math.max(0, width - runsWidth(right) - 1));
  return [...cut, run(' '.repeat(Math.max(0, width - runsWidth(cut) - runsWidth(right))), { kind: 'gap' }), ...right];
}

// What runs in a card, the longest first: three by name, each with its age at the row's end.
const namedRows = (key, running, now, width) => running.slice(0, RUNNING_SHOWN).map(one => spread([run('● ', tone(COLORS[key])), run(one.name)], [dim(waitAge(now - one.since))], width));
const moreRows = running => (running.length > RUNNING_SHOWN ? [[dim(`  +${running.length - RUNNING_SHOWN} more`)]] : []);

// The headline of a folded card that alone says what the session waits for: the longest, since when, and how many more (plan 2026-12-23-0010-cockpit-layout, Decision 9).
function longestHead(key, running, now, width, ic) {
  const [{ name, since }, ...others] = running;
  const tail = `${SEPARATOR}${waitAge(now - since)}${others.length > 0 ? ` +${others.length}` : ''}`;
  const room = width - cellWidth(`▸ ${ic(key)} ${TITLES[key]}`) - HEAD_GAP - cellWidth(tail);
  return [run(cutText(name, Math.max(1, room)), loud(COLORS[key])), dim(tail)];
}

// How often the session was woken to keep its prompt cache. The last time warns: in a narrow pane what was kept warm goes first.
function warmRow(kept, width, ic) {
  if (kept < MOST_WAKES) return [run(`${ic('cache')} cache kept warm ${kept} of ${MOST_WAKES} times`, tone('green'))];
  const words = `kept warm ${kept} of ${MOST_WAKES} times, no more`;
  return [run('▲ ', loud('yellow')), run(cellWidth(`▲ cache ${words}`) <= width ? `cache ${words}` : words, tone('yellow'))];
}

const ONLY_WATCHES = 'only watching';

/**
 * The Shells card (W1–W5, W7, H4, X10): the commands and what else runs beside
 * the session, the longest first, those that are no command counted by their
 * kind; what only watches, `watching`, in one dim row; and `kept`, how often the
 * session was woken meanwhile. `running` is shellsOf's, `now` the time that the
 * ages are counted to. Null when nothing runs or watches.
 */
export function shellsCard({ running, watching, kept, now, isCollapsed }, width, ic = iconsOf()) {
  if (running.length === 0 && watching === null) return null;
  const rows = namedRows('shells', running, now, width);
  rows.push(...(running.some(one => one.kind !== 'shell') ? [[dim(`  ${workWords(running)}`)]] : moreRows(running)));
  if (watching !== null) {
    const watches = `${ic('watch')} ${watching}`;
    const both = `${watches}${SEPARATOR}${ONLY_WATCHES}`;
    rows.push([dim(running.length > 0 && cellWidth(both) <= width ? both : watches)]);
  }
  if (running.length > 0 && kept > 0) rows.push(warmRow(kept, width, ic));
  const headline = running.length === 0 ? ONLY_WATCHES : isCollapsed ? longestHead('shells', running, now, width, ic) : [run(`${running.length} running`, loud('yellow'))];
  return card('shells', headline, rows, width, COLORS.shells, ic('shells'));
}

/**
 * The Agents card (G1–G3, W6, X10): the agents that run, the longest first, by
 * what they do and since when; then one bar of every call so far, split by
 * kind. `totals` is agentTotals', `now` the time that the ages are counted to.
 * `isAlone`: no shell runs, so that this card says how often the session was
 * woken, `kept`, and folded what it waits for.
 */
export function agentsCard({ totals, now, kept = 0, isAlone = false, isCollapsed = false }, width, ic = iconsOf()) {
  const { count, types } = totals;
  const running = totals.running.map(one => ({ name: agentName(one), since: one.startedAt })).sort((a, b) => a.since - b.since);
  const rows = [...namedRows('agents', running, now, width), ...moreRows(running)];
  if (isAlone && kept > 0) rows.push(warmRow(kept, width, ic));
  const kinds = types.slice(0, HUES.length).map((one, index) => ({ name: cutText(agentName(one), KIND), count: one.count, hue: HUES[index] }));
  const others = types.slice(HUES.length).reduce((sum, one) => sum + one.count, 0);
  if (others > 0) kinds.push({ name: 'others', count: others, hue: 'gray' });
  const cells = stackedRuns(kinds.map(one => one.count), width);
  rows.push(kinds.map((one, index) => run('█'.repeat(cells[index]), { ...tone(one.hue), kind: 'stack', share: one.count / count })));
  rows.push(...wrapParts(kinds.map(one => [run('■ ', tone(one.hue)), run(`${one.name} `), run(String(one.count), { bold: true })]), width, GAP));
  const calls = counted(count, 'call');
  const headline =
    running.length === 0
      ? [run(calls, loud('green'))]
      : isAlone && isCollapsed
        ? longestHead('agents', running, now, width, ic)
        : [run(`${running.length} running`, loud('green')), dim(SEPARATOR), run(calls)];
  return card('agents', headline, rows, width, COLORS.agents, ic('agents'));
}

// ---- Plans ----

const rule = (color, width) => [run('─'.repeat(width), { ...tone(`${color}-rule`), kind: 'rule' })];

// What was not read of a file.
const problemRows = (problems, width) => problems.flatMap(problem => wrap(problem, width - 2).map((text, index) => [run(index === 0 ? '× ' : '  ', index === 0 ? loud('red') : {}), run(text)]));

// A phase left out for an item (plan 2026-12-22-0422-runs-to-the-end, D3): what holds it beside its name, else on a row below.
function deferredPhaseRows({ n, name, deferred }, width, lead) {
  const words = `deferred${deferred.length === 0 ? '' : `, item${deferred.length === 1 ? '' : 's'} ${deferred.join(', ')}`}`;
  const head = [run(lead, loud('yellow')), run(`${n} ${name}`)];
  const inline = [...head, dim(`${SEPARATOR}${words}`)];
  return runsWidth(inline.map(clean)) <= width ? [inline] : [head, [dim(`${' '.repeat(cellWidth(lead))}${words}`)]];
}

// ---- Handoffs: what a Resume goes on from (plan 2026-12-20-1505-resume-button) ----

const LISTED = 5;
const pagesOf = n => Math.max(1, Math.ceil(n / LISTED));
/** How many pages the list of `n` handoffs has, or of `n` designs. */
export const handoffPages = pagesOf;

// One page of a list that stands in the plan's place (plan 2026-12-23-0010-cockpit-layout, D4): what it shows, and its headline, "6-7 of 7 deferred" from the second page on. `words`: those of so many, else of the part of them.
function pageOf(all, page, words, color) {
  const from = (page % pagesOf(all.length)) * LISTED;
  const shown = all.slice(from, from + LISTED);
  const place = from === 0 ? '' : `${from + 1}${shown.length > 1 ? `-${from + shown.length}` : ''} of `;
  return { shown, isPaged: all.length > LISTED, headline: [run(`${place}${words}`, loud(color))] };
}
// A list's last rows: what stands at the left of its buttons, a rule above them; why a press did nothing below.
function listEnd(buttons, { color, left = null, said = null }, width) {
  const keys = wrapParts(buttons.map(one => [one]), width);
  const [first] = keys;
  const isBeside = left === null || (keys.length === 1 && cellWidth(left) + 1 + runsWidth(first) <= width);
  const words = left === null ? [] : [dim(left)];
  return [rule(color, width), ...(isBeside ? [] : [words]), ...keys.map((row, index) => spread(isBeside && index === 0 ? words : [], row, width)), ...(said === null ? [] : saidRows('× ', loud('red'), said, width))];
}
const listCard = ({ headline }, rows, width, ic) => card('plans', headline, rows, width, COLORS.plans, ic('plans'));
// The rows of each entry, a rule between two.
const ruled = (blocks, color, width) => blocks.flatMap((rows, index) => (index === 0 ? rows : [rule(color, width), ...rows]));

/**
 * The list of handoffs in the place of the plan (plan
 * 2026-12-20-1505-resume-button, D8), five to a page: each note with its own
 * Resume and its whole next step. `usedPlan`: the plan whose auto run is on;
 * `canResume`: a mod can clear only in the terminal (D12).
 */
export function handoffsCard({ notes, page, usedPlan, canResume, now }, width, ic = iconsOf()) {
  const at = pageOf(notes, page, counted(notes.length, 'handoff'), 'blue');
  const blocks = at.shown.map(({ path, name, step, plan, mtimeMs, isQuestions }) => {
    const isUsed = plan !== null && plan === usedPlan;
    const end = isUsed ? [dim('in use by the run')] : canResume ? [button('Resume', notes.length === 1 ? undefined : path)] : [];
    const when = `${isQuestions ? 'questions for you, ' : plan === null ? 'no plan yet, ' : ''}${agoText(now - mtimeMs)}`;
    const head = [run(`${ic('note')} `, loud('blue')), run(name, { bold: true })];
    return [end.length === 0 ? head : spread(head, end, width), ...(step === null ? [] : wrapWhole(step, width)).map(text => [run(text)]), [dim(when)]];
  });
  const buttons = [button('Close list', HANDOFFS_LIST), ...(at.isPaged ? [button('More')] : [])];
  return listCard(at, [...ruled(blocks, 'blue', width), ...listEnd(buttons, { color: 'blue' }, width)], width, ic);
}

// ---- Designs without a plan (plan 2026-12-23-0010-cockpit-layout, D5) ----

const DESIGNS_SHOWN = 3;
/** What the buttons of these two lists carry, for `Close list` and `More` are the Deferred list's too. */
export const HANDOFFS_LIST = 'handoffs';
export const DESIGNS_LIST = 'designs';
const partsWords = ({ left }) => counted(left.length, 'part');

/**
 * What is settled and has no plan yet, in the Plans card: with no open plan
 * each design with its Plan, three at most, `said` telling why a press sent
 * nothing (X5, M6); beside an open one (`isBeside`) how many there are (X16).
 */
function designRows({ designs, isBeside = false, said = null }, width, ic = iconsOf()) {
  if (designs.length === 0) return [];
  const icon = run(`${ic('design')} `, tone('cyan'));
  const show = button('Show', DESIGNS_LIST);
  if (isBeside) return [spread([icon, run(`${counted(designs.length, 'design')} to plan`)], [show], width)];
  const rows = designs.slice(0, DESIGNS_SHOWN).map(({ path, name, parts }) => {
    const plan = button('Plan', path);
    const room = width - runsWidth([icon, plan]) - 1;
    // The words go before the name does; a figure stays.
    const tails = parts === null ? [`${SEPARATOR}not planned`, ''] : [`${SEPARATOR}${partsWords(parts)} to plan`, `${SEPARATOR}${partsWords(parts)}`];
    const tail = tails.find(one => cellWidth(plainText(name)) + cellWidth(one) <= room) ?? tails[1];
    return spread([icon, run(cutText(plainText(name), room - cellWidth(tail))), dim(tail)], [plan], width);
  });
  const more = designs.length - DESIGNS_SHOWN;
  if (more > 0) rows.push(spread([dim(`  +${more} more`)], [show], width));
  return said === null ? rows : [...rows, ...saidRows('× ', loud('red'), said, width)];
}

/** The list of them in the plan's place (X17), five to a page: of a design in parts it names those that are left. */
export function designsCard({ designs, page, now, said = null }, width, ic = iconsOf()) {
  const at = pageOf(designs, page, `${designs.length} to plan`, 'cyan');
  const blocks = at.shown.map(({ path, name, mtimeMs, parts }) => {
    const left = parts === null ? `not planned, ${agoText(now - mtimeMs)}` : `${parts.left.length} of ${counted(parts.all, 'part')} to plan: ${named(parts.left, LISTED)}`;
    return [spread([run(`${ic('design')} `, loud('cyan')), run(name, { bold: true })], [button('Plan', path)], width), ...wrapWhole(left, width).map(text => [dim(text)])];
  });
  const buttons = [button('Close list', DESIGNS_LIST), ...(at.isPaged ? [button('More', DESIGNS_LIST)] : [])];
  return listCard(at, [...ruled(blocks, 'magenta', width), ...listEnd(buttons, { color: 'magenta', said }, width)], width, ic);
}

// ---- The auto run in Plans (D9) ----

const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// Text in three rows at most, the last one cut.
function inThree(text, width) {
  const rows = wrap(text, width);
  return rows.length <= 3 ? rows : [...rows.slice(0, 2), cutText(`${rows[2]} …`, width)];
}

// ---- A plan in a worktree, its landing and its removal (plan 2026-12-21-2012-worktrees) ----

// A mark or an icon, then words wrapped under it, indented by what it takes.
export const saidRows = (mark, look, text, width) => wrapWhole(text, width - cellWidth(mark)).map((one, index) => [index === 0 ? run(mark, look) : run(' '.repeat(cellWidth(mark))), run(one)]);

// In place of a landing's buttons while a press on one of them is at work.
const SENDING = dim('sending…');

// ---- Runs to the end: a landing by itself, and what was left to the owner (plan 2026-12-22-0422-runs-to-the-end) ----

const LANDING_KEYS = {
  'not landed': ['Merge', 'Pull request', 'Dismiss'],
  kept: ['Merge', 'Pull request', 'Dismiss'],
  open: ['Dismiss'],
  'pull request': ['It is merged', 'Dismiss'],
  landed: ['Dismiss'],
  left: ['Dismiss'],
};
/** Of how many other plans the landing is shown. */
const LANDINGS_SHOWN = 3;
const plainText = text => String(withoutControls(text ?? ''));

// ---- Plans as it is drawn now (plan 2026-12-23-0010-cockpit-layout, D4) ----

// Buttons, or what stands in their place, at the right end of as many rows as they need.
const keyRows = (keys, width) => (keys.length === 0 ? [] : wrapParts(keys.map(one => [one]), width).map(row => spread([], row, width)));

const isBeside = (head, keys, width) => runsWidth(head) + 1 + runsWidth(keys) <= width;
const inOneRow = keys => keys.flatMap((one, index) => (index === 0 ? [one] : [run('  '), one]));

// Words behind their icon, with their buttons at the end of that row, else of the next.
function besideRows(icon, look, words, keys, width, ic) {
  const lead = `${ic(icon)} `;
  const row = inOneRow(keys);
  if (keys.length > 0 && isBeside([run(lead), run(words)], row, width)) return [spread([run(lead, look), run(words)], row, width)];
  return [...saidRows(lead, look, words, width).map(([mark, ...rest]) => [{ ...mark, ...look }, ...rest]), ...keyRows(keys, width)];
}

// Of what a run did by itself as much of the latest as two rows hold.
function lately(did, width) {
  const from = did.findIndex((_, index) => index === did.length - 1 || wrap(did.slice(index).join(SEPARATOR), width).length <= 2);
  return wrap(did.slice(Math.max(0, from)).join(SEPARATOR), width);
}

/** How the plan stands, from statusOf: its words with their buttons, else those at the end of a row below; between them why, what to say, and what a run did by itself. */
function statusRows({ icon, words, look, why, say, did, refused, then, buttons, busy, isWhole }, width, ic) {
  const lead = `${icon === '▸' ? icon : ic(icon)} `;
  const pad = run(' '.repeat(cellWidth(lead)));
  const room = width - cellWidth(lead);
  const under = (rows, own = {}) => rows.map(text => [pad, run(text, own)]);
  const below = [
    // A line to say that ends with the why stands in its place.
    ...(why === null || say?.endsWith(why) ? [] : under(isWhole ? wrapWhole(why, room) : inThree(why, room))),
    ...(say === null ? [] : under(wrapWhole(say, room), tone('cyan'))),
    ...(refused === null ? [] : under(inThree(refused, room))),
    ...under(lately(did, room), { dim: true }),
    ...(then === null ? [] : under([cutText(`then: ${then}`, room)], { dim: true })),
  ];
  const head = [run(lead, look), run(words, look)];
  if (busy !== null) return [spread(head, [dim(busy)], width), ...below];
  const keys = buttons.map(label => button(label));
  if (keys.length > 0 && isBeside(head, inOneRow(keys), width)) return [spread(head, inOneRow(keys), width), ...below];
  return [...wrapWhole(words, room).map((text, index) => [index === 0 ? head[0] : { ...pad, ...look }, run(text, look)]), ...below, ...keyRows(keys, width)];
}

// Right under how the plan stands: Land it with its two ways, or, with its branch on the remote, It is merged; a press at work in the buttons' place, else why the last one was refused.
function landItRows({ kind, refusal = null, isSending = false }, width) {
  const isRemote = kind === 'pull request';
  const keys = isSending ? [SENDING] : (isRemote ? ['It is merged'] : ['Merge', 'Pull request']).map(label => button(label));
  const head = [run(isRemote ? 'Merged on the remote?' : 'Land it')];
  const rows = isBeside(head, inOneRow(keys), width) ? [spread(head, inOneRow(keys), width)] : [head, ...keyRows(keys, width)];
  return refusal === null || isSending ? rows : [...rows, ...saidRows('× ', loud('red'), `Not landed: ${refusal}`, width)];
}

/** Whether the phases say how far the plan is: with no mark of a phase but a note, only the note does. */
const isCounted = ({ marked }, note) => marked || !note;

// The bar and the phases, with a report only while some are left out or still to build. Once nothing is left to build those left out are named alone.
function phaseRows(plan, note, hasReport, width, ic) {
  const { phases } = plan;
  if (phases === null || phases.length === 0) return [];
  const done = phases.filter(one => one.done);
  const out = phases.filter(one => !one.done && one.deferred !== undefined);
  const isLeft = done.length + out.length < phases.length;
  if (hasReport && !isLeft && out.length === 0) return [];
  const isKnown = isCounted(plan, note);
  const rows = [rule('magenta', width), ...(isKnown ? [meterRow(`${done.length}/${phases.length}`, done.length / phases.length, 'blue', width)] : [])];
  const outRows = one => deferredPhaseRows(one, width, `${ic('defer')} `);
  if (isKnown && !isLeft) return [...rows, ...out.flatMap(outRows)];

  const inHand = plan.marked ? currentPhases(phases) : isKnown ? [phases[0].n] : [];
  const { shown, before, after } = phaseWindow(phases, currentPhase(phases) ?? stuckOf(phases)?.phases[0] ?? null);
  for (const one of shown) {
    const name = `${one.n} ${one.name}`;
    if (out.includes(one)) rows.push(...outRows(one));
    else rows.push(one.done ? [run('✓ ', loud('green')), dim(name)] : inHand.includes(one.n) ? [run(`▸ ${name}`, loud('yellow'))] : [dim('○ '), run(name)]);
  }
  const beyond = [before > 0 ? `+${before} before` : '', after > 0 ? `+${after} after` : ''].filter(Boolean).join(SEPARATOR);
  return beyond === '' ? rows : [...rows, [dim(`  ${beyond}`)]];
}

// What stands at the end of a note's row: its Resume, `at` telling it from another one, or who has it.
const END_WORDS = { used: 'in use by the run', here: 'in use here' };
const endRuns = end => (end === null ? [] : [END_WORDS[end] === undefined ? button('Resume', end === 'main' ? undefined : end.at) : dim(END_WORDS[end])]);

// A note or a step under its head, whole; what does not fit beside the head is the last row.
function titledRows(title, rows, end, width, ic) {
  const head = [run(`${ic('note')} ${title}`, loud('blue'))];
  const right = endRuns(end);
  if (right.length === 0) return [head, ...rows];
  return isBeside(head, right, width) ? [spread(head, right, width), ...rows] : [head, ...rows, spread([], right, width)];
}

const wholeRows = (words, width) => (words === null ? [] : wrapWhole(words, width).map(text => [run(text)]));

function noteRows({ n, step, next }, end, width, ic) {
  const isPressed = end !== null && END_WORDS[end] === undefined;
  return titledRows(n === null ? 'handoff note' : `handoff note ${n}`, wholeRows(isPressed ? step : next, width), end, width, ic);
}

// The step an answer ended with: to send, or only to copy.
function nextRows({ text, isAsking, canResume }, width, ic) {
  const asks = isAsking ? saidRows('▲ ', loud('yellow'), 'A question above is still open.', width) : [];
  return [rule('blue', width), ...titledRows('next step', [...wholeRows(text, width), ...asks], canResume ? 'main' : null, width, ic)];
}

const othersRows = (n, width, ic) => besideRows('note', tone('blue'), `+${counted(n, 'other handoff')}`, [button('Handoffs')], width, ic);

// A dot a gate: passed, failed, in doubt, left to CI; then how many passed, below them where it does not fit.
function gateRows({ gates, gateRows: read = [] }, width, ic) {
  const doubt = read.filter(({ result, said }) => result === 'doubt' && said !== '').length;
  const { pass, fail, ci } = gates;
  const all = pass + fail + ci;
  if (all === 0) return [];
  const indent = cellWidth(`${ic('gate')} gates `);
  const dots = [[pass, '●', tone('green')], [fail - doubt, '×', loud('red')], [doubt, '?', loud('yellow')], [ci, '○', { dim: true }]].flatMap(([n, sign, look]) => Array.from({ length: n }, () => run(sign, look)));
  const inRow = Math.max(1, Math.floor((width - indent) / 2));
  const rows = [];
  for (let at = 0; at < dots.length; at += inRow) rows.push([...(at === 0 ? [run(`${ic('gate')} `), run('gates ')] : [run(' '.repeat(indent))]), ...dots.slice(at, at + inRow).map((one, index) => (index === 0 ? one : { ...one, text: ` ${one.text}` }))]);
  const words = `${pass} of ${all} pass${doubt > 0 ? `, ${doubt} in doubt` : ''}${ci > 0 ? `, ${ci} on CI` : ''}`;
  if (runsWidth(rows.at(-1)) + 2 + cellWidth(words) <= width) rows.at(-1).push(dim(`  ${words}`));
  else rows.push([run(' '.repeat(indent)), dim(words)]);
  return rows;
}

const isRead = report => report !== null && !('error' in report);

/**
 * What the plan's report counts, null without one: an ask without a row is one that is open. Of one in a worktree only the
 * counts are known here, and none stand beside its open pull request.
 */
function countsOf({ report, worktree, land }, plan) {
  if (plan !== null && isRead(report)) {
    const { done, total } = reportSummary(report);
    return { done, total: total + asksLeft(plan, report).missing.length, gates: report.gates, gateRows: report.gateRows };
  }
  if (report !== null || worktree?.kind !== 'report' || land?.kind === 'pull request') return null;
  const { done, total, gatesPass, gatesOnCi = 0, gatesTotal } = worktree.summary;
  return { done, total, gates: { pass: gatesPass, fail: gatesTotal - gatesPass - gatesOnCi, ci: gatesOnCi } };
}

// Last of the plan's own: what its report counts, and its gates.
function reportedRows(counts, width, ic) {
  if (counts === null) return [];
  const { done, total } = counts;
  return [rule('green', width), ...(total > 0 ? [meterRow(`${done}/${total}`, done / total, 'green', width)] : []), ...gateRows(counts, width, ic)];
}

// The folder of a plan that a worktree builds: its phases show there alone.
function treeRow({ worktree }, width, ic) {
  const lead = run(`${ic('tree')} `, tone('green'));
  const name = plainText(worktree).split('/').pop();
  const room = width - cellWidth(lead.text);
  return [lead, ...(cellWidth(`worktree ${name}`) <= room ? [dim('worktree ')] : []), run(endOf(name, room))];
}

/** Whether a branch stands unlanded with nothing to land it by itself any more, which its headline says: a report that is all green would hide it (G3.84). A count that is not whole warns by itself. */
const isUnlanded = (landing, counts) => landing?.state === 'not landed' || (counts !== null && counts.done === counts.total && ['kept', 'open'].includes(landing?.state));

// Whether another of `list` has the title of `one`: its folder then tells the two apart.
const hasTwin = (list, one) => list.some(other => other !== one && other.title === one.title);

// Other plans' landings, those that need the owner first, three at most: each whole, with its buttons and what the last press was refused for.
function otherLandingRows(landings, width, ic, shown = null) {
  const sorted = [...landings].sort((a, b) => LANDING_ORDER.indexOf(a.landing.state) - LANDING_ORDER.indexOf(b.landing.state));
  const rows = sorted.slice(0, LANDINGS_SHOWN).flatMap(one => {
    const { icon, words, look } = withoutControls(otherPlan(one.title === shown || hasTwin(landings, one) ? { ...one, title: `${one.title} (${one.piece})` } : one));
    const keys = one.isSending ? [SENDING] : (LANDING_KEYS[one.landing.state] ?? []).map(label => button(label, one.piece));
    return [...besideRows(icon, look, words, keys, width, ic), ...(one.refusal == null || one.isSending ? [] : saidRows('× ', loud('red'), `Not landed: ${one.refusal}`, width))];
  });
  return sorted.length > LANDINGS_SHOWN ? [...rows, [dim(`  +${sorted.length - LANDINGS_SHOWN} more`)]] : rows;
}

const deferredRows = (deferred, width, ic) => (deferred === null || deferred.items === 0 ? [] : besideRows('defer', tone('magenta'), deferredWords(deferred), [button('Show')], width, ic));

// What matters first: that it could not be read again; folded how it stands; else what the report counts, or the phases done.
function plansHead(status, { error, isNoteStale, ...facts }, width, ic) {
  if (error) return [run('stale', loud('yellow'))];
  const own = ownHead(status, facts, width - cellWidth(`▾ ${ic('plans')} ${TITLES.plans}`) - HEAD_GAP, ic);
  return isNoteStale ? [run('stale', loud('yellow')), ...(own.length === 0 ? [] : [dim(SEPARATOR), ...own])] : own;
}

function ownHead({ icon, short, tiny, look }, { plan, note, report, isCollapsed, stands = 'here', worktree = null, land = null, landing = null }, room, ic) {
  if (isCollapsed && !look.dim) {
    const lead = `${icon === '▸' ? icon : ic(icon)} `;
    return [run(lead, look), run(cellWidth(lead + short) <= room ? short : tiny, look)];
  }
  if (plan.closed !== null) return [run('closed', loud('green'))];
  if (report !== null && !isRead(report)) return [run(short, look)];
  const counts = countsOf({ report, worktree, land }, plan);
  if (isUnlanded(landing, counts)) return [run('not landed', loud('yellow'))];
  if (counts !== null) return [run(`${counts.done} of ${counts.total} asks`, loud(counts.done === counts.total ? 'green' : 'yellow'))];
  if (stands !== 'here') return [placeHead(plan, stands, land)];
  if (plan.approved === null) return [run('not approved', loud('yellow'))];
  const n = plan.phases?.length ?? 0;
  if (n === 0) return [];
  const done = plan.phases.filter(one => one.done).length;
  return isCounted(plan, note) ? [run(`${done} of ${n}`, loud(done === n ? 'green' : 'magenta'))] : [run(counted(n, 'phase'), loud('magenta'))];
}

// Where a plan is built that this checkout does not build.
function placeHead({ worktree }, stands, land) {
  if (land?.kind === 'pull request') return run('pull request', loud('cyan'));
  if (stands === 'gone') return run('worktree gone', loud('yellow'));
  return run(worktree === null ? 'other branch' : 'in a worktree', loud('blue'));
}

const NOTHING_KNOWN = { isNoteStale: false, report: null, reportPath: null, run: null, choices: [], now: 0, isCollapsed: false, isWhole: false, isLeft: false, stands: 'here', noteEnd: null, others: 0, next: null, worktree: null, land: null, landing: null, landings: [], deferred: null, designs: [] };

/**
 * The Plans card: the plan's name and how it stands (statusOf), its phases, its
 * handoff note or the step the last answer ended with, its report's bar and
 * gates, and last what stands of other plans. When the plan cannot be read,
 * `last` is the reading kept; `isNoteStale` says that the note's last reread
 * failed. `noteEnd`: what stands beside the note, `main` for a Resume, `{ at }`
 * for one beside the next step's, `used` while the plan's run is on, `here` in
 * the conversation that went on from it; `others`: how many more handoffs are
 * here; `next`: the step an answer ended with. `landings`: those of other plans;
 * `deferred`: what runs left to the owner, `own` of them this plan's; `designs`:
 * those that have no plan yet.
 */
export function plansCard(input, width, ic = iconsOf()) {
  const facts = { ...NOTHING_KNOWN, ...input };
  // A run at work whose report is there already has not finished: its last turn goes on, and what comes of it is the cockpit's to begin.
  if (facts.run?.record?.state === 'running') Object.assign(facts, { land: null, landing: null });

  const { path, note, error, last, report, choices, stands, noteEnd, others, next, land, landings, deferred, designs } = facts;
  const status = statusOf(facts);
  const shown = error ? last : facts.plan;
  const isThere = shown !== null && stands !== 'here';
  const name = shown?.title || endOf(pieceName(path), width);
  // The whole view has room for all of a long name (RM-23).
  const rows = (facts.isWhole ? wrapWhole(name, width) : [name]).map(text => [run(text, { bold: true })]);
  // Built in a worktree, and no more is known of it: its folder says so.
  if (status.icon !== 'tree') rows.push(...statusRows(status, width, ic));
  if (isThere && shown.worktree !== null) rows.push(treeRow(shown, width, ic));
  if (land !== null) rows.push(...landItRows(land, width));
  if (report !== null && choices.length > 0) rows.push(...saidRows('▲ ', loud('yellow'), `${choiceWords(choices.length)} made for you, in the report`, width).map(([mark, words]) => [mark, run(words.text, tone('yellow'))]));
  if (shown !== null) rows.push(...problemRows(shown.problems, width));
  // Those of a plan that is built elsewhere are a copy's.
  if (shown !== null && !isThere) rows.push(...phaseRows(shown, note, isRead(report), width, ic));
  if (note || others > 0) rows.push(rule('blue', width));
  if (note) rows.push(...noteRows(note, noteEnd, width, ic));
  if (others > 0) rows.push(...othersRows(others, width, ic));
  if (next !== null) rows.push(...nextRows(next, width, ic));
  rows.push(...reportedRows(countsOf(facts, shown), width, ic));
  // The status's own button opens the list already: a card has one for it.
  const beside = [...otherLandingRows(landings, width, ic, shown?.title), ...(status.buttons.includes('Deferred') ? [] : deferredRows(deferred, width, ic)), ...designRows({ designs, isBeside: true }, width, ic)];
  if (beside.length > 0) rows.push(rule('magenta', width), ...beside);
  return card('plans', plansHead(status, facts, width, ic), rows, width, COLORS.plans, ic('plans'));
}

/** The Plans card with no open plan, naming plans left in docs/plans; `notPlanned`: why a design's Plan sent nothing; the rest as plansCard's. */
export function noPlansCard({ oldPlans, others = 0, next = null, landings = [], deferred = null, designs = [], notPlanned = null }, width, ic = iconsOf()) {
  const rows = [[dim('Say what you want to build.')]];
  if (oldPlans > 0) rows.push(...saidRows('▲ ', loud('yellow'), `${counted(oldPlans, 'plan')} in docs/plans ${oldPlans === 1 ? 'is' : 'are'} not read: dforge reads docs/dforge only.`, width));
  const beside = [...designRows({ designs, said: notPlanned }, width, ic), ...otherLandingRows(landings, width, ic), ...(others > 0 ? othersRows(others, width, ic) : []), ...deferredRows(deferred, width, ic)];
  if (beside.length > 0) rows.push(rule('magenta', width), ...beside);
  if (next !== null) rows.push(...nextRows(next, width, ic));
  return card('plans', 'none', rows, width, COLORS.plans, ic('plans'));
}

const itemsIn = groups => groups.flatMap(group => group.items.map(item => ({ group, item })));
/** Whether `f` is the Deferred list's where no button has it (UX-1): with Plans folded, and with the handoffs in the plan's place. */
export function deferredKey({ view, hidden, collapsed, isOpen, isList, items }) {
  if (view !== 'cards' || hidden.includes('plans')) return false;
  return collapsed.includes('plans') ? isOpen || items > 0 : !isOpen && isList && items > 0;
}

/** How many pages the Deferred list has, five items to a page (UX-4). */
export const deferredPages = groups => pagesOf(itemsIn(groups).length);

// One item (UX-2): the button of its first row, the rest of its words, none cut, and its kind where it fits.
function pickRows(piece, { n, what, kind }, isPicked, width) {
  const lead = `[${isPicked ? 'x' : ' '}] ${n} `;
  const indent = ' '.repeat(cellWidth(lead));
  const [first = '', ...rest] = wrapWhole(plainText(what), width - indent.length);
  const rows = [[{ text: `${lead}${first}`, button: 'Pick', at: pickKey(piece, n) }], ...rest.map(text => [run(`${indent}${text}`)])];
  if (kind === null) return rows;
  const last = rows[rows.length - 1];
  if (runsWidth(last) + cellWidth(`${SEPARATOR}${kind}`) <= width) last.push(dim(`${SEPARATOR}${kind}`));
  else rows.push([dim(`${indent}${kind}`)]);
  return rows;
}

/**
 * The Deferred list in the place of the plan (plan
 * 2026-12-22-0422-runs-to-the-end, D14, DF10, DF11), five items to a page under
 * their plans. `picks` are pickKey's, kept from page to page; `said`: why a
 * press did nothing.
 */
export function deferredCard({ groups, page, picks, said = null }, width, ic = iconsOf()) {
  const all = itemsIn(groups);
  const at = pageOf(all, page, all.length === 0 ? 'deferred' : `${all.length} deferred`, 'magenta');
  const blocks = groups.flatMap(group => {
    const items = at.shown.filter(one => one.group === group);
    if (items.length === 0) return [];
    const tail = group.isKept ? `${SEPARATOR}on its kept branch` : '';
    const title = cutText(plainText(group.title), Math.max(TITLE_LEAST, width - cellWidth(tail)));
    const folder = hasTwin(groups, group) ? wrapWhole(plainText(group.piece), width).map(text => [dim(text)]) : [];
    return [[[run(title, loud('blue')), dim(tail)], ...folder, ...items.flatMap(({ item }) => pickRows(group.piece, item, picks.includes(pickKey(group.piece, item.n)), width))]];
  });
  const buttons = [...(all.length > 0 ? ['Plan them'] : []), 'Close list', ...(at.isPaged ? ['More'] : [])].map(label => button(label));
  const rows = all.length === 0 ? [[dim('Nothing deferred.')]] : ruled(blocks, 'magenta', width);
  return listCard(at, [...rows, ...listEnd(buttons, { color: 'magenta', left: picks.length === 0 ? null : `${picks.length} picked`, said }, width)], width, ic);
}

// Buttons at the right end of their row.
const endKeys = (labels, width) => spread([], labels.flatMap((label, index) => [...(index === 0 ? [] : [run('  ')]), button(label)]), width);

// Repo in a linked worktree: its name and Leave (WT3), a refusal under them.
function inWorktreeRows({ piece, refusal = null }, width, ic) {
  const name = String(withoutControls(piece));
  const lead = [run(`${ic('tree')} `, tone('green')), dim('worktree ')];
  const leave = [button('Leave')];
  const indent = runsWidth(lead.slice(0, 1));
  const isOne = runsWidth([...lead, run(name), ...leave]) < width;
  const rows = isOne ? [spread([...lead, run(name)], leave, width)] : [spread(lead, leave, width), [run(' '.repeat(indent)), run(endOf(name, width - indent))]];
  return refusal === null ? rows : [...rows, ...saidRows('× ', loud('red'), `Not left: ${refusal}`, width)];
}

// The checkout's folder with Copy (plan 2026-12-23-0010-cockpit-layout, D16, X8), and why it was not copied, the folder whole. Copied is that button in other words, so that the ring stays on it.
function folderRows(path, copied, width, ic) {
  const folder = String(withoutControls(path));
  const refusal = copied?.path === path ? copied.refusal : undefined;
  const icon = run(`${ic('path')} `);
  const copy = button('Copy');
  // The folder stands as it stood while the shorter Copied does.
  const row = spread([icon, run(shortPath(folder, width - runsWidth([icon, copy]) - 1))], [refusal === null ? { ...copy, text: 'Copied', ...tone('green') } : copy], width);
  return refusal ? [row, ...saidRows('× ', loud('red'), `${refusal} The folder is ${folder}`, width)] : [row];
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
/** A size in bytes as the Remove list gives it: "1.2 GB", "15 MB", "1 KB". */
export function sizeText(bytes) {
  let n = Math.max(0, bytes);
  let unit = 0;
  while (n >= 1024 && unit < UNITS.length - 1) {
    n /= 1024;
    unit += 1;
  }
  const figure = n >= 10 || unit === 0 ? Math.round(n) : Math.round(n * 10) / 10;
  return `${figure} ${UNITS[unit]}`;
}

const IGNORED_COUNTED = '20,000';
const named = (names, shown) => `${names.slice(0, shown).join(', ')}${names.length > shown ? `, and ${names.length - shown} more` : ''}`;
// A name is never cut: a long one goes on in the next row.
const itemRows = (mark, look, text, width) => saidRows(mark, look, text, width - 2).map(row => [run('  '), ...row]);
const untrackedOf = status => status.filter(one => one.state === 'untracked').map(one => one.path);
const changedOf = status => status.filter(one => one.state !== 'untracked').map(one => one.path);
const entryWords = one => `${one.name} ${typeof one.bytes !== 'number' ? 'size not read' : one.isOver ? `over ${IGNORED_COUNTED} files` : sizeText(one.bytes)}`;
// "1,985 more in src/, 12 in lib/": the entries with no name of their own in the list, by the folder they stand in.
function countWords(more) {
  const counts = more.slice(0, NAMED).map(({ folder, count }, index) => `${String(count).replace(/\B(?=(?:\d{3})+$)/g, ',')}${index === 0 ? ' more' : ''} ${folder === '' ? 'at the top' : `in ${folder}`}`);
  const others = more.slice(NAMED);
  if (others.length > 0) counts.push(`${others.reduce((sum, one) => sum + one.count, 0)} in ${counted(others.length, 'other folder')}`);
  return counts.length === 0 ? '' : `, and ${counts.join(', ')}`;
}
// What a build makes again: every name, and one size for them all.
function madeWords(made) {
  const isOver = made.some(one => one.isOver || one.bytes === null);
  return `a build makes again: ${made.map(one => one.name).join(', ')}, ${isOver ? 'over ' : ''}${sizeText(made.reduce((sum, one) => sum + (one.bytes ?? 0), 0))}`;
}

/** Why the branch of a removed worktree stays (plan 2026-12-22-2352-removing-pressing-showing, D2): no default branch holds its commits, as far as git here knows, or nobody could say. */
export function staysWords({ base, hasRemote, isAsked }) {
  if (base === null) return 'the default branch is not known here';
  if (!isAsked) return `whether ${base} has its commits could not be asked`;
  return `its commits are not in ${base}${hasRemote ? ` or origin/${base}` : ''}: not merged, or squashed into one new commit`;
}

/**
 * What goes with a worktree that Remove takes away (D7, WT4b, WT4c, WT4j; plan
 * 2026-12-22-2352-removing-pressing-showing, D1, D2), what nobody can bring
 * back first: its untracked files with their sizes and its changed ones, twenty
 * of each named;
 * dforge's files that the main checkout lacks; its ignored entries, then those
 * that a build makes again; its background sessions, null when they could not
 * be listed; and its branch. One that stays is no part of the list: it has a row
 * of its own under it, which says why. `button` is Force remove when
 * untracked or changed files would go. `isUnseen`: on Linux and macOS, where a
 * terminal standing in the folder is not seen.
 */
export function goesWith({ status, ignored, made = [], more = [], missing = [], sessions, branch, stays = null, isUnseen = false }, width, ic = iconsOf()) {
  const [untracked, changed] = [untrackedOf(status), changedOf(status)];
  const rows = [];
  const add = (mark, look, text) => rows.push(...itemRows(mark, look, text, width));
  if (untracked.length > 0) add('? ', loud('yellow'), `${untracked.length} untracked: ${named(status.filter(one => one.state === 'untracked').map(one => entryWords({ ...one, name: one.path })), NAMED)}`);
  if (changed.length > 0) add('● ', loud('yellow'), `${changed.length} changed: ${named(changed, NAMED)}`);
  if (missing.length > 0) add('▲ ', loud('yellow'), `the main checkout lacks, or has older: ${named(missing, NAMED)}`);
  if (ignored.length > 0) add('◌ ', { dim: true }, `ignored: ${ignored.map(entryWords).join(', ')}${countWords(more)}`);
  if (made.length > 0) add('◌ ', { dim: true }, madeWords(made));
  if (sessions === null) add('▲ ', loud('yellow'), 'who stands in it could not be listed: no session is stopped');
  for (const id of sessions ?? []) add('■ ', tone('blue'), `background session ${id} will be stopped`);
  const isBare = rows.length === 0;
  const head = !isBare ? [[run('  Goes with it:')]] : wrap(`Goes with it: ${stays === null ? 'its branch, nothing else' : 'nothing but the folder'}.`, width - 2).map(text => [run(`  ${text}`)]);
  if (stays === null && !isBare) add(`${ic('branch')} `, tone('green'), `its branch ${branch}`);
  const unseen = isUnseen ? wrap('A terminal standing in it is not seen here.', width - 2).map(text => [dim(`  ${text}`)]) : [];
  const kept = stays === null ? [] : saidRows('▲ ', loud('yellow'), `Its branch stays: ${stays}`, width);
  return { rows: [...head, ...rows, ...kept, ...unseen], button: untracked.length + changed.length > 0 ? 'Force remove' : 'Remove' };
}

const sizesOf = entries => (entries ?? []).map(one => `${one.name} ${one.isOver ? 'over' : one.bytes}`).sort();
// Not the sizes of the untracked files: a session that the press will stop may write in one until then.
const sameSeen = ({ status, ignored, made, more = [], missing = [], sessions, branch, stays = null }) => JSON.stringify([status.map(one => `${one.state} ${one.path}`).sort(), sizesOf(ignored), sizesOf(made), more, missing, sessions && [...sessions].sort(), branch, stays]);

/** What came between the two readings of a Remove (WT4d): words, or null when nothing changed. */
export function changedSince(before, now) {
  const fresh = (all, old) => all.filter(one => !old.includes(one));
  const words = [];
  const add = (list, one, many) => list.length > 0 && words.push(`${list.length} more ${list.length === 1 ? one : many}, ${named(list, 3)}`);
  add(fresh(untrackedOf(now.status), untrackedOf(before.status)), 'untracked file', 'untracked files');
  add(fresh(changedOf(now.status), changedOf(before.status)), 'changed file', 'changed files');
  add(fresh(now.sessions ?? [], before.sessions ?? []), 'session', 'sessions');
  if (words.length > 0) return `${words.join('; ')}.`;
  return sameSeen(before) === sameSeen(now) ? null : 'the list is not the same.';
}

// The landed worktrees in the main checkout's Repo (WT4), and the one a Remove is on (WT4b-WT4i).
function removalRows(removals, width, ic) {
  const tree = run(`${ic('tree')} `, tone('green'));
  const listed = removals.filter(one => one.step.kind === 'listed');
  // One goes at a time: meanwhile a press on another does nothing, and its button says so (plan 2026-12-22-2352-removing-pressing-showing, D3).
  const isAtWork = removals.some(one => one.step.kind === 'reading' || one.step.kind === 'removing');
  const own = (label, piece) => (isAtWork ? dim(label) : button(label, piece));
  const endedBy = (piece, room) => run(endOf(String(withoutControls(piece)), room));
  const rows = listed.length === 0 ? [] : [[tree, run('landed, to remove:')]];
  const room = width - runsWidth([button('Remove')]) - 3;
  for (const { piece } of listed) rows.push(spread([run('  '), endedBy(piece, room)], [own('Remove', piece)], width));
  const atWork = words => [run('  '), dim(`${ic('wait')} ${words}`)];
  for (const { piece, branch, step } of removals.filter(one => one.step.kind !== 'listed')) {
    const head = [tree, endedBy(piece, width - runsWidth([tree]))];
    if (step.kind === 'reading') rows.push(head, atWork('reading what goes with it…'));
    else if (step.kind === 'removing') rows.push(head, atWork(`removing…${step.size ? ` (${sizeText(step.size)})` : ''}`));
    else if (step.kind === 'seen') {
      const { rows: list, button: label } = goesWith(step.seen, width, ic);
      rows.push(head, ...(step.changed ? saidRows('▲ ', loud('yellow'), `Changed since you looked: ${step.changed}`, width) : []), ...list, endKeys([label, 'Keep it'], width));
    } else if (step.kind === 'held') {
      const words = step.session ? `In use: session ${step.session} stands in it. Leave it there, or close it, then Retry.` : 'In use: a terminal or a program stands in the folder, or has a file of it open. Close it, then Retry.';
      rows.push(head, ...saidRows('▲ ', loud('yellow'), words, width), endKeys(['Retry', 'Keep it'], width));
    } else if (step.kind === 'failed') rows.push(head, ...saidRows('× ', loud('red'), `Not removed: ${step.words}`, width), endKeys(['Retry', 'Keep it'], width));
    else if (step.kind === 'kept') {
      const gone = step.left ? saidRows('▲ ', loud('yellow'), `${piece} is half removed: ${step.left}`, width) : saidRows('✓ ', loud('green'), `${piece} removed`, width);
      rows.push(...gone);
      if (step.why !== null) {
        rows.push(...saidRows('▲ ', loud('yellow'), `Its branch is kept: ${step.why}. Once it is not needed:`, width));
        // On rows of its own, to be copied in one piece wherever it fits (RM-9).
        for (const one of wrapWhole(`git branch -D ${branch}`, width - 2)) rows.push([run('  '), run(one, tone('cyan'))]);
      }
      rows.push(spread([], [own('OK', piece)], width));
    }
  }
  return rows;
}

/**
 * Which list Escape closes on the cards (plan 2026-12-23-0010-cockpit-layout,
 * RM-26): the one that stands in the plan's place, of two the upper; null for
 * none, or with Plans folded. `isHandoffs`: that the owner opened that list; one
 * that stands there by itself is no step to go back from.
 */
export function escapeList({ collapsed, isPicking, isDesigning, isHandoffs }) {
  if (collapsed.includes('plans')) return null;
  return isPicking ? 'deferred' : isDesigning ? DESIGNS_LIST : isHandoffs ? HANDOFFS_LIST : null;
}

/** The worktree whose question Escape answers, as Keep it does (plan 2026-12-23-0010-cockpit-layout, RM-6): the one that Repo asks about, where that is drawn; null for none. */
export function escapeKeeps({ hidden, collapsed, removals }) {
  if (hidden.includes('repo') || collapsed.includes('repo')) return null;
  return removals.find(({ step }) => ['seen', 'held', 'failed'].includes(step.kind))?.piece ?? null;
}

// The left-over branches that have a row of their own.
const STRAYS_SHOWN = 4;
/** The `dforge/` branches that are in no default branch and in no other card (plan 2026-12-22-2352-removing-pressing-showing, D7, WT4m), by the default branches that git was asked of: the one here, origin's as last fetched, or both. */
function strayRows({ base, isHere, isFetched, branches }, width, ic) {
  const where = [isHere ? base : null, isFetched || !isHere ? `origin/${base}` : null].filter(Boolean).join(' or ');
  const rows = saidRows(`${ic('branch')} `, tone('green'), `not in ${where}:`, width);
  for (const { branch, hasWorktree } of branches.slice(0, STRAYS_SHOWN)) rows.push(...wrapWhole(`${branch}${hasWorktree ? ', in a worktree' : ''}`, width - 4).map((one, index) => [run(`${index === 0 ? '  ' : '    '}${one}`)]));
  return branches.length > STRAYS_SHOWN ? [...rows, [dim(`  and ${branches.length - STRAYS_SHOWN} more`)]] : rows;
}

// ---- Repo ----

const CHANGE_PARTS = {
  conflict: n => [run('× ', loud('red')), run(`${n} ${n === 1 ? 'conflict' : 'conflicts'}`, tone('red'))],
  modified: n => [run('● ', loud('yellow')), run(`${n} modified`, tone('yellow'))],
  added: n => [run(`+${n} `, loud('green')), run('added', tone('green'))],
  deleted: n => [run(`−${n} `, loud('red')), run('deleted', tone('red'))],
  untracked: n => [run('? ', loud('gray')), run(`${n} untracked`, tone('gray'))],
};

// How far the branch stands from its upstream (D2): ahead and behind, the
// numbers above 0, or up to date; without git's answer, what no remote holds.
// A detached head shows only what no remote holds, when there is any (follow-up F3).
// Without `hasWords` the marks and the numbers alone.
function trackParts(repo, hasWords) {
  const unpublished = repo.unpublished > 0 ? [run(`↑${repo.unpublished} `, loud('green')), run('unpublished')] : [dim('nothing unpublished')];
  const track = repo.track ?? null;
  if (repo.branch === null) return repo.unpublished > 0 ? [unpublished] : [];
  if (track === null) return [unpublished];
  // One word for one state: what is unpublished there says it by itself.
  if (track.upstream === null) return [repo.unpublished > 0 ? unpublished : [dim('no upstream')]];
  if (track.isGone) return [[run('▲ ', loud('yellow')), run('upstream gone', tone('yellow'))], unpublished];
  const part = (mark, look, words) => (hasWords ? [run(`${mark} `, look), run(words)] : [run(mark, look)]);
  const parts = [];
  if (track.ahead > 0) parts.push(part(`↑${track.ahead}`, loud('green'), 'ahead'));
  if (track.behind > 0) parts.push(part(`↓${track.behind}`, loud('yellow'), 'behind'));
  return parts.length > 0 ? parts : [part('✓', tone('green'), 'up to date')];
}

// The branch, or the commit of a detached head, with how far it stands from its
// upstream beside it: with the words of the numbers, else without; where not
// even that fits the branch is kept by its end and the words stand under it.
function whereRows(repo, width, ic) {
  const icon = run(`${ic('branch')} `, tone('green'));
  const branch = repo.branch === null ? null : String(withoutControls(repo.branch));
  const where = room => (branch === null ? [icon, dim('detached '), ...(repo.revision ? [run(`@${repo.revision.slice(0, 7)}`, tone('cyan'))] : [])] : [icon, run(endOf(branch, room), tone('cyan'))]);
  const beside = hasWords => [...where(Infinity), ...trackParts(repo, hasWords).flatMap(part => [run('  '), ...part])];
  const inline = [beside(true), beside(false)].find(row => runsWidth(row) <= width);
  return inline ? [inline] : [where(width - runsWidth([icon])), ...wrapParts(trackParts(repo, true), width)];
}

// The last fetch (D4, D5): its age, or fetching…, and under the rows a failure
// since the last good one: this session's with git's words on two rows at most,
// another's with where it came from. Only for a branch with an upstream.
function fetchParts(repo, now, width) {
  const fetch = repo.fetch ?? null;
  if (fetch === null || repo.branch === null || !repo.track?.upstream) return { age: null, failure: [] };
  if (fetch.isRunning) return { age: 'fetching…', failure: [] };
  const good = fetch.goodAt === null ? 'never fetched' : `fetched ${agoText(now - fetch.goodAt)}`;
  if (fetch.failedAt === null) return { age: good, failure: [] };
  const when = agoText(now - fetch.failedAt);
  if (!fetch.own) return { age: null, failure: [[run('× ', loud('red')), run(`last fetch failed ${when}`, tone('red'))], [run('  '), dim('in another session or a terminal')]] };
  const words = wrap(withoutControls(fetch.own.words), width - 2);
  const said = [words[0], ...(words.length > 1 ? [cutText(words.slice(1).join(' '), width - 2)] : [])].filter(Boolean);
  return { age: good, failure: [[run('× ', loud('red')), run(`fetch failed ${when}`, tone('red'))], ...said.map(text => [run('  '), dim(text)])] };
}

// The changes by state, and at the right end of their last row how old the last fetch is; on a row of its own where it does not fit.
function changeRows(changes, age, width) {
  const rows = wrapParts(changes.length > 0 ? changes : [[run('✓ clean', tone('green'))]], width);
  if (age === null) return rows;
  const isBeside = runsWidth(rows.at(-1)) + 1 + cellWidth(age) <= width;
  return [...(isBeside ? rows.slice(0, -1) : rows), spread(isBeside ? rows.at(-1) : [], [dim(age)], width)];
}

/**
 * The Repo card (C8, D1C-D1J), titled with the repository's name: the branch
 * and how far it stands from its upstream, the worktree, the checkout's folder,
 * the changes by state and the last fetch, then what landed and what has not.
 * `state` is repoFrom's; `failed` keeps the reading, stale; `copied` is the
 * folder that Copy was pressed for.
 */
export function repoCard({ repo, failed, state, now = 0, worktree = null, removals = [], strays = null, copied = null }, width, ic = iconsOf()) {
  const draw = (headline, rows, name = null) => card('repo', headline, rows, width, COLORS.repo, ic('repo'), name);
  if (state === 'none' || repo === null) return draw('none', [[dim('Not a git repository.')]]);
  if (state === 'untrusted') return draw('not read', wrap('Status is read only in a trusted workspace.', width).map(text => [dim(text)]), repo.name);
  if (state === 'reading') return draw('reading', [], repo.name);
  const changes = CHANGE_STATES.filter(key => repo.counts[key] > 0).map(key => CHANGE_PARTS[key](repo.counts[key]));
  const { age, failure } = fetchParts(repo, now, width);
  const rows = [
    ...whereRows(repo, width, ic),
    ...(worktree === null ? [] : inWorktreeRows(worktree, width, ic)),
    ...(repo.path ? folderRows(repo.path, copied, width, ic) : []),
    ...changeRows(changes, age, width),
    ...failure,
  ];
  if (failed) rows.push([run('× ', loud('red')), dim('last read failed; reading kept')]);
  const last = [...removalRows(removals, width, ic), ...(strays === null ? [] : strayRows(strays, width, ic))];
  if (last.length > 0) rows.push(rule('blue', width), ...last);
  const look = repo.counts.conflict > 0 ? run('× conflict', loud('red')) : changes.length > 0 ? run('● dirty', loud('yellow')) : run('✓ clean', loud('green'));
  const stale = [run('stale', loud('yellow')), { ...look, text: SEPARATOR }, look];
  return draw(failed ? stale : [look], rows, repo.name);
}

// ---- The auto run's question (R2) ----

/** What is still to build and the sessions it takes: "Phases 3-4, then Verify · 2 sessions". */
export function leftWords(plan) {
  const settled = settledPhases(plan.phases);
  const left = (plan.phases ?? []).filter(phase => !settled.includes(phase)).map(phase => phase.n);
  const phases = left.length > 0 ? `${phaseWords(left)}, then Verify` : plan.phases?.length > 0 ? 'Verify' : '';
  return [phases && phases[0].toUpperCase() + phases.slice(1), counted(plannedSessions(plan), 'session')].filter(Boolean).join(SEPARATOR);
}

// What a start does, only as far as it holds: a landing where the plan's line asks for one and nothing known stands against it (that is told below), and changes where there are some.
const startWords = ({ lands, landsBy, changes }) => [
  `It builds phase by phase, hands off to fresh sessions, then verifies. None of them pushes or merges${lands || landsBy === null || landsBy === 'keep' ? '.' : ": after the report the branch lands as the plan's line says."}`,
  'Where a choice is yours it takes the recommended option and goes on; the report lists each one and what it affected.',
  ...(changes > 0 ? ['Your uncommitted changes are left alone.'] : []),
];
const MODE_NAMES = { bypassPermissions: 'bypass permissions', dontAsk: "don't ask" };
const CLEARED_WORDS = 'This conversation is cleared first; /resume brings it back.';
const HERE_WORDS = 'The stopped session is still open. Go on here keeps its conversation; Fresh session clears it and works from the note, the commits and the changes.';

// Why a stopped run goes on in a fresh session only.
function freshWords({ kind, why }) {
  // A run an older dforge stopped at its session cap (plan 2026-12-18-2202-cockpit-run-stops, D4).
  if (kind === 'cap') return 'This dforge has no session cap: the run goes on to its report.';
  if (kind === 'context') return "The stopped session's context is full: only a fresh one can go on.";
  if (kind === 'note') return "The last session's handoff note lacks something. A fresh one works from what it says, the commits and the changes.";
  if (kind === 'progress' && why === 'cuts') return 'That phase filled three sessions. A fresh one goes on inside it from the note.';
  if (kind === 'progress') return 'The last session handed off with nothing new built. A fresh one tries again from its note.';
  if (kind === 'stuck') return 'The phases left wait for a deferred item. Once it is settled, a fresh session goes on from the note.';
  if (kind === 'cockpit') return 'The cockpit could not start its next step: only a fresh session can go on.';
  if (kind === 'branch') return why === 'away' ? "The last session handed off on another branch than the plan's. A fresh one first looks where its commits went, then goes on from the note." : "What is built stands on the default branch. A fresh session first makes the plan's branch from there and takes it along.";
  return 'The stopped session is closed. A fresh one works from the note, the commits and the changes the last one left.';
}

// How many of the files a session left without a word the question names.
const UNLISTED_SHOWN = 12;
const UNLISTED_WORDS =
  "The run's work: the next session takes them up and commits them. Mine: it leaves them alone, and stops if it needs one. Some of each? Commit or stash yours first, then ask again.";

// Whether the question is whose the uncommitted files are (U1).
const isWhose = ask => ask.unlisted !== null && ask.unlisted.length > 0;

// A file as the question names it: its path cut from the front, a big folder with how many files it holds.
function unlistedRow(path, count, width) {
  const of = count === undefined ? '' : ` (${count} files${count >= FOLDER_COUNTED ? ' or more' : ''})`;
  return [run(`  ${shortPath(String(withoutControls(path)), width - 2 - cellWidth(of))}${of}`)];
}

/** The button the question opens on: never one that starts something, but for the stopped session's own Go on (UX-1, UX-5). */
export function askFocus(ask) {
  if (ask.refused !== null) return 'Back';
  return ask.ways?.here && !isWhose(ask) ? 'Go on here' : 'Cancel';
}

const WAITING_MODES = ['default', 'acceptEdits'];

/**
 * The question's rows under its heading, the buttons last: what would be
 * built, where and in which mode; what a run does, or why it is refused; for a
 * stopped run, how it goes on and the choices so far, or, when its session left
 * no list of them, whose the uncommitted files are. `ask` is CockpitAsk.
 */
export function askRows(ask, width, ic = iconsOf()) {
  const rows = [[], [run(ask.title, { bold: true })]];
  if (ask.left !== null) rows.push([run(ask.left, tone('blue'))]);
  const where = [];
  const lead = run(`${ic('branch')} `, tone('green'));
  if (ask.branch !== null) where.push([lead, run(endOf(String(withoutControls(ask.branch)), width - runsWidth([lead])), tone('cyan'))]);
  else if (ask.revision !== null) where.push([lead, dim('detached '), run(`@${ask.revision.slice(0, 7)}`, tone('cyan'))]);
  if (ask.changes !== null) where.push([ask.changes === 0 ? run('✓ no changes', tone('green')) : run(`● ${counted(ask.changes, 'uncommitted change')}`, tone('yellow'))]);
  if (where.length > 0) rows.push(...wrapParts(where, width));
  if (ask.mode !== null) rows.push([dim(`${MODE_NAMES[ask.mode] ?? ask.mode} mode`)]);
  rows.push([]);
  const add = (text, look) => rows.push(...wrap(text, width).map(one => [run(one, look)]));
  const done = () => rows.map(row => runsCut(row.map(clean), width));
  if (ask.refused !== null) {
    add(`× ${ask.refused}`, tone('red'));
    return done();
  }

  const isFirst = ask.ways === null;
  if (isWhose(ask)) {
    add('▲ The last session ended without saying which of these files are its work:', tone('yellow'));
    const { unlisted, folders } = ask;
    for (const path of unlisted.slice(0, UNLISTED_SHOWN)) rows.push(unlistedRow(path, folders[path], width));
    if (unlisted.length > UNLISTED_SHOWN) rows.push([dim(`  +${unlisted.length - UNLISTED_SHOWN} more, see git status`)]);
  }
  for (const text of isFirst ? [...startWords(ask), CLEARED_WORDS] : isWhose(ask) ? [UNLISTED_WORDS, CLEARED_WORDS] : ask.ways.here ? [HERE_WORDS] : [freshWords(ask), CLEARED_WORDS]) add(text);
  if (ask.choices.length > 0) {
    rows.push([], [run(`${choiceWords(ask.choices.length)} made for you so far`, loud('yellow'))], ...ask.choices.map(one => [run(`  ${one.n} ${one.name}`)]));
  }
  const warnings = [
    ...(ask.lands ? [`As things stand its branch will not land by itself: ${withoutControls(ask.lands)}.`] : []),
    ...(ask.mode === 'bypassPermissions' ? ['In this mode no prompt stops a deletion, only a deny rule of your settings does.'] : WAITING_MODES.includes(ask.mode) ? ['In this mode it waits for you at each permission prompt.'] : []),
  ];
  if (warnings.length > 0) rows.push([]);
  for (const one of warnings) add(`▲ ${one}`, tone('yellow'));
  const buttons = isFirst ? ['Start'] : isWhose(ask) ? ["The run's work", 'Mine'] : [...(ask.ways.here ? ['Go on here'] : []), 'Fresh session'];
  rows.push([], ...buttonRows([...buttons, 'Cancel'], width).map(row => spread([], row, width)));
  // A press that started nothing says why, until the next press (D4).
  if (ask.notStarted) add(`Not started: ${ask.notStarted}`, tone('yellow'));
  return done();
}

/** The one line that says Resume exists, under an answer that handed off in the terminal (plan 2026-12-20-1505-resume-button). */
export const RESUME_LINE = 'Go on: Resume in the cockpit, or /dforge:cockpit resume';
export const resumeRows = () => [{ text: RESUME_LINE, dim: true }];

/** The row under an answer that handed off and did not end with the prompt to go on with, once the work here has ended: what to do, then the prompt, whole and alone. `canResume`: in the terminal the cockpit can do it. */
export const promptRows = (prompt, canResume = false) => [
  ...(canResume ? resumeRows() : []),
  { text: canResume ? 'Or by hand: /clear, then' : 'Next session: /clear, then', dim: true },
  { text: prompt, color: 'suggestion' },
];

/** The rows a stop leaves in the transcript (plan 2026-12-18-2202-cockpit-run-stops, D1): why, dim, then the way on; the way alone where there is no why. */
export const stopRows = (why, way) => [...(why === '' ? [] : [{ text: why, dim: true }]), { text: way, color: 'suggestion' }];

// ---- What the desktop app is offered (plan 2026-12-23-0011-cockpit-desktop, D4, D5) ----

// Each starts a run, goes on with one, ends one or clears the conversation: the terminal's alone, in whatever card or question it stands.
const TERMINALS = ['Auto run', 'Go on', 'Stop', 'Start', 'Go on here', 'Fresh session', "The run's work", 'Mine', 'Hand off', 'Run in background'];
const STOP_BY_HAND = 'Stop it with /dforge:cockpit stop';
/** In the place of Resume: by which each gives its prompt away, what `handed` calls that, and how the button says so. */
const HANDS = [['Copy prompt', 'copied', 'Copied'], ['Put in input', 'filled', 'In your input']];
export const HAND_BUTTONS = HANDS.map(([label]) => label);

const NOT_FILLED = { no_composer: 'Not put in: the app takes no text from here.', dialog: 'Not put in: a dialog is open, answer it first.', unanswered: 'Look in your input: it may stand there.' };
/** Why the host put nothing into the input, in words; undefined for a reason that it does not name. */
export const notFilledWords = refusal => NOT_FILLED[refusal];

const isBlankRun = one => one !== undefined && one.text.trim() === '';

// A row without the buttons that `isOut` names, nor the blanks that held them apart or stood before them.
function withoutButtons(row, isOut) {
  const kept = row.filter((one, index) => !isOut(one) && !(index > 0 && isOut(row[index - 1]) && isBlankRun(one)));
  return kept.slice(0, kept.findLastIndex(one => !isBlankRun(one)) + 1);
}

// Beside a note or a step, or on the row below: its prompt to copy or to put in the input; of one that did not go why, then the prompt in one piece, to select.
function handRowsInApp(head, at, handed, width) {
  const isOwn = handed !== null && handed.at === (at ?? '');
  const keys = HANDS.map(([label, did, words]) => (isOwn && handed.did === did ? { ...button(label, at), text: words, ...tone('green') } : button(label, at)));
  const rows = head.length > 0 && isBeside(head, inOneRow(keys), width) ? [spread(head, inOneRow(keys), width)] : [...(head.length === 0 ? [] : [head]), ...keyRows(keys, width)];
  return isOwn && handed.why !== null ? [...rows, ...saidRows('× ', loud('red'), handed.why, width), [run(handed.line, { ...tone('cyan'), kind: 'line' })]] : rows;
}

/**
 * The rows of a card or a page as the app has them: which buttons stand there
 * goes by their label alone, so that no card has to know of the surface. No
 * blank row stays, and none that only held a button. `handed`: how the last
 * press on a prompt ended.
 */
export function rowsInApp(rows, handed, width) {
  const out = rows.flatMap((row, index) => {
    const has = label => row.find(one => one.button === label);
    const own = withoutButtons(row, one => one.button === 'Resume' || TERMINALS.includes(one.button)).map(one => (one.button === 'Copy' && one.text === '[ Copy ]' ? button('Copy path') : one));
    if (has('Resume')) return handRowsInApp(own, has('Resume').at, handed, width);
    if (!has('Stop')) return [own];
    // Under the words of the run, as deep as what else stands under them.
    const above = (own.some(one => one.button === undefined && !isBlankRun(one)) ? own : (rows[index - 1] ?? [])).map(one => one.text).join('');
    const lead = cellWidth(/^(?:[^\p{L}\p{N}]+ )?/u.exec(above)[0]);
    return [own, ...wrapWhole(STOP_BY_HAND, width - lead).map(text => [run(' '.repeat(lead)), run(text, tone('cyan'))])];
  });
  return out.filter(row => row.some(one => !isBlankRun(one)));
}
