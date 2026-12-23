// The colours the view names, for a dark and for a light terminal. A name the
// palette does not hold (the account's own colour, on a dark one) is drawn as it is.
import { ACCOUNT_COLORS } from './account.mjs';

const DARK = { green: '#5fd787', yellow: '#ffd75f', orange: '#ff9f43', red: '#ff6b6b', cyan: '#5fd7d7', blue: '#6cb6ff', magenta: '#d787ff', gray: '#a8b0bd', ink: '#14171c' };
const LIGHT = { green: '#1a7f37', yellow: '#9a6700', orange: '#bc4c00', red: '#cf222e', cyan: '#0e7490', blue: '#0969da', magenta: '#8250df', gray: '#57606a', ink: '#ffffff' };

function mix(from, to, share) {
  const parts = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const [a, b] = [parts(from), parts(to)];
  return `#${a.map((one, i) => Math.round(one + (b[i] - one) * share).toString(16).padStart(2, '0')).join('')}`;
}

const RULED = ['magenta', 'blue', 'green'];
/** Its colours, and those of the thin rules in a card. */
const paletteOf = base => Object.freeze({ ...base, ...Object.fromEntries(RULED.map(name => [`${name}-rule`, mix(base[name], base.ink, 0.55)])) });

// The accounts' pastels, dark enough to be read as words on a light ground.
const ACCOUNTS = Object.fromEntries(ACCOUNT_COLORS.map(color => [color, mix(color, '#000000', 0.45)]));

export const PALETTES = Object.freeze({ dark: paletteOf(DARK), light: paletteOf({ ...LIGHT, ...ACCOUNTS }) });

/** The same names in the desktop app: keys of its own theme, which is light or dark by itself (plan 2026-12-23-0011-cockpit-desktop, D2). */
export const APP = Object.freeze({
  green: 'success', yellow: 'warning', orange: 'claude', red: 'error', blue: 'suggestion', cyan: 'planMode', magenta: 'merged', gray: 'subtle', ink: 'inverseText', track: 'promptBorder',
  ...Object.fromEntries(RULED.map(name => [`${name}-rule`, 'promptBorder'])),
});

/** The palette for the session's theme, as `/config` names it; dark for one that does not say light. */
export const paletteFor = theme => (/^light/.test(theme ?? '') ? PALETTES.light : PALETTES.dark);

/** A colour the view named, as the surface draws it. */
export const paint = (palette, color) => (color === undefined ? undefined : (palette[color] ?? color));
