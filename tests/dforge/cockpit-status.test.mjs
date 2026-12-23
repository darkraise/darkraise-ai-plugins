// How a plan stands (hooks/cockpit/status.mjs): each state's status against the second row of its new picture of
// Plans, then what no picture draws. What the card above the input makes of it is cockpit-strip.test.mjs's.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ICONS, iconsOf } from '../../plugins/dforge/hooks/cockpit/icons.mjs';
import LAYOUT from '../../plugins/dforge/hooks/cockpit/layout.fixture.mjs';
import { parsePlan, parseReport } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { statusOf } from '../../plugins/dforge/hooks/cockpit/status.mjs';
import { CHANGED, CHECKED, classOf, closedAs, D1, D1u, D3a, D5, DF_CI, DF_CLEAN, DF_GAP, DF_RED, DONE_4, HALF, LAND, LEFT_OUT, local, NOTE, NOW, PARALLEL, PATH, PLANS, REPORT_TEXT, STUCK, WT_PATH, WT_TEXT, did, phased, running, titled } from './cockpit-states.mjs';

// ---- Every state against its picture ----

const SIGN = iconsOf();
const NAMES = Object.fromEntries(Object.keys(ICONS).map(name => [SIGN(name), name]));
const bare = text => text.replace(/\s/g, '');

/** What a picture of Plans says of the status: its first row below the plan's name, and the rows under it that begin with a blank. Where a row breaks does not count. */
function drawnIn({ rows }) {
  const [, first, ...rest] = rows;
  const end = rest.findIndex(row => !Array.isArray(row[0]) || !row[0][0].startsWith(' '));
  const under = end < 0 ? rest : rest.slice(0, end);
  const [[head, look], ...beside] = first;
  const sign = [...head][0];
  const texts = under.map(row => row.filter(Array.isArray)).filter(row => row.length > 0);
  const inLook = wanted => bare(texts.flat().filter(([, one]) => one === wanted).map(([text]) => text).join(''));
  return {
    icon: NAMES[sign] ?? sign,
    look,
    words: bare(head.slice(sign.length)) + inLook(look),
    says: inLook(''),
    copy: inLook('cyan'),
    dim: look === 'd' ? '' : inLook('d'),
    busy: beside.filter(Array.isArray).map(([text]) => text.trim()).join(''),
    buttons: [...first, ...under.flat()].filter(one => !Array.isArray(one)).map(one => one.button),
  };
}

const saidBy = ({ icon, look, words, why, say, did, refused, then, busy, buttons }) => ({
  icon,
  look: classOf(look),
  words: bare(words),
  says: bare([say !== null && why !== null && say.endsWith(why) ? '' : (why ?? ''), refused ?? ''].join('')),
  copy: bare(say ?? ''),
  dim: bare([did.join(' · '), then === null ? '' : `then: ${then}`].join('')),
  busy: busy ?? '',
  buttons: [...buttons],
});

// A why stands on three rows at most, its last then cut.
const cutLike = (text, drawn) => (drawn.endsWith('…') ? `${text.slice(0, drawn.length - 1)}…` : text);

// The plan's worktree has a row of its own in the pane, which says it already.
const BY_ITS_FOLDER = ['P3', 'U2'];

test('the status of every state is what its picture of Plans says', () => {
  for (const [key, given] of Object.entries(PLANS)) {
    if (LAYOUT[key] === undefined || BY_ITS_FOLDER.includes(key)) continue;
    for (const outer of ['56', '40']) {
      const cards = (LAYOUT[key][outer] ?? []).filter(one => one.key === 'plans' && !one.collapsed);
      [given].flat().slice(0, cards.length).forEach((facts, i) => {
        const drawn = drawnIn(cards[i]);
        const said = saidBy(statusOf(facts));
        assert.deepEqual({ ...said, says: cutLike(said.says, drawn.says) }, drawn, `${key}@${outer}`);
      });
    }
  }
});

test('folded, Plans says the status in its short words', () => {
  const [{ head }] = LAYOUT.R3c['56'];
  const { icon, short, look } = statusOf(PLANS.R3c);
  assert.deepEqual([`${SIGN(icon)} ${short}`, classOf(look)], [head.map(([text]) => text).join(''), head[0][1]]);
});

// No plan is on show in these: the card says it (cockpit-strip.test.mjs), or a list stands in the plan's place.
const WITHOUT_PLAN = ['M5', 'M6', 'M7', 'X5', 'X17', 'P5', 'C1', 'C11', 'H2', 'H2b', 'H2c', 'H3b', 'DF1', 'DF1b', 'DF8', 'DF10', 'DF10b', 'DF11', 'DF11b', 'DF11c', 'DF12', 'DF12b', 'F1'];
// The same plan as in the state without the letter, its checkout another one.
const AS_ANOTHER = ['M1w', 'M8w'];

test('each picture of Plans has its facts in the table of states', () => {
  const drawn = Object.keys(LAYOUT).filter(key => !/ (nerd|plain)$/.test(key) && LAYOUT[key]['56']?.some(one => one.key === 'plans'));
  assert.deepEqual(drawn.filter(key => PLANS[key] === undefined).sort(), [...WITHOUT_PLAN, ...AS_ANOTHER].sort());
});
