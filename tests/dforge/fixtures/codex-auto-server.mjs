// Local protocol fixture. No model, network or real Codex process is used.
import readline from 'node:readline';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const mode = process.env.DFORGE_AUTO_TEST_MODE || 'journey';
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let thread = '', turn = '', turns = 0, threads = 0, pending = false;
const log = message => { if (process.env.DFORGE_AUTO_TEST_LOG) fs.appendFileSync(process.env.DFORGE_AUTO_TEST_LOG, JSON.stringify(message) + '\n'); };
const historyFile = process.env.DFORGE_AUTO_TEST_LOG + '.history';
const history = fs.existsSync(historyFile) ? JSON.parse(fs.readFileSync(historyFile)) : {};
const persist = () => fs.writeFileSync(historyFile, JSON.stringify(history));
function complete(status = 'completed') {
  let state = 'complete';
  if (mode === 'stall' || (turns === 1 && ['journey', 'async', 'switch-branch'].includes(mode))) state = 'continue';
  if ((mode === 'journey' && turns === 2) || (mode.startsWith('spec-') && turns === 1)) state = 'handoff';
  const result = { status: state, summary: mode === 'stall' ? 'same' : `step ${turns}`, next: state === 'complete' ? '' : 'continue approved plan', verification: state === 'complete' ? 'fixture checks passed' : '' };
  if (mode === 'spec-handoff' && turns === 1) result.planFile = 'created-plan.md';
  if (mode === 'oversized') result.summary = 'x'.repeat(1100000);
  if (mode === 'removed') fs.rmSync(process.cwd(), { recursive: true, force: true });
  const item = { type: 'agentMessage', text: mode === 'malformed' ? 'not json' : JSON.stringify(result) };
  Object.assign(history[thread].at(-1), { items: [item], status });
  persist();
  send({ method: 'item/completed', params: { threadId: thread, turnId: turn, item } });
  send({ method: 'turn/completed', params: { threadId: thread, turn: { id: turn, status, error: status === 'failed' ? { message: 'fixture failure' } : null } } });
}
readline.createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line); log(msg);
  if (['approval', 'question', 'files'].includes(msg.id)) { pending = false; complete(); return; }
  const reply = result => send({ id: msg.id, result });
  if (msg.method === 'initialize') { log({ fixtureScratch: process.env.DFORGE_CODEX_REVIEW_SCRATCH }); reply({ userAgent: 'fixture' }); }
  else if (['thread/start', 'thread/resume', 'thread/read'].includes(msg.method)) {
    thread = msg.params.threadId || `fixture-thread-${process.pid}-${++threads}`;
    history[thread] ??= [];
    reply({ thread: { id: thread, turns: mode === 'paged-history' ? [] : history[thread] } });
  } else if (msg.method === 'thread/turns/list') {
    reply({ data: [...history[thread]].reverse(), nextCursor: null });
  } else if (msg.method === 'turn/start') {
    turns++; turn = `turn-${history[thread].length + 1}`;
    history[thread].push({ id: turn, status: 'inProgress', items: [{ type: 'userMessage', content: msg.params.input }] }); persist();
    if (mode === 'lost-start-reply') {
      const last = history[thread].at(-1);
      last.status = 'completed';
      last.items.push({ type: 'agentMessage', text: JSON.stringify({ status: 'complete', summary: 'finished before reply', next: '', verification: 'durable result' }) });
      persist(); process.exit(7);
    }
    reply({ turn: { id: turn, status: 'inProgress' } });
    if (mode === 'crash') process.exit(7);
    else if (['lost-completion', 'lost-cleanup', 'lost-blocked', 'lost-continue-switch'].includes(mode)) {
      const recovered = mode === 'lost-blocked'
        ? { status: 'blocked', summary: 'requires target', next: 'Which deployment target?', verification: '' }
        : { status: 'complete', summary: 'already finished', next: '', verification: 'persisted verification' };
      if (mode === 'lost-continue-switch') {
        execFileSync('git', ['switch', '-qc', 'other']);
        Object.assign(recovered, { status: 'continue', next: 'continue on the changed branch' });
      }
      if (mode === 'lost-cleanup') fs.rmSync(process.cwd(), { recursive: true, force: true });
      Object.assign(history[thread].at(-1), { status: 'completed', items: [{ type: 'agentMessage', text: JSON.stringify(recovered) }] });
      persist(); process.exit(7);
    } else if (mode === 'eof') { complete(); process.stdout.end(() => process.exit(0)); }
    else if (['async', 'resolved-question', 'completed-question'].includes(mode) && turns === 1) {
      send({ id: 'question', method: 'item/tool/requestUserInput', params: { itemId: 'q', threadId: thread, turnId: turn, isBlocking: mode !== 'async', questions: [{ id: 'choice', header: 'Target', question: 'Which target?', options: [] }] } });
      if (mode === 'async') {
        send({ id: 'second-question', method: 'item/tool/requestUserInput', params: { itemId: 'q2', threadId: thread, turnId: turn, isBlocking: false, questions: [{ id: 'region', header: 'Region', question: 'Which region?', options: [] }] } });
      }
      if (mode !== 'completed-question') send({ method: 'serverRequest/resolved', params: { threadId: thread, requestId: 'question' } });
      complete();
    } else if (['switch-branch', 'switch-and-finish'].includes(mode) && turns === 1) {
      execFileSync('git', ['switch', '-qc', 'other']);
      complete();
    } else if (mode === 'files') {
      send({ method: 'item/started', params: { threadId: 'review-child', turnId: 'child-turn', item: { id: 'patch-1', type: 'fileChange', changes: [{ path: '/protected/example', kind: { type: 'update' }, diff: '+proposed change' }] } } });
      send({ id: 'files', method: 'item/fileChange/requestApproval', params: { threadId: 'review-child', turnId: 'child-turn', itemId: 'patch-1', reason: 'proposed edit', grantRoot: '/protected' } });
    } else if (mode === 'approval' || mode === 'question') {
      pending = true;
      send({ id: mode, method: mode === 'approval' ? 'item/commandExecution/requestApproval' : 'item/tool/requestUserInput', params: { threadId: thread, turnId: turn, command: 'fixture command', isBlocking: true, itemId: 'question-item', questions: mode === 'question' ? [{ id: 'choice', header: 'Choice', question: 'Which option?', options: [] }] : undefined } });
    } else if (mode !== 'hang') setTimeout(() => complete(mode === 'failed' ? 'failed' : 'completed'), 10);
  } else if (msg.method === 'turn/interrupt') {
    reply({}); pending = false;
    if (history[thread].at(-1)?.status === 'inProgress') complete('interrupted');
  }
});
