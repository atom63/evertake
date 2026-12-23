import { join } from 'node:path'
import type { BrowserContext } from 'playwright'
import { held, stillInput } from './ffmpeg.ts'

/**
 * Keyboard shortcuts on screen: `d.key('Meta+K')` presses the keys in the page and shows them as keycaps at the
 * bottom of the picture. The caps are laid over the video when it is encoded, like caption cards, so the camera
 * doesn't zoom them, the page never sees them, and a modal dialog can't cover them.
 */

/** Names people write for keys, and the names Playwright takes. */
const ALIASES: Record<string, string> = {
  cmd: 'Meta',
  command: 'Meta',
  ctrl: 'Control',
  option: 'Alt',
  mod: 'ControlOrMeta',
  shift: 'Shift',
  alt: 'Alt',
  meta: 'Meta',
  control: 'Control',
  esc: 'Escape',
  return: 'Enter',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
}

/**
 * The keys of a combination like `Meta+Shift+P`, in the order they go down, as Playwright names them.
 * `ControlOrMeta` (or `Mod`) becomes the key of the machine that records. A letter is the plain key (`Meta+K` gives
 * the page `k`, as a keyboard does); hold Shift for the capital.
 */
export function parseKeys(combo: string, platform: string = process.platform) {
  // The plus key itself: `+`, `Meta++`.
  const plus = combo === '+' || combo.endsWith('++')
  const names = (plus ? combo.slice(0, -1).replace(/\+$/, '') : combo).split('+')
  if (plus) names.push('+')
  const keys = names
    .filter((name, i) => name || !plus || i > 0)
    .map(name => {
      const key = ALIASES[name.toLowerCase()] ?? name
      if (key === 'ControlOrMeta') return platform === 'darwin' ? 'Meta' : 'Control'
      return /^[A-Z]$/.test(key) ? key.toLowerCase() : key
    })
  if (keys.some(key => !key)) throw new Error(`key("${combo}"): write it like "Meta+K"`)
  return keys
}

const ARROWS: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}

/** What each cap says: a Mac's symbols in a combination with ⌘, words in any other. */
export function keyCaps(keys: string[]) {
  const mac = keys.includes('Meta')
  const names: Record<string, string> = {
    ...ARROWS,
    Meta: '⌘',
    Control: mac ? '⌃' : 'Ctrl',
    Alt: mac ? '⌥' : 'Alt',
    Shift: mac ? '⇧' : 'Shift',
    Escape: 'Esc',
    ' ': 'Space',
  }
  return keys.map(key => names[key] ?? (key.length === 1 ? key.toUpperCase() : key))
}

/** One press of a combination, in seconds: the caps appear at `start`, go down at `down` and come up at `up`. */
export interface KeyPress {
  caps: string[]
  start: number
  down: number
  up: number
}

/** Caps on screen from `start` to `end`, pressed during each of `presses`. */
export interface KeyCue {
  caps: string[]
  start: number
  end: number
  presses: { down: number; up: number }[]
}

/** How long caps stay up after their keys are released, in seconds. */
export const KEY_LINGER = 1

/**
 * The presses as cues: caps stay `KEY_LINGER` after their release, or until the next ones appear. The same keys
 * pressed again while their caps are still up press those caps again.
 */
export function keyCues(presses: KeyPress[], end: number): KeyCue[] {
  const cues: KeyCue[] = []
  for (const { caps, start, down, up } of presses) {
    const last = cues[cues.length - 1]
    if (last && start < last.end && last.caps.join() === caps.join()) last.presses.push({ down, up })
    else {
      if (last) last.end = Math.min(last.end, start)
      cues.push({ caps, start, end: 0, presses: [{ down, up }] })
    }
    cues[cues.length - 1].end = Math.min(up + KEY_LINGER, end)
  }
  return cues
}

/** The caps' look, all of it: sizes in units of `unit()`, 1 px in a 1920 × 1200 picture. Change it here. */
export const KEY_STYLE = {
  font: `Inter, Geist, -apple-system, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif`,
  text: '#18181b',
  face: '#ffffff',
  facePressed: '#e9e9ec',
  /** The cap's front, seen below its face until it is pressed. */
  side: '#c9c9cf',
  outline: 'rgb(0 0 0 / .16)',
  shadow: 'rgb(0 0 0 / .3)',
  height: 84,
  gap: 12,
  radius: 18,
  fontSize: 38,
  symbol: 42,
  depth: 6,
}

export type KeyStyle = typeof KEY_STYLE

/** The symbols as drawings, so they don't depend on the fonts of the machine that records. 24 px box, stroked. */
const SYMBOLS: Record<string, string> = {
  '⌘': 'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3Z',
  '⇧': 'M12 4 4 12.5h4V19h8v-6.5h4Z',
  '⌥': 'M3.5 6H9l6 12h5.5M14 6h6.5',
  '⌃': 'M6 13l6-6 6 6',
  '↑': 'M12 19V5M6 11l6-6 6 6',
  '↓': 'M12 5v14M6 13l6 6 6-6',
  '←': 'M19 12H5M11 6l-6 6 6 6',
  '→': 'M5 12h14M13 6l6 6-6 6',
}

/** The size unit of the caps for a picture this big, in pixels: 1 for 1920 × 1200, and as large in a tall one. */
const unit = (size: { width: number; height: number }) =>
  Math.sqrt((size.width * size.height) / (1920 * 1200))

