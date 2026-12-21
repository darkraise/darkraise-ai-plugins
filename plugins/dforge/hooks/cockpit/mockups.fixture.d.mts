// Types for mockups.fixture.mjs, which mockgen.py --fixture writes: per state, per width, what it draws.
type Cell = [string, string]
type Item = Cell | { button: string; runs: Cell[] | null }
export type MockRecord =
  | { kind: 'header'; place: string; arrows: boolean }
  | { kind: 'card'; key: string; title: string; titleColor: string; color: string; head: Cell[]; collapsed: boolean; rows: Cell[][] }
  | { kind: 'waiting'; rows: Cell[][] }
  | { kind: 'settings'; rows: Item[][] }
// Read by state and width (MockRecord), so loosely typed.
declare const MOCK: Record<string, Record<string, any[]>>
export default MOCK
