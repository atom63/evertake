import { readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { BrowserContext, Page } from 'playwright'
import type { CaptionCue } from './captions.ts'
import type { CursorOptions } from './cursor.ts'
import { type Box, clamp, escape, even, lightness, onPage, painted, place, scaled, type Size } from './draw.ts'
import { type Graph, writePictureList } from './ffmpeg.ts'
import type { KeyStyle } from './keys.ts'

/**
 * Looks: what a finished video looks like around the page. A look is one file of data, HTML and CSS: where the
 * window and the captions sit in each format, what is drawn behind them, and how a caption's type is set and
 * enters. The engine below does the rest (page size, colours, timing, fitting, drawing, ffmpeg), so a new look is a
 * new file in `src/looks/` and a line in its table, or an entry in a project's own `looks`.
 */

/** 16:9, 1:1 and 9:16. */
export type Format = 'wide' | 'square' | 'tall'

/** The stage each format is designed on, in pixels; the video may be any size of the same shape. */
export const STAGES: Record<Format, Size> = {
  wide: { width: 1920, height: 1080 },
  square: { width: 1440, height: 1440 },
  tall: { width: 1080, height: 1920 },
}

export type { Box }

/** Where a look puts things in one format, in stage pixels. */
export interface LookFormat {
  window: Box
  /** The page's width in CSS pixels; its height follows the window, so the page fills it with nothing cut off. */
  page: number
  /** Where captions go. Keep it clear of the window. Type that doesn't fit is set smaller, down to about half. */
  captions: Box
  /** The window's corners. */
  radius: number
  /** How far the look draws a frame past the window, so a comparison keeps its words and windows clear of it. */
  outset?: number
}

export interface LookFont {
  family: string
  /** A woff2 file. */
  file: string
}

/** What `css` and `ground` can build on. The same boxes are in CSS as `--x`, `--y`, `--w`, `--h` and `--r`. */
export interface LookContext {
  format: Format
  stage: Size
  /** The window, or the box around both in a comparison. */
  window: Box
  /** Each window: one, or a comparison's before and after. */
  windows: Box[]
  /** The page's size in CSS pixels. */
  page: Size
  /** The video has captions. */
  words: boolean
}

export interface Look {
  /** One line, for `evertake looks` and the docs. */
  about: string
  formats: Record<Format, LookFormat>
  /** The accent when the project gives none. In CSS as `--accent`; `body[data-pale]` marks a light one. */
  accent: string
  /** Bundled families by name (`BUNDLED_FONTS`), or your own files. */
  fonts?: (string | LookFont)[]
  /** The window stands on the stage's bottom edge, with square corners there. */
  grounded?: boolean
  /**
   * Every caption is on screen from the start, as a list, and the current one is marked. `stack`: they share one
   * place and fade into each other, so the look can draw something beside them that holds still.
   */
  list?: boolean | 'stack'
  /**
   * The styles. A caption is `.caption > (u > i) + b + em`: a bar, the title and the detail. It fills the
   * `captions` box. Write its entrance as ordinary CSS animations on it or its parts: the engine plays them from
   * the moment the caption starts, and fades it out at its end. Sizes in `em` follow `.captions`, whose `font-size`
   * must be `calc(<size> * var(--fit))`. In a `list`, `--on` goes 0 → 1 while a caption is current and `--done`
   * runs 0 → 1 over its time; `--time` runs 0 → 1 over the whole video. A `stack` is measured against each
   * `.caption`'s own box, so give that a size.
   *
   * Each caption has its number in `data-n` (`01`, or the project's own `number`). `.captions[data-single]` marks a
   * video with one caption and no number of its own, where a "01" says nothing.
   *
   * A comparison has two `.window`s, so style that class rather than one place, and its words need nothing: see
   * `src/pair.ts` for the classes and colours a look can change.
   */
  css: (context: LookContext) => string
  /** HTML behind the window. */
  ground?: (context: LookContext) => string
  /** Cursor settings that suit it (a light cursor on a dark ground), under the project's own. A function gets the accent. */
  cursor?: CursorOptions | ((accent: string) => CursorOptions)
  /** The keycaps' colours and type. */
  keys?: Partial<KeyStyle>
}

export interface LookOptions {
  name: string
  /** The product's brand colour (any CSS colour): the look builds its ground and highlights from it. */
  accent?: string
  /**
   * The page's width in CSS pixels, over the look's: a narrower page makes the app's UI larger in the same window. One
   * number for every format, or one for each (`wide` 16:9, `square` 1:1, `tall` 9:16).
   */
  page?: number | Partial<Record<Format, number>>
  /** The number a look that numbers its captions (`block`) shows in their place, 0 to 99: which take or part this is. */
  number?: number
}

/** A look picked and coloured: what `Director.encode` draws. */
export interface ResolvedLook {
  name: string
  look: Look
  accent: string
  number?: number
  /** The video's format. Default the one nearest the page's shape. */
  format?: Format
}

/**
 * Names that are gone, and the look each one gives now, so configs that have them keep working. `edge` is `glass`
 * renamed; `daylight` and `backlight` replaced `aura` and `night`.
 */
const RENAMED: Record<string, string> = { glass: 'edge', aura: 'daylight', night: 'backlight' }

/** The look a config or a flag names, with its colour and page width. */
export function resolveLook(
  value: string | LookOptions,
  looks: Record<string, Look>,
  format?: Format
): ResolvedLook {
  const { name: given, accent, page, number }: LookOptions = typeof value === 'string' ? { name: value } : value
  // A project's own look may have the old name: it wins.
  const name = Object.hasOwn(RENAMED, given) && !Object.hasOwn(looks, given) ? RENAMED[given] : given
  if (!Object.hasOwn(looks, name)) throw new Error(`unknown look "${name}": use ${Object.keys(looks).join(', ')}`)
  if (number !== undefined && !(Number.isInteger(number) && number >= 0 && number <= 99))
    throw new Error(`look number: ${number} is not a whole number from 0 to 99`)
  const look = withPage(looks[name], page)
  return { name, look, accent: accent ?? look.accent, number, format }
}

/** The look with other page widths. */
function withPage(look: Look, page: LookOptions['page']): Look {
  if (page === undefined) return look
  const formats = { ...look.formats }
  const widths = typeof page === 'number' ? { wide: page, square: page, tall: page } : page
  for (const [format, width] of Object.entries(widths)) {
    if (!Object.hasOwn(formats, format))
      throw new Error(`look page: unknown format "${format}"; use ${Object.keys(formats).join(', ')}`)
    if (width === undefined) continue
    if (!(Number.isInteger(width) && width >= 280 && width <= 3000))
      throw new Error(`look page: ${width} is not a page width in CSS pixels, a whole number from 280 to 3000`)
    formats[format as Format] = { ...formats[format as Format], page: width }
  }
  return { ...look, formats }
}

/** The format nearest a page's shape. */
export function formatOf(page: Size): Format {
  const ratio = page.width / page.height
  return ratio > 1.2 ? 'wide' : ratio < 0.8 ? 'tall' : 'square'
}

/** The page that fills a look's window. */
export function lookPage(look: Look, format: Format) {
  const { window, page } = look.formats[format]
  return { width: page, height: Math.round((page * window.height) / window.width) }
}

export interface LookLayout {
  format: Format
  /** The video's size, even. */
  size: Size
  /** Output pixels per stage pixel. */
  scale: number
  /** The window in output pixels, even. */
  content: Box
  /** A comparison's two windows in output pixels, even; `content` is the box around them. */
  windows?: Box[]
  /** The captions' box in output pixels, even; none when the video has no captions. */
  captions?: Box
  /** The window's corners in stage pixels, as CSS. */
  corners: string
}

/** A video in a format, `width` pixels wide: what doesn't depend on where the window goes. */
export function lookBase(look: Look, format: Format, width: number, hasCaptions: boolean) {
  const stage = STAGES[format]
  const scale = even(width) / stage.width
  return {
    format,
    size: { width: even(width), height: even(stage.height * scale) },
    scale,
    captions: hasCaptions ? scaled(look.formats[format].captions, scale) : undefined,
  }
}

/**
 * Places the window and captions in a video `width` pixels wide. A page of another shape than the look's window
 * keeps its shape and sits inside it. With no captions their room would be a hole, so the window moves to the
 * middle of the stage.
 */
export function lookLayout(
  look: Look,
  page: Size,
  width: number,
  hasCaptions: boolean,
  format = formatOf(page)
): LookLayout {
  const stage = STAGES[format]
  const { window: slot, radius } = look.formats[format]
  const window = { ...slot }
  const ratio = page.width / page.height
  // Within a pixel or two of the window's shape: that is rounding, fill it.
  if (Math.abs(ratio / (slot.width / slot.height) - 1) > 0.006) {
    window.width = Math.min(slot.width, slot.height * ratio)
    window.height = window.width / ratio
    window.x += (slot.width - window.width) / 2
    window.y += (slot.height - window.height) * (look.grounded ? 1 : 0.5)
  }
  if (!hasCaptions) {
    window.x = (stage.width - window.width) / 2
    window.y = (stage.height - window.height) / 2
  }
  const base = lookBase(look, format, width, hasCaptions)
  const r = `${radius}px`
  return {
    ...base,
    content: scaled(window, base.scale),
    corners: look.grounded && hasCaptions ? `${r} ${r} 0 0` : r,
  }
}

/** The families that ship with evertake (SIL Open Font License, Latin; other scripts use the system's fonts). */
export const BUNDLED_FONTS = {
  Geist: 'geist.woff2',
  'Geist Mono': 'geist-mono.woff2',
  'Bricolage Grotesque': 'bricolage-grotesque.woff2',
  'Instrument Sans': 'instrument-sans.woff2',
  Archivo: 'archivo.woff2',
} as const

function fontFaces(fonts: (string | LookFont)[] = []) {
  return fonts
    .map(font => {
      const family = typeof font === 'string' ? font : font.family
      const bundled = BUNDLED_FONTS[family as keyof typeof BUNDLED_FONTS]
      if (typeof font === 'string' && !bundled)
        throw new Error(
          `font "${font}" is not bundled (${Object.keys(BUNDLED_FONTS).join(', ')}): give { family, file }`
        )
      const file = typeof font === 'string' ? new URL(`../fonts/${bundled}`, import.meta.url) : font.file
      if (typeof file === 'string' && extname(file) !== '.woff2')
        throw new Error(`font file "${file}": use a woff2 file`)
      const data = readFileSync(file).toString('base64')
      return `@font-face { font-family: '${family}'; font-weight: 100 900; font-stretch: 75% 100%;
        src: url(data:font/woff2;base64,${data}) format('woff2'); }`
    })
    .join('\n')
}

/** Fine noise over a gradient, so the encoder doesn't cut it into bands. For a look's `ground`. */
export const grain = (opacity: number, blend = 'soft-light') =>
  `<svg style="position:absolute;inset:0;width:100%;height:100%;opacity:${opacity};mix-blend-mode:${blend}"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg>`

/** How long a caption takes to leave, and a list's highlight to change hands, in seconds. */
const LEAVE = 0.2
const HAND_OVER = 0.45

/** What the captions show at one moment. Two frames with the same state are the same picture. */
export interface CaptionState {
  /** The caption on screen, or -1. */
  index: number
  /** Milliseconds since it started, held once its entrance is over. */
  since: number
  opacity: number
  /** In a list: each caption's highlight and progress. */
  on?: number[]
  done?: number[]
  /** In a list: how far the video is, 0 to 1. */
  time?: number
}

const ease = (n: number) => 1 - (1 - clamp(n)) ** 4
const round = (n: number) => Math.round(n * 1e4) / 1e4

/**
 * The captions' state at `t`. A caption that opens the video is already in place, and the last one stays to the
 * end, so the first frame and the cover are never empty.
 */
export function captionState(
  cues: CaptionCue[],
  t: number,
  options: { end: number; settle: number; list?: Look['list'] }
): CaptionState {
  const index = cues.findIndex(cue => t >= cue.start - 1e-6 && t < cue.end - 1e-6)
  const last = (cue: CaptionCue) => cue.end >= options.end - 0.05
  const opening = (cue: CaptionCue) => cue.start < 0.3
  if (options.list) {
    const on = cues.map(cue => {
      const enter = t < cue.start ? 0 : opening(cue) ? 1 : ease((t - cue.start) / HAND_OVER)
      return round(enter * (last(cue) ? 1 : 1 - ease((t - cue.end) / HAND_OVER)))
    })
    const done = cues.map(cue => round(clamp((t - cue.start) / (cue.end - cue.start))))
    return { index, since: options.settle, opacity: 1, on, done, time: round(clamp(t / options.end)) }
  }
  const cue = cues[index]
  if (cue)
    return {
      index,
      since: opening(cue) ? options.settle : Math.min(options.settle, round((t - cue.start) * 1000)),
      opacity: last(cue) ? 1 : round(clamp((cue.end - t) / LEAVE)),
    }
  // A video that ends on a caption: its last frame may land on the cue's end.
  const final = cues.at(-1)
  return final && last(final) && t >= final.end - 1e-6
    ? { index: cues.length - 1, since: options.settle, opacity: 1 }
    : { index: -1, since: 0, opacity: 0 }
}

/** What a comparison puts around its windows, and what to do once the words' fonts are in. */
export interface LookWords {
  html: string
  css: string
  fonts: string[]
  dress: (page: Page) => Promise<void>
}

/**
 * Draws a look with Chromium: the stage and the window's mask as PNGs, and the captions' box as a picture for every
 * moment it changes, listed for ffmpeg's concat demuxer.
 */
export async function renderLook(
  context: BrowserContext,
  resolved: ResolvedLook,
  layout: LookLayout,
  options: { dir: string; page: Size; cues: CaptionCue[]; end: number; fps: number; words?: LookWords }
) {
  const { look, accent, number } = resolved
  const { size, scale, content, corners, format } = layout
  const { dir, words, end, fps } = options
  const stage = STAGES[format]
  // Back in stage pixels from the rounded output, so what the look draws meets the video exactly.
  const onStage = (box: Box): Box => ({
    x: box.x / scale,
    y: box.y / scale,
    width: box.width / scale,
    height: box.height / scale,
  })
  const window = onStage(content)
  const windows = (layout.windows ?? [content]).map(onStage)
  // A grounded window is square where it meets the stage's bottom edge.
  const cornersOf = (box: Box) =>
    look.grounded && layout.windows && box.y + box.height > stage.height - 2 ? `${corners} ${corners} 0 0` : corners
  const cues = layout.captions ? options.cues : []
  const about: LookContext = { format, stage, window, windows, page: options.page, words: cues.length > 0 }
  const vars = (box: Box, r: string) =>
    `--x: ${box.x}px; --y: ${box.y}px; --w: ${box.width}px; --h: ${box.height}px; --r: ${r};`
  const base = `html, body { margin: 0; overflow: hidden; }
    main { position: relative; width: ${stage.width}px; height: ${stage.height}px; overflow: hidden; zoom: ${scale}; }`
  return onPage(context, size, async page => {
    const shoot = async (name: string) => {
      const path = join(dir, name)
      await page.screenshot({ path, scale: 'css' })
      return path
    }
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      ${fontFaces([...new Set([...(look.fonts ?? []), ...(words?.fonts ?? [])])])}
      *, *::before, *::after { box-sizing: border-box; }
      ${base}
      body { --accent: ${accent}; ${vars(window, corners)} -webkit-font-smoothing: antialiased; }
      .window { position: absolute; border-radius: var(--r); }
      ${words?.css ?? ''}
      .captions { --fit: 1; position: absolute; ${place(look.formats[format].captions)}; }
      .captions u { display: none; }
      .captions b, .captions em { font-style: normal; font-weight: inherit; }
      .captions em:empty { display: none; }
      ${look.list ? '.list { position: absolute; inset: 0; display: flex; flex-direction: column; }' + (look.list === 'stack' ? ' .caption { grid-area: 1 / 1; opacity: var(--on); }' : '') : '.list { display: contents; } .caption { position: absolute; inset: 0; }'}
      .captions * { animation-play-state: paused !important; }
      ${look.css(about)}
    </style><body><main>${look.ground?.(about) ?? ''}${windows
      .map(box => `<div class="window" style="${place(box)};${vars(box, cornersOf(box))}"></div>`)
      .join('')}${words?.html ?? ''}<div class="captions"${cues.length === 1 && number === undefined ? ' data-single' : ''}><div class="list">${cues
      .map(
        ({ title, detail = '' }, i) =>
          `<div class="caption" data-n="${String(number ?? i + 1).padStart(2, '0')}"><u><i></i></u><b>${escape(title)}</b><em>${escape(detail)}</em></div>`
      )
      .join('')}</div></div></main>`)
    // Load what the look names, then draw: a face that is only asked for on screen can miss the first picture.
    await page.evaluate(() => Promise.all([...document.fonts].map(font => font.load())).then(() => undefined))
    const pale = (await page.evaluate(lightness, accent)) > 0.6
    await page.evaluate(pale => document.body.toggleAttribute('data-pale', pale), pale)
    await words?.dress(page)

    const { settle, misfit, offsets } = await page.evaluate(measureCaptions, look.list ?? false)
    if (misfit)
      throw new Error(`caption "${misfit}" doesn't fit the ${resolved.name} look (${format}), so cut the words`)

    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.captions')!.style.visibility = 'hidden'
    })
    await painted(page)
    const stageFile = await shoot('look-stage.png')

    let captionList: string | undefined
    if (layout.captions && cues.length) {
      const pictures: { file: string; seconds: number }[] = []
      const count = Math.max(1, Math.round(end * fps))
      let key = ''
      let since = 0
      let scroll = 0
      const { x, y, width, height } = layout.captions
      const clip = { x, y, width, height, scale: 1 }
      // The captions go over a picture of the ground there: drawing the whole ground again takes ten times as long.
      const ground = await page.screenshot({ scale: 'css', clip })
      await page.evaluate(
        async ([png, at]) => {
          const main = document.querySelector('main')!
          const captions = main.querySelector<HTMLElement>('.captions')!
          const image = new Image()
          image.src = `data:image/png;base64,${png}`
          image.style.cssText = `position:absolute;${at}`
          await image.decode()
          main.replaceChildren(image, captions)
          main.style.background = 'none'
          captions.style.removeProperty('visibility')
        },
        [ground.toString('base64'), place(onStage(layout.captions))] as const
      )
      const cdp = await context.newCDPSession(page)
      for (let i = 0; i < count; i += 1) {
        const state = captionState(cues, i / fps, { end, settle, list: look.list })
        if (offsets.length && state.index >= 0) {
          const from = offsets[Math.max(0, state.index - 1)]
          const p = ease((i / fps - cues[state.index].start) / HAND_OVER)
          scroll = round(from + (offsets[state.index] - from) * p)
        }
        const next = JSON.stringify([state, scroll])
        if (next !== key) {
          key = next
          since = i
          await page.evaluate(showCaption, { state, scroll })
          const file = join(dir, `look-caption-${String(i).padStart(5, '0')}.png`)
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip })
          writeFileSync(file, data, 'base64')
          pictures.push({ file, seconds: 0 })
        }
        pictures[pictures.length - 1].seconds = (i + 1 - since) / fps
      }
      captionList = join(dir, 'look-captions.txt')
      writePictureList(captionList, pictures)
    }

    await page.setContent(`<!doctype html><style>${base} body { background: #000; }
      div { position: absolute; background: #fff; }</style><main>${windows
        .map(box => `<div style="${place(box)};border-radius:${cornersOf(box)}"></div>`)
        .join('')}</main>`)
    await painted(page)
    return { stage: stageFile, mask: await shoot('look-mask.png'), captions: captionList }
  })
}

