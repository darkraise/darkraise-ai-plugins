// The cockpit's header, its cards and the auto run's question as rows of runs, each cut to
// its width, so what the tree holds is what a surface draws. A run with a
// `button` is that button, its text the cells it takes. Pure: the mod hands it readings.
import { billingLabel, modelName } from './account.mjs';
import { MOST_WAKES, nameOf, waitAge, workWords } from './agents.mjs';
import { pickKey } from './deferred.mjs';
import { iconsOf } from './icons.mjs';
import { asksLeft, goOnPrompt } from './landing.mjs';
import { ageOf, agoText, cellWidth, duration, kTokens, limitForecast, limitLabel, runsCut, runsWidth, stackedRuns, track, withoutControls } from './meter.mjs';
import { buildingPhases, currentPhase, currentPhases, phaseWords, pieceName, placeOf, reportProblems, reportSummary, sessionOf, settledPhases, stuckOf } from './model.mjs';
import { CHANGE_STATES, NAMED } from './repo.mjs';
import { choiceWords, clockWords, isLimitWait, limitWaitWords, plannedSessions, retryWords, sessionWords, stopWords, waitWords } from './run.mjs';
import { LANDING_ORDER, deferredWords, otherPlan, statusOf } from './status.mjs';

export const TITLES = { account: 'Account', context: 'Context', shells: 'Shells', agents: 'Agents', plans: 'Plans', repo: 'Repo' };
export const COLORS = { account: 'gray', context: 'cyan', shells: 'yellow', agents: 'green', plans: 'magenta', repo: 'blue' };
// The icons of the cards that have not moved to the new layout yet (plan 2026-12-23-0010-cockpit-layout).
const OLD_ICONS = { plans: '◆' };
/** Narrower than this, the headlines shorten and the settings rows split. */
export const NARROW = 48;
// From this width on a card has room for `on another branch · approved <date>` beside its title.
const BRANCH_HEAD = 50;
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

// A path as Plans and the question of a run still cut it: its last part alone.
function lastOfPath(path, width) {
  if (cellWidth(path) <= width) return path;
  const kept = `…/${path.split('/').pop()}`;
  return cellWidth(kept) <= width ? kept : runsCut([{ text: kept }], width).map(one => one.text).join('');
}

/** A name kept to `width` cells by cutting its front: what tells it apart is at its end. */
export function endOf(name, width) {
  if (cellWidth(name) <= width) return name;
  const chars = [...name];
  let end = '';
  while (chars.length > 0 && cellWidth(`…${chars[chars.length - 1]}${end}`) <= width) end = chars.pop() + end;
  return `…${end}`;
}

// The row under a plan's title: its piece's name, or in the older layout its path.
function placeText(path, width) {
  const { name, isOld } = placeOf(path);
  return isOld ? lastOfPath(path, width) : endOf(name, width);
}

// A worktree's folder: whole, or by its last part.
const folderText = (folder, width) => (cellWidth(folder) <= width ? folder : endOf(`…/${folder.split('/').pop()}`, width));

// A branch over as many rows as it takes: broken after a slash or a dash, a part longer than a row where the row ends.
function branchRows(branch, width) {
  const rows = [''];
  const add = part => (cellWidth(rows[rows.length - 1] + part) <= width ? (rows[rows.length - 1] += part) : rows.push(part));
  for (const part of branch.match(/[^/-]*[/-]|[^/-]+/g) ?? []) {
    if (cellWidth(part) <= width) add(part);
    else [...part].forEach(add);
  }
  return rows.filter(row => row !== '');
}

// "… Say: Continue <piece>", the name kept on one row.
const sayRows = (words, path, width) => wrap(`${words} ${endOf(pieceName(path), width)}`, width);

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
export function headerRow({ version, index, count, isList }, width) {
  const [place, short] = isList ? [counted(count, 'plan'), String(count)] : [`${index + 1} of ${count}`, `${index + 1}/${count}`];
  const [previous, next] = ['◂', '▸'].map(label => ownButton(label, tone('magenta')));
  const left = (after, words) => [run(' dforge ', { ...loud('ink'), on: 'magenta' }), after, ...(hasArrows({ count, isList }) ? [previous, run(words), next] : [])];
  const right = [ownButton('Settings'), run('  '), ownButton('Refresh')];
  const forms = [...(version === null ? [] : [left(dim(` v${version}  `), ` ${place} `)]), left(run('  '), ` ${place} `), left(run(' '), ` ${short} `), left(run(' '), ' ')];
  return spread(forms.find(one => runsWidth(one) + 1 + runsWidth(right) <= width) ?? forms.at(-1), right, width);
}

/** The button that `key` presses in the dock, where none of the host's has it (plan 2026-12-23-0010-cockpit-layout, D13): one of the header over the cards, Back on a page; null for none. */
export function headKey({ key, view, count, isList }) {
  if (key === 'b') return view === 'cards' ? null : 'Back';
  if (view !== 'cards') return null;
  const label = { s: 'Settings', r: 'Refresh', '[': '◂', ']': '▸' }[key];
  return ['◂', '▸'].includes(label) && !hasArrows({ count, isList }) ? null : label;
}

function panelPart(panel) {
  if (panel === null) return [dim('◇ panel not run')];
  if (panel === 'done') return [run('◇ ', tone('magenta')), run('panel '), run('done', tone('green'))];
  return [run('◇ ', tone('magenta')), run('panel '), run(`${panel.confirmed} fixed`, tone('green')), dim(' · '), run(`${panel.refuted} refuted`, tone('gray'))];
}

// A group `in parallel` is built in order, so a session is its phases (plan 2026-12-19-1336-parallel-bg-sessions, D8).
const sessionWhat = ({ phases, verify }) => (phases === 'verify' ? 'Verify' : `${phaseWords(phases)}${verify ? ' and Verify' : ''}`);

/** The phases shown: at most 7, the current one with 3 before and 3 after. */
export function phaseWindow(phases, current) {
  const at = typeof current === 'number' ? phases.findIndex(phase => phase.n === current) : -1;
  if (phases.length <= 7 || at < 0) return { shown: phases.slice(0, 7), before: 0, after: Math.max(0, phases.length - 7) };
  const start = Math.max(0, Math.min(at - 3, phases.length - 7));
  return { shown: phases.slice(start, start + 7), before: start, after: phases.length - start - 7 };
}

