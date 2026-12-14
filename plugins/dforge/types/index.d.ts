// The cockpit mod's $.state contract. Plan, Handoff and Report are the
// shapes hooks/cockpit/model.mjs returns (its .d.mts says the same).

export type Plan = {
  title: string
  asks: number
  panel: { confirmed: number; refuted: number } | 'done' | null
  approved: string | null
  phases: { n: number; name: string; done: boolean }[] | null
  marked: boolean
  sessions: { k: number; phases: number[] | 'verify' }[]
  log: string[] | null
  problems: string[]
}

export type Handoff = { n: number | null; date: string | null; next: string | null; done: number; notVerified: number; gaps: number }

export type Report =
  | { rows: { n: number; asked: string; result: 'done and checked' | 'not verified' | 'gap' }[]; gates: { pass: number; fail: number } }
  | { error: string }

export type CockpitView = 'cards' | 'settings'

export type OpenAtStart = 'never' | 'with-plan' | 'always'

export type CockpitOptions = {
  /** The cards shown, in the fixed order. */
  cards: string[]
  /** Whether the Context card shows the usage limits. */
  limits: boolean
  openAtStart: OpenAtStart
  collapsed: string[]
}

export type CockpitShown = {
  /** The plan's path from the repository root, with forward slashes. */
  path: string
  plan: Plan | null
  /** Why the plan could not be read; its last reading stays in `plan`. */
  error: string | null
  note: Handoff | null
  report: Report | null
  reportPath: string | null
}

export type CockpitSnapshot = {
  /** The plans folder from the repository root, or the folders tried when none holds a plan. */
  folders: string[]
  /** Whether the folder is the person's setting. */
  isSet: boolean
  /** The plans, in the switcher's order. */
  plans: string[]
  shown: CockpitShown | null
  /** When the files were last read, ms since the epoch. */
  readAt: number
  /** The folder or the shown plan could not be read: the reading is the last one. */
  isStale: boolean
}

export type CockpitContext = {
  tokens?: number
  window: number
  compactAt: number | null
}

export type CockpitLimit = { kind: string; percent: number }

declare module 'claude-code' {
  interface PluginState {
    dforge: {
      view: CockpitView
      plan: string | null
      snapshot: Shaped<CockpitSnapshot | null>
      context: CockpitContext | null
      limits: CockpitLimit[]
      options: CockpitOptions
    }
  }
}
