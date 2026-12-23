import type { Item } from './deferred.mjs'

/** `building` is the commit the phase's work started from, or true when its mark names none. */
export type Phase = {
  n: number
  name: string
  done: boolean
  building: string | true | null
  /** Left out: the items its mark names. */
  deferred?: number[]
  /** The phases it needs, none for []; absent, all before it. */
  needs?: number[]
  /** It cannot be built yet: the items it waits for. */
  waits?: number[]
}
/** `verify`: a session that builds its phases and then verifies. */
export type Session = { k: number; phases: number[] | 'verify'; verify?: true }
export type Plan = {
  title: string
  asks: number
  /** The asks' own numbers: a design's part takes some of them. */
  askNumbers: number[]
  /** It has a Design line: it is a part of that design. */
  isPart: boolean
  panel: { confirmed: number; refuted: number } | 'done' | null
  approved: string | null
  closed: { date: string; why: string } | null
  worktree: string | null
  /** Where it is built; the line is written when the build starts. */
  branch: string | null
  /** Its Landed line's words: where a plan built in a worktree landed. */
  landed: string | null
  /** What dforge made its branch from; null for a build on a branch of the owner's. */
  from: { branch: string; commit: string } | null
  landsBy: LandsBy | null
  /** The link of its open pull request. */
  pullRequest: string | null
  /** Its Takes line's words: takesOf reads them (deferred.mjs). */
  takes: string | null
  /** The Run line of its auto run in Codex while that is on. */
  codexRun: string | null
  gates: Gate[]
  /** The lines of its Gates that name none; left out when there is none. */
  gatesUnread?: string[]
  /** The lines of its Acceptance marked UI, with the asks each answers; left out when there is none. */
  uiLines?: { name: string; asks: number[] }[]
  phases: Phase[] | null
  marked: boolean
  sessions: Session[]
  problems: string[]
}
export type LandsBy = 'merge' | 'pull request' | 'keep'
/** `isCi`: the plan leaves it to CI. */
export type Gate = { name: string; isCi: boolean }
export type Current = number | 'built' | null
export type Handoff = { n: number | null; date: string | null; next: string | null; step: string | null; done: number; notVerified: number; gaps: number }
/** `n`: the ask a row answers, null for none; `isLine`: an acceptance line among the asks, `A3`, told by its label; `label`: its first cell, `2a` for a part of ask 2; `items`: those of deferred.md its evidence names. */
export type ReportRow = { n: number | null; isLine?: true; label: string; asked: string; result: 'done and checked' | 'not verified' | 'gap'; items?: number[] }
/** `result`: 'doubt' for one that neither passed nor failed by the work, or that cannot be read. `said`: its words when they are no plain verdict, '' for an empty cell; `isUnread`: they are in none of the forms there are. `commit`: what the run of CI that it names was for. */
export type GateRow = { name: string; result: 'pass' | 'fail' | 'doubt' | 'ci'; said?: string; isUnread?: true; commit?: string }
/** `unread`: the labels of the rows that do not read. `gates`: how many of each, those in doubt among the failed; `none`: the rows that say there is no gate. `head`: the commit it was written for. */
export type GoodReport = { rows: ReportRow[]; unread: string[]; gates: { pass: number; fail: number; ci: number; none: number }; gateRows: GateRow[]; head: string | null; review: Review }
/** `read`: the last commit that somebody other than the builder has read, null for none. `open`: the confirmed findings that are left, '' for none, null when the report does not say. */
export type Review = { read: string | null; open: string | null }
export type Report = GoodReport | { error: string }
export type ReportSummary = { done: number; notVerified: number; gap: number; total: number; gatesPass: number; gatesOnCi: number; gatesTotal: number; finished: boolean }
export type PlanEntry = { path: string; mtimeMs: number; noteMtimeMs?: number; report?: object | null }