/** The height of the strip the caps are drawn in, in pixels of the picture (even). */
export function keyStripHeight(size: { width: number; height: number }) {
  return 2 * Math.round(72 * unit(size))
}

/** Draws the caps, up and pressed, each to a transparent strip as wide as the picture. */
export async function renderKeyCaps(
  context: BrowserContext,
  cues: KeyCue[],
  options: { dir: string; size: { width: number; height: number }; style?: Partial<KeyStyle> }
) {
  const files: { up: string; pressed: string }[] = []
  if (!cues.length) return files
  const u = unit(options.size)
  const px = (n: number) => `${(n * u).toFixed(2)}px`
  const page = await context.newPage()
  try {
    await page.setViewportSize({ width: options.size.width, height: keyStripHeight(options.size) })
    const k = { ...KEY_STYLE, ...options.style }
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      html, body { margin: 0; height: 100%; background: transparent; }
      body { display: flex; justify-content: center; align-items: center; gap: ${px(k.gap)}; }
      .cap { box-sizing: border-box; display: grid; place-items: center; min-width: ${px(k.height)};
        height: ${px(k.height)}; padding: 0 ${px(24)}; border-radius: ${px(k.radius)}; color: ${k.text};
        background: ${k.face}; font: 560 ${px(k.fontSize)}/1 ${k.font}; letter-spacing: -.01em; white-space: nowrap;
        transform: translateY(${px(-k.depth / 2)}); box-shadow: 0 0 0 ${px(1.5)} ${k.outline},
          0 ${px(k.depth)} 0 ${px(1.5)} ${k.side}, 0 ${px(12)} ${px(24)} ${k.shadow}; }
      .cap[data-symbol] { padding: 0; }
      .cap svg { width: ${px(k.symbol)}; height: ${px(k.symbol)}; fill: none; stroke: currentColor; stroke-width: 2;
        stroke-linecap: round; stroke-linejoin: round; }
      [data-pressed] .cap { transform: translateY(${px(k.depth / 2)}); background: ${k.facePressed};
        box-shadow: 0 0 0 ${px(1.5)} ${k.outline}, 0 ${px(3)} ${px(9)} ${k.shadow}; }
    </style><body></body>`)
    for (const [index, cue] of cues.entries()) {
      await page.evaluate(
        caps => {
          document.body.removeAttribute('data-pressed')
          document.body.replaceChildren(
            ...caps.map(({ text, path }) => {
              const cap = document.createElement('div')
              cap.className = 'cap'
              if (path) {
                cap.dataset.symbol = ''
                cap.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`
              } else cap.textContent = text
              return cap
            })
          )
        },
        cue.caps.map(text => ({ text, path: SYMBOLS[text] ?? '' }))
      )
      const file = { up: join(options.dir, `key-${index}.png`), pressed: join(options.dir, `key-${index}-pressed.png`) }
      for (const state of ['up', 'pressed'] as const) {
        if (state === 'pressed') await page.evaluate(() => document.body.setAttribute('data-pressed', ''))
        // Two frames first, as for the caption cards: the strip must be drawn at its own size.
        await page.evaluate(
          () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
        )
        await page.screenshot({ path: file[state], omitBackground: true })
      }
      files.push(file)
    }
  } finally {
    await page.close()
  }
  return files
}

/**
 * ffmpeg filter chains that lay the caps over the video `[source]`, their strip's bottom `bottom` pixels above the
 * picture's (`size`, without any caption band), out to `output`. Each cue fades in and out, and swaps to its
 * pressed drawing while its keys are down. Its two stills are inputs from `firstInput` on, only as long as the cue.
 */
export function keyFilter(options: {
  source: string
  size: { width: number; height: number }
  cues: KeyCue[]
  files: { up: string; pressed: string }[]
  firstInput: number
  bottom: number
  fps: number
  output: string
}) {
  const FADE = 0.15
  const { size } = options
  const height = keyStripHeight(size)
  const y = size.height - Math.round(options.bottom) - height
  const inputs: string[] = []
  const chains: string[] = []
  let current = options.source
  options.cues.forEach((cue, i) => {
    const from = cue.start.toFixed(3)
    const seconds = cue.end - cue.start
    const down = cue.presses.map(p => `between(t,${p.down.toFixed(4)},${p.up.toFixed(4)})`).join('+')
    const states = [
      [options.files[i].up, `not(${down})`],
      [options.files[i].pressed, down],
    ]
    states.forEach(([file, when], j) => {
      const input = options.firstInput + i * 2 + j
      const id = `${i}_${j}`
      inputs.push(...stillInput(file, options.fps))
      chains.push(
        `${held(input, seconds, options.fps, `scale=${size.width}:${height},format=rgba`)},fade=t=in:st=0:d=${FADE}:alpha=1,` +
          `fade=t=out:st=${Math.max(FADE, seconds - FADE).toFixed(3)}:d=${FADE}:alpha=1,setpts=PTS+${from}/TB[k${id}]`,
        `${current}[k${id}]overlay=0:${y}:eof_action=pass:format=auto:enable='between(t,${from},${cue.end.toFixed(3)})*(${when})'` +
          (i === options.cues.length - 1 && j === 1 ? options.output : `[ko${id}]`)
      )
      current = `[ko${id}]`
    })
  })
  return { chains, inputs }
}
