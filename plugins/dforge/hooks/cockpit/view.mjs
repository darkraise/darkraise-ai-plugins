// The cockpit's cards as rows of runs, each cut to the card's width, so what
// the tree holds is what a surface draws. Pure: the mod hands it readings.
import { cellWidth, kTokens, runsCut } from './meter.mjs';
import { currentPhase, sessionOf } from './model.mjs';

export const CARDS = ['plan', 'phases', 'handoff', 'verify', 'log', 'context'];
export const TITLES = { plan: 'Plan', phases: 'Phases', handoff: 'Handoff', verify: 'Verify', log: 'Log', context: 'Context' };
export const COLORS = { plan: 'yellow', phases: 'magenta', handoff: 'blue', verify: 'green', log: 'gray', context: 'cyan' };
/** Narrower than this, the Context text and the settings rows split. */
export const NARROW = 48;

const run = (text, look = {}) => ({ text, ...look });
const dim = text => run(text, { dim: true });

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

/** A path kept to `width` cells by dropping folders from its front. */
export function shortPath(path, width) {
  if (cellWidth(path) <= width) return path;
  const name = path.split('/').pop();
  const kept = `…/${name}`;
  return cellWidth(kept) <= width ? kept : runsCut([{ text: kept }], width).map(one => one.text).join('');
}

/** 1000000 → "1M"; other windows as kTokens gives them. */
export function windowLabel(tokens) {
  return tokens % 1_000_000 === 0 ? `${tokens / 1_000_000}M` : kTokens(tokens);
}

const card = (key, headline, rows, width, look = {}) => ({
  key,
  title: TITLES[key],
  color: look.color ?? COLORS[key],
  headline: Array.isArray(headline) ? headline : [dim(headline)],
  rows: rows.map(row => runsCut(row, width)),
});

/** The header's left text: the plan switcher's place. */
export function switcherText(index, count) {
  if (count === 0) return 'no plan';
  if (count === 1) return 'plan 1 of 1';
  return `${index + 1} of ${count}`;
}

/** The Plan card with no plan in the folder (S1, S1b). */
export function emptyPlanCard({ folders, isSet }, width) {
  const rows = isSet
    ? wrap(`No dforge plan in ${folders[0]} (set in Settings).`, width).map(text => [run(text)])
    : [
        ...wrap(`No dforge plan in ${folders.slice(0, -1).join(', ')} or ${folders[folders.length - 1]}.`, width).map(text => [run(text)]),
        ...wrap('dforge:planning writes one; Settings can name another folder.', width).map(text => [dim(text)]),
      ];
  return card('plan', 'none', rows, width);
}

function panelText(panel) {
  if (panel === null) return 'panel not run';
  if (panel === 'done') return 'panel done';
  return `panel: ${panel.confirmed} confirmed and fixed, ${panel.refuted} refuted`;
}

/** The Plan card (S2, S7). */
export function planCard({ plan, path }, width) {
  const rows = [
    [run(plan.title, { bold: true })],
    [dim(shortPath(path, width))],
    ...(plan.asks > 0 || plan.panel !== null ? [[run(`${plan.asks} asks · ${panelText(plan.panel)}`)]] : []),
    ...plan.problems.map(problem => [run('✗ ', { color: 'red' }), run(problem)]),
  ];
  return card('plan', plan.approved === null ? 'not approved' : `approved ${plan.approved}`, rows, width);
}

/** The Plan card when the shown plan could not be read (S8). */
export function unreadPlanCard({ path, why, readAt }, width) {
  return card('plan', 'could not read', [
    [run('✗ ', { color: 'red' }), run(`${path}: ${why}`)],
    [dim(`Showing the reading from ${readAt}.`)],
  ], width);
}

function phasesText(phases) {
  if (phases === 'verify') return 'Verify';
  const sorted = [...phases].sort((a, b) => a - b);
  const isRun = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (sorted.length === 1) return `phase ${sorted[0]}`;
  return isRun ? `phases ${sorted[0]}-${sorted[sorted.length - 1]}` : `phases ${sorted.join(', ')}`;
}

/** The phases shown: at most 7, the current one with 3 before and 3 after. */
export function phaseWindow(phases, current) {
  const at = typeof current === 'number' ? phases.findIndex(phase => phase.n === current) : -1;
  if (phases.length <= 7 || at < 0) return { shown: phases.slice(0, 7), before: 0, after: Math.max(0, phases.length - 7) };
  const start = Math.max(0, Math.min(at - 3, phases.length - 7));
  return { shown: phases.slice(start, start + 7), before: start, after: phases.length - start - 7 };
}

