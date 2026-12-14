import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { COMMANDS } from '../../plugins/dflow/lib/cli.mjs';
import { LENSES } from '../../plugins/dflow/lib/plan.mjs';
import { PLUGIN } from './helpers.mjs';

const SKILLS = ['plan', 'build', 'review', 'ship', 'status', 'init', 'hud'];
const LIMIT = 6000;

function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(block, 'starts with a frontmatter block');
  return Object.fromEntries(block[1].split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
}

function markdownFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? markdownFiles(full) : entry.name.endsWith('.md') ? [full] : [];
  });
}

test('the plugin ships exactly the seven skills, each small enough to survive compaction whole', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'skills')).sort(), [...SKILLS].sort());
  for (const name of SKILLS) {
    const text = fs.readFileSync(path.join(PLUGIN, 'skills', name, 'SKILL.md'), 'utf8');
    assert.ok(Buffer.byteLength(text) <= LIMIT, `${name}: ${Buffer.byteLength(text)} bytes, over ${LIMIT}`);
    const fields = frontmatter(text);
    assert.equal(fields.name, name);
    assert.ok(fields.description.length >= 40 && fields.description.length <= 1024, `${name}: description length`);
  }
});

test('the skills invoked by name only are marked so', () => {
  for (const name of SKILLS) {
    const fields = frontmatter(fs.readFileSync(path.join(PLUGIN, 'skills', name, 'SKILL.md'), 'utf8'));
    assert.equal(fields['disable-model-invocation'] === 'true', ['init', 'hud'].includes(name), name);
  }
});

