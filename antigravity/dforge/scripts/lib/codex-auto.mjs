import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { facts } from './core/git.mjs';
import { spawnFound } from './core/paths.mjs';
import { planHeaderLine, planPrimaryRoot, dforgeDocsRoot, dforgeStoresInit } from './core/plan.mjs';
import { acquireLock } from './darkmem-mirror.mjs';
import { directory, read, write, change, alive } from './codex-store.mjs';
import { resolveCodex } from './codex-config.mjs';
import { CodexRpc } from './codex-rpc.mjs';

const self = fileURLToPath(import.meta.url);
const plugin = path.resolve(path.dirname(self), '../..');
const terminal = ['complete', 'stopped'];
const resultSchema = {
  type: 'object', additionalProperties: false,
  properties: { status: { type: 'string', enum: ['continue', 'handoff', 'blocked', 'complete'] },
    summary: { type: 'string' }, next: { type: 'string' }, verification: { type: 'string' } },
  required: ['status', 'summary', 'next', 'verification'],
};
const usage = 'codex-auto start --spec FILE|--plan FILE --isolation current|separate --finish keep|wait|merge|pr [--foreground] | status [ID] | pause ID | stop ID | resume ID [--plan FILE] [--message TEXT] [--foreground] | respond ID --request REQUEST_ID --response-file FILE';

