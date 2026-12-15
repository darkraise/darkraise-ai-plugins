// The cockpit's cards as rows of runs, each cut to the card's width, so what
// the tree holds is what a surface draws. Pure: the mod hands it readings.
import { billingLabel, modelName, remoteRuns } from './account.mjs';
import {
  cellWidth,
  duration,
  kTokens,
  limitForecast,
  limitLabel,
  rampColor,
  runsCut,
  runsWidth,
  stackedRuns,
  track,
  trackRuns,
  windowElapsed,
} from './meter.mjs';
import { PLANS_FOLDER, currentPhase, reportSummary, sessionOf } from './model.mjs';
import { CHANGE_STATES } from './repo.mjs';

export const CARDS = ['plan', 'phases', 'handoff', 'verify', 'log', 'context'];
export const TITLES = { account: 'Account', plans: 'Plans', repo: 'Repo', plan: 'Plan', phases: 'Phases', handoff: 'Handoff', verify: 'Verify', log: 'Log', context: 'Context' };
export const COLORS = { account: 'gray', plans: 'magenta', repo: 'gray', plan: 'yellow', phases: 'magenta', handoff: 'blue', verify: 'green', log: 'gray', context: 'cyan' };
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

/** The header's left text: the plan switcher's place, ✓ when the shown plan's report is finished (UX-3). */
export function switcherText(index, count, isFinished = false) {
  if (count === 0) return 'no plan';
  const place = count === 1 ? 'plan 1 of 1' : `${index + 1} of ${count}`;
  return isFinished ? `${place} ✓` : place;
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

/** The Plan card when the shown plan could not be read (S8): the path gives way, the reason stays whole. */
export function unreadPlanCard({ path, why, readAt }, width) {
  return card('plan', 'could not read', [
    [run('✗ ', { color: 'red' }), run(`${shortPath(path, Math.max(1, width - cellWidth(`✗ : ${why}`)))}: ${why}`)],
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

// A note or report sits next to the plan, whose path the Plan card shows: only its name.
const besidePlan = path => `…/${path.split('/').pop()}`;

// Where the plan says the session hands off, when the context has not asked yet.
function handoffDue(plan, current) {
  if (current === 'built') return { lead: 'Hand off before Verify: past the line.', then: 'Run dforge:handoff, then Verify in a fresh session.' };
  const lead = typeof current === 'number' ? `Hand off at the end of phase ${current}: past the line.` : 'Hand off at the end of this phase: past the line.';
  return { lead, then: 'Commit the phase, then run dforge:handoff.' };
}

function handoffPlanned(plan, current) {
  const session = sessionOf(plan.sessions, current);
  if (current === 'built') return [run(`Next: run dforge:verifying${session ? ` (session ${session.k})` : ''}.`)];
  if (typeof current === 'number' && session !== null && Array.isArray(session.phases)) {
    return [dim(`Hand off after phase ${Math.max(...session.phases)} (the session break).`)];
  }
  return [dim('Hand off at a phase end once past the line.')];
}

/** The Handoff card (S2, S3, S4, S5): the due line past the handoff line, then the note or the plan's break. */
export function handoffCard({ plan, note, notePath, context }, width) {
  const current = currentPhase(plan.phases);
  const isDue = isPastLine(context);
  const rows = [];
  if (isDue) {
    const { lead, then } = handoffDue(plan, current);
    rows.push([run(lead, { color: 'yellow', bold: true })], [run(then)]);
  }
  let head = 'no note';
  if (note !== null) {
    head = ['note' + (note.n === null ? '' : ` ${note.n}`), note.date].filter(Boolean).join(' · ');
    rows.push([dim(besidePlan(notePath))]);
    if (note.next !== null) rows.push([run(`Next: ${note.next}`)]);
    const gaps = note.gaps > 0 ? run(`✗ ${note.gaps} ${note.gaps === 1 ? 'gap' : 'gaps'}`, { color: 'red' }) : run('0 gaps');
    rows.push([run(`${note.done} done and checked · ${note.notVerified} not verified · `), gaps]);
  } else if (!isDue) {
    rows.push(handoffPlanned(plan, current));
  }
  return card('handoff', isDue ? [run(`due · ${head}`, { color: 'yellow', bold: true })] : head, rows, width);
}

/** Version 1's Verify card (S2, S5, S6), until register.tsx moves to verifyCard. */
export function verifyCardV1({ report, reportPath }, width) {
  if (report === null) return card('verify', 'not run', [[dim('No report next to the plan yet.')]], width);
  if ('error' in report) return card('verify', 'could not read', [[run('✗ ', { color: 'red' }), run(`${besidePlan(reportPath)}: ${report.error}`)]], width);
  const summary = reportSummary(report);
  const items = result => report.rows.filter(row => row.result === result).map(row => `${row.n} ${row.asked}`).join(', ');
  const rows = [[dim(besidePlan(reportPath))], [run('✓ ', { color: 'green' }), run(`${summary.done} done and checked`)]];
  if (summary.notVerified > 0) rows.push([run('? ', { color: 'yellow' }), run(`${summary.notVerified} not verified: ${items('not verified')}`)]);
  if (summary.gap > 0) rows.push([run('✗ ', { color: 'red' }), run(`${summary.gap} ${summary.gap === 1 ? 'gap' : 'gaps'}: ${items('gap')}`)]);
  if (summary.gatesTotal > 0) {
    const gates = `Gates ${summary.gatesPass} of ${summary.gatesTotal} pass`;
    rows.push(summary.gatesPass < summary.gatesTotal ? [run('✗ ', { color: 'red' }), run(gates)] : [run(gates)]);
  }
  return card('verify', `${summary.done} of ${summary.total} checked`, rows, width);
}

/** One Log entry on at most two rows: the second indented, and cut when the entry runs on. */
function logRows(entry, width) {
  const [first = ''] = wrap(entry, width);
  const rest = entry.split(/\s+/).filter(Boolean).slice(first.split(' ').length).join(' ');
  return rest === '' ? [[run(first)]] : [[run(first)], [run(`  ${rest}`)]];
}

/** The Log card (S2, S7): the last three decisions, as written. */
export function logCard({ plan }, width) {
  if (plan.log === null) return card('log', '?', [[dim('No ## Log heading.')]], width);
  const count = plan.log.length;
  if (count === 0) return card('log', 'empty', [[dim('No decisions logged yet.')]], width);
  const head = count > 3 ? `${count} entries · last 3` : `${count} ${count === 1 ? 'entry' : 'entries'}`;
  return card('log', head, plan.log.slice(-3).flatMap(entry => logRows(entry, width)), width);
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

/** Version 1's Context card (S1, S2, S3, S9), until register.tsx moves to contextCard. */
export function contextCardV1({ context, limits, showLimits }, width) {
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

// ---- Version 2 (cockpit 2): Account, Context, Plans, Verify and Repo ----

const RED = { color: 'red' };
const GREEN = { color: 'green' };
const YELLOW = { color: 'yellow' };
const LOUD = { color: 'yellow', bold: true };

/**
 * Text from files, git and the account with escape sequences, control
 * characters and bidi controls taken out, so none reaches the terminal (D9).
 */
export function withoutControls(value) {
  if (typeof value === 'string') {
    return value
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, '')
      .replace(/[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g, '');
  }
  if (Array.isArray(value)) return value.map(withoutControls);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withoutControls(inner)]));
  return value;
}

const clean = one => ({ ...one, text: withoutControls(one.text) });

// A version 2 card: every run cleaned, every row cut to the width.
const card2 = (key, headline, rows, width, color = COLORS[key]) => ({
  key,
  title: TITLES[key],
  color,
  headline: (Array.isArray(headline) ? headline : [dim(headline)]).map(clean).filter(one => one.text !== ''),
  rows: rows.map(row => runsCut(row.map(clean).filter(one => one.text !== ''), width)),
});

const SEPARATOR = ' · ';
const joined = parts => parts.flatMap((part, i) => (i === 0 ? part : [dim(SEPARATOR), ...part]));

/** A row split into rows at its " · " runs, as many parts on a row as fit `width`. */
export function wrapRuns(runs, width) {
  const parts = [[]];
  const separators = [];
  for (const one of runs) {
    if (one.text === SEPARATOR) {
      separators.push(one);
      parts.push([]);
    } else parts[parts.length - 1].push(one);
  }
  const rows = [];
  let row = [];
  parts.forEach((part, i) => {
    if (row.length === 0) {
      row = [...part];
      return;
    }
    const trial = [...row, separators[i - 1], ...part];
    if (runsWidth(trial) > width) {
      rows.push(row);
      row = [...part];
    } else row = trial;
  });
  rows.push(row);
  return rows;
}

const cutText = (text, width) => runsCut([{ text }], width).map(one => one.text).join('');

// ---- Account ----

const WINDOWED = ['five_hour', 'seven_day'];

// One rate limit as dflow draws it: label, ▰▱ track in the ramp colour with ┊
// at the window's elapsed share, percent; then the reset and the forecast.
function limitRows(limit, now, width) {
  const color = rampColor(limit.percent);
  const label = limitLabel(limit.kind);
  const labelWidth = Math.max(4, cellWidth(label) + 1);
  const elapsed = windowElapsed(limit.kind, limit.resetsAt, now);
  const marks = elapsed === null ? [] : [{ at: elapsed, glyph: '┊', name: 'elapsed' }];
  const meter = [
    run(label.padEnd(labelWidth)),
    ...trackRuns(track(limit.percent / 100, width - labelWidth - 6, marks), color, { elapsed: 'gray' }),
    run(`${Math.round(limit.percent)}%`.padStart(6), { color }),
  ];
  if (!WINDOWED.includes(limit.kind) || typeof limit.resetsAt !== 'number') return [meter];
  const reset = [dim(`    resets in ${duration(limit.resetsAt - now) || 'under a minute'}`)];
  const forecast = limitForecast(limit.kind, limit.percent, limit.resetsAt, now);
  if (forecast === 'pace') reset.push(run(' · on pace', GREEN));
  else if (typeof forecast === 'number') reset.push(run(` · out in ${duration(forecast)}`, { color: '#ff8700' }));
  return [meter, reset];
}

/**
 * The Account card (C1, C2, C7): the email, the model and effort, Remote
 * Control, the config folder and the usage limits. Framed in the account's
 * colour, gray without a claude.ai login.
 */
export function accountCard({ account, engine, remote, limits, hasReply, now, showLimits }, width) {
  const color = account.email ? account.color : 'gray';
  const rows = [];
  if (account.email) rows.push([run('● ', { color }), run(account.email, { bold: true })]);
  rows.push(
    engine?.model
      ? [run('  '), run(modelName(engine.model)), ...(engine.effort ? [dim(SEPARATOR), run(`${engine.effort} effort`)] : [])]
      : [dim('  model after the first request')],
  );
  rows.push([run('  Remote '), ...remoteRuns(remote?.clients ?? [], remote?.setting ?? null)]);
  rows.push([dim(`  config ${account.key}`)]);
  if (showLimits && account.isRead) {
    if (!hasReply) rows.push([dim('  limits after the first reply')]);
    else if (limits.length === 0) rows.push([dim('  no usage limits on this account')]);
    else {
      const ordered = [...WINDOWED.flatMap(kind => limits.filter(one => one.kind === kind)), ...limits.filter(one => !WINDOWED.includes(one.kind))];
      for (const limit of ordered) rows.push(...limitRows(limit, now, width));
    }
  }
  const headline = account.plan ?? billingLabel(account.billing) ?? (account.isRead && !account.hasLogin ? 'no claude.ai login' : '');
  return card2('account', headline, rows, width, color);
}

// ---- Context ----

/** The context meter: the fill, the budget ┃, the compaction point ◆ when it comes first. */
export function budgetMeterRuns({ tokens, window, compactAt }, effective, width) {
  const filled = Math.round((tokens / window) * width);
  const mark = Math.floor((effective * width) / 100);
  const compact = typeof compactAt === 'number' && compactAt < window ? Math.min(width - 1, Math.round((compactAt / window) * width)) : -1;
  const cells = [];
  for (let i = 0; i < width; i += 1) {
    if (i === mark) cells.push(run('┃', YELLOW));
    else if (i === compact) cells.push(run('◆', RED));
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

/** What the session should do past the budget with this plan in hand; null when nothing is due. */
export function dueLines(plan, report) {
  if (plan.approved === null || report !== null || !plan.phases || plan.phases.length === 0) return null;
  const current = currentPhase(plan.phases);
  if (current === 'built') return ['Hand off before Verify.', 'Run dforge:handoff; verify fresh.'];
  return [typeof current === 'number' ? `Hand off after phase ${current}.` : 'Hand off at the end of this phase.', 'Commit, then run dforge:handoff.'];
}

/**
 * The Context card (C1, C2, C3*): the meter with the budget, the words, and
 * past the budget the due lines. `budget` is the setting, `effective` the
 * budget in force; `due` comes from dueLines for a plan in flight.
 */
export function contextCard({ context, budget, effective, due }, width) {
  if (typeof context?.tokens !== 'number') return card2('context', 'no reading yet', [[dim('Shown after the first reply.')]], width);
  const { tokens, window } = context;
  const line = (effective * window) / 100;
  const isPast = tokens > line;
  const rows = [];
  if (isPast && due) rows.push([run('▲ ', LOUD), run(due[0], LOUD)], [run('  '), run(due[1])]);
  rows.push(budgetMeterRuns(context, effective, width));
  const used = `${kTokens(tokens)} / ${windowLabel(window)} · budget ${kTokens(line)}`;
  const note = isPast ? `${kTokens(tokens - line)} over` : `${kTokens(line - tokens)} left`;
  rows.push(...(cellWidth(`${used} · ${note}`) <= width ? [[run(`${used} · ${note}`)]] : [[run(used)], [run(note)]]));
  if (budget !== effective) rows.push([dim(`${budget}% held at ${effective}%: compaction first`)]);
  const headline = `${Math.round((tokens / window) * 100)}% of ${windowLabel(window)}${isPast ? ' · past budget' : ''}`;
  return card2('context', isPast ? [run(headline, LOUD)] : headline, rows, width, isPast ? 'yellow' : 'cyan');
}

// ---- Plans ----

/** The phase bar: █ done, ▓ current, ░ to do; proportional when the phases outnumber the cells. */
export function phaseBar(phases, current, width) {
  const n = phases.length;
  if (2 * n - 1 > width) {
    if (current === 'built') return [run('█'.repeat(width), GREEN)];
    const done = phases.filter(phase => phase.done).length;
    const on = Math.min(width - 1, Math.round((done / n) * width));
    return [run('█'.repeat(on), GREEN), run('▓', YELLOW), dim('░'.repeat(width - on - 1))].filter(one => one.text !== '');
  }
  const segment = Math.floor((width - (n - 1)) / n);
  return phases.flatMap((phase, i) => {
    const cell = phase.done ? run('█'.repeat(segment), GREEN) : phase.n === current ? run('▓'.repeat(segment), YELLOW) : dim('░'.repeat(segment));
    return i === 0 ? [cell] : [run(' '), cell];
  });
}

function sessionLine(plan, current) {
  const sessions = plan.sessions;
  if (!plan.marked) return sessions.length > 0 ? `Sessions: ${sessions.map(one => `${one.k}: ${phasesText(one.phases)}`).join(' · ')}` : null;
  const session = sessionOf(sessions, current);
  if (current === 'built') return `All phases built · next: Verify${session ? ` (session ${session.k})` : ''}`;
  if (session === null) return null;
  const isVerifyNext = sessions.find(one => one.k === session.k + 1)?.phases === 'verify';
  return `Session ${session.k} of ${session.of}: ${phasesText(session.phases)}${isVerifyNext ? ', then Verify' : ''}`;
}

// The plan's own rows: its title, path and asks, a rule, then its phases.
function planRows(plan, path, width) {
  const rule = [dim('─'.repeat(width))];
  const rows = [[run(plan.title, { bold: true })], [dim(shortPath(path, width))]];
  if (plan.asks > 0 || plan.panel !== null) rows.push([run(`${plan.asks} asks · ${panelText(plan.panel)}`)]);
  rows.push(...plan.problems.map(problem => [run('✗ ', RED), run(problem)]), rule);
  if (plan.phases === null || plan.phases.length === 0) return [...rows, [dim('The plan has no phases to show.')]];
  const current = currentPhase(plan.phases);
  if (plan.marked) {
    rows.push(phaseBar(plan.phases, current, width));
    const { shown, before, after } = phaseWindow(plan.phases, current);
    for (const phase of shown) {
      if (phase.done) rows.push([run('✓ ', GREEN), run(`${phase.n} ${phase.name}`)]);
      else if (phase.n === current) rows.push([run(`▸ ${phase.n} ${phase.name}`, { bold: true })]);
      else rows.push([dim(`· ${phase.n} ${phase.name}`)]);
    }
    if (before > 0 || after > 0) rows.push([dim([before > 0 ? `+${before} before` : '', after > 0 ? `+${after} after` : ''].filter(Boolean).join(' · '))]);
  } else {
    rows.push([dim(`${plan.phases.length} phases · progress not recorded`)]);
    rows.push(...plan.phases.slice(0, 7).map(phase => [run(`· ${phase.n} ${phase.name}`)]));
    if (plan.phases.length > 7) rows.push([dim(`+${plan.phases.length - 7} more`)]);
  }
  const session = sessionLine(plan, current);
  if (session !== null) rows.push([dim(session)]);
  return rows;
}

function plansHeadline(plan, width) {
  const approved = plan.approved === null ? 'not approved' : width >= NARROW ? `approved ${plan.approved}` : 'approved';
  if (plan.phases === null || plan.phases.length === 0) return approved;
  const total = plan.phases.length;
  if (!plan.marked) return `${total} phases · ${approved}`;
  const done = plan.phases.filter(phase => phase.done).length;
  if (done === total) return `all ${total} built · ${approved}`;
  return width >= NARROW ? `${done} of ${total} phases · ${approved}` : `${done} of ${total} · ${approved}`;
}

// The handoff note under its rule: its title, its next step and its counts.
function noteRows(note, width) {
  const title = ['handoff note' + (note.n === null ? '' : ` ${note.n}`), note.date].filter(Boolean).join(' · ');
  const rows = [[dim('─'.repeat(width))], [run(title, { color: 'blue', bold: true })]];
  if (note.next !== null) rows.push([run(`Next: ${note.next}`)]);
  const counts = [[run(`✓ ${note.done} done`, GREEN)]];
  if (note.notVerified > 0) counts.push([run(`? ${note.notVerified} not verified`, YELLOW)]);
  if (note.gaps > 0) counts.push([run(`✗ ${note.gaps} ${note.gaps === 1 ? 'gap' : 'gaps'}`, RED)]);
  return [...rows, ...wrapRuns(joined(counts), width)];
}

/**
 * The Plans card (C2–C6, C10): the plan, a rule, its phase bar and phases,
 * then a rule and its handoff note. When the shown plan cannot be read,
 * `error` leads `last`, the reading kept.
 */
export function plansCard({ plan, path, note, error, last }, width) {
  const shown = error ? last : plan;
  const rows = [];
  if (error) {
    const room = Math.max(1, width - cellWidth(`✗ : ${error}`));
    rows.push([run('✗ ', RED), run(`${cutText(besidePlan(path), room)}: ${error}`)]);
    if (shown) rows.push([dim('The last reading:')]);
  }
  if (shown) rows.push(...planRows(shown, path, width));
  if (note) rows.push(...noteRows(note, width));
  const headline = error ? [run('stale', LOUD), run(' · could not read', RED)] : plansHeadline(shown, width);
  return card2('plans', headline, rows, width);
}

/** The Plans card with no plan in the folder (C1), naming plans left in docs/plans (C11). */
export function noPlansCard({ oldPlans }, width) {
  const rows = [[run(`No dforge plan in ${PLANS_FOLDER}.`)]];
  if (oldPlans > 0) {
    const what = oldPlans === 1 ? '1 plan in docs/plans is' : `${oldPlans} plans in docs/plans are`;
    rows.push(...wrap(`▲ ${what} not read: dforge reads ${PLANS_FOLDER} only.`, width).map(text => [run(text, YELLOW)]));
  } else rows.push(...wrap('dforge:planning writes one there.', width).map(text => [dim(text)]));
  return card2('plans', 'none', rows, width);
}

// ---- Verify ----

/** The Verify card (C2, C4): the bar of results with its legend, and a dot per gate. */
export function verifyCard({ report, reportPath }, width) {
  if (report === null) return card2('verify', 'not run', [[dim('No report next to the plan yet.')]], width);
  if ('error' in report) return card2('verify', 'could not read', [[run('✗ ', RED), run(`${besidePlan(reportPath)}: ${report.error}`)]], width);
  const summary = reportSummary(report);
  const items = result => report.rows.filter(row => row.result === result).map(row => `${row.n} ${row.asked}`).join(', ');
  const rows = [[dim(besidePlan(reportPath))]];
  if (summary.total > 0) {
    const [done, open, gap] = stackedRuns([summary.done, summary.notVerified, summary.gap], width);
    rows.push([run('█'.repeat(done), GREEN), run('▒'.repeat(open), YELLOW), run('×'.repeat(gap), RED)]);
  }
  rows.push([run('█ ', GREEN), run(`${summary.done} done and checked`)]);
  if (summary.notVerified > 0) rows.push([run('▒ ', YELLOW), run(`${summary.notVerified} not verified: ${items('not verified')}`)]);
  if (summary.gap > 0) rows.push([run('× ', RED), run(`${summary.gap} ${summary.gap === 1 ? 'gap' : 'gaps'}: ${items('gap')}`)]);
  if (summary.gatesTotal > 0) {
    const fails = summary.gatesTotal - summary.gatesPass;
    rows.push([
      run('Gates '),
      run(Array(summary.gatesPass).fill('●').join(' '), GREEN),
      run(`${summary.gatesPass > 0 && fails > 0 ? ' ' : ''}${Array(fails).fill('✗').join(' ')}`, RED),
      run(` ${summary.gatesPass} of ${summary.gatesTotal} pass`),
    ]);
  }
  return card2('verify', `${summary.done} of ${summary.total} checked`, rows, width);
}

// ---- Repo ----

const CHANGE_RUNS = {
  conflict: n => run(`✗ ${n} ${n === 1 ? 'conflict' : 'conflicts'}`, RED),
  modified: n => run(`● ${n} modified`, YELLOW),
  added: n => run(`+${n} added`, GREEN),
  deleted: n => run(`−${n} deleted`, RED),
  untracked: n => dim(`? ${n} untracked`),
};

/**
 * The Repo card (C8): the name, the branch and what is unpublished, the
 * changes by state. `state` is repoFrom's; `failed` keeps the reading, stale.
 */
export function repoCard({ repo, failed, state }, width) {
  if (state === 'none' || repo === null) return card2('repo', 'none', [[dim('Not a git repository.')]], width);
  const name = [run(repo.name, { bold: true })];
  if (state === 'untrusted') return card2('repo', 'not read', [name, ...wrap('Status is read only in a trusted workspace.', width).map(text => [dim(text)])], width);
  if (state === 'reading') return card2('repo', 'reading', [name], width);
  const where = repo.branch !== null ? [dim('branch '), run(repo.branch)] : repo.revision ? [dim('detached '), run(`@${repo.revision.slice(0, 7)}`)] : [dim('detached')];
  const unpublished = repo.unpublished > 0 ? [[run(`↑${repo.unpublished} unpublished`, GREEN)]] : repo.branch !== null ? [[dim('nothing unpublished')]] : [];
  const changes = CHANGE_STATES.filter(key => repo.counts[key] > 0).map(key => [CHANGE_RUNS[key](repo.counts[key])]);
  const rows = [name];
  if (runsWidth(where) > width) rows.push(where, ...(unpublished.length + changes.length > 0 ? wrapRuns(joined([...unpublished, ...changes]), width) : []));
  else {
    rows.push(...wrapRuns(joined([where, ...unpublished]), width));
    if (changes.length > 0) rows.push(...wrapRuns(joined(changes), width));
  }
  if (changes.length === 0) rows.push([run('✓ no changes', GREEN)]);
  if (failed) rows.push([run('✗ ', RED), dim('last read failed; reading kept')]);
  const look = repo.counts.conflict > 0 ? run('✗ conflict', RED) : changes.length > 0 ? run('● dirty', YELLOW) : run('✓ clean', GREEN);
  return card2('repo', failed ? [run('stale', LOUD), { ...look, text: ` · ${look.text}` }] : [look], rows, width);
}
