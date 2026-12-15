// Types for account.mjs, ported from dflow's hooks/hud/account.d.mts.
import type { Run } from './meter.mjs'

export type Account = {
  isRead: boolean
  hasLogin: boolean
  email: string | null
  plan: string | null
  name: string | null
  organization: string | null
  role: string | null
  billing: string | null
  key: string
  color: string
}
export type RemoteClient = { surface: string }

export function accountKey(configDir: string, home: string): string
export function accountColor(key: string): string
export function billingLabel(billing: string | null | undefined): string | null
export function modelName(id: string, isShort?: boolean): string
export function deviceName(surface: string): string
export function remoteRuns(clients: readonly RemoteClient[], setting: string | null): Run[]
export function accountFrom(claudeJson: unknown, configDir: string, home: string): Account