/** The Phases card (S2, S2u, S5, S7, S9). */
export function phasesCard({ plan }, width) {
  if (plan.phases === null || plan.phases.length === 0) return card('phases', '?', [[dim('The plan has no phases to show.')]], width);
  const sessions = plan.sessions;
  if (!plan.marked) {
    const rows = plan.phases.slice(0, 7).map(phase => [run(`· ${phase.n} ${phase.name}`)]);
    if (plan.phases.length > 7) rows.push([dim(`+${plan.phases.length - 7} more`)]);
    if (sessions.length > 0) rows.push([dim(`Sessions: ${sessions.map(one => `${one.k}: ${phasesText(one.phases)}`).join(' · ')}`)]);
    return card('phases', `${plan.phases.length} · progress not recorded`, rows, width);
  }
  const current = currentPhase(plan.phases);
  const { shown, before, after } = phaseWindow(plan.phases, current);
  const rows = shown.map(phase => {
    if (phase.done) return [run('✓ ', { color: 'green' }), run(`${phase.n} ${phase.name}`)];
    if (phase.n === current) return [run(`▸ ${phase.n} ${phase.name}`, { bold: true })];
    return [dim(`· ${phase.n} ${phase.name}`)];
  });
  if (before > 0 || after > 0) rows.push([dim([before > 0 ? `+${before} before` : '', after > 0 ? `+${after} after` : ''].filter(Boolean).join(' · '))]);
  const session = sessionOf(sessions, current);
  const total = plan.phases.length;
  if (current === 'built') {
    rows.push([dim(`All phases built · next: Verify${session ? ` (session ${session.k})` : ''}`)]);
    return card('phases', `${total} of ${total} · all built`, rows, width);
  }
  if (session !== null) {
    const isVerifyNext = sessions.find(one => one.k === session.k + 1)?.phases === 'verify';
    rows.push([dim(`Session ${session.k} of ${session.of}: ${phasesText(session.phases)}${isVerifyNext ? ', then Verify' : ''}`)]);
  }
  return card('phases', `${plan.phases.filter(phase => phase.done).length} of ${total}`, rows, width);
}

function limitName(kind) {
  if (kind === 'five_hour') return '5h limit';
  if (kind === 'seven_day') return 'weekly';
  return kind.replace(/_limit$/, '').replace(/_/g, ' ');
}

/** Whether the context is past the handoff line: half the window. */
export function isPastLine(context) {
  return typeof context?.tokens === 'number' && context.tokens > context.window / 2;
}

/** The context meter: the fill, the handoff line ┃ at half, the compaction point ◆ when it comes first. */
export function meterRuns({ tokens, window, compactAt }, width) {
  const filled = Math.round((tokens / window) * width);
  const mark = Math.floor(width / 2);
  const compact = typeof compactAt === 'number' && compactAt < window ? Math.min(width - 1, Math.round((compactAt / window) * width)) : -1;
  const cells = [];
  for (let i = 0; i < width; i += 1) {
    if (i === mark) cells.push(run('┃', { color: 'yellow' }));
    else if (i === compact) cells.push(run('◆', { color: 'red' }));
    else if (i < filled) cells.push(run('█', { color: i < mark ? 'cyan' : 'yellow' }));
    else cells.push(dim('·'));
  }
  return cells.reduce((out, cell) => {
    const last = out[out.length - 1];
    if (last && last.color === cell.color && last.dim === cell.dim) last.text += cell.text;
    else out.push({ ...cell });
    return out;
  }, []);
}

/** The Context card (S1, S2, S3, S9). */
export function contextCard({ context, limits, showLimits }, width) {
  if (typeof context?.tokens !== 'number') return card('context', 'no reading yet', [[dim('Shown after the first reply of this session.')]], width);
  const { tokens, window } = context;
  const line = window / 2;
  const isPast = tokens > line;
  const percent = Math.round((tokens / window) * 100);
  const note = isPast ? `${kTokens(tokens - line)} past the line` : `${kTokens(line - tokens)} to the line`;
  const used = `${kTokens(tokens)} of ${windowLabel(window)} · line ${kTokens(line)} (50%)`;
  const rows = [meterRuns(context, width), ...(width >= NARROW ? [[run(`${used} · ${note}`)]] : [[run(used)], [run(note)]])];
  if (showLimits && limits.length > 0) rows.push([dim(limits.map(limit => `${limitName(limit.kind)} ${Math.round(limit.percent)}%`).join(' · '))]);
  const headline = `${percent}% of ${windowLabel(window)}${isPast ? ' · past line' : ''}`;
  return card('context', isPast ? [run(headline, { color: 'yellow', bold: true })] : headline, rows, width, { color: isPast ? 'yellow' : 'cyan' });
}


/** The time of day of a reading, as the header shows it: 12:04:31, or 12:04 when narrow. */
export function clockText(ms, isShort = false) {
  const at = new Date(ms);
  const two = n => String(n).padStart(2, '0');
  const text = `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  return isShort ? text.slice(0, 5) : text;
}
