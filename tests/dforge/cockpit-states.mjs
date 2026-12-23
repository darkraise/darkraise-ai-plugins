// The cockpit's states as the mod reads them, for every test that compares one with its picture: the plans, notes,
// reports and records behind them, then by a picture's key what Plans is given and what the card above the input is.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { accountFrom } from '../../plugins/dforge/hooks/cockpit/account.mjs';
import { choicesOf, parseHandoff, parsePlan, parseReport, placeOf, stuckOf, stuckWords, withItems } from '../../plugins/dforge/hooks/cockpit/model.mjs';

/** A run's look as the pictures name it: its colour or "d" for dim, "bold". */
export const classOf = run => [run.dim ? 'd' : (run.color ?? ''), run.bold ? 'bold' : ''].filter(Boolean).join(' ');

const fixture = name => fs.readFileSync(fileURLToPath(new URL(`fixtures/cockpit/${name}`, import.meta.url)), 'utf8');
export const D1 = fixture('export-csv.md');
export const D1u = D1.replace(/ \(done\)/g, '');
export const D3a = D1.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)');
export const D4 = fixture('importer-rework.md');
export const D5 = fixture('not-approved.md');
export const NOTE = parseHandoff(fixture('export-csv.handoff.md'));

export const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const accountOf = (emailAddress, planDisplayName = 'Claude Max') => accountFrom({ oauthAccount: { emailAddress, planDisplayName, billingType: 'stripe_subscription' } }, '', 'C:/Users/dev');
export const ACCOUNT = accountOf('dev@example.com');
export const ENGINE = { model: 'claude-opus-5-5[1m]', effort: 'high' };
export const LIMITS_2 = [
  { kind: 'seven_day', percent: 41, resetsAt: NOW + 421_200_000 },
  { kind: 'five_hour', percent: 22, resetsAt: NOW + 9_900_000 },
];

export const PATH = 'docs/dforge/plans/2026-12-10-export-csv.md';
export const VERIFY_PATH = 'docs/dforge/plans/2026-12-10-export-csv.verify.md';
export const REPORT_TEXT = fixture('export-csv.verify.md');
export const FAILED_GATE = parseReport(REPORT_TEXT.replace('| `npm run lint` | pass |', '| `npm run lint` | fail |'));

// ---- Plans open, closed and building ----

