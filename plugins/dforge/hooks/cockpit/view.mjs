// The cockpit's cards as rows of runs, each cut to the card's width, so what
// the tree holds is what a surface draws. Pure: the mod hands it readings.
import { billingLabel, deviceName, modelName } from './account.mjs';
import { cellWidth, duration, kTokens, limitForecast, limitLabel, runsCut, runsWidth, track, windowElapsed } from './meter.mjs';
import { PLANS_FOLDER, currentPhase, reportSummary, sessionOf } from './model.mjs';
import { CHANGE_STATES } from './repo.mjs';

export const TITLES = { account: 'Account', context: 'Context', plans: 'Plans', repo: 'Repo' };
export const COLORS = { account: 'gray', context: 'cyan', plans: 'magenta', repo: 'blue' };
/** Each card's icon; Context's fills as the context does. Every glyph of the pane is in Cascadia Mono, one cell wide. */
export const ICONS = { account: '◉', context: '○◔◑◕●', plans: '◆', repo: '⬢' };
/** Narrower than this, the headlines shorten and the settings rows split. */
export const NARROW = 48;

const run = (text, look = {}) => ({ text, ...look });
const dim = text => run(text, { dim: true });
const tone = color => ({ color });
const loud = color => ({ color, bold: true });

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

/** The header's left text: the plan switcher's place, ✓ when the shown plan's report is finished (UX-3). */
export function switcherText(index, count, isFinished = false) {
  if (count === 0) return 'no plan';
  const place = count === 1 ? 'plan 1 of 1' : `${index + 1} of ${count}`;
  return isFinished ? `${place} ✓` : place;
}

