import type { IconsOfSet } from './icons.mjs'
import { kTokens, runsWidth } from './meter.mjs'
import { paint } from './palette.mjs'
import type { Glance } from './status.mjs'
import type { Run } from './view.mjs'

// How the desktop app draws the rows of view.mjs: the terminal's words in the
// app's own elements, by what a run says it is, its `kind` (plan
// 2026-12-23-0011-cockpit-desktop, D1). Blanks that hold words apart in the
// terminal are the layout's here, since the app writes in a proportional font.

/** How high a bar is, and a rule, in rows. */
const BAR = 0.3
const RULE = 0.05
const percent = (share: number): number => Math.round(Math.min(1, Math.max(0, share)) * 100)

/** One run in the theme's colours: dim is one of them, a filled chip is coloured words, and a colour that is no key of the theme's (the account's own) is left out. */
export function appRun({ Text, palette }: any, key: string, one: Run) {
  const color = one.on ?? one.color ?? (one.dim ? 'gray' : undefined)
  return (
    <Text key={key} color={color === undefined ? undefined : palette[color]} weight={one.bold ? 'semibold' : undefined}>
      {one.text.replace(/ {2,}$/, '')}
    </Text>
  )
}

/** The runs in the pieces that two blanks or more hold apart, those blanks left out; a button is a piece of its own, and what is padded to a column. */
function piecesOf(runs: readonly Run[]): Run[][] {
  const pieces: Run[][] = [[]]
  const last = () => pieces[pieces.length - 1]!
  for (const one of runs) {
    if (one.button !== undefined || one.kind === 'column') {
      pieces.push([one], [])
      continue
    }
    one.text.split(/ {2,}/).forEach((words, index) => {
      if (index > 0) pieces.push([])
      const text = last().length === 0 ? words.trimStart() : words
      if (text !== '') last().push({ ...one, text })
    })
  }
  return pieces.filter(piece => piece.length > 0)
}

/** A bar as two Boxes, its mark a third over them. */
function appBar({ Box, palette }: any, key: string, runs: readonly Run[]) {
  const { share = 0, mark } = runs[0]!
  const color = runs.find(one => one.text.startsWith('▰'))?.color
  return (
    <Box key={`${key}-bar`} flexGrow={1} flexShrink={1} height={BAR} backgroundColor={palette.track}>
      <Box key={`${key}-bar-on`} width={`${percent(share)}%`} height={BAR} backgroundColor={paint(palette, color)} />
      {mark !== undefined && (
        <Box key={`${key}-bar-at`} position="absolute" top={0} left={0} width={`${percent(mark)}%`} height={BAR} flexDirection="row" justifyContent="flex-end">
          <Box key={`${key}-bar-mark`} width={BAR} height={BAR} backgroundColor={palette.yellow} />
        </Box>
      )}
    </Box>
  )
}

/** A bar split by kinds: a Box each, their percents rounded so that together they fill it. */
function appStack({ Box, palette }: any, key: string, row: readonly Run[]) {
  let sum = 0
  return (
    <Box key={key} flexDirection="row" height={BAR}>
      {row.map((one, index) => {
        const from = percent(sum)
        sum += one.share ?? 0
        return <Box key={`${key}-kind-${index}`} width={`${percent(sum) - from}%`} height={BAR} backgroundColor={paint(palette, one.color)} />
      })}
    </Box>
  )
}

