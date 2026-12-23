// How a plan stands, in one place (plan 2026-12-23-0010-cockpit-layout, D3): Plans draws its second row from
// statusOf, the card above the input its first line and its last from glanceOf. Pure: the mod hands it readings.
import { billingLabel, modelName } from './account.mjs';
import { asksLeft, asksLeftWords, gateDoubt, gateWhy, goOnPrompt } from './landing.mjs';
import { agoText, kTokens, limitLabel, withoutControls } from './meter.mjs';
import { buildingPhases, currentPhase, phaseWords, pieceName, stuckOf, stuckWords } from './model.mjs';
import { choiceWords, clockWords, isLimitWait, limitWaitWords, retryWords, sessionWords, stopWords, waitWords } from './run.mjs';

const DIM = { dim: true };
const tone = color => ({ color });
const loud = color => ({ color, bold: true });
const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// ---- 1, 2: the file, and a plan that is over ----

function unread({ error, last, run }) {
  if (error === null) return null;
  return {
    icon: 'bad',
    words: 'plan.md could not be read',
    short: 'not read',
    look: loud('red'),
    ...(last === null ? {} : { why: 'the last reading:', below: { icon: 'bad', words: 'the last reading stands', look: tone('red') } }),
    // What runs can be stopped all the same.
    buttons: run === null || run === 'offer' ? [] : buttonsOf(run),
  };
}

function closed({ plan, run }) {
  if (plan.closed === null) return null;
  const { date, why } = plan.closed;
  const [itsRun, buttons] = runOfClosed(run);
  return { icon: 'ok', words: `closed ${date}`, tiny: 'closed', look: loud('green'), why: [why, itsRun].filter(Boolean).join(' · ') || null, buttons };
}

function runOfClosed(run) {
  if (run === null || run === 'offer' || run.record.state === 'finished') return [null, []];
  if (run.isElsewhere) return ['its auto run goes on in another session', []];
  if (run.isAside === true) return ['its auto run is set aside', ['Dismiss']];
  return run.record.state === 'stopped' ? ['its auto run is stopped', ['Dismiss']] : ['its auto run is on', ['Stop']];
}

// ---- 3: its auto run ----

function autoRun(facts) {
  const { plan, run, report, startsAfter, now } = facts;
  if (startsAfter !== null) return { icon: 'wait', words: `starts once ${startsAfter} is off`, short: `waits for ${startsAfter}`, look: tone('cyan'), why: 'type to cancel', buttons: ['Stop'] };
  const isOn = run !== null && run !== 'offer' && run.record.state !== 'finished';
  if (isOn && run.isAside !== true) return ownRun(run, facts);
  // Its line stands until somebody takes it out: a report says that the run is over.
  if (plan.codexRun !== null && report === null) return { icon: 'run', words: withoutToday(plan.codexRun, now), tiny: 'in Codex', look: DIM, buttons: offered(run), card: null };
  return isOn ? { icon: 'wait', words: 'run set aside', tiny: 'set aside', look: loud('gray'), why: stopWords(run.record, now), buttons: buttonsOf(run) } : null;
}

function ownRun(run, { choices, waits, then, now }) {
  const { record, isElsewhere, isTurnRunning, retryAt = null } = run;
  const buttons = buttonsOf(run);
  if (isElsewhere) return { icon: 'run', words: 'auto run in another session', tiny: 'elsewhere', look: DIM };
  if (record.state === 'waiting') return { icon: 'need', words: 'waits for you', look: loud('yellow'), why: waitWords(record), buttons };
  if (record.state === 'running') {
    const words = [ofSessions(record), ...(choices.length === 0 ? [] : [choiceWords(choices.length)])].join(' · ');
    return { icon: 'run', words, short: ofSessions(record, true), look: loud('green'), why: waits !== null ? heldWords(waits, now) : retryAt !== null ? retryWords(retryAt, now) : null, buttons };
  }
  // It goes on by itself at the reset, so the one press that changes that comes first.
  if (isLimitWait(record)) return { ...stopped(record, now), buttons, card: 'Stop' };
  if (record.kind === 'owner') return { ...stopped(record, now), why: isTurnRunning ? 'this session still finishes its turn' : null, then, buttons };
  return { ...stopped(record, now), ...deedsOf(record, now), then, buttons };
}