function panelPart(panel) {
  if (panel === null) return [dim('◇ panel not run')];
  if (panel === 'done') return [run('◇ ', tone('magenta')), run('panel '), run('done', tone('green'))];
  return [run('◇ ', tone('magenta')), run('panel '), run(`${panel.confirmed} fixed`, tone('green')), dim(' · '), run(`${panel.refuted} refuted`, tone('gray'))];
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

// A note or report sits next to the plan, whose path the Plans card shows: only its name.
const besidePlan = path => `…/${path.split('/').pop()}`;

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

// A card: every run cleaned, every row cut to the width.
const card = (key, headline, rows, width, color = COLORS[key], icon = ICONS[key]) => ({
  key,
  title: TITLES[key],
  icon,
  color,
  headline: (Array.isArray(headline) ? headline : [dim(headline)]).map(clean).filter(one => one.text !== ''),
  rows: rows.map(row => runsCut(row.map(clean).filter(one => one.text !== ''), width)),
});

/** Parts laid on rows, as many on a row as fit `width`, two spaces between. */
export function wrapParts(parts, width) {
  const rows = [];
  let row = [];
  for (const part of parts) {
    if (row.length > 0 && runsWidth(row) + 2 + runsWidth(part) > width) {
      rows.push(row);
      row = [...part];
    } else row = row.length === 0 ? [...part] : [...row, run('  '), ...part];
  }
  rows.push(row);
  return rows;
}

const SEPARATOR = ' · ';

// The headline of a card that could not be refreshed (D6): "stale", then as
// many of its parts as fit beside the title.
function staleHead(key, headline, width, look = { dim: true }) {
  const room = width - cellWidth(`▾  ${ICONS.plans} ${TITLES[key]}  `);
  const parts = ['stale', ...headline.split(SEPARATOR).filter(Boolean)];
  while (parts.length > 1 && cellWidth(parts.join(SEPARATOR)) > room) parts.pop();
  const rest = parts.slice(1).join(SEPARATOR);
  return [run('stale', loud('yellow')), ...(rest === '' ? [] : [dim(SEPARATOR), run(rest, look)])];
}

const cutText = (text, width) => runsCut([{ text }], width).map(one => one.text).join('');

const STEPS = 8;

/**
 * The cockpit's one progress bar: a label (none when empty), a ▰▱ track with
 * its marks, the percent. Each filled cell takes the colour of its place on
 * `ramp`, `heat` (green to red) or `flow` (blue to green), in nine steps;
 * `full` is the share where the ramp ends. A pane too narrow for a track keeps
 * the label and the percent.
 */
export function meterRow(label, share, ramp, width, marks = [], full = 1) {
  const labelWidth = label === '' ? 0 : Math.max(4, cellWidth(label) + 1);
  const room = width - labelWidth - 6;
  const step = at => `${ramp}-${Math.round(Math.min(1, at) * STEPS)}`;
  const cells = [];
  const add = (text, look) => {
    const last = cells[cells.length - 1];
    if (last && last.color === look.color && last.dim === look.dim && last.bold === look.bold) last.text += text;
    else cells.push(run(text, look));
  };
  let at = 0;
  for (const part of room > 0 ? track(share, room, marks) : []) {
    for (const cell of part.text) {
      if (part.kind === 'fill') add(cell, tone(step((at + 0.5) / room / full)));
      else if (part.kind === 'empty') add(cell, { dim: true });
      else add(cell, loud(part.mark));
      at += 1;
    }
  }
  return [
    ...(label === '' ? [] : [run(label.padEnd(labelWidth), loud('gray'))]),
    ...cells,
    run(`${Math.round(share * 100)}%`.padStart(6), loud(step(share / full))),
  ];
}

// ---- Account ----

const WINDOWED = ['five_hour', 'seven_day'];

// One rate limit: its bar, warming to 100%, with ┊ at the window's elapsed
// share; then the time to its reset and the forecast.
function limitRows(limit, now, width) {
  const elapsed = windowElapsed(limit.kind, limit.resetsAt, now);
  const meter = meterRow(limitLabel(limit.kind), limit.percent / 100, 'heat', width, elapsed === null ? [] : [{ at: elapsed, glyph: '┊', name: 'gray' }]);
  if (!WINDOWED.includes(limit.kind) || typeof limit.resetsAt !== 'number') return [meter];
  const reset = [dim(`    ◷ ${duration(limit.resetsAt - now) || 'under a minute'}`)];
  const forecast = limitForecast(limit.kind, limit.percent, limit.resetsAt, now);
  if (forecast === 'pace') reset.push(run('  on pace', tone('green')));
  else if (typeof forecast === 'number') reset.push(run(`  out in ${duration(forecast)}`, tone('orange')));
  return [meter, reset];
}

// Remote Control as the cockpit can see it: the devices attached, or the startup setting.
function remotePart(clients, setting) {
  if (clients.length > 0) {
    const names = [...new Set(clients.map(one => deviceName(one.surface)))];
    const what = clients.length === 1 ? names[0] : names.length === 1 ? `${clients.length} ${names[0]}s` : `${clients.length} devices`;
    return [run('◉ ', loud('green')), run('remote connected', tone('green')), run(` ${what}`)];
  }
  if (setting === 'true') return [run('◎ ', tone('green')), run('remote on', tone('green')), dim(' no device yet')];
  return [dim('◎ remote not connected')];
}

/**
 * The Account card (C1, C2, C7): the email, the model and effort, Remote
 * Control, the config folder and the usage limits. Framed in the account's
 * colour, gray without a claude.ai login. `account.isStale` says the last
 * reread failed.
 */
export function accountCard({ account, engine, remote, limits, hasReply, now, showLimits }, width) {
  const color = account.email ? account.color : 'gray';
  const rows = [];
  if (account.email) rows.push([run('◉ ', tone(color)), run(account.email, { bold: true })]);
  if (engine?.model) {
    const model = [run('λ ', tone('cyan')), run(modelName(engine.model), loud('cyan'))];
    rows.push(...wrapParts(engine.effort ? [model, [run('▲ ', tone('yellow')), run(`${engine.effort} effort`, tone('yellow'))]] : [model], width));
  } else rows.push([dim('λ model after the first request')]);
  rows.push(...wrapParts([remotePart(remote?.clients ?? [], remote?.setting ?? null), [run('⌂ ', tone('blue')), run(account.key, tone('blue'))]], width));
  if (showLimits && account.isRead) {
    if (!hasReply) rows.push([dim('◷ limits after the first reply')]);
    else if (limits.length === 0) rows.push([dim('◷ no usage limits on this account')]);
    else {
      const ordered = [...WINDOWED.flatMap(kind => limits.filter(one => one.kind === kind)), ...limits.filter(one => !WINDOWED.includes(one.kind))];
      for (const limit of ordered) rows.push(...limitRows(limit, now, width));
    }
  }
  const plan = account.plan ?? billingLabel(account.billing);
  const text = plan ?? (account.isRead && !account.hasLogin ? 'no claude.ai login' : '');
  const look = plan === null ? { dim: true } : loud(color);
  return card('account', account.isStale ? staleHead('account', text, width, look) : [run(text, look)], rows, width, color);
}

// ---- Context ----

/**
 * The context bar over the whole window, its ramp ending at the handoff
 * budget: ┃ at the budget, ◆ at the auto-compaction point when that is on, in
 * the next cell when they share one.
 */
function contextMeter({ tokens, window, compactAt }, effective, width) {
  const line = effective / 100;
  // meterRow's track: the width less its percent.
  const cells = width - 6;
  const marks = [{ at: line, glyph: '┃', name: 'yellow' }];
  if (typeof compactAt === 'number' && compactAt < window) {
    const at = compactAt / window;
    const isShared = at > line && Math.floor(at * cells) === Math.floor(line * cells);
    marks.unshift({ at: isShared ? Math.min(1, (Math.floor(line * cells) + 1.5) / cells) : at, glyph: '◆', name: 'red' });
  }
  return meterRow('', tokens / window, 'heat', width, marks, line);
}

const tokenCount = n => (n < 1000 ? String(n) : kTokens(n));

/** The session's tokens in, the share of them the prompt cache served, and out, as parts of a row; none before a request was counted. */
export function tokenParts(tokens) {
  if (!tokens || tokens.input + tokens.output === 0) return [];
  const parts = [[run('↓ ', tone('blue')), run(`${tokenCount(tokens.input)} in`)]];
  if (tokens.input > 0) parts.push([run('◈ ', tone('green')), run(`${Math.floor((tokens.cached / tokens.input) * 100)}% cached`, tone('green'))]);
  return [...parts, [run('↑ ', tone('magenta')), run(`${tokenCount(tokens.output)} out`)]];
}

/** What the session should do past the budget with this plan in hand; null when nothing is due. */
export function dueLines(plan, report) {
  if (plan.approved === null || report !== null) return null;
  const current = currentPhase(plan.phases);
  if (current === 'built') return ['Hand off before Verify.', 'Run dforge:handoff; verify fresh.'];
  return [typeof current === 'number' ? `Hand off after phase ${current}.` : 'Hand off at the end of this phase.', 'Commit, then run dforge:handoff.'];
}

/**
 * The Context card (C1, C2, C3*): past the budget the due lines, then the bar
 * with the handoff and auto-compaction marks, the words, and the tokens in and
 * out. `budget` is the setting, `effective` the budget in force; `due` comes
 * from dueLines for a plan in flight; `spent` is the session's token counts.
 */
export function contextCard({ context, budget, effective, due, spent = null }, width) {
  const counted = tokenParts(spent);
  const inOut = counted.length === 0 ? [] : wrapParts(counted, width);
  if (typeof context?.tokens !== 'number') return card('context', 'no reading yet', [[dim('Shown after the first reply.')], ...inOut], width, 'cyan', '○');
  const { tokens, window, compactAt } = context;
  const share = tokens / window;
  const line = (effective * window) / 100;
  const isPast = tokens > line;
  const rows = [];
  if (isPast && due) rows.push([run('▲ ', loud('yellow')), run(due[0], loud('yellow'))], [run('  '), run(due[1])]);
  rows.push(contextMeter(context, effective, width));
  const words = [
    [run(kTokens(tokens), { bold: true }), dim(` / ${windowLabel(window)}`)],
    [run('┃ ', loud('yellow')), run(`handoff ${kTokens(line)}`)],
    [isPast ? run(`${kTokens(tokens - line)} over`, tone('red')) : run(`${kTokens(line - tokens)} left`, tone('green'))],
  ];
  if (typeof compactAt === 'number') words.push([run('◆ ', loud('red')), run(`auto-compact ${kTokens(compactAt)}`)]);
  rows.push(...wrapParts(words, width));
  if (budget !== effective) rows.push([dim(`${budget}% held at ${effective}%: compaction first`)]);
  else if (typeof compactAt === 'number' && compactAt <= line) rows.push([dim(`compaction first, at ${Math.round((compactAt / window) * 100)}%`)]);
  rows.push(...inOut);
  const color = isPast ? 'yellow' : 'cyan';
  const percent = `${Math.round(share * 100)}%`;
  const headline = `${isPast && width < NARROW - 4 ? percent : `${percent} of ${windowLabel(window)}`}${isPast ? ' · past budget' : ''}`;
  const icon = ICONS.context[Math.min(4, Math.round(share * 4))];
  return card('context', context.isStale ? staleHead('context', headline, width, loud(color)) : [run(headline, loud(color))], rows, width, color, icon);
}

// ---- Plans ----

// A count done of a total, as the one bar.
const progressRow = (done, total, width) => meterRow(`${done}/${total}`, done / total, 'flow', width);
const rule = (color, width) => [run('─'.repeat(width), tone(`${color}-rule`))];

function sessionRow(plan, current, isReported) {
  const { sessions } = plan;
  const row = (lead, rest) => [run('◷ ', tone('blue')), run(lead, tone('blue')), dim(rest)];
  if (!plan.marked) return sessions.length > 0 ? row('Sessions', `: ${sessions.map(one => `${one.k}: ${phasesText(one.phases)}`).join(' · ')}`) : null;
  const session = sessionOf(sessions, current);
  if (current === 'built') {
    return [run('✓ ', loud('green')), run('All phases built', tone('green')), ...(isReported ? [] : [dim(` · next: Verify${session ? ` (session ${session.k})` : ''}`)])];
  }
  if (session === null) return null;
  const isVerifyNext = sessions.find(one => one.k === session.k + 1)?.phases === 'verify';
  return row(`Session ${session.k} of ${session.of}`, `: ${phasesText(session.phases)}${isVerifyNext ? ', then Verify' : ''}`);
}

// The plan's own rows: its title, path and asks, a rule, then its phases.
function planRows(plan, path, isReported, width) {
  const rows = [[run(plan.title, { bold: true })], [dim(shortPath(path, width))]];
  if (plan.asks > 0 || plan.panel !== null) rows.push(...wrapParts([[run('≡ ', tone('blue')), run(`${plan.asks} asks`)], panelPart(plan.panel)], width));
  rows.push(...plan.problems.map(problem => [run('× ', loud('red')), run(problem)]), rule('magenta', width));
  if (plan.phases === null || plan.phases.length === 0) return [...rows, [dim('The plan has no phases to show.')]];
  const current = currentPhase(plan.phases);
  if (plan.marked) {
    rows.push(progressRow(plan.phases.filter(phase => phase.done).length, plan.phases.length, width));
    const { shown, before, after } = phaseWindow(plan.phases, current);
    for (const phase of shown) {
      if (phase.done) rows.push([run('✓ ', loud('green')), run(`${phase.n} `, tone('green')), run(phase.name)]);
      else if (phase.n === current) rows.push([run(`▸ ${phase.n} ${phase.name}`, loud('yellow'))]);
      else rows.push([dim(`○ ${phase.n} ${phase.name}`)]);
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

// The card's headline: what matters first, in its colour, then the approval.
function plansHeadline(plan, report, width) {
  if (report && 'error' in report) return [run('report unreadable', loud('red'))];
  if (report) {
    const summary = reportSummary(report);
    return [run(`${summary.done} of ${summary.total} checked`, loud(summary.finished ? 'green' : 'yellow'))];
  }
  const isWide = width >= NARROW - 4;
  const approved = plan.approved === null ? run('not approved', loud('yellow')) : dim(isWide ? `approved ${plan.approved}` : 'approved');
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

// The handoff note under its rule: its title, its next step and its counts.
function noteRows(note, width) {
  const title = ['handoff note' + (note.n === null ? '' : ` ${note.n}`), note.date].filter(Boolean).join(' · ');
  const rows = [rule('blue', width), [run(`→ ${title}`, loud('blue'))]];
  if (note.next !== null) rows.push([run('❯ ', loud('blue')), run(note.next)]);
  const counts = [[run(`✓ ${note.done} done`, tone('green'))]];
  if (note.notVerified > 0) counts.push([run(`? ${note.notVerified} not verified`, tone('yellow'))]);
  if (note.gaps > 0) counts.push([run(`× ${note.gaps} ${note.gaps === 1 ? 'gap' : 'gaps'}`, tone('red'))]);
  return [...rows, ...wrapParts(counts, width)];
}

// "gates", a dot per gate and the count: on one row when they fit, else the
// dots wrap under each other and the count stays whole.
function gateRows({ gatesPass, gatesTotal }, width) {
  const indent = 8;
  const dots = Array.from({ length: gatesTotal }, (_, i) => (i < gatesPass ? run('●', tone('green')) : run('×', loud('red'))));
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
  const count = `${gatesPass} of ${gatesTotal} pass`;
  if (used + 2 + cellWidth(count) > width) rows.push([run(' '.repeat(indent)), dim(count)]);
  else rows[rows.length - 1].push(dim(`  ${count}`));
  return rows;
}

// The verification report under its rule: how many asked items it found done
// and checked, as a bar; the rows it could not check or found missing; its gates.
function reportRows(report, reportPath, path, width) {
  const rows = [rule('green', width), [run('✓ verification report', loud('green'))]];
  // A report beside the plan under the plan's own name needs no path.
  if (reportPath !== path.replace(/\.md$/, '.verify.md')) rows.push([dim(besidePlan(reportPath))]);
  if ('error' in report) return [...rows, [run('× ', loud('red')), run(report.error)]];
  const summary = reportSummary(report);
  const items = result => report.rows.filter(row => row.result === result).map(row => `${row.n} ${row.asked}`).join(', ');
  if (summary.total > 0) rows.push(progressRow(summary.done, summary.total, width));
  rows.push([run('✓ ', loud('green')), run(`${summary.done} done and checked`)]);
  if (summary.notVerified > 0) rows.push([run('? ', loud('yellow')), run(`${summary.notVerified} not verified: `, tone('yellow')), run(items('not verified'))]);
  if (summary.gap > 0) rows.push([run('× ', loud('red')), run(`${summary.gap} ${summary.gap === 1 ? 'gap' : 'gaps'}: `, tone('red')), run(items('gap'))]);
  if (summary.gatesTotal > 0) rows.push(...gateRows(summary, width));
  return rows;
}

/**
 * The Plans card (C2–C6, C10): the plan, a rule, its phase bar and phases,
 * then a rule and its handoff note, then a rule and its verification report.
 * When the shown plan cannot be read, `error` leads `last`, the reading kept;
 * `isNoteStale` says the note's last reread failed.
 */
export function plansCard({ plan, path, note, error, last, isNoteStale = false, report = null, reportPath = null }, width) {
  const shown = error ? last : plan;
  const rows = [];
  if (error) {
    const room = Math.max(1, width - cellWidth(`× : ${error}`));
    rows.push([run('× ', loud('red')), run(`${cutText(besidePlan(path), room)}: ${error}`)]);
    if (shown) rows.push([dim('The last reading:')]);
  }
  if (shown) rows.push(...planRows(shown, path, report !== null, width));
  if (note) rows.push(...noteRows(note, width));
  if (report) rows.push(...reportRows(report, reportPath, path, width));
  const headline = error ? [run('stale', loud('yellow')), run(' · could not read', tone('red'))] : plansHeadline(shown, report, width);
  if (!error && isNoteStale) return card('plans', staleHead('plans', headline.map(one => one.text).join(''), width), rows, width);
  return card('plans', headline, rows, width);
}

/** The Plans card with no plan in the folder (C1), naming plans left in docs/plans (C11). */
export function noPlansCard({ oldPlans }, width) {
  const rows = [[run('○ ', tone('magenta')), run(`No dforge plan in ${PLANS_FOLDER}.`)]];
  if (oldPlans > 0) {
    const what = oldPlans === 1 ? '1 plan in docs/plans is' : `${oldPlans} plans in docs/plans are`;
    rows.push(...wrap(`▲ ${what} not read: dforge reads ${PLANS_FOLDER} only.`, width).map(text => [run(text, tone('yellow'))]));
  } else rows.push(...wrap('dforge:planning writes one there.', width).map(text => [dim(text)]));
  return card('plans', 'none', rows, width);
}

// ---- Repo ----

const CHANGE_PARTS = {
  conflict: n => [run('× ', loud('red')), run(`${n} ${n === 1 ? 'conflict' : 'conflicts'}`, tone('red'))],
  modified: n => [run('● ', loud('yellow')), run(`${n} modified`, tone('yellow'))],
  added: n => [run(`+${n} `, loud('green')), run('added', tone('green'))],
  deleted: n => [run(`−${n} `, loud('red')), run('deleted', tone('red'))],
  untracked: n => [run('? ', loud('gray')), run(`${n} untracked`, tone('gray'))],
};

/**
 * The Repo card (C8): the name, the branch and what is unpublished, the
 * changes by state. `state` is repoFrom's; `failed` keeps the reading, stale.
 */
export function repoCard({ repo, failed, state }, width) {
  if (state === 'none' || repo === null) return card('repo', 'none', [[dim('Not a git repository.')]], width);
  const name = [run('⬢ ', tone('blue')), run(repo.name, { bold: true })];
  if (state === 'untrusted') return card('repo', 'not read', [name, ...wrap('Status is read only in a trusted workspace.', width).map(text => [dim(text)])], width);
  if (state === 'reading') return card('repo', 'reading', [name], width);
  const where =
    repo.branch !== null
      ? [run('▸ ', tone('green')), run(repo.branch, tone('cyan'))]
      : [dim('◇ detached '), ...(repo.revision ? [run(`@${repo.revision.slice(0, 7)}`, tone('cyan'))] : [])];
  const unpublished = repo.unpublished > 0 ? [[run(`↑${repo.unpublished} `, loud('green')), run('unpublished')]] : repo.branch !== null ? [[dim('nothing unpublished')]] : [];
  const changes = CHANGE_STATES.filter(key => repo.counts[key] > 0).map(key => CHANGE_PARTS[key](repo.counts[key]));
  const rows = [name];
  if (runsWidth(where) > width) rows.push(where, ...(unpublished.length + changes.length > 0 ? wrapParts([...unpublished, ...changes], width) : []));
  else {
    rows.push(...wrapParts([where, ...unpublished], width));
    if (changes.length > 0) rows.push(...wrapParts(changes, width));
  }
  if (changes.length === 0) rows.push([run('✓ no changes', tone('green'))]);
  if (failed) rows.push([run('× ', loud('red')), dim('last read failed; reading kept')]);
  const look = repo.counts.conflict > 0 ? run('× conflict', loud('red')) : changes.length > 0 ? run('● dirty', loud('yellow')) : run('✓ clean', loud('green'));
  return card('repo', failed ? [run('stale', loud('yellow')), { ...look, text: ` · ${look.text}` }] : [look], rows, width);
}
