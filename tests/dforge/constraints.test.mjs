// The list of what dforge has to hold, docs/constraints/dforge.md: a line whose test is gone or whose words were
// changed turns red here, so that nobody drops a constraint without a word.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MOD = 'plugins/dforge/hooks/cockpit';
const FORM = /^- \*\*([A-H]3\.\d+(?:, [A-H]3\.\d+)*)\*\* \[(?:high|middle)\] \S.*? — (?:test `(.+)`|words in `([^`]+)`: "(.+)"|the host: \S.*)$/;
const DO = 'name what shows it now, or take the line out and say why in the commit';

const bare = text => text.replace(/\\(.)/g, '$1');
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What tells whether a test of one of `sources` runs under a title. */
function titlesOf(sources) {
  const plain = new Set();
  const made = [];
  for (const source of sources) for (const [, quote, written] of source.matchAll(/^[ \t]*(?:test|it)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gm)) {
    if (quote !== '`' || !written.includes('${')) plain.add(bare(written));
    else made.push([new RegExp(`^${bare(written).split(/\$\{[^}]*\}/).map(escaped).join('(.+?)')}$`), source]);
  }
  // A title that a template makes: its fixed parts stand in the title, and what fills each gap is a whole string of the source.
  return title => plain.has(title) || made.some(([form, source]) => form.exec(title)?.slice(1).every(part => ['\'', '"', '`'].some(mark => bare(source).includes(`${mark}${part}${mark}`))));
}

/** What is wrong with the lines of the list, each with its number and what to do. */
function faultsOf(list, sources, fileText) {
  const hasTitle = titlesOf(sources);
  const seen = new Set();
  return list.slice(Math.max(0, list.search(/^## /m))).split(/\r?\n/).filter(line => line.trim() && !line.startsWith('## ')).flatMap(line => {
    const [, numbers, titles, file, words] = FORM.exec(line) ?? [];
    if (numbers === undefined) return [`"${line.slice(0, 60)}": not in the form of a line: - **B3.11** [high] <one sentence> — test \`<whole title>\` (or two, or words in a file, or the host: the head of the list has them)`];
    const twice = numbers.split(', ').filter(one => seen.has(one) || !seen.add(one)).map(one => `${one}: stands twice: a number has one line, so join the two or give the new one a number of its own`);
    const gone = (titles?.split('` and `') ?? []).filter(one => !hasTitle(one)).map(one => `${numbers}: no test has the title \`${one}\`: ${DO}`);
    const isThere = file === undefined || fileText(file)?.includes(words);
    return [...twice, ...gone, ...(isThere ? [] : [`${numbers}: "${words}" does not stand in ${file}: ${DO}`])];
  });
}

const under = dir => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(name => `${dir}/${name.replaceAll('\\', '/')}`);
const read = rel => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : null);

test('each constraint of dforge is still shown by the test, the words or the host that its line names', () => {
  const shared = read(`${MOD}/register.fixture.tsx`);
  const sources = [
    ...under('tests').filter(name => name.endsWith('.test.mjs')).map(read),
    ...under(MOD).filter(name => /\/register\.\w+\.test\.tsx$/.test(name)).map(name => `${read(name)}\n${shared}`),
  ];
  const faults = faultsOf(read('docs/constraints/dforge.md'), sources, read);
  assert.equal(faults.length, 0, `docs/constraints/dforge.md:\n${faults.join('\n')}`);
});

test('the list of constraints: a wrong title, wrong words, a number twice and a line out of form are each told', () => {
  const source = [
    "test('a note says `where` — and why', () => {",
    "for (const [name, by] of [['a gap', 'merge'], ['a red gate', 'keep']]) {",
    '  test(`landing: ${name}, to ${by}: it stays (D8)`, async () => {',
    "// test('one that was taken out', () => {",
  ].join('\n');
  const faults = (...lines) => faultsOf(`# A list\n\n- the head is free\n\n## Data\n\n${lines.join('\n')}\n`, [source], file => (file === 'a.md' ? 'Nobody polls.' : null)).map(one => one.replace(` ${DO}`, ''));
  const A = '- **A3.1** [high] It is so';
  assert.deepEqual(faults(`${A}. — test \`a note says \`where\` — and why\` and \`landing: a red gate, to merge: it stays (D8)\``, '', '## Hosts', '- **B3.1, C3.1** [middle] So. — words in `a.md`: "body polls"', '- **D3.1** [high] So. — the host: Git asks'), []);
  for (const title of ['a note says', 'one that was taken out', 'landing: a gap, to merge: it goes (D8)', 'landing: a red, to keep: it stays (D8)', 'landing: , to merge: it stays (D8)']) assert.deepEqual(faults(`${A}. — test \`${title}\``), [`A3.1: no test has the title \`${title}\`:`]);
  assert.deepEqual(faults(`${A}. — words in \`a.md\`: "Nobody sleeps."`, '- **A3.2** [high] So. — words in `gone.md`: "x"'), ['A3.1: "Nobody sleeps." does not stand in a.md:', 'A3.2: "x" does not stand in gone.md:']);
  assert.match(faults(`${A}. — the host: x`, '- **B3.1, A3.1** [middle] So. — the host: x').join(), /^A3\.1: stands twice/);
  for (const line of [A, `${A}. — a test`, `${A}. — test it`, `${A.replace('high', 'low')}. — the host: x`, `${A.replace('A3.1', '3.1')}. — the host: x`, 'more words of the line above']) assert.match(faults(line).join(), /not in the form of a line/, line);
});