/** "auto run 14 (12 planned)", in short without what was planned. */
const ofSessions = (record, isShort = false) => sessionWords(record).replace('session', 'auto run').replace(isShort ? / \(.*$/ : '', '');
// To the next full minute: what it says is the latest.
const heldWords = ({ what, by }, now) => `waits for ${what}, goes on by ${clockWords(Math.ceil(by / 60_000) * 60_000, now)} at the latest`;
const offered = run => (run === 'offer' ? ['Auto run'] : []);

const two = n => String(n).padStart(2, '0');
// "auto run in Codex since 2026-12-21 14:02", without the date on that day.
function withoutToday(line, now) {
  const at = new Date(now);
  return line.replace(`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} `, '');
}

function buttonsOf({ record, isElsewhere, canGoOn, isAside = false }) {
  if (isElsewhere || record.state === 'finished') return [];
  if (isAside) return ['Dismiss'];
  if (record.state === 'waiting' && record.waitingFor === 'you') return ['Go on', 'Stop'];
  if (record.state !== 'stopped') return ['Stop'];
  return [...(canGoOn ? ['Go on'] : []), ...(isLimitWait(record) ? ['Stop'] : []), 'Dismiss'];
}

// How a run that has stopped stands, wherever it ran.
function stopped(record, now) {
  if (isLimitWait(record)) {
    const [words, why] = limitWaitWords(record, now);
    return { icon: 'wait', words, short: 'waits for a limit', look: loud('yellow'), why };
  }
  // A full context: the cockpit hands it to a fresh session (plan 2026-12-18-2202-cockpit-run-stops, D8).
  if (record.auto === true) return { icon: 'wait', words: 'goes on in a fresh session', short: 'goes on by itself', tiny: 'goes on', look: loud('yellow'), why: stopWords(record, now) };
  if (record.kind === 'owner') return { icon: 'wait', words: 'stopped by you', tiny: 'stopped', look: loud('gray'), why: null };
  return { icon: 'need', words: 'stopped, needs you', tiny: 'needs you', look: loud('yellow'), why: stopWords(record, now) };
}

const DEEDS = { retry: 'tried again', nudge: 'asked for its closing line', mend: 'sent back for its note', fresh: 'went on by itself' };
const isOwners = ({ act, isAuto }) => ['fresh', 'here', 'unstop'].includes(act) && isAuto !== true;

/**
 * What was done with a stopped run since its owner last acted on it (plan
 * 2026-12-22-2351-runs-and-sessions, D7): why it did not go on by itself, else
 * what it did, the same thing in a row as one that is as old as its last time.
 */
function deedsOf(record, now) {
  if (!Array.isArray(record.did)) return {};
  const own = record.did.slice(record.did.findLastIndex(isOwners) + 1);
  const refused = own.findLast(one => one.act === 'refused');
  // Its first sentence: how to go on stands on the button.
  if (refused !== undefined) return { refused: `did not go on by itself, ${agoText(now - refused.at)}: ${String(refused.why).replace(/\.(\s.*)?$/s, '')}` };
  const said = [];
  own.forEach(({ at, act }, i) => {
    if (DEEDS[act] === undefined) return;
    if (own[i - 1]?.act === act) Object.assign(said.at(-1), { at, times: said.at(-1).times + 1 });
    else said.push({ act, at, times: 1 });
  });
  return { did: said.map(({ act, at, times }) => `${DEEDS[act]}${times === 1 ? '' : ` ×${times}`}, ${agoText(now - at)}`) };
}

// ---- 4: its landing ----

const kept = ({ why }) => ({ icon: 'need', words: 'branch kept', look: loud('yellow'), why, card: 'Open' });
const underWay = why => ({ icon: 'land', words: 'landing', look: loud('green'), why, buttons: ['Stop'] });
// Those that need the owner first, then those that go on, last those that are over: the order in which other plans' are told.
const LANDINGS = {
  'not landed': ({ why }) => ({ icon: 'need', words: 'not landed', look: loud('yellow'), why, card: 'Open' }),
  open: kept,
  kept,
  'pull request': ({ isUnopened }) => ({ icon: 'land', look: loud('cyan'), card: 'Open', ...(isUnopened ? { words: 'branch pushed', why: 'open its pull request' } : { words: 'pull request open', below: { icon: 'land', words: 'not merged yet', look: tone('cyan') } }) }),
  waiting: ({ why }) => ({ icon: 'wait', words: 'waits to land', look: loud('yellow'), why, buttons: ['Stop'] }),
  landing: ({ by, into }) => underWay(by === 'merge' ? `merge into ${into}` : `pull request to ${into}`),
  asked: () => underWay('asked once more how it ended'),
  moved: ({ into }) => underWay(`${into} has moved, the gates run again`),
  landed: ({ by, into }) => ({ icon: 'ok', words: by === 'merge' ? `merged into ${into}` : 'pull request merged', tiny: 'merged', look: loud('green') }),
  left: () => ({ icon: 'ok', words: 'finished, branch kept', tiny: 'branch kept', look: loud('green') }),
};
export const LANDING_ORDER = Object.keys(LANDINGS);
const isForOwner = ({ state }) => ['not landed', 'open', 'kept', 'pull request'].includes(state);

function landingOf({ plan, path, stands, deferred, land, landing }) {
  const view = landing ?? (land?.kind === 'pull request' ? { state: 'pull request', isUnopened: land.isUnopened } : null);
  if (view === null) return null;
  const said = LANDINGS[view.state](view);
  // Finished but for what only the owner can do: that is the way on, not the branch.
  if ((deferred?.own ?? 0) > 0 && ['kept', 'landed', 'left'].includes(view.state)) {
    return { icon: 'ok', words: view.state === 'kept' ? 'finished, branch kept' : said.words, look: loud('green'), why: said.why, buttons: ['Deferred'] };
  }
  return { ...said, say: goOnPrompt(view, stands !== 'here' && plan.worktree !== null ? `${plan.worktree}/${path}` : path) };
}

// ---- 5: its report ----

function reported({ plan, run, report, worktree, land }) {
  if (report !== null && 'error' in report) return { icon: 'bad', words: 'its report cannot be read', short: 'report not read', tiny: 'bad report', look: loud('red'), why: report.error };
  if (report === null && worktree?.kind !== 'report') return null;
  const lead = run?.record?.state === 'finished' ? 'finished' : 'verified';
  const left = report === null ? leftThere(worktree.summary) : leftIn(plan, report, land !== null);
  if (left !== null) return { icon: 'need', words: `${lead}, ${left.words}`, look: loud('yellow'), why: left.why, card: 'Open' };
  return { icon: 'ok', words: land === null ? lead : `${lead}, not landed yet`, short: lead, look: loud('green'), card: land === null ? null : 'Open' };
}

// "no row for ask 6 in the report", "the gate "Lint" failed: see the report"
const inReport = why => `${why}${why.startsWith('no ') ? ' in' : ': see'} the report`;

// What a report leaves open and why, the asks before the gates; null for nothing.
function leftIn(plan, report, isToLand) {
  const gatesIn = one => (report.gateRows ?? []).filter(({ result, said }) => result === one && said !== '');
  const asks = asksLeft(plan, report);
  const n = asks.open.length + asks.missing.length;
  if (n > 0) return { words: `${counted(n, 'ask')} open`, why: inReport(asksLeftWords(asks)) };
  const gate = gateWhy(plan, report);
  if (gate !== null) return { words: gate.endsWith(' failed') ? `${counted(gatesIn('fail').length, 'gate')} failed` : 'gates open', why: inReport(gate) };
  const doubt = gateDoubt(plan, report, false);
  if (doubt !== null) return { words: `${counted(gatesIn('doubt').length, 'gate')} in doubt`, why: doubt };
  // Where the branch lands, its landing says what still runs on CI.
  const onCi = isToLand ? [] : gatesIn('ci');
  return onCi.length === 0 ? null : { words: `${counted(onCi.length, 'gate')} on CI`, why: `the gate "${onCi[0].name}" is still on CI` };
}

// The same of one in a worktree, of which only the counts are known here.
function leftThere({ done, total, gatesPass, gatesTotal, gatesOnCi = 0 }) {
  const why = 'see the report in its worktree';
  const gates = gatesTotal - gatesPass - gatesOnCi;
  if (total > done) return { words: `${counted(total - done, 'ask')} open`, why };
  return gates > 0 ? { words: `${counted(gates, 'gate')} not passed`, why } : null;
}

// ---- 6: built elsewhere ----

const sayGoOn = path => `Say: Continue ${pieceName(path)}`;

function elsewhere({ plan, path, stands, worktree }) {
  if (stands === 'here') return null;
  if (stands === 'gone') return { icon: 'need', words: 'its worktree is gone', short: 'worktree gone', look: loud('yellow'), say: sayGoOn(path), card: 'Open' };
  if (plan.worktree === null) return { icon: 'branch', words: `built on ${plan.branch}`, short: 'on another branch', look: loud('blue'), why: 'Its phases show where that branch is. Merged or renamed?', say: sayGoOn(path), card: 'Open' };
  const folder = { icon: 'tree', words: plan.worktree.split('/').pop(), look: DIM };
  return THERE[worktree?.kind]?.(worktree, folder) ?? { icon: 'tree', words: 'built in a worktree', tiny: 'worktree', look: loud('blue'), below: folder };
}

const NO_SESSION = { icon: 'need', words: 'no session builds it', look: loud('yellow') };
// What the main checkout knows of who builds in a plan's worktree, by the kind of its view.
const THERE = {
  run: backgroundRun,
  session: ({ id }) => ({ icon: 'wait', words: `session ${id}, no run yet`, short: 'no run yet', tiny: 'no run', look: DIM, why: 'why shows in', say: attach(id), below: { icon: 'wait', words: `why shows in ${attach(id)}`, look: DIM } }),
  unlisted: () => ({ icon: 'need', words: 'its session cannot be looked up', short: 'not looked up', tiny: 'not known', look: loud('yellow'), why: 'claude agents could not be read' }),
  starting: () => ({ ...NO_SESSION, busy: 'starting…', below: { icon: 'wait', words: 'starting a session in the background', look: tone('cyan') } }),
  // What a start failed for may hold a line to say or to paste.
  none: ({ said = null }, folder) => ({ ...NO_SESSION, why: said, isWhole: true, buttons: ['Run in background'], card: 'Open', below: said === null ? folder : null }),
};

const attach = id => `claude attach ${id}`;

function backgroundRun({ record, id, now }) {
  const say = attach(id);
  // It has no button here: the way on is its own session.
  const inIts = (status, act) => ({ ...status, why: [status.why, act].filter(Boolean).join(': '), say, card: 'Open', below: { icon: status.icon, words: [status.why, say].filter(Boolean).join(' · '), look: calm(status.look) } });
  if (record.state === 'running') return { icon: 'run', words: `${ofSessions(record)} in the background`, short: ofSessions(record, true), tiny: 'background', look: loud('green'), say, below: { icon: 'tree', words: `in the background · ${say}`, look: tone('blue') } };
  if (record.state === 'waiting') return inIts({ icon: 'need', words: 'waits for you', look: loud('yellow'), why: waitWords(record) }, record.waitingFor === 'you' ? 'go on in' : 'answer it in');
  if (record.state === 'finished') return { icon: 'ok', words: 'auto run finished', tiny: 'finished', look: loud('green'), say };
  if (isLimitWait(record)) return { ...stopped(record, now), words: 'waits for the limit', short: 'waits for the limit', tiny: `until ${clockWords(record.resetsAt, now)}`, why: `goes on at ${clockWords(record.resetsAt, now)}`, say };
  return record.auto === true ? { ...stopped(record, now), say } : inIts(stopped(record, now), 'go on in');
}

// ---- 7, 8: phases in hand ----

function leftHalf({ plan, path, isLeft, worker }) {
  const building = buildingPhases(plan.phases);
  if (!isLeft || building.length === 0) return null;
  const phases = phaseWords(building);
  const isOne = building.length === 1;
  if (worker !== null) return { icon: 'wait', words: `${phases} ${isOne ? 'is' : 'are'} being built`, tiny: 'elsewhere', look: DIM, why: `session ${worker} works in this checkout` };
  return { icon: 'need', words: `${phases} ${isOne ? 'was' : 'were'} left half built`, short: `${phases} half built`, look: loud('yellow'), why: 'Not in another terminal?', say: sayGoOn(path), card: 'Open' };
}

function inHand({ plan }) {
  const building = buildingPhases(plan.phases);
  return building.length === 0 ? null : { icon: '▸', words: `building ${phaseWords(building)}`, tiny: 'building', look: loud('yellow') };
}

// ---- 9 to 11: nothing goes on ----

function atRest({ plan, note, run }) {
  const phases = plan.phases ?? [];
  const rest = { icon: 'wait', look: DIM, buttons: offered(run), isAtRest: true };
  const current = currentPhase(phases);
  if (current === 'built') {
    const n = phases.filter(one => one.deferred !== undefined).length;
    return { ...rest, words: 'built, not verified yet', short: 'not verified yet', tiny: 'not verified', why: n === 0 ? null : `${counted(n, 'phase')} deferred` };
  }
  if (plan.approved === null) return { icon: 'need', words: 'not approved', look: loud('yellow'), isAtRest: true };
  if (!plan.marked) return note === null ? { ...rest, words: 'not started' } : { ...rest, words: 'progress not recorded', short: 'not recorded' };
  // Of those left each may wait for an item: then none can be built.
  const stuck = current === null ? stuckOf(phases) : null;
  const next = phases.findIndex(({ n }) => n === (stuck?.phases[0] ?? current));
  const done = phases.slice(0, next).findLast(one => one.done);
  return { ...rest, words: done === undefined ? `paused before phase ${phases[next].n}` : `paused after phase ${done.n}`, tiny: 'paused', why: stuck === null ? null : stuckWords(stuck) };
}

// ---- The answer ----

const RULES = [unread, closed, autoRun, landingOf, reported, elsewhere, leftHalf, inHand, atRest];
const NO_FACTS = { error: null, last: null, note: null, report: null, run: null, choices: [], now: 0, isLeft: false, stands: 'here', worktree: null, land: null, landing: null, deferred: null, startsAfter: null, waits: null, then: null, worker: null };
// The card has one button, that of the pane which comes first; the others take more than one press, or are not for it.
const ON_CARD = ['Stop', 'Go on', 'Auto run', 'Deferred'];

function whole({ icon, words, look, short = words, tiny = short, why = null, say = null, did = [], refused = null, then = null, buttons = [], busy = null, below = null, isAtRest = false, isWhole = false, card = ON_CARD.includes(buttons[0]) ? buttons[0] : null }) {
  return { icon, words, short, tiny, look, why, say, did, refused, then, buttons, busy, card, below, isAtRest, isWhole };
}

/**
 * How a plan stands: the first of RULES that holds, from the facts that Plans
 * is given and what only the line under the input knew. `say` is a line to
 * copy; one that ends with `why` stands in its place. `did` is told oldest
 * first; `refused` stands under the why, and on the card in its place. `busy`
 * is in the buttons' place from a press on one until it is over. `card` is the
 * card's button; where it has none, `tiny` stands there without a frame.
 * `below` is the card's last row where the why is too long for it.
 */
export function statusOf(facts) {
  const given = { ...NO_FACTS, ...facts };
  let said = null;
  for (const rule of RULES) said ??= rule(given);
  return withoutControls(whole(said));
}

// ---- The card above the input ----

const calm = ({ bold: _, ...look }) => look;

/** What a status says in the card's last row, null for nothing. */
function toldBy({ icon, look, why, say, refused, below }) {
  if (below !== null) return below;
  const first = refused ?? why ?? '';
  const copied = say === null || (why !== null && say.endsWith(why)) ? '' : say;
  const words = [first, copied].filter(Boolean).join(/[.?:]$/.test(first) ? ' ' : ' · ');
  return words === '' ? null : { icon, words, look: calm(look) };
}

/** What the session itself has to do, as on Context: with its note at any size, by the budget's words only past it. */
function dutyOf({ words = null, isWriting = false, lacks = null, hasButton }, tokens, line) {
  if (!isWriting && lacks === null && (words === null || tokens === null || tokens <= line)) return null;
  return { words, isWriting, lacks, press: hasButton ? 'Hand off' : null, past: `past ${kTokens(line)}` };
}

function dutyState({ words, isWriting, lacks, past }) {
  if (isWriting) return whole({ icon: 'wait', words: 'writes its note', tiny: 'writes note', look: loud('cyan') });
  if (lacks !== null) return whole({ icon: 'need', words: 'the note lacks something', short: 'note incomplete', look: loud('yellow'), why: lacks });
  return whole({ icon: 'need', words, short: words.startsWith('hand off now') ? 'hand off now' : past, look: loud('yellow') });
}

const nextOf = step => (step === null ? null : `Next: ${step}`);

/** A plan on show: its state, the one button, and what a Resume goes on with. While nothing goes on, what the session itself has to do comes first (D7). */
function ofPlan({ shown, duty, step }) {
  const state = statusOf(shown);
  const { note = null, noteEnd = null } = shown;
  if (duty !== null && (state.isAtRest || state.icon === '▸')) return { state: dutyState(duty), press: duty.press };
  if (step !== null && [null, 'Open', 'Auto run'].includes(state.card)) return { state, press: 'Resume', near: step };
  if (state.isAtRest && note !== null && noteEnd !== null && noteEnd !== 'used' && noteEnd !== 'here') {
    return { state: whole({ icon: 'note', words: ['handoff', note.n, 'ready'].filter(one => one !== null).join(' '), look: loud('blue') }), press: 'Resume', near: nextOf(note.step) };
  }
  return { state, press: state.card };
}

const says = (words, short = words, look = DIM) => ({ words, short, look });
const NO_PLAN = says('No open plan. Say what you want to build.', 'No open plan.');
const FAILS = { reading: says('reading…'), broken: says('Plans could not be drawn.', undefined, tone('red')) };

function dutySays({ isWriting, lacks, past }) {
  if (isWriting) return says('No open plan. The session writes its note.', 'The session writes its note.', tone('cyan'));
  if (lacks !== null) return says('No open plan. The note lacks something.', 'The note is incomplete.', tone('yellow'));
  return says(`No open plan. This talk is ${past}.`, `This talk is ${past}.`, tone('yellow'));
}

/** No plan on show: what the first line says in its place, and the button for it (D7). */
function ofNone({ fails, duty, step, notes, landings, deferred, designs }) {
  if (fails !== null) return { says: FAILS[fails], press: null };
  if (duty !== null) return { says: dutySays(duty), press: duty.press };
  if (step !== null) return { says: NO_PLAN, press: 'Resume', near: step };
  if (notes.length > 1) return { says: says(`${notes.length} handoffs to choose from`, `${notes.length} handoffs`, { bold: true }), press: 'Handoffs', near: [...new Set(notes.map(one => one.name))].join(' · ') };
  if (notes.length === 1) return { says: says(notes[0].name, undefined, { bold: true }), press: 'Resume', near: nextOf(notes[0].step) };
  const n = landings.filter(one => isForOwner(one.landing)).length;
  if (n > 0) return { says: says(`${counted(n, 'plan')} ${n === 1 ? 'waits' : 'wait'} to land`, `${n} to land`, tone('yellow')), press: 'Open' };
  if (deferred !== null && designs === 0) return { says: says(deferredWords(deferred), counted(deferred.items, 'deferred item'), { bold: true }), press: 'Deferred' };
  return { says: NO_PLAN, press: null };
}

/** How many items are deferred here, and in how many plans. */
export const deferredWords = ({ items, plans }) => `${counted(items, 'deferred item')} in ${counted(plans, 'plan')}`;

// One thing by its name, several counted and then the longest by its name (waitingOf).
function waitingWords({ counts, shown: [{ name, age }] }) {
  const isOne = counts.reduce((sum, [, n]) => sum + n, 0) === 1;
  return `waiting ${age} · ${isOne ? '' : `${counts.map(([kind, n]) => counted(n, kind)).join(', ')}: `}${name}`;
}

/** Another plan's landing, in one line. */
export function otherPlan({ title, landing }) {
  const { icon, words, why = null, look } = LANDINGS[landing.state](landing);
  return { icon, words: `${title} · ${words}${why === null ? '' : `: ${why}`}`, look: calm(look) };
}

/** The card's last row (D6): the first of these that there is, null for none. */
function lastRow({ near = null, state = null }, { duty, waiting, items, copy, landings, designs, deferred, left }) {
  const row = (icon, words, color) => ({ icon, words, look: tone(color) });
  const lacks = duty?.lacks ?? null;
  const told = state !== null ? toldBy(state) : lacks === null ? null : row('need', lacks, 'yellow');
  // Why it needs the owner now, or when a run goes on; any other why comes after what is waited for.
  const isFirst = state === null || ['need', 'bad'].includes(state.icon) || state.buttons.includes('Stop');
  const others = [...landings].sort((a, b) => LANDING_ORDER.indexOf(a.landing.state) - LANDING_ORDER.indexOf(b.landing.state));
  const forOwner = others.find(one => isForOwner(one.landing));
  if (near !== null) return row('note', near, 'blue');
  if (told !== null && isFirst) return told;
  if (waiting !== null) return row('wait', waitingWords(waiting), 'yellow');
  if (items.length > 0) return row('defer', `${counted(items.length, 'deferred item')}: ${items.join(' · ')}`, 'magenta');
  if (told !== null) return told;
  if (copy !== null) return row('note', copy, 'blue');
  if (forOwner !== undefined) return otherPlan(forOwner);
  if (designs > 0) return row('design', [`${counted(designs, 'design')} to plan`, ...(deferred === null ? [] : [counted(deferred.items, 'deferred item')])].join(' · '), 'cyan');
  if (deferred !== null) return row('defer', state === null && left.length > 0 ? left.join(' · ') : deferredWords(deferred), 'magenta');
  return others.length === 0 ? null : otherPlan(others[0]);
}

/** The plan's name, its figure and the first phase that is still to build. A copy's phases say nothing of a plan built elsewhere, nor do unmarked ones where a note is. */
function progressOf({ path, plan, error = null, last = null, note = null, stands = 'here' }) {
  const known = error === null ? plan : last;
  const phases = known?.phases ?? [];
  const isKnown = stands === 'here' && phases.length > 0 && (known.marked || note === null);
  const next = phases.find(one => !one.done && one.deferred === undefined);
  return {
    title: known?.title || pieceName(path),
    figure: isKnown ? { done: phases.filter(one => one.done).length, of: phases.length } : null,
    phase: isKnown && next !== undefined ? `${next.n} ${next.name}` : null,
  };
}

const WINDOWS = ['five_hour', 'seven_day'];
// The two windows first; one that has reset is left out, for its figure is of the window before.
function limitsOf(limits, now) {
  const placeOf = ({ kind }) => (WINDOWS.includes(kind) ? WINDOWS.indexOf(kind) : WINDOWS.length);
  return limits
    .filter(({ resetsAt }) => typeof resetsAt !== 'number' || resetsAt > now)
    .sort((a, b) => placeOf(a) - placeOf(b))
    .map(({ kind, percent }) => ({ label: limitLabel(kind), percent: Math.round(percent) }));
}

function accountOf(account) {
  const plan = account?.plan?.replace(/^Claude /, '') ?? billingLabel(account?.billing);
  return { email: account?.email || null, color: account?.email ? account.color : 'gray', plan: plan ?? (account?.isRead && !account.hasLogin ? 'no claude.ai login' : null) };
}

function branchOf({ branch = null, revision = null, track = null }) {
  if (branch === null && revision === null) return null;
  const isTracked = track?.upstream != null && !track.isGone;
  return { name: branch ?? `@${revision.slice(0, 7)}`, track: isTracked ? { ahead: track.ahead, behind: track.behind } : null };
}

const NO_GLANCE = { shown: null, fails: null, hand: null, waiting: null, next: null, notes: [], items: [], left: [], landings: [], deferred: null, designs: 0, account: null, engine: null, limits: [], hasReply: false, showLimits: true, context: null, effective: 0, repo: null, hidden: [], now: 0 };

/**
 * What the card above the input says (D6, D7), for stripRows to lay out: the
 * plan on show, or what stands in its place; the one button; the last row; and
 * of the session its account, limits, model, context and branch, without what
 * the settings hide.
 */
export function glanceOf(facts) {
  const { shown, fails, hand, next, deferred, hidden, account, engine, limits, hasReply, showLimits, context, effective, repo, now, ...given } = { ...NO_GLANCE, ...facts };
  const tokens = context?.tokens ?? null;
  const line = tokens === null ? null : (effective * context.window) / 100;
  const said = {
    ...given,
    shown,
    fails,
    duty: hand === null ? null : dutyOf(hand, tokens, line),
    step: next?.canResume ? next.text : null,
    copy: next !== null && !next.canResume ? next.text : null,
    deferred: deferred !== null && deferred.items > 0 ? deferred : null,
  };
  const isPlan = shown !== null && fails === null;
  const first = isPlan ? ofPlan(said) : ofNone(said);
  const isAccount = !hidden.includes('account');
  return withoutControls({
    ...(isPlan ? progressOf(shown) : { title: null, figure: null, phase: null }),
    state: first.state ?? null,
    says: first.says ?? null,
    press: first.press,
    below: lastRow(first, said),
    account: isAccount ? accountOf(account) : null,
    limits: isAccount && account?.isRead && showLimits && hasReply ? limitsOf(limits, now) : [],
    model: isAccount && engine?.model ? { name: modelName(engine.model), effort: engine.effort ?? null } : null,
    context: hidden.includes('context') ? null : { tokens, line },
    branch: hidden.includes('repo') || repo === null ? null : branchOf(repo),
  });
}
