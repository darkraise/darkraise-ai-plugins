// Types for account.mjs.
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

export function accountKey(configDir: string, home: string): string
export const ACCOUNT_COLORS: readonly string[]
export function accountColor(key: string): string
export function billingLabel(billing: string | null | undefined): string | null
export function modelName(id: string, isShort?: boolean): string
export type Effort = string | number
export function effortValue(value: unknown): Effort | null
export function effortText(effort: Effort): string
export function startEffort(settings: unknown, model: string | null | undefined): Effort | null
export function accountFrom(claudeJson: unknown, configDir: string, home: string): Account