export const PROSE = D1.replace(/(## Sessions\n\n)[^\n]*/, '$1Two sessions, then Verify.');
export const THIRTY = D1.replace('# Export orders to CSV', '# A long migration')
  .replace(/## Phases[\s\S]*?## Sessions/, `## Phases\n\n${Array.from({ length: 30 }, (_, i) => `### Phase ${i + 1}: Step ${i + 1}${i < 12 ? ' (done)' : ''}\n`).join('\n')}\n## Sessions`)
  .replace(/Session 1: phases 1-2 .*/, 'Session 1: phases 1-3 · Session 2: phases 4-7 · Session 3: phases 8-11 · Session 4: phases 12-15 · Session 5: phases 16-19 · Session 6: phases 20-23 · Session 7: phases 24-27 · Session 8: phases 28-30 · Session 9: Verify');
export const closedAs = (text, line) => text.replace('**Approved:** 2026-12-10', `**Approved:** 2026-12-10\n**Closed:** ${line}`);
export const PARALLEL = D1.replace('# Export orders to CSV', '# Export orders in three formats')
  .replace(/## Phases[\s\S]*?## Sessions/, () => `## Phases\n\n${['Order row type (done)', 'CSV writer (done)', 'Excel writer (building from 1a2b3c4)', 'JSON writer (building from 1a2b3c4)', 'Download menu'].map((one, i) => `### Phase ${i + 1}: ${one}`).join('\n')}\n\n## Sessions`)
  .replace(/Session 1: phases 1-2 .*/, 'Session 1: phase 1 · Session 2: phases 2-4 in parallel · Session 3: phase 5 · Session 4: Verify');
export const HALF = D1.replace('Streaming writer', 'Streaming writer (building from 1a2b3c4)');
export const ON_CI = parseReport(REPORT_TEXT.replace('| `npm run lint` | pass |', '| `npm run lint` | on CI |'));
export const STUDIO = 'docs/dforge/work/2026-12-17-1905-studio-roadmap/plan.md';
export const builtOn = (branch, worktree = null) => D1.replace('# Export orders to CSV', '# Studio roadmap')
  .replace('**Approved:** 2026-12-10', `**Approved:** 2026-12-17\n**Branch:** ${branch}${worktree === null ? '' : `\n**Worktree:** ${worktree}`}`);

// ---- The handoff notes and the step an answer ended with ----

export const NOTE_3 = parseHandoff(`# Export orders to CSV handoff 3 — 2026-12-20

## Done and checked

${Array.from({ length: 5 }, (_, i) => `- Phase ${i + 1}`).join('\n')}

## Not verified

- The mockup at 40

## Next

1. Phase 6, build the settings screen with the three options of the mockup
`);
export const PLAN_NEXT = 'Plan docs/dforge/work/2026-12-20-1032-owner-list-1220/design.md part A1 with dforge:planning.';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const entry = (path, name, ms, step, over = {}) => ({ path, name, mtimeMs: NOW - ms, step, plan: PATH, isQuestions: false, ...over });
export const LISTED = [
  entry('q', 'Export orders to CSV', HOUR + 5 * 60_000, 'Answer the open questions', { isQuestions: true }),
  entry('e', 'Export orders to CSV', 2 * HOUR, NOTE_3.step),
  entry('n', 'nursery-characters', DAY + HOUR, 'Write the design from the talk', { plan: null }),
  entry('i', 'Rework the importer so that large uploads stream to the queue in batches', DAY + 2 * HOUR, 'Phase 6: the dead-letter queue', { plan: 'importer' }),
  entry('s', 'Studio roadmap', 2 * DAY, 'Continue docs/dforge/work/2026-12-17-1905-studio-roadmap/plan.md at phase 2'),
  entry('o', 'Old notes', 4 * DAY, 'Phase 2: look'),
  entry('p', 'Older notes', 9 * DAY, 'Phase 3: look'),
];

// ---- The auto run ----

const LOG = names => `\n${names.map((name, i) => `- 2026-12-12 · phase ${i + 1} · Owner choice ${i + 1} (${name}): Which? — because it reads; not the other; affects asked 1`).join('\n')}\n`;
const NAMES = ['Quote every field', 'UTF-8 with a BOM', 'Dates as text', 'One file per export', 'Semicolon for German Excel'];
export const chosen = n => choicesOf(D1 + LOG(Array.from({ length: n }, (_, i) => NAMES[i] ?? `Choice ${i + 1}`)));
export const sessions = n => Array.from({ length: n }, (_, i) => ({ id: `s${i}` }));
const RECORD = { plan: PATH, owner: 's1', stampedAt: NOW, state: 'running', planned: 3, cap: 6, sessions: sessions(2), phasesDone: 2, head: null, ownerFiles: [], retries: 0, nudged: false };
export const REASON = 'Phase 3 needs the staging S3 key, the queue address and the account that owns both, none of which is in this checkout or in the environment this session was started with, and the tests cannot stand in for them';
export const running = (over = {}, seen = {}) => ({ record: { ...RECORD, ...over }, isElsewhere: false, isTurnRunning: false, canGoOn: true, ...seen });
export const did = (act, minutesAgo, over = {}) => ({ at: NOW - minutesAgo * 60_000, act, ...over });
export const CHANGED = "the plan's text changed while it waited (you, or another session). Go on with /dforge:cockpit run, or press a in the cockpit.";
export const VERIFIED = { note: null, report: FAILED_GATE, reportPath: VERIFY_PATH };

// ---- A plan in a worktree ----

export const WP = '2026-12-21-0930-export-csv';
export const WT_PATH = `docs/dforge/work/${WP}/plan.md`;
export const WT_TEXT = D3a.replace('**Approved:** 2026-12-10\n', `**Approved:** 2026-12-21\n**Branch:** dforge/${WP}\n**Worktree:** .claude/worktrees/${WP}\n`);
export const CLEAN_REPORT = parseReport(
  REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |').replace('| Lint | `npm run lint` | pass | 12 s |', '| Lint | `npm run lint` | pass | 12 s |\n| Types | `tsc` | pass | 5 s |'),
);
export const BG = '5f3a9c1e';
export const local = (h, m) => new Date(2026, 11, 21, h, m).getTime();
export const CHECKED = { kind: 'report', summary: { done: 6, total: 6, gatesPass: 4, gatesTotal: 4, finished: true } };

// ---- Landings, and what runs left to the owner ----

export const DP = '2026-12-22-0930-export-csv';
export const DF_PATH = `docs/dforge/work/${DP}/plan.md`;
export const titled = (text, title = 'Export CSV') => text.replace(/^# .*$/m, `# ${title}`).replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-22');
export const DF_TEXT = titled(D3a);
export const DF_CLEAN = parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |'));
export const DF_GAP = parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |').replace('| 2 | Keep the column order of the table | done and checked |', '| 2 | Keep the column order of the table | gap |'));
export const DF_RED = parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |').replace('| `npm run lint` | pass |', '| `npm run lint` | fail |'));
const DF_DOUBT = parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |').replace('| Lint | `npm run lint` | pass |', '| Windows | `npm run win` | not run: no such machine here |'));
export const DF_CI = parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |').replace('| `npm run lint` | pass |', '| `npm run lint` | on CI |'));
// Eleven asks, two of them left to the owner, and a gate on CI (M4).
const DF_LEFT = parseReport(REPORT_TEXT
  .replace(/(\|---\|---\|---\|---\|\n)(\| \d [^\n]*\n)+/, (_, line) => line + Array.from({ length: 11 }, (_, i) => `| ${i + 1} | Ask ${i + 1} | ${[4, 9].includes(i + 1) ? 'not verified' : 'done and checked'} | seen |\n`).join(''))
  .replace(/(\| Lint [^\n]*\n)/, '$1| Types | `tsc` | pass | 5 s |\n| Pack | `npm pack` | pass | 2 s |\n| Windows | `npm run win` | on CI | |\n'));
export const DONE_4 = running({ state: 'finished', sessions: sessions(4) });
export const LAND = { kind: 'land' };
export const landedRow = (over = {}) => ({ piece: DP, title: 'Export CSV', landing: { state: 'landed', by: 'merge', into: 'main' }, items: 0, ...over });
export const other = (title, landing, over = {}) => ({ piece: `2026-12-21-${title.toLowerCase()}`, title, landing, items: 0, ...over });
export const IMPORT = other('Import', { state: 'not landed', why: 'a conflict in src/read.ts' });
export const NOT_DONE = { state: 'kept', why: 'ask 2 is not done' };
/** A plan of the phases `names`, each with its mark behind it. */
export const phased = (text, names) => text.replace(/## Phases[^]*?(?=\n## )/, `## Phases\n\n${names.map((name, i) => `### Phase ${i + 1}: ${name}`).join('\n\n')}\n`);
export const ITEMS = [{ n: 1, dropped: null, affects: { phases: [5, 6], asks: [] } }];
export const STUCK = withItems(parsePlan(phased(titled(D1), ['Order row type (done)', 'Column mapping (done)', 'Write the file (done)', 'Delete the old exports (deferred 1)', 'Tidy the store', 'Report the size'])), ITEMS);
export const LEFT_OUT = parsePlan(phased(titled(D1), ['Order row type (done)', 'Column mapping (done)', 'Write the file (done)', 'Delete the old exports (deferred 1, 2)']));

// ---- What Plans is given, by the key of the picture ----

const onShow = (text, over = {}) => ({ plan: parsePlan(text), path: PATH, note: null, error: null, last: null, now: NOW, ...over });
const OFFER = { run: 'offer' };
const RESUME = { note: NOTE, noteEnd: 'main' };
const USED = { note: NOTE, noteEnd: 'used' };
const NO_KEY = 'Phase 3 needs the staging S3 key, which is not in this checkout.';
const stopped = (over, seen) => running({ state: 'stopped', ...over }, seen);
const inFolder = D1.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Worktree:** .claude/worktrees/export-csv');
const elsewhere = over => onShow(WT_TEXT, { path: WT_PATH, stands: 'elsewhere', now: local(13, 0), ...over });
const inBackground = record => elsewhere({ worktree: { kind: 'run', record: { sessions: [{}, {}], planned: 3, ...record }, id: BG, now: local(13, 0) } });
const landed = over => onShow(DF_TEXT, { path: DF_PATH, run: DONE_4, report: DF_CLEAN, reportPath: placeOf(DF_PATH).report, ...over });
const CONFLICT = { state: 'not landed', why: 'main has a conflict in src/export.ts', isMendable: true };
const REFUSED = 'session 7c1d0e2a is landing a plan in this checkout, since 14:02. Press again to land all the same.';
const noteOf = (n, step) => ({ n, date: '2026-12-22', next: step, step, done: 1, notVerified: 0, gaps: 0 });

const EXPORT = ['Read the settings', 'Map the columns', 'Parse the order query', 'Write the CSV writer', 'Upload to the test account', 'Settings screen', 'Export button'];
const NURSERY = Array.from({ length: 24 }, (_, i) => `Step ${i + 1}`);
NURSERY.splice(8, 7, 'Cut the wardrobe sheets', 'Name the joints', 'Pack the shared skeleton', 'Normalize every garment against the shared skeleton and check it', 'Render the catalogue', 'Weigh the previews', 'Write the manifest');
const doneTo = (names, n) => names.map((name, i) => (i < n ? `${name} (done)` : name));
const exportCsv = (n, over) => onShow(phased(titled(D1), doneTo(EXPORT, n)), { path: DF_PATH, ...over });

/** What Plans and `statusOf` are given for each state with a plan on show; two where the picture has two. */
export const PLANS = {
  M1: exportCsv(3, { run: running({ planned: 4 }), note: noteOf(2, 'Phase 4, write the CSV writer’s test'), noteEnd: 'used' }),
  M2: exportCsv(4, { run: stopped({ kind: 'session', reason: 'Sign in to the test account, then Go on' }), note: noteOf(2, 'Phase 5, upload to the test account'), noteEnd: 'main' }),
  M3: exportCsv(5, { ...OFFER, note: noteOf(3, 'Phase 6, build the settings screen'), noteEnd: 'main' }),
  M4: exportCsv(7, { run: DONE_4, landing: { state: 'kept', why: 'asks 4 and 9 are not done' }, land: LAND, deferred: { own: 2, items: 2, plans: 1 }, report: DF_LEFT }),
  M8: onShow(phased(titled(D1, 'Rebuild the nursery character pipeline and its shared wardrobe assets'), doneTo(NURSERY, 11)), { run: running({ planned: 14, sessions: sessions(9) }), note: noteOf(9, 'Phase 12, normalize every garment against the shared skeleton'), noteEnd: 'used' }),
  X1: onShow(D1, { ...USED, run: running(), waits: { what: '2 agents', by: local(14, 19) + 1 }, now: local(13, 0) }),
  X2: onShow(D1, { ...USED, run: running({}, { retryAt: NOW + 5 * 60_000 }) }),
  X3: onShow(D1, { ...RESUME, ...OFFER, startsAfter: 'plan mode' }),
  X4: onShow(D1.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Run:** auto run in Codex since 2026-12-21 14:02'), { ...RESUME, ...OFFER, now: local(15, 0) }),
  X11: onShow(D1, { run: running() }),
  X13: onShow(D1, { ...RESUME, ...OFFER }),
  X14: onShow(D3a, { landing: { state: 'kept', why: 'the gate "Windows": not run: no such machine here' }, land: LAND, report: DF_DOUBT, reportPath: VERIFY_PATH }),
  X15: onShow(D3a, { landing: CONFLICT, land: LAND, report: DF_CLEAN, reportPath: VERIFY_PATH }),
  X16: onShow(D1, { ...RESUME, ...OFFER, deferred: { own: 0, items: 4, plans: 2 } }),
  X19: onShow(D1, { note: NOTE, isNoteStale: true, ...OFFER }),
  P1: onShow(PARALLEL, { path: 'docs/dforge/plans/2026-12-14-export-formats.md' }),
  P2: onShow(HALF, { note: NOTE, isLeft: true }),
  P2r: onShow(HALF, { ...RESUME, isLeft: true }),
  P2s: onShow(HALF, { note: NOTE, isLeft: true, worker: '3f00a668' }),
  P3: onShow(inFolder, { stands: 'elsewhere' }),
  P3b: onShow(inFolder, { stands: 'gone' }),
  U1: onShow(builtOn('feat/gamed-studio'), { path: STUDIO, stands: 'elsewhere' }),
  U2: onShow(builtOn('dforge/2026-12-17-1905-studio-roadmap', '.claude/worktrees/2026-12-17-1905-studio-roadmap'), { path: STUDIO, stands: 'elsewhere' }),
  P4: onShow(closedAs(D3a, '2026-12-14 — accepted with 1 gap'), { ...VERIFIED, run: stopped({ kind: 'closed' }) }),
  P4b: onShow(closedAs(D1, '2026-12-15 — superseded by the importer rework and never built past phase 2')),
  P4c: onShow(closedAs(D3a, '2026-12-14 — accepted with 1 gap'), { ...VERIFIED, run: running({}, { isElsewhere: true }) }),
  V1: onShow(D3a, { report: ON_CI, reportPath: VERIFY_PATH }),
  C2: onShow(D1, { ...RESUME, ...OFFER }),
  C3: onShow(D1, { ...RESUME, ...OFFER }),
  C3u: onShow(D1u, { ...RESUME, ...OFFER }),
  C3b: onShow(D3a, OFFER),
  C3m: onShow(HALF),
  C4: onShow(D3a, { report: FAILED_GATE, reportPath: VERIFY_PATH }),
  C4b: onShow(D3a, { report: DF_RED, reportPath: VERIFY_PATH, land: LAND }),
  C4c: onShow(D3a, { report: parseReport(REPORT_TEXT.replace('| not verified |', '| done and checked |').replace(/\n\| 6 \|[^\n]*/, '')), reportPath: VERIFY_PATH }),
  C4d: onShow(D3a, { report: { error: 'No "## Asked items" table' }, reportPath: VERIFY_PATH }),
  C5: [onShow(D1u, { ...RESUME, ...OFFER }), onShow(D5, { path: 'docs/dforge/plans/2026-11-02-importer.md' })],
  C5s: onShow(PROSE, OFFER),
  C6: onShow(D1, { plan: null, error: 'unreadable', last: parsePlan(D1) }),
  C10: onShow(D4, { ...OFFER, path: 'docs/dforge/plans/2026-12-01-importer-rework.md' }),
  C10b: onShow(THIRTY, OFFER),
  H1: onShow(D1, { ...OFFER, note: NOTE_3, noteEnd: 'main' }),
  H1b: onShow(D1, { ...OFFER, note: NOTE_3, noteEnd: 'main' }),
  H1c: onShow(D1, OFFER),
  H1d: onShow(D1, { ...OFFER, note: NOTE_3, noteEnd: 'here' }),
  H3: onShow(D3a, { report: FAILED_GATE, reportPath: VERIFY_PATH }),
  R1: onShow(D1, { ...RESUME, ...OFFER }),
  R1b: onShow(D1u, OFFER),
  R1c: onShow(D3a, OFFER),
  R3: onShow(D1, { ...USED, run: running(), choices: chosen(1) }),
  R3b: onShow(D1, { ...USED, run: running({ planned: 12, cap: 15, sessions: sessions(14) }), choices: chosen(11) }),
  R3c: onShow(D1, { ...USED, run: running() }),
  R4: onShow(D1, { ...USED, run: running({ state: 'waiting', waitingFor: 'permission prompt' }) }),
  R4b: onShow(D1, { ...USED, run: running({ state: 'waiting', waitingFor: 'you' }) }),
  R5: onShow(D1, { ...RESUME, run: stopped({ kind: 'session', reason: NO_KEY }) }),
  R5a: onShow(D1, { ...RESUME, run: stopped({ kind: 'session', reason: REASON }), choices: chosen(11) }),
  R5b: onShow(D1, { ...RESUME, run: stopped({ kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000 }) }),
  R5c: onShow(D1, { ...RESUME, run: stopped({ kind: 'owner' }, { isTurnRunning: true }) }),
  R5d: onShow(D1, { ...RESUME, run: stopped({ kind: 'session', reason: NO_KEY, then: 'docs/dforge/work/2026-12-18-0900-next/plan.md' }), then: 'Next plan' }),
  R5e: onShow(D1, { ...USED, run: stopped({ kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000, auto: true }) }),
  R5f: onShow(D1, { ...RESUME, run: stopped({ kind: 'note', reason: 'the next step', did: [did('retry', 130), did('retry', 125), did('retry', 110), did('mend', 4), did('stop', 2, { kind: 'note', why: 'the next step' })] }) }),
  R5g: onShow(D1, { ...RESUME, run: stopped({ kind: 'limit', limit: 'five_hour', resetsAt: NOW - 180 * 60_000, did: [did('nudge', 400), did('stop', 300, { kind: 'limit' }), did('refused', 180, { why: CHANGED })] }) }),
  R6: onShow(D3a, { ...VERIFIED, run: running({ state: 'finished', sessions: sessions(3) }), choices: chosen(2) }),
  R6b: onShow(D3a, { ...VERIFIED, run: running({ state: 'finished', sessions: sessions(14) }), choices: chosen(5) }),
  R7: onShow(D1, { ...USED, run: running({}, { isElsewhere: true }) }),
  R8: onShow(D1, { ...RESUME, run: stopped({ kind: 'session', reason: NO_KEY }, { isAside: true }) }),
  WT1: inBackground({ state: 'running' }),
  WT1b: inBackground({ state: 'waiting', waitingFor: 'permission prompt' }),
  WT1c: inBackground({ state: 'stopped', kind: 'limit', limit: 'five_hour', auto: true, resetsAt: local(14, 0) }),
  WT1d: elsewhere({ worktree: { kind: 'session', id: BG } }),
  WT1e: elsewhere({ worktree: { kind: 'none' } }),
  WT1f: inBackground({ state: 'stopped', kind: 'session', reason: 'a request failed twice' }),
  WT1g: elsewhere({ worktree: { kind: 'unlisted' } }),
  WT1h: elsewhere({ worktree: { kind: 'starting' } }),
  WT1i: elsewhere({ worktree: { kind: 'none', said: 'Background session not started: error: not logged in.' } }),
  WT2: onShow(WT_TEXT, { path: WT_PATH, report: CLEAN_REPORT, reportPath: placeOf(WT_PATH).report, land: LAND }),
  WT2b: elsewhere({ worktree: CHECKED, land: LAND }),
  WT2c: elsewhere({ worktree: CHECKED, land: { ...LAND, refusal: REFUSED } }),
  WT2d: elsewhere({ worktree: CHECKED, land: { ...LAND, refusal: 'the main checkout has 2 uncommitted changes: src/a.mjs, README.md.' } }),
  WT2e: onShow(WT_TEXT, { path: WT_PATH, report: FAILED_GATE, reportPath: placeOf(WT_PATH).report, land: LAND }),
  WT2f: elsewhere({ worktree: CHECKED, land: { kind: 'pull request' } }),
  DF1c: onShow(titled(D1, 'Import'), { ...RESUME, ...OFFER, path: DF_PATH }),
  DF2: landed({ report: DF_GAP, landing: NOT_DONE, land: LAND, deferred: { own: 2, items: 2, plans: 1 } }),
  DF2b: landed({ report: DF_GAP, landing: NOT_DONE, land: LAND }),
  DF2c: landed({ landing: { state: 'kept', why: 'no review on record' }, land: LAND }),
  DF3: landed({ landing: { state: 'landing', by: 'merge', into: 'main' } }),
  DF3b: landed({ landing: { state: 'asked', by: 'merge', into: 'main' } }),
  DF3c: landed({ landing: { state: 'waiting', why: 'session 4bdef421 is landing here' } }),
  DF4: landed({ landing: { state: 'moved', by: 'merge', into: 'main' } }),
  DF5: landed({ report: DF_CI, land: { kind: 'pull request' } }),
  DF5b: landed({ report: DF_CI, land: { kind: 'pull request', isSending: true } }),
  DF5c: landed({ report: DF_CI, land: { kind: 'pull request', isUnopened: true } }),
  DF6: landed({ landing: CONFLICT, land: LAND }),
  DF6b: landed({ landing: CONFLICT, land: { ...LAND, refusal: REFUSED } }),
  DF6c: landed({ landing: { state: 'not landed', why: 'you stopped it' }, land: LAND }),
  DF6d: landed({ landing: CONFLICT, land: { ...LAND, refusal: 'the main checkout has 2 uncommitted changes.', isSending: true } }),
  DF6e: landed({ landing: CONFLICT, land: LAND }),
  DF7: landed({ report: DF_RED, landing: { state: 'open', why: 'the gate "Unit" failed' } }),
  DF9: onShow(D1, { plan: STUCK, path: DF_PATH, run: stopped({ kind: 'stuck', reason: stuckWords(stuckOf(STUCK.phases)) }), deferred: { own: 1, items: 1, plans: 1 } }),
  DF9b: onShow(D1, { ...OFFER, plan: LEFT_OUT, path: DF_PATH, deferred: { own: 2, items: 2, plans: 1 } }),
};

// ---- What the card above the input is given besides ----

const M = 1_000_000;
const track = (ahead, behind) => ({ upstream: 'origin/main', ahead, behind, isGone: false });
const onBranch = (branch, ahead, behind) => ({ name: 'acme/orders', branch, track: track(ahead, behind) });
/** The session of a picture that says nothing else of it. */
const SESSION = { account: ACCOUNT, engine: ENGINE, hasReply: true, context: { tokens: 240_000, window: M }, effective: 50, repo: onBranch('main', 2, 5) };
const at = (tokens, effective = 50, window = M) => ({ context: { tokens: tokens * 1000, window }, effective });
const limits = (h5, d7) => ({ limits: [{ kind: 'five_hour', percent: h5, resetsAt: NOW + 5_880_000 }, { kind: 'seven_day', percent: d7, resetsAt: NOW + 300_000_000 }] });
const hand = over => ({ hand: { words: null, isWriting: false, lacks: null, hasButton: true, ...over } });
const due = words => hand({ words });
const WRITING = hand({ isWriting: true, hasButton: false });
const lacks = words => hand({ lacks: words });
const sends = (text, over = {}) => ({ next: { text, isAsking: false, canResume: true, ...over } });
/** What the session waits for (waitingOf): its counts, then the longest by its name. */
const waits = (counts, name, age, kind = counts[0][0]) => ({ waiting: { counts, kept: 0, shown: [{ kind, name, age }] } });
const listed = notes => ({ notes: notes.map(({ name, step }) => ({ name, step })) });
const PHONE = 'look at the file on a phone';
const EXPORTS = 'delete the old exports';
const KEY = 'the store key';
const THREE = { deferred: { items: 3, plans: 2 }, left: [PHONE, EXPORTS, KEY] };
const LANDED = landedRow();
const KEPT = landedRow({ landing: { state: 'left' } });

const mock = (k, h5, d7, over = {}) => ({ account: accountOf('you@example.com'), ...limits(h5, d7), ...at(k, 35), ...over });
const M1 = mock(212, 62, 38, waits([['agent', 1], ['shell', 1]], 'Run the export tests', '4m10s', 'shell'));
const M8 = mock(338, 96, 91, waits([['agent', 4], ['shell', 3]], 'Compare every garment with its sheet at full size', '1h12m', 'shell'));
const BUSY = { shown: PLANS.C3m };
const NONE = at(96);

/** What the card of a state is given besides its plan and SESSION; `shown`: another state's plan. */
const BESIDE = {
  M1,
  M1w: { ...M1, shown: PLANS.M1, repo: onBranch(`dforge/${WP.replace('12-21', '12-20')}`, 2, 5) },
  M2: mock(268, 71, 40),
  M3: mock(354, 48, 41),
  M4: mock(96, 30, 44, { items: ['try it on a phone', 'pick the file name'] }),
  M5: mock(38, 22, 45, { notes: [{ name: 'Export CSV', step: 'phase 6, build the settings screen' }, { name: 'Nursery characters', step: 'write the design from the talk' }] }),
  M6: mock(41, 12, 44, { designs: 1, deferred: { items: 4, plans: 2 } }),
  M7: mock(392, 33, 46, due('handoff due')),
  M8,
  M8w: { ...M8, shown: PLANS.M8, repo: onBranch(`dforge/${WP.replace('12-21', '12-20')}`, 2, 5) },
  X5: { ...at(41), designs: 5 },
  X11: { maxRows: 3 },
  X12: { shown: PLANS.X11, maxRows: 1 },
  X13: at(560),
  X16: { deferred: { items: 4, plans: 2 }, designs: 2 },
  X19: at(490),
  X20: { fails: 'reading', account: null, engine: null, limits: [], hasReply: false, context: null, repo: null },
  X21: { shown: PLANS.X1, hidden: ['account', 'context', 'repo'] },
  B2: { shown: PLANS.C2, ...limits(90, 96) },
  B6: { shown: PLANS.C2, limits: [{ kind: 'five_hour', percent: 95, resetsAt: NOW - 3 * HOUR }, { kind: 'seven_day', percent: 41, resetsAt: NOW + 4 * DAY }] },
  B7: { fails: 'broken' },
  W1: { ...BUSY, ...waits([['shell', 1]], 'Run every suite', '3m20s') },
  W2: { ...BUSY, ...waits([['agent', 2], ['shell', 1]], 'Build phase 3', '6m05s') },
  W3: { ...BUSY, ...waits([['agent', 4], ['shell', 5]], 'Bring the integration stack up and run it to its end', '1h12m', 'shell') },
  W4: { ...BUSY, ...waits([['shell', 1]], 'Run every suite', '1h02m') },
  W5: { ...BUSY, ...waits([['agent', 1], ['shell', 1]], 'Build phase 3', '2h40m') },
  W6: { ...BUSY, ...waits([['agent', 1]], 'Build phase 3', '1h02m') },
  P5: at(41),
  C1: { context: null, limits: [], hasReply: false, repo: onBranch('main', 0, 0) },
  C2: { ...at(380), repo: onBranch('feat/export-csv', 3, 5) },
  C3: { ...at(450, 40), ...due('hand off after phase 3') },
  C3m: { ...at(560), ...due('hand off after phase 3') },
  C3w: { shown: PLANS.C2, ...at(120, 75, 200_000) },
  C5: { shown: PLANS.C5[1] },
  C7: { shown: PLANS.C2, account: accountFrom({ numStartups: 3 }, 'D:\\work\\.claude-api\\', 'C:/Users/dev'), engine: { model: 'claude-sonnet-5-5', effort: 'medium' }, limits: [{ kind: 'spend_limit', percent: 64, resetsAt: null }] },
  C10: { repo: onBranch('feature/a-very-long-branch-name-for-the-importer-rework', 12, 1043) },
  O1: { shown: PLANS.H1c, ...at(610), ...due('hand off now, inside phase 3') },
  O2: { shown: PLANS.C3b, ...at(560), ...due('hand off before Verify') },
  O3: { ...at(560), ...due('handoff due') },
  O4: { shown: PLANS.H1c, ...at(560), ...WRITING },
  O4b: { ...at(560), ...WRITING },
  O5: { shown: PLANS.H1c, ...at(560), ...lacks('hooks/run.mjs, the next step') },
  O5b: { ...at(560), ...lacks('your asks') },
  H2: { ...at(38), ...listed(LISTED) },
  H2c: { ...at(38), ...listed(LISTED.slice(2, 3)) },
  H3: sends(PLAN_NEXT, { isAsking: true }),
  H3b: sends('Close docs/dforge/plans/2026-12-10-export-csv.md: accepted.', { canResume: false }),
  DF1: { ...NONE, landings: [LANDED] },
  DF1b: { ...NONE, landings: [LANDED], deferred: { items: 1, plans: 1 }, left: [PHONE] },
  DF1c: { landings: [LANDED] },
  DF2: { items: [PHONE, EXPORTS] },
  DF5c: { landings: [other('Prices', { state: 'pull request', isUnopened: true })] },
  DF6: { landings: [IMPORT] },
  DF6d: { landings: [IMPORT] },
  DF6e: { landings: [{ ...IMPORT, isSending: true }] },
  DF8: { ...NONE, landings: [KEPT] },
  DF9: { deferred: { items: 1, plans: 1 } },
  DF9b: { items: [EXPORTS, PHONE] },
  DF10: { ...NONE, ...THREE },
  DF12: { ...NONE, ...THREE },
  DF12b: { ...NONE, ...THREE, landings: [LANDED, other('Prices', { state: 'pull request' }), other('Orders', NOT_DONE), KEPT, IMPORT] },
};
// Drawn in the pane alone.
const NO_CARD = ['C3u', 'C3b', 'R3c'];
/** By the key of the picture, for each state with a card above the input: the `facts` that `glanceOf` is given, and the rows that the band leaves the card. */
export const CARDS = Object.fromEntries([...new Set([...Object.keys(PLANS), ...Object.keys(BESIDE)])].filter(key => !NO_CARD.includes(key)).map(key => {
  const { maxRows = 6, shown = PLANS[key] ?? null, ...over } = BESIDE[key] ?? {};
  const now = shown?.now ?? NOW;
  return [key, { maxRows, facts: { ...SESSION, limits: LIMITS_2.map(one => ({ ...one, resetsAt: one.resetsAt - NOW + now })), shown, now, ...over } }];
}));
