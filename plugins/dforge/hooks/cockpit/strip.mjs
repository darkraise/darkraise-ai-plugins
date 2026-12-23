// The card above the input (plan 2026-12-23-0010-cockpit-layout, D6): what glanceOf of status.mjs says, laid out as rows of
// runs like the pane's. Its frame is text, for words stand in the border. Pure.
import { iconsOf } from './icons.mjs';
import { cellWidth, kTokens, runsCut, runsWidth } from './meter.mjs';
import { barRuns, button, dim, endOf, heatOf, loud, run, spread, tone, wrapParts } from './view.mjs';

// So many cells and rows it takes for a frame; without one the state is its icon.
const FRAMED = 48;
const FRAMED_ROWS = 4;
// From this width on the first line has room for the phase's name.
const NAMED = 72;
// So many cells the plan's name keeps, whatever stands beside it, and a phase's has, or it goes.
const TITLE_LEAST = 12;
const PHASE_LEAST = 12;
const BRANCH_MOST = 20;
const GAP = '   ';

const BOLD = { bold: true };
/** The parts that there are, as many as fit from the left. */
const joined = (parts, width, gap = GAP) => wrapParts(parts.filter(part => part.length > 0), width, gap)[0];

// ---- The first line: the plan and its state, or what stands in its place ----

// The state and the button at the line's end, in `room` cells: its words give way to the title, never the button.
function framedEnd({ words, short, look }, mark, keys, room) {
  const endWith = said => [run(`${mark} `, look), ...said, ...(keys.length > 0 ? [run('  '), ...keys] : [])];
  const fitting = [words, short].map(said => endWith([run(said, look)])).find(row => runsWidth(row) <= room);
  return fitting ?? endWith(runsCut([run(short, look)], room - runsWidth(endWith([]))));
}

function planLine({ title, figure, phase, state, press }, width, { isFramed, isNamed }, ic) {
  const lead = `${ic('plans')} `;
  const least = Math.min(TITLE_LEAST, cellWidth(title));
  const mark = state.icon === '▸' ? state.icon : ic(state.icon);
  const keys = press === null ? [] : [button(press)];
  const end = isFramed ? framedEnd(state, mark, keys, width - least - cellWidth(lead) - 2) : [run(mark, state.look), run(' '), ...(press === null ? [run(state.busy ?? state.tiny, state.look)] : keys)];

  const room = width - runsWidth(end) - 2;
  const gap = width >= 60 ? GAP : '  ';
  const besideName = part => room - runsWidth(part) - gap.length - cellWidth(lead);
  const count = figure === null ? [] : [run(`${figure.done} of ${figure.of}`)];
  const barred = isFramed && figure !== null ? [...barRuns(figure.done / figure.of, 'blue', 7), run(' '), ...count] : count;
  // Where the phase's name stands beside it the title may be cut for the bar, else it goes first.
  const progress = [barred, count].find((part, index) => besideName(part) >= (index === 0 && !isNamed ? cellWidth(title) : least)) ?? [];
  const name = runsCut([run(lead), run(title, BOLD)], progress.length === 0 ? room : room - runsWidth(progress) - gap.length);
  const left = room - runsWidth(name) - runsWidth(progress) - 2 * gap.length;
  const next = phase !== null && isNamed && left >= PHASE_LEAST ? runsCut([run(`▸ ${phase}`, tone('yellow'))], left) : [];
  return spread(joined([name, progress, next], room, gap), end, width);
}

function sayLine({ says: { words, short, look }, press }, width, ic) {
  const end = press === null ? [] : [button(press)];
  const room = press === null ? width : width - runsWidth(end) - 1;
  const [whole, brief] = [words, short].map(said => [run(`${ic('plans')} `), run(said, look)]);
  const row = runsWidth(whole) <= room ? whole : brief;
  return press === null ? runsCut(row, width) : spread(row, end, width);
}

// ---- The second line: the session ----

const isWarning = ({ percent }) => heatOf(percent / 100) === 'red';
const limitRuns = limits => limits.flatMap((one, index) => [...(index === 0 ? [] : [run(' ')]), dim(`${one.label} `), run(`${isWarning(one) ? '▲' : ''}${one.percent}%`, loud(heatOf(one.percent / 100)))]);

function contextRuns({ tokens, line }, hasBar, ic) {
  const lead = run(`${ic('context')} `);
  if (tokens === null) return [lead, dim('no reading yet')];
  const heat = heatOf(tokens / line);
  return [lead, ...(hasBar ? [...barRuns(tokens / line, heat, 6), run(' ')] : []), run(`${heat === 'red' ? '▲' : ''}${kTokens(tokens)}`, BOLD), dim(` of ${kTokens(line)}`)];
}

