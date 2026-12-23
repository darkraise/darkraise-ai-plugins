// The colours the view names, for a dark and for a light terminal. A name the
// palette does not hold (the account's own colour) is drawn as it is.

const DARK = { green: '#5fd787', yellow: '#ffd75f', orange: '#ff9f43', red: '#ff6b6b', cyan: '#5fd7d7', blue: '#6cb6ff', magenta: '#d787ff', gray: '#a8b0bd', ink: '#14171c' };
const LIGHT = { green: '#1a7f37', yellow: '#9a6700', orange: '#bc4c00', red: '#cf222e', cyan: '#0e7490', blue: '#0969da', magenta: '#8250df', gray: '#57606a', ink: '#ffffff' };
const STEPS = 8;

function mix(from, to, share) {
  const parts = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const [a, b] = [parts(from), parts(to)];
  return `#${a.map((one, i) => Math.round(one + (b[i] - one) * share).toString(16).padStart(2, '0')).join('')}`;
}

// The colour at `at` (0 to 1) of a ramp given as [place, colour] stops.
function shade(stops, at) {
  const next = stops.findIndex(([place]) => at <= place);
  if (next <= 0) return stops[0][1];
  const [a, from] = stops[next - 1];
  const [b, to] = stops[next];
  return mix(from, to, (at - a) / (b - a));
}

function paletteOf(base) {
  const flow = [[0, base.blue], [0.5, base.cyan], [1, base.green]];
  const steps = Array.from({ length: STEPS + 1 }, (_, step) => step);
  return Object.freeze({
    ...base,
    ...Object.fromEntries(steps.map(step => [`flow-${step}`, shade(flow, step / STEPS)])),
    ...Object.fromEntries(['magenta', 'blue', 'green'].map(name => [`${name}-rule`, mix(base[name], base.ink, 0.55)])),
  });
}

export const PALETTES = Object.freeze({ dark: paletteOf(DARK), light: paletteOf(LIGHT) });

const each = (names, key) => Object.fromEntries(names.map(name => [name, key]));

/** The same names in the desktop app: keys of its own theme, which is light or dark by itself (plan 2026-12-23-0011-cockpit-desktop, D2). */
export const APP = Object.freeze({
  green: 'success', yellow: 'warning', orange: 'claude', red: 'error', blue: 'suggestion', cyan: 'planMode', magenta: 'merged', gray: 'subtle', ink: 'inverseText', track: 'promptBorder',
  ...each(Object.keys(PALETTES.dark).filter(name => name.startsWith('flow-')), 'suggestion'),
  ...each(Object.keys(PALETTES.dark).filter(name => name.endsWith('-rule')), 'promptBorder'),
});

/** The palette for the session's theme, as `/config` names it; dark for one that does not say light. */
export const paletteFor = theme => (/^light/.test(theme ?? '') ? PALETTES.light : PALETTES.dark);

/** A colour the view named, as the surface draws it. */
export const paint = (palette, color) => (color === undefined ? undefined : (palette[color] ?? color));
