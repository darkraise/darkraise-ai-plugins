import type { CockpitAgents, CockpitWaiting } from '../../types'

export type Agents = CockpitAgents
export type Use = { input: number; cached: number; output: number }
export type AgentTotals = { count: number; types: CockpitAgents['types']; total: Use; running: CockpitAgents['running'] }
/** Something that runs: a shell, an agent, or what else the engine names. */
export type Work = { kind: string; name: string; since: number }

export const NO_AGENTS: Agents
export function agentsFrom(value: unknown): Agents
export function addAgent(agents: Agents, agent: { id: string; type: string; description: string; startedAt: number; isResumed?: boolean; isWorkflow?: boolean }): Agents
export function addUse(agents: Agents, id: string, use: Use, type?: string): Agents
export function endAgent(agents: Agents, id: string): Agents
export function keepRunning(agents: Agents, list: readonly { id: string; status: string }[], askedAt: number): Agents
export function agentTotals(agents: Agents): AgentTotals
export function nameOf(text: string): string
export function agentName(agent: { type: string; description?: string }): string
export function isJudge(agent: { type: string }): boolean
export function readingJudge(agents: Agents, now: number): CockpitAgents['running'][number] | null
export function plainPath(path: string): string
export function isHeldFile(path: string, root: string): boolean
export function readingWords(judge: { type: string }): string
export function shellName(run: { description?: string; command?: string }): string
/** A background command of this conversation or run, as it is listed at a hand-off (plan 2026-12-20-1946-cockpit-bugs, D7). */
export type Leftover = { id: string; name: string; since: number }
export type Settled<T extends Leftover = Leftover> = { kept: (T & { why: string })[]; stopped: T[]; unknown: string[] }
export function leftoverText(work: readonly Leftover[], now: number): string
export function settleLeftover<T extends Leftover>(work: readonly T[], answer: string, before?: string): Settled<T>
export function leftoverRows(settled: Settled): string[]
export function waitAge(ms: number): string
export function waitingOf(seen: { isTurnLive: boolean; isAsking: boolean; open: readonly Work[]; left: readonly Work[]; running: CockpitAgents['running']; kept?: number }, now: number): CockpitWaiting | null
export function shellsOf(seen: { work: readonly Work[]; open: readonly Work[] }, now: number): Work[]
export const MOST_WAKES: number
export function idleStep(seen: { work: readonly Work[]; cache: { ttl: string; expiresAt?: number } | null | undefined; count: number; isAsked: boolean }, now: number): { act: 'wake' | 'handoff'; at: number } | null
export function workWords(work: readonly { kind: string }[]): string
export function wakeText(work: readonly Work[], idleMs: number): string
export function asksOwner(answer: string): boolean
export function asksAbove(answer: string): boolean
export function awayText(idleMs: number, isDialog: boolean): string
/** A background task, as classic.Stop lists it. */
export type Task = { type: string; description?: string; command?: string; server?: string; tool?: string }
export function isWatch(task: Task): boolean
export function watchText(watches: readonly Task[]): string | null
/** A Claude session as claude agents --json lists it; `id` is its short id. */
export type Listed = { id: string; sessionId: string; kind: string; status: string; cwd: string }
export function sessionsIn(agentsJson: string | readonly unknown[], folder: string): Listed[]