function branchRuns({ name, track }, ic) {
  const marks = track === null ? [] : track.ahead + track.behind === 0 ? [run('✓', tone('green'))] : [...(track.ahead > 0 ? [run(`↑${track.ahead}`, loud('green'))] : []), ...(track.behind > 0 ? [run(`↓${track.behind}`, loud('yellow'))] : [])];
  return [run(`${ic('branch')} `, tone('green')), run(endOf(name, BRANCH_MOST), tone('cyan')), ...marks.flatMap(one => [run(' '), one])];
}

/** What has no room goes from the right, but a limit that warns stays: for it the others go first, then the context's bar, last the one that is further from its end. */
function sessionLine({ context, limits, model, branch }, width, ic) {
  const [whole, bare] = [true, false].map(hasBar => (context === null ? [] : contextRuns(context, hasBar, ic)));
  const warning = limits.filter(isWarning);
  const nearest = warning.reduce((most, one) => (most === null || one.percent > most.percent ? one : most), null);
  const ways = [[whole, limits], ...(nearest === null ? [] : [[whole, warning], [bare, warning], [bare, [nearest]]])].map(([left, ones]) => [left, limitRuns(ones)]);
  const [left, ones] = ways.find(([one, other]) => runsWidth(one) + GAP.length + runsWidth(other) <= width) ?? ways.at(-1);
  const engine = model === null ? [] : [run(model.name, tone('cyan')), ...(model.effort === null ? [] : [run(' '), run(`${ic('effort')} ${model.effort}`, tone('yellow'))])];
  return runsCut(joined([left, ones, engine, branch === null ? [] : branchRuns(branch, ic)], width), width);
}

// ---- The frame ----

// An edge of `width` cells, words in it at its left and its right.
function edge([from, to], left, right, width, look) {
  const said = runsCut(left, width - runsWidth(right) - (right.length > 0 ? 9 : 6));
  const open = `${from}─${said.length > 0 ? ' ' : ''}`;
  const close = `${right.length > 0 ? ' ─' : ''}${to}`;
  const pad = [said, right].map(one => (one.length > 0 ? ' ' : ''));
  const rest = width - [open, close, ...pad].reduce((sum, one) => sum + cellWidth(one), 0) - runsWidth(said) - runsWidth(right);
  return [run(open, look), ...said, run(`${pad[0]}${'─'.repeat(rest)}${pad[1]}`, look), ...right, run(close, look)];
}

function framed({ account, below }, rows, width, command, ic) {
  const look = tone(account?.color ?? 'gray');
  const lead = run(`${ic('account')} `);
  const who = account === null ? [] : [lead, account.email === null ? run('Account', loud('gray')) : run(account.email, BOLD)];
  const told = below === null ? [] : [run(`${ic(below.icon)} `), run(below.words, below.look)];
  // The way to the cards stands wherever it fits beside the whole words.
  const way = [dim(`/${command} full`)];
  const hint = runsWidth(told) + runsWidth(way) + 9 <= width ? way : [];
  return [
    edge('╭╮', who, account?.plan ? runsCut([dim(account.plan)], Math.floor(width / 2)) : [], width, look),
    ...rows.map(row => [run('│ ', look), ...row, run(' '.repeat(width - 4 - runsWidth(row)), { kind: 'gap' }), run(' │', look)]),
    edge('╰╯', told, hint, width, look),
  ];
}

/** Whether the card has its frame in that room, and with it a row for the reason of what it says. */
export const isFramed = ({ columns, maxRows }) => columns >= FRAMED && maxRows >= FRAMED_ROWS;

/** The card's rows in the `columns` cells and `maxRows` rows that the host leaves it: two lines in a frame, else both without one, with one row the first alone. `command`: the cockpit's, by the name that is heard at once. */
export function stripRows(glance, { columns, maxRows, command = 'cockpit' }, ic = iconsOf()) {
  const hasFrame = isFramed({ columns, maxRows });
  const width = hasFrame ? columns - 4 : columns;
  const first = glance.title === null ? sayLine(glance, width, ic) : planLine(glance, width, { isFramed: hasFrame, isNamed: columns >= NAMED }, ic);
  const second = sessionLine(glance, width, ic);
  const rows = second.length === 0 ? [first] : [first, second];
  return hasFrame ? framed(glance, rows, columns, command, ic) : rows.slice(0, maxRows);
}