/** One row of the view with the app's elements; `drawButton` draws a run that is a button. */
export function appRow(table: any, key: string, row: readonly Run[], drawButton: (one: Run) => unknown) {
  const { Box, Text } = table
  const kinds = row.map(one => one.kind)
  // In one piece, so that what is selected has no break of ours in it.
  if (kinds.includes('line')) return <Box key={key}><Text key={`${key}-line`} color={paint(table.palette, row[0]!.color)} wrap="wrap">{row[0]!.text}</Text></Box>
  if (kinds.includes('rule')) return <Box key={key} height={RULE} backgroundColor={table.palette.track} />
  if (kinds.includes('stack')) return appStack(table, key, row)
  const words = (part: string, runs: readonly Run[], size?: string) => (
    <Text key={`${part}-words`} size={size} wrap="truncate-end">
      {runs.map((one, index) => appRun(table, `${part}-${index}`, one))}
    </Text>
  )

  const at = kinds.indexOf('bar')
  if (at >= 0) {
    // What stands before and behind it takes the cells that it has in the terminal, so that the bars of a card begin and end on one line.
    const side = (name: string, runs: readonly Run[], justifyContent: string) =>
      runs.length > 0 && (
        <Box key={`${key}-${name}`} minWidth={runsWidth(runs)} flexShrink={0} flexDirection="row" justifyContent={justifyContent}>
          {words(`${key}-${name}`, piecesOf(runs).flat())}
        </Box>
      )
    return (
      <Box key={key} flexDirection="row" alignItems="center">
        {side('label', row.slice(0, at), 'flex-start')}
        {appBar(table, key, row.filter(one => one.kind === 'bar'))}
        {side('figure', row.slice(at).filter(one => one.kind !== 'bar'), 'flex-end')}
      </Box>
    )
  }

  const gap = kinds.indexOf('gap')
  const [left, right] = gap < 0 ? [row, []] : [row.slice(0, gap), row.slice(gap + 1)]
  const indent = /^ */.exec(left.map(one => one.text).join(''))![0].length
  const side = (name: string, runs: readonly Run[], flexShrink: number, size?: string) =>
    piecesOf(runs).map((piece, index) => {
      const [one] = piece as [Run]
      const part = `${key}-${name}-${index}`
      // One of a column takes the cells that it has in the terminal.
      const box = one.kind === 'column' ? { width: runsWidth([one]), flexShrink: 0 } : { flexShrink }
      if (one.button !== undefined) return one.kind === 'column' ? <Box key={part} {...box}>{drawButton(one)}</Box> : drawButton(one)
      return (
        <Box key={part} {...box}>
          {words(part, piece, size)}
        </Box>
      )
    })
  // What stands behind the name of its row begins where the rows under it do, at the end of the name's column.
  const isNamed = left[0]?.kind === 'column' && left[0].button === undefined
  return (
    <Box key={key} flexDirection="row" justifyContent="space-between" alignItems="center" columnGap="sm" paddingLeft={indent === 0 ? undefined : indent}>
      <Box key={`${key}-left`} flexDirection="row" alignItems="center" columnGap={isNamed ? undefined : 'sm'} flexGrow={1} flexShrink={1}>
        {isNamed ? side('name', left.slice(0, 1), 0) : side('left', left, 1)}
        {isNamed && (
          <Box key={`${key}-named`} flexDirection="row" alignItems="center" columnGap="sm" flexShrink={1}>
            {side('left', left.slice(1), 1)}
          </Box>
        )}
      </Box>
      {right.length > 0 && (
        <Box key={`${key}-right`} flexDirection="row" alignItems="center" columnGap="sm" flexShrink={0}>
          {side('right', right, 0, right.every(one => one.dim) ? 'footnote' : undefined)}
        </Box>
      )}
    </Box>
  )
}

/** The minimized pane (D7): the plan with how far it is, how it stands, and the context; without a plan what `glanceOf` says in its place. No buttons: a click may not reach them. */
export function appWidget(table: any, { title, figure, state, says, context }: Glance, ic: IconsOfSet) {
  const { Box, Progress, Text } = table
  const row = (key: string, ...runs: Run[]) => (
    <Box key={key}>
      <Text key={`${key}-words`} wrap="truncate-end">{runs.map((one, index) => appRun(table, `${key}-${index}`, one))}</Text>
    </Box>
  )
  const size = context === null ? null : context.tokens === null ? 'no reading yet' : `${kTokens(context.tokens)}${context.line === null ? '' : ` of ${kTokens(context.line)}`}`
  return (
    <Box key="widget" flexDirection="column" paddingX="md" paddingY="sm" gap="xs">
      {title !== null && figure === null && row('widget-plan', { text: title, bold: true })}
      {title !== null && figure !== null && <Progress key="widget-progress" label={title} value={figure.done} max={figure.of} valueText={`${figure.done} of ${figure.of}`} color={table.palette.blue} />}
      {state !== null && row('widget-state', { text: `${state.icon === '▸' ? state.icon : ic(state.icon)} ${state.words}`, ...state.look })}
      {says !== null && row('widget-says', { text: says.words, ...says.look })}
      {size !== null && row('widget-context', { text: 'Context ', dim: true }, { text: size })}
    </Box>
  )
}
