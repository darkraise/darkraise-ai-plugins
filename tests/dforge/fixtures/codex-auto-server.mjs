// Local protocol fixture. No model, network or real Codex process is used.
import readline from 'node:readline';
import fs from 'node:fs';
const mode = process.env.DFORGE_AUTO_TEST_MODE || 'journey';
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let thread = '', turn = '', turns = 0, threads = 0, pending = false;
const log = message => { if (process.env.DFORGE_AUTO_TEST_LOG) fs.appendFileSync(process.env.DFORGE_AUTO_TEST_LOG, JSON.stringify(message) + '\n'); };
function complete(status = 'completed') {
  let state = mode === 'stall' ? 'continue' : mode === 'journey' && turns < 3 ? (turns === 1 ? 'continue' : 'handoff') : 'complete';
  const result = { status: state, summary: mode === 'stall' ? 'same' : `step ${turns}`, next: state === 'complete' ? '' : 'continue approved plan', verification: state === 'complete' ? 'fixture checks passed' : '' };
  if (mode === 'oversized') result.summary = 'x'.repeat(1100000);
  if (mode === 'removed') fs.rmSync(process.cwd(), { recursive: true, force: true });
  send({ method: 'item/completed', params: { threadId: thread, turnId: turn, item: { type: 'agentMessage', text: mode === 'malformed' ? 'not json' : JSON.stringify(result) } } });
  send({ method: 'turn/completed', params: { threadId: thread, turn: { id: turn, status, error: status === 'failed' ? { message: 'fixture failure' } : null } } });
}
readline.createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line); log(msg);
  if (['approval', 'question', 'files'].includes(msg.id)) { pending = false; complete(); return; }
  const reply = result => send({ id: msg.id, result });
  if (msg.method === 'initialize') reply({ userAgent: 'fixture' });
  else if (msg.method === 'thread/start' || msg.method === 'thread/resume') {
    thread = msg.params.threadId || `fixture-thread-${++threads}`; reply({ thread: { id: thread } });
  } else if (msg.method === 'turn/start') {
    turns++; turn = `turn-${turns}`; reply({ turn: { id: turn, status: 'inProgress' } });
    if (mode === 'crash') process.exit(7);
    else if (mode === 'files') {
      send({ method: 'item/started', params: { threadId: 'review-child', turnId: 'child-turn', item: { id: 'patch-1', type: 'fileChange', changes: [{ path: '/protected/example', kind: { type: 'update' }, diff: '+proposed change' }] } } });
      send({ id: 'files', method: 'item/fileChange/requestApproval', params: { threadId: 'review-child', turnId: 'child-turn', itemId: 'patch-1', reason: 'proposed edit', grantRoot: '/protected' } });
    } else if (mode === 'approval' || mode === 'question') {
      pending = true;
      send({ id: mode, method: mode === 'approval' ? 'item/commandExecution/requestApproval' : 'item/tool/requestUserInput', params: { threadId: thread, turnId: turn, command: 'fixture command', questions: mode === 'question' ? [{ id: 'choice', header: 'Choice', question: 'Which option?', options: [] }] : undefined } });
    } else if (mode !== 'hang') setTimeout(() => complete(mode === 'failed' ? 'failed' : 'completed'), 10);
  } else if (msg.method === 'turn/interrupt') { reply({}); pending = false; complete('interrupted'); }
});
