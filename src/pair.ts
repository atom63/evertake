import type { Page } from 'playwright'
import { type Box, escape, even, lightness, place } from './draw.ts'
import { type Format, type Look, lookBase, type LookLayout, STAGES } from './look.ts'

/**
 * A comparison set in a look: two windows in the room the look gives one, a label (and code card) with each, and the
 * headline. A look needs no code for this: the windows are its `.window`s, the words take its captions' face and
 * colour, and the captions or the headline go where its captions go. It can restyle `.note`, `.label`, `.code` and
 * `.headline` in its `css`, and set `--mark` and `--on-mark`, the colours of the side that is right.
 */

/** Sizes in stage pixels: the label's type, the headline's, the room between two windows. */
const SIZES: Record<Format, { label: number; headline: number; gap: number }> = {
  wide: { label: 28, headline: 34, gap: 60 },
  square: { label: 32, headline: 38, gap: 56 },
  tall: { label: 32, headline: 40, gap: 52 },
}
const LABEL_HEIGHT = 1.7
const CODE_SIZE = 0.8
const CODE_LINE = 1.5
/** Between a window and its label, a label and its code. */
const SPACE = 0.9
/** The least room between two frames a look draws round its windows. */
const FRAME_GAP = 16
/** Side by side reads best, so a stack has to give clearly larger windows. */
const STACK_GAIN = 1.15
/** The least room at the stage's sides, of its width. */
const MARGIN = 0.075

export interface PairNote {
  label: string
  verdict?: 'bad' | 'good'
  /** The after side: its label is filled. */
  after?: boolean
  code?: string
}

export interface PairLayout extends LookLayout {
  /** Before and after, in output pixels, even. */
  windows: [Box, Box]
  stacked: boolean
  /** Each side's label and code, in stage pixels. */
  notes: [Box, Box]
  /** The headline when it isn't set as the caption, in stage pixels. */
  headline?: Box
  /** How far in from the headline's box the windows start: `--inset`, for a look that sets its words left. */
  inset: number
}

const around = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

/** Places two pages of one shape in a look, side by side, or stacked where that makes them clearly larger. */
export function pairLayout(
  look: Look,
  options: {
    format: Format
    /** The video's width. */
    width: number
    /** A page's width over its height. */
    ratio: number
    /** Something goes where the look sets its captions; without it the windows take that room too. */
    captions: boolean
    /** The headline has a line of its own over the windows. */
    headline: boolean
    /** Lines in the longer code card, 0 for none. */
    codeLines: number
  }
): PairLayout {
  const { format, ratio } = options
  const stage = STAGES[format]
  const spec = look.formats[format]
  const { outset = 0 } = spec
  const size = SIZES[format]
  const room = options.captions ? { ...spec.window } : around(spec.window, spec.captions)
  // Two windows need the width more than one does: up to the stage's margins, unless the words stand beside them.
  const { window, captions } = spec
  const beside = captions.x >= window.x + window.width || captions.x + captions.width <= window.x
  if (!(beside && options.captions)) {
    // A frame keeps the margin it has round one window, also where the captions' box is wider.
    room.x = Math.min(outset ? spec.window.x : room.x, stage.width * MARGIN)
    room.width = stage.width - room.x * 2
  }
  // A window that runs to the stage's top leaves a headline no margin of its own.
  const rim = options.headline ? Math.max(0, size.gap * 0.6 - room.y) : 0
  room.y += rim
  room.height -= rim
  // A look's own frame round a window counts as window.
  const space = outset + size.label * SPACE
  const code = options.codeLines
    ? size.label * SPACE + (options.codeLines * CODE_LINE + 1.6) * size.label * CODE_SIZE
    : 0
  const note = space + size.label * LABEL_HEIGHT + code
  const between = { x: Math.max(size.gap, outset * 2 + FRAME_GAP), y: size.gap + outset }
  const headline = options.headline ? size.headline * 1.3 : 0
  const headroom = headline ? headline + size.gap * 0.6 + outset : 0
  const height = room.height - headroom
  const across = Math.min((room.width - between.x) / 2, (height - note) * ratio)
  const over = Math.min(room.width, ((height - between.y) / 2 - note) * ratio)
  const stacked = over > across * STACK_GAIN
  const w = stacked ? over : across
  if (w < stage.width * 0.13)
    throw new Error('no room for the two pages in this look: shorten the code cards or change the panel')
  const h = w / ratio
  const cell = h + note
  const block = stacked ? cell * 2 + between.y : cell
  const top = room.y + headroom + (height - block) * (look.grounded ? 1 : 0.5)
  // On a grounded look the windows keep to the edges its headline is set to.
  const gap = look.grounded ? room.width - w * 2 : between.x
  const left = look.grounded ? room.x : room.x + (room.width - (stacked ? w : w * 2 + gap)) / 2
  const base = lookBase(look, format, options.width, options.captions)
  const { scale } = base
  // A grounded look's windows stand on the bottom edge, so their labels go over them.
  const page = { width: even(w * scale), height: even(h * scale) }
  const floor = base.size.height - page.height
  const sides = [0, 1].map(i => {
    const x = left + (stacked ? 0 : i * (w + gap))
    const y = top + (stacked ? i * (cell + between.y) : 0)
    // The one on the edge meets it exactly, whatever the rounding.
    const onEdge = look.grounded && (i === 1 || !stacked)
    return {
      window: { ...page, x: even(x * scale), y: onEdge ? floor : even((y + (look.grounded ? note : 0)) * scale) },
      note: { x, y: look.grounded ? y : y + h + space, width: w, height: note - space },
    }
  })
  return {
    ...base,
    content: around(sides[0].window, sides[1].window),
    windows: [sides[0].window, sides[1].window],
    stacked,
    notes: [sides[0].note, sides[1].note],
    headline: headline
      ? { x: room.x, y: top - headroom, width: room.width, height: headline }
      : undefined,
    inset: left - room.x,
    corners: `${Math.round(spec.radius * 0.8)}px`,
  }
}

