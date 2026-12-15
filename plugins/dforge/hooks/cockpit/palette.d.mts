export type Palette = Readonly<Record<string, string>>
export const PALETTES: Readonly<{ dark: Palette; light: Palette }>
export function paletteFor(theme: string | null | undefined): Palette
export function inkOn(palette: Palette, color: string): string
export function paint(palette: Palette, color: string | undefined): string | undefined
