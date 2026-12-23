// dforge 6 is skills, prompts and agents, plus the cockpit mod for Claude
// Code: these checks hold the text together and keep the mod in its folders.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PLUGIN = fileURLToPath(new URL('../../plugins/dforge/', import.meta.url));
// The game studio skills, taken over from game-development-studio, each with its references.
const GAME = {
  'game-visual-debugging': ['capture-workflow.md'],
  'game-performance-optimization': ['optimization-loop.md'],
  'game-asset-production': ['commands.md', 'prepare.md'],
  'game-asset-vendoring': ['commands.md'],
  'game-development-studio': ['routes.md'],
};
const SKILLS = ['using-dforge', 'brainstorming', 'planning', 'ui', 'verifying', 'handoff', 'debugging', ...Object.keys(GAME)];
const AGENTS = ['judge-opus', 'judge-fable', 'judge-sonnet-high'];
const LIMIT = 6000;
// The reference files are short as well (D18b), in bytes: the two that hold the rules of the folder, the branch and the worktree get more.
const REFERENCE_LIMITS = { 'handoff/away.md': 3000, 'handoff/auto-run.md': LIMIT, 'handoff/codex-run.md': 3500, 'handoff/deferred.md': LIMIT, 'handoff/note.md': 4000, 'handoff/reconcile.md': 3000, 'planning/background.md': 3000, 'planning/no-agents.md': 3000, 'planning/panel.md': 4000, 'planning/parts.md': 4000, 'planning/plan-template.md': LIMIT, 'planning/worktree.md': LIMIT, 'using-dforge/commands.md': 3000, 'using-dforge/contract.md': 3000, 'using-dforge/parallel.md': 3000, 'using-dforge/try-it.md': 3000, 'using-dforge/work-folder.md': LIMIT, 'verifying/landing.md': LIMIT, 'verifying/reviewer.md': 4000 };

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
// The plugin's files as git sees them, tracked or new: a --plugin-dir load
// lays gitignored type declarations beside the mod, which are not the plugin's.
const own = () => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', '.'], { cwd: PLUGIN, encoding: 'utf8', timeout: 30_000 })
  .split('\n').filter(Boolean).filter(rel => fs.existsSync(path.join(PLUGIN, rel)));
// Commands the cockpit mod answers, which a text may name beside the skills and agents.
const COMMANDS = ['cockpit'];

test('the plugin ships its skills, each small and named in its frontmatter', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'skills')).sort(), [...SKILLS].sort());
  for (const name of SKILLS) {
    const text = read(`skills/${name}/SKILL.md`);
    assert.ok(Buffer.byteLength(text) <= LIMIT, `${name}: ${Buffer.byteLength(text)} bytes, over ${LIMIT}`);
    const fields = frontmatter(text);
    assert.equal(fields.name, name);
    assert.ok(fields.description.startsWith('Use when') || fields.description.startsWith('Use before'), `${name}: the description says when to use it`);
  }
});

test('the new reference files stay short', () => {
  for (const [name, limit] of Object.entries(REFERENCE_LIMITS)) {
    const size = Buffer.byteLength(read(`skills/${name}`));
    assert.ok(size <= limit, `${name}: ${size} bytes, over ${limit}`);
  }
});

