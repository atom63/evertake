import { join } from 'node:path'
import type { BrowserContext } from 'playwright'
import { held, stillInput } from './ffmpeg.ts'

/**
 * The frame around a recording: the page drawn as a window on a background, the way launch videos show a product.
 *
 * - `studio` (default for recordings): a rounded window with a soft shadow on a gentle gradient.
 * - `browser`: the window gets a browser bar with the page's address, on a flat ground.
 * - `bare`: a hairline border on a dark ground, no shadow.
 * - `none`: the page edge to edge, as it was before frames.
 */
export type FrameStyle = 'studio' | 'browser' | 'bare' | 'none'

export interface FrameOptions {
  style?: FrameStyle
  /** Colours of the background and window chrome. Default `light`, `dark` for `bare`. */
  theme?: 'light' | 'dark'
  /** Any CSS `background` for the ground behind the window, over the theme's. */
  background?: string
  /** The address in the `browser` bar. Default the page's URL when filming ends, without the scheme. */
  url?: string
}

/** Sizes in units of a 960 × 540 stage; they scale with the video. */
interface FrameSpec {
  pad: { x: number; y: number }
  radius: number
  border: number
  bar: number
}

const SPECS: Record<Exclude<FrameStyle, 'none'>, FrameSpec> = {
  studio: { pad: { x: 64, y: 52 }, radius: 14, border: 0, bar: 0 },
  browser: { pad: { x: 64, y: 44 }, radius: 12, border: 0, bar: 36 },
  bare: { pad: { x: 56, y: 40 }, radius: 10, border: 1, bar: 0 },
}

const THEMES = {
  studio: {
    light: {
      ground: 'linear-gradient(135deg, #e6ebf5 0%, #efeaf3 50%, #f6eee6 100%)',
      shadow: '0 0 0 1px rgba(15,18,30,.06), 0 24px 64px rgba(15,18,30,.18), 0 4px 12px rgba(15,18,30,.08)',
    },
    dark: {
      ground: 'linear-gradient(135deg, #191c25 0%, #1e1a25 50%, #251e1b 100%)',
      shadow: '0 0 0 1px rgba(255,255,255,.08), 0 24px 64px rgba(0,0,0,.5), 0 4px 12px rgba(0,0,0,.3)',
    },
  },
  browser: {
    light: {
      ground: '#eceef1',
      shadow: '0 0 0 1px rgba(15,18,30,.08), 0 12px 32px rgba(15,18,30,.12)',
      bar: '#f4f4f5',
      line: '#e4e4e7',
      dot: '#d4d4d8',
      pill: '#ffffff',
      text: '#52525b',
    },
    dark: {
      ground: '#111113',
      shadow: '0 0 0 1px rgba(255,255,255,.07), 0 12px 32px rgba(0,0,0,.45)',
      bar: '#1c1c1f',
      line: '#2a2a2e',
      dot: '#3f3f46',
      pill: '#111113',
      text: '#a1a1aa',
    },
  },
  bare: {
    light: { ground: '#f4f4f5', border: '#d4d4d8' },
    dark: { ground: '#0b0b0d', border: '#2e2e33' },
  },
} as const

/** A resolved frame: what `Director.encode` draws. */
export interface Frame {
  style: Exclude<FrameStyle, 'none'>
  theme: 'light' | 'dark'
  background?: string
  url?: string
}

/** Turns a config or style's `frame` (a name, options or `false`) into a frame to draw, or none. */
export function resolveFrame(value: FrameStyle | FrameOptions | false | undefined): Frame | undefined {
  if (value === undefined || value === false) return undefined
  const options = typeof value === 'string' ? { style: value } : value
  const style = options.style ?? 'studio'
  if (style === 'none') return undefined
  if (!(style in SPECS)) throw new Error(`unknown frame "${style}": use studio, browser, bare or none`)
  return {
    style,
    theme: options.theme ?? (style === 'bare' ? 'dark' : 'light'),
    background: options.background,
    url: options.url,
  }
}

export interface FrameLayout {
  stage: { width: number; height: number }
  /** The window, chrome included. */
  window: { x: number; y: number; width: number; height: number }
  /** Where the video goes, inside the window. */
  content: { x: number; y: number; width: number; height: number }
  radius: number
  border: number
  bar: number
}

/**
 * Fits the window into a stage of the video's own size, centred, with at least the style's padding: the video
 * keeps its aspect ratio and the output its size. `heightOf` gives the content height for a content width (even),
 * so a caption band's rounding is the caller's.
 */
export function frameLayout(
  style: Exclude<FrameStyle, 'none'>,
  stage: { width: number; height: number },
  heightOf: (width: number) => number
): FrameLayout {
  const spec = SPECS[style]
  // One unit is a 960 × 540 stage's pixel, by area, so a square or a portrait stage gets the same margins.
  const unit = Math.sqrt((stage.width * stage.height) / (960 * 540))
  const px = (n: number) => Math.round(n * unit)
  const border = spec.border ? Math.max(1, px(spec.border)) : 0
  const bar = px(spec.bar)
  const room = { width: stage.width - 2 * px(spec.pad.x), height: stage.height - 2 * px(spec.pad.y) }
  const even = (n: number) => Math.floor(n / 2) * 2
  let width = even(room.width - 2 * border)
  // Shrink until the content (and the chrome around it) fits the room's height too.
  const ratio = heightOf(1000) / 1000
  const fit = even((room.height - 2 * border - bar) / ratio)
  if (fit < width) width = fit
  while (width > 2 && heightOf(width) + 2 * border + bar > room.height) width -= 2
  const height = heightOf(width)
  const window = {
    width: width + 2 * border,
    height: height + 2 * border + bar,
    x: 0,
    y: 0,
  }
  window.x = Math.round((stage.width - window.width) / 2)
  window.y = Math.round((stage.height - window.height) / 2)
  return {
    stage,
    window,
    content: { x: window.x + border, y: window.y + border + bar, width, height },
    radius: px(spec.radius),
    border,
    bar,
  }
}

