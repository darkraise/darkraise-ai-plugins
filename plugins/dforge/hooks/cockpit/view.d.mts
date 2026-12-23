import type { CockpitAsk, CockpitDesign, CockpitHanded, CockpitNote, CockpitShells } from '../../types'
import type { Account } from './account.mjs'
import type { AgentTotals } from './agents.mjs'
import type { Item } from './deferred.mjs'
import type { IconsOfSet } from './icons.mjs'
import type { Choice, Current, Handoff, LandsBy, Phase, Plan, Report, Stands } from './model.mjs'
import type { RepoReading, RepoState } from './repo.mjs'
import type { Run as RunRecord } from './run.mjs'
import type { StatusFacts } from './status.mjs'

/**
 * Some cells of a row; with `button`, the button of that label, drawn in their place, `at` telling it from another of the same label.
 * `kind` says what they are, for a surface that draws it otherwise than as this text (plan 2026-12-23-0010-cockpit-layout, Interfaces):
 * the cells of one `bar`, `share` of which is filled and which has its mark at `mark`, both on its first run; each part of a `stack`, with
 * its share; the `gap` between a row's two ends; a `rule` across the card; a name or a button that is padded to a `column`; a `line` to select,
 * of the app's alone, which breaks where the app breaks it. A button of a page goes by its `name`, not by its label, and one of several looks
 * has them in `parts`, `text` being all of it.
 */
export type Run = { text: string; color?: string; bold?: boolean; dim?: boolean; on?: string; button?: string; at?: string; name?: string; parts?: Run[]; kind?: 'gap' | 'bar' | 'stack' | 'rule' | 'column' | 'line'; share?: number; mark?: number }
/** `titleColor` is the card's colour, or '' for a title that is drawn in the ink (Account's email). */
export type Card = { key: string; title: string; titleColor: string; icon: string; color: string; headline: Run[]; rows: Run[][] }
export type Limit = { kind: string; percent: number; resetsAt: number | null }
export type Engine = { model: string | null; effort: string | number | null }
/** The session's tokens so far: `cached` is the part of `input` the prompt cache served. */
export type TokenCounts = { input: number; cached: number; output: number }
export type ContextReading = { tokens?: number; window: number; compactAt?: number | null; isStale?: boolean }

/** The auto run as Plans shows it: one the plan can have, or the plan's own. */
export type AutoRun = 'offer' | { record: RunRecord; isElsewhere: boolean; isTurnRunning: boolean; canGoOn: boolean; retryAt?: number | null; isAside?: boolean }

/** What stands beside a handoff note: the one Resume on show, one told from another, or that the run uses it. */
export type NoteEnd = 'main' | { at: string } | 'used' | 'here' | null
/** The step an answer ended with; without `canResume` it is only to copy. */
export type NextStep = { text: string; isAsking: boolean; canResume: boolean }

