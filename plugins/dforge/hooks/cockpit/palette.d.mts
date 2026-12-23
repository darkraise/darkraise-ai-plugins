export type Palette = Readonly<Record<string, string>>
export const PALETTES: Readonly<{ dark: Palette; light: Palette }>
export const APP: Palette
export function paletteFor(theme: string | null | undefined): Palette
export function paint(palette: Palette, color: string | undefined): string | undefined