test('every dflow command named in a skill, an agent or a workflow exists', () => {
  const files = [...markdownFiles(path.join(PLUGIN, 'skills')), ...markdownFiles(path.join(PLUGIN, 'agents')), path.join(PLUGIN, 'workflows/deep-review.js'), path.join(PLUGIN, 'workflows/plan-panel.js')];
  const named = new Set();
  for (const file of files) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/(?:`|^\s*|bin\/dflow" )dflow ([a-z-]+)/gm)) named.add(match[1]);
  }
  assert.ok(named.size >= 15, `only ${named.size} commands found; the pattern no longer matches`);
  assert.deepEqual([...named].filter(name => !COMMANDS[name]), []);
});

test('every review action a skill, an agent or a workflow names exists, and none names a retired one', () => {
  const files = [...markdownFiles(path.join(PLUGIN, 'skills')), ...markdownFiles(path.join(PLUGIN, 'agents')), path.join(PLUGIN, 'workflows/deep-review.js'), path.join(PLUGIN, 'workflows/plan-panel.js')];
  const actions = COMMANDS.review[1].split(' | ');
  const text = files.map(file => fs.readFileSync(file, 'utf8')).join('\n');
  const named = new Set([...text.matchAll(/dflow review ([a-z]+)/g)].map(match => match[1]));
  assert.ok(named.size >= 6, `only ${[...named].join(', ')} found; the pattern no longer matches`);
  assert.deepEqual([...named].filter(action => !actions.includes(action)), []);
  for (const retired of ['dflow amend', '--extra', '--weaken', 'verifyTimeout', 'maxRatio', 'maxSuiteGrowth', 'review pack --task', 'verify failed']) assert.ok(!text.includes(retired), retired);
});

test('the agents name a model and an effort, and the reviewer cannot edit', () => {
  const reviewer = frontmatter(fs.readFileSync(path.join(PLUGIN, 'agents/reviewer.md'), 'utf8'));
  const worker = frontmatter(fs.readFileSync(path.join(PLUGIN, 'agents/worker.md'), 'utf8'));
  assert.deepEqual([reviewer.model, reviewer.effort, worker.model, worker.effort], ['opus', 'medium', 'sonnet', 'medium']);
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) assert.ok(reviewer.disallowedTools.split(', ').includes(tool), tool);
});

test('the workflow script starts with a literal meta and runs to a result', async () => {
  const source = fs.readFileSync(path.join(PLUGIN, 'workflows/deep-review.js'), 'utf8');
  assert.match(source, /^export const meta = \{\n {2}name: 'deep-review',/);
  const AsyncFunction = (async () => {}).constructor;
  const body = source.replace(/^export const meta/, 'const meta');
  const calls = [];
  const agent = async (prompt, options) => {
    calls.push(options);
    return options.schema.properties.recorded ? { recorded: [`F${calls.length}`], notChecked: '' } : { confirmed: ['F1'], refuted: ['F2'] };
  };
  const run = stubArgs => new AsyncFunction('args', 'agent', 'parallel', 'phase', 'log', body)(stubArgs, agent, thunks => Promise.all(thunks.map(thunk => thunk())), () => {}, () => {});
  assert.deepEqual(await run({ pack: '.dflow/review/x/pack.md' }), { complete: true, missingLenses: [], recorded: ['F1', 'F2'], confirmed: ['F1'], refuted: ['F2'], notChecked: [] });
  assert.deepEqual(calls.map(options => [options.agentType, options.model]), [['dflow:reviewer', 'opus'], ['dflow:reviewer', 'opus'], ['dflow:reviewer', 'sonnet']]);
  await assert.rejects(run(undefined), /deep-review needs args/);

  // A reviewer that fails is named, and the review is not complete.
  const failing = async (prompt, options) => (options.label === 'review:risk' ? null : agent(prompt, options));
  const partial = await new AsyncFunction('args', 'agent', 'parallel', 'phase', 'log', body)({ pack: 'p' }, failing, thunks => Promise.all(thunks.map(thunk => thunk())), () => {}, () => {});
  assert.deepEqual([partial.complete, partial.missingLenses], [false, ['risk']]);

  // A pack in parts gets one correctness reviewer per part, and one risk
  // reviewer per part only when the plan sets a risk.
  const parts = [{ n: 1, files: ['src/a.mjs'], lines: 2000 }, { n: 2, files: ['tests/a.test.mjs'], lines: 1500 }];
  calls.length = 0;
  const split = await run({ pack: 'p', parts });
  assert.deepEqual(calls.map(options => options.label), ['review:correctness:1', 'review:correctness:2', 'verify']);
  assert.deepEqual([split.complete, split.reviewedParts], [true, [1, 2]]);
  calls.length = 0;
  await run({ pack: 'p', parts, risk: true });
  assert.deepEqual(calls.map(options => options.label), ['review:correctness:1', 'review:risk:1', 'review:correctness:2', 'review:risk:2', 'verify']);
  const failingPart = async (prompt, options) => (options.label === 'review:correctness:2' ? null : agent(prompt, options));
  const short = await new AsyncFunction('args', 'agent', 'parallel', 'phase', 'log', body)({ pack: 'p', parts }, failingPart, thunks => Promise.all(thunks.map(thunk => thunk())), () => {}, () => {});
  assert.deepEqual([short.complete, short.reviewedParts, short.missingLenses], [false, [1], ['correctness:2']]);
});

test('panel.md holds one heading for each lens a plan can need', () => {
  const text = fs.readFileSync(path.join(PLUGIN, 'skills/plan/panel.md'), 'utf8');
  const headings = [...text.matchAll(/^## (\S+)\s*$/gm)].map(match => match[1]);
  for (const lens of LENSES) assert.equal(headings.filter(heading => heading === lens).length, 1, lens);
});

test('the plan-panel workflow runs a reviewer per lens and one judge, and names a lens that did not run', async () => {
  const source = fs.readFileSync(path.join(PLUGIN, 'workflows/plan-panel.js'), 'utf8');
  assert.match(source, /^export const meta = \{\n {2}name: 'plan-panel',/);
  const AsyncFunction = (async () => {}).constructor;
  const body = source.replace(/^export const meta/, 'const meta');
  const parallel = thunks => Promise.all(thunks.map(thunk => thunk()));
  const run = (stubArgs, stub) => new AsyncFunction('args', 'agent', 'parallel', 'phase', 'log', body)(stubArgs, stub, parallel, () => {}, () => {});
  const lenses = ['requirements', 'design', 'feasibility', 'verification', 'risk'];
  const calls = [];
  const agent = async (prompt, options) => {
    calls.push({ prompt, ...options });
    return options.schema.properties.recorded ? { recorded: [`F${calls.length}`] } : { confirmed: ['F1'], refuted: ['F2'] };
  };
  const panel = '/plugins/dflow/skills/plan/panel.md';
  await assert.rejects(run({ plan: 'p.md', lenses }, agent), /panel/);
  const result = await run({ plan: 'docs/dflow/plans/p.md', lenses, panel }, agent);
  assert.deepEqual(result, { complete: true, lenses, missingLenses: [], recorded: ['F1', 'F2', 'F3', 'F4', 'F5'], confirmed: ['F1'], refuted: ['F2'] });
  assert.deepEqual(calls.map(call => [call.agentType, call.model, call.effort]), Array(6).fill(['dflow:reviewer', 'opus', 'high']));
  for (const [index, lens] of lenses.entries()) {
    assert.ok(calls[index].prompt.includes(`Read the heading \`## ${lens}\` of ${panel}`), calls[index].prompt);
    assert.match(calls[index].prompt, new RegExp(`## ${lens}\\b`));
    assert.match(calls[index].prompt, new RegExp(`--lens ${lens}\\b`));
  }
  assert.match(calls[5].prompt, /dflow review judge/);

  const failing = async (prompt, options) => (options.label === 'lens:design' ? null : agent(prompt, options));
  const partial = await run({ plan: 'p.md', lenses, panel }, failing);
  assert.deepEqual([partial.complete, partial.missingLenses, partial.lenses], [false, ['design'], lenses.filter(lens => lens !== 'design')]);
  await assert.rejects(run(undefined, agent), /plan-panel needs args/);
});
