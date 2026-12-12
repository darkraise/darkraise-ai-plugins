#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const USAGE = 'usage: build-antigravity [--out DIR] [--source REF] [--check]';
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const COPIED = ['skills', 'reference', 'scripts', 'criteria', 'config', 'LICENSES', 'README.md'];
const SKIPPED_SKILLS = new Set(['codex-auto-run', 'codex-cockpit']);
const EXCLUDED = ['.claude-plugin', '.codex-plugin', 'hooks', 'commands', 'tests', 'types'];
const MODELS = new Set(['inherit', 'pro', 'flash', 'flash_lite']);
const MIN_AGY = [1, 5, 29];

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { out: path.join(repoRoot, 'dist', 'antigravity'), source: null, check: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') opts.check = true;
    else if ((arg === '--out' || arg === '--source') && i + 1 < argv.length && argv[i + 1] !== '') {
      opts[arg.slice(2)] = argv[++i];
    } else throw new UsageError(USAGE);
  }
  opts.out = path.resolve(opts.out);
  return opts;
}

export function buildPackage(pluginDir, outDir) {
  const manifestFile = path.join(pluginDir, '.claude-plugin', 'plugin.json');
  const overlay = path.join(pluginDir, 'antigravity');
  for (const need of [manifestFile, path.join(overlay, 'hooks.json'), path.join(overlay, 'agents')]) {
    if (!fs.existsSync(need)) throw new Error(`missing ${path.relative(pluginDir, need)}`);
  }
  const pkg = path.join(outDir, 'dforge');
  fs.rmSync(pkg, { recursive: true, force: true });
  fs.mkdirSync(pkg, { recursive: true });
  const skillsDir = path.join(pluginDir, 'skills');
  for (const entry of COPIED) {
    const from = path.join(pluginDir, entry);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(pkg, entry), {
      recursive: true,
      // An excluded name is dropped at any depth: scripts/lib/core/hooks holds
      // the Claude Code hook bodies, which Antigravity never runs.
      filter: src => {
        const base = path.basename(src);
        if (EXCLUDED.includes(base) && fs.statSync(src).isDirectory()) return false;
        return path.dirname(src) !== skillsDir || !SKIPPED_SKILLS.has(base);
      },
    });
  }
  fs.cpSync(path.join(overlay, 'agents'), path.join(pkg, 'agents'), { recursive: true });
  fs.copyFileSync(path.join(overlay, 'hooks.json'), path.join(pkg, 'hooks.json'));
  const source = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const manifest = {};
  for (const key of ['name', 'version', 'description', 'author']) {
    if (key in source) manifest[key] = source[key];
  }
  fs.writeFileSync(path.join(pkg, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return pkg;
}

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r/g, '');
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  return match ? match[1].split('\n') : null;
}

// A key counts as set when its line has a value, or a block value follows on
// indented lines (a YAML list or a folded scalar).
function field(lines, key) {
  const at = lines.findIndex(l => l.startsWith(`${key}:`));
  if (at < 0) return null;
  const inline = lines[at].slice(key.length + 1).trim();
  const block = [];
  for (let i = at + 1; i < lines.length && /^[ \t]+\S/.test(lines[i]); i++) block.push(lines[i].trim());
  return { inline, block };
}