type Look = { color?: string; bold?: boolean; dim?: boolean; kind?: Run['kind'] }
export function run(text: string, look?: Look): Run
export function dim(text: string): Run
export function tone(color: string): { color: string }
export function loud(color: string): { color: string; bold: true }
export function button(label: string, at?: string): Run
export function endOf(name: string, width: number): string
export function barRuns(share: number, color: string, width: number, mark?: number | null): Run[]
export function spread(left: readonly Run[], right: readonly Run[], width: number): Run[]
export const TITLES: Record<string, string>
export const COLORS: Record<string, string>
/** Where the counting of a folder's files ends. */
export const FOLDER_COUNTED: number
export function wrap(text: string, width: number): string[]
export function shortPath(path: string, width: number): string
export function windowLabel(tokens: number): string
type HeaderInput = { version: string | null; index: number; count: number; isList: boolean }
export function headerRow(input: HeaderInput, width: number): Run[]
export function wholeHeaderRows(input: HeaderInput, width: number): Run[][]
export function saidRows(mark: string, look: { color?: string; bold?: boolean; dim?: boolean }, text: string, width: number): Run[][]
export function headKey(of: { key: string; view: string; count: number; isList: boolean }): string | null
export function phaseWindow(phases: Phase[], current: Current): { shown: Phase[]; before: number; after: number }
export function builtCard(key: string, build: () => Card | null, width: number, ic?: IconsOfSet): Card | null
export function wrapParts(parts: Run[][], width: number, gap?: string): Run[][]
export function accountCard(
  input: { account: Account & { isStale?: boolean }; engine: Engine | null; remote: boolean | null; limits: Limit[]; hasReply: boolean; now: number; showLimits: boolean },
  width: number,
  ic?: IconsOfSet,
): Card
export function heatOf(share: number): 'green' | 'yellow' | 'orange' | 'red'
export function meterRow(label: string, share: number, color: string, width: number, isWarning?: boolean): Run[]
export function dueWords(of: { plan: Pick<Plan, 'phases'> | null; isFar?: boolean; isVerifying?: boolean }): string
export function handKey(of: { view: string; hidden: readonly string[]; collapsed: readonly string[]; isWriting: boolean; hasButton: boolean }): 'busy' | 'press' | null
/** What Context says under its bar: `words` past the budget; or that the session writes its note, or what that lacks. */
export type Hand = { words?: string | null; isWriting?: boolean; lacks?: string | null; hasButton: boolean }
export function contextCard(input: { context: ContextReading | null; effective: number; hand?: Hand | null; spent?: TokenCounts | null }, width: number, ic?: IconsOfSet): Card
export function shellsCard(input: CockpitShells & { kept: number; now: number; isCollapsed: boolean }, width: number, ic?: IconsOfSet): Card | null
export function agentsCard(input: { totals: AgentTotals; now: number; kept?: number; isAlone?: boolean; isCollapsed?: boolean }, width: number, ic?: IconsOfSet): Card
/** What stands in Plans beside the plan's own facts (status.d.mts). */
export type PlansFacts = StatusFacts & { isNoteStale?: boolean; reportPath?: string | null; isCollapsed?: boolean; isWhole?: boolean; noteEnd?: NoteEnd; others?: number; next?: NextStep | null; landings?: readonly OtherLanding[]; designs?: readonly CockpitDesign[] }
export function plansCard(input: PlansFacts, width: number, ic?: IconsOfSet): Card
export function leftWords(plan: Plan): string
export function askFocus(ask: CockpitAsk): string
export function askRows(ask: CockpitAsk, width: number, ic?: IconsOfSet): Run[][]
export function noPlansCard(input: { oldPlans: number; others?: number; next?: NextStep | null; landings?: readonly OtherLanding[]; deferred?: DeferredCount | null; designs?: readonly CockpitDesign[]; notPlanned?: string | null }, width: number, ic?: IconsOfSet): Card
export function handoffPages(n: number): number
export function handoffsCard(input: { notes: readonly Pick<CockpitNote, 'path' | 'name' | 'step' | 'plan' | 'mtimeMs' | 'isQuestions'>[]; page: number; usedPlan: string | null; canResume: boolean; now: number }, width: number, ic?: IconsOfSet): Card
export const HANDOFFS_LIST: string
export function escapeList(input: { collapsed: readonly string[]; isPicking: boolean; isDesigning: boolean; isHandoffs: boolean }): string | null
export const DESIGNS_LIST: string
export function designsCard(input: { designs: readonly CockpitDesign[]; page: number; now: number; said?: string | null }, width: number, ic?: IconsOfSet): Card
/** What the main checkout's Plans shows under a worktree's folder (plan 2026-12-21-2012-worktrees, D3): its run, its session, none, or its report. */
export type WorktreeView =
  | { kind: 'run'; record: RunRecord; id: string; now: number }
  | { kind: 'session'; id: string }
  | { kind: 'none'; said?: string | null }
  | { kind: 'unlisted' }
  | { kind: 'starting' }
  | { kind: 'report'; summary: { done: number; total: number; gatesPass: number; gatesTotal: number; finished: boolean } }
/** Land it (D4), or a pull request open (D3), `isUnopened`: pushed alone; a refusal under it. `isSending`: a press on it is at work. */
export type LandView = { kind: 'land' | 'pull request'; isUnopened?: boolean; refusal?: string | null; isSending?: boolean }
/** Where a plan's landing stands (plan 2026-12-22-0422-runs-to-the-end, D8-D12): under way, `asked` again how it ended, `moved` while its gates run again after the default branch was merged in; over; or its branch kept, `open` for a gate that is not passed, `left` by its own line. `isMendable`: a session can mend what kept it from landing, and the owner's press alone does not (plan 2026-12-22-2350-what-lands, D10). */
export type LandingView =
  | { state: 'landing' | 'asked' | 'moved' | 'landed'; by: LandsBy; into: string }
  | { state: 'waiting' | 'kept' | 'open'; why: string }
  | { state: 'not landed'; why: string; isMendable?: true }
  /** `isUnopened`: the branch is pushed, and no request is open yet. */
  | { state: 'pull request'; isUnopened?: true }
  | { state: 'left' }
