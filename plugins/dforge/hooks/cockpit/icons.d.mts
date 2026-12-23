// Types for icons.mjs.
export type IconSet = 'picture' | 'nerd' | 'plain'
export type IconName =
  | 'account' | 'context' | 'shells' | 'watch' | 'agents' | 'plans' | 'repo'
  | 'run' | 'wait' | 'effort' | 'remote' | 'branch' | 'design' | 'path' | 'gate' | 'tree' | 'note' | 'defer' | 'land' | 'need' | 'ok' | 'bad' | 'cache'
export type IconsOfSet = (name: IconName) => string
export const SETS: readonly IconSet[]
export const ICONS: Readonly<Record<IconName, readonly [picture: string, nerd: string, plain: string, meaning: string]>>
export function iconsOf(set?: IconSet): IconsOfSet
export function setOn(isDesktop: boolean, set?: IconSet): IconSet
