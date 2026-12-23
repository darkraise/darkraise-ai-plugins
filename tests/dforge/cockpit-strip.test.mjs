// The card above the input (hooks/cockpit/strip.mjs) as rows of runs: what glanceOf of status.mjs says of every state,
// against its pictures at the four widths of a terminal, then what no picture draws.
import assert from 'node:assert/strict';
import test from 'node:test';

import { iconsOf } from '../../plugins/dforge/hooks/cockpit/icons.mjs';
import LAYOUT from '../../plugins/dforge/hooks/cockpit/layout.fixture.mjs';
import { cellWidth, runsWidth } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { glanceOf } from '../../plugins/dforge/hooks/cockpit/status.mjs';
import { stripRows } from '../../plugins/dforge/hooks/cockpit/strip.mjs';
import { CARDS, classOf } from './cockpit-states.mjs';

// ---- Every state against its pictures ----

const SIZES = ['card 110', 'card 80', 'card 60', 'card 44'];

/** The cells of one look as one run, for where a run splits does not count; the ellipsis of a cut text by its glyph alone. */
function merged(pairs) {
  const out = [];
  for (const pair of pairs) {
    if (!Array.isArray(pair)) out.push({ button: pair.button });
    else {
      for (const char of pair[0]) {
        const look = char === '…' ? '…' : pair[1];
        const last = out.at(-1);
        if (last?.[1] === look) last[0] += char;
        else out.push([char, look]);
      }
    }
  }
  return out;
}
const drawn = row => merged(row.map(one => (one.button === undefined ? [one.text, classOf(one)] : one)));

test('the card of every state is its picture, at the four widths and in each icon set', () => {
  let count = 0;
  for (const [name, sizes] of Object.entries(LAYOUT)) {
    const [key, set = 'picture'] = name.split(' ');
    for (const size of SIZES.filter(one => sizes[one] !== undefined)) {
      const [{ width, rows }] = sizes[size];
      const { facts, maxRows } = CARDS[key];
      assert.deepEqual(stripRows(glanceOf(facts), { columns: width, maxRows }, iconsOf(set)).map(drawn), rows.map(merged), `${name}@${size}`);
      count += 1;
    }
  }
  assert.ok(count > 500, `only ${count} pictures were compared`);
});

test('each state with a card has its facts, and no facts are without a picture', () => {
  const drawnFor = Object.keys(LAYOUT).filter(key => !key.includes(' ') && LAYOUT[key][SIZES[0]] !== undefined);
  assert.deepEqual(Object.keys(CARDS).sort(), drawnFor.sort());
});
