// The list of what dforge has to hold, docs/constraints/dforge.md: a line whose test is gone or whose words were
// changed turns red here, so that nobody drops a constraint without a word. What it does not see, whoever reads the
// change has to: a test that keeps its title and loses its asserts, or is skipped from inside or by the suite around
// it, and a title made by a template whose gap holds some other string of its file: name a plain title where there is one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MOD = 'plugins/dforge/hooks/cockpit';
const LIST = 'docs/constraints/dforge.md';
// The sections, each with the letter that its numbers begin with.
const SECTIONS = { Data: 'A', Sessions: 'B', Planning: 'C', Building: 'D', 'Gates and landing': 'E', Review: 'E', Safety: 'F', 'The cockpit': 'G', Screens: 'G', Hosts: 'H' };
const FORM = /^- \*\*([A-H]3\.\d+(?:, [A-H]3\.\d+)*)\*\* \[(?:high|middle)\] \S.*? — (?:test `(.+)`|words in `([^`]+)`: "(.{12,})"|the host: \S.{11,})$/;
const DO = 'name what shows it now, or take the line out and say why in the commit';

const flat = text => text.replace(/\s+/g, ' ');
const bare = text => text.replace(/\\(.)/g, '$1');
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What tells whether a test of one of `sources` runs under a title: not one that is commented out, skipped or still to do. */
function titlesOf(sources) {
  const plain = new Set();
  const made = [];
  for (const whole of sources) {
    // Only a comment that begins its line: in a string `/*` is part of a path, as `work/*/design.md`.
    const source = whole.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '');
    for (const [, quote, written, options] of source.matchAll(/^[ \t]*(?:test|it)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1(?:\s*,\s*(\{[^}]*\}))?/gm)) {
      if (/\b(?:skip|todo)\b/.test(options)) continue;
      if (quote !== '`' || !written.includes('${')) plain.add(bare(written));
      else made.push([new RegExp(`^${bare(written).split(/\$\{[^}]*\}/).map(escaped).join('(.+?)')}$`), source]);
    }
  }
  // A title that a template makes: its fixed parts stand in the title, and what fills each gap is a whole string of the source.
  return title => plain.has(title) || made.some(([form, source]) => form.exec(title)?.slice(1).every(part => ['\'', '"', '`'].some(mark => bare(source).includes(`${mark}${part}${mark}`))));
}

