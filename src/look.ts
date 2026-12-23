import { readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { BrowserContext, Page } from 'playwright'
import type { CaptionCue } from './captions.ts'
import type { CursorOptions } from './cursor.ts'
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
export const STAGES: Record<Format, { width: number; height: number }> = {
  wide: { width: 1920, height: 1080 },
  square: { width: 1440, height: 1440 },
  tall: { width: 1080, height: 1920 },
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Where a look puts things in one format, in stage pixels. */
export interface LookFormat {
  window: Box
  /** The page's width in CSS pixels; its height follows the window, so the page fills it with nothing cut off. */
  page: number
  /** Where captions go. Keep it clear of the window. Type that doesn't fit is set smaller, down to about half. */
  captions: Box
  /** The window's corners. */
  radius: number
}

export interface LookFont {
  family: string
  /** A woff2 file. */
  file: string
}

/** What `css` and `ground` can build on. The same boxes are in CSS as `--x`, `--y`, `--w`, `--h` and `--r`. */
export interface LookContext {
  format: Format
  stage: { width: number; height: number }
  /** The window, or the box around both in a comparison. */
  window: Box
  /** Each window: one, or a comparison's before and after. */
  windows: Box[]
  /** The page's size in CSS pixels. */
  page: { width: number; height: number }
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
  /** Every caption is on screen from the start, as a list, and the current one is marked. */
  list?: boolean
  /**
   * The styles. A caption is `.caption > (u > i) + b + em`: a bar, the title and the detail. It fills the
   * `captions` box. Write its entrance as ordinary CSS animations on it or its parts: the engine plays them from
   * the moment the caption starts, and fades it out at its end. Sizes in `em` follow `.captions`, whose `font-size`
   * must be `calc(<size> * var(--fit))`. In a `list`, `--on` goes 0 → 1 while a caption is current and `--done`
   * runs 0 → 1 over its time.
   *
   * A comparison has two `.window`s, so style that class rather than one place, and its words need nothing: see
   * `src/pair.ts` for the classes and colours a look can change.
   */
  css: (context: LookContext) => string
  /** HTML behind the window. */
  ground?: (context: LookContext) => string
  /** Cursor settings that suit it (a light cursor on a dark ground), under the project's own. */
  cursor?: CursorOptions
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
}

/** A look picked and coloured: what `Director.encode` draws. */
export interface ResolvedLook {
  name: string
  look: Look
  accent: string
  /** The video's format. Default the one nearest the page's shape. */
  format?: Format
}

export function resolveLook(
  value: string | LookOptions,
  looks: Record<string, Look>,
  format?: Format
): ResolvedLook {
  const options = typeof value === 'string' ? { name: value } : value
  const look = Object.hasOwn(looks, options.name) ? looks[options.name] : undefined
  if (!look)
    throw new Error(`unknown look "${options.name}": use ${Object.keys(looks).join(', ')}`)
  return { name: options.name, look: withPage(look, options.page), accent: options.accent ?? look.accent, format }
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
export function formatOf(page: { width: number; height: number }): Format {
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
  size: { width: number; height: number }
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

const even = (n: number) => Math.round(n / 2) * 2
const scaled = (box: Box, k: number): Box => ({
  x: even(box.x * k),
  y: even(box.y * k),
  width: even(box.width * k),
  height: even(box.height * k),
})

/**
 * Places the window and captions in a video `width` pixels wide. A page of another shape than the look's window
 * keeps its shape and sits inside it. With no captions their room would be a hole, so the window moves to the
 * middle of the stage.
 */
export function lookLayout(
  look: Look,
  page: { width: number; height: number },
  width: number,
  hasCaptions: boolean,
  format = formatOf(page)
): LookLayout {
  const stage = STAGES[format]
  const spec = look.formats[format]
  const slot = spec.window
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
  const scale = even(width) / stage.width
  const r = spec.radius
  return {
    format,
    size: { width: even(width), height: even(stage.height * scale) },
    scale,
    content: scaled(window, scale),
    captions: hasCaptions ? scaled(spec.captions, scale) : undefined,
    corners: look.grounded && hasCaptions ? `${r}px ${r}px 0 0` : `${r}px`,
  }
}

/** The families that ship with evertake (SIL Open Font License, Latin; other scripts use the system's fonts). */
export const BUNDLED_FONTS = {
  Geist: 'geist.woff2',
  'Geist Mono': 'geist-mono.woff2',
  'Bricolage Grotesque': 'bricolage-grotesque.woff2',
  'Instrument Sans': 'instrument-sans.woff2',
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

const escape = (text: string) =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const px = (box: Box) =>
  `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`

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
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const ease = (n: number) => 1 - (1 - clamp(n)) ** 4
const round = (n: number) => Math.round(n * 1e4) / 1e4

/**
 * The captions' state at `t`. A caption that opens the video is already in place, and the last one stays to the
 * end, so the first frame and the cover are never empty.
 */
export function captionState(
  cues: CaptionCue[],
  t: number,
  options: { end: number; settle: number; list?: boolean }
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
    return { index, since: options.settle, opacity: 1, on, done }
  }
  const cue = cues[index]
  // A video that ends on a caption: its last frame may land on the cue's end.
  if (!cue) {
    const final = cues.length - 1
    return final >= 0 && last(cues[final]) && t >= cues[final].end - 1e-6
      ? { index: final, since: options.settle, opacity: 1 }
      : { index: -1, since: 0, opacity: 0 }
  }
  const since = opening(cue) ? options.settle : Math.min(options.settle, round((t - cue.start) * 1000))
  return {
    index,
    since,
    opacity: last(cue) ? 1 : round(clamp((cue.end - t) / LEAVE)),
  }
}

/**
 * Draws a look with Chromium: the stage and the window's mask as PNGs, and the captions' box as a picture for every
 * moment it changes, listed for ffmpeg's concat demuxer.
 */
export async function renderLook(
  context: BrowserContext,
  resolved: ResolvedLook,
  layout: LookLayout,
  options: {
    dir: string
    page: { width: number; height: number }
    cues: CaptionCue[]
    end: number
    fps: number
    /** A comparison's words around its windows, and what to do once their fonts are in. */
    words?: { html: string; css: string; fonts: string[]; dress: (page: Page) => Promise<void> }
  }
) {
  const { look, accent } = resolved
  const { size, scale, content, corners } = layout
  const stage = STAGES[layout.format]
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
  const about: LookContext = { format: layout.format, stage, window, windows, page: options.page }
  const page = await context.newPage()
  try {
    await page.setViewportSize(size)
    const settled = () =>
      page.evaluate(
        () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      )
    const base = `html, body { margin: 0; overflow: hidden; }
      main { position: relative; width: ${stage.width}px; height: ${stage.height}px; overflow: hidden; zoom: ${scale}; }`
    const cues = layout.captions ? options.cues : []
    const box = look.formats[layout.format].captions
    const captions = cues
      .map(
        cue =>
          `<div class="caption"><u><i></i></u><b>${escape(cue.title)}</b><em>${escape(cue.detail ?? '')}</em></div>`
      )
      .join('')
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${fontFaces([...new Set([...(look.fonts ?? []), ...(options.words?.fonts ?? [])])])}
      *, *::before, *::after { box-sizing: border-box; }
      ${base}
      body { --accent: ${accent}; --x: ${window.x}px; --y: ${window.y}px; --w: ${window.width}px; --h: ${window.height}px;
        --r: ${corners}; -webkit-font-smoothing: antialiased; }
      .window { position: absolute; border-radius: var(--r); }
      ${options.words?.css ?? ''}
      .captions { --fit: 1; position: absolute; ${px(box)}; }
      .captions u { display: none; }
      .captions b, .captions em { font-style: normal; font-weight: inherit; }
      .captions em:empty { display: none; }
      ${look.list ? '.list { position: absolute; inset: 0; display: flex; flex-direction: column; }' : '.list { display: contents; } .caption { position: absolute; inset: 0; }'}
      .captions * { animation-play-state: paused !important; }
      ${look.css(about)}
    </style><body><main>${look.ground?.(about) ?? ''}${windows
      .map(
        box =>
          `<div class="window" style="${px(box)};--x:${box.x}px;--y:${box.y}px;--w:${box.width}px;--h:${box.height}px;--r:${cornersOf(box)}"></div>`
      )
      .join('')}${options.words?.html ?? ''}<div class="captions"><div class="list">${captions}</div></div></main>`)
    // Load what the look names, then draw: a face that is only asked for on screen can miss the first picture.
    await page.evaluate(async color => {
      await Promise.all([...document.fonts].map(font => font.load()))
      const probe = document.createElement('canvas').getContext('2d')!
      probe.fillStyle = color
      probe.fillRect(0, 0, 1, 1)
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
      document.body.toggleAttribute('data-pale', (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6)
    }, accent)
    await options.words?.dress(page)

    // The entrance's length, with every caption at its end state for measuring.
    const settle = await page.evaluate(() => {
      let longest = 0
      for (const animation of document.querySelector('.captions')!.getAnimations({ subtree: true })) {
        animation.pause()
        const ends = Number(animation.effect!.getComputedTiming().endTime)
        animation.currentTime = ends
        longest = Math.max(longest, ends)
      }
      return longest
    })
    // One type size for every caption of the video: the largest at which the longest still fits.
    const misfit = await page.evaluate(list => {
      const root = document.querySelector<HTMLElement>('.captions')!
      const room = root.getBoundingClientRect()
      let over = ''
      for (let fit = 1; fit >= 0.549; fit -= 0.05) {
        root.style.setProperty('--fit', String(fit))
        over = ''
        for (const caption of root.querySelectorAll('.caption')) {
          for (const part of caption.querySelectorAll('b, em')) {
            if (!part.textContent) continue
            // Across, the letters themselves, which can run out of their box; down, the lines, not the font's own
            // (much taller) ascent and descent.
            const range = document.createRange()
            range.selectNodeContents(part)
            const text = range.getBoundingClientRect()
            const lines = part.getBoundingClientRect()
            const wide = text.left < room.left - 1 || text.right > room.right + 1
            const high = !list && (lines.top < room.top - 1 || lines.bottom > room.bottom + 1)
            if (wide || high) over = caption.querySelector('b')!.textContent!
          }
        }
        if (!over) break
      }
      return over
    }, look.list ?? false)
    if (misfit)
      throw new Error(
        `caption "${misfit}" doesn't fit the ${resolved.name} look (${layout.format}), so cut the words`
      )
    // A list taller than its box scrolls to keep the current caption in view.
    const offsets = look.list
      ? await page.evaluate(() => {
          const list = document.querySelector<HTMLElement>('.list')!
          const items = [...list.querySelectorAll<HTMLElement>('.caption')]
          const first = items[0]
          const final = items[items.length - 1]
          if (!first) return []
          const height = final.offsetTop + final.offsetHeight - first.offsetTop
          const room = list.offsetHeight
          if (height <= room) return items.map(() => 0)
          list.style.justifyContent = 'flex-start'
          list.parentElement!.style.maskImage =
            'linear-gradient(transparent, #000 48px, #000 calc(100% - 48px), transparent)'
          return items.map(item => {
            const middle = item.offsetTop - first.offsetTop + item.offsetHeight / 2
            return Math.min(height - room, Math.max(0, middle - room / 2))
          })
        })
      : []

    const show = (state: CaptionState, offset: number) =>
      page.evaluate(
        ({ state, offset }) => {
          const list = document.querySelector<HTMLElement>('.list')!
          if (state.on) list.style.transform = offset ? `translateY(${-offset}px)` : ''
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
            for (const animation of caption.getAnimations({ subtree: true }))
              animation.currentTime = state.since
          })
        },
        { state, offset }
      )

    await page.evaluate(() => document.querySelector<HTMLElement>('.captions')!.style.setProperty('visibility', 'hidden'))
    await settled()
    const stageFile = join(options.dir, 'look-stage.png')
    await page.screenshot({ path: stageFile, scale: 'css' })
    let captionList: string | undefined
    if (cues.length && layout.captions) {
      const lines: string[] = []
      const count = Math.max(1, Math.round(options.end * options.fps))
      let key = ''
      let file = ''
      let held = 0
      let scroll = 0
      const { x, y, width, height } = layout.captions
      // The captions go over a picture of the ground there: drawing the whole ground again takes ten times as long.
      const ground = await page.screenshot({ scale: 'css', clip: { x, y, width, height } })
      await page.evaluate(
        async ([png, place]) => {
          const main = document.querySelector('main')!
          const captions = main.querySelector<HTMLElement>('.captions')!
          const image = new Image()
          image.src = `data:image/png;base64,${png}`
          image.style.cssText = `position:absolute;${place}`
          await image.decode()
          main.replaceChildren(image, captions)
          main.style.background = 'none'
          captions.style.removeProperty('visibility')
        },
        [ground.toString('base64'), px(onStage(layout.captions))] as const
      )
      const cdp = await context.newCDPSession(page)
      const flush = () => {
        if (held)
          lines.push(`file '${file}'`, 'option framerate 6000', `duration ${(held / options.fps).toFixed(6)}`)
      }
      for (let i = 0; i < count; i += 1) {
        const t = i / options.fps
        const state = captionState(cues, t, { end: options.end, settle, list: look.list })
        if (offsets.length && state.index >= 0) {
          const from = offsets[Math.max(0, state.index - 1)]
          const p = ease((t - cues[state.index].start) / HAND_OVER)
          scroll = round(from + (offsets[state.index] - from) * p)
        }
        const next = JSON.stringify([state, scroll])
        if (next !== key) {
          flush()
          key = next
          held = 0
          file = join(options.dir, `look-caption-${String(i).padStart(5, '0')}.png`)
          await show(state, scroll)
          const clip = { x, y, width, height, scale: 1 }
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip })
          writeFileSync(file, data, 'base64')
        }
        held += 1
      }
      flush()
      lines.push(`file '${file}'`, 'option framerate 6000')
      captionList = join(options.dir, 'look-captions.txt')
      writeFileSync(captionList, lines.join('\n'))
    }

    await page.setContent(`<!doctype html><style>${base} body { background: #000; }
      div { position: absolute; background: #fff; }</style><main>${windows
        .map(box => `<div style="${px(box)};border-radius:${cornersOf(box)}"></div>`)
        .join('')}</main>`)
    await settled()
    const maskFile = join(options.dir, 'look-mask.png')
    await page.screenshot({ path: maskFile, scale: 'css' })
    return { stage: stageFile, mask: maskFile, captions: captionList }
  } finally {
    await page.close()
  }
}

/** Lays the captions' pictures over the framed video `[source]`, out to `[output]` in yuv420p. */
export function lookCaptionFilter(options: {
  source: string
  list: string
  box: Box
  input: number
  fps: number
  output: string
}) {
  return {
    inputs: ['-f', 'concat', '-safe', '0', '-i', options.list],
    chains: [
      `[${options.input}:v]fps=${options.fps},format=yuv420p[lcaps]`,
      `${options.source}[lcaps]overlay=${options.box.x}:${options.box.y}:eof_action=repeat,format=yuv420p${options.output}`,
    ],
  }
}