function context() {
  const repo = facts(process.cwd());
  if (!repo) throw new Error('run inside a Git checkout');
  const primary = planPrimaryRoot(repo.top);
  // The model's workspace must never include its own approval channel.
  const home = fs.realpathSync(process.env.HOME || os.homedir());
  const relative = path.relative(repo.top, home);
  if (!relative || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) && relative !== '..')) throw new Error('controller storage must be outside the worker checkout; use a checkout below your home directory');
  const key = crypto.createHash('sha256').update(primary).digest('hex').slice(0, 24);
  let base = home;
  for (const part of ['.dforge', 'codex-runs', key]) {
    base = path.join(base, part);
    if (fs.lstatSync(base, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink ${base}`);
  }
  return { repo, primary, home, key, base };
}
function runFile(base, id) {
  if (!/^[a-f0-9]{24}$/.test(id ?? '')) throw new Error('invalid run ID');
  const dir = path.join(base, id);
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('run directory is a symlink');
  return path.join(dir, 'state.json');
}
function load(file) {
  const state = read(file);
  if (!state || state.version !== 1 || typeof state.cwd !== 'string') throw new Error('run record missing or invalid');
  return state;
}
function live(state) { return state.host === os.hostname() && alive(state.pid); }
function shown(file) {
  const state = load(file);
  const workerAlive = live(state);
  const starting = state.status === 'starting' && Date.now() - Date.parse(state.updatedAt) < 30000;
  const needsAnswer = answerRequired(state);
  const resume = state.finishReview && !needsAnswer ? `Review the recorded finish in thread ${state.threadId} against the answer in resumeMessage` : `codex-auto resume ${state.id}${state.awaitingPlan ? ' --plan FILE' : ''}${needsAnswer ? ' --message "ANSWER"' : ''}`;
  const pending = workerAlive && state.status === 'waiting' && !state.control ? state.pending : null;
  return { ...state, pending, workerAlive, stateFile: file,
    nextAction: terminal.includes(state.status) ? 'none' : state.rejectedTurn ? `Review rejected turn ${state.rejectedTurn} in thread ${state.threadId}` : pending ? `codex-auto respond ${state.id} --request ${pending.token} --response-file RESPONSE.json`
      : workerAlive || starting ? `codex-auto status ${state.id}` : resume };
}
function guard(cwd) {
  const result = spawnFound(process.execPath, [path.join(plugin, 'scripts/workflow-guard.mjs'), '--host', 'codex', '--self', 'dforge'], { cwd, encoding: 'utf8', timeout: 10000 });
  if (result.error || result.status !== 0) throw new Error(`workflow guard: ${result.stderr || result.stdout || result.error?.message}`);
}
function options(args, names) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (!names.includes(name) || Object.hasOwn(result, name)) throw new Error(usage);
    result[name] = name === '--foreground' ? true : args[++i];
    if (result[name] === undefined) throw new Error(usage);
  }
  return result;
}
function within(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}
function physicalPath(target) {
  if (fs.existsSync(target)) return fs.realpathSync(target);
  const parent = path.dirname(target);
  return parent === target ? target : path.join(physicalPath(parent), path.basename(target));
}
function checkWritableRoots(roots, base) {
  const controllers = physicalPath(path.dirname(base));
  for (const target of roots) {
    const root = physicalPath(target);
    if (within(root, controllers) || within(controllers, root)) throw new Error('controller storage overlaps a worker writable root');
  }
}
function reviewScratch(home, key, id, writableRoots) {
  const dir = directory(home, 'codex-review', key, id);
  if (writableRoots.some(root => within(root, dir) || within(dir, root))) throw new Error('review scratch overlaps the worker checkout or a workflow store');
  return dir;
}
function artifact(cwd, docs, file) {
  const target = fs.realpathSync(path.resolve(cwd, file));
  const roots = [cwd];
  if (fs.existsSync(docs)) roots.push(fs.realpathSync(docs));
  if (!roots.some(root => within(root, target)) || !fs.statSync(target).isFile()) throw new Error('spec/plan must be a file inside this checkout or its configured docs root');
  return target;
}
function executionPair(config, planFile, requirePair = false) {
  const header = planFile && planHeaderLine(planFile, 'Execution');
  const pair = header && /^\*\*Execution:\*\*\s+inline\s+(?:—|–|--?)\s+`?codex ([a-z0-9.-]+) \/ ([a-z]+)`?\s+(?:—|–|--?)\s+.+/.exec(header);
  if ((header || requirePair) && !pair) throw new Error('expected an inline native Codex Execution pair in the plan header');
  return { model: config.model || pair?.[1] || null, effort: config.effort !== 'inherit' ? config.effort : pair?.[2] || null,
    modelSource: config.model ? 'config' : pair ? 'plan' : 'host',
    effortSource: config.effort !== 'inherit' ? 'config' : pair ? 'plan' : 'host' };
}
function unresolvedQuestions(state) {
  if (state.openQuestions) return state.openQuestions;
  // Older live records kept only their current RPC request.
  if (state.pending?.method === 'item/tool/requestUserInput') return [state.pending.params];
  return state.last?.status === 'blocked' ? [{ questions: [{ question: state.last.next }] }] : [];
}
function questionKey(questions) {
  return crypto.createHash('sha256').update(JSON.stringify(questions)).digest('hex');
}
function answerRequired(state, questions = unresolvedQuestions(state)) {
  return questions.length > 0 && (!state.resumeMessage || state.answeredQuestionsKey !== questionKey(questions));
}
function identity(cwd) {
  const git = args => {
    const result = spawnFound('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 10000 });
    if (result.error || result.status !== 0) throw new Error('cannot verify checkout identity');
    return result.stdout.trim();
  };
  const branch = git(['rev-parse', '--symbolic-full-name', 'HEAD']);
  return { gitDir: fs.realpathSync(git(['rev-parse', '--absolute-git-dir'])), branch, detachedHead: branch === 'HEAD' ? git(['rev-parse', 'HEAD']) : null };
}
function sameCheckout(state) {
  if (JSON.stringify(identity(state.cwd)) !== JSON.stringify(state.identity)) throw new Error('checkout identity or branch changed; restore the recorded checkout before resuming');
}
function responseFor(pending, response) {
  if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error('response must be a JSON object');
  if (['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(pending.method)) {
    if (Object.keys(response).length !== 1 || !['accept', 'decline', 'cancel'].includes(response.decision)) throw new Error('approval response must be {"decision":"accept|decline|cancel"}; each approval applies once');
    if (pending.params.availableDecisions && !pending.params.availableDecisions.includes(response.decision)) throw new Error('decision was not offered by Codex');
  } else if (pending.method === 'item/tool/requestUserInput') {
    if (Object.keys(response).length !== 1 || !response.answers || Array.isArray(response.answers)) throw new Error('input response must contain answers keyed by question ID');
    const ids = pending.params.questions.map(q => q.id);
    if (Object.keys(response.answers).length !== ids.length || ids.some(id => !Array.isArray(response.answers[id]?.answers) || !response.answers[id].answers.length || response.answers[id].answers.some(x => typeof x !== 'string' || !x.trim()))) throw new Error('answer every pending question with {"answers":{"question-id":{"answers":["text"]}}}');
  } else throw new Error(`unsupported server request ${pending.method}; pause and use an interactive Codex session`);
  return response;
}
function prompt(state, note = '') {
  const planning = state.artifactKind === 'spec' && !state.planFile;
  return `Run the authorized dforge workflow in ${state.cwd}. Plugin root: ${plugin}. Docs root: ${state.docs}.
Open ${path.join(plugin, 'skills/using-dforge/SKILL.md')} and ${path.join(plugin, 'reference/codex-auto-run.md')} before working.
This is an active native auto-run (${state.id}); do not start another controller. Workflow=full; isolation=${state.isolation}; finish=${state.finish}. Settings: ${JSON.stringify(state.config)}.
The user authorized the work described in ${state.artifactKind}: ${state.artifact}. Read it and existing plans, ledgers, handoffs and review reports before proceeding. Follow the dforge design/plan/task/review/gate/finish workflow. Keep scope within that artifact. The spec is approved for execution; any unanswered scope or permission question still needs the user. Honor recorded finish choices and base; never infer publishing consent from unattended operation.
${planning ? 'This is a planning turn. Write and review the approved spec’s plan before implementation. When ready, return handoff with its exact path in planFile. Do not implement or finish the plan in this thread.' : `Execute the approved plan at ${state.planFile || state.artifact}.`}
Keep progress in the existing dforge documents. On the native checkpoint, write handoff notes and next-step, release your handoff claim, and return status=handoff. A new thread will read those notes. For ordinary progress return continue and the next instruction. For a required user decision use a blocking user-input tool only. If unavailable, return blocked with the question in next. Never proceed on silence or an asynchronous request. Never answer your own approval requests. On completion run required verification and independent review, record evidence, perform only the selected finish action, and return complete with verification evidence. Your final message must match the supplied JSON schema.
The per-run directory DFORGE_CODEX_REVIEW_SCRATCH (${state.reviewScratch}) is available for review snapshots outside the checkout and workflow stores.
Controller turn: ${state.dispatchId}
Prior progress: ${state.last ? JSON.stringify(state.last) : 'none'}
User continuation: ${note || 'Continue the approved work.'}`;
}
function parseResult(text) {
  const result = JSON.parse(text);
  if (!result || !['continue', 'handoff', 'blocked', 'complete'].includes(result.status) ||
      ['summary', 'next', 'verification'].some(key => typeof result[key] !== 'string') || !result.summary.trim() ||
      (result.status !== 'complete' && !result.next.trim()) || (result.status === 'complete' && !result.verification.trim())) throw new Error('invalid continuation result or missing completion evidence');
  return result;
}

const planningSchema = { ...resultSchema,
  properties: { ...resultSchema.properties, planFile: { type: ['string', 'null'] } },
  required: [...resultSchema.required, 'planFile'],
};

// A dispatch marker covers a death after turn/start was sent but before its ID was saved.
async function previousTurn(rpc, state, thread) {
  const matches = turn => state.turnId ? turn.id === state.turnId : turn.items?.some(item =>
    item.type === 'userMessage' && item.content?.some(input => input.type === 'text' && input.text.includes(`\nController turn: ${state.dispatchId}\n`)));
  const included = state.recoverLegacy ? thread.turns?.at(-1) : thread.turns?.find(matches);
  if (included && (!included.itemsView || included.itemsView === 'full')) return included;
  let cursor;
  do {
    const page = await rpc.request('thread/turns/list', { threadId: thread.id, itemsView: 'full', limit: 20, ...(cursor ? { cursor } : {}) });
    const turn = state.recoverLegacy ? page.data[0] : page.data.find(matches);
    if (turn) return turn;
    cursor = page.nextCursor;
  } while (cursor);
  return null;
}

async function launch(file, foreground) {
  if (foreground) return worker(file, load(file).launchToken);
  const state = load(file);
  const log = fs.openSync(path.join(path.dirname(file), 'controller.log'), 'a', 0o600);
  try {
    const child = spawn(process.execPath, [self, '_worker', state.id, state.launchToken], { cwd: state.historyOnlyCwd || state.cwd, env: process.env, detached: true, stdio: ['ignore', log, log], windowsHide: true });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
  } catch (error) {
    change(file, state => ({ ...state, status: 'failed', reason: `worker launch: ${error.message}`, pid: null }));
    throw error;
  } finally { fs.closeSync(log); }
  return shown(file);
}

export async function worker(file, token) {
  let state = change(file, current => {
    if (!current || current.status !== 'starting' || current.launchToken !== token || live(current)) throw new Error('stale or duplicate worker launch');
    return { ...current, status: 'running', pid: process.pid, host: os.hostname(), launchToken: null };
  });
  const base = path.dirname(path.dirname(file));
  const lock = path.join(base, `checkout-${crypto.createHash('sha256').update(state.cwd).digest('hex').slice(0, 16)}`);
  const release = acquireLock(lock);
  if (!release) {
    change(file, current => ({ ...current, status: 'failed', reason: 'another runner owns this checkout', pid: null }));
    return shown(file);
  }
  let rpc, interrupted = false, activeTurn = null;
  const signal = () => { interrupted = true; };
  process.on('SIGTERM', signal); process.on('SIGINT', signal);
  const save = patch => { state = change(file, current => ({ ...current, ...patch,
    ...(current.control === 'stop' ? { status: 'stopped', reason: 'stopped by user' } : {}), updatedAt: new Date().toISOString() })); };
  const started = Date.now(), firstTurn = state.turns;
  try {
    const serverCwd = state.historyOnlyCwd || state.cwd;
    if (!state.historyOnlyCwd) sameCheckout(state);
    guard(serverCwd);
    checkWritableRoots(state.writableRoots, base);
    if (!state.reviewScratch) {
      const { home, key } = context();
      const dir = reviewScratch(home, key, state.id, state.writableRoots);
      save({ reviewScratch: dir, writableRoots: [...state.writableRoots, dir] });
    }
    save({ status: 'running', reason: '', pid: process.pid, host: os.hostname(), openQuestions: unresolvedQuestions(state), pending: null, response: null,
      execution: state.execution || executionPair(state.config, state.artifactKind === 'plan' ? state.artifact : null) });
    rpc = new CodexRpc(serverCwd, { ...process.env, DFORGE_CODEX_RUN_ID: state.id, DFORGE_CODEX_REVIEW_SCRATCH: state.reviewScratch, ...(state.historyOnlyCwd ? {} : { TMPDIR: state.tempDir, TMP: state.tempDir, TEMP: state.tempDir }) }, request => {
      const openQuestions = [...state.openQuestions, { ...request.params, requestId: request.id }];
      const completed = state.status === 'complete';
      save({ openQuestions, ...(completed ? { status: 'paused', finishReview: true, reason: 'finish reported with an outstanding user decision' } : {}) });
    });
    await rpc.initialize();
    let next = state.resumeMessage || '';
    let signature = '', stalls = 0;
    function recordResult(result, recovering = false) {
      const integrating = result.status === 'complete' && ['merge', 'pr'].includes(state.finish);
      if (!integrating) {
        try {
          if (state.historyOnlyCwd) throw new Error('history was read after the original checkout changed');
          sameCheckout(state);
        } catch (error) {
          save({ status: 'failed', rejectedTurn: state.turnId || state.dispatchId || 'legacy', rejectedResult: result,
            reason: `result recorded from a changed checkout or branch; inspect the rejected turn (${error.message})` });
          return;
        }
      }
      const currentSignature = JSON.stringify(result);
      stalls = currentSignature === signature ? stalls + 1 : 1; signature = currentSignature;
      let status = result.status === 'complete' ? 'complete' : result.status === 'blocked' || stalls >= state.config.stallLimit ? 'paused' : 'running';
      let reason = result.status === 'complete' ? result.verification : result.status === 'blocked' ? result.next : stalls >= state.config.stallLimit ? 'no progress across repeated turns; inspect before resuming' : '';
      let transition = {};
      if (state.artifactKind === 'spec' && !state.planFile && ['handoff', 'complete'].includes(result.status)) {
        try {
          if (result.status !== 'handoff' || !result.planFile?.trim()) throw new Error('planning requires a handoff naming the reviewed plan');
          const planFile = artifact(state.cwd, state.docs, result.planFile);
          transition = { planFile, execution: executionPair(state.config, planFile, true) };
        } catch (error) {
          transition = { awaitingPlan: true };
          status = 'paused'; reason = `${error.message}; resume with the approved --plan FILE`;
        }
      }
      const openQuestions = [...state.openQuestions];
      if (result.status === 'blocked' && !openQuestions.some(q => q.questions.some(item => item.question === result.next))) {
        openQuestions.push({ questions: [{ question: result.next }] });
      }
      const finishReview = openQuestions.length > 0 && result.status === 'complete';
      if (finishReview || answerRequired(state, openQuestions)) {
        status = 'paused';
        reason = finishReview ? 'finish reported while a required decision was open; review the recorded finish against the user answer' : 'a required user question still needs an explicit answer';
      }
      // Commit output and its continuation atomically. A crash must never
      // replay a completed finish or resume a thread already handed off.
      save({ last: result, openQuestions, finishReview, recoverLegacy: false, turnId: null, dispatchId: null, pending: null, response: null, resumeMessage: recovering ? state.resumeMessage : '',
        status, reason, threadId: result.status === 'handoff' ? null : state.threadId,
        ...transition });
      try { write(path.join(path.dirname(file), 'handoff.json'), { artifact: state.artifact, docs: state.docs, threadId: state.threadId, result }); }
      catch (error) { console.error(`codex-auto: handoff mirror unavailable; authoritative progress is in state.json: ${error.message}`); }
    }
    run: while (true) {
      state = load(file);
      if (state.control || interrupted) { save({ status: state.control === 'stop' ? 'stopped' : 'paused', reason: state.control === 'stop' ? 'stopped by user' : 'paused by user' }); break; }
      if (state.turns - firstTurn >= state.config.maxTurns || Date.now() - started >= state.config.maxRuntimeMinutes * 60000) {
        save({ status: 'paused', reason: 'run limit reached; inspect progress and resume explicitly for another budget' }); break;
      }
      if (!state.historyOnlyCwd) sameCheckout(state);
      if (!state.threadId || state.resumeThread) {
        const method = state.threadId ? 'thread/resume' : 'thread/start';
        const params = { cwd: state.cwd, sandbox: state.config.sandbox, approvalPolicy: 'on-request', approvalsReviewer: 'user',
          ...(state.execution.model ? { model: state.execution.model } : {}), ...(state.threadId ? { threadId: state.threadId } : {}) };
        const result = state.historyOnlyCwd
          ? await rpc.request('thread/read', { threadId: state.threadId, includeTurns: true })
          : await rpc.request(method, params);
        if (!result.thread?.id) throw new Error('Codex returned no thread ID');
        if (result.approvalsReviewer && result.approvalsReviewer !== 'user') throw new Error('Codex enforced a non-user approval reviewer');
        if (state.threadId && result.thread.id !== state.threadId) throw new Error('Codex resumed a different thread');
        save({ threadId: result.thread.id, resumeThread: false });
        if (state.turnId || state.dispatchId || state.recoverLegacy) {
          const previous = await previousTurn(rpc, state, result.thread);
          if (previous?.status === 'completed') {
            const message = previous.items.findLast(item => item.type === 'agentMessage');
            const result = parseResult(message?.text);
            recordResult(result, true);
            if (state.historyOnlyCwd || state.status !== 'running') break;
            next = state.resumeMessage || state.last.next;
            continue;
          }
          if (state.historyOnlyCwd || !['interrupted', 'failed'].includes(previous?.status)) {
            save({ status: 'paused', reason: 'previous turn has no confirmed terminal outcome; inspect the saved thread before resuming' });
            break;
          }
          save({ turnId: null, dispatchId: null, recoverLegacy: false });
        }
      }
      if (answerRequired(state)) {
        save({ status: 'paused', reason: 'a required user question still needs an explicit answer' });
        break;
      }
      sameCheckout(state);
      const sandboxPolicy = state.config.sandbox === 'read-only' ? { type: 'readOnly', networkAccess: state.config.networkAccess } : { type: 'workspaceWrite', writableRoots: state.writableRoots, networkAccess: state.config.networkAccess, excludeTmpdirEnvVar: true, excludeSlashTmp: true };
      save({ dispatchId: crypto.randomUUID(), turns: state.turns + 1, resumeMessage: '', openQuestions: [] });
      const turn = await rpc.request('turn/start', { threadId: state.threadId, cwd: state.cwd, approvalPolicy: 'on-request', approvalsReviewer: 'user', sandboxPolicy,
        ...(state.execution.effort ? { effort: state.execution.effort } : {}), outputSchema: state.artifactKind === 'spec' && !state.planFile ? planningSchema : resultSchema,
        input: [{ type: 'text', text: prompt(state, next) }] });
      activeTurn = turn.turn?.id;
      if (!activeTurn) throw new Error('Codex returned no turn ID');
      if (turn.approvalsReviewer && turn.approvalsReviewer !== 'user') throw new Error('Codex enforced a non-user approval reviewer');
      save({ turnId: activeTurn, dispatchId: null, status: 'running', pending: null, response: null });
      const deadline = Date.now() + state.config.turnTimeoutSeconds * 1000;
      let final = '', complete = false;
      const fileChanges = new Map();
      const requests = [];
      while (!complete) {
        state = load(file);
        if (state.control || interrupted || Date.now() >= deadline || Date.now() - started >= state.config.maxRuntimeMinutes * 60000) {
          save({ status: state.control === 'stop' ? 'stopped' : 'paused', reason: state.control || interrupted ? 'interrupted by user' : 'time limit reached; inspect progress and resume explicitly' });
          break run;
        }
        if (state.response && state.pending) {
          if (state.response.token !== state.pending.token) throw new Error('stale response');
          rpc.send({ id: state.pending.id, result: responseFor(state.pending, state.response.value) });
          const answered = state.pending;
          const openQuestions = answered.method === 'item/tool/requestUserInput'
            ? state.openQuestions.filter(q => q.threadId !== answered.params.threadId || q.requestId !== answered.id)
            : state.openQuestions;
          const pending = requests.shift() || null;
          save({ openQuestions, status: pending ? 'waiting' : 'running', pending, response: null });
        }
        const event = await rpc.next(); if (!event) continue;
        const params = event.params ?? {};
        if (event.method === 'serverRequest/resolved') {
          if (state.openQuestions.some(q => q.threadId === params.threadId && q.requestId === params.requestId)) {
            save({ status: 'paused', reason: 'server closed a required question before the user answered', pending: null, response: null });
            break run;
          }
          for (let i = requests.length - 1; i >= 0; i--) if (requests[i].id === params.requestId && requests[i].params.threadId === params.threadId) requests.splice(i, 1);
          if (state.pending?.id === params.requestId && state.pending.params.threadId === params.threadId) {
            const pending = requests.shift() || null;
            save({ pending, response: null, status: pending ? 'waiting' : 'running' });
          }
          continue;
        }
        // This connection owns only this run and its descendants. Surface
        // requests from reviewer children too, with their original thread ID.
        if (event.method === 'item/started') { fileChanges.set(`${params.threadId}#${params.item.id}`, params.item.changes); continue; }
        if (event.id !== undefined) {
          if (!['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/tool/requestUserInput'].includes(event.method)) throw new Error(`unsupported server request ${event.method}; resume interactively`);
          const proposedChanges = event.method === 'item/fileChange/requestApproval' ? fileChanges.get(`${params.threadId}#${params.itemId}`) : undefined;
          if (event.method === 'item/fileChange/requestApproval' && !proposedChanges) throw new Error('file approval has no matching proposed changes; resume interactively');
          const pending = { id: event.id, token: crypto.randomBytes(24).toString('hex'), method: event.method, params, ...(proposedChanges ? { proposedChanges } : {}) };
          if (event.method === 'item/tool/requestUserInput' && params.isBlocking !== true) {
            save({ status: 'paused', reason: 'asynchronous question requires an explicit answer on resume' });
            break run;
          }
          if (state.pending) {
            if (requests.length >= 100) throw new Error('too many outstanding server requests');
            requests.push(pending);
          } else save({ status: 'waiting', pending, reason: 'waiting for an explicit user response' });
          continue;
        }
        if (params.threadId && params.threadId !== state.threadId) continue;
        if (params.turnId && params.turnId !== activeTurn) continue;
        if (event.method === 'item/completed') final = params.item.text;
        else if (event.method === 'turn/completed' && params.turn?.id === activeTurn) {
          if (params.turn.status !== 'completed') throw new Error(`Codex turn ${params.turn.status}: ${params.turn.error?.message || 'no completion'}`);
          complete = true;
        }
      }
      activeTurn = null;
      const result = parseResult(final);
      recordResult(result);
      if (state.status !== 'running') break;
      next = result.next;
    }
  } catch (error) { save({ status: 'failed', reason: error.message }); }
  finally {
    if (rpc) await rpc.close(state.threadId, activeTurn);
    // Released before the state clears the pid: a status that reads the worker
    // gone must find the checkout free for the next run.
    release();
    state = change(file, current => ({ ...current, ...(current.control === 'stop' ? { status: 'stopped', reason: 'stopped by user' } : {}), pid: null, pending: null, response: null, control: null }));
    process.off('SIGTERM', signal); process.off('SIGINT', signal);
  }
  return shown(file);
}