/** What is wrong with the lines of the list, each with its number and what to do. */
function faultsOf(list, sources, fileText) {
  const hasTitle = titlesOf(sources);
  const seen = new Set();
  const start = Math.max(0, list.search(/^## /m));
  const early = (list.slice(0, start).match(/^- \*\*[A-H]3\..*$/gm) ?? []).map(line => `"${line.slice(0, 60)}": stands above the first section, where nothing holds it: move it to its own`);
  let section;
  const faults = list.slice(start).split(/\r?\n/).filter(line => line.trim()).flatMap(line => {
    if (line.startsWith('## ')) {
      section = line.slice(3).trim();
      return section in SECTIONS ? [] : [`"${section}": no section of this list: ${Object.keys(SECTIONS).join(', ')}`];
    }
    const [, numbers, named, file, words] = FORM.exec(line) ?? [];
    const titles = named?.split('` and `') ?? [];
    if (numbers === undefined || titles.length > 2) return [`"${line.slice(0, 60)}": not in the form of a line: - **B3.11** [high] <one sentence> — test \`<whole title>\` (or two, or words in a file, or the host: the head of the list has them)`];
    const twice = numbers.split(', ').filter(one => seen.has(one) || !seen.add(one)).map(one => `${one}: stands twice: a number has one line, so join the two or give the new one a number of its own`);
    const strays = section in SECTIONS && numbers[0] !== SECTIONS[section] ? [`${numbers}: stands under "${section}", whose numbers begin with ${SECTIONS[section]}`] : [];
    const gone = titles.filter(one => !hasTitle(one)).map(one => `${numbers}: no test has the title \`${one}\`: ${DO}`);
    const isThere = file === undefined || (file !== LIST && flat(fileText(file) ?? '').includes(words));
    return [...twice, ...strays, ...gone, ...(isThere ? [] : [`${numbers}: "${words}" does not stand in ${file}: ${DO}`])];
  });
  // A line that is taken out whole leaves nothing to look at but the count.
  const said = Number(/\bholds (\d+) numbers\b/.exec(flat(list.slice(0, start)))?.[1]);
  return [...early, ...faults, ...(said === seen.size ? [] : [`the head says "holds ${said} numbers" and there are ${seen.size}: whoever adds or takes out a constraint changes the count, and says in the commit which and why`])];
}

const under = dir => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(name => `${dir}/${name.replaceAll('\\', '/')}`);
const read = rel => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : null);

test('each constraint of dforge is still shown by the test, the words or the host that its line names', () => {
  const shared = read(`${MOD}/register.fixture.tsx`);
  const sources = [
    // Another plugin's tests show nothing of this one.
    ...under('tests').filter(name => name.endsWith('.test.mjs') && !name.startsWith('tests/dagents/')).map(read),
    ...under(MOD).filter(name => /\/register\.\w+\.test\.tsx$/.test(name)).map(name => `${read(name)}\n${shared}`),
  ];
  const faults = faultsOf(read(LIST), sources, read);
  assert.equal(faults.length, 0, `${LIST}:\n${faults.join('\n')}`);
});

test('the list of constraints: a wrong title, wrong words, a line gone, twice, astray or out of form are each told', () => {
  const source = [
    "test('a note says `where` — and why', () => {",
    "for (const [name, by] of [['a gap', 'merge'], ['a red gate', 'keep']]) {",
    '  test(`landing: ${name}, to ${by}: it stays (D8)`, async () => {',
    "// test('one that was taken out', () => {",
    '/*', "test('one in a comment', () => {", '*/',
    "test('one that is skipped', { skip: true }, () => {",
    "test('one to do', { timeout: 9, todo: 'later' }, () => {",
    "test('one with a limit', { timeout: 9 }, () => {",
  ].join('\n');
  const text = file => ({ 'a.md': 'Nobody polls\n  or sleeps.', [LIST]: 'Nobody polls or sleeps.' })[file] ?? null;
  const told = (head, ...lines) => faultsOf(`# A list\n\n- the head is free\n${head}\n\n## Data\n\n${lines.join('\n')}\n`, [source], text).map(one => one.replace(` ${DO}`, ''));
  // With the right count, so that each case tells of its own fault alone.
  const faults = (...lines) => told(`It holds ${new Set(lines.flatMap(line => (/^- \*\*([A-H][^*]*)\*\*/.exec(line)?.[1] ?? '').split(', ').filter(Boolean))).size} numbers.`, ...lines);
  const A = '- **A3.1** [high] It is so';
  const HOST = 'the host: Git asks first';
  assert.deepEqual(faults(`${A}. — test \`a note says \`where\` — and why\` and \`landing: a red gate, to merge: it stays (D8)\``, '- **A3.2** [high] So. — test `one with a limit`', '', '## Hosts', '- **H3.1, C3.1** [middle] So. — words in `a.md`: "Nobody polls or sleeps."', `- **H3.2** [high] So. — ${HOST}`), []);
  for (const title of ['a note says', 'one that was taken out', 'one in a comment', 'one that is skipped', 'one to do', 'landing: a gap, to merge: it goes (D8)', 'landing: a red, to keep: it stays (D8)', 'landing: , to merge: it stays (D8)']) assert.deepEqual(faults(`${A}. — test \`${title}\``), [`A3.1: no test has the title \`${title}\`:`]);
  for (const [file, words] of [['a.md', 'Nobody polls or waits.'], ['gone.md', 'Nobody polls or sleeps.'], [LIST, 'Nobody polls or sleeps.']]) assert.deepEqual(faults(`${A}. — words in \`${file}\`: "${words}"`), [`A3.1: "${words}" does not stand in ${file}:`]);
  assert.match(faults(`${A}. — ${HOST}`, `- **A3.2, A3.1** [middle] So. — ${HOST}`).join(), /^A3\.1: stands twice/);
  assert.match(faults(`- **B3.1** [high] So. — ${HOST}`).join(), /^B3\.1: stands under "Data", whose numbers begin with A$/);
  assert.match(faults(`${A}. — ${HOST}`, '## Odds').join(), /^"Odds": no section of this list/);
  assert.match(told('It holds 2 numbers.', `${A}. — ${HOST}`).join(), /^the head says "holds 2 numbers" and there are 1: /);
  assert.match(told('', `${A}. — ${HOST}`).join(), /^the head says "holds NaN numbers"/);
  assert.match(told(`- **A3.2** [high] So.\nIt holds 1 numbers.`, `${A}. — ${HOST}`).join(), /^"- \*\*A3\.2\*\* \[high\] So\.": stands above the first section/);
  const T = 'one with a limit';
  for (const line of [A, `${A}. — a test`, `${A}. — test it`, `${A}. — test \`${T}\` and \`${T}\` and \`${T}\``, `${A}. — words in \`a.md\`: "Nobody"`, `${A}. — the host: x`, `${A.replace('high', 'low')}. — ${HOST}`, `${A.replace('A3.1', '3.1')}. — ${HOST}`, 'more words of the line above']) assert.match(faults(line).join(), /not in the form of a line/, line);
});