/**
 * Runs in the look's page: sets the captions' type size, one for all of them, the largest at which the longest still
 * fits. Returns how long the entrance takes, the caption that doesn't fit at any size, and how far a list taller than
 * its box scrolls for each caption to be in view.
 */
function measureCaptions(list: boolean | 'stack') {
  const root = document.querySelector<HTMLElement>('.captions')!
  // Every caption at its end state.
  let settle = 0
  for (const animation of root.getAnimations({ subtree: true })) {
    animation.pause()
    const ends = Number(animation.effect!.getComputedTiming().endTime)
    animation.currentTime = ends
    settle = Math.max(settle, ends)
  }
  let misfit = ''
  for (let fit = 1; fit >= 0.549; fit -= 0.05) {
    root.style.setProperty('--fit', String(fit))
    misfit = ''
    for (const part of root.querySelectorAll('b, em')) {
      if (!part.textContent) continue
      // Across, the letters themselves, which can run out of their box; down, the lines, not the font's own
      // (much taller) ascent and descent.
      const range = document.createRange()
      range.selectNodeContents(part)
      const text = range.getBoundingClientRect()
      const lines = part.getBoundingClientRect()
      const room = (list === 'stack' ? part.parentElement! : root).getBoundingClientRect()
      const wide = text.left < room.left - 1 || text.right > room.right + 1
      const high = list !== true && (lines.top < room.top - 1 || lines.bottom > room.bottom + 1)
      if (wide || high) misfit = part.parentElement!.querySelector('b')!.textContent!
    }
    if (!misfit) break
  }
  const items = list === true ? [...root.querySelectorAll<HTMLElement>('.caption')] : []
  let offsets = items.map(() => 0)
  if (items.length) {
    const box = root.querySelector<HTMLElement>('.list')!
    const top = items[0].offsetTop
    const final = items[items.length - 1]
    const over = final.offsetTop + final.offsetHeight - top - box.offsetHeight
    if (over > 0) {
      box.style.justifyContent = 'flex-start'
      root.style.maskImage =
        'linear-gradient(transparent, #000 min(48px, var(--above)), #000 calc(100% - min(48px, var(--below))), transparent)'
      root.style.setProperty('--over', `${over}px`)
      offsets = items.map(item =>
        Math.min(over, Math.max(0, item.offsetTop - items[0].offsetTop + (item.offsetHeight - box.offsetHeight) / 2))
      )
    }
  }
  return { settle, misfit, offsets }
}

