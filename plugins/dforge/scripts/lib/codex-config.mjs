import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import commonSchema from '../../config/schema.mjs';
import { resolve as common, fromText, configPath } from './dforge-config.mjs';
import { facts } from './core/git.mjs';
import { planPrimaryRoot } from './core/plan.mjs';
import { directory, read, change } from './codex-store.mjs';

const inherited = ['worktree', 'autoRun', 'processBias', 'fastMode', 'designApproval', 'specReview', 'questionStyle', 'finishAction'];
const integer = (value, min, max) => ({ type: 'number', default: value, min, max });
export const schema = {
  ...Object.fromEntries(inherited.map(key => [key, commonSchema[key]])),
  model: { type: 'string', default: '', description: 'Empty inherits the Codex model; otherwise use an available model ID.' },
  effort: { type: 'enum', default: 'inherit', values: ['inherit', 'low', 'medium', 'high', 'xhigh'] },
  sandbox: { type: 'enum', default: 'workspace-write', values: ['read-only', 'workspace-write'] },
  networkAccess: { type: 'boolean', default: false },
  maxTurns: integer(30, 1, 1000),
  maxRuntimeMinutes: integer(120, 1, 1440),
  turnTimeoutSeconds: integer(1800, 1, 86400),
  stallLimit: integer(3, 1, 20),
};
schema.autoRun = { ...schema.autoRun, default: 'ask' };
for (const [key, spec] of Object.entries(schema)) {
  schema[key] = { ...spec, env: `DFORGE_CODEX_${key.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}` };
}

export function locations(cwd = process.cwd(), env = process.env) {
  const repo = facts(cwd);
  const primary = repo ? planPrimaryRoot(repo.top) : null;
  const home = env.HOME || os.homedir();
  return { primary, home, user: path.join(home, '.dforge', 'codex.json'), repo: primary && path.join(primary, '.dforge', 'codex-config.json') };
}

export function activeCodexRun(cwd = process.cwd(), env = process.env) {
  if (!/^[a-f0-9]{24}$/.test(env.DFORGE_CODEX_RUN_ID || '')) return null;
  const files = locations(cwd, env);
  if (!files.primary) return null;
  const key = crypto.createHash('sha256').update(files.primary).digest('hex').slice(0, 24);
  const run = read(path.join(files.home, '.dforge/codex-runs', key, env.DFORGE_CODEX_RUN_ID, 'state.json'));
  return run && path.resolve(run.cwd) === path.resolve(facts(cwd).top) && ['running', 'waiting'].includes(run.status) ? run : null;
}

function validate(data, file) {
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error(`${file} must contain an object`);
  for (const [key, value] of Object.entries(data)) {
    if (!schema[key] || fromText(schema[key], String(value)) !== value || (key === 'model' && /[\r\n\0]/.test(value))) throw new Error(`invalid ${key} in ${file}`);
  }
  return data;
}

export function resolveCodex(cwd = process.cwd(), env = process.env) {
  const files = locations(cwd, env);
  const run = activeCodexRun(cwd, env);
  if (run) {
    const values = { ...run.config, autoRun: 'on', fastMode: 'off', finishAction: run.finish, worktree: run.isolation === 'separate' ? 'always' : 'never' };
    return { values, sources: Object.fromEntries(Object.keys(values).map(key => [key, 'run'])), files, schema };
  }
  const shared = common(env);
  const stored = read(configPath(env), {});
  const user = validate(read(files.user, {}), files.user);
  const repo = validate(files.repo ? read(files.repo, {}) : {}, files.repo);
  const values = {}, sources = {};
  for (const [key, spec] of Object.entries(schema)) {
    values[key] = key === 'autoRun' ? 'ask' : spec.default; sources[key] = 'default';
    if (inherited.includes(key) && Object.hasOwn(stored, key) && fromText(spec, String(stored[key])) === stored[key]) { values[key] = shared[key]; sources[key] = 'shared-user'; }
    for (const [source, data] of [['user', user], ['repo', repo]]) {
      if (Object.hasOwn(data, key)) { values[key] = data[key]; sources[key] = source; }
    }
    if (spec.env && env[spec.env] && fromText(spec, env[spec.env]) !== undefined) {
      values[key] = fromText(spec, env[spec.env]); sources[key] = 'environment';
    }
  }
  return { values, sources, files, schema };
}

export function main(argv) {
  const [command = 'show', ...rest] = argv;
  if (command === 'show' && !rest.length) return resolveCodex();
  if (!['set', 'unset'].includes(command)) throw new Error('usage: codex-config show | set [--scope repo|user] KEY VALUE | unset [--scope repo|user] KEY');
  const scope = rest[0] === '--scope' ? rest.splice(0, 2)[1] : 'repo';
  const [key, text] = rest;
  if (!['repo', 'user'].includes(scope) || rest.length !== (command === 'set' ? 2 : 1) || !schema[key]) throw new Error('invalid scope, setting or arguments; run codex-config show');
  const value = command === 'set' ? fromText(schema[key], text) : undefined;
  if (command === 'set' && (value === undefined || (key === 'model' && /[\r\n\0]/.test(value)))) throw new Error(`invalid ${key}; run codex-config show for allowed values`);
  const files = locations();
  if (scope === 'repo' && !files.primary) throw new Error('repository scope requires a Git checkout');
  directory(scope === 'repo' ? files.primary : files.home);
  change(files[scope], data => {
    const next = validate(data ?? {}, files[scope]);
    if (command === 'unset') delete next[key]; else next[key] = value;
    return next;
  });
  return resolveCodex();
}

function isMain() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
}

if (isMain()) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)), null, 2)); }
  catch (error) { console.error(`codex-config: ${error.message}`); process.exitCode = 2; }
}
