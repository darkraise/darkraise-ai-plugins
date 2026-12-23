// What dforge does by itself, its switches in the settings file, and the pages' way back (plan 2026-12-23-0010-cockpit-layout, D17, D18).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { RADIOS, settingsRows } from '../../plugins/dforge/hooks/cockpit/pages.mjs';
import { DEFAULT_OPTIONS, ESCAPE_FOCUS, MECHANISMS, SWITCHES, WIRED, escapeStep, optionsFrom, whenWords } from '../../plugins/dforge/hooks/cockpit/settings.mjs';

test('options: the icons are one of three sets, each switch true or false; anything else is the default', () => {
  for (const icons of ['picture', 'nerd', 'plain']) assert.equal(optionsFrom({ icons }).icons, icons);
  for (const icons of ['emoji', '', 1, null, ['nerd']]) assert.equal(optionsFrom({ icons }).icons, 'picture', String(icons));
  for (const key of SWITCHES) {
    for (const value of [true, false]) assert.equal(optionsFrom({ [key]: value })[key], value, key);
    for (const value of [0, 'false', null, {}]) assert.equal(optionsFrom({ [key]: value })[key], key !== 'fetch', `${key} ${value}`);
  }
});

test('what dforge does by itself: ten switches, each an option, on but for the fetch; each row by its own key, and those under Safety are no option', () => {
  assert.deepEqual(SWITCHES, ['handOff', 'handOffInside', 'offerHandoff', 'keepWarm', 'away', 'carryOn', 'defer', 'land', 'holdShell', 'fetch']);
  const keys = MECHANISMS.flatMap(one => one.rows.map(row => row.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(MECHANISMS.filter(one => one.isAlways).map(one => one.group), ['Safety']);
  assert.deepEqual(keys.filter(key => !SWITCHES.includes(key) && Object.hasOwn(DEFAULT_OPTIONS, key)), []);
  assert.deepEqual(WIRED.filter(key => !SWITCHES.includes(key)), []);
});

test('whenWords: today, yesterday, an earlier day, or never', () => {
  const at = (day, hour, minute) => new Date(2026, 0, day, hour, minute).getTime();
  const now = at(1, 0, 5);
  for (const [ms, words] of [
    [at(1, 0, 0), 'today 00:00'],
    [at(0, 23, 10), 'yesterday 23:10'],
    [at(0, 0, 0), 'yesterday 00:00'],
    [at(-1, 23, 59), '12-30 23:59'],
    [null, 'never'], [undefined, 'never'], [NaN, 'never'], ['1', 'never'],
  ]) assert.equal(whenWords(ms, now), words);
});

test('Escape and Back lead from a page to the settings, from those to the cards, each to the button that led in, one the pane draws', () => {
  assert.deepEqual(['reset', 'icons', 'automatic', 'settings', 'run', 'cards'].map(escapeStep), ['settings', 'settings', 'settings', 'cards', 'cards', null]);
  assert.deepEqual(['reset', 'icons', 'automatic', 'settings', 'run'].map(view => ESCAPE_FOCUS[view]), ['options-reset', 'settings-icons', 'settings-automatic', 'pane-settings', 'run-ask']);
  const drawn = settingsRows({ options: optionsFrom({}), figures: null, wired: WIRED, radios: RADIOS, hasHome: true }, { width: 56 }).flat().map(one => one.name);
  for (const view of ['reset', 'icons', 'automatic']) assert.ok(drawn.includes(ESCAPE_FOCUS[view]), view);
  const pane = fs.readFileSync(new URL('../../plugins/dforge/hooks/cockpit/register.tsx', import.meta.url), 'utf8');
  for (const view of ['settings', 'run']) assert.ok(pane.includes(`key: '${ESCAPE_FOCUS[view]}'`), view);
});