// A note or report sits next to the plan, whose path the Plans card shows: only its name.
const besidePlan = path => `…/${path.split('/').pop()}`;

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
function card(key, headline, rows, width, color = COLORS[key], icon = OLD_ICONS[key], own = null, isInk = false) {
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

// The headline of a card that could not be refreshed (D6): "stale", then its parts.
const staleHead = headline => [run('stale', loud('yellow')), ...headline.split(SEPARATOR).filter(Boolean).flatMap(part => [dim(SEPARATOR), dim(part)])];

const cutText = (text, width) => runsCut([{ text }], width).map(one => one.text).join('');

const STEPS = 8;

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

// Plans' bar until it moves to the new layout: the count, a ▰▱ track whose cells take the colour of their place, blue to green in nine steps, the percent.
function progressRow(done, total, width) {
  const label = `${done}/${total}`;
  const labelled = Math.max(LABELLED, cellWidth(label) + 1);
  const room = width - labelled - 6;
  const share = done / total;
  const colorAt = at => `flow-${Math.round(at * STEPS)}`;
  const cells = [];
  const add = (text, look) => {
    const last = cells[cells.length - 1];
    if (last && last.color === look.color && last.dim === look.dim) last.text += text;
    else cells.push(run(text, look));
  };
  let at = 0;
  for (const part of room > 0 ? track(share, room, []) : []) {
    for (const cell of part.text) {
      add(cell, part.kind === 'fill' ? tone(colorAt((at + 0.5) / room)) : { dim: true });
      at += 1;
    }
  }
  return [run(label.padEnd(labelled), loud('gray')), ...cells, run(`${percentOf(share)}%`.padStart(6), loud(colorAt(share)))];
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

/** Parts on as many rows as they need, " · " between those that share one. */
function joinParts(parts, width) {
  const rows = [];
  for (const part of parts) {
    const last = rows[rows.length - 1];
    if (last && runsWidth(last) + cellWidth(SEPARATOR) + runsWidth(part) <= width) last.push(dim(SEPARATOR), ...part);
    else rows.push([...part]);
  }
  return rows;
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
  const running = totals.running.map(one => ({ name: nameOf(one.description) || nameOf(one.type), since: one.startedAt })).sort((a, b) => a.since - b.since);
  const rows = [...namedRows('agents', running, now, width), ...moreRows(running)];
  if (isAlone && kept > 0) rows.push(warmRow(kept, width, ic));
  const kinds = types.slice(0, HUES.length).map((one, index) => ({ name: cutText(withoutControls(one.type), KIND), count: one.count, hue: HUES[index] }));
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

function sessionRow(plan, current, isReported) {
  const { sessions } = plan;
  const row = (lead, rest) => [run('◷ ', tone('blue')), run(lead, tone('blue')), dim(rest)];
  if (!plan.marked) return sessions.length > 0 ? row('Sessions', `: ${sessions.map(one => `${one.k}: ${sessionWhat(one)}`).join(' · ')}`) : null;
  const session = sessionOf(sessions, current);
  if (current === 'built') {
    const left = plan.phases.filter(phase => phase.deferred !== undefined).length;
    const words = left === 0 ? 'All phases built' : `Built, ${counted(left, 'phase')} deferred`;
    return [run('✓ ', loud('green')), run(words, tone('green')), ...(isReported ? [] : [dim(` · next: Verify${session ? ` (session ${session.k})` : ''}`)])];
  }
  if (session === null) return null;
  const isVerifyNext = sessions.find(one => one.k === session.k + 1)?.phases === 'verify';
  return row(`Session ${session.k} of ${session.of}`, `: ${sessionWhat(session)}${isVerifyNext ? ', then Verify' : ''}`);
}

// Why a plan is closed, under its asks.
function closedRows({ date, why }, width) {
  const words = [`closed ${date}`, why].filter(Boolean).join(SEPARATOR);
  return wrap(words, width - 2).map((text, index) => [run(index === 0 ? '✓ ' : '  ', loud('green')), run(text, index === 0 ? tone('green') : {})]);
}

// A plan built on another branch (U1), and in a worktree of dforge's own (U2).
function branchedRows(plan, path, width, wt = null, land = null) {
  const branch = String(withoutControls(plan.branch));
  const isOwn = plan.worktree !== null;
  const indented = (texts, look = {}) => texts.map(text => [run(`  ${text}`, look)]);
  const where = [run('⌂ ', tone('blue')), run(isOwn ? 'built in a worktree on' : 'built on', tone('blue'))];
  const inline = [...where, run(` ${branch}`)];
  const rows = runsWidth(inline) <= width ? [inline] : [where, ...indented(branchRows(branch, width - 2))];
  const dimmed = text => indented(wrap(text, width - 2), { dim: true });
  if (isOwn) return [...rows, ...indented([endOf(`…/${plan.worktree.split('/').pop()}`, width - 2)]), ...(wt === null ? dimmed("Its phases show in that checkout's cockpit.") : worktreeRows(wt, land, width))];
  return [...rows, ...dimmed('not the branch of this checkout'), ...dimmed('Its phases show where that branch is.'), ...indented(sayRows('Merged or renamed? Say: Continue', path, width - 2))];
}

// A plan built elsewhere: where, or that its worktree is gone and how to settle it. Its phases here are a copy's.
function elsewhereRows(plan, path, stands, width, wt, land) {
  if (stands === 'gone') {
    const say = sayRows('Say: Continue', path, width - 2).map(text => [run(`  ${text}`)]);
    return [[run('▲ its worktree is gone', loud('yellow'))], [run(`  ${folderText(plan.worktree, width - 2)}`)], ...say];
  }
  if (plan.branch !== null) return branchedRows(plan, path, width, wt, land);
  const where = [run('⌂ ', tone('blue')), run('built in a worktree', tone('blue'))];
  const inline = [...where, run(': ', tone('blue')), run(plan.worktree)];
  const rows = runsWidth(inline) <= width ? [inline] : [where, [run(`  ${plan.worktree}`)]];
  return [...rows, ...wrap("Its phases show in that checkout's cockpit.", width - 2).map(text => [dim(`  ${text}`)])];
}

// What was not read of a file.
const problemRows = (problems, width) => problems.flatMap(problem => wrap(problem, width - 2).map((text, index) => [run(index === 0 ? '× ' : '  ', index === 0 ? loud('red') : {}), run(text)]));

// A phase left out for an item (plan 2026-12-22-0422-runs-to-the-end, D3): what holds it beside its name, else on a row below.
function deferredPhaseRows({ n, name, deferred }, width, lead) {
  const words = `deferred${deferred.length === 0 ? '' : `, item${deferred.length === 1 ? '' : 's'} ${deferred.join(', ')}`}`;
  const head = [run(lead, loud('yellow')), run(`${n} ${name}`)];
  const inline = [...head, dim(`${SEPARATOR}${words}`)];
  return runsWidth(inline.map(clean)) <= width ? [inline] : [head, [dim(`${' '.repeat(cellWidth(lead))}${words}`)]];
}

// The plan's own rows: its title, path and asks, a rule, then its phases.
function planRows(plan, path, { isReported, stands, wt, land }, width) {
  const rows = [[run(plan.title, { bold: true })], [dim(placeText(path, width))]];
  if (plan.asks > 0 || plan.panel !== null) rows.push(...wrapParts([[run('≡ ', tone('blue')), run(`${plan.asks} asks`)], panelPart(plan.panel)], width));
  rows.push(...problemRows(plan.problems, width));
  if (plan.closed !== null) rows.push(...closedRows(plan.closed, width));
  rows.push(rule('magenta', width));
  if (stands !== 'here') return [...rows, ...elsewhereRows(plan, path, stands, width, wt, land)];
  if (plan.phases === null || plan.phases.length === 0) return [...rows, [dim('The plan has no phases to show.')]];
  const current = currentPhase(plan.phases);
  if (plan.marked) {
    rows.push(progressRow(plan.phases.filter(phase => phase.done).length, plan.phases.length, width));
    const inHand = currentPhases(plan.phases);
    const { shown, before, after } = phaseWindow(plan.phases, current ?? stuckOf(plan.phases)?.phases[0] ?? null);
    for (const phase of shown) {
      if (phase.done) rows.push([run('✓ ', loud('green')), dim(`${phase.n} ${phase.name}`)]);
      else if (phase.deferred !== undefined) rows.push(...deferredPhaseRows(phase, width, '▪ '));
      else if (inHand.includes(phase.n)) rows.push([run(`▸ ${phase.n} ${phase.name}`, loud('yellow'))]);
      else rows.push([dim('○ '), run(`${phase.n} ${phase.name}`)]);
    }
    if (before > 0 || after > 0) rows.push([dim(`  ${[before > 0 ? `+${before} before` : '', after > 0 ? `+${after} after` : ''].filter(Boolean).join(' · ')}`)]);
  } else {
    rows.push([dim(`${plan.phases.length} phases · progress not recorded`)]);
    rows.push(...plan.phases.slice(0, 7).map(phase => [dim('○ '), run(`${phase.n} ${phase.name}`)]));
    if (plan.phases.length > 7) rows.push([dim(`  +${plan.phases.length - 7} more`)]);
  }
  const session = sessionRow(plan, current, isReported);
  if (session !== null) rows.push(session);
  return rows;
}

// The headline over a branch that is not landed and that nothing lands by itself any more (plan 2026-12-22-2350-what-lands, D10): a report that is all green would hide it. Null for any other, and where the count of what is kept warns by itself.
function unlandedHead(landing, counts) {
  if (counts === null || !(landing?.state === 'not landed' || (counts.finished && ['kept', 'open'].includes(landing?.state)))) return null;
  return [run('▲ not landed', loud('yellow')), dim(SEPARATOR), run(`${counts.done} of ${counts.total}`, loud(counts.finished ? 'green' : 'yellow'))];
}

// The card's headline: what matters first, in its colour, then the approval.
function plansHeadline(plan, report, stands, width, wt = null, land = null) {
  if (report && 'error' in report) return [run('report unreadable', loud('red'))];
  if (report) {
    const summary = reportSummary(report);
    return [run(`${summary.done} of ${summary.total} checked`, loud(summary.finished ? 'green' : 'yellow'))];
  }
  if (plan.closed !== null) return [run('closed', loud('green'))];
  const isWide = width >= NARROW - 4;
  const approved = plan.approved === null ? run('not approved', loud('yellow')) : dim(isWide ? `approved ${plan.approved}` : 'approved');
  if (stands === 'elsewhere' && land?.kind === 'pull request') return [...(isWide ? [run('in a worktree', loud('blue')), dim(SEPARATOR)] : []), run('pull request', loud('cyan'))];
  if (stands === 'elsewhere' && wt?.kind === 'report') {
    const { done, total, finished } = wt.summary;
    return [run('in a worktree', loud('blue')), dim(SEPARATOR), run(`${done} of ${total}${isWide ? ' checked' : ''}`, loud(finished ? 'green' : 'yellow'))];
  }
  if (stands === 'elsewhere' && plan.branch !== null && plan.worktree === null) return [run('on another branch', loud('blue')), ...(width >= BRANCH_HEAD ? [dim(SEPARATOR), approved] : [])];
  if (stands !== 'here') return [stands === 'gone' ? run('worktree gone', loud('yellow')) : run('in a worktree', loud('blue')), dim(SEPARATOR), approved];
  if (plan.phases === null || plan.phases.length === 0) return [approved];
  const total = plan.phases.length;
  const done = plan.phases.filter(phase => phase.done).length;
  const lead = !plan.marked
    ? run(`${total} phases`, loud('magenta'))
    : done === total
      ? run(`all ${total} built`, loud('green'))
      : run(`${done} of ${total}${isWide ? ' phases' : ''}`, loud('magenta'));
  return [lead, dim(SEPARATOR), approved];
}

// ---- Handoffs: what a Resume goes on from (plan 2026-12-20-1505-resume-button) ----

// A step whole, as it is sent: where a button stands beside it nothing is cut (UX-3).
const stepRows = (step, width) => (step === null ? [] : wrapWhole(step, width - 2).map((text, index) => [index === 0 ? run('❯ ', loud('blue')) : run('  '), run(text)]));

/**
 * A head over its rows, with what stands at its end: a Resume, `at` naming it
 * beside another one, or that the run uses the note. What does not fit there
 * is the last row.
 */
function ended(head, rows, end, width) {
  if (end === null) return [head, ...rows];
  const isUsed = end === 'used';
  const last = isUsed ? dim('in use by the run') : button('Resume', end === 'main' ? undefined : end.at);
  const room = width - runsWidth(head) - cellWidth(last.text);
  if (isUsed ? room < 3 : room < 1) return [head, ...rows, [last]];
  return [[...head, run(' '.repeat(isUsed ? 3 : room)), last], ...rows];
}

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

// "gates", a dot per gate and the count: on one row when they fit, else the
// dots wrap under each other and the count stays whole. One left to CI is a ring.
function gateRowsToday({ gatesPass, gatesOnCi, gatesTotal }, width) {
  const indent = 8;
  const isKnown = i => i < gatesTotal - gatesOnCi;
  const dots = Array.from({ length: gatesTotal }, (_, i) => (i < gatesPass ? run('●', tone('green')) : isKnown(i) ? run('×', loud('red')) : dim('○')));
  const rows = [[run('■ ', tone('blue')), run('gates ')]];
  let isFirst = true;
  let used = indent;
  for (const one of dots) {
    if (used + (isFirst ? 1 : 2) > width) {
      rows.push([run(' '.repeat(indent))]);
      isFirst = true;
      used = indent;
    }
    rows[rows.length - 1].push(isFirst ? one : { ...one, text: ` ${one.text}` });
    used += isFirst ? 1 : 2;
    isFirst = false;
  }
  const count = `${gatesPass} of ${gatesTotal} pass${gatesOnCi > 0 ? `, ${gatesOnCi} on CI` : ''}`;
  if (used + 2 + cellWidth(count) > width) rows.push([run(' '.repeat(indent)), dim(count)]);
  else rows[rows.length - 1].push(dim(`  ${count}`));
  return rows;
}

// ---- The auto run in Plans (D9) ----

const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// The state of a run: its glyph, its words and their colour, and why.
function runState({ record, isTurnRunning, retryAt = null, isAside = false }, choices, now) {
  const chosen = choices > 0 ? [choiceWords(choices)] : [];
  // A run set aside for another plan's (D2): it goes on when Auto run is picked for its plan.
  if (isAside) return { mark: '■', words: ['run set aside', ...chosen], color: 'gray', why: stopWords(record, now) };
  if (record.state === 'waiting') return { mark: '▲', words: ['auto run waits for you', ...chosen], color: 'yellow', why: waitWords(record) };
  if (record.state === 'finished') return { mark: '✓', words: ['auto run finished', counted(record.sessions.length, 'session')], color: 'green', why: null };
  if (record.state === 'running' && retryAt !== null) return { mark: '▲', words: ['auto run', sessionWords(record), ...chosen], color: 'yellow', why: retryWords(retryAt, now) };
  if (record.state === 'running') return { mark: '●', words: ['auto run', sessionWords(record), ...chosen], color: 'green', why: null };
  // A usage limit waited out: it goes on by itself at the reset (plan 2026-12-18-2202-cockpit-run-stops, D7).
  if (isLimitWait(record)) {
    const [what, when] = limitWaitWords(record, now);
    return { mark: '▲', words: [`auto run ${what}`, ...chosen], color: 'yellow', why: when };
  }
  if (record.kind !== 'owner') return { mark: '■', words: ['auto run stopped', ...chosen], color: 'red', why: stopWords(record, now) };
  return { mark: '■', words: ['auto run stopped by you', ...chosen], color: 'gray', why: isTurnRunning ? 'this session still finishes its turn' : null };
}

// Text in three rows at most, the last one cut.
function inThree(text, width) {
  const rows = wrap(text, width);
  return rows.length <= 3 ? rows : [...rows.slice(0, 2), cutText(`${rows[2]} …`, width)];
}

/** The run's buttons in Plans: none where another session has it. */
function runButtons(autoRun) {
  if (autoRun === 'offer') return ['Auto run'];
  const { record, isElsewhere, canGoOn, isAside = false } = autoRun;
  if (isElsewhere) return [];
  if (isAside) return ['Dismiss'];
  // The owner talked in its session: Go on sends the nudge (D6).
  if (record.state === 'waiting' && record.waitingFor === 'you') return ['Go on', 'Stop'];
  if (record.state === 'running' || record.state === 'waiting') return ['Stop'];
  // A wait for a limit's reset can be stopped too: it is then the owner's (D7).
  if (isLimitWait(record)) return canGoOn ? ['Go on', 'Stop', 'Dismiss'] : ['Stop', 'Dismiss'];
  return record.state === 'stopped' && canGoOn ? ['Go on', 'Dismiss'] : ['Dismiss'];
}

const ELSEWHERE = 'auto run is on in another session';

/**
 * The run's rows: what it is doing with its buttons beside it when they fit,
 * else on a row of their own below; why, in three rows at most. `run` is
 * 'offer' for a plan an auto run can build, or the run of this plan.
 */
function runRows(autoRun, plan, choices, now, width) {
  if (autoRun !== 'offer' && autoRun.isElsewhere) return [[dim(ELSEWHERE)]];
  const isOffer = autoRun === 'offer';
  const { mark, words, color, why } = isOffer
    ? { mark: null, words: [`${counted(plannedSessions(plan), 'session')}${plan.marked ? ' left' : ''}`], color: null, why: null }
    : runState(autoRun, choices, now);
  const look = isOffer ? { dim: true } : loud(color);
  const isDone = !isOffer && autoRun.record.state === 'finished';
  // A narrow pane drops the word for its sessions, and where the run is over that leaves Dismiss its room.
  const short = word => (isDone ? word.replace(/ sessions?$/, '') : word.replace('session ', ''));
  const parts = words.map(word => [run(width < NARROW - 4 ? short(word) : word, look)]);
  if (mark !== null) parts[0].unshift(run(`${mark} `, look));
  const buttons = buttonRows(runButtons(autoRun), width);

  const joined = parts.flatMap((part, index) => (index === 0 ? part : [dim(SEPARATOR), ...part]));
  const reasonRows = [...(why === null ? [] : inThree(why, width - 2).map(text => [run(`  ${text}`)]))];
  const room = width - runsWidth(joined) - runsWidth(buttons[0]);
  if (buttons.length === 1 && room > 0) return [[...joined, run(' '.repeat(room)), ...buttons[0]], ...reasonRows];

  return [...joinParts(parts, width), ...reasonRows, ...buttons];
}

// The choices a run took for the owner, the first three by name.
function choiceRows(choices) {
  if (choices.length === 0) return [];
  const rows = [[run('▲ ', loud('yellow')), run(`${choiceWords(choices.length)} made for you`, tone('yellow'))], ...choices.slice(0, 3).map(one => [run(`  ${one.n} ${one.name}`)])];
  return choices.length > 3 ? [...rows, [dim(`  +${choices.length - 3} more in the report`)]] : rows;
}

// The verification report under its rule: how many asked items it found done
// and checked, as a bar; the rows it could not check or found missing; its gates.
function reportRows(report, reportPath, path, plan, choices, width) {
  const rows = [rule('green', width), [run('✓ verification report', loud('green'))]];
  // A report beside the plan under the plan's own name needs no path.
  if (reportPath !== placeOf(path).report) rows.push([dim(besidePlan(reportPath))]);
  if ('error' in report) return [...rows, [run('× ', loud('red')), run(report.error)], ...choiceRows(choices)];
  const summary = reportSummary(report);
  const items = result => report.rows.filter(row => row.result === result).map(row => `${row.label} ${row.asked}`).join(', ');
  if (summary.total > 0) rows.push(progressRow(summary.done, summary.total, width));
  rows.push([run('✓ ', loud('green')), run(`${summary.done} done and checked`)]);
  if (summary.notVerified > 0) rows.push([run('? ', loud('yellow')), run(`${summary.notVerified} not verified: `, tone('yellow')), run(items('not verified'))]);
  if (summary.gap > 0) rows.push([run('× ', loud('red')), run(`${summary.gap} ${summary.gap === 1 ? 'gap' : 'gaps'}: `, tone('red')), run(items('gap'))]);
  // A closed plan is over whatever its report leaves out.
  if (plan?.closed === null) rows.push(...problemRows(reportProblems(report, plan.askNumbers), width));
  if (summary.gatesTotal > 0) rows.push(...gateRowsToday(summary, width));
  return [...rows, ...choiceRows(choices)];
}

// Today's card, for what AS_TODAY names; it goes with the last of them.
function plansToday({ plan, path, note, error, last, isNoteStale, report, reportPath, run: autoRun, choices, now, isCollapsed, stands, noteEnd, others, next, worktree: wt, land, landing, landings, deferred, designs }, width, ic) {
  const shown = error ? last : plan;
  const rows = [];
  const told = toldRows(landing, deferred?.own ?? 0, stands !== 'here' && shown?.worktree ? `${shown.worktree}/${path}` : path, width);
  // Where its landing has rows, Land it stands with them; a pull request open here is told there too.
  const isTold = land !== null && (told.length > 0 || (land.kind === 'pull request' && stands === 'here'));
  if (error) {
    const room = Math.max(1, width - cellWidth(`× : ${error}`));
    rows.push([run('× ', loud('red')), run(`${placeOf(path).isOld ? cutText(besidePlan(path), room) : endOf(pieceName(path), room)}: ${error}`)]);
    if (shown) rows.push([dim('The last reading:')]);
  }
  if (shown) rows.push(...planRows(shown, path, { isReported: report !== null, stands, wt, land: isTold ? null : land }, width));
  if (autoRun !== null && (autoRun !== 'offer' || !error)) rows.push(...runRows(autoRun, shown, choices.length, now, width));
  rows.push(...told, ...(isTold ? landRows(land, width, false) : []));
  const below = belowRows(landings, deferred, hasList(told), width);
  // The plan's own item count stands with it; the rows of other plans come after everything of its own.
  const isAlone = landings.length === 0;
  if (isAlone) rows.push(...below);
  if (note || others > 0) rows.push(rule('blue', width));
  if (note) rows.push(...noteRows(note, noteEnd, width, ic));
  if (others > 0) rows.push(...othersRows(others, width, ic));
  if (report) rows.push(...reportRows(report, reportPath, path, shown, choices, width));
  // One that this checkout built keeps it while another branch is out (D11); a worktree's stands with its folder.
  if (land !== null && (stands === 'here' || wt === null) && !isTold) rows.push(...landRows(land, width));
  if (!isAlone) rows.push(rule('magenta', width), ...below);
  if (designs.length > 0) rows.push(rule('magenta', width), ...designRows({ designs, isBeside: true }, width, ic));
  if (next !== null) rows.push(...nextRows(next, width, ic));
  const counts = report !== null ? ('error' in report ? null : reportSummary(report)) : wt?.kind === 'report' ? wt.summary : null;
  const unlanded = error ? null : unlandedHead(landing, counts);
  const headline = error ? [run('stale', loud('yellow')), run(SEPARATOR, tone('red')), run('could not read', tone('red'))] : (unlanded ?? plansHeadline(shown, report, stands, width, wt, land));
  // A run that has finished gives way to what became of its branch.
  const isRunFirst = autoRun !== null && autoRun !== 'offer' && !(unlanded !== null && autoRun.record.state === 'finished');
  if (isCollapsed && isRunFirst) return card('plans', plansHead(statusOf({ plan, path, error, last, report, run: autoRun, now, stands }), { plan, note, error, report, isCollapsed, isNoteStale }, width, ic), rows, width);
  if (!error && isNoteStale) return card('plans', staleHead(headline.map(one => one.text).join('')), rows, width);
  return card('plans', headline, rows, width);
}

// ---- A plan in a worktree, its landing and its removal (plan 2026-12-21-2012-worktrees) ----

// Parts joined with " · " while they fit, the rows after the first indented two.
function wtParts(parts, width) {
  const rows = [];
  for (const part of parts) {
    const last = rows[rows.length - 1];
    if (last && runsWidth(last) + cellWidth(SEPARATOR) + runsWidth(part) <= width) last.push(dim(SEPARATOR), ...part);
    else rows.push(rows.length === 0 ? [...part] : [run('  '), ...part]);
  }
  return rows;
}

// Dim words under a row, indented two, the parts joined while they fit: a command is never broken.
function wtDetail(parts, width, joiner = SEPARATOR) {
  const rows = [];
  for (const part of parts) {
    if (rows.length > 0 && cellWidth(`${rows[rows.length - 1]}${joiner}${part}`) <= width - 2) rows[rows.length - 1] += `${joiner}${part}`;
    else rows.push(part);
  }
  return rows.map(text => [dim(`  ${text}`)]);
}

// A mark or an icon, then words wrapped under it, indented by what it takes.
const saidRows = (mark, look, text, width) => wrapWhole(text, width - cellWidth(mark)).map((one, index) => [index === 0 ? run(mark, look) : run(' '.repeat(cellWidth(mark))), run(one)]);

// "lead: what" on one row when it fits, else the words under the lead.
function wtLead(lead, look, what, width) {
  if (cellWidth(`${lead}: ${what}`) <= width) return [[run(lead, look), run(`: ${what}`)]];
  return [[run(lead, look)], ...wrap(what, width - 2).map(text => [run(`  ${text}`)])];
}

const WT_WAITS = { 'permission prompt': 'a permission prompt', 'input needed': 'a question', you: 'you' };

// The run of a plan a background session builds, seen from the main checkout (WT1-WT1f).
function backgroundRunRows({ record, id, now }, width) {
  const attach = `claude attach ${id}`;
  if (record.state === 'waiting') return [...wtLead('■ auto run waits for you', loud('yellow'), WT_WAITS[record.waitingFor] ?? 'a dialog', width), ...wtDetail(['answer it in', attach], width, ' ')];
  if (record.state === 'running') return [...wtParts([[run('▶ auto run', loud('blue'))], [run(sessionWords(record))], [run('in the background')]], width), ...wtDetail([`session ${id}`, attach], width)];
  if (record.state === 'finished') return [[run('✓ auto run finished', loud('green'))]];
  if (isLimitWait(record)) {
    const rows = wrap(`◷ auto run waits for the limit's reset at ${clockWords(record.resetsAt, now)}`, width - 2);
    return [[dim(rows[0])], ...rows.slice(1).map(text => [dim(`  ${text}`)]), ...wtDetail([`session ${id}`], width)];
  }
  return [...wtLead('■ auto run stopped', loud('yellow'), stopWords(record, now), width), ...wtDetail(['go on in', attach], width, ' ')];
}

// What stands under a worktree's folder in the main checkout's Plans (D3): its run, its session, none, or its report.
function worktreeRows(wt, land, width) {
  if (wt.kind === 'run') return backgroundRunRows(wt, width);
  if (wt.kind === 'session') {
    const lead = wtParts([[run(`◷ background session ${wt.id}`)], [run('no run yet')]], width).map(row => row.map(one => ({ ...one, dim: true })));
    return [...lead, ...wtDetail([`claude attach ${wt.id}`, 'shows why'], width, ' ')];
  }
  if (wt.kind === 'unlisted') return [[run('▲ its session cannot be looked up', loud('yellow'))], ...wtDetail(['claude agents could not be read'], width)];
  if (wt.kind === 'starting') return [[dim('◷ its background session starts…')]];
  if (wt.kind === 'none') return [[run('▲ no session builds it', loud('yellow'))], ...(wt.said ? saidRows('× ', loud('red'), wt.said, width) : []), [run('  '), button('Run in background')]];
  if (land?.kind === 'pull request') return landRows(land, width);
  const { done, total, gatesPass, gatesTotal } = wt.summary;
  const counts = [run(`${done} of ${total}`), ...(gatesTotal > 0 ? [dim(SEPARATOR), run(`gates ${gatesPass} of ${gatesTotal}`)] : [])];
  return [...wtParts([[run('✓ verification report', loud('green'))], counts], width), ...(land === null ? [] : landRows(land, width))];
}

// In place of a landing's buttons while a press on one of them is at work.
const SENDING = dim('sending…');

const requestWords = isUnopened => (isUnopened ? 'branch pushed: open its pull request' : 'pull request opened, not merged yet');

// Land it with Merge and Pull request (D4), or a pull request open with It is merged (D3); the last press's refusal under them, until the next.
function landRows({ kind, isUnopened = false, refusal = null, isSending = false }, width, isRuled = true) {
  const refused = refusal === null || isSending ? [] : saidRows('× ', loud('red'), `Not landed: ${refusal}`, width);
  if (kind === 'pull request') {
    const said = wrap(requestWords(isUnopened), width - 2).map((text, index) => (index === 0 ? [run('⇡ ', loud('cyan')), run(text)] : [run(`  ${text}`)]));
    const ask = [run('  Merged on the remote?'), run('  '), isSending ? SENDING : button('It is merged')];
    return [...said, ...(runsWidth(ask) <= width ? [ask] : [[ask[0]], [run('  '), ask[2]]]), ...refused];
  }
  const keys = isSending ? [SENDING] : [button('Merge'), run('  '), button('Pull request')];
  return [...(isRuled ? [rule('magenta', width)] : []), ...(width >= NARROW - 4 ? [[run('Land it'), run('  '), ...keys]] : [[run('Land it')], keys]), ...refused];
}

// ---- Runs to the end: a landing by itself, and what was left to the owner (plan 2026-12-22-0422-runs-to-the-end) ----

// What a landing says (D8-D12): its mark, its words, and what comes after a colon.
const LANDING_SAID = {
  landing: ({ by, into }) => ['●', 'green', 'landing', by === 'merge' ? `merge into ${into}` : `pull request to ${into}`],
  asked: () => ['●', 'green', 'landing', 'asked once more how it ended'],
  moved: ({ into }) => ['●', 'green', 'landing', `${into} has moved, the gates run again`],
  waiting: ({ why }) => ['◷', 'yellow', 'waits to land', why],
  landed: ({ by, into }) => ['✓', 'green', by === 'merge' ? `merged into ${into}` : 'pull request merged'],
  'pull request': ({ isUnopened }) => ['⇡', 'cyan', requestWords(isUnopened)],
  'not landed': ({ why }) => ['▲', 'yellow', 'not landed', why],
  kept: ({ why }) => ['▪', 'yellow', 'branch kept', why],
  open: ({ why }) => ['▲', 'yellow', 'branch kept', why],
  left: () => ['✓', 'green', 'finished, branch kept'],
};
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
// The states of a plan that is finished: its items are what a new plan takes.
const isFinished = landing => landing !== null && ['kept', 'landed', 'left'].includes(landing.state);

const plainText = text => String(withoutControls(text ?? ''));

// A row with its button at its end, else the button on a row below.
function endedRows(head, last, width) {
  const room = width - runsWidth(head) - cellWidth(last.text);
  return room > 0 ? [[...head, run(' '.repeat(room)), last]] : [head, [last]];
}

const deferredToday = (words, width) => endedRows([run('▪ ', loud('yellow')), run(words)], button('Deferred'), width);
const finishedRows = (n, width) => deferredToday(`finished, with ${counted(n, 'deferred item')}`, width);
const hasList = rows => rows.some(row => row.some(one => one.button === 'Deferred'));
// The landing of the plan on show, under its run (DF2-DF4, DF6, DF7): with items, why the branch is kept stands under their count; without, the prompt that goes on with the plan at `path`.
function toldRows(landing, items, path, width) {
  if (landing === null) return [];
  const hasItems = items > 0 && isFinished(landing);
  const [mark, color, lead, what] = LANDING_SAID[landing.state](landing);
  const words = [lead, what].filter(Boolean).map(plainText).join(': ');
  if (hasItems) return [...finishedRows(items, width), ...wrap(words, width - 2).map(text => [run(`  ${text}`)])];
  const own = landing.state === 'kept' ? '▲' : mark;
  return what === undefined ? saidRows(`${own} `, loud(color), words, width) : [...wtLead(`${own} ${lead}`, loud(color), plainText(what), width), ...stepRows(goOnPrompt(landing, path), width)];
}

// Another plan's landing (DF1, DF6, DF8): its title gives way to what happened, one button beside it, several below.
function landingRows({ piece, title, landing, items = 0, refusal = null, isSending = false }, isListed, width) {
  const [mark, color, lead, what] = LANDING_SAID[landing.state](landing);
  const labels = LANDING_KEYS[landing.state] ?? [];
  const keys = labels.map(label => button(label, piece));
  const tail = `${SEPARATOR}${lead}${what === undefined ? '' : ':'}`;
  const isBeside = width >= NARROW - 4 && keys.length === 1;
  const room = Math.max(TITLE_LEAST, width - 2 - cellWidth(tail) - (isBeside ? cellWidth(keys[0].text) + 1 : 0));
  const text = `${cutText(plainText(title), room)}${tail}${what === undefined ? '' : ` ${plainText(what)}`}`;
  const head = [run(`${mark} `, loud(color)), run(text)];
  const isOne = keys.length === 1 && runsWidth(head) + 1 + cellWidth(keys[0].text) <= width;
  const rows = isOne ? endedRows(head, keys[0], width) : saidRows(`${mark} `, loud(color), text, width);
  if (isSending) rows.push([run('  '), SENDING]);
  else if (!isOne && keys.length > 0) rows.push(...wrapParts(keys.map(one => [one]), width - 2).map(row => [run('  '), ...row]));
  if (refusal !== null && !isSending) rows.push(...saidRows('× ', loud('red'), `Not landed: ${refusal}`, width));
  return items > 0 && !isListed && isFinished(landing) ? [...rows, ...finishedRows(items, width)] : rows;
}

/**
 * What stands of other plans (D11, D14): their landings, three at most, then
 * how many more, and last the count of what is deferred here, unless a row
 * above opens the list already: a card has one button for it.
 */
function belowRows(landings, deferred, isListed, width) {
  const sorted = [...landings].sort((a, b) => LANDING_ORDER.indexOf(a.landing.state) - LANDING_ORDER.indexOf(b.landing.state));
  const rows = [];
  for (const one of sorted.slice(0, LANDINGS_SHOWN)) rows.push(...landingRows(one, isListed || hasList(rows), width));
  if (sorted.length > LANDINGS_SHOWN) rows.push([dim(`  +${sorted.length - LANDINGS_SHOWN} more`)]);
  if (deferred !== null && deferred.items > 0 && !isListed && !hasList(rows)) rows.push(...deferredToday(deferredWords(deferred), width));
  return rows;
}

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
function statusRows({ icon, words, look, why, say, did, refused, then, buttons, busy }, width, ic) {
  const lead = `${icon === '▸' ? icon : ic(icon)} `;
  const pad = run(' '.repeat(cellWidth(lead)));
  const room = width - cellWidth(lead);
  const under = (rows, own = {}) => rows.map(text => [pad, run(text, own)]);
  const below = [
    // A line to say that ends with the why stands in its place.
    ...(why === null || say?.endsWith(why) ? [] : under(inThree(why, room))),
    ...(say === null ? [] : under(wrapWhole(say, room), tone('cyan'))),
    ...(refused === null ? [] : under(inThree(refused, room))),
    ...under(lately(did, room), { dim: true }),
    ...(then === null ? [] : under([cutText(`then: ${then}`, room)], { dim: true })),
  ];
  const head = [run(lead, look), run(words, look)];
  if (busy !== null) return [spread(head, [dim(busy)], width), ...below];
  const keys = buttons.map(label => button(label));
  if (keys.length > 0 && isBeside(head, inOneRow(keys), width)) return [spread(head, inOneRow(keys), width), ...below];
  return [...wrap(words, room).map((text, index) => [index === 0 ? head[0] : { ...pad, ...look }, run(text, look)]), ...below, ...keyRows(keys, width)];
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
/** What a report counts: an ask without a row is one that is open. */
function askCounts(plan, report) {
  const { done, total } = reportSummary(report);
  return { done, total: total + asksLeft(plan, report).missing.length };
}

// Last of the plan's own: what its report counts, and its gates.
function reportedRows(plan, report, width, ic) {
  if (plan === null || !isRead(report)) return [];
  const { done, total } = askCounts(plan, report);
  return [rule('green', width), ...(total > 0 ? [meterRow(`${done}/${total}`, done / total, 'green', width)] : []), ...gateRows(report, width, ic)];
}

// Other plans' landings, those that need the owner first, three at most: each whole, with its buttons and what the last press was refused for.
function otherLandingRows(landings, width, ic) {
  const sorted = [...landings].sort((a, b) => LANDING_ORDER.indexOf(a.landing.state) - LANDING_ORDER.indexOf(b.landing.state));
  const rows = sorted.slice(0, LANDINGS_SHOWN).flatMap(one => {
    const { icon, words, look } = withoutControls(otherPlan(one));
    const keys = one.isSending ? [SENDING] : (LANDING_KEYS[one.landing.state] ?? []).map(label => button(label, one.piece));
    return [...besideRows(icon, look, words, keys, width, ic), ...(one.refusal == null || one.isSending ? [] : saidRows('× ', loud('red'), `Not landed: ${one.refusal}`, width))];
  });
  return sorted.length > LANDINGS_SHOWN ? [...rows, [dim(`  +${sorted.length - LANDINGS_SHOWN} more`)]] : rows;
}

const deferredRows = (deferred, width, ic) => (deferred === null || deferred.items === 0 ? [] : besideRows('defer', tone('magenta'), deferredWords(deferred), [button('Show')], width, ic));

// What matters first: that it could not be read again; folded how it stands; else what the report counts, or the phases done.
function plansHead(status, { plan, note, error, report, isCollapsed, isNoteStale }, width, ic) {
  if (error) return [run('stale', loud('yellow'))];
  const own = ownHead(status, { plan, note, report, isCollapsed }, width - cellWidth(`▾ ${ic('plans')} ${TITLES.plans}`) - HEAD_GAP, ic);
  return isNoteStale ? [run('stale', loud('yellow')), ...(own.length === 0 ? [] : [dim(SEPARATOR), ...own])] : own;
}

function ownHead({ icon, short, tiny, look }, { plan, note, report, isCollapsed }, room, ic) {
  if (isCollapsed && !look.dim) {
    const lead = `${icon === '▸' ? icon : ic(icon)} `;
    return [run(lead, look), run(cellWidth(lead + short) <= room ? short : tiny, look)];
  }
  if (plan.closed !== null) return [run('closed', loud('green'))];
  if (report !== null && !isRead(report)) return [run(short, look)];
  if (report !== null) {
    const { done, total } = askCounts(plan, report);
    return [run(`${done} of ${total} asks`, loud(done === total ? 'green' : 'yellow'))];
  }
  if (plan.approved === null) return [run('not approved', loud('yellow'))];
  const n = plan.phases?.length ?? 0;
  if (n === 0) return [];
  const done = plan.phases.filter(one => one.done).length;
  return isCounted(plan, note) ? [run(`${done} of ${n}`, loud(done === n ? 'green' : 'magenta'))] : [run(counted(n, 'phase'), loud('magenta'))];
}

// Drawn as today until their rows have moved too: a plan whose own branch lands, or may, and one that is built elsewhere.
const AS_TODAY = [
  ({ land, landing }) => land !== null || landing !== null,
  ({ stands }) => stands !== 'here',
];

const NOTHING_KNOWN = { isNoteStale: false, report: null, reportPath: null, run: null, choices: [], now: 0, isCollapsed: false, isLeft: false, stands: 'here', noteEnd: null, others: 0, next: null, worktree: null, land: null, landing: null, landings: [], deferred: null, designs: [] };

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
  if (AS_TODAY.some(is => is(facts))) return plansToday(facts, width, ic);

  const { path, note, error, last, report, choices, noteEnd, others, next, landings, deferred, designs } = facts;
  const status = statusOf(facts);
  const shown = error ? last : facts.plan;
  const rows = [[run(shown?.title || endOf(pieceName(path), width), { bold: true })], ...statusRows(status, width, ic)];
  if (report !== null && choices.length > 0) rows.push(...saidRows('▲ ', loud('yellow'), `${choiceWords(choices.length)} made for you, in the report`, width).map(([mark, words]) => [mark, run(words.text, tone('yellow'))]));
  if (shown !== null) rows.push(...problemRows(shown.problems, width), ...phaseRows(shown, note, isRead(report), width, ic));
  if (note || others > 0) rows.push(rule('blue', width));
  if (note) rows.push(...noteRows(note, noteEnd, width, ic));
  if (others > 0) rows.push(...othersRows(others, width, ic));
  if (next !== null) rows.push(...nextRows(next, width, ic));
  rows.push(...reportedRows(shown, report, width, ic));
  // The status's own button opens the list already: a card has one for it.
  const beside = [...otherLandingRows(landings, width, ic), ...(status.buttons.includes('Deferred') ? [] : deferredRows(deferred, width, ic)), ...designRows({ designs, isBeside: true }, width, ic)];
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
    return [[[run(title, loud('blue')), dim(tail)], ...items.flatMap(({ item }) => pickRows(group.piece, item, picks.includes(pickKey(group.piece, item.n)), width))]];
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

const START_WORDS = [
  "It builds phase by phase, hands off to fresh sessions, then verifies. None of them pushes or merges: after the report the branch lands as the plan's line says.",
  'Where a choice is yours it takes the recommended option and goes on; the report lists each one and what it affected.',
  'Your uncommitted changes are left alone.',
];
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
  return [run(`  ${lastOfPath(String(withoutControls(path)), width - 2 - cellWidth(of))}${of}`)];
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
export function askRows(ask, width) {
  const rows = [[], [run(ask.title, { bold: true })]];
  if (ask.left !== null) rows.push([run(ask.left, tone('blue'))]);
  const where = [];
  if (ask.branch !== null) where.push([run('▸ ', tone('green')), run(cutText(withoutControls(ask.branch), width - 2), tone('cyan'))]);
  else if (ask.revision !== null) where.push([dim('◇ detached '), run(`@${ask.revision.slice(0, 7)}`, tone('cyan'))]);
  if (ask.changes !== null) where.push([ask.changes === 0 ? run('✓ no changes', tone('green')) : run(`● ${counted(ask.changes, 'uncommitted change')}`, tone('yellow'))]);
  if (where.length > 0) rows.push(...wrapParts(where, width));
  if (ask.mode !== null) rows.push([run('◇ ', tone('magenta')), run(`${ask.mode} mode`)]);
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
  for (const text of isFirst ? [...START_WORDS, CLEARED_WORDS] : isWhose(ask) ? [UNLISTED_WORDS, CLEARED_WORDS] : ask.ways.here ? [HERE_WORDS] : [freshWords(ask), CLEARED_WORDS]) add(text);
  if (ask.choices.length > 0) {
    rows.push([], [run(`${choiceWords(ask.choices.length)} made for you so far`, loud('yellow'))], ...ask.choices.map(one => [run(`  ${one.n} ${one.name}`)]));
  }
  const warnings = [
    ...(ask.lands ? [`As things stand its branch will not land by itself: ${withoutControls(ask.lands)}.`] : []),
    ...(ask.mode === 'bypassPermissions' ? ['In this mode no prompt stops a deletion: only its rules do.'] : WAITING_MODES.includes(ask.mode) ? ['In this mode it waits for you at each permission prompt.'] : []),
  ];
  if (warnings.length > 0) rows.push([]);
  for (const one of warnings) add(`▲ ${one}`, tone('yellow'));
  const buttons = isFirst ? ['Start'] : isWhose(ask) ? ["The run's work", 'Mine'] : [...(ask.ways.here ? ['Go on here'] : []), 'Fresh session'];
  rows.push([], ...buttonRows([...buttons, 'Cancel'], width));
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
    const above = (own.length > 0 ? own : (rows[index - 1] ?? [])).map(one => one.text).join('');
    const lead = cellWidth(/^(?:[^\p{L}\p{N}]+ )?/u.exec(above)[0]);
    return [own, ...wrapWhole(STOP_BY_HAND, width - lead).map(text => [run(' '.repeat(lead)), run(text, tone('cyan'))])];
  });
  return out.filter(row => row.some(one => !isBlankRun(one)));
}
