// Types for mock.fixture.mjs. Records are read by state and width (MockRecord of mockups.fixture.d.mts), so loosely typed.
export const MOVED: ReadonlySet<string>
export const LISTS: ReadonlySet<string>
export function mockOf(state: string, columns: number): any[]