const SANS = `Inter, Geist, system-ui, -apple-system, 'Segoe UI', sans-serif`

const escape = (text: string) =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The address the browser bar shows: host and path, no scheme, no query. */
export function barAddress(url: string) {
  try {
    const parsed = new URL(url)
    if (!/^https?:$/.test(parsed.protocol)) return ''
    return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`
  } catch {
    return ''
  }
}

/**
 * Draws the stage (background, shadow, chrome; the content area left transparent so its rounded edge blends into
 * the ground, not into a window colour) and the mask (the content area's rounded shape in white on black) to two
 * PNGs at the stage's pixel size.
 */
export async function renderFrame(context: BrowserContext, frame: Frame, layout: FrameLayout, dir: string) {
  const { stage, window, content, radius, border, bar } = layout
  const box = (b: { x: number; y: number; width: number; height: number }) =>
    `left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px`
  let chrome = ''
  let ground = ''
  if (frame.style === 'studio') {
    const theme = THEMES.studio[frame.theme]
    ground = theme.ground
    chrome = `<div style="position:absolute;${box(window)};border-radius:${radius}px;box-shadow:${theme.shadow}"></div>`
  } else if (frame.style === 'browser') {
    const theme = THEMES.browser[frame.theme]
    ground = theme.ground
    const u = bar / 36
    const dot = `<i style="width:${11 * u}px;height:${11 * u}px;border-radius:50%;background:${theme.dot}"></i>`
    const address = escape(frame.url ?? '')
    chrome = `<div style="position:absolute;${box(window)};border-radius:${radius}px;box-shadow:${theme.shadow}"></div>
      <div style="position:absolute;${box({ ...window, height: bar })};border-radius:${radius}px ${radius}px 0 0;
        background:${theme.bar};box-shadow:inset 0 -1px 0 ${theme.line};display:flex;align-items:center;
        gap:${8 * u}px;padding:0 ${14 * u}px;box-sizing:border-box">
        ${dot}${dot}${dot}
        <span style="margin:0 auto;width:${Math.min(300 * u, window.width * 0.45)}px;height:${22 * u}px;
          border-radius:${6 * u}px;background:${theme.pill};box-shadow:inset 0 0 0 1px ${theme.line};
          display:flex;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap;
          font:${11 * u}px/1 ${SANS};color:${theme.text}">${address}</span>
        <i style="width:${49 * u}px"></i>
      </div>`
  } else {
    const theme = THEMES.bare[frame.theme]
    ground = theme.ground
    chrome = `<div style="position:absolute;${box(window)};border-radius:${radius}px;
      box-shadow:inset 0 0 0 ${border}px ${theme.border}"></div>`
  }
  // The content's own corners: the window's, less the border; square at the top under a browser bar.
  const inner = Math.max(0, radius - border)
  const corners = bar ? `0 0 ${inner}px ${inner}px` : `${inner}px`
  const page = await context.newPage()
  try {
    await page.setViewportSize(stage)
    const draw = (body: string, background: string) =>
      page.setContent(`<!doctype html><meta charset="utf-8"><style>
        html, body { margin: 0; width: ${stage.width}px; height: ${stage.height}px; overflow: hidden; }
        body { position: relative; background: ${background}; }
        i { display: block; flex: none; }
      </style>${body}`)
    await draw(chrome, frame.background ?? ground)
    await page.evaluate(() => document.fonts.ready)
    const stageFile = join(dir, 'frame-stage.png')
    await page.screenshot({ path: stageFile, scale: 'css' })
    await draw(`<div style="position:absolute;${box(content)};border-radius:${corners};background:#fff"></div>`, '#000')
    const maskFile = join(dir, 'frame-mask.png')
    await page.screenshot({ path: maskFile, scale: 'css' })
    return { stage: stageFile, mask: maskFile }
  } finally {
    await page.close()
  }
}

/**
 * ffmpeg chains that put `[source]` (the content, at the layout's content size) into the frame: the mask, cut to
 * the `content` box, becomes its alpha, and the result goes over the stage. The stage and mask are looped still
 * inputs at `firstInput` and the next index. Out to `[output]` in yuv420p.
 */
export function frameFilter(options: {
  source: string
  content: FrameLayout['content']
  files: { stage: string; mask: string }
  firstInput: number
  end: number
  fps: number
  output: string
}) {
  const { content } = options
  const hold = (input: number, prepare: string) => held(input, options.end, options.fps, prepare)
  // An overlay with half-size colour planes only lands on even pixels.
  const yuv = content.x % 2 || content.y % 2 ? '444' : '420'
  const s = options.firstInput
  const m = options.firstInput + 1
  return {
    inputs: [...stillInput(options.files.stage, options.fps), ...stillInput(options.files.mask, options.fps)],
    chains: [
      `${hold(m, `crop=${content.width}:${content.height}:${content.x}:${content.y},format=gray`)}[fmask]`,
      `${options.source}format=yuva${yuv}p[fsrc]`,
      `[fsrc][fmask]alphamerge[fcut]`,
      `${hold(s, `format=yuv${yuv}p`)}[fstage]`,
      `[fstage][fcut]overlay=${content.x}:${content.y}:shortest=1:format=yuv${yuv},format=yuv420p${options.output}`,
    ],
  }
}
