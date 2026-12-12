import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, relative, resolve, sep } from 'node:path';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
test('Claude offers five maintained plugins', () => {
  assert.deepEqual(json('.claude-plugin/marketplace.json').plugins.map(p => p.name).sort(),
    ['dagents', 'darkraise-ui', 'darkraise-win32ui', 'dflow', 'dforge']);
});
test('Codex root discovery offers only supported plugins', () => {
  assert.ok(existsSync(resolve(root, '.agents/plugins/marketplace.json')), 'dedicated Codex catalog is required');
  assert.deepEqual(json('.agents/plugins/marketplace.json').plugins.map(p => p.name).sort(),
    ['dagents', 'darkraise-ui', 'darkraise-win32ui', 'dforge']);
});
test('Codex explicitly suppresses inherited Claude hooks', () => {
  for (const path of ['plugins/dforge/.codex-plugin/plugin.json', 'plugins/dagents/.codex-plugin/plugin.json']) {
    assert.ok(existsSync(resolve(root, path)), `${path} is required`);
    assert.deepEqual(json(path).hooks, {});
  }
});

test('repository validator rejects broken distribution contracts', async t => {
  assert.ok(existsSync(resolve(root, 'scripts/validate-repository.mjs')), 'repository validator is required');
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  assert.deepEqual(validateRepository(root), []);
  for (const [name, change, expected, target = '.claude-plugin/marketplace.json'] of [
    ['missing source', c => { c.plugins[0].source = './plugins/missing'; }, /source/],
    ['duplicate name', c => { c.plugins.push(c.plugins[0]); }, /duplicate/],
    ['name mismatch', c => { c.plugins[0].name = 'wrong'; }, /name|membership/],
    ['client version mismatch', c => { c.version = '0.9.0'; }, /version mismatch/, 'plugins/dforge/.codex-plugin/plugin.json'],
    ['implicit Claude hooks', c => { delete c.hooks; }, /empty Codex hooks/, 'plugins/dforge/.codex-plugin/plugin.json'],
    ['missing bundled reference', (c, dir) => { rmSync(resolve(dir, 'plugins/dforge/reference/native-codex.md')); }, /missing bundled reference/],
    ['legacy name reference', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/reference/stray.md'), 'superpowers:brainstorming\n'); }, /legacy plugin-name reference/],
    ['pre-2.0 plugin prefix', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/reference/stray.md'), 'see dr-superpowers:brainstorming\n'); }, /legacy plugin-name reference/],
    ['unresolved dforge reference', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/reference/stray.md'), 'see dforge:no-such-skill\n'); }, /unresolved dforge reference no-such-skill/],
    ['retired superpowers name', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'mkdir -p .superpowers/sdd\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired superpowers name/],
    ['retired name in the Claude catalog entry', c => { c.plugins.find(p => p.name === 'dforge').keywords.push('superpowers'); }, /\.claude-plugin\/marketplace\.json: dforge entry: retired superpowers name/],
    ['retired name in the Codex catalog entry', c => { c.plugins.find(p => p.name === 'dforge').description = 'a superpowers fork'; }, /\.agents\/plugins\/marketplace\.json: dforge entry: retired superpowers name/, '.agents/plugins/marketplace.json'],
    ['retired name in any case', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/reference/stray.md'), 'a Superpowers worktree\n'); }, /plugins\/dforge\/reference\/stray\.md:1: retired superpowers name/],
    ['retired dr-forge name', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'mkdir -p .forge/sdd\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dr-forge variable', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'echo "$DR_FORGE_BUDGET"\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dr-forge docs root', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'cat docs/forge/plans/p.md\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dr-forge home', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'ls ~/.dr-forge\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dr-forge home in UTF-16LE text', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('ls ~/.dr-forge\n', 'utf16le')])); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dr-forge home in UTF-16BE text', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('ls ~/.dr-forge\n', 'utf16le').swap16()])); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired forge_ code name', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'forge_dir .\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired FORGE variable', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'echo "$FORGE_HOME"\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired _forge code name', (c, dir) => { writeFileSync(resolve(dir, 'plugins/dforge/scripts/stray.sh'), 'my_forge_dir=.\n'); }, /plugins\/dforge\/scripts\/stray\.sh:1: retired dr-forge name/],
    ['retired dcc- plugin name', (c, dir) => { writeFileSync(resolve(dir, 'plugins/darkraise-ui/stray.md'), 'install dcc-darkraise-ui\n'); }, /plugins\/darkraise-ui\/stray\.md:1: retired dcc- plugin name/],
  ]) {
    await t.test(name, () => {
      const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
      try {
        for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
          cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
        }
        const path = resolve(dir, target);
        const catalog = JSON.parse(readFileSync(path));
        change(catalog, dir);
        writeFileSync(path, JSON.stringify(catalog));
        assert.match(validateRepository(dir).join('\n'), expected);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  }
});

for (const plugin of ['dforge', 'dagents']) {
  test(`${plugin} ships /${plugin}:cockpit as a command file that names the unloaded mod`, () => {
    const text = readFileSync(resolve(root, `plugins/${plugin}/commands/cockpit.md`), 'utf8');
    const head = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
    assert.ok(head, 'frontmatter is required');
    assert.match(head[1], /^description: \S/m);
    assert.match(head[1], /^argument-hint: \[settings \| notify test \| notify mention <id>\]$/m);
    assert.match(head[1], /^disable-model-invocation: true$/m);
    assert.match(head[2], new RegExp(`The ${plugin} cockpit mod answers this command itself`));
    assert.match(head[2], /did not load/);
  });
}

// A mod cannot register a name with a colon, so a command it registered would
// be unnamespaced: every command ships as a file and the mod answers it.
test('no plugin mod registers a command of its own', () => {
  const offenders = readdirSync(resolve(root, 'plugins')).flatMap(plugin => {
    const hooks = resolve(root, 'plugins', plugin, 'hooks');
    if (!existsSync(hooks)) return [];
    return readdirSync(hooks, { recursive: true })
      .filter(file => /\.(?:ts|tsx|mjs)$/.test(file) && !/\.test\./.test(file))
      .filter(file => readFileSync(join(hooks, file), 'utf8').includes('command.register('))
      .map(file => `plugins/${plugin}/hooks/${file}`);
  });
  assert.deepEqual(offenders, []);
});

test('bundled-link check ignores links inside fenced code blocks', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    const file = resolve(dir, 'plugins/dforge/skills/selecting-approaches/fenced.md');
    writeFileSync(file, '````markdown\n```\n[inner](missing-inner.md)\n```\n[example](missing-example.md)\n````\n');
    assert.deepEqual(validateRepository(dir), []);
    writeFileSync(file, '````\n[example](missing-example.md)\n````\n[live](missing-live.md)\n');
    assert.deepEqual(validateRepository(dir), [`plugins${sep}dforge${sep}skills${sep}selecting-approaches${sep}fenced.md: missing bundled reference missing-live.md`]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the retired superpowers name is allowed only in the allowlisted files', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    for (const path of ['plugins/dforge/tests/stray.test.sh', 'plugins/dforge/LICENSES/stray-LICENSE', 'plugins/dforge/scripts/lib/dforge-home-migrate.mjs', 'plugins/darkraise-ui/stray.md']) {
      writeFileSync(resolve(dir, path), 'superpowers\n');
    }
    const retired = () => validateRepository(dir).filter(error => error.includes('retired superpowers name'));
    assert.deepEqual(retired(), []);
    writeFileSync(resolve(dir, 'plugins/dforge/scripts/lib/dforge-home-migrate.sh'), 'superpowers\n');
    assert.deepEqual(retired(), ['plugins/dforge/scripts/lib/dforge-home-migrate.sh:1: retired superpowers name']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the retired dr-forge names are allowed only in the allowlisted files', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    for (const path of ['plugins/dforge/tests/stray.test.sh', 'plugins/dforge/scripts/lib/roots.sh', 'plugins/dforge/LICENSES/stray-LICENSE']) {
      writeFileSync(resolve(dir, path), 'mkdir -p .forge\n');
    }
    // A dated plan name cites history, and other words merely contain the letters.
    writeFileSync(resolve(dir, 'plugins/dforge/reference/dated.md'), 'see docs/dforge/plans/2026-10-12-dr-forge-settings.md; git forges forget\n');
    const retired = () => validateRepository(dir).filter(error => error.includes('retired dr-forge name'));
    assert.deepEqual(retired(), []);
    writeFileSync(resolve(dir, 'plugins/dforge/reference/stray.md'), 'run dr-forge:brainstorming\n');
    assert.deepEqual(retired(), ['plugins/dforge/reference/stray.md:1: retired dr-forge name']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the retired dcc- name is allowed only in the migration notes', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    mkdirSync(resolve(dir, 'docs'), { recursive: true });
    writeFileSync(resolve(dir, 'docs/migration.md'), 'install dcc-darkraise-ui\n');
    const retired = () => validateRepository(dir).filter(error => error.includes('retired dcc- plugin name'));
    assert.deepEqual(retired(), []);
    writeFileSync(resolve(dir, 'docs/stray.md'), 'install dcc-darkraise-ui\n');
    assert.deepEqual(retired(), ['docs/stray.md:1: retired dcc- plugin name']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the name sweeps skip binary files', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    const bytes = Buffer.from('superpowers dr-forge\u0000 dcc-darkraise-ui\n', 'utf8');
    writeFileSync(resolve(dir, 'plugins/dforge/reference/image.bin'), bytes);
    writeFileSync(resolve(dir, 'plugins/darkraise-ui/image.bin'), bytes);
    assert.deepEqual(validateRepository(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('reference check skips template placeholders and resolves agents', async () => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dr-catalog-'));
  try {
    for (const path of ['.claude-plugin', '.agents/plugins', ...json('.claude-plugin/marketplace.json').plugins.map(p => p.source)]) {
      cpSync(resolve(root, path), resolve(dir, path), { recursive: true });
    }
    writeFileSync(resolve(dir, 'plugins/dforge/reference/placeholder.md'),
      'subagent_type: dforge:impl-<model>-<effort>\nagent dforge:judge-fable\nskill dforge:writing-plans\n');
    assert.deepEqual(validateRepository(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('the settings schema is valid, and broken schemas are caught', async () => {
  const { validateSchema } = await import('../scripts/validate-repository.mjs');
  assert.deepEqual(await validateSchema(root), []);
  // Each case gets its own directory: Node caches a module by its URL, so a
  // rewritten file at one path would be imported once.
  const broken = async text => {
    const dir = mkdtempSync(resolve(tmpdir(), 'dr-schema-'));
    try {
      mkdirSync(resolve(dir, 'plugins/dforge/config'), { recursive: true });
      writeFileSync(resolve(dir, 'plugins/dforge/config/schema.mjs'), text);
      return (await validateSchema(dir)).join('\n');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const real = readFileSync(resolve(root, 'plugins/dforge/config/schema.mjs'), 'utf8');
  assert.match(await broken(real.replace("default: 'auto'", "default: 'tiles'")), /schema layout: default does not fit its type/);
  assert.match(await broken("export default { darkmem: { type: 'string', default: '', group: 'Cockpit', title: 't', description: 'd', target: 'dforge' } }\n"), /schema darkmem: the key is reserved/);
  assert.match(await broken('export default [];\n'), /must default-export an object/);
  assert.match(await broken("export default { n: { type: 'number', default: Infinity, group: 'Cockpit', title: 't', description: 'd', target: 'dforge' } }\n"), /schema n: default does not fit its type/);
  const entry = extra => `export default { n: { type: 'number', default: 0, min: 0, max: 10, group: 'Cockpit', label: 'N', title: 't', description: 'd', target: 'dforge', ${extra} } }\n`;
  assert.match(await broken(real.replace("label: 'Layout'", "label: 'A label that is far too long'")), /schema layout: label is required, at most 16 characters/);
  assert.match(await broken(real.replace("group: 'Finish'", "group: 'Elsewhere'")), /group must be one of Cockpit, Minimized, Context, Workflow, Process, Finish, Notifications/);
  assert.match(await broken(entry("unit: 'parsecs'")), /schema n: unit must be one of k, %, s, min, on a number/);
  assert.match(await broken(entry("zero: 'nil'")), /schema n: zero must be one of auto, off, any, hidden, unset, on a number/);
  assert.match(await broken(entry('floor: 5').replace('default: 0', 'default: 3')), /schema n: default does not fit its type/);
  assert.match(await broken(entry('step: 1').replace('default: 0', 'default: 2.5')), /schema n: default does not fit its type/);
  assert.match(await broken(entry("enforcedBy: 'luck'")), /schema n: enforcedBy must be script or skill/);
  assert.match(await broken(entry('floor: 50')), /schema n: floor must lie between 1 and max, on a number whose min is 0/);
  assert.match(await broken(entry('floor: 5').replace('min: 0', 'min: 1').replace('default: 0', 'default: 5')), /schema n: floor must lie between 1 and max, on a number whose min is 0/);
  const flag = extra => `export default { b: { type: 'boolean', default: false, group: 'Cockpit', label: 'B', title: 't', description: 'd', target: 'dforge', ${extra} } }\n`;
  assert.equal(await broken(flag('')), '');
  assert.match(await broken(flag("unit: 'k'")), /schema b: unit must be one of k, %, s, min, on a number/);
  assert.match(await broken(flag("zero: 'off'")), /schema b: zero must be one of auto, off, any, hidden, unset, on a number/);
  assert.equal(await broken(entry('floor: 5')), '');
});

test('the cockpit\'s module mirrors of dforge JSON files match them', async () => {
  const sources = ['plugins/dforge/config/services.json', 'plugins/dforge/tests/fixtures/service-commands.json', 'plugins/dforge/tests/fixtures/fast-mode/cases.json'];
  const regenerate = `node -e "const fs = require('node:fs'); for (const file of process.argv.slice(1)) fs.writeFileSync(file.slice(0, -5) + '.mjs', '// Generated from ' + file.split('/').pop() + ': edit that file, then run the command in tests/repository-layout.test.mjs.\\nexport default ' + JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')), null, 2) + '\\n')" ${sources.join(' ')}`;
  for (const rel of sources) {
    const mirror = rel.slice(0, -'.json'.length) + '.mjs';
    assert.ok(existsSync(resolve(root, mirror)), `${mirror} is missing; from the repository root run: ${regenerate}`);
    const { default: value } = await import(pathToFileURL(resolve(root, mirror)).href);
    assert.deepEqual(value, json(rel), `${mirror} differs from ${rel}; from the repository root run: ${regenerate}`);
  }
});

test('a namespaced plugin resolves references within its own tree', async t => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'ns-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true, filter: src => !/(^|[\\/])(\.git|node_modules|\.dforge|\.worktrees)([\\/]|$)/.test(relative(root, src)) });
  writeFileSync(resolve(dir, 'plugins/dagents/reference/stray.md'), 'see dagents:no-such-skill and dagents:brainstorming\n');
  const names = ['darkraise-ui', 'darkraise-win32ui', 'dflow', 'dforge', 'dagents'];
  const errors = validateRepository(dir, { names });
  assert.ok(errors.includes('plugins/dagents/reference/stray.md:1: unresolved dagents reference no-such-skill'), errors.join('\n'));
  assert.ok(!errors.some(e => e.includes('dagents reference brainstorming')), errors.join('\n'));
});

test('the .dagents scratch directory is not swept', async t => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'sweep-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true, filter: src => !/(^|[\\/])(\.git|node_modules|\.dforge|\.worktrees)([\\/]|$)/.test(relative(root, src)) });
  mkdirSync(resolve(dir, '.dagents'), { recursive: true });
  writeFileSync(resolve(dir, '.dagents/x.md'), 'dcc-darkraise\n');
  assert.ok(!validateRepository(dir).some(e => e.startsWith('.dagents/')));
});

test('each plugin schema names its own plugin as a target', async t => {
  const { validateSchema } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(resolve(dir, 'plugins/probe/config'), { recursive: true });
  const entry = target => `export default { flag: { type: 'boolean', group: 'Workflow', title: 'Flag', description: 'A flag.', target: '${target}', label: 'Flag', default: false } };\n`;
  writeFileSync(resolve(dir, 'plugins/probe/config/schema.mjs'), entry('probe'));
  assert.deepEqual(await validateSchema(dir, 'probe'), []);
  writeFileSync(resolve(dir, 'plugins/probe/config/schema.mjs'), entry('dforge'));
  assert.deepEqual(await validateSchema(dir, 'probe'), ['schema flag: target must be probe or claude']);
  assert.deepEqual(await validateSchema(root), []);
});

test('dagents spells dforge only where it must, and names only its 1.x version', async t => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'dagents-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true, filter: src => !/(^|[\\/])(\.git|node_modules|\.dforge|\.worktrees)([\\/]|$)/.test(relative(root, src)) });
  assert.deepEqual(validateRepository(dir), []);
  writeFileSync(resolve(dir, 'plugins/dagents/reference/stray.md'), 'see docs/dforge/plans\nsince dagents 3.0\nsince dforge 3.0\n');
  const errors = validateRepository(dir);
  assert.ok(errors.includes('plugins/dagents/reference/stray.md:1: dforge name in dagents'), errors.join('\n'));
  assert.ok(errors.includes('plugins/dagents/reference/stray.md:2: dagents version other than 1.x'), errors.join('\n'));
  assert.ok(!errors.some(e => e.startsWith('plugins/dagents/reference/stray.md:3')), errors.join('\n'));
});

test('the three workflow-guard copies are byte-identical', async t => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const copies = ['dforge', 'dagents', 'dflow'].map(p => readFileSync(resolve(root, `plugins/${p}/scripts/workflow-guard.mjs`), 'utf8'));
  assert.ok(copies.every(c => c === copies[0]));
  const dir = mkdtempSync(resolve(tmpdir(), 'guard-copy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true, filter: src => !/(^|[\\/])(\.git|node_modules|\.dforge|\.worktrees)([\\/]|$)/.test(relative(root, src)) });
  writeFileSync(resolve(dir, 'plugins/dflow/scripts/workflow-guard.mjs'), copies[0] + '\n// drift\n');
  assert.ok(validateRepository(dir).includes('plugins/dflow/scripts/workflow-guard.mjs: differs from plugins/dforge/scripts/workflow-guard.mjs'));
});

test('usage report identity', async t => {
  const { validateRepository } = await import('../scripts/validate-repository.mjs');
  const dir = mkdtempSync(resolve(tmpdir(), 'usage-identity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true, filter: src => !/(^|[\\/])(\.git|node_modules|\.dforge|\.worktrees)([\\/]|$)/.test(relative(root, src)) });
  const identity = e => /usage-report|api-prices|usage-marker/.test(e);
  assert.deepEqual(validateRepository(dir).filter(identity), []);
  const cases = [
    ['scripts/lib/usage-report.mjs', ''],
    ['reference/api-prices.json', ''],
    ['scripts/usage-report', ' beyond the plugin name'],
    ['scripts/lib/usage-marker.sh', ' beyond the plugin name'],
  ];
  for (const [rel, suffix] of cases) {
    const file = resolve(dir, 'plugins/dagents', rel);
    const original = readFileSync(file);
    // The first byte that is no part of a plugin name: a newline.
    const at = original.indexOf(0x0a);
    const changed = Buffer.from(original);
    changed[at] = 0x20;
    writeFileSync(file, changed);
    const errors = validateRepository(dir).filter(identity);
    writeFileSync(file, original);
    assert.deepEqual(errors, [`plugins/dagents/${rel}: differs from plugins/dforge/${rel}${suffix}`]);
  }
});

// A18 (2026-11-20 parallel-session handoff spec): handoffs are keyed files, and
// only the migrate scripts, which rename an older checkout's latest.md, name it.
test('no reader names latest.md', () => {
  const allowed = new Set(['plugins/dforge/scripts/dforge-migrate', 'plugins/dagents/scripts/dagents-migrate']);
  const walk = rel => {
    const full = resolve(root, rel);
    if (!existsSync(full)) return [];
    if (!statSync(full).isDirectory()) return [rel];
    return readdirSync(full).filter(name => name !== 'node_modules').flatMap(name => walk(`${rel}/${name}`));
  };
  const named = ['dforge', 'dagents']
    .flatMap(plugin => ['scripts', 'hooks', 'skills', 'reference', 'types', 'README.md'].flatMap(part => walk(`plugins/${plugin}/${part}`)))
    .filter(rel => !allowed.has(rel))
    .filter(rel => /latest\.md|latest_file|latestFile/.test(readFileSync(resolve(root, rel), 'latin1')));
  assert.deepEqual(named, []);
});
test('session id readers go through the helper', () => {
  const scripts = resolve(root, 'plugins/dforge/scripts');
  const readers = [];
  const walk = dir => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      const code = readFileSync(path, 'utf8').split('\n')
        .filter(line => !/^\s*(#|\/\/)/.test(line) && line.includes('CLAUDE_CODE_SESSION_ID'));
      if (code.length) readers.push(relative(scripts, path).split(sep).join('/'));
    }
  };
  walk(scripts);
  assert.deepEqual(readers.sort(),
    ['lib/codex-rpc.mjs', 'lib/core/auto-run.mjs', 'lib/core/session.mjs', 'lib/core/usage-marker.mjs', 'lib/session-live.sh',
      'lib/usage-marker.sh', 'workspace'].sort());
});
test('A21 only Codex files name Codex tools', () => {
  const plugin = resolve(root, 'plugins/dforge');
  const exempt = new Set(['reference/native-codex.md', 'reference/codex-startup.md', 'reference/codex-auto-run.md',
    'reference/codex-cockpit.md', 'skills/using-dforge/references/codex-tools.md']);
  const pattern = /spawn_agent|codex-auto|codex-session|codex-config/;
  const files = [];
  const walk = rel => {
    for (const name of readdirSync(resolve(plugin, rel)).sort()) {
      const child = `${rel}/${name}`;
      if (statSync(resolve(plugin, child)).isDirectory()) walk(child);
      else if (name.endsWith('.md')) files.push(child);
    }
  };
  walk('skills');
  walk('reference');
  const outsideHostScripts = text => {
    let inside = false;
    return text.split('\n').filter(line => {
      if (/^## /.test(line)) inside = /^## Host scripts\b/.test(line);
      return !inside;
    }).join('\n');
  };
  const naming = files
    .filter(rel => !exempt.has(rel) && !/^skills\/codex-(auto-run|cockpit)\//.test(rel))
    .filter(rel => {
      const text = readFileSync(resolve(plugin, rel), 'utf8');
      return pattern.test(rel === 'reference/native-host.md' ? outsideHostScripts(text) : text);
    });
  assert.deepEqual(naming, []);
});
