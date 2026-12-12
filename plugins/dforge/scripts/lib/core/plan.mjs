// Plan, ledger and document-root reading: lib/plan.sh with the lib/roots.sh
// and lib/dforge-dir.sh helpers it stands on, read in process. Each function
// keeps its shell twin's inputs and output: a printed line is a string, printed
// lines an array of strings, a status a boolean, and nothing printed null.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ConfigError, modeLines, resolveStores } from '../darkmem-config.mjs';
import { facts } from './git.mjs';
import { fsPath, msysDir, msysVar, readLines, spawnFound, toNative } from './paths.mjs';
import { registerReset } from './reset.mjs';

const win32 = process.platform === 'win32';

// What a shell function prints on stderr before it exits, or returns, with
// STATUS. The caller decides, as the shell's caller did with the status.
export class ExitError extends Error {
  constructor(status, message = '') {
    super(message);
    this.status = status;
  }
}

function warn(text) {
  process.stderr.write(`${text}\n`);
}

// $(FN) in the shell: an exit inside it ends only the command substitution.
// Its message still reaches stderr, and the caller goes on with what it
// printed: nothing.
export function captured(fn) {
  try {
    return fn();
  } catch (error) {
    if (!(error instanceof ExitError)) throw error;
    if (error.message) warn(error.message);
    return '';
  }
}

// ---- shell primitives -------------------------------------------------------