/** Another plan's landing (D11): `items`, how many of its own are deferred; a refusal of a press under it. */
export type OtherLanding = { piece: string; title: string; landing: LandingView; items?: number; refusal?: string | null; isSending?: boolean }
/** The items deferred here, in how many plans, and `own` of them of the plan on show (D14). */
export type DeferredCount = { own?: number; items: number; plans: number }
/** The open items of one plan, `isKept` when its branch has not landed. */
export type DeferredGroup = { piece: string; title: string; isKept: boolean; items: readonly Pick<Item, 'n' | 'what' | 'kind'>[] }
export function deferredKey(of: { view: string; hidden: readonly string[]; collapsed: readonly string[]; isOpen: boolean; isList: boolean; items: number }): boolean
export function deferredPages(groups: readonly DeferredGroup[]): number
export function deferredCard(input: { groups: readonly DeferredGroup[]; page: number; picks: readonly string[]; said?: string | null }, width: number, ic?: IconsOfSet): Card
/** An ignored entry of a worktree: `bytes` null when its size could not be read, `isOver` when it holds more files than are counted. */
export type SeenEntry = { name: string; bytes: number | null; isOver: boolean }
/** What a Remove reads in a worktree (D7; plan 2026-12-22-2352-removing-pressing-showing, D1, D2). */
export type Seen = {
  status: readonly { path: string; state: string }[]
  ignored: readonly SeenEntry[]
  made?: readonly SeenEntry[]
  more?: readonly { folder: string; count: number }[]
  missing?: readonly string[]
  sessions: readonly string[] | null
  branch: string
  stays?: string | null
  isUnseen?: boolean
}
/** Where a landed worktree's removal stands (WT4-WT4i). */
export type RemovalStep =
  | { kind: 'listed' }
  | { kind: 'reading' }
  | { kind: 'removing'; size?: number | null }
  | { kind: 'seen'; seen: Seen; changed: string | null }
  | { kind: 'held'; session: string | null }
  | { kind: 'failed'; words: string }
  /** The worktree is gone: `why` its branch is not, null once it is; `left`: git's words where half of the folder stayed, and what to do. */
  | { kind: 'kept'; why: string | null; left?: string }
/** The left-over branches of dforge's, and which default branches git was asked of (WT4m). */
export type Strays = { base: string; isHere: boolean; isFetched: boolean; branches: readonly { branch: string; hasWorktree: boolean }[] }
/** The folder that Copy was pressed for, and why it is not on the clipboard, null when it is. */
export type Copied = { path: string; refusal: string | null }
export function repoCard(input: { repo: RepoReading | null; failed: boolean; state: RepoState; now?: number; worktree?: { piece: string; refusal?: string | null } | null; removals?: readonly { piece: string; branch: string; step: RemovalStep }[]; strays?: Strays | null; copied?: Copied | null }, width: number, ic?: IconsOfSet): Card
export function sizeText(bytes: number): string
export function staysWords(of: { base: string | null; hasRemote: boolean; isAsked: boolean }): string
export function goesWith(seen: Seen, width: number, ic?: IconsOfSet): { rows: Run[][]; button: 'Remove' | 'Force remove' }
export function escapeKeeps(of: { hidden: readonly string[]; collapsed: readonly string[]; removals: readonly { piece: string; step: { kind: string } }[] }): string | null
export function changedSince(before: Seen, now: Seen): string | null
export const RESUME_LINE: string
export function resumeRows(): Run[]
export function promptRows(prompt: string, canResume?: boolean): Run[]
export function stopRows(why: string, way: string): Run[]
/** `Copy prompt` and `Put in input`, which the app has in the place of Resume. */
export const HAND_BUTTONS: readonly string[]
export function notFilledWords(refusal: string | undefined): string | undefined
export function rowsInApp(rows: readonly Run[][], handed: CockpitHanded | null, width: number): Run[][]