export function isPlan(name: string, head: string, isOwn?: boolean): boolean
export function fieldAt(rows: readonly string[], name: string): { at: number; value: string } | null
export function headingAt(rows: readonly string[], heading: string): number
export function section(rows: readonly string[], heading: string): string[] | null
export function askNumbersOf(rows: readonly string[], top?: readonly string[]): number[]
export function askWordsOf(text: string): string
export function asksWithoutPart(rows: readonly string[], askNumbers: readonly number[]): number[]
/** `isPlanned`: its Status line does not say that a plan is still to be made. `parts`: of its roadmap. */
export function designOf(text: string): { name: string; isPlanned: boolean; parts: { left: string[]; all: number; next: string } | null }
/** A problem of a file, by line from 0. */
export type Unread = { at: number; words: string }
export function fieldsAt(rows: readonly string[]): Map<string, { at: number; value: string }>
export function readPlan(text: string): { rows: string[]; top: string[]; fields: Map<string, { at: number; value: string }>; plan: Plan; problems: Unread[] }
export function parsePlan(text: string): Plan
/** The plan problem of a `## Sessions` with text and no session read. */
export const SESSIONS_NOT_READ: string
export function buildingPhases(phases: Phase[] | null): number[]
export function currentPhases(phases: Phase[] | null): number[]
export function currentPhase(phases: Phase[] | null): Current
export function settledPhases(phases: Phase[] | null): Phase[]
export type Stuck = { phases: number[]; items: number[] }
export function stuckOf(phases: Phase[] | null): Stuck | null
export function stuckWords(stuck: Stuck): string
export function withItems(plan: Plan, items: readonly Item[] | null): Plan
export function needsIn(line: string): { said: string; phases: number[] | null } | null
export function numbersOf(text: string): number[]
export function linesOf(text: string): string[]
export function codeSpans(row: string): { from: number; to: number }[]
export type Stands = 'here' | 'elsewhere' | 'gone'
export function worktreeFolder(plan: { worktree: string }, mainRoot: string): string
/** `branch`: the checkout's; null on a detached head, undefined outside Git. */
export function standsIn(plan: { worktree: string | null; branch?: string | null }, root: string, mainRoot: string, isThere: boolean, branch?: string | null): Stands
/** A plan as the rule of one build in a checkout sees it. */
export type Built = { path: string; plan: Plan; report: Report | null }
export function inTheWay<T extends Built>(pieces: readonly T[], piece: Built, branch: string | null | undefined): T | null
export function inWords(numbers: readonly (number | string)[]): string
export function phaseWords(numbers: readonly number[]): string
type Place = { name: string; folder: string; note: string; report: string; isOld: boolean }
export function placeOf(path: string): Place
export function pieceName(path: string): string
/** A folder of the repository, its path from the root, with the text of its Markdown files by name. */
export type Listed = { folder: string; files: readonly { name: string; mtimeMs: number }[]; heads?: Record<string, string> }
type At = { path: string; mtimeMs: number }
export type Piece = { name: string; plan: At | null; note: At | null; report: At | null; isOld: boolean }
export function piecesIn(listings: readonly Listed[]): Piece[]
export function sessionOf(sessions: Session[], current: Current): (Session & { of: number }) | null
export function parseHandoff(text: string): Handoff | null
export function findReport(planName: string, entries: string[], heads: Record<string, string>): string | null
export function parseReport(text: string): Report
export function readReport(text: string): { report: Report; at: number; items: { at: number; unread: 'number' | 'twice' | 'result' | null; said: string; row: ReportRow }[]; gatesAt: number; headAt: number; reviewAt: number; reviewLines: ReadonlyMap<string, { at: number | null; said: string | null }>; uiAt: number; ui: { at: number; line: string; said: string }[] }
export const REVIEW_LINES: readonly string[]
export function namesSeat(text: string): boolean
export function isReadByNobody(said: string): boolean
export function asksWithoutRow(askNumbers: readonly number[], report: GoodReport): number[]
export function reportProblems(report: GoodReport, askNumbers: readonly number[]): string[]
export function hasGates(report: GoodReport): boolean
export function isSameCommit(a: string, b: string): boolean
export function gatesHeld(plan: Plan, report: GoodReport): { rows: (GateRow & { gate: Gate | null })[]; missing: Gate[] }
export function gatesWithoutRow(plan: Plan, report: GoodReport): string[]
/** `at` is counted from 0. */
export function gatesUnreadIn(rows: string[]): { at: number; said: string }[]
export function itemsIn(text: string): number[]
export function reportSummary(report: GoodReport): ReportSummary
export function isClosed(plan: Plan, report: Report | null): boolean
export function isOver(plan: Plan, report: Report | null): boolean
export function isToLand(plan: Plan): boolean
export type Track = { upstream: string | null; ahead: number; behind: number; isGone: boolean }
export function ownersLines(main: string, live: string): string[]
export function landingState(main: Plan | null, live: Plan | null, report: Report | null, track: Track | null): 'land' | 'pull request' | null
export type Removable = { piece: string; folder: string; branch: string }
export function toRemove(worktrees: readonly { folder: string; branch: string | null }[], landed: Iterable<string>): Removable[]
export function planOrder(plans: PlanEntry[]): string[]
export function isInFlight(plan: Plan, report: Report | null, hasNote: boolean): boolean
export const WORK_FOLDER: string
export const PLANS_FOLDER: string
export type Choice = { n: number; name: string }
export function choicesOf(text: string): Choice[]
export type NoteName = { folder: string | null; name: string; isEnd: boolean }
export function noteNames(text: string): NoteName[]
export function namesNote(text: string, path: string): boolean
export function namedNote<T extends { path: string; mtimeMs: number }>(fresh: readonly T[], names: readonly NoteName[]): T | null
/** A handoff note as the folders show it: `name` its plan's title, else its piece's name. */
export type NoteEntry = { path: string; mtimeMs: number; name: string; plan: string | null; isQuestions: boolean }
export function notesIn(listings: readonly Listed[], plans: Readonly<Record<string, { title: string; isOver: boolean }>>): NoteEntry[]
export function folderKey(path: string): string
/** The path of `path` from the checkout at `root`; null outside it and in a worktree inside it. */
export function insideOf(path: string, root: string): string | null
export function withDrive(path: string, root: string): string
export type Where = { folder: string | null; branch: string | null; isDetached: boolean; commit: string | null }
export function whereOf(text: string | null | undefined): Where
/** Where a note belongs: here, to another folder or branch, null being a detached head, or nobody can say. */
export type NoteStands = { kind: 'here' } | { kind: 'folder'; folder: string } | { kind: 'branch'; branch: string | null; now: string | null } | { kind: 'unknown' }
export function noteStands(seen: { where: Where; plan: { branch: string | null; folder: string | null } | null; root: string; branch: string | null | undefined; worktrees: number }): NoteStands
export type NextPrompt = { text: string; isCode: boolean }
export function nextPrompt(answer: string): NextPrompt | null
export function hasForm(prompt: { text: string; isCode: boolean }): boolean
export function promptForm(prompt: NextPrompt, root: string): { kind: 'plan' | 'build'; path: string } | { kind: 'copy' } | null
