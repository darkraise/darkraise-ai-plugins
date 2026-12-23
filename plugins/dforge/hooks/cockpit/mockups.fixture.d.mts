// Types for mockups.fixture.mjs, which mockgen.py --fixture of plan 2026-12-23-0010-cockpit-layout writes, in parts:
// per state what the pane draws at 56 and 40 columns ("56", "40") and the card above the input in a terminal of 110, 80, 60 and 44 ("card 110", …).
// A state in another icon set than the pictures has its name behind it ("C2 plain").
// Read by state and width, so loosely typed.
declare const DRAWN: Record<string, Record<string, any[]>>
export default DRAWN
export function mockOf(state: string, columns: number): any[]
