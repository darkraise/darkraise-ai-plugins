// dforge 6 is skills, prompts and agents: these checks hold the text together.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PLUGIN = fileURLToPath(new URL('../../plugins/dforge/', import.meta.url));
const SKILLS = ['using-dforge', 'planning', 'ui', 'verifying', 'handoff', 'debugging'];
const AGENTS = ['judge-opus', 'judge-fable', 'judge-sonnet-high'];
const LIMIT = 6000;

const read = (rel) => fs.readFileSync(path.join(PLUGIN, rel), 'utf8');
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full) : [full];
  });
}
function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(block, 'starts with a frontmatter block');
  return Object.fromEntries(block[1].split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim().replace(/^"|"$/g, '')]));
}
const markdown = files(PLUGIN).filter(file => file.endsWith('.md'));

test('the plugin ships the six skills, each small and named in its frontmatter', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'skills')).sort(), [...SKILLS].sort());
  for (const name of SKILLS) {
    const text = read(`skills/${name}/SKILL.md`);
    assert.ok(Buffer.byteLength(text) <= LIMIT, `${name}: ${Buffer.byteLength(text)} bytes, over ${LIMIT}`);
    const fields = frontmatter(text);
    assert.equal(fields.name, name);
    assert.ok(fields.description.startsWith('Use when') || fields.description.startsWith('Use before'), `${name}: the description says when to use it`);
  }
});

test('the plugin holds no script, hook or settings: only Markdown and its manifest', () => {
  const kinds = files(PLUGIN).map(file => path.relative(PLUGIN, file).replace(/\\/g, '/'))
    .filter(rel => !rel.endsWith('.md') && rel !== '.claude-plugin/plugin.json' && rel !== '.codex-plugin/plugin.json' && !rel.startsWith('LICENSES/'));
  assert.deepEqual(kinds, []);
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  assert.equal(manifest.name, 'dforge');
  assert.match(manifest.version, /^6\./);
});

test('every relative link in the plugin resolves', () => {
  for (const file of markdown) {
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/.test(target)) continue;
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), target)), `${path.relative(PLUGIN, file)} links ${target}`);
    }
  }
});

test('every skill and agent a text names exists', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'agents')).sort(), AGENTS.map(name => `${name}.md`).sort());
  for (const file of markdown) {
    const text = fs.readFileSync(file, 'utf8');
    for (const [, name] of text.matchAll(/dforge:([a-z][a-z-]*)/g)) {
      assert.ok(SKILLS.includes(name) || AGENTS.includes(name), `${path.relative(PLUGIN, file)} names dforge:${name}`);
    }
  }
  for (const name of AGENTS) {
    const fields = frontmatter(read(`agents/${name}.md`));
    assert.equal(fields.name, name);
    assert.ok(fields.model && fields.effort, `${name}: model and effort`);
    assert.ok(!/\b(Edit|Write|NotebookEdit)\b/.test(fields.tools), `${name}: a reviewer cannot edit`);
  }
});

test('the planning skill names each lens panel.md defines, and the panel has a judge', () => {
  const lenses = [...read('skills/planning/panel.md').matchAll(/^## ([a-z]+)\s*$/gm)].map(match => match[1]);
  assert.deepEqual(lenses, ['requirements', 'design', 'feasibility', 'verification', 'risk', 'ui']);
  assert.match(read('skills/planning/panel.md'), /^## The judge$/m);
  const skill = read('skills/planning/SKILL.md');
  for (const lens of lenses) assert.ok(skill.includes(`\`${lens}\``), `planning names the ${lens} lens`);
});

test('the plan template carries what the four steps read', () => {
  const template = read('skills/planning/plan-template.md');
  for (const part of ['**Asked:**', '**Panel:**', '**Approved:**', '## Design decisions', '## Decisions for the owner', '## Phases', '## Sessions', '## Acceptance', '## Gates', '## UI', '## Log']) {
    assert.ok(template.includes(part), part);
  }
});

test('the verification report gives every asked item one of the three rows the skill names', () => {
  const rows = ['done and checked', 'not verified', 'gap'];
  const skill = read('skills/verifying/SKILL.md').toLowerCase();
  const report = read('skills/verifying/report-template.md').toLowerCase();
  for (const row of rows) {
    assert.ok(skill.includes(row), `verifying names "${row}"`);
    assert.ok(report.includes(`| ${row} |`), `the report template has a "${row}" row`);
  }
});

test('a long build hands off between fresh sessions and resumes from the note', () => {
  const handoff = read('skills/handoff/SKILL.md');
  for (const part of ['## When to hand off', '## Write the note', '## Resume', '.handoff.md']) assert.ok(handoff.includes(part), part);
  assert.match(read('skills/using-dforge/SKILL.md'), /\*\*Hand off instead of filling the context\.\*\*[\s\S]*dforge:handoff/);
  assert.match(read('skills/planning/SKILL.md'), /\*\*Sessions\.\*\*/);
});