test('the plugin holds no script or settings: Markdown, its manifests, the cockpit mod in hooks/, types/ and its command, and in hooks/ the Codex hooks and the program for heavy runs', () => {
  const kinds = own()
    .filter(rel => !rel.endsWith('.md') && rel !== '.claude-plugin/plugin.json' && rel !== '.codex-plugin/plugin.json' && !rel.startsWith('LICENSES/'))
    .filter(rel => !rel.startsWith('hooks/') && !rel.startsWith('types/'));
  assert.deepEqual(kinds, []);
  assert.deepEqual([...new Set(own().filter(rel => rel.startsWith('hooks/')).map(rel => rel.split('/')[1]))].sort(), ['cockpit', 'codex', 'heavy.mjs', 'hooks.json']);
  const extraMarkdown = own().filter(rel => rel.endsWith('.md') && !/^(skills|agents|LICENSES)\//.test(rel) && rel !== 'README.md');
  assert.deepEqual(extraMarkdown, COMMANDS.filter(name => fs.existsSync(path.join(PLUGIN, `commands/${name}.md`))).map(name => `commands/${name}.md`));
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  assert.equal(manifest.name, 'dforge');
  assert.match(manifest.version, /^6\./);
});

test('the mod reaches Claude Code only: Codex loads the skills and its own run hooks', () => {
  const codex = JSON.parse(read('.codex-plugin/plugin.json'));
  assert.equal(codex.skills, './skills/');
  assert.equal(codex.hooks, './hooks/codex/hooks.json');
  assert.deepEqual(Object.keys(JSON.parse(read('hooks/codex/hooks.json')).hooks).sort(), ['Interrupt', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  assert.deepEqual(JSON.parse(read('hooks/hooks.json')).modules, ['./cockpit/register.tsx']);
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
      assert.ok(SKILLS.includes(name) || AGENTS.includes(name) || COMMANDS.includes(name), `${path.relative(PLUGIN, file)} names dforge:${name}`);
    }
  }
  for (const name of AGENTS) {
    const fields = frontmatter(read(`agents/${name}.md`));
    assert.equal(fields.name, name);
    // By its family alone: a new generation comes in by itself (H3.16).
    assert.match(fields.model, /^(?:fable|opus|sonnet|haiku)$/, name);
    assert.ok(fields.effort, `${name}: effort`);
    // A question that a search, the history or a small check settles is no guess (E3.21).
    assert.deepEqual(fields.tools.split(', ').sort(), ['Bash', 'Glob', 'Grep', 'Read'], name);
    assert.match(flatText(`agents/${name}.md`), /running a check that shows a defect/, name);
    assert.ok(!/\b(Edit|Write|NotebookEdit)\b/.test(fields.tools), `${name}: a reviewer cannot edit`);
  }
});

test('the planning skill names each lens panel.md defines, and the panel has a judge', () => {
  const lenses = [...read('skills/planning/panel.md').matchAll(/^## ([a-z]+)\s*$/gm)].map(match => match[1]);
  assert.deepEqual(lenses, ['requirements', 'design', 'feasibility', 'verification', 'risk', 'ui']);
  assert.match(read('skills/planning/panel.md'), /^## The judge$/m);
  const skill = read('skills/planning/SKILL.md');
  for (const lens of lenses) assert.ok(skill.includes(`\`${lens}\``), `planning names the ${lens} lens`);
  assert.match(flatText('skills/planning/SKILL.md'), /Then one judge \(`dforge:judge-opus`\)/, 'its findings go to a judge before anything is fixed');
});

test('the panel is one reviewer over every lens, and a further round only for a lens the judge names', () => {
  const skill = read('skills/planning/SKILL.md');
  assert.match(skill, /Dispatch one reviewer\s+\(`dforge:judge-fable`\)/);
  assert.doesNotMatch(skill, /one reviewer per lens/);
  assert.match(skill, /A further round, of one reviewer, is only for the lenses the judge\s+named or a fix that reshaped the plan/);
  const panel = read('skills/planning/panel.md');
  assert.match(panel, /\[<lens>\]/);
  assert.match(panel, /lenses that need a further\s+round/);
  assert.match(panel, /through each lens its\s+dispatch names, one after another/);
  assert.match(panel, /End with one line per lens: what you did not check\./);
});

test('the plan template carries what the four steps read', () => {
  const template = read('skills/planning/plan-template.md');
  for (const part of ['## Asked', '**Panel:**', '**Approved:**', '## Design decisions', '## Decisions for the owner', '## Phases', '## Sessions', '## Acceptance', '## Gates', '## UI', '## Log']) {
    assert.ok(template.includes(part), part);
  }
});

test('D11: the template names the two forms of "## Sessions" the cockpit reads, and the feasibility lens checks them', () => {
  const sessions = read('skills/planning/plan-template.md').split('## Sessions')[1].split('\n## ')[0];
  assert.match(sessions, /^Session 1: phases 1-2 · Session 2: phase 3 · Session 3: Verify — each ends with a handoff note$/m);
  assert.match(sessions, /the cockpit reads (this|that) line or a `\| Session \| Phases \|` table/);
  const feasibility = read('skills/planning/panel.md').split('## feasibility')[1].split('\n## ')[0];
  assert.match(feasibility, /`## Sessions`/);
  assert.match(feasibility, /`\| Session \| Phases \|` table/);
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

test('Verify fixes Medium and above and lists Low findings, with Fable as reviewer when the plan had the risk lens', () => {
  const skill = read('skills/verifying/SKILL.md').replace(/\s+/g, ' ');
  assert.ok(skill.includes('Fix each confirmed Blocker, High and Medium finding'));
  assert.ok(skill.includes('List each confirmed Low finding in the report and leave it'));
  assert.ok(skill.includes("`dforge:judge-fable` when the plan's panel read it through the `risk` lens"));
  assert.ok(read('skills/verifying/report-template.md').includes('**Low, listed and not fixed:**'));
});

test('a long build hands off between fresh sessions and resumes from the note', () => {
  const handoff = read('skills/handoff/SKILL.md');
  for (const part of ['## When to hand off', '## Write the note', '## Resume', '.handoff.md']) assert.ok(handoff.includes(part), part);
  assert.match(read('skills/using-dforge/SKILL.md'), /\*\*Hand off instead of filling the context\.\*\*[\s\S]*dforge:handoff/);
  assert.match(read('skills/planning/SKILL.md'), /\*\*Sessions\.\*\*/);
  // The whole list of what ends a session, so that nothing else does (B3.38).
  assert.match(flatText('skills/handoff/SKILL.md'), /At the end of a phase, when: - the plan's `## Sessions` line ends this session here; - the context is past the handoff budget[^;]*; - the cockpit says that one more phase like the largest would pass the budget; - the owner stops, or the work waits on something outside the session\. Commit the phase first/);
});

const flatText = rel => read(rel).replace(/\s+/g, ' ');
const contract = () => flatText('skills/using-dforge/contract.md');

// A folder with these files, gone with the test.
function toy(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dforge-skills-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

// What a skill has a session type goes to the host's shell, whichever that is: the lines it prints in each one here.
function inEachShell(command, cwd) {
  const powershell = ['-NoProfile', '-NonInteractive', '-Command'];
  return [[process.env.DR_TEST_BASH ?? 'bash', '-c'], ['sh', '-c'], ['pwsh', ...powershell], ['powershell', ...powershell]].flatMap(([shell, ...args]) => {
    const { error, stdout, stderr } = spawnSync(shell, [...args, command], { cwd, encoding: 'utf8', timeout: 30_000 });
    return error?.code === 'ENOENT' ? [] : [{ lines: stdout.split(/\r?\n/).filter(Boolean).sort(), said: `${shell}: ${stderr}` }];
  });
}

// ---- Brainstorming ----

test('D14: brainstorming is one short file of five steps that ends in chat, with the asks in one file', () => {
  assert.deepEqual(files(path.join(PLUGIN, 'skills/brainstorming')).map(file => path.basename(file)), ['SKILL.md']);
  const text = read('skills/brainstorming/SKILL.md');
  assert.match(frontmatter(text).description, /^Use when the owner has an idea, a concern or a question about what to build, before the asks are settled - /);
  assert.deepEqual([...text.split('## The design file')[0].matchAll(/^(\d)\. /gm)].map(match => match[1]), ['1', '2', '3', '4', '5']);
  const flat = text.replace(/\s+/g, ' ');
  assert.match(flat, /Ask only for decisions/);
  assert.match(flat, /Say so when an idea is weak/);
  assert.match(flat, /does not depend on another open one, together, numbered, each with your recommended answer/);
  assert.match(flat, /always with the smallest one that gives the value/);
  assert.match(flat, /throwaway try/);
  assert.match(flat, /the asks, numbered, in the owner's words/);
  assert.match(flat, /not worth building/);
  assert.match(flat, /not permission to build/);
  assert.doesNotMatch(flat, /[Nn]o document|^- A document/);
  assert.match(text, /^## Red flags$/m);
});

test('D15: the router and planning name brainstorming', () => {
  assert.match(read('skills/using-dforge/SKILL.md'), /^\|[^\n]*\| dforge:brainstorming \|$/m);
  const planning = flatText('skills/planning/SKILL.md');
  assert.match(planning, /not settled yet goes to dforge:brainstorming first/);
});

test('a small, obvious change needs no plan, and anything more, or one that turns out bigger, gets one (C3.19)', () => {
  const router = flatText('skills/using-dforge/SKILL.md');
  for (const words of ['| Plan | anything more than a small, obvious change | dforge:planning |', 'A small, obvious change (no open decision, no risk) needs no plan', 'One that turns out bigger stops and gets a plan.']) assert.ok(router.includes(words), words);
});

// ---- What a talk and its plan share (plan 2026-12-22-2345-the-words, D3) ----

test('contract: both skills read it before they do anything, and both files have the asks in the one shape the cockpit reads', async () => {
  const { parsePlan, promptForm } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const { problemsOf } = await import('../../plugins/dforge/hooks/cockpit/check.mjs');
  const link = '[contract.md](../using-dforge/contract.md)';
  inOrder(flatText('skills/brainstorming/SKILL.md'), [`First read ${link}`, '1. **Look first**']);
  inOrder(flatText('skills/planning/SKILL.md').split('## 1. Read first')[1], [`First ${link}`, 'look for a `plan.md`', '## 2. Write the plan']);
  for (const text of [fenced('skills/brainstorming/SKILL.md', '# '), read('skills/planning/plan-template.md')]) assert.match(text, /\n## Asked\n\n1\. <item, in the owner's words/);
  assert.deepEqual(parsePlan(read('skills/planning/plan-template.md')).askNumbers, [1, 2]);
  assert.deepEqual(problemsOf('design', fenced('skills/brainstorming/SKILL.md', '# ')), []);
  // A part's plan keeps the numbers of its design. A dropped ask in the contract's form is none: struck out behind its number it would count, and a report without a row for it keeps the branch.
  const dropped = /`(~~2\. [^`]+)`/.exec(read('skills/using-dforge/contract.md').replace(/\s+/g, ' '))[1];
  assert.deepEqual(parsePlan(`# a\n\n## Asked\n\n1. b\n${dropped}\n3. c\n5. d\n`).askNumbers, [1, 3, 5]);
  assert.match(contract(), /one that was given is never given again/);
  assert.match(contract(), /under the numbers of its design, gaps and all/);
  // The talk's last line is one that the cockpit can send.
  const lines = [...contract().split('## Where the talk ends')[1].matchAll(/`(Plan [^`]+)`/g)].map(match => match[1].replace("<the design's path>", 'docs/dforge/work/2026-05-02-0930-export/design.md'));
  assert.equal(lines.length, 2);
  for (const text of lines) assert.deepEqual(promptForm({ text, isCode: true }, 'D:/work/shop'), { kind: 'plan', path: 'docs/dforge/work/2026-05-02-0930-export/design.md' }, text);
});

test('contract: what a design settles is not asked again, and each of its asks and open lines ends somewhere', () => {
  const part = contract().split('## From the design to the plan')[1].split('## The status')[0];
  assert.match(part, /under Decided is settled: ask none of it again/);
  assert.match(part, /Each line under Open gets settled/);
  assert.match(part, /Each ask of the design ends in a phase, in the plan's "Out of scope" with the reason, or in another part/);
});

// Told to search, real planners wrote "nothing left" over an open finding they had not looked for: the command stands there, and prints it.
// `grep --include={…}` printed nothing in dash, which reads as "nothing left" too, and PowerShell stopped at the braces.
test('contract: its look prints what is open from before, in every shell, also where Git ignores the folder', t => {
  const [, look] = /skips what Git ignores: `([^`]+)`/.exec(contract());
  const open = ['one/deferred.md', 'one/design.md', 'two/verify.md'].map(name => `docs/dforge/work/${name}`);
  const dir = toy(t, { '.gitignore': 'docs/dforge/\n', ...Object.fromEntries([...open, 'docs/dforge/work/two/plan.md'].map(name => [name, '# a\n\n- src/export.js\n'])) });
  execFileSync('git', ['init', '-q'], { cwd: dir, timeout: 30_000 });
  for (const { lines, said } of inEachShell(look.replace('<them>', 'import|export'), dir)) assert.deepEqual(lines, open.map(name => `${name}:3:- src/export.js`), said);
  // Where the folder is not, as in a worktree of a project that ignores it, it prints nothing either.
  assert.match(contract(), /Run this at the root of the main checkout, and of the worktree you stand in/);
});

test('planning: what a plan has to say before the owner leaves it to a run', async () => {
  const { KINDS, parseItems } = await import('../../plugins/dforge/hooks/cockpit/deferred.mjs');
  const template = read('skills/planning/plan-template.md');
  const partOf = heading => template.split(`\n## ${heading}\n`)[1].split('\n## ')[0];
  assert.match(partOf('What reading the code found'), /^- Taken out or replaced[^\n]*: lives on in <place>, or dropped/m);
  assert.match(partOf('Decisions for the owner'), /^3\. Needed from you before the build/m);
  assert.match(partOf('Approvals'), /a key as its variable: \$NAME/);
  assert.match(partOf('Acceptance'), /where the owner's words leave two, is a question under Decisions for the owner/);
  // What is put off goes where the next planning looks. Real sessions read the kind's name alone and wrote an item that the cockpit cannot read, or filled in a line of the template and wrote no file: the form stands whole, in the steps, behind the status that each of them sets.
  const later = /set its design's `\*\*Status:\*\*`, `planned — plan\.md`, and write what only waits, [^:]*`deferred\.md` beside the plan: `(## 1\. [^`]+)`, under it `([^`]+)`, `([^`]+)` and `([^`]+)`/.exec(flatText('skills/planning/SKILL.md')).slice(1);
  const [item] = parseItems(later.join('\n'));
  assert.ok(KINDS.includes(item.kind));
  assert.deepEqual([item.kind, item.affects, item.why], ['later', { phases: [], asks: [] }, '<why>']);
  // Three of 27 plans were changed at their approval, and three defects of one such ask were found only at Verify.
  assert.match(flatText('skills/planning/SKILL.md').split('## 4. One approval')[1], /What they add or reshape the judge reads first/);
});

test('planning: the reader has the owner\'s own words, and asks what the plan takes away and what a screen has to hold', () => {
  assert.match(flatText('skills/planning/SKILL.md').split('## 3. The panel')[1], /with the plan's path, the owner's messages it comes from, word for word, and \[panel\.md\]/);
  const lens = name => flatText('skills/planning/panel.md').split(`## ${name} `)[1].split(' ## ')[0];
  assert.match(lens('requirements'), /an ask of the owner's messages, or of the design this comes from, missing/);
  // Seven of eighteen real plans said that nothing was left from before and had not looked, eight had no item for what the design puts off.
  assert.match(lens('requirements'), /Run the search of \[contract\.md\]\([^)]*\) yourself: does "Left from before" tell what it prints\? Is what only waits an item of `deferred\.md`\?/);
  // The rewrite of 2026-12-14 listed the files it dropped, not what they had held.
  assert.match(lens('design'), /What the plan drops or replaces: does it say what that held, and what holds it now\?/);
  assert.match(lens('ui'), /each with its sizes and themes\? Can the platform draw them\?/);
  // An ask with no phase is not built, and a check that passes without it says it was (C3.29).
  assert.match(lens('requirements'), /Is every asked item carried into a phase and an acceptance line/);
  assert.match(lens('verification'), /would that check fail if the item were not met\?/);
});

// ---- Checks and gates ----

test('D8: a phase check is short, covers what changed, and is not run twice for nothing', () => {
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /at most about a minute and runs only what the change can reach/);
  assert.match(rules, /A longer one belongs to the plan's Gates/);
  assert.match(rules, /next phase starts once the check has passed, but for what was red before, and the phase is committed/);
  assert.match(rules, /not run again until something it covers changes/);
  assert.match(rules, /After a fix, run the failing test first, then the check once/);
});

// Plan 2026-12-22-2345-the-words: what a build loses when its session does not read it here.
test('a check passes by its own exit code, a commit holds its own files alone, and what is not the build\'s stays (D3.45, D3.02, F3.57, D3.15)', () => {
  const rules = flatText('skills/using-dforge/SKILL.md').split('## Rules for the build')[1];
  assert.match(rules, /pass by their own exit code, read before the phase is marked: `\| tail` hides it without `set -o pipefail`, and one that was cut off has not passed/);
  assert.match(rules, /by name: `git add -- <files> && git commit -- <files>`\. The subject has 72 characters at most, the body the why in 3 lines\./);
  assert.match(rules, /never stash, reset or clean them away/);
  // The report's "Not in scope, noticed" takes these lines of the Log.
  assert.match(rules, /Log adjacent problems \(`Noticed: …`\), fix none/);
});

test('asked what is left, a session looks where Git and a search from the root show nothing (C3.77)', () => {
  // `done but for` too: its last part has landed, and nothing else tells of the ask that is open (C3.71).
  assert.match(flatText('skills/using-dforge/SKILL.md'), /What is left: each `docs\/dforge\/work\/\*\/design\.md` whose `\*\*Status:\*\*` is not or partly planned or `done but for` an ask, each plan there with no `verify\.md`, and each `deferred\.md`\. Look in the folder itself/);
});

test('D9: nobody waits for a long command, and a subagent waits in the foreground', () => {
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /can pass a minute \(a gate, an install, a CI run\) starts in the background/);
  assert.match(rules, /does not touch the files it reads/);
  assert.match(rules, /Never poll or sleep/);
  assert.match(rules, /in a subagent, which nothing wakes, run it in the foreground with a time limit/);
});

// The rule itself stands where every session reads it; its forms and what follows are behind the link (plan 2026-12-22-2345-the-words, D2).
test('a command in the background has an end, in every session, and commands.md says how', () => {
  const rule = flatText('skills/using-dforge/SKILL.md').match(/- \*\*Nobody waits for a long command\.\*\*.*?(?= - \*\*)/)[0];
  for (const words of ['Never poll or sleep', 'In every session one in the background has an end', '`timeout -k 10 45m gh run watch …`', '[commands.md](commands.md)']) assert.ok(rule.includes(words), `${words}: ${rule}`);
  const how = flatText('skills/using-dforge/commands.md');
  for (const words of ["an hour's silence costs the session its prompt cache", 'A server gets none, nor does a long job that a limit would throw away', '`timeout -k 10 45m gh run watch …`', 'Wait-Job $j -Timeout 2700', 'start it again twice at most. Then tell the owner what hangs', '`<command> > <file> 2>&1`']) assert.ok(how.includes(words), words);
});

// Plan 2026-12-22-2345-the-words, D9: the program reaches a session by words alone, the mark in the plan, the clause in Verify, the lines in commands.md.
test('a heavy gate waits its turn: the plan marks it, Verify sends there, and commands.md has the lines and what the program says', async () => {
  const { parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  // The plan carries the way with the mark: a session that closes the last part of a design runs its Gates and reads no Verify.
  const mark = /^- <name>: `<command>` — budget <seconds> s<, (`heavy` \(dforge:using-dforge's commands\.md\)) when it fills the machine or measures time>$/m.exec(read('skills/planning/plan-template.md'))[1];
  assert.deepEqual(parsePlan(`# a\n\n## Gates\n\n- Browser flows: \`npm run e2e\` — budget 900 s, ${mark}\n`).gates, [{ name: 'Browser flows', isCi: false }], 'the mark is no part of the name that the report repeats');
  assert.match(flatText('skills/verifying/SKILL.md'), /One marked `heavy` waits its turn among all sessions here: run it by \[commands\.md\]\(\.\.\/using-dforge\/commands\.md\)'s "A heavy one"/);
  const part = flatText('skills/using-dforge/commands.md').split('## A heavy one')[1].split(' ## ')[0];
  const lines = [...part.matchAll(/- (\w+): `node '<this folder>\/([^']+)' '<command>' ([^`]+)`/g)];
  assert.deepEqual(lines.map(([, shell, , behind]) => [shell, behind]), [['bash', '> <file> 2>&1'], ['PowerShell', '*> <file>']]);
  for (const [, , rel] of lines) assert.equal(path.join(PLUGIN, 'skills/using-dforge', rel), path.join(PLUGIN, 'hooks/heavy.mjs'));
  // Sessions of three projects asked each other for quiet windows for a week, each answer a whole context written anew.
  assert.match(part, /ask no session for quiet/);
  // Told after the lines, a real session put `timeout 45m` before them: that counts the wait too, and on Windows leaves the command alive.
  assert.match(part.split(' - bash:')[0], /put no `timeout` around it/);
  // Behind a `&` the shell that started it is gone at once, and outside Windows the program ends its command within a second: a gate that never ran, read as one that failed.
  assert.match(part.split('The head of the file')[0], /Start it as the host's own background task[^.]*; one behind a `&` or `nohup` ends with the shell that started it/);
  // Told of the wait in other words than the program's own, a session takes it for a hang and starts another.
  const program = read('hooks/heavy.mjs');
  for (const [told, said] of [['`waits for the run in <folder>, since 14:02`', '`the run in ${said.folder}, since ${'], ['it `starts`', "say('starts')"], ['`runs beside`', 'runs beside ${'], ['may wait 15 minutes', 'DFORGE_HEAVY_WAIT ?? 15'], ['the command has 45 minutes from there (`--limit <minutes>`', "'--limit' ? Number(args.splice(0, 2)[1]) : 45"]]) {
    assert.ok(part.includes(told), told);
    assert.ok(program.includes(said), said);
  }
});

// Seen on 2026-12-23: a test's helper started a `ping` every 100 ms, the test hung, and with 32,842 of them the machine went down.
test('what a test or a script starts ends by itself, for who builds and for who reviews (D10)', () => {
  assert.match(flatText('skills/using-dforge/SKILL.md').split('## Rules for the build')[1], /\*\*What a test or a script starts ends by itself:\*\* a fixed number of programs, each with an end inside it/);
  assert.match(flatText('skills/verifying/reviewer.md'), /4\. Look for what breaks:[^#]*a program that a test or a script starts in no fixed number or with no end inside it/);
});

test('what only a replaced mechanism could bring about goes with it: a reviewer looks for it (D3.200)', () => {
  assert.match(flatText('skills/verifying/reviewer.md'), /4\. Look for what breaks:[^#]*a state, a branch or a warning that only what the diff replaced could bring about/);
});

// The host reads no file over 1 MiB, and register.tsx is one module: it is taken apart before that (H3.40).
test('no file of the cockpit comes near the megabyte that the host reads at most (H3.40)', () => {
  const heavy = files(path.join(PLUGIN, 'hooks/cockpit')).map(file => [path.basename(file), Math.round(fs.statSync(file).size / 1024)]).filter(([, kilobytes]) => kilobytes > 700);
  assert.deepEqual(heavy, []);
});

test('D10: gates follow the changed files, and one that CI runs is not run here', () => {
  const planning = flatText('skills/planning/SKILL.md');
  assert.match(planning, /\*\*Gates\.\*\*[^*]*the files the work changes[^*]*the project's rules/);
  assert.match(planning, /\*\*Gates\.\*\*[^*]*`on CI`/);
  const template = flatText('skills/planning/plan-template.md');
  assert.match(template, /On CI: /);
  assert.match(template, /failures known before the work, by name/);
  const verifying = flatText('skills/verifying/SKILL.md');
  assert.match(verifying, /A gate CI runs on the push is not run here, nor a suite that cannot pass on this machine at all: its row says `on CI` until its run is read/);
  assert.match(flatText('skills/verifying/report-template.md'), /pass, known failures only \/ fail [^|]*\/ on CI/);
});

test('D11: the long gates run beside the review, a timed one alone and last, and only reached ones again', () => {
  const verifying = flatText('skills/verifying/SKILL.md');
  assert.match(verifying, /long gates first, in the background/);
  assert.match(verifying, /the review and the UI go on beside them/);
  assert.match(verifying, /Run each gate the plan names once/);
  assert.match(verifying, /measures time runs alone, last/);
  assert.match(verifying, /only the gates those fixes can reach/);
});

test('D12: known failures are listed by name, others run once at the base, in a folder of its own', () => {
  const verifying = flatText('skills/verifying/SKILL.md');
  assert.match(verifying, /by name, in the project's rules or the plan's Gates/);
  assert.match(verifying, /`pass, known failures only`/);
  // Drive over of 2026-12-20: a Verify stashed the checkout for this look, and the reviewer's diff with it; the owner's changes would have gone the same way.
  assert.match(verifying, /not on that list once at the base, in a `git worktree add --detach` removed after, never by stash or checkout/);
});

// ---- Judging (plan 2026-12-22-2345-the-words, phase 1) ----

test('the review reads the change alone, right in every shell, and looks for what no gate shows', () => {
  const review = flatText('skills/verifying/SKILL.md').split('## 1. Review')[1].split('## 2.')[0];
  // `>` breaks each letter outside ASCII in Windows PowerShell 5.1, with exit 0; a tracked plan and its mockups are no changed lines.
  assert.ok(review.includes("`git diff --output=<file> <base>..HEAD -- ':!docs/dforge'`"), review);
  const reviewer = flatText('skills/verifying/reviewer.md');
  // The gates run on the disk that has the file, and a loosened test is green.
  assert.match(reviewer, /`git status --short`: a file the work needs that is not committed is a finding/);
  assert.match(reviewer, /an old test that the diff loosens, skips, deletes or gives a longer limit/);
  assert.match(reviewer, /End with a line for each asked item, `<n>: <where the change delivers it>`, `in part, <what lacks>`/);
});

test('a finding is shown by a quote or a failing command, and the judge tries to refute it, in a form that is written down (C3.56, E3.56, E3.16)', () => {
  const [panel, itsJudge] = flatText('skills/planning/panel.md').split('## The judge');
  const [reviewer, judge] = flatText('skills/verifying/reviewer.md').split('## The judge');
  for (const [text, rules] of [
    [panel, ['evidence: <quote from the plan or the code, with its path>', 'Report only what you can show']],
    [itsJudge, ['read the plan line and the code it cites and try to refute it', 'Reply one line per finding: `F<n> confirmed|refuted — <reason>`']],
    [reviewer, ['evidence: <exact quote at that line, or a command that fails while the defect exists>', 'Report every finding you can show; none you cannot']],
    [judge, ['read the lines it cites and try to refute it. Reply one line per finding, `F<n> <ruling> — <reason>`', '- `confirmed <severity>`: it holds', '- `refuted`: you can show that it is wrong', '- `beyond the asks`: it is true, but wants more than the asked items need']],
  ]) for (const rule of rules) assert.ok(text.includes(rule), rule);
});

test('the judge of a review has an order of its own, and the skill names it', () => {
  // Two of three kept orders were made up on the spot: one had the reviewer judge itself.
  assert.match(read('skills/verifying/reviewer.md'), /^## The judge$/m);
  assert.match(flatText('skills/verifying/SKILL.md'), /rules on the findings, by "The judge" there/);
  // Only the fixes of findings went to the judge: a gate made green by asking less was read by nobody (E3.112). And the fix's diff alone: of the whole one again the judge cannot say what is `gone`.
  assert.match(flatText('skills/verifying/SKILL.md'), /send the fix's diff to the judge once, a red gate's with it/);
  assert.match(flatText('skills/verifying/reviewer.md'), /of a red gate's fix, whether it mends the work or has the check ask less/);
});

test('each judge knows the file of its instructions itself, and who reads in the place of one that is refused', () => {
  // The host fills the variable in when it loads an agent (tried on Claude Code 2.1.355), so a dispatch that names no file leaves nobody without an order.
  const named = name => [...read(`agents/${name}.md`).matchAll(/`\$\{CLAUDE_PLUGIN_ROOT\}\/([^`]+)`/g)].map(match => match[1]);
  for (const name of ['judge-fable', 'judge-opus']) assert.deepEqual(named(name), ['skills/planning/panel.md', 'skills/verifying/reviewer.md'], name);
  assert.deepEqual(named('judge-sonnet-high'), ['skills/verifying/reviewer.md']);
  for (const rel of AGENTS.flatMap(named)) assert.ok(fs.existsSync(path.join(PLUGIN, rel)), rel);
  // Met where the refusal is: the session has this line before it, and no file.
  assert.match(frontmatter(read('agents/judge-fable.md')).description, /Refused or at its limit: dforge:judge-opus reads in its place/);
});

test('the screens are compared by one who drove none of them, as they stand after the last fix', () => {
  // Four screens that lacked an approved row had passed with the driver's own "yes".
  const three = flatText('skills/verifying/SKILL.md').split('## 3. UI')[1].split('## 4.')[0];
  assert.match(three, /after a fix drive again the flows it can reach/);
  assert.match(three, /`dforge:judge-sonnet-high` does so, by "The pictures" in reviewer\.md, told the paths and not what you saw/);
  assert.match(read('skills/verifying/reviewer.md'), /^## The pictures$/m);
});

test('debugging has an end, and on its way neither shows a secret nor takes the owner\'s changes along', () => {
  const text = flatText('skills/debugging/SKILL.md');
  assert.match(text, /go back to step 2; after three more, say what you tried and ask/);
  assert.match(text, /or to loosen a test, skip it or give it more time/);
  // The owner's uncommitted changes stand in the same files.
  assert.match(text, /Take that back by hand, never by `git stash`, `checkout`, `restore` or `reset`/);
  // An evidence file goes out with the pull request where Git tracks the folder.
  assert.match(text, /Of a secret say whether it is set, never its value: not in a command's output, not in `evidence\/`/);
  // Each of these hides a fault of timing until a slower machine meets it (D3.90).
  assert.match(text, /Stop and rethink when: .* - you are about to add a sleep, a retry or a special case for the failing input/);
});

// ---- Closing, one note, reconciling ----

test('D1: a plan is closed by its Closed line or by a clean report, and the owner closes it', () => {
  const template = read('skills/planning/plan-template.md');
  // A hint in a field reads as filled once its <> are gone: the lines hold a dash.
  assert.match(template, /\*\*Panel:\*\* -\n\*\*Approved:\*\* -\n\*\*Closed:\*\* -\n/);
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /`\*\*Closed:\*\* <date> — <why>` under `\*\*Approved:\*\*`/);
  assert.match(rules, /accepts the report or gives the plan up/);
  const verifying = flatText('skills/verifying/SKILL.md');
  assert.match(verifying, /every asked row done and checked, no gate failed or still `on CI`, closes the plan by itself/);
});

test('A6: a plan has at most one note, and none once its report is written', () => {
  const handoff = flatText('skills/handoff/SKILL.md');
  assert.match(flatText('skills/handoff/note.md'), /At most one note per plan/);
  assert.match(handoff, /dforge:verifying deletes the note once the report is written/);
  assert.match(flatText('skills/verifying/SKILL.md'), /delete the plan's handoff note/);
  assert.match(flatText('skills/using-dforge/SKILL.md'), /delete its handoff note/);
  const run = flatText('skills/handoff/auto-run.md');
  assert.match(run, /The session that writes the report ends the run by that alone: it needs neither a note nor one of these lines/);
});

test('asked 1: only the prompt says auto run (plan 2026-12-18-2202-cockpit-run-stops, D2)', () => {
  const run = flatText('skills/handoff/auto-run.md');
  // The stop line says what the owner does; how the run goes on is the cockpit's to say.
  assert.match(run, /`Auto run stopped: <reason>`: one sentence that says what the owner has to do or settle, and nothing of how the run goes on: the cockpit shows that\./);
  assert.match(run, /Never write "tell me approved", "say go on" or the like/);
  // The prompt says it is an auto run; a note never does.
  assert.match(run, /A note never says that the work is an auto run: the prompt of each session says so/);
  // A stop the plan names is taken with its phase done and its note written, so that the stop is clean:
  // a real session that stopped with no note gave the reconcile line at Go on (Verify's drive stop-row).
  // Plan 2026-12-19-1336-parallel-bg-sessions, phase 1: a real session wrote its note before the commit, its Where line
  // ending in "see git log", and Go on read the clean stop as one that ended early: the commit comes first, and the note names it.
  assert.match(run, /- a `- Stop: <what the owner does>` step of the plan, taken once the phase's other steps and its `\(done\)` mark are committed, and then the handoff note is written;/);
  assert.match(run, /Write the note before either line and after the last commit: its `\*\*Where:\*\*` line ends in the head's sha7, never in other words, since the cockpit reads it to tell a clean stop from a session that ended early; and leave no agent or shell running but what a `Stays:` line names\./);
  const template = flatText('skills/planning/plan-template.md');
  assert.doesNotMatch(read('skills/planning/plan-template.md'), /^## Auto run/m);
  assert.match(template, /- Stop: <what the owner does, when the phase needs them; its last step>, once the phase is committed and the handoff note written/);
  assert.match(template, /A plan has no `## Auto run` section: how a run goes is the cockpit's and dforge:handoff's/);
  const readme = flatText('README.md');
  assert.doesNotMatch(readme, /three sessions more than planned/);
  assert.match(readme, /It has no session cap/);
  assert.match(readme, /waits out a 5-hour or 7-day usage limit by itself, once, and goes on from the note in a fresh session/);
  assert.match(readme, /a full context goes on once in a fresh session/);
  assert.match(readme, /two sessions in a row that finish no phase/);
  assert.match(readme, /the row under the stop says how to go on: `\/dforge:cockpit run`, or `a` in the cockpit/);
});

test('D3: a phase is marked when its work starts, from which commit, and whose files were open then', () => {
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /`\(building from <sha7>\)`/);
  assert.match(rules, /\*\*Mark the phase you start\*\*, before you read for it/);
  assert.match(rules, /not committed by itself/);
  assert.match(rules, /`Owner's files: <paths>`/);
  assert.match(read('skills/planning/plan-template.md'), /## Phases\n\n<[^>]*\(building from [^>]*>/);
});

test('D6: an interrupted build is taken up by reconcile.md, its steps in order', () => {
  const skill = flatText('skills/handoff/SKILL.md');
  assert.ok(skill.includes('[reconcile.md](reconcile.md)'));
  assert.match(skill, /marked `\(building from …\)` that this session did not start/);
  assert.match(skill, /description: .*interrupted/);
  assert.ok(flatText('skills/handoff/auto-run.md').includes('[reconcile.md](reconcile.md)'));
  const text = flatText('skills/handoff/reconcile.md');
  const steps = ['**Git.**', '**Work.**', '**Processes.**', '**Check.**', '**Log.**'].map(step => text.indexOf(step));
  assert.ok(steps.every((at, index) => at > (steps[index - 1] ?? 0)), String(steps));
  assert.match(text, /git rev-parse --git-path index\.lock/);
  assert.match(text, /only when no git process runs/);
  // What a reset or a clean takes along of the owner's has no second copy (D3.04).
  assert.match(text, /Throw away or redo nothing uncommitted without their word, in an auto run only the run's own \(\[auto-run\.md\]\(auto-run\.md\)\), and that file by file, never by `reset --hard`, `clean` or `stash`/);
  assert.match(text, /stop one only on their word/);
  assert.match(text, /An auto run stops none/);
  assert.match(text, /before anything is built on the work/);
});

test('D9: a turn of an auto run may end on a command that still runs', () => {
  assert.match(flatText('skills/handoff/auto-run.md'), /A turn may also end with neither line while a long command/);
});

// ---- Worktrees ----

test('D16: planning asks where to build beside how, in the words the cockpit hears, and links the steps', () => {
  const skill = flatText('skills/planning/SKILL.md');
  for (const part of ['header `Where`', "`Where should <the plan's path> be built?`", '`This checkout`', '`New worktree`', '[worktree.md](worktree.md)']) assert.ok(skill.includes(part), part);
  assert.match(skill, /recommended when the checkout has uncommitted changes/);
  assert.match(skill, /in a linked worktree[^.]*outside Git/);
});

test('D16: the worktree is made in order: the checkout, the line and the copy, the install, then the line to start there', () => {
  const text = flatText('skills/planning/worktree.md');
  const steps = ['worktree add .claude/worktrees/<piece> -b dforge/<piece> <commit>', '`.claude/worktrees/.gitignore`', '`**Worktree:** .claude/worktrees/<piece>`', "copy the plan's files", "the project's install", "`cd '<the worktree's absolute path>'; claude"].map(step => text.indexOf(step));
  assert.ok(steps.every((at, index) => at > (steps[index - 1] ?? 0)), String(steps));
  assert.match(text, /named `<piece>\.\*`, with the dot/);
  assert.match(text, /always relative to the main checkout/);
  assert.match(text, /finished before the turn ends/);
  assert.match(text, /Commit nothing on the owner's branch/);
});

test('D16: the worktree is closed from the main checkout, and nothing in it goes without the owner\'s word', () => {
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /The owner picks how/);
  // A design.md that was talked on here while its plan was built there: before anything is moved, deleted or copied over it.
  // One real session skipped it as the first sentence of a long step: it is the first of a list, and a command.
  assert.match(closing, / 3\. In order: - `[^`]+` the plan's folder here with the worktree's: what changed here beside the plan stays, as `<name>\.main\.md`\. Name it\. - Move the plan's files here to `<folder>\.aside`, those alone/);
  const steps = ['Take the Worktree, Branch and Landing lines out', 'commit all the plan\'s files', '`git -C <worktree>`', '`<folder>.aside`', '`git merge dforge', '`git merge --abort`', 'put the copies back', '`git ls-files --others', '`git worktree remove', '`git branch -d'].map(step => closing.indexOf(step));
  assert.ok(steps.every((at, index) => at > (steps[index - 1] ?? -1)), String(steps));
  assert.match(closing, /On their word/);
  // Phase 5's pr drive (plan 2026-12-21-2012-worktrees): the Worktree and Branch lines go at step 1, so the main checkout sees a pull request (D3); only the Landing line waits for the copy.
  assert.match(closing, /When Git ignores its folder the Landing line stays until the copy of step 3/);
  assert.match(closing, /those alone that the branch brings \(`git diff --name-only HEAD\.\.\.dforge\/<piece>`\)/);
  assert.match(closing, /`pull request, before the push` \(step 1, then/);
  assert.match(closing, /When it does not succeed, `git merge --abort` if one is in progress, put the copies back/);
  assert.match(closing, /one by one: `git ls-files --others -- ':!<folder>'`, run there, with a `:!` for each folder the install made/);
  assert.match(closing, /Never force a removal/);
});

// `diff` is another command in PowerShell: with `-r` it opened no file and said the same of equal folders as of others, and the worktree's files went over what was newer here.
test('D16: before anything is copied over it, a file that changed here is told from one only here or only there, in every shell', t => {
  const [, compare] = /In order: - `([^`]+)` the plan's folder here with the worktree's/.exec(flatText('skills/planning/worktree.md'));
  const dir = toy(t, { 'here/plan.md': 'the same\n', 'here/design.md': 'talked on\n', 'here/feedback.md': 'new\n', 'there/plan.md': 'the same\n', 'there/design.md': 'as it was\n', 'there/evidence/gate.txt': 'green\n' });
  for (const { lines, said } of inEachShell(`${compare} here there`, dir)) assert.deepEqual(lines, ['A\tthere/evidence/gate.txt', 'D\there/feedback.md', 'M\there/design.md'], said);
});

test('D16: the session itself lands an accepted worktree by the steps, and hands the owner no bare merge', () => {
  for (const skill of ['using-dforge', 'verifying']) {
    const text = flatText(`skills/${skill}/SKILL.md`);
    assert.match(text, /read dforge:planning's worktree\.md and take the steps of "Close it" yourself/, skill);
    assert.match(text, /a bare `git merge` and `git worktree remove` lose the plan's ignored files/, skill);
  }
});

// Plan 2026-12-19-1044-multi-plan-skills, asked 1 (D1, D2, D4): Where first and alone, a line to start in the worktree, closed from the main checkout.
test('asked 1: Where first, a line to start there', () => {
  const five = flatText('skills/planning/SKILL.md').split('## 5. How to build it')[1].split('## Red flags')[0];
  inOrder(five, ['ask first, alone, header `Where`', "`Where should <the plan's path> be built?` and no other word", 'On `New worktree` take the steps of [worktree.md](worktree.md), "Make it"', 'ask nothing more', 'On `This checkout`, in a linked worktree and outside Git, ask header `Build`', "`How should <the plan's path> be built?`"]);
  assert.doesNotMatch(five, /Beside it/);
  const making = flatText('skills/planning/worktree.md').split('## Close it')[0];
  assert.ok(making.includes("`cd '<the worktree's absolute path>'; claude 'Ask how <the plan's path in the worktree> is built (dforge:planning §5).'`"));
  assert.ok(making.includes("`Ask how <the plan's path> is built (dforge:planning §5).`"), 'the folder and the prompt on another host');
  assert.match(making, /in either shell/);
  assert.match(making, /the last line of your message, alone, in backticks/i);
  assert.doesNotMatch(read('skills/planning/worktree.md'), /EnterWorktree|ExitWorktree/);
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /A session in the main checkout closes it/);
  assert.match(closing, /It lands in the default branch in the main checkout, a stacked part's too/);
  assert.match(closing, /not on the default branch, has a build in hand, or has uncommitted changes in the way[^.]*stop and tell the owner which/);
  assert.ok(closing.includes("`**Landed:** <date> <the commit on the default branch>, from <the branch's last commit>`"));
  assert.match(closing, /each `docs\/dforge\/work\/\*\/design\.md` of the worktree whose `\*\*Follows:\*\*` names this plan too, with its folder/);
  // Verify review F1: the four landings D4 names, and the line a pull request's second Close takes.
  for (const landing of ['`merge`', '`pull request, before the push`', '`pull request, merged`', '`leave the branch`', "`Close …: pull request, merged.`"]) assert.ok(closing.includes(landing), landing);
  inOrder(closing, ['`pull request, before the push` (step 1, then [landing.md](../verifying/landing.md) §3: push, open it, write its line; give the `Close …: pull request, merged.` line)', '`pull request, merged` (the others, `git pull` for the merge, if `gh pr view` says MERGED)']);
  // Of this checkout's plan the same: with the line of its request in the plan the cockpit offers It is merged.
  assert.match(closing, /its lines kept till landed, a pull request too\. Else/);
  // Verify review F2: a stacked part built without a worktree lands in the default branch, not its parent's.
  assert.match(closing, /the branch its `\*\*From:\*\*` line names, in an older plan its Log, or for a stacked part the default branch/);
  for (const rel of ['skills/using-dforge/SKILL.md', 'skills/verifying/SKILL.md']) assert.doesNotMatch(read(rel), /ExitWorktree/, rel);
  // Who closes a worktree's plan, and the prompt, stand in "Close it", where using-dforge sends every session that lands one.
  assert.ok(closing.includes("told `Close <the plan's absolute path in the worktree>: <landing>.`"));
  const verify = flatText('skills/verifying/SKILL.md');
  assert.ok(verify.includes("`cd '<the main checkout>'; claude 'Close <the plan's absolute path in the worktree>: <landing>.'`"));
  assert.doesNotMatch(verify, /the landing the owner picks/);
  assert.match(verify, /on another host the folder and the `Close …` prompt/);
  const readme = flatText('README.md');
  assert.match(readme, /gives you the line to start there/);
  assert.match(readme, /a session in your main checkout closes it/);
  assert.match(readme, /starts the host's plain `claude`/);
});

// Plan 2026-12-19-1336-parallel-bg-sessions, asked 1 (D1, D2, D6, D10): with the cockpit Where offers Background, and the session ends with the line it gives.
test('asked 1: Background', async () => {
  const { BACKGROUND_WHY } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const five = flatText('skills/planning/SKILL.md').split('## 5. How to build it')[1];
  // A sentence of its own, read before the dialog: only with the cockpit's line, in a main checkout, its order, and where to go on it.
  inOrder(five, ['ask first, alone, header `Where`', "With the cockpit's line a main checkout's `Where` also offers `Background`, first for a design's part, with uncommitted changes or another plan in the way; on it take [background.md](background.md).", 'On `New worktree` take the steps of [worktree.md](worktree.md), "Make it"', 'ask nothing more']);
  assert.doesNotMatch(five, /## Red flags/);
  // The red flag lives in the verification lens, which asks the same.
  assert.match(flatText('skills/planning/panel.md').split('## verification')[1].split('## risk')[0], /"works" with no way to see it/);
  // Phase 4's words for §2, written with this phase for the room they take.
  assert.match(flatText('skills/planning/SKILL.md'), /\*\*Sessions\.\*\*[^*]*On Claude Code phases are built in order: propose no `in parallel` group; elsewhere `phases 2-4 in parallel` only where/);
  const background = flatText('skills/planning/background.md');
  inOrder(background, [
    '1. **A part waits for its parents.**', '`Depends on`', "its `verify.md` in its live folder: the worktree its main-checkout copy names in `**Worktree:**` while it has one, else the main checkout", 'gets no worktree',
    '2. **The worktree.**', '"Make it", steps 1-4',
    '3. **The message.**', 'one line that the worktree is made', "The message comes after the cockpit's words", 'built in the background', 'a plain `claude` may start another', '`claude agents`, `claude attach` and `claude stop` too need that profile, set as the lines set it', "`claude agents --json --cwd '<the main checkout>'`", '`a`', '`claude attach <its id>`', 'idle with no run', '`claude stop <its id>`', "or the cockpit's Remove of its worktree once the plan has landed, which stops it first", "one account's limits", '`manual`', "`Plan <the design's path> part <n> with dforge:planning.`",
    "4. **The cockpit's line, last.**", 'Only when its words give it', 'bash, then PowerShell',
  ]);
  assert.match(background, /The cockpit starts it when the turn that made the worktree ends, and tells you what to say; this session starts nothing/);
  assert.match(background, /`Background` has the description that the cockpit's line under dforge:planning gives, word for word/);
  // The description the cockpit gives word for word says what the session asks no more.
  assert.match(BACKGROUND_WHY, /with no more questions/);
  assert.ok(flatText('skills/planning/parts.md').includes("Its report is its `verify.md` in its live folder: the worktree its main-checkout copy names in `**Worktree:**` while it has one, else the main checkout."));
  const step5 = flatText('skills/planning/worktree.md').split('## Close it')[0].split('5. ')[1];
  // With the cockpit it moves this session in, or starts the background session, at the turn's end (plan 2026-12-21-2012-worktrees, D1, D2).
  assert.match(step5, /^With the cockpit none: it moves this session in or starts the background one\. Else the last line of your message, alone, in backticks: on `Background` background\.md's; on Claude Code `cd/);
  const readme = flatText('README.md');
  for (const part of ['`Background`', 'background session', '`claude agents --json --cwd', '`claude attach <id>`', '`claude stop`', '`claude rm`', '`CLAUDE_CONFIG_DIR`', 'set as the lines set it', "one account's usage limits", '`/dforge:cockpit run <plan>`']) assert.ok(readme.includes(part), part);
  assert.match(readme, /the permission mode of the session that planned it, or `manual`/);
});

// Plan 2026-12-19-1044-multi-plan-skills, asked 2 (D5, D6): one design, several plans.
test('asked 2: one design, several plans', () => {
  const parts = flatText('skills/planning/parts.md');
  for (const rule of [
    // Work was planned from a part's own ask, and what no part had was found at the end (C3.73).
    'under `## Roadmap`, one row a part, all before the first is planned',
    'is planned once that one is built',
    // Plan 2026-12-22-2345-the-words: the design read once before it is built on, the asks a part leaves, and those of the whole design at its end.
    '**Send the design through the panel before you plan its first part**, once: SKILL.md §3',
    'A part whose plan takes fewer asks than its row has first gives the rest a row of their own',
    // Told of "the parts' reports", a real session read a part's plan, and wrote `done` over an open ask.
    'opens the `verify.md` of every part and looks up each ask of the design there', '`done — <date>` only when each has a row "done and checked", else `done but for asks 5, 8`',
    '| Part | Asks | Areas it changes | Depends on | Folder |', 'No state column', '`**Closed:**` is no sign that it landed', 'the same editor, port or build',
    'planned only in the main checkout, never in a worktree', "`**Design:** <the design's path relative to the main checkout> · part <n> of <m>; the last to land takes dforge:planning's parts.md`",
    "No session in a worktree writes to the main checkout", "`cd '<the main checkout>'; claude 'Plan <the design's path> part <n> with dforge:planning.'`",
    'has its report, whatever the dependency is for',
    'decided when its branch is made, never at planning', '`**Stacked on:** dforge/<piece>; lands after it, into the default branch; its Verify takes dforge:planning\'s parts.md first`',
    "merges the parent's branch, never the default branch", 'rebase --onto <default>', 'Never after a merge of the default branch',
    '`git fetch` and `origin/<default>` where a remote exists', '`git merge --abort`, then stop', '`git diff <default>...HEAD`',
    'runs its Gates again, not the review', "runs the plans' Gates once on the default branch in the main checkout",
  ]) assert.ok(parts.includes(rule), rule);
  // Drive parts-land: a Verify in the part's worktree read no **Landed:** line there and took the parent for unlanded.
  assert.match(parts, /whether the parent has landed is read in the main checkout's copy of its plan[^.]*: a worktree's copy has no `\*\*Landed:\*\*` line/);
  inOrder(parts, ['## The roadmap', '## Planning a part', '## Stacked parts', '## Before its Verify', '## The last part to land']);
  const roadmap = flatText('skills/brainstorming/SKILL.md').split('## Roadmap')[1];
  assert.ok(roadmap.includes('| Part | Asks | Areas it changes | Depends on | Folder |'));
  // When a part is a plan of its own: once, where the talk and the plan both read it.
  assert.match(contract(), /only when one lands and is useful alone, or when later ones need what it teaches; size alone is no reason/);
  assert.match(flatText('skills/planning/SKILL.md').split('## 2. Write the plan')[0], /A design with a `## Roadmap` goes through the panel once, by itself, and then is planned one part at a time[^.]*\[parts\.md\]\(parts\.md\)/);
  const branch = workFolder().split('## Start a build')[1];
  assert.match(branch, /a design's part stacked on that piece is made from its branch, as \[parts\.md\]\(\.\.\/planning\/parts\.md\) says/);
  assert.match(workFolder().split('## The branch')[0], /named in the design's roadmap \(\[parts\.md\]\(\.\.\/planning\/parts\.md\)\)/);
  const making = flatText('skills/planning/worktree.md').split('## Close it')[0];
  assert.match(making, /that branch for a design's part stacked on that piece, with the `\*\*Stacked on:\*\*` line \(\[parts\.md\]\(parts\.md\)\)/);
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /A stacked part lands after its parent: stop while the parent has no `\*\*Landed:\*\*` line/);
  assert.match(closing, /drop the parent's commits first/);
  // Two real sessions read past "When every other part of its design has landed", and an open ask of the design was told to nobody. What sends them there is a line of the plan in their hands, and that line says it too.
  assert.match(closing, / - A plan with a `\*\*Design:\*\*` line: now do parts\.md's "The last part to land"\. 4\. /);
  const verify = flatText('skills/verifying/SKILL.md');
  // Drive parts-land: a real Verify read past the rule in a parenthetical and opened no parts.md; it is a sentence of its own, and the plan's line says it too.
  assert.match(verify.split('## 2. Gates')[0], /\. A plan with a `\*\*Design:\*\* … · part` line takes \[parts\.md\]\(\.\.\/planning\/parts\.md\)'s "Before its Verify" first: it merges the default branch in and names the base\./);
  assert.match(parts.split('## Before its Verify')[1], /^ A stacked part whose parent has landed drops its commits first \("Stacked parts"\)\. Then it merges the default branch in/);
  assert.match(verify.split('## 2. Gates')[0], /One reviewer reads up to about 3,000 changed lines; more are split by area among reviewers dispatched in one message/);
  const run = flatText('skills/handoff/auto-run.md');
  assert.match(run, /the default branch, or a parent's branch, merged into a design's part before its Verify/);
  assert.match(run, /a conflict there is a stop/);
  const readme = flatText('README.md');
  assert.match(readme, /A design too big for one plan is split into parts/);
  assert.match(readme, /`Depends on`/);
  assert.match(readme, /stacked on/);
  assert.ok(read('skills/planning/parts.md').length <= 4000);
});

// Plan 2026-12-19-1044-multi-plan-skills, asked 3 (D7, D8): a plan stops for the owner to try it.
const TRY_STOP = "- Stop: Try <what>, findings in <feedback.md's absolute path in the live plan's folder>: <what you do, where>; it works when <what you see>.";
// Drive try-it: a real session logged the owner's new idea and wrote no design; the step itself now carries the design's form.
const TRY_AFTER = "- After: read feedback.md (none, or empty: nothing is wrong, and the phase is done); fix in this phase what fails an asked item of this plan; write anything else into a new folder's `design.md` with `**Follows:** <this plan's path>`, `**Status:** not planned` and the owner's words under `## Asked` (dforge:using-dforge's try-it.md); the files the trial wrote are the owner's.";
test('asked 3: Try it', () => {
  const tryIt = read('skills/using-dforge/try-it.md');
  const flat = flatText('skills/using-dforge/try-it.md');
  for (const text of [tryIt, read('skills/planning/plan-template.md')]) {
    assert.ok(text.includes('### Phase <n>: Try it — <what>') || text.includes('### Phase 2: Try it — <what>'), 'the heading');
    assert.ok(text.includes("Delivers: asked <n> · Changes: what the owner's findings need, none when there are none"), 'its Delivers line');
    inOrder(text, [TRY_STOP, TRY_AFTER]);
  }
  for (const rule of [
    'only where later phases depend on', "Verify's demo list does it",
    'one sentence under 200 characters, the path in its first part', 'rewrites it in the worktree\'s copy',
    "the phase's first step, taken with the phase unmarked once the earlier phases are committed and the handoff note written",
    "The stop line is the plan's `- Stop:` word for word",
    '`feedback.md` beside the plan', 'the owner types it, or the session writes it from what they say, before the run goes on',
    'Go on means "no issue beyond what is in the file"', "goes on from the plan's `- After:` step, here or in a fresh session",
    "marks the phase, takes the `- After:` step, commits and marks it done",
    "`Owner's files: <paths>` and leave them", 'A defect against an asked item of this plan is fixed in this phase',
    "`**Follows:** <this plan's path>`", '`**Status:** not planned`', "the owner's words under `## Asked`", 'the design lookup finds it',
  ]) assert.ok(flat.includes(rule), rule);
  assert.ok(tryIt.length <= 3000);
  const run = flatText('skills/handoff/auto-run.md');
  assert.match(run, /a `Try it` phase's stop is its first step, taken with the phase unmarked once the earlier phases are committed and the note written/);
  // Drive try-it-defect: a real session put the stop in its own words; auto-run.md, which every run reads, says it too.
  assert.match(run, /its stop line is `Auto run stopped: ` and the `- Stop:` step's words as they are, word for word/);
  assert.match(flatText('skills/planning/worktree.md').split('## Close it')[0], /Rewrite every absolute path into the plan's folder in that copy to the worktree's/);
  assert.match(flatText('skills/planning/SKILL.md').split('## 3. The panel')[0], /A phase for the owner to try the product takes \[try-it\.md\]\(\.\.\/using-dforge\/try-it\.md\)/);
  assert.match(flatText('skills/using-dforge/SKILL.md').split('## Closing a plan')[0], /\*\*`Try it` phases\*\* stop as \[try-it\.md\]\(try-it\.md\) says/);
  const readme = flatText('README.md');
  assert.match(readme, /`Try it — <what>`/);
  assert.match(readme, /`feedback\.md`/);
  assert.match(readme, /becomes a new design that follows the plan/);
});

test("D16, D17: the worktrees' folder hides itself from git, with no write into .git that a host would ask about", () => {
  for (const path of ['skills/planning/worktree.md', 'skills/using-dforge/parallel.md']) {
    const text = flatText(path);
    assert.match(text, /write `\*` to `\.claude\/worktrees\/\.gitignore`/, path);
    assert.doesNotMatch(text, /info\/exclude/, path);
  }
});

test('D16: a plan is built only where it lives, and a lost worktree is the owner\'s to settle', () => {
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /\*\*Build a plan where it lives\.\*\*/);
  // Sent to the first section alone, a session read the half that has no branch in it, and built on main (D3.66).
  assert.match(rules, /\[work-folder\.md\]\(work-folder\.md\), "Before you build" and "Start a build"/);
  const folder = flatText('skills/using-dforge/work-folder.md');
  assert.match(folder, /the first line of `git worktree list`/);
  assert.match(folder, /build nothing[^#]*`git worktree list`/);
  const reconcile = flatText('skills/handoff/reconcile.md');
  assert.match(reconcile, /no `\.git` in it/);
  assert.match(reconcile, /infer nothing/);
  assert.match(reconcile, /the live plan and its Log went with the folder/);
});

// ---- Parallel phases ----

test('D17: planning proposes a parallel group, off Claude Code, in the words the cockpit reads, and parallel.md says when', () => {
  const planning = flatText('skills/planning/SKILL.md');
  assert.match(planning, /\*\*Sessions\.\*\*[^*]*On Claude Code[^*]*elsewhere `phases 2-4 in parallel`[^*]*parallel\.md/);
  const when = flatText('skills/using-dforge/parallel.md').split('## Build it')[0];
  for (const part of ['Two or three phases', 'share no file', 'need nothing from each other', 'earlier phase', 'outweigh a merge', 'lockfiles', 'a phase of their own', 'Building the same phases in order is always right']) assert.ok(when.includes(part), part);
  assert.match(when, /the host has no such agents, the checkout has uncommitted changes in the group's files, or there is any doubt that the phases are independent/);
  assert.match(when, /the session that builds does not weigh their size again/);
  // Plan 2026-12-19-2149-codex-auto-run, asked 2: Codex starts sub-agents only when asked; the drive's session stopped without this.
  assert.match(when, /That approval is also the owner's explicit ask for one sub-agent a phase, on a host that starts them only when asked\./);
});

test('D17: the rules for the build send a parallel group to parallel.md, off Claude Code', () => {
  const rules = flatText('skills/using-dforge/SKILL.md');
  assert.match(rules, /\*\*Phases in parallel\*\*[^*]*elsewhere as \[parallel\.md\]\(parallel\.md\)/);
});

// Plan 2026-12-19-1336-parallel-bg-sessions, asked 1 (D8, D10): on Claude Code phases are built in order; parallel.md is for the other hosts.
test('asked 1: phases in order', () => {
  assert.match(flatText('skills/planning/SKILL.md'), /On Claude Code phases are built in order: propose no `in parallel` group/);
  const rules = flatText('skills/using-dforge/SKILL.md').split('## Rules for the build')[1];
  assert.match(rules, /\*\*Phases in parallel\*\* are built in order on Claude Code, and the plan's Log says so/);
  assert.match(read('skills/using-dforge/parallel.md'), /^# Phases built in parallel\n\nNot on Claude Code: there phases are built in order\./);
  // What an older session left of parallel phases is still taken up (F25).
  assert.match(flatText('skills/handoff/reconcile.md'), /\*\*Parallel phases\.\*\*/);
  assert.match(flatText('skills/handoff/auto-run.md'), /`dforge-phase\/…` branch/);
  const readme = flatText('README.md');
  assert.match(readme, /On Claude Code phases are always built in order, a group the plan names `in parallel` too/);
});

// Plan 2026-12-19-2149-codex-auto-run, asked 2 (D13): the session makes each worktree, and a sub-agent with none of the conversation builds in it.
test('D17: a group is marked, dispatched from one commit, merged one by one and checked together', () => {
  const text = read('skills/using-dforge/parallel.md').split('## Build it')[1];
  assert.deepEqual([...text.matchAll(/^(\d)\. /gm)].map(match => match[1]), ['1', '2', '3', '4', '5']);
  const steps = text.replace(/\s+/g, ' ');
  inOrder(steps, ['.claude/worktrees/.gitignore', 'commit the marks', '`git worktree add .claude/worktrees/<piece>-p<n> -b dforge-phase/<piece>/p<n> <sha>`', 'in one message', 'Then wait for them.', '--no-ff', 'run its phase\'s check', '`(done)`', '`git worktree remove` its folder and `git branch -d` its branch', 'goes back to its agent once', 'After the last merge']);
  assert.match(steps, /Make each phase's worktree yourself, since a host's sub-agent may get no folder of its own/);
  assert.match(steps, /Start one sub-agent a phase, in one message, given none of this conversation; name no model unless the plan does/);
  for (const part of ["the plan's absolute path, its phase, and the rules in dforge:using-dforge", "its worktree's absolute path, the only place it works and runs commands", '`dforge-phase/<piece>/p<n>`', 'prove that its `HEAD` is `<sha>`', 'the ignored files the plan names', 'ports and data', 'in the foreground, with a time limit', 'no edit to the plan, no push', 'everything worth keeping committed', 'end with the branch, the check\'s result and the decisions made']) assert.ok(steps.includes(part), part);
  assert.match(steps, /`<piece>` is the work's name, as \[work-folder\.md\]\(work-folder\.md\) gives it/);
  assert.match(steps, /git merge --abort/);
  assert.match(steps, /Hand off only after the whole group/);
  // Host-neutral (A21): no host's tool or its branch names.
  assert.doesNotMatch(steps, /general-purpose|isolation|worktree-agent/);
});

test('D6: what a dead session left of parallel phases is kept, merged or finished here', () => {
  const text = flatText('skills/handoff/reconcile.md');
  const steps = ['**Git.**', '**Work.**', '**Parallel phases.**', '**Processes.**'].map(step => text.indexOf(step));
  assert.ok(steps.every((at, index) => at > (steps[index - 1] ?? 0)), String(steps));
  assert.match(text, /`git merge --abort` for a `dforge-phase\/…` branch alone/);
  assert.match(text, /in each worktree of the plan's phases/);
  assert.match(text, /committed on its own branch as it stands/);
  assert.match(text, /Remove nothing that holds work/);
  assert.match(text, /`<piece>` is the work's name/);
  assert.match(text, /dforge:using-dforge's parallel\.md/);
});

test('D17: merging a phase\'s own branch is no merge an auto run stops for', () => {
  const run = flatText('skills/handoff/auto-run.md');
  assert.match(run, /`dforge-phase\/…` branch[^.]*is part of the build/);
  assert.match(run, /while a long command or a phase's agent runs/);
});

// ---- The auto run ----

test('an approved plan asks once how to build it, in the words the cockpit hears', () => {
  const skill = flatText('skills/planning/SKILL.md');
  for (const part of ['header `Build`', '`Auto run`', '`This session`', '`New session`', "the plan's path"]) assert.ok(skill.includes(part), part);
  assert.match(skill, /Without the cockpit's line, leave `Auto run` out/);
  assert.match(skill, /each with the whole text below as its description/);
  const auto = /- `Auto run`: (.*?) - `This session`/.exec(skill)[1];
  assert.match(auto, /waits at each prompt the permission mode raises/);
  assert.match(auto, /under `bypassPermissions` only its rules stop a deletion/);
});

test('D1, D4: a Build dialog the cockpit sends back is asked again in its words, and the answer ends the turn on its note', () => {
  assert.match(flatText('skills/planning/SKILL.md'), /the question `How should <the plan's path> be built\?` and no other word/);
  // The skill does not say it again: the refusal and the note after a pick do, at the moment they count.
  assert.match(read('hooks/cockpit/run.mjs'), /Ask it again at once as below, with no word of it to the owner\./);
  const mod = read('hooks/cockpit/register.tsx');
  for (const pick of ['starts this auto run once your turn ends', 'starts the new session once your turn ends']) assert.match(mod.slice(mod.indexOf(pick)).split('\n')[0], /End the turn now, in one line/, pick);
});

test('a session of an auto run ends on one of two fixed lines, after writing the note', () => {
  assert.match(flatText('skills/handoff/auto-run.md'), /Never both: the second ends the run, whatever stands under it/);
  const rules = flatText('skills/handoff/auto-run.md');
  assert.ok(rules.includes('`Continue from <path to the note>: <the next step>.`'));
  assert.match(rules, /No prompt comes after it/);
  assert.ok(rules.includes('`Auto run stopped: <reason>`'));
  assert.match(rules, /Write the note before either line/);
  assert.match(rules, /Never push, merge or release/);
  const skill = flatText('skills/handoff/SKILL.md');
  assert.ok(skill.includes('[auto-run.md](auto-run.md)'));
  assert.ok(skill.includes('the note itself aside'));
});

test('every handoff ends with one whole prompt, the one the cockpit reads, and none stands under an open question', async () => {
  const skill = read('skills/handoff/SKILL.md');
  const part = /## End with the prompt\n([\s\S]*?)\n## /.exec(skill)[1];
  const example = /^`(Continue from .*)`$/m.exec(part)[1];
  const { handoffPrompt, hasPrompt } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const [, path, step] = /^Continue from (\S+): (.*)\.$/.exec(example);
  assert.equal(handoffPrompt(path, step), example, 'the example has the length and the form the cockpit gives it');
  assert.ok(hasPrompt(`Done.\n\n\`${example}\``, path));
  assert.match(part.replace(/\s+/g, ' '), /the last line, alone, in backticks/);
  assert.match(path, /^[A-Z]:\/.*\/docs\/dforge\/work\/\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9-]+\/handoff\.md$/, 'the full path, in the folder of the piece (D18)');
  const flat = part.replace(/\s+/g, ' ');
  assert.match(flat, /the note's full path/);
  assert.match(flat, /the whole first next step/);
  assert.match(flat, /never cut with "…"/);
  assert.doesNotMatch(flat, /15 words|from the repository root/);
  assert.match(flat, /A later message of the same session.*ends with it again/);
  // D2: a session asks or hands off, never both.
  assert.match(flat, /While a question to the owner is open in this session, no message carries the prompt: not the one that asks, and not a later one, however fresh the note is/);
  assert.match(flat, /A question meant for the next session goes into the note's `## Open questions`/);
  for (const file of ['skills/handoff/SKILL.md', 'skills/handoff/auto-run.md', 'README.md']) assert.doesNotMatch(read(file), /Handoff ready/, file);
});

test('an owner who is away gets a note with the open questions, and nothing else is touched', async () => {
  const { awayText } = await import('../../plugins/dforge/hooks/cockpit/agents.mjs');
  const part = /its part "([^"]+)"/.exec(awayText(0, true))[1];
  const skill = read('skills/handoff/SKILL.md');
  assert.ok(skill.includes(`\n### ${part}\n`), 'the part the cockpit names is there');
  assert.ok(skill.slice(skill.indexOf(`### ${part}`)).split('\n\n')[1].includes('[away.md](away.md)'));
  assert.match(flatText('skills/handoff/SKILL.md'), /has `## Open questions`, ask the owner all of them in one message, each with its options, before you change anything/);
  const away = flatText('skills/handoff/away.md');
  for (const rule of [
    /write nothing, say so in one line and stop/,
    /Commit nothing, start nothing, stop nothing, and change no file but the note/,
    /Decide nothing for the owner/,
    /`\(building from …\)` mark stays/,
    /neither wrote it last nor started from it, or when it has changed since/,
    /answers here, the note is out of date: delete it/,
  ]) assert.match(away, rule);
  assert.match(away, /write `questions\.handoff\.md` beside it instead/);
  assert.ok(away.includes('`Continue from <path to the note>: answer the open questions.`'));
  assert.match(flatText('skills/handoff/auto-run.md'), /`## Open questions` of a note you start from are such choices too: do not ask them, take each one's recommended option and log it/);
  assert.match(flatText('skills/brainstorming/SKILL.md'), /A talk that is not settled keeps its file as it is: when the owner is away, dforge:handoff's note points there/);
});

test('a plan that waits for its approval ends with a question, outside code, so that it counts as asked', async () => {
  const { asksOwner } = await import('../../plugins/dforge/hooks/cockpit/agents.mjs');
  const question = /end it with the question "([^"]+)"/.exec(flatText('skills/planning/SKILL.md'))[1];
  assert.ok(asksOwner(question));
});

test('a choice taken for the owner is logged, reviewed and reported with what it affected', () => {
  const rules = flatText('skills/handoff/auto-run.md');
  assert.ok(rules.includes('Owner choice <k> (<the option, at most six words>): <the question> — because <reason>; not <the others>; affects <asked items, phases, files>'));
  assert.match(rules, /adds itself to that line/);
  assert.match(rules, /a `gap` row that names the choice/);
  const report = read('skills/verifying/report-template.md');
  assert.ok(report.indexOf('## Choices made for the owner') > 0 && report.indexOf('## Choices made for the owner') < report.indexOf('## Asked items'), 'the choices open the report');
  assert.match(flatText('skills/verifying/SKILL.md'), /Choices made for the owner/);
  const reviewer = flatText('skills/verifying/reviewer.md');
  assert.match(reviewer, /`Owner choice` line is not a finding/);
  // A builder's own reason excuses nothing: only the owner's word or a logged choice does, and that one is looked at for what it breaks.
  assert.match(reviewer, /what it breaks is one/);
  assert.match(reviewer, /Any other departure is one, whatever reason the Log gives/);
});

test('the cockpit reads what the skills write: a built phase is marked (done), the report is verify.md in the folder', () => {
  assert.match(read('skills/using-dforge/SKILL.md'), /\*\*Commit each phase\*\*[^\n]*\n?[^\n]*`\(done\)`/);
  assert.match(read('skills/planning/plan-template.md'), /## Phases\n\n<[^>\n]*`\(done\)`[^>\n]*>/);
  assert.match(read('skills/verifying/SKILL.md'), /Write the report next to the plan as `verify\.md`/);
});

test('the skills and the cockpit share one work folder and one handoff budget', async () => {
  const { WORK_FOLDER } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const planning = read('skills/planning/SKILL.md');
  const handoff = read('skills/handoff/SKILL.md');
  const using = read('skills/using-dforge/SKILL.md');
  assert.ok(planning.includes(`\`${WORK_FOLDER}/<`), `planning writes plans into ${WORK_FOLDER}/`);
  assert.ok(handoff.includes(`/${WORK_FOLDER}/2026-05-02-0930-export/handoff.md:`), `the handoff example sits in ${WORK_FOLDER}/`);
  for (const [name, text] of [['planning', planning], ['handoff', handoff]]) assert.doesNotMatch(text, /`docs\/plans\//, `${name} names the old folder`);
  for (const [name, text] of [['handoff', handoff], ['using-dforge', using]]) {
    const flat = text.replace(/\s+/g, ' ');
    assert.ok(flat.includes("past the handoff budget: half the window unless the cockpit's note names another"), `${name} names the budget`);
    assert.doesNotMatch(flat, /about half its window/, `${name} keeps the old line`);
  }
});

test('A2: the cockpit command and the hooks description name no log', () => {
  const command = frontmatter(read('commands/cockpit.md')).description;
  const hooks = JSON.parse(read('hooks/hooks.json')).description;
  for (const [name, text] of [['commands/cockpit.md', command], ['hooks.json', hooks]]) assert.doesNotMatch(text, /\blog\b/i, `${name}: ${text}`);
});

test("a file of the owner's that is committed since no longer stops a run", () => {
  assert.match(flatText('skills/handoff/auto-run.md'), /A file on an older such line that your prompt does not name and `git status` shows clean is theirs no longer/);
});

// ---- What the review of the flow plan left ----

test("D13: CLAUDE.md asks for what a change can reach, and for no suite of an untouched plugin", () => {
  const rules = fs.readFileSync(path.join(PLUGIN, '../../CLAUDE.md'), 'utf8').split('## Validation')[1].replace(/\s+/g, ' ');
  assert.match(rules, /Run what the change can reach; CI runs the rest\./);
  assert.match(rules, /For a changed plugin: its own node tests/);
  assert.match(rules, /Everything else is CI's: a suite of an untouched plugin is not run locally\./);
  assert.match(rules, /leave `claude plugin test` of `dagents` and `node scripts\/test-all\.mjs` to CI/);
});

test('D16: a start that failed leaves nothing behind that stops the next one, and removes nothing it did not make', () => {
  const making = flatText('skills/planning/worktree.md').split('## Close it')[0];
  assert.match(making, /When step 1 itself fails, remove nothing/);
  assert.match(making, /When a later step fails, take back the lines, the folder \(`git worktree remove --force <folder>`\) and the branch \(`git branch -d dforge\/<piece>`/);
});

test('D16: after a squashed pull request the branch goes only when its last commit is what was merged', () => {
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /After a squash `-d` refuses and Remove keeps it: `git branch -D` then, once the merged pull request's last commit is the branch's/);
});

test('D16: the build rule and an auto run have a way on for a lost worktree and for an unlanded branch', () => {
  assert.match(flatText('skills/using-dforge/SKILL.md'), /Before you build/);
  assert.match(flatText('skills/using-dforge/work-folder.md'), /dforge:handoff's reconcile\.md when that folder is gone/);
  assert.match(flatText('skills/verifying/SKILL.md'), /ask in the message's text, above `## Next`, how its branch lands[^.]*\. An auto run asks nothing and lands nothing: the cockpit lands the branch after the report/);
});

test('D6: nothing of a dead session is merged or built on before its processes are named and its state is known', () => {
  const text = flatText('skills/handoff/reconcile.md');
  const merge = text.indexOf('merge and check each branch');
  for (const step of ['**Parallel phases.**', '**Processes.**', '**Check.**', '**Log.**']) assert.ok(merge > text.indexOf(step), step);
  assert.match(text, /Merge none of them yet/);
});

// ---- User interfaces (plan 2026-12-22-2345-the-words) ----

test('ui: what the last piece learned is read first, and what no mockup names nobody proves (G3.106, G3.105, G3.128)', () => {
  const ui = flatText('skills/ui/SKILL.md');
  for (const words of ["`## UI` part of the project's newest reports", 'the sizes and themes it has to hold at', "The platform guide's automated checks are a gate of the plan", 'how the app was driven, at which sizes, and what its platform cut off']) assert.ok(ui.includes(words), words);
});

test('ui: each state is drawn with its interactions beside it, and each screen has a phase that builds it and a line that checks it (G3.101, G3.118)', () => {
  const ui = flatText('skills/ui/SKILL.md');
  for (const words of ['One mockup per screen, in each state the asked items touch.', 'Beside each mockup, write its interactions as short numbered lines', '- Each asked item with a UI gets an acceptance line marked `UI` that names the flow, the screen state and the data', '- Each phase that changes a screen names the mockup it builds']) assert.ok(ui.includes(words), words);
});

// Seven files came over from dforge 5 unread, and sent a planner to a profile and a contract that are gone (G3.112).
test('ui: the skill and its references name only what this version has', () => {
  for (const file of files(path.join(PLUGIN, 'skills/ui'))) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\bthe profile\b|\bprofile's\b|proof report|\bcontract\b|state matrix|`## Automated checks`|`unverifiable`|\bthe judge\b|ui-designer|ui-manifest|\bledger\b/i, path.basename(file));
  }
});

// Asked 4: Codex draws a Markdown image of a local file in its reply, from 0.174 in the terminal too; where it cannot, the alt text alone is left.
test('a picture that the owner asks to see stands in the message, in the form Codex draws, wherever one is made', () => {
  // Markdown takes the backslash before `.game-dev` for an escape and drops it, and a path with a space is no picture at all.
  for (const name of ['ui', 'game-visual-debugging', 'game-asset-production']) assert.match(flatText(`skills/${name}/SKILL.md`), /`!\[<what it shows>\]\(<its absolute path, (?:in forward slashes|\/ not \\)>\)`/, name);
  for (const name of ['ui', 'game-visual-debugging']) assert.match(flatText(`skills/${name}/SKILL.md`), />\)`, (?:the path )?between `<` and `>` when it holds a space/, name);
  // Asked for a mockup, nine fresh sessions in a row opened no skill: the description is all they have, so the rule stands in it.
  assert.match(frontmatter(read('skills/ui/SKILL.md')).description, /, or the owner asks to see a mockup, picture or proposal \(in the answer, as `!\[name\]\(absolute path, with \/\)`\) - /);
  assert.match(flatText('skills/brainstorming/SKILL.md'), /A sketch or a picture that the owner asks to see stands in the message itself, as dforge:ui has it \("What the owner asks to see"\)\./);
});

// ---- The game studio skills ----

const GAME_LIMIT = 5000;
const GAME_REFERENCE_LIMIT = 7000;
const gameText = name => [`skills/${name}/SKILL.md`, ...GAME[name].map(file => `skills/${name}/references/${file}`)].map(flatText).join(' ');

test('game D2: a game skill is its SKILL.md and its references, all short', () => {
  for (const [name, references] of Object.entries(GAME)) {
    const folder = path.join(PLUGIN, 'skills', name);
    assert.deepEqual(files(folder).map(file => path.relative(folder, file).replaceAll('\\', '/')).sort(), ['SKILL.md', ...references.map(file => `references/${file}`)].sort());
    const size = Buffer.byteLength(read(`skills/${name}/SKILL.md`));
    assert.ok(size <= GAME_LIMIT, `${name}: ${size} bytes, over ${GAME_LIMIT}`);
    for (const file of references) {
      const length = Buffer.byteLength(read(`skills/${name}/references/${file}`));
      assert.ok(length <= GAME_REFERENCE_LIMIT, `${name}/${file}: ${length} bytes, over ${GAME_REFERENCE_LIMIT}`);
      assert.ok(read(`skills/${name}/SKILL.md`).includes(`(references/${file})`), `${name} links ${file}`);
    }
  }
});

test('game D2: nothing of the other host or of the macOS app came along', () => {
  for (const name of Object.keys(GAME)) {
    assert.match(frontmatter(read(`skills/${name}/SKILL.md`)).description, /^Use when /, name);
    assert.doesNotMatch(gameText(name), /\$game-|MCP tool|macOS|game-dev launch|openai\.yaml/, name);
  }
});

test('game D3, D4: each skill carries the rules that hold everywhere, for it can load without the router', () => {
  for (const name of Object.keys(GAME)) {
    const text = flatText(`skills/${name}/SKILL.md`);
    for (const part of [
      "The project's own rules win",
      'https://github.com/theisegoria/game-development-studio/blob/main/docs/install.md',
      'say which part of the work is blocked',
      'do not install it yourself, nor use a remote service in its place unasked',
      '`game-dev capabilities --output-dir WORKSPACE --json` names the arguments of each operation, not the fields inside them',
      'Pass `--output-dir` with every command',
      'the folder that holds `.jobs`, `.game-dev/runs` or `.game-dev/packages`',
      "outside the engine's asset folder and ignored by git",
      "In a dforge worktree use the main checkout's",
      '1. **No question**',
      '2. **The task or the approved plan has to call for it.**',
      'say in a line what will be written or started',
      "3. **The owner's own word for that one call**, given here or by an approved line of the plan's `## Approvals` that has that call whole. An auto run defers what has neither ([deferred.md](../handoff/deferred.md))",
      'that no level names and that `capabilities` does not call `readOnly` is level 3',
      'Credentials are never asked for, read or set in a conversation',
    ]) assert.ok(text.includes(part), `${name}: ${part}`);
  }
});

test('game D2: a command in a game skill names its workspace', () => {
  for (const name of Object.keys(GAME)) {
    for (const file of GAME[name]) {
      const blocks = [...read(`skills/${name}/references/${file}`).matchAll(/^```text\n([\s\S]*?)^```/gm)].flatMap(match => match[1].trim().split('\n'));
      assert.ok(blocks.length > 0, `${name}/${file} shows commands`);
      for (const line of blocks) assert.match(line, /^game-dev .*--output-dir WORKSPACE\b/, `${name}/${file}: ${line}`);
    }
    // A command in a sentence is run as it stands too: without the workspace it makes one in Unity's Assets.
    for (const [, line] of gameText(name).matchAll(/`(game-dev [^`]*--json[^`]*)`/g)) assert.match(line, /--output-dir WORKSPACE\b/, `${name}: ${line}`);
  }
});

test('game visual debugging: the workflow, what was only in the MCP tables, and the adapter a game needs', () => {
  const text = gameText('game-visual-debugging');
  for (const command of ['adapter sample', 'adapter templates', 'adapter install', 'adapter inspect', 'probe install', 'scenario list', 'scenario plan', 'scenario run', 'capture list', 'capture verify', 'capture diagnostics', 'visual analyze', 'visual compare', 'visual sequence', 'visual stability', 'bisect plan', 'bisect run', 'session run']) assert.ok(text.includes(`game-dev ${command}`), command);
  for (const part of ['--noise-floor', '--aa-tolerance', '--allow-gpu', '--allow-performance', '"runtime": "node"', 'GAME_DEV_RUN_DIR', '`capture.json`', '`docs/adapters.md`', '`adapters/generic-sample/`']) assert.ok(text.includes(part), part);
  for (const kind of ['color', 'depth', 'normal', 'object_id', 'material_id', 'motion', 'overdraw']) assert.ok(text.includes(`\`${kind}\`:`), kind);
  assert.match(text, /the same scene, camera, seed, resolution, renderer mode and adapter scenario/);
  assert.match(text, /exploratory, not a regression verdict/);
  assert.match(text, /`decide_visual_regression`/);
  assert.match(text, /not human visual review, artistic intent or proof of cause/);
});

test('game performance: comparable runs, one bounded goal, and the stops', () => {
  const text = gameText('game-performance-optimization');
  for (const command of ['capture verify', 'performance summarize', 'performance breakdown', 'performance compare', 'performance goal-create', 'performance goal-evaluate', ...['plan', 'start', 'status', 'evaluate', 'recover', 'stop', 'export'].map(action => `optimization ${action}`)]) assert.ok(text.includes(`game-dev ${command}`), command);
  for (const part of ['--warmup-frames', '--plan-hash', '--session-root', '`separability`', '`underpowered`', '"maximumIterations"', '"allowedPaths"']) assert.ok(text.includes(part), part);
  assert.match(text, /scene, seed, workload, build mode, renderer path, hardware, power state and instrumentation/);
  assert.match(text, /Stop when the target is met, the iteration budget is used up, the measurement is no longer comparable, correctness regresses, or going on needs more authority/);
  assert.match(text, /Never count a candidate run twice, widen the allowed paths, change the target in the middle of a goal or turn a bounded goal into an open loop/);
  assert.match(text, /does not prove [^.]*statistical significance or cause/);
});

// The words of level 3, which an auto run defers without an approved line.
const level = (name, number) => flatText(`skills/${name}/SKILL.md`).split(`${number}. **`)[1].split(number === 3 ? 'A command that no level names' : `${number + 1}. **`)[0];

test('game asset production: the workflow, the CLI families, and what only the owner can say', () => {
  const text = gameText('game-asset-production');
  for (const command of ['credentials status', 'provider tripo', 'provider leonardo', 'job list', 'job show', 'job follow', 'job resume', 'job cancel', 'asset inspect', 'asset validate', 'asset normalize', 'asset preview-usdz', 'package build', 'package verify', 'workflow templates', 'workflow create', 'workflow plan', 'workflow step', 'workflow review', 'tool list', 'tool configure', 'support report', 'tool call']) assert.ok(text.includes(`game-dev ${command}`), command);
  for (const tool of ['prepare_texture_variant', 'compress_texture_variant', 'decompose_collision_mesh', 'prepare_collision_box', 'diagnose_texture_compression', 'diagnose_collision_decomposition', 'plan_platform_preparation', 'save_platform_preparation', 'validate_platform_asset', 'save_production_recipe', 'plan_production_recipe', 'run_production_step', 'create_asset_family', 'plan_family_approval', 'approve_family_sample', 'expand_asset_family', 'create_asset_review', 'decide_asset_review', 'package_reviewed_asset', 'inspect_review_animation', 'render_asset_contact_sheet', 'get_spend_report', 'get_provider_history']) assert.ok(text.includes(`\`${tool}\``) || text.includes(`tool call ${tool} `), tool);
  const word = level('game-asset-production', 3);
  for (const part of ['`provider`', 'SPENDS', '`job resume`', 'a paid recipe step', 'spend ceiling', '`--license`', 'neither the owner nor the source of the asset gives', '`workflow review`', '`decide_asset_review`', '`approve_family_sample`', '`job cancel`', '`reconcile_production_step`', '`workflow recover`', '`tool configure`', '`tool clear`']) assert.ok(word.includes(part), part);
  assert.match(text, /Without a known licence build the package with none/);
  assert.match(text, /`--license unknown`/);
  assert.match(flatText('skills/game-asset-production/references/prepare.md'), /inside a recipe, a family or a platform request[^#]*docs\/PRODUCTION_RECIPES\.md/);
});

test('game, C2: a judgement is never approved by a line; an auto run leaves it as the owner\'s check', () => {
  for (const name of ['game-development-studio', 'game-asset-production', 'game-visual-debugging']) assert.match(level(name, 3), /they decide[^.;]*\. No line approves (?:that|one): an auto run defers it as `your check`/, name);
  for (const name of Object.keys(GAME)) assert.doesNotMatch(gameText(name), /auto run stops/, name);
});

test('game, C2: a paid call is planned as a line with its whole command and its ceiling, and a missing licence is an item', () => {
  const planning = flatText('skills/game-development-studio/SKILL.md').split('## Planning work on a game')[1];
  assert.match(planning, /each step that needs a level 3 word as a line of its `## Approvals`: the whole command, a paid one with its ceiling/);
  assert.match(planning, /arguments only the build knows[^.]*cannot have a line: plan it last, for an auto run defers it/);
  const commands = flatText('skills/game-asset-production/references/commands.md');
  assert.match(commands, /A word for one call covers neither the next nor a retry[^.]*\. An approved line has the whole command, `N` with it, and says what the request file asks for/);
  assert.match(flatText('skills/game-asset-production/SKILL.md'), /Stop and report, or in an auto run defer the step, when one is missing/);
  assert.match(flatText('skills/game-asset-vendoring/SKILL.md'), /ask the owner for the licence and stop, or in an auto run defer it as `only yours`/);
  assert.match(flatText('README.md').split('## Games')[1].split('## Cockpit')[0], /in an auto run only what you \[approved with the plan\]\([^)]*\) runs, a paid call with its ceiling\. A judgement never is approved that way/);
});

test('game asset production: the source stays as it is, and normalize always names its output', () => {
  const lines = gameText('game-asset-production').match(/game-dev asset normalize[^`]*?--json/g);
  assert.ok(lines.length > 0);
  for (const line of lines) assert.match(line, /--output /, line);
  const skill = flatText('skills/game-asset-production/SKILL.md');
  assert.match(skill, /always with `--output`: without it the file lands beside the source/);
  assert.match(skill, /Never change the source in place/);
  const commands = flatText('skills/game-asset-production/references/commands.md');
  assert.match(commands, /Make the output's folder first[^#]*never leave `--output` out/);
  assert.match(commands, /`\.cache\/compat\.dat` in the current folder/);
  assert.match(commands, /`preview-usdz` works on a Mac alone/);
});

test('game asset production: the stops and the limits of the evidence', () => {
  const text = flatText('skills/game-asset-production/SKILL.md');
  assert.match(text, /Stop and report, or in an auto run defer the step, when one is missing: a credential, the provider, Blender, a source file, or the owner's word for a spend/);
  assert.match(text, /Do not ask for the credential, buy credits, accept a licence, weaken the validation or switch to another provider unasked/);
  assert.match(text, /accepted by the provider, downloaded, inspected, normalized, validated, packaged, imported by the engine, looked at by a person/);
  assert.match(text, /not ready for the game until the policy passes/);
  assert.match(flatText('skills/game-asset-production/references/commands.md'), /cancelled here does not prove that the provider stopped/);
});

test('game asset production: the request fields that the CLI does not list', () => {
  const commands = flatText('skills/game-asset-production/references/commands.md');
  for (const category of ['environment_prop', 'architecture', 'weapon', 'vehicle', 'character', 'creature', 'foliage', 'decal', 'other']) assert.ok(commands.includes(`\`${category}\``), category);
  assert.ok(commands.includes('{"spec": {"name": "…", "description": "…"}}'));
  assert.match(flatText('skills/game-asset-production/references/prepare.md'), /`package_reviewed_asset` then packages exactly the bytes they saw; it wants a `license`, `unknown` where none is known/);
});

test('game asset vendoring: a dry run, the blockers, and no licence made up', () => {
  const text = gameText('game-asset-vendoring');
  for (const command of ['catalog list', 'catalog show', 'catalog admit', 'catalog rebuild', 'package show', 'package verify', 'vendor admit', 'migrate legacy']) assert.ok(text.includes(`game-dev ${command}`), command);
  const word = level('game-asset-vendoring', 3);
  for (const part of ['`--allow-unknown-license`', '`--allow-invalid`', '`--license`', 'neither the owner nor the source of the asset gives']) assert.ok(word.includes(part), part);
  assert.match(level('game-asset-vendoring', 2), /`vendor admit --confirm`/);
  const skill = flatText('skills/game-asset-vendoring/SKILL.md');
  assert.match(skill, /Never copy a loose download into the project/);
  assert.match(skill, /ask the owner for the licence and stop/);
  assert.match(skill, /not an import by the engine, a picture on a GPU, behaviour in the game or a person's approval/);
  assert.match(skill, /Never overwrite a different package, follow a link out of the project/);
  assert.match(text, /`Assets\/Vendored\//);
});

test('game D3: the router has all three levels whole', () => {
  const name = 'game-development-studio';
  for (const part of ['always with `--output`', 'package build', 'textures and collision parts', 'rendered reviews', 'a free `workflow step`', '`catalog admit`', '`catalog rebuild`', "the CLI's sample and its runs"]) assert.ok(level(name, 1).includes(part), part);
  for (const part of ['`adapter install`', '`probe install`', '`vendor admit --confirm`', 'goals', '`scenario run`', '`session run`', '`bisect run`', '`optimization` from `start` to `stop`', '`--allow-gpu`', '`--allow-performance`', 'a file written anywhere else', 'Never as a side step nobody asked for']) assert.ok(level(name, 2).includes(part), part);
  for (const part of ['`provider`', 'SPENDS', '`job resume`', 'a paid recipe step', 'spend ceiling', '`--license`', 'neither the owner nor the source of the asset gives', '`--allow-unknown-license`', '`--allow-invalid`', '`workflow review`', '`decide_asset_review`', '`approve_family_sample`', '`decide_visual_regression`', 'retention, purge, lock recovery, quarantine', '`job cancel`', '`reconcile_production_step`', '`tool configure`', '`tool clear`', '`skill install`']) assert.ok(level(name, 3).includes(part), part);
});

test('game D1, D6: the router sends to the four workflows, and takes any work on a game', () => {
  const text = flatText('skills/game-development-studio/SKILL.md');
  for (const name of Object.keys(GAME)) if (name !== 'game-development-studio') assert.ok(text.includes(`dforge:${name}`), name);
  const description = frontmatter(read('skills/game-development-studio/SKILL.md')).description;
  for (const word of ['game', 'assets', 'pictures', 'frame time', 'Not for']) assert.ok(description.includes(word), word);
  assert.match(text, /acceptance lines/);
  assert.match(text, /without an adapter/);
});

test("game D2: the router's reference has the hand-offs and the workspace's upkeep", () => {
  const text = flatText('skills/game-development-studio/references/routes.md');
  for (const tool of ['diagnose_durable_jobs', 'recover_durable_job', 'quarantine_corrupt_job', 'recover_storage_lock', 'recover_production_lock', 'name_visual_baseline', 'compare_visual_matrix', 'decide_visual_regression', 'visual_regression_dashboard', 'inspect_workspace_storage', 'plan_workspace_retention', 'execute_workspace_retention', 'list_workspace_retention', 'restore_workspace_retention', 'export_workspace_files', 'plan_workspace_purge', 'purge_workspace_retention', 'plan_release_change']) assert.ok(text.includes(`\`${tool}\``) || text.includes(`tool call ${tool} `), tool);
  assert.match(text, /`GAME_DEV_MCP_ALLOW_PROJECT_WRITE=1`/);
  assert.match(text, /A purge cannot be undone/);
  assert.match(text, /how much disk space came back is not known/);
  assert.match(text, /The reviewer's name on a decision is no proof of who decided/);
  const [free, word] = text.split('Everything that changes the records is level 3');
  assert.ok(free.includes('`export_workspace_files`') && !word.includes('export_workspace_files'), 'an export is level 2');
  assert.match(free, /level 2: [^#]*`export_workspace_files`/);
});

test("C2: Claude Code's sidebar for plans takes no plan of dforge's", () => {
  assert.match(flatText('skills/planning/SKILL.md').split('## 1.')[0], /Claude Code's note on a `plan-for-review\.md` is for other plans: none of it holds/);
});

test('game D6: the three skills that meet a game first name the game skills', () => {
  assert.match(flatText('skills/using-dforge/SKILL.md'), /Also: [^#]*dforge:game-development-studio for work on a game/);
  assert.match(flatText('skills/planning/SKILL.md'), /When the work is on a game, read dforge:game-development-studio before the acceptance lines/);
  assert.match(flatText('skills/debugging/SKILL.md'), /A picture that is wrong in a game: dforge:game-visual-debugging/);
});

test('game D6, D7, D8: the README names the skills, the CLI version, the paid jobs and the copy in Codex', () => {
  const text = flatText('README.md');
  for (const name of Object.keys(GAME)) assert.ok(text.includes(`\`dforge:${name}\``), name);
  assert.match(text, /Also [^#]*`dforge:game-development-studio`/);
  assert.match(text, /written for `game-dev` 1\.5\.1/);
  assert.match(text, /dforge neither ships nor installs it/);
  assert.match(text, /deny [^#]*`Bash\(game-dev provider \*\)`[^#]*`tool call`[^#]*`job resume`[^#]*`workflow step`/);
  assert.match(text, /Codex may pick either copy/);
  const root = fs.readFileSync(path.join(PLUGIN, '../../README.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(root, /\[game-development-studio\]\(https:\/\/github\.com\/theisegoria\/game-development-studio\) by Ben Haire/);
});

test('game D8: the licence of the skills taken over ships with them', () => {
  const licence = read('LICENSES/game-development-studio-LICENSE');
  assert.match(licence, /^MIT License\n\nCopyright \(c\) 2026 Ben Haire\n/);
  assert.match(licence, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

// ---- The review of 6.7.0 (2026-12-17) ----

test('D13: a questions note is deleted once another note, or the report, says what it held', () => {
  const handoff = flatText('skills/handoff/away.md');
  inOrder(handoff, ['When the owner comes back to this session', '## After it']);
  assert.match(flatText('skills/handoff/SKILL.md'), /started from a `questions\.handoff\.md` also takes \[away\.md\]\(away\.md\), "After it"/);
  assert.match(handoff, /started from a `questions\.handoff\.md`/);
  assert.match(handoff, /writes the work's own note next whenever that one is gone or no longer another session's, with everything of the questions note that still holds, then deletes the questions note/);
  assert.match(handoff, /Only while the own note is still another session's does it rewrite the questions note in place/);
  assert.match(handoff, /When the work is finished it deletes the questions note/);
  assert.match(flatText('skills/handoff/SKILL.md'), /When work with no plan is finished, delete its note/);
  assert.match(flatText('skills/verifying/SKILL.md'), /delete the plan's handoff note, and the questions note this work started from/);
});

const PERL = /`(perl -e '[^'`]+') 2700 gh run watch …`/;

test('D14: the limit of a background command has a form for macOS beside timeout', () => {
  assert.match(flatText('skills/using-dforge/SKILL.md'), /\(\[commands\.md\]\(commands\.md\): PowerShell, macOS,/);
  assert.match(read('skills/using-dforge/commands.md'), PERL);
});

// A native Windows perl only imitates fork and signals: the line is for macOS, and runs under Git's perl as well.
const perlOn = spawnSync('perl', ['-e', 'print $^O'], { timeout: 10_000, encoding: 'utf8' }).stdout;
const hasPerl = Boolean(perlOn) && perlOn !== 'MSWin32';

test('D14: the perl line ends a child that listens to no signal, with what it started, and passes an exit code on', { skip: !hasPerl && 'no perl with fork and signals here' }, () => {
  const line = /^perl -e '(.+)'$/.exec(PERL.exec(read('skills/using-dforge/commands.md'))[1])[1];
  // The time it gives them to end by themselves, cut short here.
  assert.match(line, /kill TERM=>-\$p; sleep 5; kill KILL=>-\$p/);
  const program = line.replace('sleep 5', 'sleep 1');
  const limited = (seconds, child) => {
    const since = Date.now();
    const { status } = spawnSync('perl', ['-e', program, String(seconds), 'perl', '-e', child], { timeout: 20_000 });
    return { status, ms: Date.now() - since };
  };
  // One of the two left alive holds the pipe, and the call waits for it.
  const cut = limited(1, '$SIG{ALRM} = $SIG{TERM} = "IGNORE"; fork; sleep 1 for 1..15');
  assert.equal(cut.status, 124);
  assert.ok(cut.ms < 10_000, `${cut.ms} ms`);
  assert.equal(limited(10, 'exit 0').status, 0);
  assert.equal(limited(10, 'exit 3').status, 3);
  assert.equal(limited(10, 'kill TERM => $$; sleep 5').status, 128 + 15);
});

test('D15: a host without the reviewers still gets a review, and the plan says whose', () => {
  assert.match(read('skills/planning/SKILL.md'), /\]\(no-agents\.md\)/);
  assert.match(read('skills/verifying/SKILL.md'), /\]\(\.\.\/planning\/no-agents\.md\)/);
  const text = flatText('skills/planning/no-agents.md');
  assert.match(text, /a fresh general agent on the strongest model/);
  assert.match(text, /edits nothing/);
  assert.match(text, /no agents at all/);
  assert.match(text, /after the writing is done/);
  assert.match(text, /`self-reviewed`/);
});

test('D16: the README names the oldest Claude Code version the cockpit runs on, and CI says the same', () => {
  const install = /\n## Install\n([\s\S]*?)\n## /.exec(read('README.md'))[1];
  const version = /Claude Code (\d+\.\d+\.\d+) or newer/.exec(install)?.[1];
  assert.ok(version, 'the Install part names a version');
  const ci = fs.readFileSync(path.join(PLUGIN, '../../.github/workflows/validate.yml'), 'utf8');
  for (const [, named] of ci.matchAll(/# needs (\d+\.\d+\.\d+),/g)) assert.equal(named, version);
});

// ---- A folder and a branch for each piece of work (2026-12-17) ----

const inOrder = (text, steps) => {
  const at = steps.map(step => text.indexOf(step));
  assert.ok(at.every((one, index) => one > (at[index - 1] ?? -1)), steps.map((step, index) => `${at[index]} ${step}`).join('\n'));
};
const workFolder = () => flatText('skills/using-dforge/work-folder.md');
const fenced = (rel, start) => [...read(rel).matchAll(/```markdown\n([\s\S]*?)```/g)].map(match => match[1]).find(block => block.startsWith(start));

test('D7: the folder is named once, with the clock read by a command and a taken name refused', () => {
  const text = workFolder();
  assert.match(text, /`docs\/dforge\/work\/<YYYY-MM-DD-HHMM>-<short-name>\/`/);
  assert.match(text, /two to four words of the request in `a-z0-9-`/);
  assert.ok(text.includes('`date +%Y-%m-%d-%H%M`'));
  inOrder(text, ['`mkdir -p docs/dforge/work`', 'without `-p`', '`-2`']);
  for (const name of ['design.md', 'plan.md', 'handoff.md', 'verify.md', 'mockups/', 'evidence/']) assert.ok(text.includes(`\`${name}\``), name);
  for (const file of ['brainstorming/SKILL.md', 'planning/SKILL.md', 'handoff/SKILL.md', 'handoff/note.md', 'verifying/SKILL.md']) assert.match(read(`skills/${file}`), /\]\(\.\.\/using-dforge\/work-folder\.md\)/, file);
});

test('D7, D23: the cockpit reads the files of a piece, written from the templates, as what they are', async () => {
  const { piecesIn, parsePlan, parseHandoff, parseReport, WORK_FOLDER } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const heads = {
    'design.md': fenced('skills/brainstorming/SKILL.md', '# '),
    'plan.md': read('skills/planning/plan-template.md'),
    'handoff.md': fenced('skills/handoff/note.md', '# '),
    'verify.md': read('skills/verifying/report-template.md'),
  };
  const folder = `${WORK_FOLDER}/2026-05-02-0930-export`;
  const listing = names => ({ folder, files: names.map(name => ({ name, mtimeMs: 1 })), heads: Object.fromEntries(names.map(name => [name, heads[name]])) });
  const [piece] = piecesIn([listing(Object.keys(heads))]);
  assert.deepEqual([piece.name, piece.plan.path, piece.note.path, piece.report.path], ['2026-05-02-0930-export', `${folder}/plan.md`, `${folder}/handoff.md`, `${folder}/verify.md`]);
  const [design] = piecesIn([listing(['design.md'])]);
  assert.equal(design.plan, null, 'a design is no plan');
  const plan = parsePlan(heads['plan.md']);
  assert.deepEqual([plan.approved, plan.closed, plan.branch, plan.worktree, plan.marked], [null, null, null, null, false]);
  assert.equal(parsePlan(heads['plan.md'].replace('**Approved:** -', '**Approved:** 2026-05-02\n**Branch:** dforge/2026-05-02-0930-export')).branch, 'dforge/2026-05-02-0930-export');
  assert.match(heads['handoff.md'].split('\n')[1], /^\*\*Where:\*\* <[^>]*folder[^>]*> · <[^>]*branch[^>]*> · <sha7>$/, 'the second line says where (D17)');
  // A session handed "Continue from <note>" may read the note and load no skill: the note says it too.
  assert.match(heads['handoff.md'].split('\n')[2], /^\*\*Resume:\*\* with dforge:handoff\. In any other folder, or on a branch that neither this nor the plan names, change nothing anywhere: say where this is, and stop\.$/);
  assert.match(parseHandoff(heads['handoff.md']).step, /one sentence/);
  assert.ok(parseReport(heads['verify.md']).rows.length > 0);
});

test('D9: HANDOFF.md is named only to leave it, once, and goes after its successor is written', () => {
  const named = markdown.filter(file => /HANDOFF\.md/.test(fs.readFileSync(file, 'utf8'))).map(file => path.relative(PLUGIN, file).replaceAll('\\', '/')).filter(rel => rel.startsWith('skills/'));
  assert.deepEqual(named, ['skills/using-dforge/work-folder.md']);
  assert.match(workFolder(), /`HANDOFF\.md` at the root is written no more[^#]*writes its next note into a folder and deletes the old file only then/);
  assert.match(workFolder(), /Git tracks[^.]*next commit/);
  assert.match(flatText('skills/handoff/note.md'), /Work with no plan gets a folder for it, also when it started from a note at the repository's root/);
  assert.match(workFolder(), /When work with no plan is finished, delete its note/);
});

test('D10: a note is never committed, by a .gitignore that hides itself', () => {
  const text = workFolder();
  assert.match(text, /`\.gitignore` beside it with two lines, `\*handoff\.md` and `\.gitignore`, unless `git check-ignore` knows the note already/);
  for (const rel of ['skills/using-dforge/work-folder.md', 'skills/handoff/note.md', 'skills/handoff/away.md']) assert.doesNotMatch(read(rel), /info\/exclude/, rel);
  // Said where the note is written too: a session does not always open work-folder.md.
  assert.match(flatText('skills/handoff/note.md'), /In a Git repository a `\.gitignore` goes beside it: `\*handoff\.md` and `\.gitignore`, a line each, unless Git ignores the note already; one that is there stays \(work-folder\.md\)/);
  assert.match(flatText('skills/handoff/away.md'), /change no file but the note and its `\.gitignore`/);
});

test('D11: an old plan keeps its folder and its names until it is closed', () => {
  assert.match(workFolder(), /`docs\/dforge\/plans\/`[^#]*`<plan>\.handoff\.md`[^#]*`<plan>\.verify\.md`[^#]*Move nothing/);
});

test('D12, D13: the branch line is looked at first, then the other folders, and a branch Git does not know is asked about', () => {
  const part = workFolder().split('## Before you build')[1].split('## Start a build')[0];
  inOrder(part, ['names this branch', 'names another', 'There is none']);
  assert.match(workFolder(), /`\*\*Branch:\*\* <name>` under `\*\*Approved:\*\*`/);
  assert.match(part, /`git branch --list` does not know[^#]*renamed[^#]*ask/);
  assert.match(part, /the other folders of `git worktree list`/);
  assert.match(part, /a branch `dforge\/<piece>`/);
  assert.match(part, /never take another name/);
  assert.match(part, /ask which checkout builds it/);
  assert.match(part, /only a copy/);
  assert.match(part, /An auto run stops wherever this says to ask/);
  assert.match(part, /goes by its dispatch/);
});

test('D14: a build gets a branch of its own in four cases, and one in hand is never moved', () => {
  const part = workFolder().split('## Start a build')[1];
  for (const when of ['the default branch', 'a detached head', "another piece's `dforge/…` branch", 'another open plan names']) assert.ok(part.includes(when), when);
  assert.match(part, /from the default branch[^.]*none of that piece's commits/);
  assert.match(part, /carries that plan's commits/);
  assert.match(part, /Stash and commit nothing of theirs/);
  assert.match(part, /A build in hand is never moved/);
});

test('D15: a second start is refused by the rules, and the question leaves out This checkout', async () => {
  const { startPick, missedPick, cannotBuild } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const part = workFolder().split('## Start a build')[1];
  assert.match(part, /names this branch in its line, marked or not/);
  assert.match(part, /A build in hand always goes on/);
  for (const way of ['a worktree', 'finishing', 'closing']) assert.ok(part.includes(way), way);
  const skill = flatText('skills/planning/SKILL.md');
  assert.match(skill, /another plan is in the way[^#]*`New worktree` and `Not now` alone, in a linked worktree too/);
  assert.match(skill, /On `Not now` nothing starts/);
  const build = 'How should docs/dforge/work/2026-05-02-0930-export/plan.md be built?';
  const where = 'Where should docs/dforge/work/2026-05-02-0930-export/plan.md be built?';
  const input = { questions: [{ header: 'Build', question: build, options: [{ label: 'Auto run' }, { label: 'This session' }, { label: 'New session' }] }, { header: 'Where', question: where, options: [{ label: 'New worktree' }, { label: 'Not now' }] }] };
  const answered = place => ({ answers: { [build]: 'Auto run', [where]: place } });
  assert.deepEqual(startPick(input, answered('New worktree')), { pick: 'auto', plan: 'docs/dforge/work/2026-05-02-0930-export/plan.md', isWorktree: true });
  assert.equal(startPick(input, answered('Not now')), null);
  assert.equal(missedPick(input, answered('Not now')), null);
  assert.match(cannotBuild({ isClosed: false, stands: 'here', worktree: null, path: 'x', blocker: 'Export' }), /in a worktree, or finish or close that one first/);
});

test('D16: a worktree takes the note along, and the note behind goes last', () => {
  const making = flatText('skills/planning/worktree.md').split('## Close it')[0];
  for (const rel of ['skills/planning/worktree.md', 'skills/using-dforge/work-folder.md']) assert.match(flatText(rel), /`<piece>`[^.]*its date and time (too|in it)/, rel);
  for (const rel of ['skills/planning/worktree.md', 'skills/handoff/reconcile.md']) assert.match(flatText(rel), /an old plan's file name without `\.md`/, rel);
  // A session told to merge may read the plan and load no skill: the plan says it too.
  assert.ok(making.includes('`**Landing:** dforge:planning\'s worktree.md, "Close it"; a bare merge and removal lose this folder`'));
  assert.match(frontmatter(read('skills/using-dforge/SKILL.md')).description, /^Use when starting, building, accepting, closing or merging any piece of work in a project that uses dforge, when asked what is left, and before asking how an approved plan is built - /);
  inOrder(making, ['`**Branch:** dforge/<piece>`', '`**Where:**` line anew', "the project's install", 'Delete the handoff note in the checkout you came from', "`cd '<the worktree's absolute path>'; claude"]);
  // Two of seven real sessions wrote the lines into the copy alone, and the plan left behind looked free to start.
  inOrder(making, ['In the plan where it stands, before any copy, write', '`**Landing:**', 'It points at the worktree from now on', "Then copy the plan's files"]);
  assert.ok(making.includes('`**From:** <branch> at <sha7>`'));
  assert.match(making, /`<commit>` is on a branch another open plan names[^.]*carries that plan's commits/);
  assert.match(making, /its own ports, database and data folder/);
  assert.match(making, /name what cannot be doubled: one checkout at a time\./);
  assert.match(making, /default branch/);
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /A plan built on `dforge\/<piece>` without a worktree/);
  assert.match(closing, /never switch it, and never merge into another branch/);
  assert.match(closing, /came from yet another checkout, its copy there/);
});

test('D17: a resume looks where the work is before anything else', () => {
  assert.match(frontmatter(read('skills/handoff/SKILL.md')).description, /^Use when a prompt says to continue a piece of work \("Continue from <note>", "Continue <plan>", "Auto run <plan>"\), before anything is read or changed/);
  const part = flatText('skills/handoff/SKILL.md').split('## Resume')[1];
  assert.match(part, /"Before you build", and "Start a build" when no phase is begun[^#]*either way the plan has its `\*\*Branch:\*\*` line then/);
  inOrder(part, ['`**Where:**` line', 'Read the note']);
  assert.match(part, /before anything else/);
  assert.match(part, /read no further, change nothing, say where the work is and give the line to paste there/);
  assert.match(part, /offer to switch when nothing is uncommitted/);
  assert.match(part, /the plan's `\*\*Branch:\*\*` line wins/);
  assert.match(part, /A note without that line/);
  assert.match(part, /more than one worktree[^.]*ask/);
  assert.match(flatText('skills/handoff/auto-run.md'), /dforge:using-dforge's work-folder\.md or "Resume" says to ask/);
});

test('D5: work that ends after the handoff of an absent owner goes into the note, and nothing is built on it', () => {
  const text = flatText('skills/handoff/away.md');
  assert.match(text, /say in one line what it brought, add that to the note unless the note is gone or has changed since, build nothing on it, and end with the prompt/);
});

test('D20, D21: the design file, and its statuses where both skills read them', () => {
  const flat = flatText('skills/brainstorming/SKILL.md');
  const design = fenced('skills/brainstorming/SKILL.md', '# ');
  assert.equal(design.split('\n')[1], '**Status:** not planned');
  for (const part of ['## Asked', '## Ways', '## Decided', '## Not doing', '## Found', '## Open', '## Roadmap']) assert.ok(design.includes(`\n${part}`), part);
  for (const status of ['not planned', 'planned — plan.md', 'partly planned — <n> of <m> parts', 'done — <date>', 'done but for asks 5, 8', 'built without a plan — <commit>', 'dropped — <why>']) assert.ok(contract().includes(`\`${status}\``), status);
  assert.match(flat, /What the owner then changes is changed in the file/);
  assert.match(flat, /found not worth building before anything was decided[^.]*gets no file/);
  assert.match(flat, /read it as the planner would/);
});

test('D22: a session looks for a design before it plans or talks, and for a plan in the other worktrees', () => {
  // Said once, in the contract that both skills read first.
  // The end of a design tells its open asks once: after that only this look meets them.
  assert.match(contract(), /a design that is not planned, or only in part, or `done but for` an ask, go on with that one/);
  assert.match(contract(), /What an earlier design refused stays refused[^.]*\. What a `deferred\.md` there, or a report's Low findings, leave open/);
  const planning = flatText('skills/planning/SKILL.md');
  // A session told to plan loads this skill alone.
  const first = planning.split('## 1. Read first')[1].split('## 2.')[0];
  assert.match(first, /`plan\.md` in the same folder of the other worktrees \(`git worktree list`\)[^#]*stop/);
  assert.ok(planning.includes('`planned — plan.md`'));
});

test('the README says what the folder, the branch and the line are', () => {
  const text = flatText('README.md');
  for (const words of ['`docs/dforge/work`', '`design.md`', '`**Branch:**`', 'until you write or answer', 'is being built in this checkout']) assert.ok(text.includes(words), words);
  assert.doesNotMatch(text, /it writes no document|until you write again/);
});

test('the README warns of what is on one disk alone, and of the keys that version 5 left (A3.70, F3.50)', () => {
  const text = flatText('README.md');
  for (const words of ['Where it is ignored, every design, plan and report lies on this disk alone, and `git clean -fdX` deletes them all', 'Where Git tracks the folder, closing a plan commits all of it', '`docs/dforge/**/evidence/`', '`~/.dforge/api-keys.json`']) assert.ok(text.includes(words), words);
});

// ---- The next step after a plan's run (suggest-next-step) ----

test('ask 1: Verify ends the report and its message with `## Next`, from three sources in order, and starts none of it', () => {
  const four = flatText('skills/verifying/SKILL.md').split('## 4. The report')[1];
  assert.match(four, /End the report and the message with `## Next`/);
  const sources = ['what only the owner can settle to close the plan', 'a fix worth making before it lands', 'the next piece'].map(source => four.indexOf(source));
  assert.ok(sources.every(at => at >= 0) && sources[0] < sources[1] && sources[1] < sources[2], `the sources in order: ${sources}`);
  // One real Verify read no template and wrote bullets with no why: the shape is in §4's own words.
  assert.match(four, /a numbered list, not bullets, of at most three lines, the recommended one first, each `<n>\. <step> — <why> · ` and then the exact prompt or command that starts it, in backticks; the first step begins `\*\*Recommended:\*\*`/);
  assert.match(four, /Verify starts none of them/);
  assert.match(four, /`## Next` has no `\?` outside backticks/);
  assert.match(four, /ask about each in the message, above `## Next`/);
  // Two real Verifies went from the report straight to a `Land` dialog and wrote no message: the landing is asked in the text.
  assert.match(four, /ask in the message's text, above `## Next`, how its branch lands: a merge, a pull request or leaving it; never in a dialog, which takes the message's place/);
  assert.doesNotMatch(four, /header `Land`/);
});

test('ask 1: the template ends with `## Next`, and its example ending a last message is no handoff, stop or question', async () => {
  const template = read('skills/verifying/report-template.md');
  const next = template.split('\n## Next\n')[1];
  assert.ok(next !== undefined && !next.includes('\n## '), '`## Next` is the last section');
  const steps = next.split('\n').filter(line => /^\d\. /.test(line));
  assert.ok(steps.length >= 1 && steps.length <= 3, `${steps.length} steps`);
  assert.match(steps[0], /^1\. \*\*Recommended:\*\* [^—]+ — [^·]+ · `[^`]+`$/);
  for (const line of steps.slice(1)) assert.match(line, /^\d\. [^—*]+ — [^·]+ · `[^`]+`$/);
  // A real report copied the example's prompts: each is one of the forms §4 lists.
  for (const line of steps) assert.match(line.match(/`([^`]+)`$/)[1], /^(Plan \S+( part \S+)? with dforge:planning\.|Continue \S+|Build \S+ \(dforge:using-dforge\)\.|git |gh )/, line);
  const { decide, newRun } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const { asksOwner } = await import('../../plugins/dforge/hooks/cockpit/agents.mjs');
  const answer = `Every asked item is done and checked.\n\n## Next\n\n${steps.join('\n')}`;
  const run = newRun({ plan: 'docs/dforge/work/2026-05-02-0930-export/plan.md', owner: 's1', now: 0, planned: 1, phasesDone: 1, head: 'aaa', ownerFiles: [] });
  const step = decide(run, { reason: 'answer', answer, hasReport: false, limit: null, isContextFull: false, isNoteFresh: true, isMoved: false, phasesDone: 1, head: 'aaa' });
  assert.ok(!['relay', 'stop'].includes(step.act), `read as ${JSON.stringify(step)}`);
  assert.equal(asksOwner(answer), false, 'no question to the owner');
  assert.equal(asksOwner(next), false, 'the section as written asks nothing');
});

test('ask 1: the README says Verify gives the next step', () => {
  assert.match(flatText('README.md'), /\| Verify \| `dforge:verifying` \| [^|]*, and the next step, with the prompt that starts it\. \|/);
});

test('ask 2: the Build row of using-dforge sends an approved plan to planning §5', () => {
  // Three real sessions told only that a plan is approved loaded no skill: the description is what they see.
  assert.match(frontmatter(read('skills/using-dforge/SKILL.md')).description, /, and before asking how an approved plan is built - /);
  assert.match(read('skills/using-dforge/SKILL.md'), /^\| Build \| the plan is approved \| dforge:planning §5 asks how, then the rules below \|$/m);
});

test('ask 3: §5 offers Auto run with a phase half built, and says why', () => {
  const five = flatText('skills/planning/SKILL.md').split('## 5. How to build it')[1].split('## Red flags')[0];
  const offer = five.indexOf('Offer `Auto run` with a phase half built too.');
  assert.ok(offer > five.indexOf('- `New session`') && offer < five.indexOf('Put the recommended one first'), 'after the options');
});

// ---- Plan 2026-12-19-2149-codex-auto-run, asked 1 (D2, D4, D5, D9, D11, D12): a Codex auto run is one session the rules keep going ----

test('asked 1: a Codex auto run', async () => {
  const { parseStart } = await import('../../plugins/dforge/hooks/codex/run.mjs');
  const START = "`Auto run <the plan's path> (dforge:handoff).`";
  const codex = flatText('skills/handoff/codex-run.md');
  // D9's rules, in phase 3's order: start, the Run line, the turn, the phase end and the note, the owner's words, the stop and the way on, the finish, the hooks and an update.
  inOrder(codex, [
    'one session that builds on through Codex\'s compaction to the verification report: no fresh session and no handoff budget',
    `The owner sends ${START}, in a new session or this one`,
    '`**Run:** auto run in Codex since <YYYY-MM-DD HH:MM>` under `**Approved:**`, beside `**Branch:**`',
    'A plan with no note yet is no stop: build from its first phase that is neither done, deferred nor waiting, and write the note at that phase\'s end',
    'Do not end your turn while a phase or the report is left, but for a stop of auto-run.md\'s "What to stop for" or the owner\'s word',
    '"Phase done, shall I go on?" is no stop, and nothing is asked',
    // Asked 2: the drive's session read codex-run.md and never using-dforge, and built the group in order.
    'A group that the plan\'s `## Sessions` line builds `in parallel` is built as dforge:using-dforge\'s parallel.md says, one sub-agent a phase: the owner\'s approval of the plan is the ask for them',
    'Each phase end commits and rewrites the note',
    '"after a compaction, read this note and the plan again and go on from `## Next`."',
    'A break of the plan\'s `## Sessions` only rewrites the note',
    'A prompt of the owner comes first, Esc too: answer it, and say that the run waits until they write go on',
    'On "stop" the run stops',
    '`stopped <YYYY-MM-DD HH:MM> — <reason>`',
    'ends the message with `Auto run stopped: <reason>` and then, alone in backticks, the start line: the way on',
    'The report (dforge:verifying) ends the run',
    '`finished <YYYY-MM-DD HH:MM>`',
    'With no such line the hooks did not answer: say so once, in your first message',
    'not trusted (Codex asks in its start screen after an install or update of dforge; `codex exec` never asks), no Node 18 or newer, or an error in `<PLUGIN_DATA>/runs.log`',
    'The run then goes by these rules alone',
    'A dforge update during a run stops the hooks until they are trusted again: then the owner sends the start line again',
  ]);
  assert.ok(codex.includes('[auto-run.md](auto-run.md) holds too, but for its "How a session ends"'));
  // The start line the text gives is the one the hooks bind (D2, D3).
  const line = /`(Auto run <the plan's path> \(dforge:handoff\)\.)`/.exec(codex)[1].replace("<the plan's path>", 'docs/dforge/work/2026-12-19-0900-x/plan.md');
  assert.equal(parseStart(line), 'docs/dforge/work/2026-12-19-0900-x/plan.md');
  // The hooks' own words, which the text tells the session to look for.
  const hooks = fs.readFileSync(path.join(PLUGIN, 'hooks/codex/run.mjs'), 'utf8');
  for (const words of ["dforge's Codex hooks hold this auto run", 'Auto run not started: ']) {
    assert.ok(codex.includes(words), words);
    assert.ok(hooks.includes(words), `run.mjs: ${words}`);
  }
  // D11: the Auto run option's description in Codex, and only the owner's prompt starts a run.
  assert.ok(codex.includes("its description is: \"This session builds on to the verification report through Codex's compaction, with no more questions. It never pushes or merges, takes the recommended option on a choice that is the owner's and reports it, and waits at each prompt the approval mode raises; with approvals off only its rules stop a push or a deletion. dforge's Codex hooks keep it going once trusted in Codex's start screen.\""));
  assert.match(codex, /On that pick, give the line for the owner to send, alone in backticks, and end the turn: only their prompt starts a run/);
  // D2: the start line in handoff's description; D12: the budget sentence whole, with Codex's exception.
  assert.match(frontmatter(read('skills/handoff/SKILL.md')).description, /"Auto run <plan>"/);
  const handoff = flatText('skills/handoff/SKILL.md');
  assert.ok(handoff.includes("past the handoff budget: half the window unless the cockpit's note names another, even if the plan put the break later — none in a Codex auto run ([codex-run.md](codex-run.md));"));
  const using = flatText('skills/using-dforge/SKILL.md');
  assert.ok(using.includes("past the handoff budget: half the window unless the cockpit's note names another, run dforge:handoff and stop — none in a Codex auto run."));
  // D11: §5's Codex clause.
  const five = flatText('skills/planning/SKILL.md').split('## 5. How to build it')[1];
  assert.ok(five.includes("Without the cockpit's line, leave `Auto run` out and say so, but in Codex: there [codex-run.md](../handoff/codex-run.md) gives its description and what follows."));
  // D12: auto-run.md's Codex line and Claude Code's answer to the start line; no-agents.md.
  const run = flatText('skills/handoff/auto-run.md');
  inOrder(run, [
    'In Codex this is one session: read [codex-run.md](codex-run.md) too; "How a session ends" below is Claude Code\'s.',
    `On Claude Code the start line ${START} is answered with \`/dforge:cockpit run <the plan's path>\`, alone in backticks, for the owner to type, and nothing more; a plan's \`**Run:**\` line says nothing there.`,
    '## How a session ends',
  ]);
  assert.match(flatText('skills/planning/no-agents.md'), /Codex and other hosts load the skills, and Codex dforge's run hooks\./);
});

// Plan 2026-12-19-2149-codex-auto-run, asked 1 and 2 (D15): the README's Codex part.
test('asked 1, 2: the README says how a Codex auto run starts, keeps going, waits and stops', () => {
  const readme = flatText('README.md');
  const codex = flatText('README.md').split('### Auto run in Codex')[1].split('## Install')[0];
  for (const line of [
    "one long session that builds on through Codex's own compaction to the report: no fresh sessions, no handoff budget, no cockpit",
    '`Auto run <the plan\'s path> (dforge:handoff).`',
    'a pick in a dialog does not',
    '`**Run:** auto run in Codex since …`',
    '(`hooks/codex/hooks.json`)',
    'after 20 turn ends in a row with no phase done and no note rewritten',
    "They run only once you trust them in Codex's start screen, after every install or update of dforge, and need Node 18 or newer on the `PATH`",
    // F2: a plain `codex exec` runs them once they are trusted; the bypass is for automation only.
    '`codex exec` never asks: there they run once trusted in the start screen, or, for automation that vets them, with `--dangerously-bypass-hook-trust`',
    'An update during a run stops them until you trust them again: then send the start line again',
    "When the hooks do not answer, the session's first message says so",
    '`runs.log`',
    '`<CODEX_HOME>/plugins/data/dforge-<marketplace>/`',
    'the run waits until you write `go on`; Esc makes it wait the same way',
    'and then the start line, which you send to go on',
    'a session that held it before stops at its next turn end, so end that session first',
    'A session that never got the start line is never sent on',
    'never pushes, merges or releases',
    "`.git` in `[sandbox_workspace_write] writable_roots`",
    'write `.git/config` and `.git/hooks`, which run outside the sandbox at your next git command',
  ]) assert.ok(codex.includes(line), line);
  assert.match(readme, /the desktop app has none, and Codex has \[its own\]\(#auto-run-in-codex\)/);
  assert.match(readme, /Codex loads the skills, and dforge's hooks for an \[auto run in Codex\]\(#auto-run-in-codex\)/);
  assert.doesNotMatch(readme, /Codex have none|Codex loads the skills alone/);
  // asked 2: the parallel paragraph's Codex sentence.
  assert.match(readme, /The session makes a worktree a phase under `\.claude\/worktrees\/`, on a `dforge-phase\/` branch, and starts one sub-agent a phase in it, with none of the conversation; in Codex these are its own sub-agents, started in one turn/);
  const root = fs.readFileSync(path.join(PLUGIN, '../../README.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(root, /in Codex, the hooks of an \[auto run\]\(plugins\/dforge\/README\.md#auto-run-in-codex\) need Node 18 or newer on PATH/);
});

test('the README, the command and the hooks file tell of Resume (plan 2026-12-20-1505-resume-button)', () => {
  const readme = flatText('README.md');
  for (const part of ['`/dforge:cockpit resume`', '`Resume`', 'or `e`', '`l` opens and closes the list', '`in use by the run`', '`dforge: not resumed:`', '`~/.darkraise/dforge/claims`', 'Claude Code 2.1.345 or newer']) assert.ok(readme.includes(part), part);
  assert.match(read('commands/cockpit.md'), /argument-hint: \[full \| settings \| run \[<plan>\] \| stop \| resume \| handoff \| deferred\]/);
  assert.match(JSON.parse(read('hooks/hooks.json')).description, /At the owner's Resume it clears the conversation/);
});

test('the README and the hooks file tell of Hand off (plan 2026-12-20-2304-handoff-in-time, D6)', () => {
  const readme = flatText('README.md');
  for (const part of ['### Hand off', '`Hand off` button', 'by `h`', '`/dforge:cockpit handoff`, which works at any size', '`dforge: not handed off:`', '(#hand-off)']) assert.ok(readme.includes(part), part);
  assert.match(JSON.parse(read('hooks/hooks.json')).description, /at the owner's Hand off it first asks the session for that note and checks it/);
});

// ---- Part A1 of the owner's list (plan 2026-12-20-1946-cockpit-bugs) ----

test('finding: a .gitignore that was there keeps its lines, when a note comes and when it goes', () => {
  const text = workFolder();
  assert.match(text, /One that was there before keeps its lines and gets only `\*handoff\.md`/);
  assert.match(text, /With the last note there goes what dforge wrote, and no more: the file when nothing but those two lines is in it, else its `\*handoff\.md` line/);
  assert.match(text, /and the folder when it is then empty/);
  // The rule stands once: the others point to it, and none says to delete or copy the file by itself.
  for (const rel of ['skills/planning/worktree.md', 'skills/verifying/SKILL.md', 'skills/handoff/note.md', 'skills/handoff/away.md']) {
    const flat = flatText(rel);
    assert.match(flat, /`\.gitignore`[^.]*\(?(as )?(\[)?work-folder\.md/, rel);
    assert.doesNotMatch(flat, /`\.gitignore`( goes)? (too )?when no other note is there/, rel);
  }
});

test('judge: the files stay as they are while one reads, said where one is dispatched (D5)', () => {
  const rule = /Until (it|each) has answered, change no file of the checkout but in `evidence\/`, not through a shell either/;
  const panel = flatText('skills/planning/SKILL.md').split('## 3. The panel')[1].split('## 4.')[0];
  assert.match(panel, rule);
  const review = flatText('skills/verifying/SKILL.md').split('## 1. Review')[1].split('## 2.')[0];
  assert.match(review, rule);
  assert.match(flatText('skills/planning/no-agents.md'), rule);
});

test('judge: each one searches where it is sent, ends a long command and leaves nothing in the background (D6)', () => {
  const paragraphs = AGENTS.map(name => read(`agents/${name}.md`).split('\n\n').find(part => part.startsWith('Search only')));
  for (const [index, part] of paragraphs.entries()) {
    const flat = (part ?? '').replace(/\s+/g, ' ');
    assert.match(flat, /Search only in the checkout you start in and the folders your prompt names, never from a drive's root or a home folder/, AGENTS[index]);
    assert.match(flat, /Give a command that can run long a limit of a minute \(`timeout 60 …`\)/, AGENTS[index]);
    assert.match(flat, /Start nothing in the background/, AGENTS[index]);
    // Its shell takes any command, and the owner's uncommitted files would go with a stash or a reset.
    assert.match(flatText(`agents/${AGENTS[index]}.md`), /never a stash, a switch or a reset of the checkout/, AGENTS[index]);
  }
  assert.equal(new Set(paragraphs).size, 1, 'the three say the same');
  const elsewhere = flatText('skills/planning/no-agents.md');
  assert.match(elsewhere, /searches only in the checkout and the folders you name/);
  assert.match(elsewhere, /nothing in the background/);
});

test('leftover: a hand-off, a stop and a report leave nothing running but what they name (D7)', () => {
  const ending = flatText('skills/handoff/SKILL.md').split('## End with the prompt')[1].split('## Resume')[0];
  assert.match(ending, /stop what you left running in the background/);
  assert.match(ending, /above the prompt, `Stays: <its id> — <why>`/);
  assert.match(flatText('skills/handoff/auto-run.md'), /leave no agent or shell running but what a `Stays:` line names/);
  const report = flatText('skills/verifying/SKILL.md').split('## 4. The report')[1];
  assert.match(report, /stop what you left running in the background, but what the message names: `Stays: <its id> — <why>`/);
  // The handoff of an absent owner stops nothing, so it names everything.
  const away = flatText('skills/handoff/away.md').split('## How to end')[1].split('## After it')[0];
  assert.match(away, /a line `Stays: <its id> — <why>` for each command that still runs: the cockpit stops one that no line names/);
});

test('name: a command in the background gets a description, which is its name in the cockpit (D8)', () => {
  assert.match(flatText('skills/using-dforge/commands.md'), /Give each call a description of a few words: the cockpit shows that/);
});

// Plan 2026-12-20-1946-cockpit-bugs, decision 1: the next step's prompt, and so the button after a finish, names the part.
test("finding: Verify's prompt for the next part names it", () => {
  const form = 'Plan <design.md> part <n> with dforge:planning.';
  assert.ok(flatText('skills/verifying/SKILL.md').includes(`Prompts take the skills' forms: \`${form}\``));
  const template = read('skills/verifying/report-template.md');
  assert.match(template, /the design's roadmap has it as part 2 · `Plan [^`]*\/design\.md part 2 with dforge:planning\.`/);
});

// ---- A handoff that comes in time (plan 2026-12-20-2304-handoff-in-time) ----

test('skills: a phase is sized by what it reads (D1)', () => {
  const phases = flatText('skills/planning/SKILL.md').match(/- \*\*Phases\.\*\*.*?(?= - \*\*)/)[0];
  assert.match(phases, /the text it has to read: over 15% of the window \(75 KB on 1M, 15 KB on 200k\) split it/);
  const template = read('skills/planning/plan-template.md');
  assert.match(template, /^Delivers: asked <n>, … · Needs: <phases, or none> · Changes: <files or areas> · about <n> KB to read$/m);
  assert.match(template.replace(/\s+/g, ' '), /the files, or the parts of them, that the phase reads and changes: 1 KB costs a session about 2k tokens/);
  const feasibility = flatText('skills/planning/panel.md').split('## feasibility')[1].split(' ## ')[0];
  assert.match(feasibility, /Add up the files it names/);
  assert.match(feasibility, /over 75 KB on a 1M window, 15 KB on 200k, it has to be split/);
  assert.match(flatText('skills/using-dforge/SKILL.md'), /\*\*Read a big file in the parts you need\*\*, and not again what is already in the conversation/);
});

test('the README says where a session ends, what stops a run, and what a dropped idea leaves', () => {
  const readme = flatText('README.md');
  assert.match(readme, /each ending with a handoff note next to the plan, at a phase boundary or, far past the budget, inside a phase/);
  inOrder(readme.split('It stops when a session needs something only you have')[1].split('After each of the first four errors')[0], [
    'after two sessions in a row that finish no phase, leaving out those told to stop inside one',
    'after two told so that wrote nothing',
    'when one phase has filled three sessions',
    'at a second note in one session that lacks something',
    'after three Verify sessions without the report',
  ]);
  assert.match(readme, /or with "not worth building": a `design\.md` there is by then stays, marked dropped with the reason/);
});

test('skills: a build stops inside a phase only far past the budget (D4)', () => {
  const part = flatText('skills/handoff/SKILL.md').split('### Inside a phase')[1].split(' ## ')[0];
  assert.match(part, /Only when the cockpit says that the context is far past the budget/);
  inOrder(part, ['Commit what stands on its own', '`(building from …)` mark', 'every other uncommitted file']);
  assert.match(part, /whose it is/);
  assert.match(flatText('skills/handoff/note.md'), /In Verify name the gates and the findings that are done, those that still run, and those that are left/);
  assert.match(flatText('skills/using-dforge/SKILL.md'), /Inside a phase only when the cockpit says that the context is far past it/);
  // D3, D5: no handoff by itself without a plan; the phase that would not fit is the cockpit's to say.
  const when = flatText('skills/handoff/SKILL.md').split('## When to hand off')[1].split('### Inside')[0];
  assert.match(when, /the cockpit says that one more phase like the largest would pass the budget/);
  assert.match(when, /A session on no plan[^.]*does not hand off by itself/);
});

test('skills: after a cut the uncommitted files are in three groups, the unclaimed ones the owner\'s (D8)', async () => {
  const { freshPrompt } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const run = flatText('skills/handoff/auto-run.md').split('## Uncommitted changes')[1];
  assert.match(run, /you start inside a phase/);
  inOrder(run, ["The owner's", "The run's", 'Not known whose']);
  // By the note after a cut, by the phase's text after a session that died: the prompt has the rule of its case.
  assert.match(run, /your prompt says which is the run's\. Any other is the owner's: list it there too and leave it alone/);
  const reconcile = flatText('skills/handoff/reconcile.md');
  assert.match(reconcile, /a handoff inside the phase/);
  assert.match(reconcile, /One that neither the note nor the prompt gives to this work is the owner's/);
  // The cockpit's prompt says the same of a file nobody claims.
  const prompt = freshPrompt({ plan: 'p.md', state: 'running', ownerFiles: [], leftFiles: [], cutFiles: { phase: 2, ours: ['a'], unknown: ['b'] } }, 'n.md');
  assert.match(prompt, /You start inside phase 2/);
  assert.match(prompt, /One it does not claim is the owner's/);
  // D8: told once what the note lacks, a second one stops the run.
  assert.match(flatText('skills/handoff/SKILL.md'), /When the cockpit says what the note lacks, add that and end with the prompt again/);
  assert.match(flatText('skills/handoff/auto-run.md'), /A second note that lacks something stops the run/);
});

test('skills: the note holds what the next session cannot find, and its template lacks nothing (D7, D9)', async () => {
  const { noteLacks } = await import('../../plugins/dforge/hooks/cockpit/handoff.mjs');
  const text = flatText('skills/handoff/note.md');
  const template = fenced('skills/handoff/note.md', '# ');
  for (const part of ['## Asked', '## Decided', '## Where things are', '## Commands', '## Done and checked', '## Not verified', '## Gaps against the ask', '## Gotchas', '## Open questions', '## Next']) assert.ok(template.includes(`\n${part}\n`), part);
  assert.match(template, /files the next step reads/);
  assert.match(template, /transcript[^\n]*/);
  assert.match(text, /to search it, never to read it whole/);
  assert.match(text, /With a plan or a `design\.md`[^.]*points there[^.]*repeats nothing/);
  assert.match(text, /Name every uncommitted file/);
  assert.doesNotMatch(read('skills/handoff/SKILL.md'), /```markdown/, 'one template, in note.md');
  // Filled in as the template says, the cockpit finds nothing missing.
  const head = 'abcdef0123456789';
  const filled = template
    .replace(/^\*\*Where:\*\*.*$/m, '**Where:** D:/work/shop · main · abcdef0')
    .replace('<path>', 'docs/dforge/work/2026-05-02-0930-export/plan.md')
    .replace(/^1\. <what the next session.*$/m, '1. Phase 3: write the CSV writer\'s test.');
  const facts = { root: 'D:/work/shop', branch: 'main', head, note: 'docs/dforge/work/2026-05-02-0930-export/handoff.md', plan: 'docs/dforge/work/2026-05-02-0930-export/plan.md', changes: [] };
  assert.deepEqual(noteLacks(filled, facts), []);
  assert.deepEqual(noteLacks(filled, { ...facts, plan: null }), [], 'with no plan its asks count');
});

test('skills: the design from the first decision on (D9)', () => {
  const flat = flatText('skills/brainstorming/SKILL.md');
  assert.match(flat, /Write `design\.md`[^#]*from the first decision on[^#]*after every round/);
  assert.match(flat, /not worth building[^#]*`\*\*Status:\*\* dropped — <why>`/);
  assert.doesNotMatch(flat, /at its end/);
});

test('skills: what a resume reads (D11)', () => {
  const handoff = read('skills/handoff/SKILL.md');
  const flat = flatText('skills/handoff/SKILL.md');
  // The files a run's session is sent to before it builds, with nothing to take up.
  const size = ['skills/handoff/SKILL.md', 'skills/handoff/auto-run.md', 'skills/using-dforge/SKILL.md'].reduce((sum, rel) => sum + Buffer.byteLength(read(rel)), 0);
  assert.ok(size <= 16_500, `${size} bytes`);
  assert.match(flat, /Read \[note\.md\]\(note\.md\) only to write a note, never to resume from one/);
  const resume = handoff.split('\n## Resume\n')[1];
  assert.doesNotMatch(resume, /note\.md/);
  assert.match(resume.replace(/\s+/g, ' '), /When the plan's `\*\*Branch:\*\*` line names this branch, leave work-folder\.md unread/);
  assert.match(flatText('skills/using-dforge/SKILL.md'), /When it names this branch, build\. Else, before the first change, take \[work-folder\.md\]/);
  assert.match(flatText('skills/handoff/reconcile.md'), /When the plan's `\*\*Branch:\*\*` line does not name this branch, take dforge:using-dforge's work-folder\.md/);
});

// Plan 2026-12-21-2012-worktrees, D4, D5 (asked 2, 3): a session in a worktree never moves itself or merges; the cockpit's press is the owner's word.
test('worktrees: a session in the worktree never moves itself or merges; Merge, Pull request or Leave are pressed, and the press closes the plan', () => {
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1].split('1. ')[0];
  assert.match(closing, /A session in the worktree never moves itself or merges: with the cockpit the owner presses Merge, Pull request or Leave, else it gives the line\./);
  assert.ok(closing.includes("The prompt is their word: `**Closed:** <date> — landed on the owner's word`."));
  assert.match(flatText('skills/verifying/SKILL.md'), /In a worktree never move or merge: with the cockpit have the owner press Merge, Pull request or Leave; else end with `cd '<the main checkout>'; claude 'Close/);
  assert.match(flatText('skills/using-dforge/SKILL.md').split('## Closing a plan')[1], /In a worktree never move or merge: the owner presses Merge, Pull request or Leave\./);
  for (const rel of ['skills/planning/worktree.md', 'skills/using-dforge/SKILL.md', 'skills/verifying/SKILL.md']) assert.doesNotMatch(read(rel), /EnterWorktree|ExitWorktree/, rel);
});

// Plan 2026-12-21-2012-worktrees, D7, D9 (asked 2): the Remove press is the owner's word, and the README names the presses and what they run.
test('worktrees: Remove is the owner\'s word in Close it, and the README names every press and the commands the cockpit runs', () => {
  const closing = flatText('skills/planning/worktree.md').split('## Close it')[1];
  assert.match(closing, /On their word, with the cockpit its Remove press, `git worktree remove <folder>` and `git branch -d dforge\/<piece>`/);
  const readme = flatText('README.md');
  for (const part of ['[ Merge ]', 'request ]`', '`[ It is merged ]`', '[ Leave ]', '`[ Remove ]`', '`Keep it`', '`Force remove`', '[ Run in background ]', '`claude stop <id>`', '`git worktree move`', '`git worktree remove <folder>`', '`git branch -D dforge/<name>`', 'you paste nothing', 'over 75% of the handoff budget']) assert.ok(readme.includes(part), part);
});

test('the README says what the cockpit does with a press that is on its way, a start without an answer, and what it cannot read (plan 2026-12-22-2352-removing-pressing-showing, D3, D4, D7)', () => {
  const readme = flatText('README.md');
  for (const part of [
    'its row says `sending…`',
    'The keys stand on `Keep it` then',
    'whether it started is not known',
    'its session cannot be looked up',
    'no bar before the next reply',
    'the `dforge/` branches that are in no default branch',
    'could not be drawn',
    'ten minutes',
    'An item of the kind `later`',
  ]) assert.ok(readme.includes(part), part);
});

// ---- Runs to the end (plan 2026-12-22-0422-runs-to-the-end) ----

const deferredText = () => flatText('skills/handoff/deferred.md');

test('runs to the end: an item has the form the cockpit reads, with one of its kinds (D1)', async () => {
  const { KINDS, parseItems, itemsPath } = await import('../../plugins/dforge/hooks/cockpit/deferred.mjs');
  const items = parseItems(fenced('skills/handoff/deferred.md', '## 1. '));
  assert.equal(items.length, 1);
  assert.ok(KINDS.includes(items[0].kind), String(items[0].kind));
  assert.deepEqual(items[0].affects, { phases: [5, 6], asks: [2] });
  assert.ok(items[0].why !== null && items[0].closing !== null && items[0].dropped === null);
  const text = deferredText();
  for (const kind of KINDS) assert.ok(text.includes(`\`${kind}\``), kind);
  // The forms of an Affects line, as a session copies them: an ask with no phase says so, and is still read as an ask (C3.43).
  const forms = [.../\*\*Affects\*\*(.*?) - A later session/.exec(text)[1].matchAll(/`([^`]+)`/g)].map(match => match[1]);
  assert.deepEqual(forms.map(form => parseItems(`## 1. a\n\n- Affects: ${form}\n`)[0].affects), [{ phases: [5, 6], asks: [2] }, { phases: [], asks: [2] }, { phases: [], asks: [] }]);
  assert.match(text, /`deferred\.md` beside the plan/);
  assert.equal(itemsPath('docs/dforge/plans/x.md'), 'docs/dforge/plans/x.deferred.md');
  assert.ok(text.includes('`<plan>.deferred.md`'));
  // An item is read by a session that knows nothing else of the run.
  assert.match(text, /A later session plans it from these lines alone/);
  const struck = parseItems('## 1. a\n\n- Kind: approval\n- State: dropped — settled: the owner said yes\n');
  assert.match(text, /`- State: dropped — settled: <what they said>`/);
  assert.equal(struck[0].dropped, 'settled: the owner said yes');
});

test('runs to the end: what is deferred, and what still stops a run (D2)', async () => {
  const { stuckWords, parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const run = flatText('skills/handoff/auto-run.md');
  const [, defers, stops] = /## What to defer(.*?)## What to stop for(.*?)## A choice that is the owner's/.exec(run);
  assert.ok(defers.includes('[deferred.md](deferred.md)'));
  for (const part of [/deletes, overwrites for good, pays or sends something out/, /`## Approvals`/, /a key, an account, a device/, /a prompt of its own/, /a file listed as the owner's/, /lowers a protection or a check .* or changes the machine outside the checkout/, /still red after three fixes for three causes/, /Never push, merge or release in a run/, /the cockpit lands the branch as the plan's `\*\*Lands by:\*\*` line says/]) assert.match(defers, part);
  assert.doesNotMatch(stops, /what you cannot undo|what only the owner has|file listed as the owner's/);
  for (const part of [/`- Stop: <what the owner does>` step/, /a `Try it` phase's stop/, /a place that is not clear/, /do not account for/]) assert.match(stops, part);
  // The stop when nothing can be built has the cockpit's own words.
  const words = stuckWords({ phases: [5, 6], items: [1] });
  assert.ok(stops.includes(`\`Auto run stopped: ${words}\``), words);
  const text = deferredText();
  assert.match(text, /With the owner there, ask them instead: what they leave for later is an item too/);
  assert.match(text, /Build and commit the rest of the phase/);
  const mark = /`(\(deferred \d+\))`/.exec(text)[1];
  assert.deepEqual(parsePlan(`# a\n\n## Phases\n\n### Phase 1: b ${mark}\n`).phases[0].deferred, [1]);
  assert.match(text, /in place of the `\(building from …\)` mark/);
  assert.match(text, /neither done, deferred nor waiting/);
  assert.match(text, /When none is left, Verify is next, in a fresh session if this one built anything/);
  assert.match(flatText('skills/handoff/auto-run.md'), /After the last phase hand off; a session that finds none left runs dforge:verifying/);
  assert.match(text, /A phase without a `Needs:` needs every phase before it/);
  // The cockpit takes that line for the stop it is, not for an ask that a Go on would settle.
  const { decide } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  for (const flat of [stops, text]) assert.equal(decide({}, { reason: 'answer', stuck: words, limit: null, answer: `Built.\n\n${/`(Auto run stopped: phases[^`]+)`/.exec(flat)[1]}` }).kind, 'stuck');
});

test('runs to the end: Verify commits its report and the items, or the next plan finds them in the way (D4, D14)', () => {
  const verify = deferredText().split('## At Verify')[1].split('## Planning the items')[0];
  assert.match(verify, /Where Git tracks the folder, commit the report and the items on the branch, the last thing before your message/);
});

test('runs to the end: a destructive or paid step is a numbered line before the approval, and runs once as it stands there (D5)', async () => {
  const { approvalsOf } = await import('../../plugins/dforge/hooks/cockpit/landing.mjs');
  const template = read('skills/planning/plan-template.md');
  const lines = approvalsOf(template);
  assert.deepEqual(lines.map(one => [one.command !== null, one.tool !== null, one.words.length, one.times, one.answer]), [[true, false, 0, 1, null], [false, true, 1, 3, null]]);
  for (const one of lines) assert.match(one.limit, /^at most /);
  // The answer the hint names is read when it stands at the line's end.
  const answers = [...template.split('## Approvals')[1].split('## Phases')[0].matchAll(/` (— (?:approved|rejected))`/g)].map(match => match[1]);
  assert.deepEqual(answers, ['— approved', '— rejected']);
  assert.deepEqual(answers.map(answer => approvalsOf(template.replace(/^(1\. `.*)$/m, `$1 ${answer}`))[0].answer), ['approved', 'rejected']);
  // How often is read where the hint has it, and only there.
  const hint = template.split('## Approvals')[1].split('\n1. ')[0];
  const often = /`` (.*?) ``/.exec(hint)[1];
  assert.equal(approvalsOf(`## Approvals\n\n1. ${often} the cache; at most 1 GB — approved\n`)[0].times, 2, often);
  assert.match(hint, /before its colon/);
  assert.match(template, /the tool `<its full name, as mcp__server__tool>` with/);
  const planning = flatText('skills/planning/SKILL.md');
  assert.match(hint, /every step of the build or of Verify that deletes, overwrites for good, pays or sends something out, one a line/);
  assert.match(planning, /A plain yes takes every recommendation and approves every line but those they name/);
  assert.match(planning, /A rejected step changes the plan before the build/);
  assert.match(planning, /Never fill in an answer they did not give/);
  const step = deferredText().split('## An approved step')[1].split('## At Verify')[0];
  for (const part of [/alone, exactly as its line has it/, /once unless its line says how often/, /cut off after it began counts as used/, /looks at what it did/, /Never run a refused step in another way/, /never write or change a line of the Approvals, nor `\*\*Lands by:\*\*`/]) assert.match(step, part);
  assert.match(flatText('skills/using-dforge/SKILL.md'), /\*\*Delete, overwrite for good, pay or send out only what is approved\.\*\*/);
  assert.match(flatText('skills/handoff/reconcile.md'), /An approved step that had begun counts as used \(\[deferred\.md\]\(deferred\.md\)\): never repeat it, and say so in the Log, never on its line\./);
});

test('runs to the end: planning asks how the branch lands, and the plan has the answer in words the cockpit reads (D6)', async () => {
  const { parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const template = read('skills/planning/plan-template.md');
  assert.match(template, /\*\*Closed:\*\* -\n\*\*Lands by:\*\* -\n/);
  assert.equal(parsePlan(template).landsBy, null, 'nothing is filled in before the owner answers');
  const decisions = template.split('## Decisions for the owner')[1].split('\n## ')[0];
  const options = [...decisions.matchAll(/^ {3}- `([^`]+)`: /gm)].map(match => match[1]);
  assert.deepEqual(options.map(option => parsePlan(`# a\n\n**Lands by:** ${option}\n`).landsBy), ['merge', 'pull request', 'keep']);
  assert.match(decisions, /How does the branch land after the report\?/);
  // One word more is no answer, and a date has to begin the approval.
  assert.match(decisions, /on `\*\*Lands by:\*\*` as that word alone/);
  assert.equal(parsePlan(`# a\n\n**Lands by:** ${options[0]} (recommended)\n`).landsBy, null);
  const approved = /`\*\*Approved:\*\*` begins with the date: `([^`]+)`/.exec(decisions)[1];
  assert.equal(parsePlan(`# a\n\n**Approved:** ${approved}\n`).approved, approved.slice(0, 10));
  assert.match(decisions, /merged into the default branch on this machine, then deleted with `git branch -d`, which refuses when anything is unmerged; nothing is pushed\. Not offered when a gate runs on CI/);
  assert.match(decisions, /recommended when a gate runs on CI/);
  const four = flatText('skills/planning/SKILL.md').split('## 4. One approval')[1].split('## 5.')[0];
  assert.match(four, /how the branch lands among them/);
  assert.match(four, /`\*\*Lands by:\*\*`/);
  // The words the owner picks Auto run under say that a branch lands.
  const auto = /- `Auto run`: (.*?) - `This session`/.exec(flatText('skills/planning/SKILL.md'))[1];
  assert.match(auto, /then the branch lands as the plan says/);
  assert.match(auto, /Its sessions never push or merge/);
  assert.match(auto, /defer what only the owner can settle/);
  // What the owner changes there meanwhile is on no list: the run commits it with a phase, or stops for it (B3.94).
  assert.match(auto, /Leave this checkout alone until it ends/);
  assert.match(flatText('skills/planning/background.md'), /after the report it lands the branch as the plan's `\*\*Lands by:\*\*` line says/);
});

test('runs to the end: a phase says what it needs, and a gate has a name of its own, in the forms the cockpit reads (D2, D8)', async () => {
  const { needsIn } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const template = read('skills/planning/plan-template.md');
  // A `Try it` phase says nothing: it needs all before it.
  assert.ok(template.split('\n').find(line => line.startsWith('Delivers: ')).includes(' · Needs: '));
  const forms = [...template.split('## Phases')[1].split('### Phase 1')[0].matchAll(/`(Needs: [^`]+)`/g)].map(match => match[1]);
  assert.deepEqual(forms.map(form => needsIn(form).phases), [[1, 3], []]);
  assert.match(flatText('skills/planning/SKILL.md'), /\*\*Phases\.\*\* In build order\. Each names the phases it needs,/);
  assert.match(template, /the report has a row for each by this name/);
  // Its own Gates read whole, and so does a project without CI.
  const { parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  assert.equal(parsePlan(template).gatesUnread, undefined);
  assert.deepEqual(parsePlan(`# a\n\n## Gates\n\n${/With no CI: `([^`]+)`/.exec(template)[1]}\n`).gates, []);
  assert.match(flatText('skills/verifying/report-template.md'), /one row for each gate of the plan, by its name there/);
  // The commit the gates ran on, not the last one: code committed after them would land untested.
  assert.match(flatText('skills/verifying/report-template.md'), /\*\*Head:\*\* <sha7 the gates' results hold for, never words; the report's own commit comes after it>/);
  assert.match(flatText('skills/verifying/SKILL.md'), /The report has a row for each, by its name there/);
});

test('runs to the end: a branch dforge makes has its From line, and only then does it land (D8, D11)', async () => {
  const { parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  for (const rel of ['skills/using-dforge/work-folder.md', 'skills/planning/worktree.md']) {
    assert.ok(flatText(rel).includes('`**From:** <branch> at <sha7>`'), rel);
  }
  assert.deepEqual(parsePlan('# a\n\n**From:** main at a817a59\n').from, { branch: 'main', commit: 'a817a59' });
  const folder = workFolder();
  assert.match(folder, /A build on a branch of the owner's gets no such line: nothing of it lands/);
  assert.match(folder, /`deferred\.md` \(what is left open, dforge:handoff's deferred\.md\)/);
  assert.match(flatText('skills/planning/parts.md'), /Then write its `\*\*From:\*\*` line anew/);
  const closing = flatText('skills/using-dforge/SKILL.md').split('## Closing a plan')[1];
  assert.match(closing, /One whose report is clean is closed without the line; with a `\*\*From:\*\*` line and a merge or a pull request in `\*\*Lands by:\*\*`, once it has its `\*\*Landed:\*\*` line/);
});

test('runs to the end: the landing session, from the prompt the cockpit sends to its last line (D8, D9, D12)', async () => {
  const { landingPrompt } = await import('../../plugins/dforge/hooks/cockpit/run.mjs');
  const { parsePlan } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  assert.match(landingPrompt('D:/x/docs/dforge/work/a/plan.md', 'merge', { rules: 'D:/p/skills/verifying/landing.md', isAfterRun: true }), /`D:\/p\/skills\/verifying\/landing\.md` \(dforge:verifying's landing\.md\)/);
  const landing = flatText('skills/verifying/landing.md');
  inOrder(landing, ['## 1. Where to stand', '## 2. Has the default branch moved', '`git fetch`', '`git merge-base --is-ancestor', '`Brought up to date: <commit>`', '## 3. Land it', '"Close it"', '`gh pr create', '`**Pull request:** <link>`', '## 4. The last line']);
  assert.match(landing, /Nobody is at the prompt: ask nothing/);
  const two = landing.split('## 2. ')[1].split('## 3. ')[0];
  assert.match(two, /`merge`: `<default>`, and `origin\/<default>` where there is a remote/);
  assert.match(two, /`pull request`: `origin\/<default>` alone/);
  assert.match(two, /`git merge --abort`/);
  assert.match(two, /run the plan's Gates again/);
  assert.match(two, /Land nothing in this turn/);
  assert.match(two, /fix nothing/i);
  const last = landing.split('## 4. The last line')[1];
  for (const line of ['`Landed: <commit>`', '`Pull request: <link>`', '`Brought up to date: <commit>`', '`Not landed: <why>`']) assert.ok(last.includes(line), line);
  for (const never of [/never push the default branch/i, /merge no pull request/, /force nothing/, /stash or commit nothing of the owner's/]) assert.match(landing, never);
  assert.equal(parsePlan('# a\n\n**Pull request:** https://github.com/a/b/pull/1\n').pullRequest, 'https://github.com/a/b/pull/1');
  // Read by its path alone, so what it sends to is a link; a merge that git refuses when main has moved, for a session once asked and merged in one call.
  assert.match(landing, /\[worktree\.md\]\(\.\.\/planning\/worktree\.md\)/);
  assert.match(landing, /\[SKILL\.md\]\(SKILL\.md\)/);
  const three = landing.split('## 3. Land it')[1].split('## 4. ')[0];
  assert.match(three, /`git merge --ff-only <branch>`, never one without `--ff-only`/);
  // Git holds the branch only against the local default one: the remote's is asked in the same call.
  assert.match(three, /`git merge-base --is-ancestor origin\/<default> <branch> && git merge --ff-only <branch>`/);
  assert.match(three, /When either says that `<branch>` lacks something, put back what you moved aside, go back to `<branch>` and to section 2/);
  assert.match(three, /a file in the way ends the landing as section 1 says/);
  assert.match(two, /a call of its own/);
  // Two plans on one branch, the kept one and the small one that takes its item: the first kept its buttons for a branch that had gone.
  assert.match(three, /\*\*Another plan on this branch\*\*, by its `\*\*Branch:\*\*` line, with no `\*\*Landed:\*\*` or `\*\*Closed:\*\*` line/);
  assert.match(three, /look for one first, beside this plan where it was built, since a worktree's report is not in the main checkout yet/);
  assert.match(three, /With a report/);
  // One that is approved and not built needs the branch, and is never told as landed.
  assert.match(three, /Approved and with no report it still needs the branch: land nothing, and end: `Not landed: "<title>" on this branch is not built`/);
  // A press is no landing after a run, and takes the same rule from the steps themselves.
  assert.match(flatText('skills/planning/worktree.md').split('## Close it')[1], /Another plan with a report that names this branch gets it too\./);
  assert.match(three, /the same `\*\*Landed:\*\*` or `\*\*Pull request:\*\*` line/);
  // The worktree goes on the owner's Remove; a branch in the main checkout by git's own refusing delete.
  assert.match(landing, /its folder and its branch stay for the owner's Remove/);
  assert.match(landing, /never `-D`/);
  // The run left the gates on CI to this push, and nobody else would read what they say (E3.138).
  assert.match(last, /`Pull request: <link>`, once the plan has that line; above it say that its checks run now, and that `\/steward`, typed in a session on its branch, watches them; with none open, that the owner opens it/);
});

test("a landing goes out with this plan alone, nothing secret and nothing of the owner's, and waits at no sign-in (E3.140, E3.157, E3.161, E3.169, F3.40, F3.48, F3.52, C3.95)", () => {
  const landing = flatText('skills/verifying/landing.md');
  const two = landing.split('## 2. ')[1].split('## 3. ')[0];
  const three = landing.split('## 3. Land it')[1].split('## 4. ')[0];
  // A window of Git's credential manager waits all night for somebody.
  assert.match(two, /`git fetch` first, with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` set, here and at the push/);
  assert.match(two, /On a conflict `git merge --abort`, and end: `Not landed: <default> has a conflict in <files>`\. Whoever solves it takes steps 2 and 3 after it\./);
  // The check of the report asks for a judge where its two commits differ: a merge of the default branch is no new code.
  assert.match(two, /its `\*\*Reviewed:\*\*` line as it was/);
  // An ordinary commit takes along all that is staged, the owner's half-done file too.
  assert.match(landing, /Commit by path, `git commit -- <files>`/);
  // Nothing that a push has published comes back: both looks are before it.
  inOrder(three, ['look through what the branch adds under `docs/dforge` for keys and tokens', '`Not landed: a key in <file>`', '`git log --oneline origin/<default>..<sha7>`', "name it in the request and in the last message", '`git push -u origin <branch>`', '`gh pr create']);
  // By the From line's commit: what landed on this machine after the branch was made does not go along.
  assert.match(three, /<sha7>`, by the plan's `\*\*From:\*\*` line/);
  assert.match(three, /a body of its asks, each with its row of the report, its design decisions with their reasons, a line each, and the gates left to CI, all files named from the repository's root/);
  // Where nobody could open one the line says so by its link, and the cockpit has the owner open it.
  assert.match(three, /Where `gh` cannot, the owner does: `<link>` is the one the push printed, else the branch\. Write `\*\*Pull request:\*\* <link>` under `\*\*Approved:\*\*` in the plan, and in the main checkout's copy of a worktree's/);
  assert.match(three, /Closed without a merge: take that line out, and give a worktree's copy its `\*\*Worktree:\*\*` line back; the plan is then where its report left it\./);
});

test('runs to the end: Verify names an item for every row left open, and lands nothing (D4, D8)', () => {
  const four = flatText('skills/verifying/SKILL.md').split('## 4. The report')[1];
  assert.match(four, /After an auto run every row that is not "done and checked" names its item, and the message lists the items: \[deferred\.md\]\(\.\.\/handoff\/deferred\.md\), "At Verify"/);
  assert.match(four, /An auto run asks nothing and lands nothing: the cockpit lands the branch after the report, by that line/);
  assert.match(four, /and with the one of `\*\*Lands by:\*\*` recommended/);
  const at = deferredText().split('## At Verify')[1].split('## Planning the items')[0];
  assert.match(at, /`item 2`/);
  assert.match(at, /write the missing ones/i);
  assert.match(at, /nothing is left to build/);
  assert.match(at, /the judge confirms/i);
  assert.match(at, /Low findings stay in the report/);
  assert.match(read('skills/verifying/report-template.md'), /\| 2 \| <item> \| not verified \| item <n>: /);
  assert.match(flatText('skills/handoff/auto-run.md'), /a `gap` row that names the choice and its item/);
  assert.match(flatText('skills/verifying/reviewer.md'), /`Owner choice` line is not a finding, nor is one left to an item of `deferred\.md`/);
});

test("an item that is the owner's check names the judge who confirmed it, in the form the cockpit reads (E3.48)", async () => {
  const { parseItems } = await import('../../plugins/dforge/hooks/cockpit/deferred.mjs');
  const at = deferredText().split('## At Verify')[1].split('## Planning the items')[0];
  const [, line] = /That judge's seat goes on the item, `(- Judged: [^`]+)`: without that line `your check` keeps the branch too/.exec(at);
  assert.equal(parseItems(`## 1. a\n\n- Kind: your check\n${line}\n`)[0].judged, 'dforge:judge-opus');
  // A review that found nothing had none, and then every run with such an item would be kept.
  assert.match(at, /A review without findings had no judge: start one for the items/);
});

test('runs to the end: the items picked become a plan, on their kept branch where they have one (D14)', async () => {
  const { takesOf } = await import('../../plugins/dforge/hooks/cockpit/deferred.mjs');
  const text = deferredText().split('## Planning the items')[1];
  const line = /`\*\*Takes:\*\* ([^`]+)`/.exec(text)[1];
  assert.deepEqual(takesOf(line), { takes: [{ piece: '2026-05-02-0930-export', items: [1, 3] }, { piece: '2026-05-04-1015-import', items: [2] }], unread: [] });
  assert.match(text, /Write nothing into the other plans' files/);
  assert.match(text, /with its `\*\*Branch:\*\*` and `\*\*From:\*\*` lines/);
  assert.match(text, /how the whole branch lands, both plans in it/);
  assert.match(text, /Both plans get the `\*\*Landed:\*\*` line/);
  // Both items left the list when their plan was accepted with one of them a gap (E3.184).
  assert.match(text, /what it leaves undone is an item of its own, with the owner there too: write that under the plan's `## Acceptance`/i);
  assert.match(flatText('skills/planning/SKILL.md').split('## 2.')[0], /Deferred items take \[deferred\.md\]\(\.\.\/handoff\/deferred\.md\), "Planning the items"/);
});

test('runs to the end: Codex defers and lands nothing', () => {
  const codex = flatText('skills/handoff/codex-run.md');
  assert.match(codex, /It defers as \[deferred\.md\]\(deferred\.md\) says/);
  assert.match(codex, /Nothing lands by itself in Codex/);
  assert.match(deferredText(), /In Codex nothing counts for you: write the use in the plan's Log before the step starts/);
});

test("runs to the end: every skill file the hooks' words name is there", () => {
  const named = new Set();
  for (const file of files(path.join(PLUGIN, 'hooks')).filter(one => /\.(mjs|tsx)$/.test(one) && !/\.test\.|fixture/.test(one))) {
    for (const [, skill, name] of fs.readFileSync(file, 'utf8').matchAll(/dforge:([a-z-]+)\\?'s ([a-z-]+\.md)/g)) named.add(`skills/${skill}/${name}`);
  }
  assert.ok(named.has('skills/handoff/deferred.md') && named.has('skills/verifying/landing.md'), [...named].join(', '));
  for (const rel of named) assert.ok(fs.existsSync(path.join(PLUGIN, rel)), rel);
});

test('the README and the command tell of the Deferred list and of the landing after a run (plan 2026-12-22-0422-runs-to-the-end)', () => {
  const readme = flatText('README.md');
  for (const part of ['### What a run leaves to you', "### After a run's report", '`/dforge:cockpit deferred`', '`Plan them`', '`## Approvals`', '`**Lands by:**`', '`~/.darkraise/dforge/landings`']) assert.ok(readme.includes(part), part);
  // Only Codex's part still says it whole: elsewhere the cockpit lands the branch after the report.
  assert.deepEqual([...readme.matchAll(/never pushes(?:,| or) merges/g)].length, 1);
  assert.match(readme, /A run never pushes, merges or releases, and in Codex nothing lands its branch afterwards either/);
  assert.match(read('commands/cockpit.md'), /description: .*list what runs left to you/);
});

test('the README says where the cockpit keeps what it keeps, by the names the code has, and what of it may go (plan 2026-12-22-2340-where-data-lives)', async () => {
  const { SETTINGS_FILE, cockpitFile, copyFile, runsFile } = await import('../../plugins/dforge/hooks/cockpit/kept.mjs');
  const { CLAIMS_FOLDER } = await import('../../plugins/dforge/hooks/cockpit/claims.mjs');
  const { LANDINGS_FOLDER } = await import('../../plugins/dforge/hooks/cockpit/landing.mjs');
  const readme = flatText('README.md');
  const part = readme.split('### What it keeps, and where')[1].split('### Resume')[0];
  const runs = runsFile('', '<checkout>').slice(1);
  for (const name of [`~/${SETTINGS_FILE}`, `~/${LANDINGS_FOLDER}`, `~/${CLAIMS_FOLDER}`, runs, cockpitFile('').slice(1)]) assert.ok(part.includes(`| \`${name}\` |`), name);
  assert.ok(part.includes(`\`${copyFile(runs).split('/').at(-1)}\``));
  assert.match(part, /You can delete `\.dforge\/` while no run is on, stopped or set aside there/);
  // What stood here cost the owner the runs that had stopped.
  assert.doesNotMatch(readme, /`\.dforge\/` folder is left alone and ignored; delete it when you like|plugin's own storage/);
  assert.match(readme.split('### Auto run in Codex')[1], /does not start beside one of Claude Code in the same checkout/);
});

// ---- What lands is what was checked (plan 2026-12-22-2350-what-lands): the report, filled in at the end of long work ----

const template = () => read('skills/verifying/report-template.md');

test("the report's template is short: 5,000 bytes", () => {
  const size = Buffer.byteLength(template());
  assert.ok(size <= 5000, `${size} bytes`);
});

// The template filled in as its hints say, one ask, one gate and one screen; `over` changes a line of it.
function filledReport(over = text => text) {
  const example = /`(\*\*Reviewed:\*\* 1a2b3c4 by [^`]+)`/.exec(template())[1];
  const text = template().split('\n').filter(line => !/^<.*>$/.test(line) && !/^\| [23] \|/.test(line)).join('\n')
    .replace(/\*\*Head:\*\* <[^>]*>/, '**Head:** 1a2b3c4')
    .replace(/\*\*Reviewed:\*\* <.*/, example)
    .replace(/\*\*(Confirmed and not fixed|Not confirmed by the review):\*\* <.*/g, '**$1:** none')
    .replace(/(\| <name> \| `<command>` \|)[^|]+\|/, '$1 pass (212 tests, 0 fail) |')
    .replace(/(\| A2, UX-1 to UX-3 \|[^|]+\|[^|]+\|)[^|]+\|/, '$1 yes |');
  return over(text);
}
const PLAN_FOR_IT = '# T\n\n**Asked:** 1. a\n**Approved:** 2026-05-02\n**Branch:** dforge/x\n**From:** main at abc1234\n**Lands by:** merge\n\n## Phases\n\n### Phase 1: a (done)\n\n## Acceptance\n\n- A2 UI (asked 1): the list\n\n## Gates\n\n- <name>: `npm test`\n';

test('a report filled in as the template says lets its branch land, and its session is told nothing (D2, D4, D12)', async () => {
  const { parsePlan, parseReport } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const { outcomeOf } = await import('../../plugins/dforge/hooks/cockpit/landing.mjs');
  const { problemsOf } = await import('../../plugins/dforge/hooks/cockpit/check.mjs');
  const plan = parsePlan(PLAN_FOR_IT);
  const read = text => ({ end: outcomeOf(plan, parseReport(text), []), told: problemsOf('verify', text, { plan, items: [] }).map(one => one.words) });
  assert.deepEqual(read(filledReport()), { end: { kind: 'land', by: 'merge', isOnCi: false, why: null }, told: [] });
  // Left as it is, nothing of it counts as said.
  assert.equal(read(template()).end.kind, 'kept');
  const [, nobody] = /`(\*\*Reviewed:\*\* nobody, <why>)`/.exec(template());
  assert.equal(read(filledReport(text => text.replace(/\*\*Reviewed:\*\* .*/, nobody))).end.why, 'no review on record');
});

test('each result the template offers for a gate is read as it is meant, and none is told to be taken back (E3.107, E3.116, E3.117, E3.119, E3.137)', async () => {
  const { parsePlan, parseReport } = await import('../../plugins/dforge/hooks/cockpit/model.mjs');
  const { outcomeOf } = await import('../../plugins/dforge/hooks/cockpit/landing.mjs');
  const { problemsOf } = await import('../../plugins/dforge/hooks/cockpit/check.mjs');
  const plan = parsePlan(PLAN_FOR_IT);
  const [, cell] = /\| <name> \| `<command>` \| ([^|]+) \|/.exec(template());
  const fill = form => form.replace('<test>', 'exports a big file').replace('<why>', 'no docker here').replace('<id>', '51019646113').replace('<sha7>', '1a2b3c4');
  const ends = cell.split(' / ').map(form => {
    const text = filledReport(report => report.replace('pass (212 tests, 0 fail)', fill(form)));
    assert.deepEqual(problemsOf('verify', text, { plan, items: [] }), [], form);
    return [form.split(/[ :,(]/)[0], outcomeOf(plan, parseReport(text), []).kind];
  });
  // What the plan runs here may not be left to CI.
  assert.deepEqual(ends, [['pass', 'land'], ['pass', 'kept'], ['pass', 'land'], ['fail', 'kept'], ['not', 'kept'], ['on', 'open'], ['pass', 'land']]);
});

test('the template asks for what was lost: each line that a hole of the study named', () => {
  const text = flatText('skills/verifying/report-template.md');
  const gates = text.split('## Gates')[1].split('## UI')[0];
  const ui = text.split('## UI')[1].split('## Review')[0];
  const review = text.split('## Review')[1].split('## Not in scope')[0];
  const noticed = text.split('## Not in scope, noticed')[1].split('## For the project')[0];
  for (const [id, part, words] of [
    ['E3.102', gates, /A gate passes by its own exit code, never by a pipe's/],
    ['E3.105', gates, /`git status` first: what the work needs is committed before a gate runs/],
    ['E3.107', gates, /a run of no tests has failed/],
    ['E3.116', gates, /one that was cut off is `not run`/],
    ['E3.126', gates, /the file in `evidence\/` with the output of a gate that did not simply pass/],
    ['E3.134', gates, /\| Time of budget \|[^#]*\| <time> of <budget> \|/],
    ['E3.137', gates, /on CI, until its run is read/],
    ['G3.119', ui, /\| A2, UX-1 to UX-3 \|/],
    ['G3.126', ui, /<flow, state, size, theme, data>/],
    ['G3.124, E3.113', ui, /<path, taken since the last change to what it shows>/],
    ['G3.123', ui, /tests only: <why>[^#]*`tests only` stands in the item's evidence too/],
    ['G3.120', ui, /After a `no` its asked item is a gap until the screen is fixed, or not verified when only the owner's yes is missing/],
    ['E3.55', ui, /the last column has the word of the agent that compared the screenshots with the mockups/],
    ['G3.130, C3.84', ui, /one that no test holds either, or that they leave for later, is an item `your check` in the plan's `deferred\.md` too/],
    ['E3.68, E3.110', text, /An ask that a reviewer could not confirm needs evidence that answers it, or it is `not verified`/],
    ['E3.04', review, /A fix made after the review goes to the judge, and the line then names that fix's commit/],
    ['E3.72', review, /; <n> confirmed, <m> refuted/],
    ['E3.112', review, /any fix that changed a test or a gate/],
    ['E3.202', review, /what the reviewers did not check/],
    ['D3.15', noticed, /the Log's `Noticed:` lines/],
    ['C3.92', noticed, /what of the note's Gotchas the next plan here will meet/],
    ['C3.82', noticed, /One that somebody should mend is an item `later` of `deferred\.md`, unless `## Next` has it/],
    ['A3.80', text, /## For the project's rules <what the owner ruled here that every later plan has to keep, as it would stand in `CLAUDE\.md`; mostly there is none, and then no such section>/],
    ['F3.07', text, /\*\*Approved steps:\*\* <only for a plan with Approvals: each line, how often it ran and on what, by the Log, or "not run">/],
    ['G3.143', text, /\*\*Took:\*\* <hours[^>]*> · <n> sessions · </],
  ]) assert.match(part, words, id);
  // Two driven Verifies copied a landing from the example into their next steps.
  assert.doesNotMatch(template().split('\n## Next\n')[1], /git push|git merge/);
  assert.match(text, /How the branch lands is no step/);
});

test('the README tells the owner what a run is refused, what lands by itself and how a landing is ended, as the cockpit does it', async () => {
  const { sendWhy } = await import('../../plugins/dforge/hooks/cockpit/landing.mjs');
  const readme = flatText('README.md');
  const part = (from, to) => readme.split(from)[1].split(to)[0];
  const run = part('### Auto run ', '### What a run leaves to you');
  const [, refused] = /In a run the cockpit refuses ([^.]*?), in whatever permission mode, unless you approved the command in the plan's \[Approvals\]\(#what-a-run-leaves-to-you\); a `--dry-run` goes/.exec(run);
  const commands = [...refused.matchAll(/`([^`]+)`/g)].map(match => match[1]);
  assert.equal(commands.length, 5);
  for (const one of commands) assert.deepEqual([sendWhy(one) !== null, sendWhy(`${one} --dry-run`)], [true, null], one);
  // The owner's own word in a run's session is refused like the run's: it says what to do first.
  assert.match(run, /To have the run's own session push something for you, stop the run first/);
  assert.doesNotMatch(readme, /only its rules stop a push\./);
  const steps = part('### What a run leaves to you', "### After a run's report");
  assert.match(steps, /The same command in another spelling is the same step/);
  assert.match(steps, /`count: 1`: a call with another amount is another step/);
  const landing = part("### After a run's report", '### Auto run in Codex');
  for (const words of [
    'Every ask is done, every phase is built and every gate has passed',
    'Somebody other than its builder has read the change',
    'no code was committed after that review',
    'your asks and answers stand as you gave them',
    'no other plan you approved is still to be built on it',
    'Its commits hold no change of yours',
    '`Continue <plan>: <why>`',
    'with `/cockpit stop`, with Escape or with a no at its permission prompt',
    '`/dforge:cockpit stop` and `/clear` end one that waits, but typed in its own terminal while its turn runs they are heard only once that turn is over',
    '`/dforge:cockpit run <plan>` starts that plan',
    "take the plan's `**Pull request:**` line out and give a worktree's copy its `**Worktree:**` line back",
  ]) assert.ok(landing.includes(words), words);
  assert.match(readme, /When a session writes a `plan\.md`, a `design\.md`, a `verify\.md` or a `deferred\.md`, with a tool or from the shell, it is told once which lines the cockpit does not read/);
});
