// What only a test still uses is dead code that a green run hides: a module of the cockpit exports what the plugin itself takes (D3.200).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOKS = fileURLToPath(new URL('../../plugins/dforge/hooks/', import.meta.url));

/** The code of a file without its comments, so that a name in one is no use of it. */
const codeOf = file => fs.readFileSync(file, 'utf8').replace(/^[ \t]*\/\*[^]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');

// Built before what draws from them (plan 2026-12-23-0010-cockpit-layout, phase 3): its phase 5 puts the card up and takes both out here.
const AHEAD = ['cockpit/status.mjs: glanceOf', 'cockpit/strip.mjs: stripRows'];

test('each export of a module of the hooks is used by the plugin itself, not by a test alone (D3.200)', () => {
  const files = fs.readdirSync(HOOKS, { recursive: true }).map(name => String(name).replaceAll('\\', '/'))
    .filter(name => /\.(?:mjs|tsx?)$/.test(name) && !/\.(?:test|fixture(?:\.\d+)?)\.|\.d\.ts$/.test(name));
  const code = new Map(files.map(name => [name, codeOf(path.join(HOOKS, name))]));
  const unused = [];
  let count = 0;
  for (const [name, text] of code) {
    if (!name.endsWith('.mjs')) continue;
    const listed = [...text.matchAll(/^export \{([^}]+)\}/gm)].flatMap(([, list]) => list.split(',').map(one => one.trim().split(/\s+as\s+/).at(-1)).filter(Boolean));
    const made = [...text.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)].map(([, one]) => one);
    for (const one of [...made, ...listed]) {
      count += 1;
      const word = new RegExp(`(?<![\\w$.])${one}(?![\\w$])`, 'g');
      const others = [...code].some(([other, theirs]) => other !== name && word.test(theirs) && !(word.lastIndex = 0));
      word.lastIndex = 0;
      if (!others && (text.match(word) ?? []).length < 2) unused.push(`${name}: ${one}`);
    }
  }
  assert.ok(count > 100, `only ${count} exports were found: the forms above no longer meet the code`);
  assert.deepEqual(unused, AHEAD, 'nothing but a test takes these: use them, or take them out with their tests');
});
