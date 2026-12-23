// The pictures that the cockpit is held to, for the node tests and those of the plugin alike (plan
// 2026-12-23-0010-cockpit-layout). mockgen.py of that plan writes them: layout.fixture.mjs.
import LAYOUT from './layout.fixture.mjs';

const DRAWN = ['header', 'card', 'page'];
/** What the pane draws of a state at so many columns: its header and its cards, or the page that stands in their place. */
export const mockOf = (state, columns) => LAYOUT[state][columns].filter(one => DRAWN.includes(one.kind));