export async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || ['help', '--help', '-h'].includes(command)) return { usage };
  const { repo, primary, home, key, base } = context();
  if (command === 'start') {
    const opts = options(rest, ['--spec', '--plan', '--isolation', '--finish', '--foreground']);
    if (!!opts['--spec'] === !!opts['--plan']) throw new Error(usage);
    const config = resolveCodex().values;
    const isolation = opts['--isolation'] || ({ always: 'separate', never: 'current' }[config.worktree]);
    const finish = opts['--finish'] || config.finishAction;
    if (!['current', 'separate'].includes(isolation)) throw new Error('choose --isolation current|separate before starting');
    if (isolation === 'separate' && repo.gitDir === repo.commonDir) throw new Error('create and enter the chosen worktree before starting with --isolation separate');
    if (!['keep', 'wait', 'merge', 'pr'].includes(finish) || (!repo.branch && finish === 'merge')) throw new Error('choose --finish keep|wait|merge|pr; detached HEAD cannot merge');
    guard(repo.top);
    const docs = dforgeDocsRoot(repo.top);
    const target = artifact(repo.top, docs, opts['--plan'] || opts['--spec']);
    const planFile = opts['--plan'] ? target : null;
    const execution = executionPair(config, planFile);
    const checkout = identity(repo.top);
    const writableRoots = [repo.top];
    const stores = dforgeStoresInit(repo.top);
    const native = directory(primary, 'native');
    for (const root of [docs, stores.ledgerRoot, stores.handoffDir, native]) {
      checkWritableRoots([root], base);
      if (within(repo.top, root)) continue;
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const resolved = fs.realpathSync(root);
      if (!writableRoots.some(parent => within(parent, resolved))) writableRoots.push(resolved);
    }
    checkWritableRoots(writableRoots, base);
    const id = crypto.randomBytes(12).toString('hex');
    const tempDir = directory(repo.top, 'tmp', id);
    const scratch = reviewScratch(home, key, id, writableRoots);
    writableRoots.push(scratch);
    const dir = directory(home, 'codex-runs', key, id), file = path.join(dir, 'state.json');
    write(file, { version: 1, id, status: 'starting', cwd: repo.top, identity: checkout, writableRoots, tempDir, reviewScratch: scratch, docs, artifactKind: opts['--plan'] ? 'plan' : 'spec',
      artifact: target, planFile, execution, openQuestions: [], isolation, finish, config, turns: 0, threadId: null, pid: null, host: os.hostname(), launchToken: crypto.randomBytes(24).toString('hex'),
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), control: null, pending: null, reason: '' });
    return launch(file, opts['--foreground']);
  }
  if (command === 'status' && rest.length === 0) {
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base).filter(name => /^[a-f0-9]{24}$/.test(name)).map(id => {
      try { return shown(runFile(base, id)); } catch (error) { return { id, status: 'invalid', reason: error.message }; }
    });
  }
  const [id, ...args] = rest, file = runFile(base, id);
  if (command === 'status' && !args.length) return shown(file);
  if (command === '_worker' && args.length === 1) return worker(file, args[0]);
  if (['pause', 'stop'].includes(command) && !args.length) {
    change(file, state => {
      if (!state) throw new Error('run not found');
      if (terminal.includes(state.status)) return state;
      const wanted = state.control === 'stop' ? 'stop' : command;
      return { ...state, control: live(state) ? wanted : null,
        ...(!live(state) ? { status: wanted === 'stop' ? 'stopped' : 'paused', launchToken: null, reason: `${wanted} requested` } : {}) };
    });
    return shown(file);
  }
  if (command === 'resume') {
    const opts = options(args, ['--message', '--plan', '--foreground']);
    change(file, state => {
      if (!state || terminal.includes(state.status)) throw new Error('run is missing or terminal; start a new run');
      if (live(state) || (state.status === 'starting' && Date.now() - Date.parse(state.updatedAt) < 30000)) throw new Error('run still has a worker; use status, respond or pause');
      if (state.rejectedTurn) throw new Error('inspect the rejected result from the changed branch before starting new work');
      const recoverLegacy = state.recoverLegacy || (!state.execution && !!state.threadId && !state.turnId);
      let historyOnlyCwd = null;
      if (!state.finishReview) {
        try { sameCheckout(state); }
        catch (error) {
          if (!['merge', 'pr'].includes(state.finish) || !state.threadId || !(state.turnId || state.dispatchId || recoverLegacy)) throw error;
          historyOnlyCwd = repo.top;
        }
      }
      const questions = unresolvedQuestions(state);
      const answer = opts['--message']?.trim();
      if (answerRequired(state, questions) && !answer) throw new Error('answer the required question using resume --message TEXT');
      let plan = {};
      if (opts['--plan'] || state.awaitingPlan) {
        if (!state.awaitingPlan || !opts['--plan']) throw new Error('supply --plan FILE when the spec handoff is waiting for its approved plan');
        const planFile = artifact(state.cwd, state.docs, opts['--plan']);
        plan = { planFile, awaitingPlan: false, threadId: null, execution: executionPair(state.config, planFile, true) };
      }
      const resumeMessage = questions.length && answer ? `Questions: ${JSON.stringify(questions)}\nUser answer: ${answer}` : answer || state.resumeMessage || '';
      const answeredQuestionsKey = answer && questions.length ? questionKey(questions) : state.answeredQuestionsKey || null;
      if (state.finishReview) return { ...state, resumeMessage, answeredQuestionsKey };
      return { ...state, ...plan, historyOnlyCwd, answeredQuestionsKey, recoverLegacy, openQuestions: questions, status: 'starting', updatedAt: new Date().toISOString(), control: null, pending: null, response: null,
        pid: null, launchToken: crypto.randomBytes(24).toString('hex'), resumeThread: !!state.threadId && !plan.planFile, resumeMessage };
    });
    if (load(file).finishReview) return shown(file);
    return launch(file, opts['--foreground']);
  }
  if (command === 'respond') {
    const opts = options(args, ['--request', '--response-file']);
    if (!opts['--request'] || !opts['--response-file']) throw new Error(usage);
    const response = read(path.resolve(opts['--response-file']));
    change(file, state => {
      if (!state || state.status !== 'waiting' || state.control || !live(state) || !state.pending || state.pending.token !== opts['--request'] || state.response) throw new Error('request is stale, answered or has no live worker');
      return { ...state, response: { token: state.pending.token, value: responseFor(state.pending, response) } };
    });
    return shown(file);
  }
  throw new Error(usage);
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  try {
    const result = await main(process.argv.slice(2)); console.log(JSON.stringify(result, null, 2));
    if (result?.status === 'failed') process.exitCode = 1;
  } catch (error) { console.error(`codex-auto: ${error.message}`); process.exitCode = 2; }
}
