import { join } from 'node:path'
import type { BrowserContext } from 'playwright'
import { escape, onPage, painted, type Size } from './draw.ts'
import type { Graph } from './ffmpeg.ts'

/**
 * Keyboard shortcuts on screen: `d.key('Meta+K')` presses the keys in the page and shows them as keycaps at the
 * bottom of the picture. The caps are laid over the video when it is encoded, like caption cards, so the camera
 * doesn't zoom them, the page never sees them, and a modal dialog can't cover them.
 */

/** Names people write for keys, and the names Playwright takes. */
const ALIASES: Record<string, string> = {
  cmd: 'Meta',
  command: 'Meta',
  meta: 'Meta',
  ctrl: 'Control',
  control: 'Control',
  option: 'Alt',
  alt: 'Alt',
  mod: 'ControlOrMeta',
  shift: 'Shift',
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

/** What each cap says: a Mac's symbols in a combination with ⌘, words in any other. */
export function keyCaps(keys: string[]) {
  const mac = keys.includes('Meta')
  const names: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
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
    const last = cues.at(-1)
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
const unit = (size: Size) =>
  Math.sqrt((size.width * size.height) / (1920 * 1200))

/** The height of the strip the caps are drawn in, in pixels of the picture (even). */
export function keyStripHeight(size: Size) {
  return 2 * Math.round(72 * unit(size))
}

type KeyFiles = { up: string; pressed: string }

/** Draws the caps, up and pressed, each to a transparent strip as wide as the picture. */
export async function renderKeyCaps(
  context: BrowserContext,
  cues: KeyCue[],
  options: { dir: string; size: Size; style?: Partial<KeyStyle> }
) {
  if (!cues.length) return []
  const u = unit(options.size)
  const px = (n: number) => `${(n * u).toFixed(2)}px`
  const k = { ...KEY_STYLE, ...options.style }
  const cap = (text: string) =>
    SYMBOLS[text]
      ? `<div class="cap" data-symbol><svg viewBox="0 0 24 24"><path d="${SYMBOLS[text]}"/></svg></div>`
      : `<div class="cap">${escape(text)}</div>`
  return onPage(context, { width: options.size.width, height: keyStripHeight(options.size) }, async page => {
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
    const shoot = async (caps: string, pressed: boolean, name: string) => {
      await page.evaluate(
        ([caps, pressed]) => {
          document.body.toggleAttribute('data-pressed', pressed)
          document.body.innerHTML = caps
        },
        [caps, pressed] as const
      )
      await painted(page)
      const path = join(options.dir, name)
      await page.screenshot({ path, omitBackground: true })
      return path
    }
    const files: KeyFiles[] = []
    for (const [i, cue] of cues.entries()) {
      const caps = cue.caps.map(cap).join('')
      files.push({
        up: await shoot(caps, false, `key-${i}.png`),
        pressed: await shoot(caps, true, `key-${i}-pressed.png`),
      })
    }
    return files
  })
}

/**
 * Lays the caps over the video at `source`, their strip's bottom `bottom` pixels above the picture's (`size`, without
 * any caption band), and returns the label of the result. Each cue fades in and out, and swaps to its pressed drawing
 * while its keys are down.
 */
export function addKeyCaps(
  graph: Graph,
  source: string,
  options: { size: Size; cues: KeyCue[]; files: KeyFiles[]; bottom: number }
) {
  const FADE = 0.15
  const { size } = options
  const height = keyStripHeight(size)
  const y = size.height - Math.round(options.bottom) - height
  let current = source
  options.cues.forEach((cue, i) => {
    const from = cue.start.toFixed(3)
    const seconds = cue.end - cue.start
    const down = cue.presses.map(p => `between(t,${p.down.toFixed(4)},${p.up.toFixed(4)})`).join('+')
    for (const [state, when] of [
      ['up', `not(${down})`],
      ['pressed', down],
    ] as const) {
      const id = `${i}_${state}`
      graph.add(
        `${graph.still(options.files[i][state], `scale=${size.width}:${height},format=rgba`, seconds)},` +
          `fade=t=in:st=0:d=${FADE}:alpha=1,` +
          `fade=t=out:st=${Math.max(FADE, seconds - FADE).toFixed(3)}:d=${FADE}:alpha=1,setpts=PTS+${from}/TB[k${id}]`,
        `${current}[k${id}]overlay=0:${y}:eof_action=pass:format=auto:` +
          `enable='between(t,${from},${cue.end.toFixed(3)})*(${when})'[ko${id}]`
      )
      current = `[ko${id}]`
    }
  })
  return current
}
