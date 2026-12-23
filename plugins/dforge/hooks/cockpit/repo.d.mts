// Types for repo.mjs.
import type { SessionRepo, VcsDetectResult, VcsStatusResult } from 'claude-code'

export type ChangeState = 'conflict' | 'modified' | 'added' | 'deleted' | 'untracked'
export type RepoReading = {
  name: string
  /** The folder of the checkout, null when the engine names none. */
  path?: string | null
  branch?: string | null
  revision?: string | null
  unpublished?: number
  counts?: Record<ChangeState, number>
  track?: Track | null
  fetch?: Fetch | null
}
export type Track = { upstream: string | null; ahead: number; behind: number; isGone: boolean }
export type FetchFailure = { at: number; words: string }
export type Fetch = { goodAt: number | null; failedAt: number | null; busyAt: number | null; isRunning: boolean; own?: FetchFailure }
export type FileStat = { mtimeMs: number; size: number } | null
export type RepoState = 'reading' | 'none' | 'untrusted' | null

export const CHANGE_STATES: ChangeState[]
export function repoName(remote: string | null | undefined, root: string): string
export function repoFrom(
  repo: SessionRepo | null,
  detect: VcsDetectResult | { unknown: string } | undefined,
  status: VcsStatusResult | undefined,
  track?: Track | null,
  fetch?: Fetch | null,
): { repo: RepoReading | null; state: RepoState }
export function trackFrom(stdout: string | null | undefined): Track
export const UNLANDED_FORMAT: string
export function unlandedFrom(stdout: string | null | undefined): { branch: string; tip: string; folder: string | null }[]
export function unreadArgs(read: string, tip: string, into: string): string[]
export function committedArgs(tip: string, into: string, since: string | null): string[]
export function committedFrom(stdout: string): string[]
export const SEES_ALL: readonly string[]
export const LOOSE_FILES: readonly string[]
export function statusFrom(stdout: string | null | undefined): { status: { path: string; state: 'untracked' | 'changed' }[]; ignored: string[] }
export const NAMED: number
export function ignoredIn(names: readonly string[]): { made: string[]; named: string[]; more: { folder: string; count: number }[] }
export function gitDirOf(dotGitText: string | null | undefined, root: string): string | null
export function fetchHeadPaths(dotGit: { gitdir: string; commondir: string | null; worktrees: string[] }): { common: string; paths: string[] }
export function fetchFrom(
  stats: FileStat[],
  kept: number | null | undefined,
  own: { isRunning: boolean; failure: FetchFailure | null } | null,
  now: number,
  shown?: Fetch | null,
): Fetch
export const FETCH_TIMEOUT_MS: number
export function fetchWords(result: { stderr: string; exitCode: number | null } | { rejectedAfterMs: number }, askpass: string | null): string
