// Types for status.mjs.
import type { CockpitNote, CockpitWaiting } from '../../types'
import type { Account } from './account.mjs'
import type { IconName } from './icons.mjs'
import type { Choice, Handoff, Plan, Report, Stands } from './model.mjs'
import type { RepoReading } from './repo.mjs'
import type { AutoRun, ContextReading, DeferredCount, Engine, Hand, LandingView, LandView, Limit, NextStep, NoteEnd, OtherLanding, WorktreeView } from './view.mjs'

type Look = { color?: string; bold?: boolean; dim?: boolean }
/** One row of words behind an icon. */
export type Told = { icon: IconName; words: string; look: Look }

/**
 * What Plans is given of a plan, and what only the line under the input knew:
 * `startsAfter`, the mode whose end a start of it waits for; `waits`, what holds
 * the run's next step back and until when; `then`, the title of the plan that
 * follows; `worker`, the short id of a live session that works in this checkout
 * while a phase is marked as being built. `plan` is null only beside an `error`.
 */
export type StatusFacts = {
  plan: Plan | null
  path: string
  note?: Handoff | null
  error?: string | null
  last?: Plan | null
  report?: Report | null
  run?: AutoRun | null
  choices?: readonly Choice[]
  now?: number
  isLeft?: boolean
  stands?: Stands
  worktree?: WorktreeView | null
  land?: LandView | null
  landing?: LandingView | null
  deferred?: DeferredCount | null
  startsAfter?: string | null
  waits?: { what: string; by: number } | null
  then?: string | null
  worker?: string | null
}

/** How a plan stands (D3). `isAtRest`: nothing goes on, rules 9 to 11, so that the card says first what the session itself has to do. `isWhole`: its why holds a line to say or to paste, and no row of it is left out. */
export type Status = {
  icon: IconName | '▸'
  words: string
  short: string
  tiny: string
  look: Look
  why: string | null
  say: string | null
  did: string[]
  refused: string | null
  then: string | null
  buttons: string[]
  busy: string | null
  card: string | null
  below: Told | null
  isAtRest: boolean
  isWhole: boolean
}

export function statusOf(facts: StatusFacts): Status
/** Another plan's landing, in one line. */
export function otherPlan(other: Pick<OtherLanding, 'title' | 'landing'>): Told
/** The states of a landing, those that need the owner first. */
export const LANDING_ORDER: readonly string[]
export function deferredWords(count: DeferredCount): string

/**
 * What the card is made from. `shown`: the plan as Plans is given it, null
 * where none is open and where the list of handoffs stands in its place;
 * `fails`: that Plans is being read for the first time, or could not be drawn.
 * `hand`: Context's, `next`: Plans', `notes`: those here, newest first.
 * `items`: the open items of the plan on show by their words, `left`: the plans
 * whose runs left some. `designs`: how many have no plan yet.
 */
export type GlanceFacts = {
  shown?: (StatusFacts & { noteEnd?: NoteEnd }) | null
  fails?: 'reading' | 'broken' | null
  hand?: Hand | null
  waiting?: CockpitWaiting | null
  next?: NextStep | null
  notes?: readonly Pick<CockpitNote, 'name' | 'step'>[]
  items?: readonly string[]
  left?: readonly string[]
  landings?: readonly OtherLanding[]
  deferred?: DeferredCount | null
  designs?: number
  account?: Account | null
  engine?: Engine | null
  limits?: readonly Limit[]
  hasReply?: boolean
  showLimits?: boolean
  context?: ContextReading | null
  effective?: number
  repo?: Pick<RepoReading, 'branch' | 'revision' | 'track'> | null
  hidden?: readonly string[]
  now?: number
}

/**
 * The card's words (D6, D7). With a plan `title` and `state`, else `says`, each
 * with a shorter form; `press`: its one button; `below`: its last row. What the
 * settings hide is null, the limits none; `tokens` is null before the first reply.
 */
export type Glance = {
  title: string | null
  figure: { done: number; of: number } | null
  phase: string | null
  state: Status | null
  says: { words: string; short: string; look: Look } | null
  press: string | null
  below: Told | null
  account: { email: string | null; color: string; plan: string | null } | null
  limits: { label: string; percent: number }[]
  model: { name: string; effort: string | number | null } | null
  context: { tokens: number | null; line: number | null } | null
  branch: { name: string; track: { ahead: number; behind: number } | null } | null
}

export function glanceOf(facts: GlanceFacts): Glance