const unquote = s => s.replace(/^(['"])(.*)\1$/, '$2');

function isList(value) {
  if (!value) return false;
  if (value.inline === '') return value.block.length > 0 && value.block.every(l => /^- \S/.test(l));
  return /^\[.*\]$/.test(value.inline);
}

function hookCommands(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => hookCommands(n, out));
  else if (node && typeof node === 'object') {
    if (typeof node.command === 'string') out.push(node.command);
    Object.values(node).forEach(n => hookCommands(n, out));
  }
  return out;
}

export function checkPackage(pkg) {
  const failures = [];
  const fail = (rule, rel) => failures.push(`build-antigravity: ${rule}: ${rel.split(path.sep).join('/')}`);

  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'plugin.json'), 'utf8')); } catch { /* reported below */ }
  const author = manifest?.author;
  if (!manifest || typeof manifest !== 'object'
    || !['name', 'version', 'description'].every(k => typeof manifest[k] === 'string')
    || !(typeof author === 'string' || (author && typeof author === 'object' && typeof author.name === 'string'))) {
    fail('plugin-json', 'plugin.json');
  }

  let hooks = null;
  try { hooks = JSON.parse(fs.readFileSync(path.join(pkg, 'hooks.json'), 'utf8')); } catch { fail('hooks-json', 'hooks.json'); }
  if (hooks) {
    for (const command of hookCommands(hooks)) {
      for (const token of command.split(/\s+/).filter(t => /^\.\.?\//.test(t))) {
        const rel = path.normalize(token);
        if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(path.join(pkg, rel))) fail('hook-path', rel);
      }
    }
  }

  const agentsDir = path.join(pkg, 'agents');
  const agents = fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter(n => n.endsWith('.md')).sort() : [];
  for (const name of agents) {
    const rel = path.join('agents', name);
    const lines = frontmatter(path.join(agentsDir, name)) ?? [];
    if (!isList(field(lines, 'tools'))) fail('tools-list', rel);
    const model = field(lines, 'model');
    if (!model || !MODELS.has(unquote(model.inline))) fail('model', rel);
  }

  const skillsDir = path.join(pkg, 'skills');
  const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir, { withFileTypes: true }).filter(d => d.isDirectory()) : [];
  for (const dir of skills.map(d => d.name).sort()) {
    const rel = path.join('skills', dir, 'SKILL.md');
    const file = path.join(pkg, rel);
    if (!fs.existsSync(file)) continue;
    const lines = frontmatter(file) ?? [];
    const set = key => { const v = field(lines, key); return v && (v.inline !== '' || v.block.length > 0); };
    if (!set('name') || !set('description')) fail('skill-frontmatter', rel);
  }

  for (const name of EXCLUDED) if (fs.existsSync(path.join(pkg, name))) fail('excluded', name);
  return failures;
}

function agyAtLeast(min) {
  const r = spawnSync('agy', ['--version'], { encoding: 'utf8', timeout: 5000 });
  if (r.status !== 0) return false;
  const m = String(r.stdout).match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return false;
  const v = m.slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
  return true;
}

export function runCheck(pkg, { agy = true } = {}) {
  const failures = checkPackage(pkg);
  if (agy && !agyAtLeast(MIN_AGY)) console.error(`build-antigravity: agy validation skipped: agy ${MIN_AGY.join('.')} or later is not on PATH`);
  if (agy && agyAtLeast(MIN_AGY)) {
    const r = spawnSync('agy', ['plugin', 'validate', '--strict', pkg], { encoding: 'utf8', timeout: 120000 });
    if (r.status !== 0) {
      process.stderr.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
      failures.push('build-antigravity: agy-validate: .');
    }
  }
  for (const line of failures) console.log(line);
  return failures.length ? 1 : 0;
}

function git(args) {
  const r = spawnSync('git', ['-C', repoRoot, ...args], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr || '').trim()}`);
}

export function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (error) { console.error(error.message); return 2; }
  let pkg;
  if (opts.source) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-antigravity-'));
    const tree = path.join(tmp, 'tree');
    try {
      git(['worktree', 'add', '--detach', tree, opts.source]);
      pkg = buildPackage(path.join(tree, 'plugins', 'dforge'), opts.out);
    } catch (error) {
      console.error(`build-antigravity: ${error.message}`);
      return 2;
    } finally {
      if (fs.existsSync(tree)) {
        try { git(['worktree', 'remove', '--force', tree]); } catch (error) { console.error(`build-antigravity: ${error.message}`); }
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    try { pkg = buildPackage(path.join(repoRoot, 'plugins', 'dforge'), opts.out); } catch (error) {
      console.error(`build-antigravity: ${error.message}`);
      return 2;
    }
  }
  console.log(`build-antigravity: built ${pkg}`);
  return opts.check ? runCheck(pkg) : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