function git(args) {
  const result = spawnFound('git', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

// $(git …): stdout with its trailing newlines cut, or null when git failed.
function gitOut(args) {
  const result = git(args);
  return result.status === 0 ? result.stdout.replace(/\n+$/, '') : null;
}

function stat(file) {
  try {
    return fs.statSync(fsPath(file));
  } catch {
    return null;
  }
}

const isFile = (file) => Boolean(stat(file)?.isFile());
const isDir = (dir) => Boolean(stat(dir)?.isDirectory());
const exists = (file) => stat(file) !== null;
const nonEmpty = (file) => (stat(file)?.size ?? 0) > 0;

// [ A -ef B ]
function sameFile(a, b) {
  const x = stat(a);
  const y = stat(b);
  return Boolean(x && y && x.dev === y.dev && x.ino === y.ino);
}

// The shell's $PWD: the logical directory the calling shell exported when it
// names this directory, as bash itself takes PWD at start.
export function pwd() {
  const env = process.env.PWD;
  if (win32) return env || process.cwd().replace(/\\/g, '/');
  if (env && env.startsWith('/') && sameFile(env, '.')) return env;
  return process.cwd();
}

export function dirnameOf(p) {
  let s = p.replace(/\/+$/, '');
  if (s === '') return p === '' ? '.' : '/';
  const i = s.lastIndexOf('/');
  if (i < 0) return '.';
  s = s.slice(0, i).replace(/\/+$/, '');
  return s === '' ? '/' : s;
}

export function basenameOf(p, suffix = '') {
  let s = p.replace(/\/+$/, '');
  if (s === '') return p === '' ? '' : '/';
  s = s.slice(s.lastIndexOf('/') + 1);
  if (suffix && s !== suffix && s.endsWith(suffix)) s = s.slice(0, -suffix.length);
  return s;
}

// `cd DIR && pwd`: the logical spelling, . and .. folded by name.
function logicalDir(dir) {
  const full = dir.startsWith('/') ? dir : `${pwd()}/${dir}`;
  const folded = path.posix.normalize(full);
  return folded.length > 1 ? folded.replace(/\/$/, '') : folded;
}

// `cd DIR && pwd -P`, or '' when DIR is no directory.
function physicalDir(dir) {
  if (!isDir(dir)) return '';
  try {
    return win32 ? msysDir(dir) : fs.realpathSync(dir);
  } catch {
    return '';
  }
}

const cygpaths = new Map();
registerReset(() => cygpaths.clear());

function cygpath(args, p) {
  const key = `${args.join(' ')}\0${p}`;
  if (!cygpaths.has(key)) {
    const result = childProcess.spawnSync('cygpath', [...args, p], { encoding: 'utf8' });
    cygpaths.set(key, result.status === 0 ? result.stdout.replace(/\n+$/, '') : p);
  }
  return cygpaths.get(key);
}

// dr_native_path
function nativePath(p) {
  return win32 ? toNative(p) : p;
}

// `tr -d '\r' < FILE`, split into lines; no lines when FILE cannot be read.
function fileLines(file) {
  try {
    return readLines(fsPath(file)).map((line) => line.replace(/\r/g, ''));
  } catch {
    return [];
  }
}

// The lines awk reads from TEXT, as `<<<"$TEXT"` or a pipe hands it over.
// Git Bash's gawk drops the \r before each \n of its input, file or pipe.
function textLines(text) {
  const lines = (win32 ? text.replace(/\r\n/g, '\n') : text).split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// awk's leading-number value of a string, as `s + 0` reads it.
function awkNumber(s) {
  const match = /^[ \t]*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?/.exec(s);
  return match ? Number(match[0]) : 0;
}

// `sort -un`: ascending by leading number, the first of equal numbers kept.
function sortUniqueNumeric(values) {
  const seen = new Set();
  return values
    .map((value, i) => ({ value, key: awkNumber(value), i }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
    .filter(({ key }) => !seen.has(key) && seen.add(key))
    .map(({ value }) => value);
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// DIR/*.md and DIR/*/NAME as bash globs them: no dot names, sorted.
function globNames(dir) {
  try {
    return fs.readdirSync(fsPath(dir)).filter((name) => !name.startsWith('.')).sort(byCodePoint);
  } catch {
    return [];
  }
}

// `git -C DIR worktree list --porcelain | sed -n 's/^worktree //p'`
function worktreePaths(dir) {
  return git(['-C', dir, 'worktree', 'list', '--porcelain']).stdout.replace(/\r/g, '').split('\n')
    .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length));
}

// `git -C DIR rev-parse --show-toplevel`, or null. facts() caches by the
// directory's spelling, so a relative one is made absolute first.
function topOf(dir) {
  const absolute = dir.startsWith('/') || /^[A-Za-z]:/.test(dir) ? dir : `${process.cwd().replace(/\\/g, '/')}/${dir}`;
  return facts(absolute)?.top ?? null;
}

// ---- lib/dforge-dir.sh -----------------------------------------------------

const LEAF = { state: '.dforge', docs: 'docs/dforge' };

function dforgeDir(kind, root) {
  return `${root || '.'}/${LEAF[kind]}`;
}

// plan_primary_root DIR: the primary checkout's top level, or null.
export function planPrimaryRoot(dir = '.') {
  const result = git(['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--absolute-git-dir', '--show-toplevel']);
  const [common = '', gitDir = '', top = ''] = result.stdout.split('\n');
  const commonDir = common.replace(/\r$/, '');
  const absoluteGitDir = gitDir.replace(/\r$/, '');
  if (!commonDir || !absoluteGitDir) return null;
  if (sameFile(absoluteGitDir, commonDir)) return top || null;
  return gitOut(['-C', commonDir, 'rev-parse', '--show-toplevel']) ?? gitOut(['-C', dirnameOf(commonDir), 'rev-parse', '--show-toplevel']);
}

// ---- lib/roots.sh ----------------------------------------------------------

const EMPTY = Object.freeze({ key: '', asked: '', top: '', docsStore: '', docsRoot: '', progressStore: '', ledgerRoot: '', handoffDir: '', project: '' });

// The _DFORGE_* variables of the calling shell. A function the shell calls
// inside $(…) cannot change them, so every exported reader runs in scope().
let current = EMPTY;
const resolved = new Map();
registerReset(() => { current = EMPTY; resolved.clear(); });

function scope(fn) {
  const saved = current;
  try {
    return fn();
  } finally {
    current = saved;
  }
}

// The roots the calling shell holds ($_DFORGE_TOP, $_DFORGE_DOCS_ROOT, …), and
// FN run as in a subshell, which leaves them as they were.
export const dforgeRoots = () => current;
export const dforgeSubshell = scope;

export function dforgePath(p) {
  return win32 ? dforgeLong(cygpath(['-m'], p)) : p;
}

export function dforgeLong(p) {
  let head = p;
  let tail = '';
  while (head !== '' && !exists(head)) {
    const i = head.lastIndexOf('/');
    if (i < 0) head = '';
    else {
      tail = `${head.slice(i)}${tail}`;
      head = head.slice(0, i);
    }
  }
  return head === '' ? p : `${cygpath(['-m', '-l'], head)}${tail}`;
}

export function dforgeDarkmemPossible() {
  const home = process.env.HOME || '';
  if (!home) return true;
  let text = '';
  try {
    text = fs.readFileSync(fsPath(`${home}/.dforge/config.json`), 'utf8');
  } catch {}
  return text.split('\n').some((line) => /"darkmem"[ \t\r\v\f]*:/.test(line)) || isFile(`${home}/.dforge/stores.json`);
}

function localRoots(dir, top) {
  const base = top || dir;
  const state = dforgeDir('state', base);
  return { docsStore: 'local', docsRoot: dforgeDir('docs', base), progressStore: 'local', ledgerRoot: `${state}/sdd`, handoffDir: `${state}/handoff`, project: '' };
}

// _dforge_local DIR TOP: sets the roots, as the shell sets its variables.
export function dforgeLocal(dir, top) {
  current = { ...current, ...localRoots(dir, top) };
  return current;
}

// jq's `(.[$k] | objects | .documents == "darkmem" or .progress == "darkmem") // false`
export function dforgeAppliedDarkmem(top) {
  const home = process.env.HOME || '';
  const stores = `${home}/.dforge/stores.json`;
  if (!home || !isFile(stores)) return false;
  const primary = planPrimaryRoot(top) ?? top;
  const unparsed = () => {
    warn(`roots.sh: ${msysVar('HOME')}/.dforge/stores.json does not parse, so darkmem stores may be applied`);
    return true;
  };
  let data;
  try {
    const text = fs.readFileSync(fsPath(stores), 'utf8');
    if (text.trim() === '') return unparsed();
    data = JSON.parse(text);
  } catch {
    return unparsed();
  }
  if (data === null) return false;
  if (typeof data !== 'object' || Array.isArray(data)) return unparsed();
  const entry = Object.hasOwn(data, primary) ? data[primary] : null;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  return entry.documents === 'darkmem' || entry.progress === 'darkmem';
}

// darkmem-config.mjs --mode, in process: what roots.sh reads from its output.
function darkmemRoots(dir) {
  let lines;
  try {
    const stores = resolveStores({ cwd: fs.realpathSync(nativePath(dir)) });
    if (!stores.worktreeRoot) throw new ExitError(2, 'darkmem-config: not inside a git repository');
    lines = modeLines(stores);
  } catch (error) {
    if (error instanceof ConfigError) throw new ExitError(2, `darkmem-config: ${error.message}`);
    throw error;
  }
  const roots = { docsStore: '', docsRoot: '', progressStore: '', ledgerRoot: '', handoffDir: '', project: '' };
  for (const line of lines) {
    const [kind, store = '', root = '', ...extra] = line.split('\t');
    if (kind === 'documents') Object.assign(roots, { docsStore: store, docsRoot: dforgePath(root) });
    else if (kind === 'progress') Object.assign(roots, { progressStore: store, ledgerRoot: dforgePath(root), handoffDir: dforgePath(extra.join('\t')) });
    else if (kind === 'project') roots.project = store;
  }
  if (!roots.docsStore || !roots.docsRoot || !roots.progressStore || !roots.ledgerRoot || !roots.handoffDir) {
    throw new ExitError(2, `roots.sh: darkmem-config.mjs --mode printed no roots for ${dir}`);
  }
  return roots;
}

// dforge_stores_init [DIR]: the roots for DIR's checkout, also left in place
// for the calls that follow, as the shell's variables are. Throws ExitError 2
// where the shell exits 2.
export function dforgeStoresInit(dir) {
  const d = dir || pwd();
  const home = process.env.HOME || '';
  const asked = `${home}|${pwd()}|${d}`;
  if (current.key && current.asked === asked) return current;
  const top = topOf(nativePath(d)) ?? '';
  const key = `${home}|${top || `nogit:${d}`}`;
  if (current.key === key) {
    current = { ...current, asked };
    return current;
  }
  let roots = resolved.get(key);
  if (!roots) {
    roots = !top || !dforgeDarkmemPossible() ? localRoots(d, top) : darkmemRoots(d);
    resolved.set(key, roots);
  }
  current = { ...roots, top, key, asked };
  return current;
}

export const dforgeDocsRoot = (dir) => scope(() => dforgeStoresInit(dir).docsRoot);
export const dforgeDocsStore = (dir) => scope(() => dforgeStoresInit(dir).docsStore);
export const dforgeProgressStore = (dir) => scope(() => dforgeStoresInit(dir).progressStore);
export const dforgeLedgerDir = (slug, dir) => scope(() => `${dforgeStoresInit(dir).ledgerRoot}/${slug}`);

export function dforgeHandoffKey(key) {
  return /^[A-Za-z0-9._-]+$/.test(key) && key !== 'latest';
}

export function dforgeHandoffListed(file) {
  const key = file.slice(file.lastIndexOf('/') + 1);
  return isFile(file) && dforgeHandoffKey(key.endsWith('.md') ? key.slice(0, -3) : key);
}

// null, with the shell's message on stderr, where it returns 2.
export function dforgeHandoffFile(key, dir) {
  if (!dforgeHandoffKey(key)) {
    warn(`handoff: invalid key ${key}`);
    return null;
  }
  return scope(() => `${dforgeStoresInit(dir).handoffDir}/${key}.md`);
}

// false where the shell returns 2.
export function dforgeHandoffKeyCheck(kind, key) {
  if (kind === 'plan' || kind === 'draft') return !(key.startsWith('adhoc-') || key === 'latest');
  if (kind === 'adhoc') return /^adhoc-[0-9a-f]{8}$/.test(key) || /^adhoc-legacy-[A-Za-z0-9._-]+$/.test(key);
  return false;
}

function listedIn(dir) {
  return globNames(dir).filter((name) => name.endsWith('.md')).map((name) => `${dir}/${name}`).filter(dforgeHandoffListed);
}

export function dforgeHandoffFiles(dir) {
  return scope(() => {
    const roots = dforgeStoresInit(dir);
    const out = [];
    const mirror = roots.progressStore === 'darkmem' ? `${roots.ledgerRoot.replace(/\/[^/]*$/, '')}/handoff` : '';
    if (roots.top) {
      for (const listed of worktreePaths(nativePath(roots.top))) {
        const wt = dforgePath(listed);
        if (isDir(wt)) out.push(...listedIn(`${dforgeDir('state', wt)}/handoff`));
      }
    }
    if (mirror) out.push(...listedIn(mirror));
    return out;
  });
}

// [ledger, checkout] pairs; checkout 'mirror' for the mirror's ledgers.
export function dforgeLedgerFiles(dir) {
  return scope(() => {
    const roots = dforgeStoresInit(dir);
    const ledgers = (root) => globNames(root).map((name) => `${root}/${name}/progress.md`).filter(isFile);
    if (roots.progressStore === 'darkmem') return ledgers(roots.ledgerRoot).map((file) => [file, 'mirror']);
    if (!roots.top) return [];
    return worktreePaths(roots.top).flatMap((wt) => ledgers(`${dforgeDir('state', wt)}/sdd`).map((file) => [file, wt]));
  });
}

export function dforgeNameKey(given) {
  let name = given.startsWith('./') ? given.slice(2) : given;
  if (name !== '/' && name.endsWith('/')) name = name.slice(0, -1);
  if (name === 'docs/superpowers' || name === 'docs/forge') return 'docs/dforge';
  if (name.startsWith('docs/superpowers/')) return `docs/dforge/${name.slice('docs/superpowers/'.length)}`;
  if (name.startsWith('docs/forge/')) return `docs/dforge/${name.slice('docs/forge/'.length)}`;
  return name;
}

export function dforgeNameSpellings(name) {
  const key = dforgeNameKey(name);
  if (key === 'docs/dforge') return [key, 'docs/forge', 'docs/superpowers'];
  if (key.startsWith('docs/dforge/')) {
    const rest = key.slice('docs/dforge/'.length);
    return [key, `docs/forge/${rest}`, `docs/superpowers/${rest}`];
  }
  return [key];
}

export function dforgeResolve(given, dir) {
  const name = given.startsWith('./') ? given.slice(2) : given;
  return scope(() => {
    const roots = dforgeStoresInit(dir);
    if (name.startsWith('/') || /^[A-Za-z]:[/\\]/.test(name)) return given;
    if (['docs/dforge', 'docs/forge', 'docs/superpowers'].includes(name)) return roots.docsRoot;
    for (const prefix of ['docs/dforge/', 'docs/forge/', 'docs/superpowers/']) {
      if (name.startsWith(prefix)) return `${roots.docsRoot}/${name.slice(prefix.length)}`;
    }
    return `${roots.top || dir || pwd()}/${name}`;
  });
}

function nameOf(abs, roots) {
  const docsName = LEAF.docs;
  if (abs === roots.docsRoot) return docsName;
  if (abs.startsWith(`${roots.docsRoot}/`)) return `${docsName}/${abs.slice(roots.docsRoot.length + 1)}`;
  if (!roots.top) return null;
  if (abs.startsWith(`${roots.top}/`)) return abs.slice(roots.top.length + 1);
  return null;
}

// _dforge_name_of ABSOLUTE, against the roots the calling shell holds.
export function dforgeNameOf(abs) {
  return nameOf(abs, current);
}

export function dforgeName(given, dir) {
  return scope(() => {
    let file = given.replace(/\\/g, '/');
    const roots = dforgeStoresInit(dir);
    if (!file.startsWith('/') && !/^[A-Za-z]:\//.test(file)) {
      if (!(roots.top && pwd() !== roots.top && exists(file))) return file.startsWith('./') ? file.slice(2) : file;
      file = `${logicalDir(dirnameOf(file))}/${basenameOf(file)}`;
    }
    const spelled = file;
    let name;
    if (win32) {
      file = cygpath(['-m'], file);
      if ((name = nameOf(file, roots)) !== null) return name;
      file = dforgeLong(file);
    }
    if ((name = nameOf(file, roots)) !== null) return name;
    const bare = `/${basenameOf(file)}`;
    let physical = `${physicalDir(dirnameOf(file))}/${basenameOf(file)}`;
    if (physical !== bare) physical = dforgePath(physical);
    if (physical !== bare && physical !== file && (name = nameOf(physical, roots)) !== null) return name;
    return exists(file) ? file : spelled;
  });
}

// ---- lib/plan.sh -----------------------------------------------------------

function closeMarker(line, open) {
  const t = line.replace(/^ ? ? ?/, '').replace(/[ \t]+$/, '');
  return /^(`+|~+)$/.test(t) && t[0] === open[0] && t.length >= open.length;
}

// _PLAN_AWK's in_fence: a function of the lines seen so far.
export function fenceReader() {
  let fence = '';
  return (line) => {
    if (fence !== '') {
      if (closeMarker(line, fence)) fence = '';
      return true;
    }
    const match = /^ ? ? ?(`+|~+)/.exec(line);
    if (match) {
      const marker = match[0].replace(/^ +/, '');
      if (marker.length >= 3) {
        fence = marker;
        return true;
      }
    }
    return false;
  };
}

export function isTask(line) {
  if (!/^#+[ \t]+Task[ \t]+[0-9]+([ \t:.-]|$)/.test(line)) return -1;
  return Number(line.replace(/^#+[ \t]+Task[ \t]+/, '').replace(/[^0-9].*$/, ''));
}

export function planTasks(file) {
  const inFence = fenceReader();
  const out = [];
  for (const line of fileLines(file)) {
    if (inFence(line) || isTask(line) < 0) continue;
    const rest = line.replace(/^#+[ \t]+Task[ \t]+/, '');
    out.push(`${rest.replace(/[^0-9].*$/, '')}\t${rest.replace(/^[0-9]+[ \t]*[:.-]?[ \t]*/, '')}`);
  }
  return out;
}

export function planLettered(file) {
  const inFence = fenceReader();
  return fileLines(file).filter((line) => !inFence(line) && /^#+[ \t]+Task[ \t]+[A-Za-z]+[0-9]+/.test(line));
}

export function ledgerDone(file) {
  const done = [];
  for (const line of fileLines(file)) {
    const match = /^Task ([0-9][0-9]*): complete/.exec(line);
    if (match) done.push(match[1]);
  }
  return sortUniqueNumeric(done);
}

export function ledgerPlan(file) {
  let text;
  try {
    text = fs.readFileSync(fsPath(file), 'utf8');
  } catch {
    return null;
  }
  const newline = text.indexOf('\n');
  const first = (newline < 0 ? text : text.slice(0, newline)).replace(/\r/g, '');
  const prefix = '# SDD ledger — plan: ';
  return first.startsWith(prefix) ? first.slice(prefix.length) : null;
}

export function ledgerBlocked(file) {
  const blocked = new Map();
  for (const line of fileLines(file)) {
    if (!/^Task [0-9]+:/.test(line)) continue;
    if (/^Task [0-9]+: (minor \(deferred\)|parked|Ruling:|waiting[ \t\n\v\f\r]+(—|–|-)[ \t\n\v\f\r])/.test(line)) continue;
    const n = line.split(/[ \t]+/)[1].replace(/:$/, '');
    blocked.delete(n);
    blocked.set(n, /^Task [0-9]+: BLOCKED/.test(line));
  }
  return sortUniqueNumeric([...blocked].filter(([, isBlocked]) => isBlocked).map(([n]) => n));
}

export function planHeaderLine(file, label) {
  const want = `**${label}:**`;
  const inFence = fenceReader();
  for (const line of fileLines(file)) {
    if (inFence(line)) continue;
    if (isTask(line) >= 0) return null;
    if (line.startsWith(want)) return line;
  }
  return null;
}

export function planHeader(file) {
  const inFence = fenceReader();
  const out = [];
  for (const line of fileLines(file)) {
    if (!inFence(line) && isTask(line) >= 0) break;
    out.push(line);
  }
  return out;
}

export function planIsCodex(header) {
  const inFence = fenceReader();
  return textLines(`${header}\n`).some((line) => !inFence(line) && /^(\*\*)?Host:(\*\*)?[ \t]+codex[ \t]*$/.test(line));
}

export function planHost(header) {
  const inFence = fenceReader();
  for (const line of textLines(`${header}\n`)) {
    if (inFence(line)) continue;
    const match = /^(?:\*\*)?Host:(?:\*\*)?[ \t]+(\S+)[ \t]*$/.exec(line);
    if (match) return ['codex', 'antigravity'].includes(match[1]) ? match[1] : 'unknown';
  }
  return 'claude';
}

export function planIsNative(header) {
  return ['codex', 'antigravity'].includes(planHost(header));
}

// The separator class plan-lint's SEP accepts.
const EXECUTION_PAIR = /^\*\*Execution:\*\* (?:inline|subagent)(?: — | – | - | -- )`?(codex|antigravity) ([a-z0-9.-]+) \/ ([a-z]+)`?(?: — | – | - | -- ).+/;

export function planExecutionPair(header) {
  const inFence = fenceReader();
  for (const line of textLines(`${header}\n`)) {
    if (inFence(line) || !line.startsWith('**Execution:**')) continue;
    const match = EXECUTION_PAIR.exec(line);
    return match ? { host: match[1], model: match[2], effort: match[3] } : null;
  }
  return null;
}


export function planCtx(plan) {
  // $(dirname "$1") is empty where dirname refuses an option-like argument.
  const dir = nativePath(/^-./.test(plan) ? '' : dirnameOf(plan));
  const home = process.env.HOME || '';
  if (isDir(`${home}/.dforge/mirror`)) {
    const mirror = physicalDir(`${home}/.dforge/mirror`);
    const physical = physicalDir(dir || '.');
    if (mirror && physical && `${physical}/`.startsWith(`${mirror}/`)) return nativePath(pwd());
  }
  return topOf(dir) !== null ? dir : nativePath(pwd());
}

export function planRoot(plan) {
  return (topOf(planCtx(plan)) || pwd()).replace(/\r$/, '');
}

export function planLocate(plan) {
  return scope(() => {
    const ctx = planCtx(plan);
    const roots = dforgeStoresInit(ctx);
    const name = dforgeName(plan, ctx);
    const found = dforgeResolve(name, ctx);
    if (roots.docsStore === 'darkmem' && dforgeNameKey(name).startsWith('docs/dforge/') && (isFile(found) || isFile(plan))) return found;
    if (isFile(plan)) return plan;
    return isFile(found) ? found : plan;
  });
}

// [ledger, checkout], or null where the shell returns 1.
export function planLedgerAny(root, plan) {
  return scope(() => {
    dforgeStoresInit(root);
    const want = dforgeNameKey(dforgeName(plan, root));
    const slug = basenameOf(plan, '.md');
    const file = `${dforgeLedgerDir(slug, root)}/progress.md`;
    if (planLedgerNames(file, root, want)) return [file, root];
    for (const [ledger, listed] of dforgeLedgerFiles(root)) {
      if (!ledger) continue;
      const wt = listed === 'mirror' ? planLedgerTree(root, slug) : listed;
      if (planLedgerNames(ledger, wt, want)) return [ledger, wt];
    }
    return null;
  });
}

// One "<register>\x1f<id>" string per citation, sorted, unique.
export function planItemCitations(file) {
  let lines;
  try {
    lines = textLines(fs.readFileSync(fsPath(file), 'utf8'));
  } catch {
    return [];
  }
  const inFence = fenceReader();
  const out = new Set();
  for (const text of lines) {
    if (inFence(text) || !text.startsWith('**Items:**')) continue;
    let line = text.slice(10);
    let match;
    while ((match = /[A-Za-z0-9._-]*[A-Za-z._-][A-Za-z0-9._-]*#[0-9]+/.exec(line))) {
      line = `${line.slice(0, match.index)} ${line.slice(match.index + match[0].length)}`;
      out.add(match[0].replace(/\.md#/, '#').replace('#', '\x1f'));
    }
    for (const id of line.replace(/[^0-9]+/g, ' ').split(' ')) if (id) out.add(`\x1f${id}`);
  }
  return [...out].sort(byCodePoint);
}

// What `jq -r 'FILTER // DEFAULT'` prints for one value, or null where jq fails.
function jqField(file, field, fallback) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(fsPath(file), 'utf8'));
  } catch {
    return null;
  }
  if (data !== null && (typeof data !== 'object' || Array.isArray(data))) return null;
  const value = data === null ? null : data[field];
  if (value === null || value === undefined || value === false) return fallback;
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

// The kind, or null where the shell returns 2.
export function planWorktreeKind(top, primary) {
  const record = `${dforgeDir('state', top)}/sdd/worktree.json`;
  let kind = 'none';
  if (nonEmpty(record)) {
    kind = jqField(record, 'kind', 'none');
    if (kind === null) return null;
    kind = kind.replace(/\r/g, '');
  }
  if (kind === 'none' && !sameFile(top, primary) && (`${top}/`.startsWith(`${primary}/.worktrees/`) || `${top}/`.startsWith(`${primary}/worktrees/`))) kind = 'made';
  return kind;
}

export function planCheckout(root, plan) {
  return scope(() => {
    let hit = null;
    try {
      hit = planLedgerAny(root, plan);
    } catch (error) {
      if (!(error instanceof ExitError)) throw error;
    }
    if (hit) return hit[1];
    const name = basenameOf(plan, '.md');
    for (const wt of worktreePaths(root).slice(1)) {
      const record = `${dforgeDir('state', wt)}/sdd/worktree.json`;
      if (nonEmpty(record) && (jqField(record, 'madeFor', '') ?? '').replace(/\r/g, '') === name) return wt;
    }
    return root;
  });
}

export function planLedgerNames(ledger, checkout, key) {
  return scope(() => {
    if (!isFile(ledger)) return false;
    let named = ledgerPlan(ledger);
    if (!named) return false;
    if (win32) named = cygpath(['-m'], named);
    if (checkout !== current.top && named.startsWith(`${checkout}/`)) named = named.slice(checkout.length + 1);
    return dforgeNameKey(captured(() => dforgeName(named))) === key;
  });
}

export function planLedgerTree(root, slug) {
  let primary = '';
  let found = '';
  for (const wt of worktreePaths(root)) {
    if (!primary) {
      primary = wt;
      continue;
    }
    if (!isDir(`${dforgeDir('state', wt)}/sdd/${slug}`)) continue;
    if (sameFile(wt, root)) return root;
    if (!found) found = wt;
  }
  if (found) return found;
  if (primary && isDir(`${dforgeDir('state', primary)}/sdd/${slug}`)) return primary;
  return root;
}

export function planLedger(plan) {
  return scope(() => {
    const ctx = planCtx(plan);
    dforgeStoresInit(ctx);
    const want = dforgeNameKey(dforgeName(plan, ctx));
    const file = `${dforgeLedgerDir(basenameOf(plan, '.md'), ctx)}/progress.md`;
    if (!isFile(file)) return null;
    let named = ledgerPlan(file);
    if (!named) return null;
    if (win32) named = cygpath(['-m'], named);
    return dforgeNameKey(dforgeName(named, ctx)) === want ? file : null;
  });
}

// awk's record lines: only a trailing \r is cut.
function awkFileLines(file) {
  return textLines(fs.readFileSync(fsPath(file), 'utf8')).map((line) => line.replace(/\r$/, ''));
}

// The awk's bounds(): [S, E], 1-based, of the header (TARGET 'H') or a task.
function amendedRange(lines, target) {
  const inFence = fenceReader();
  let start = 0;
  for (let i = 1; i <= lines.length; i++) {
    const k = inFence(lines[i - 1]) ? -1 : isTask(lines[i - 1]);
    if (target === 'H') {
      if (k >= 0) return [1, i - 1];
    } else if (start === 0 && k === awkNumber(target)) start = i;
    else if (start > 0 && k >= 0) return [start, i - 1];
  }
  if (target === 'H') return [1, lines.length];
  return [start, start > 0 ? lines.length : 0];
}

// The text plan_apply_amendments prints; ExitError 1 where it fails.
export function planApplyAmendments(plan, amend) {
  if (!amend || !nonEmpty(amend)) return fs.readFileSync(fsPath(plan), 'utf8').replace(/\r/g, '');
  const entries = [{ old: [], new: [], closed: new Set() }];
  let mode = '';
  let section = '';
  let open = '';
  for (const line of awkFileLines(amend)) {
    const entry = entries[entries.length - 1];
    if (mode !== '') {
      if (closeMarker(line, open)) {
        entry.closed.add(mode);
        mode = '';
      } else entry[mode].push(line);
      continue;
    }
    if (/^## A[0-9]+ (—|-) (Task [0-9]+|Header)[ \t]*$/.test(line)) {
      const target = line.replace(/^## A[0-9]+ (—|-) /, '').replace(/[ \t]+$/, '');
      entries.push({ id: line.split(/[ \t]+/)[1], target: target === 'Header' ? 'H' : target.replace(/^Task /, ''), old: [], new: [], closed: new Set() });
      section = '';
      continue;
    }
    if (/^### Old[ \t]*$/.test(line)) section = 'old';
    else if (/^### New[ \t]*$/.test(line)) section = 'new';
    else if (section !== '') {
      const fence = /^(````+|~~~~+)/.exec(line);
      if (fence) {
        open = fence[0];
        mode = section;
        section = '';
      }
    }
  }
  entries.shift();
  for (const entry of entries) {
    if (!entry.closed.has('old') || !entry.closed.has('new')) {
      throw new ExitError(1, `amendment ${entry.id} is not complete: it needs a closed Old and a closed New block`);
    }
  }
  let lines = awkFileLines(plan);
  for (const entry of entries) {
    const [start, end] = amendedRange(lines, entry.target);
    const k = entry.old.length;
    let hits = 0;
    let at = 0;
    if (start > 0 && k > 0) {
      for (let i = start; i + k - 1 <= end; i++) {
        if (entry.old.every((old, j) => lines[i + j - 1] === old)) {
          hits++;
          at = i;
        }
      }
    }
    if (hits !== 1) throw new ExitError(1, `amendment ${entry.id} does not apply`);
    lines = [...lines.slice(0, at - 1), ...entry.new, ...lines.slice(at - 1 + k)];
  }
  return lines.map((line) => `${line}\n`).join('');
}

export function planAmendmentsFile(plan) {
  return scope(() => {
    const ctx = planCtx(plan);
    if (topOf(ctx) === null) return null;
    const file = `${captured(() => dforgeLedgerDir(basenameOf(plan, '.md'), ctx))}/amendments.md`;
    return nonEmpty(file) ? file : null;
  });
}

// Returns when FILE belongs to the working directory's checkout; ExitError 2
// where the shell exits 2. ME is the command's name, the shell's $0.
export function planRequireSameProject(file, me) {
  scope(() => {
    const cwdTop = topOf(nativePath(pwd()));
    if (cwdTop === null) throw new ExitError(2, `${me}: not inside a git repository`);
    const planTop = topOf(dirnameOf(file)) ?? '';
    if (planTop === cwdTop) return;
    const roots = dforgeStoresInit();
    if (roots.docsStore === 'darkmem') {
      const dir = physicalDir(dirnameOf(file));
      const docs = physicalDir(roots.docsRoot);
      if (dir && docs && `${dir}/`.startsWith(`${docs}/`)) return;
    }
    throw new ExitError(2, `${me}: ${file} is in ${planTop || 'no git repository'}, but the working directory is in ${cwdTop}; run from inside the plan's worktree`);
  });
}

export function planFinalReviewState(ledger, dirGiven) {
  const dir = nativePath(dirGiven || pwd());
  const line = fileLines(ledger).filter((l) => l.startsWith('Final review: clean')).pop();
  if (line === undefined) return 'none';
  let head = /^Final review: clean \(commits [^ .]*\.\.([0-9A-Za-z]*)[,)]/.exec(line)?.[1] ?? '';
  if (!head) return 'current';
  const out = (args) => (git(['-C', dir, ...args]).stdout ?? '').replace(/\r/g, '').replace(/\n+$/, '');
  const now = out(['rev-parse', '--verify', '-q', 'HEAD']);
  if (!now) return 'current';
  const full = out(['rev-parse', '--verify', '-q', `${head}^{commit}`]);
  if (!full) return `rewritten ${head}`;
  if (full === now) return 'current';
  if (git(['-C', dir, 'merge-base', '--is-ancestor', full, now]).status !== 0) return `rewritten ${head}`;
  const chain = gitOut(['-C', dir, 'rev-list', '--first-parent', now]);
  if (chain === null) return `stale ${head}`;
  let from = full;
  const chainLines = chain.replace(/\r/g, '').split('\n');
  if (!chainLines.includes(full)) {
    const desc = gitOut(['-C', dir, 'rev-list', '--ancestry-path', `${full}..${now}`]);
    if (desc === null) return `stale ${head}`;
    const descendants = new Set(desc.replace(/\r/g, '').split('\n'));
    from = '';
    for (const commit of chainLines) if (descendants.has(commit)) from = commit;
    if (!from) return `stale ${head}`;
    const diff = git(['-C', dir, '-c', 'core.quotepath=off', 'diff-tree', '--cc', '-p', '--no-commit-id', from]);
    if (diff.status !== 0) return `stale ${head}`;
    const conflicted = [];
    let path_ = '';
    for (const l of textLines(diff.stdout)) {
      if (l.startsWith('diff --cc ')) path_ = l.slice(10);
      else if (l.startsWith('@@@ ') && path_ !== '' && !conflicted.includes(path_)) conflicted.push(path_);
    }
    const conflictedText = conflicted.join('\n').replace(/\r/g, '');
    if (conflictedText && planTouchesCode(dir, conflictedText)) {
      from = out(['rev-parse', '--verify', '-q', `${from}^1`]);
      if (!from) return `stale ${head}`;
    }
    head = out(['rev-parse', '--short', from]) || from;
  }
  const changed = gitOut(['-C', dir, 'log', '--format=', '--name-only', `${from}..${now}`]);
  if (changed === null) return `stale ${head}`;
  const paths = changed.replace(/\r/g, '').split('\n').filter((p) => p !== '').join('\n');
  if (!paths) return 'current';
  return planTouchesCode(dir, paths) ? `stale ${head}` : 'current';
}

export function planTouchesCode(dir, paths) {
  if (captured(() => dforgeDocsStore(dir)) !== 'local') return true;
  const top = nativePath((gitOut(['-C', dir, 'rev-parse', '--show-toplevel']) ?? '').replace(/\r/g, ''));
  const docs = nativePath(captured(() => dforgeDocsRoot(dir))).replace(/\/$/, '');
  return textLines(`${paths}\n`).some((p) => p !== '' && !`${top}/${p}`.startsWith(`${docs}/`));
}