/** Runs in the look's page: puts the captions in this state. */
function showCaption({ state, scroll }: { state: CaptionState; scroll: number }) {
  const list = document.querySelector<HTMLElement>('.list')!
  if (state.on) {
    list.style.transform = scroll ? `translateY(${-scroll}px)` : ''
    // The ends of a list that scrolls fade only where there is more of it.
    list.parentElement!.style.setProperty('--above', `${scroll}px`)
    list.parentElement!.style.setProperty('--below', `calc(var(--over, 0px) - ${scroll}px)`)
    list.style.setProperty('--time', String(state.time))
  }
  document.querySelectorAll<HTMLElement>('.caption').forEach((caption, i) => {
    if (state.on) {
      caption.style.setProperty('--on', String(state.on[i]))
      caption.style.setProperty('--done', String(state.done![i]))
      return
    }
    caption.style.visibility = i === state.index ? 'visible' : 'hidden'
    if (i !== state.index) return
    // On its own layer, so an entrance that animates opacity still leaves.
    caption.style.filter = state.opacity < 1 ? `opacity(${state.opacity})` : ''
    for (const animation of caption.getAnimations({ subtree: true })) animation.currentTime = state.since
  })
}

/** Lays the captions' pictures over the framed video at `source`, and returns the label of the result, in yuv420p. */
export function addLookCaptions(graph: Graph, source: string, list: string, box: Box) {
  graph.add(
    `[${graph.pictures(list)}:v]fps=${graph.fps},format=yuv420p[lcaps]`,
    `${source}[lcaps]overlay=${box.x}:${box.y}:eof_action=repeat,format=yuv420p[worded]`
  )
  return '[worded]'
}
