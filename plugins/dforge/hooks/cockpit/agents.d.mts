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
export function waitAge(ms: number): string
export function waitingOf(seen: { isTurnLive: boolean; isAsking: boolean; open: readonly Work[]; left: readonly Work[]; running: CockpitAgents['running']; kept?: number }, now: number): CockpitWaiting | null
export const MOST_WAKES: number
export function wakeAt(seen: { work: readonly Work[]; cache: { ttl: string; expiresAt?: number } | null | undefined; count: number }, now: number): number | null
export function wakeText(work: readonly Work[], idleMs: number): string
