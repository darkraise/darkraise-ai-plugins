import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolveNative, activeNativeRun } from './native-config.mjs';
import { spawnFound } from './core/paths.mjs';
import { facts } from './core/git.mjs';
import { acquireLock } from './darkmem-mirror.mjs';
import { dforgeDocsRoot, dforgeLedgerDir, planPrimaryRoot } from './core/plan.mjs';
import { currentSessionId } from './core/session.mjs';

const allowed = { workflow: ['full', 'fast-session'], autoRun: ['on', 'off'], worktree: ['separate', 'current'], finish: ['merge', 'pr', 'keep', 'wait'] };
const HOSTS = {
  codex: { label: 'Codex', span: 'thread' },
  antigravity: { label: 'Antigravity', span: 'conversation' },
};

// The first failing check names the reason. Until scripts/antigravity-auto
// exists it reports it not shipped, before the run storage is touched.
function antigravityAvailability(env = process.env) {
  const version = spawnFound('agy', ['--version'], { encoding: 'utf8', timeout: 5000 });
  if (version.error || version.status !== 0) return { available: false, reason: 'agy is not executable here' };
  if (!fs.existsSync(fileURLToPath(new URL('../antigravity-auto', import.meta.url)))) return { available: false, reason: 'antigravity-auto is not shipped' };
  const runs = path.join(env.HOME || os.homedir(), '.dforge', 'antigravity-runs');
  try {
    fs.mkdirSync(runs, { recursive: true, mode: 0o700 });
    const probe = path.join(runs, `.probe-${process.pid}`);
    try { fs.writeFileSync(probe, '', { mode: 0o600 }); } finally { fs.rmSync(probe, { force: true }); }
  } catch { return { available: false, reason: `run storage is not writable: ${runs}` }; }
  return { available: true, reason: 'Local Antigravity runner; agy permissions are checked on start. The host must remain running.' };
}

function codexAvailability() {
  const capability = spawnFound('codex', ['app-server', '--help'], { encoding: 'utf8', timeout: 5000 });
  const available = !capability.error && capability.status === 0;
  return { available, reason: available ? 'Local Codex App Server runner; authentication and host permissions are checked on start. The host must remain running.' : 'Codex App Server is not executable here. Use attended mode or run codex-auto on a local host with Codex installed.' };
}

