// The stores resolver of lib/roots.sh and the path primitives it stands on,
// read in process. With { native: true } the caller passes native paths and
// the resolver starts only git: no cygpath and no bash.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { ConfigError, modeLines, resolveStores } from '../darkmem-config.mjs';
import { facts } from './git.mjs';
import { fsPath, toNative } from './paths.mjs';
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

export function warn(text) {
  process.stderr.write(`${text}\n`);
}

export function stat(file, native = false) {
  try {
    return fs.statSync(native ? file : fsPath(file));
  } catch {
    return null;
  }
}

export const isFile = (file, native = false) => Boolean(stat(file, native)?.isFile());
export const exists = (file) => stat(file) !== null;

// [ A -ef B ]
export function sameFile(a, b) {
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

const cygpaths = new Map();
registerReset(() => cygpaths.clear());

export function cygpath(args, p) {
  const key = `${args.join(' ')}\0${p}`;
  if (!cygpaths.has(key)) {
    const result = childProcess.spawnSync('cygpath', [...args, p], { encoding: 'utf8' });
    cygpaths.set(key, result.status === 0 ? result.stdout.replace(/\n+$/, '') : p);
  }
  return cygpaths.get(key);
}

// dr_native_path
export function nativePath(p) {
  return win32 ? toNative(p) : p;
}

// `git -C DIR rev-parse --show-toplevel`, or null. facts() caches by the
// directory's spelling, so a relative one is made absolute first.
export function topOf(dir, { native = false } = {}) {
  const absolute = dir.startsWith('/') || /^[A-Za-z]:/.test(dir) ? dir : `${process.cwd().replace(/\\/g, '/')}/${dir}`;
  return facts(absolute, { native })?.top ?? null;
}

// ---- lib/dforge-dir.sh -----------------------------------------------------

export const LEAF = { state: '.dforge', docs: 'docs/dforge' };

export function dforgeDir(kind, root) {
  return `${root || '.'}/${LEAF[kind]}`;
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

export function dforgeDarkmemPossible({ native = false } = {}) {
  const home = process.env.HOME || '';
  if (!home) return true;
  let text = '';
  try {
    const config = `${home}/.dforge/config.json`;
    text = fs.readFileSync(native ? config : fsPath(config), 'utf8');
  } catch {}
  return text.split('\n').some((line) => /"darkmem"[ \t\r\v\f]*:/.test(line)) || isFile(`${home}/.dforge/stores.json`, native);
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

// darkmem-config.mjs --mode, in process: what roots.sh reads from its output.
// Native mode spells a root as git does, C:/…, without cygpath.
function darkmemRoots(dir, native) {
  const spell = native ? (p) => (win32 ? p.replace(/\\/g, '/') : p) : dforgePath;
  let lines;
  try {
    const stores = resolveStores({ cwd: fs.realpathSync(native ? dir : nativePath(dir)) });
    if (!stores.worktreeRoot) throw new ExitError(2, 'darkmem-config: not inside a git repository');
    lines = modeLines(stores);
  } catch (error) {
    if (error instanceof ConfigError) throw new ExitError(2, `darkmem-config: ${error.message}`);
    throw error;
  }
  const roots = { docsStore: '', docsRoot: '', progressStore: '', ledgerRoot: '', handoffDir: '', project: '' };
  for (const line of lines) {
    const [kind, store = '', root = '', ...extra] = line.split('\t');
    if (kind === 'documents') Object.assign(roots, { docsStore: store, docsRoot: spell(root) });
    else if (kind === 'progress') Object.assign(roots, { progressStore: store, ledgerRoot: spell(root), handoffDir: spell(extra.join('\t')) });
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
export function dforgeStoresInit(dir, { native = false } = {}) {
  const d = dir || pwd();
  const home = process.env.HOME || '';
  const mode = native ? 'native' : 'shell';
  const asked = `${mode}|${home}|${pwd()}|${d}`;
  if (current.key && current.asked === asked) return current;
  const top = topOf(native ? d : nativePath(d), { native }) ?? '';
  const key = `${mode}|${home}|${top || `nogit:${d}`}`;
  if (current.key === key) {
    current = { ...current, asked };
    return current;
  }
  let roots = resolved.get(key);
  if (!roots) {
    roots = !top || !dforgeDarkmemPossible({ native }) ? localRoots(d, top) : darkmemRoots(d, native);
    resolved.set(key, roots);
  }
  current = { ...roots, top, key, asked };
  return current;
}

export const dforgeDocsRoot = (dir) => scope(() => dforgeStoresInit(dir).docsRoot);
export const dforgeDocsStore = (dir) => scope(() => dforgeStoresInit(dir).docsStore);
export const dforgeProgressStore = (dir) => scope(() => dforgeStoresInit(dir).progressStore);
export const dforgeLedgerDir = (slug, dir) => scope(() => `${dforgeStoresInit(dir).ledgerRoot}/${slug}`);
