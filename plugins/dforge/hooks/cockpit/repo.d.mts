// Types for repo.mjs.
import type { SessionRepo, VcsDetectResult, VcsStatusResult } from 'claude-code'

export type ChangeState = 'conflict' | 'modified' | 'added' | 'deleted' | 'untracked'
export type RepoReading = {
  name: string
  branch?: string | null
  revision?: string | null
  unpublished?: number
  counts?: Record<ChangeState, number>
}
export type RepoState = 'reading' | 'none' | 'untrusted' | null

export const CHANGE_STATES: ChangeState[]
export function repoName(remote: string | null | undefined, root: string): string
export function repoFrom(
  repo: SessionRepo | null,
  detect: VcsDetectResult | { unknown: string } | undefined,
  status: VcsStatusResult | undefined,
): { repo: RepoReading | null; state: RepoState }
