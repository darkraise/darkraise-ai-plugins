// Types for mock.fixture.mjs. Records are read by state and width (MockRecord of mockups.fixture.d.mts), so loosely typed.
export const MOVED: ReadonlySet<string>
export const PLANS_AS_TODAY: { landing: string[]; elsewhere: string[]; lists: string[] }
export function mockOf(state: string, columns: number): any[]