export function sessionMain(host, argv) {
  const { label, span } = HOSTS[host];
  try {
    const [command = 'show', key, value, ...extra] = argv;
    if (extra.length || !['show', 'set', 'checkpoint'].includes(command) ||
        (command === 'checkpoint' && (!key || !/^[1-9][0-9]*$/.test(value || ''))) ||
        (command === 'show' && key !== undefined) || (command === 'set' && !allowed[key]?.includes(value))) {
      throw new Error(`usage: ${host}-session show | set workflow full|fast-session | set worktree separate|current | set finish merge|pr|keep|wait`);
    }
    const repo = facts(process.cwd());
    if (!repo) throw new Error('run inside the project checkout');
    const session = currentSessionId();
    const state = path.join(repo.top, '.dforge');
    const preferenceState = path.join(planPrimaryRoot(repo.top), '.dforge');
    const id = session ? crypto.createHash('sha256').update(session).digest('hex').slice(0, 16) : null;
    const file = id && path.join(preferenceState, 'native', `${id}.json`);
    const prepare = () => {
      for (const dir of [preferenceState, path.join(preferenceState, 'native')]) {
        if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing a symlink at ${dir}`);
        fs.mkdirSync(dir, { recursive: true });
      }
      try { fs.writeFileSync(path.join(preferenceState, '.gitignore'), '*\n', { flag: 'wx' }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    };
    const mutate = (target, change) => {
      prepare();
      const until = Date.now() + 10000;
      let release;
      while (!(release = acquireLock(`${target}.lock`))) {
        if (Date.now() >= until) throw new Error('native session record is busy; retry the command');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
      try {
        let previous;
        try { previous = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        const next = change(previous);
        const temp = `${target}.${process.pid}.tmp`;
        try { fs.writeFileSync(temp, JSON.stringify(next), { mode: 0o600 }); fs.renameSync(temp, target); }
        finally { fs.rmSync(temp, { force: true }); }
        return next;
      } finally { release(); }
    };
    if (command === 'checkpoint') {
      if (!id) throw new Error('no native session identity; count completed tasks in the ledger and hand off after three');
      prepare();
      const counter = path.join(preferenceState, 'native', `${id}.tasks.json`);
      const done = mutate(counter, (tasks = []) => {
        if (!Array.isArray(tasks) || tasks.some(task => typeof task !== 'string')) throw new Error('invalid native checkpoint record');
        return [...new Set([...tasks, `${path.resolve(key)}#${value}`])];
      });
      const slug = path.basename(key, '.md');
      let ledger = '';
      try { ledger = fs.readFileSync(path.join(dforgeLedgerDir(slug, repo.top), 'progress.md'), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const repeated = ledger.split('\n').some(line => new RegExp(`^Task ${value}: fix round ([0-9]+)/`).exec(line)?.[1] >= 3);
      console.log(`${label} checkpoint: ${done.length >= 3 || repeated ? 'handoff — run dforge:handoff before opening another task' : 'continue'} (${done.length} completed tasks this ${span}${repeated ? '; three or more fix rounds' : ''})`);
      return;
    }
    let choices = {};
    if (file) {
      try { choices = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!choices || Array.isArray(choices) || typeof choices !== 'object' ||
        Object.entries(choices).some(([k, v]) => !allowed[k]?.includes(v))) throw new Error('invalid native preference record');
    if (command === 'set') {
      if (!file) throw new Error('no native session identity; keep choices in the conversation and pass an explicit next-step --key');
      choices = mutate(file, (previous = {}) => {
        if (!previous || Array.isArray(previous) || typeof previous !== 'object' || Object.entries(previous).some(([k, v]) => !allowed[k]?.includes(v))) throw new Error('invalid native preference record');
        return { ...previous, [key]: value };
      });
    }
    const configured = resolveNative(host);
    const activeRun = activeNativeRun(host);
    const config = configured.values;
    const { available, reason } = host === 'codex' ? codexAvailability() : antigravityAvailability();
    const isolated = repo.gitDir !== repo.commonDir;
    const effective = {
      workflow: activeRun ? 'full' : choices.workflow || (config.fastMode === 'always' ? 'fast' : config.fastMode === 'off' ? 'full' : 'ask'),
      worktree: activeRun ? activeRun.isolation : isolated ? 'current' : choices.worktree || ({ always: 'separate', never: 'current' }[config.worktree] || 'ask'),
      finish: activeRun?.finish || choices.finish || config.finishAction,
      autoRun: activeRun ? 'on' : choices.autoRun || config.autoRun,
    };
    console.log(JSON.stringify({ host, session, project: repo.top, docs: dforgeDocsRoot(repo.top), state, preferenceState,
      autoRun: { requested: effective.autoRun, available, activeRun: activeRun?.id || null,
        reason },
      settings: config, settingSources: activeRun ? 'run snapshot' : configured.sources,
      isolated, choices: effective, questions: effective.workflow.startsWith('fast') ? [] : Object.keys(effective).filter(k => effective[k] === 'ask' && (k !== 'autoRun' || (available && effective.workflow === 'full'))) }, null, 2));
  } catch (error) {
    console.error(`${host}-session: ${error.message}`);
    if (['EPERM', 'EACCES'].includes(error.code)) console.error('The host blocked a subprocess or file access. Use its permission flow; retain the next action in chat if access stays blocked.');
    process.exitCode = 2;
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
}

// The antigravity-session script runs this module with the host as its first argument.
if (isMain() && process.argv[2] === 'antigravity') sessionMain('antigravity', process.argv.slice(3));
