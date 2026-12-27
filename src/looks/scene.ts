import type { Box } from '../draw.ts'
import type { Look, LookContext } from '../look.ts'

/** What the photographic looks share: a ground painted pixel by pixel, and the quiet caption centred under the window. */

/** Lightness, chroma and hue, as in CSS `oklch()`; the hue in degrees. */
type Oklch = [l: number, c: number, h: number]

/** What a shader can use. Lengths are in stage heights, with 0, 0 at the stage's top left. */
export interface Paint {
  accent: { l: number; c: number; h: number }
  /** The stage's width over its height. */
  ratio: number
  /** One pixel of the video. */
  pixel: number
  windows: Box[]
  dark: boolean
  mix: (a: number, b: number, t: number) => number
  clamp: (n: number) => number
  /** 0 up to `a`, 1 from `b`, eased between. */
  smooth: (a: number, b: number, n: number) => number
}

/** The colour at a point. It runs in the look's page, so it can use only its arguments. */
export type Shader = (x: number, y: number, paint: Paint) => Oklch

/** Runs in the look's page: paints the canvas at the video's own size, with noise so the encoder doesn't cut bands. */
function paintField(
  shade: Shader,
  options: { stage: { width: number; height: number }; windows: Paint['windows']; dark: boolean }
) {
  const canvas = document.querySelector<HTMLCanvasElement>('canvas.field')!
  const { width } = document.querySelector('main')!.getBoundingClientRect()
  const { stage, windows, dark } = options
  const W = (canvas.width = Math.round(width))
  const H = (canvas.height = Math.round((width * stage.height) / stage.width))
  canvas.style.color = 'oklch(from var(--accent) l c h)'
  // A grey has no hue: it reads `none`.
  const [l, c, h] = getComputedStyle(canvas)
    .color.replace(/^\w+\(/, '')
    .split(/[ )]+/)
    .map(part => Number.parseFloat(part) || 0)
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  const paint: Paint = {
    accent: { l, c, h },
    ratio: W / H,
    pixel: 1 / H,
    windows,
    dark,
    clamp,
    mix: (a, b, t) => a + (b - a) * t,
    smooth: (a, b, n) => {
      const t = clamp((n - a) / (b - a))
      return t * t * (3 - 2 * t)
    },
  }
  const encode = (n: number) => 255 * (n <= 0.0031308 ? 12.92 * Math.max(0, n) : 1.055 * n ** (1 / 2.4) - 0.055)
  // The same noise every time: two recordings of one scene must match.
  let seed = 7
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  const context = canvas.getContext('2d')!
  const image = context.createImageData(W, H)
  const { data } = image
  for (let y = 0, i = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1, i += 4) {
      const [L, C, hue] = shade((x + 0.5) / H, (y + 0.5) / H, paint)
      const a = C * Math.cos((hue * Math.PI) / 180)
      const b = C * Math.sin((hue * Math.PI) / 180)
      const long = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
      const medium = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
      const short = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
      const noise = (random() + random() - 1) * 3
      data[i] = encode(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short) + noise
      data[i + 1] = encode(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short) + noise
      data[i + 2] = encode(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short) + noise
      data[i + 3] = 255
    }
  context.putImageData(image, 0, 0)
}

/** A look's `ground`, painted by a shader. */
export const field =
  (shade: Shader, dark = false) =>
  ({ stage, windows }: LookContext) => {
    const k = 1 / stage.height
    const at = windows.map(box => ({ x: box.x * k, y: box.y * k, width: box.width * k, height: box.height * k }))
    return `<canvas class="field" style="position:absolute;inset:0;width:100%;height:100%"></canvas><script>(${paintField})(${shade}, ${JSON.stringify({ stage, windows: at, dark })})</script>`
  }

const SANS = `Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif`

/** The caption's title and detail on one line in 16:9, stacked in the others. */
function captionCss(format: LookContext['format'], size: number, enter: string) {
  return `
    .captions { font: 600 calc(${size}px * var(--fit))/1.2 ${SANS}; letter-spacing: -.025em; }
    .caption { display: flex; align-items: center; justify-content: center; text-align: center; text-wrap: balance;
      ${format === 'wide' ? 'gap: .5em;' : 'flex-direction: column; gap: 8px;'}
      animation: enter .6s cubic-bezier(.16, 1, .3, 1) both; }
    @keyframes enter { from { opacity: 0; ${enter} } }`
}

/** A light look's words and window, in the accent's darkest shade. Its captions rise into place. */
export const lightCss = (format: LookContext['format']) => `
    main { --shade: oklch(from var(--accent) .24 calc(min(c, .15) * .4) h); --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff;
      --mark-text: oklch(from var(--accent) min(l, .45) c h); }
    .code, .label[data-pill=before], .label[data-verdict=bad] .icon { background: rgb(255 255 255 / .42); }
    .window { box-shadow: 0 0 0 1px rgb(from var(--shade) r g b / .08), 0 2px 5px rgb(from var(--shade) r g b / .12),
      0 14px 28px -8px rgb(from var(--shade) r g b / .16), 0 48px 84px -24px rgb(from var(--shade) r g b / .42); }
    ${captionCss(format, { wide: 46, square: 56, tall: 64 }[format], 'transform: translateY(16px);')}
    .captions { color: var(--shade); }
    .caption em { font-weight: 450; opacity: .78; }`

/** A dark look's words. Its captions come into focus. */
export const darkCss = (format: LookContext['format']) => `
    main { --mark: oklch(from var(--accent) max(l, .8) c h); --on-mark: #06120d; --mark-text: var(--mark); }
    .window { background: #0a0b0c; }
    ${captionCss(format, { wide: 58, square: 72, tall: 74 }[format], 'filter: blur(14px); transform: scale(.97);')}
    .captions { color: #f3f4f5; font-weight: 550; letter-spacing: -.035em; }
    .caption em { color: oklch(from var(--accent) .84 calc(min(c, .17) * .8) h); }`

/** Everything of a light look but its ground and what it is called. */
export const LIGHT = {
  accent: '#0b7a55',
  formats: {
    wide: {
      window: { x: 210, y: 70, width: 1500, height: 846 },
      page: 1400,
      captions: { x: 210, y: 944, width: 1500, height: 100 },
      radius: 20,
    },
    square: {
      window: { x: 90, y: 130, width: 1260, height: 1000 },
      page: 1040,
      captions: { x: 90, y: 1164, width: 1260, height: 170 },
      radius: 22,
    },
    tall: {
      window: { x: 90, y: 300, width: 900, height: 1150 },
      page: 430,
      captions: { x: 90, y: 1490, width: 900, height: 250 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
} satisfies Partial<Look>

/** The same for a dark one. */
export const DARK = {
  accent: '#2ee6a2',
  cursor: { color: '#f4f4f5' },
  keys: {
    text: '#f4f4f5',
    face: '#26282b',
    facePressed: '#1b1d1f',
    side: '#101112',
    outline: 'rgb(255 255 255 / .16)',
    shadow: 'rgb(0 0 0 / .6)',
  },
  formats: {
    wide: {
      window: { x: 260, y: 56, width: 1400, height: 816 },
      page: 1400,
      captions: { x: 160, y: 900, width: 1600, height: 140 },
      radius: 18,
    },
    square: {
      window: { x: 100, y: 90, width: 1240, height: 980 },
      page: 1040,
      captions: { x: 100, y: 1110, width: 1240, height: 250 },
      radius: 20,
    },
    tall: {
      window: { x: 90, y: 220, width: 900, height: 1200 },
      page: 430,
      captions: { x: 70, y: 1460, width: 940, height: 280 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
} satisfies Partial<Look>