/** How the words look unless a look's own `css` says otherwise. */
export function pairCss(format: Format) {
  const { label, headline } = SIZES[format]
  return `
    .note, .headline { box-sizing: border-box; position: absolute; display: flex; color: var(--words); font-family: var(--words-font); white-space: nowrap; }
    .note { flex-direction: column; align-items: center; gap: ${label * SPACE}px; }
    .label { display: flex; align-items: center; gap: .5em; height: ${label * LABEL_HEIGHT}px; font-size: ${label}px; font-weight: 600;
      line-height: 1; letter-spacing: -.01em; }
    .label[data-pill] { padding: 0 .75em; border-radius: 99px; background: color-mix(in srgb, var(--words) 12%, transparent); }
    .label .icon { width: 1.35em; height: 1.35em; border-radius: 50%; display: grid; place-items: center;
      background: color-mix(in srgb, var(--words) 16%, transparent); }
    .label .icon svg { width: .8em; height: .8em; }
    .label[data-pill=after], .label[data-verdict=good] .icon { background: var(--mark, var(--words)); color: var(--on-mark, var(--ground)); }
    .code { margin: 0; padding: .8em 1.1em; border-radius: .7em; background: color-mix(in srgb, var(--words) 8%, transparent);
      font: 450 ${label * CODE_SIZE}px/${CODE_LINE} 'Geist Mono', ui-monospace, monospace; text-align: left; white-space: pre; }
    .code span { opacity: .72; }
    .code .add { opacity: 1; font-weight: 650; color: var(--mark-text, var(--words)); }
    .headline { align-items: center; justify-content: center; font-size: ${headline}px; font-weight: 600; letter-spacing: -.015em; }
    .headline[data-prompt] { font-family: 'Geist Mono', ui-monospace, monospace; font-weight: 500; font-size: ${headline * 0.86}px; letter-spacing: -.01em; }
    .headline i { font-style: normal; opacity: .55; }
    .headline b { font-weight: 650; color: var(--mark-text, var(--words)); }`
}

const ICONS = {
  bad: '<svg viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  good: '<svg viewBox="0 0 10 10"><path d="M1.8 5.2l2.2 2.2 4.2-4.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}

/** A side's label, with its mark, and its code card. */
export const noteHtml = ({ label, verdict, after, code }: PairNote) => {
  const kind = verdict ? `data-verdict="${verdict}"` : `data-pill="${after ? 'after' : 'before'}"`
  const icon = verdict ? `<span class="icon">${ICONS[verdict]}</span>` : ''
  const lines = code?.split('\n').map(line =>
    line.startsWith('+ ')
      ? `<span class="add">  ${escape(line.slice(2))}</span>`
      : `<span>${escape(line)}</span>`
  )
  return `<div class="label" ${kind}>${icon}<span>${escape(label)}</span></div>${
    lines ? `<pre class="code">${lines.join('\n')}</pre>` : ''
  }`
}

/** The headline's words. `prompt` sets them as a command line, a first word starting with `/` marked. */
export function headlineHtml(headline: string, prompt: boolean) {
  if (!prompt) return `<span>${escape(headline)}</span>`
  const [, command, rest] = /^(?:>\s*)?(\/[^ ]*)?(.*)$/s.exec(headline)!
  return `<span><i>&gt; </i>${command ? `<b>${escape(command)}</b>` : ''}${escape(rest)}</span>`
}

/** The labels, code cards and headline of a comparison. */
export function pairHtml(layout: PairLayout, notes: PairNote[], headline: string, prompt: boolean) {
  const sides = notes.map((note, i) => `<div class="note" style="${place(layout.notes[i])}">${noteHtml(note)}</div>`)
  if (layout.headline)
    sides.push(
      `<div class="headline"${prompt ? ' data-prompt' : ''} style="${place(layout.headline)};--inset:${layout.inset}px">${headlineHtml(headline, prompt)}</div>`
    )
  return sides.join('')
}

/** Gives the words the captions' face and colour, and sets a line that is too long for its window smaller. */
export async function dressPair(page: Page) {
  const color = await page.evaluate(() => getComputedStyle(document.querySelector('.captions')!).color)
  const ground = (await page.evaluate(lightness, color)) > 0.6 ? '#101112' : '#fff'
  const misfit = await page.evaluate(
    ([color, ground]) => {
      const main = document.querySelector<HTMLElement>('main')!
      main.style.setProperty('--words', color)
      main.style.setProperty('--words-font', getComputedStyle(document.querySelector('.captions')!).fontFamily)
      main.style.setProperty('--ground', ground)
      for (const box of document.querySelectorAll<HTMLElement>('.note, .headline'))
        for (const line of box.children as HTMLCollectionOf<HTMLElement>) {
          const room = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft)
          const fit = room / Math.max(line.offsetWidth, line.scrollWidth)
          if (fit >= 1) continue
          if (fit < 0.6) return line.textContent
          line.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(line).fontSize) * fit * 10) / 10}px`
        }
      return ''
    },
    [color, ground]
  )
  if (misfit) throw new Error(`"${misfit}" is too long for its place in the look, so cut the words`)
}
