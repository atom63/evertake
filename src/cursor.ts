import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

/**
 * The cursor a recording shows, on four axes that combine freely: what it looks like (`style`), how large it is
 * (`size`), who it belongs to (`name`, `avatar`) and what a press does (`click`). Each axis is a table below: a new pointer or press effect is
 * a new entry there, and nothing else changes.
 */

/**
 * - `arrow` (default): a rounded arrow in `color`, like a multiplayer cursor.
 * - `system`: the desktop's own pointer, black with a white edge.
 * - `dot`: a solid round pointer.
 * - `touch`: a fingertip that shows while it moves or presses, for touch UIs.
 */
export type CursorStyle = 'arrow' | 'system' | 'dot' | 'touch'

/**
 * - `ring` (default): an outline grows out of the press.
 * - `ripple`: a filled disc grows out of the press.
 * - `ink`: colour floods the pressed control from the press outwards, inside its own shape.
 * - `none`: only the cursor dips.
 */
export type ClickEffect = 'ring' | 'ripple' | 'ink' | 'none'

/** `small`, `medium` (default) and `large`, or a number: 1 is `medium`, 2 twice that. */
export type CursorSize = 'small' | 'medium' | 'large' | number

export interface CursorOptions {
  style?: CursorStyle
  /** Scales the pointer, its tag and the press together. */
  size?: CursorSize
  /** Any CSS colour, for the pointer, the name tag and the press. Default a neutral near-black. */
  color?: string
  /** A name tag beside the cursor. */
  name?: string
  /** A picture in the tag, with or without a name: an image file, or a `data:` or `https:` URL. */
  avatar?: string
  click?: ClickEffect
}

/** The cursor's default colour: a neutral near-black that reads on light and dark UIs with its white outline. */
export const DEFAULT_CURSOR_COLOR = '#18181b'

interface Pointer {
  /** The drawing, its hot spot at 0, 0. `var(--c)` is the colour, `var(--edge)` its outline. */
  html: string
  /** Where the tag goes, from the hot spot. */
  tag: { x: number; y: number }
  /** `true`: fades out when it has rested for a while. */
  hides?: boolean
}

const svg = (size: number, left: number, top: number, body: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="left:${left}px;top:${top}px">${body}</svg>`

const POINTERS: Record<CursorStyle, Pointer> = {
  arrow: {
    html: svg(
      26,
      -4,
      -3.2,
      '<path d="M4 3.2 L22 10.4 L13.6 13.6 L10.4 22 Z" fill="var(--c)" stroke="var(--edge)" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke"/>'
    ),
    tag: { x: 15, y: 20 },
  },
  system: {
    html: svg(
      28,
      -4,
      -3,
      '<path d="M4 3 V21.2 L8.3 17.2 L11.1 23.7 L14.3 22.3 L11.5 15.9 H17.3 Z" fill="var(--c)" stroke="var(--edge)" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>'
    ),
    tag: { x: 14, y: 22 },
  },
  dot: { html: '<b class="demo-cursor__dot"></b>', tag: { x: 14, y: 12 } },
  touch: { html: '<b class="demo-cursor__touch"></b>', tag: { x: 24, y: 18 }, hides: true },
}

/** What a press adds to the page: an element per press, styled here and removed when its animation is over. */
const EFFECTS: Record<ClickEffect, string> = {
  ring: `width: calc(44px * var(--k)); height: calc(44px * var(--k)); margin: calc(-22px * var(--k)) 0 0 calc(-22px * var(--k));
    border-radius: 50%; border: calc(2px * var(--k)) solid var(--c);
    box-shadow: 0 0 0 1px var(--halo); animation: demo-ring .5s var(--ease) forwards;`,
  ripple: `width: calc(72px * var(--k)); height: calc(72px * var(--k)); margin: calc(-36px * var(--k)) 0 0 calc(-36px * var(--k));
    border-radius: 50%; background: var(--c);
    animation: demo-ripple .6s var(--ease) forwards;`,
  ink: `overflow: hidden; animation: demo-ink-out .7s linear forwards;`,
  none: '',
}

const SIZES = { small: 0.75, medium: 1, large: 1.5 } as const
/** Smaller can't be seen in a feed, larger covers what it points at. */
const SIZE_RANGE = [0.5, 4] as const

export const CURSOR_SIZES = Object.keys(SIZES) as (keyof typeof SIZES)[]
export const CURSOR_STYLES = Object.keys(POINTERS) as CursorStyle[]
export const CLICK_EFFECTS = Object.keys(EFFECTS) as ClickEffect[]

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
}

/** The picture as something the filmed page can show: a file is inlined, a URL is left as it is. */
function avatarUrl(avatar: string) {
  if (/^(data|https?):/.test(avatar)) return avatar
  const type = IMAGE_TYPES[extname(avatar).toLowerCase()]
  if (!type) throw new Error(`cursor avatar "${avatar}": use a png, jpg, webp, gif or svg file, or a URL`)
  return `data:${type};base64,${readFileSync(avatar).toString('base64')}`
}

/** Fills in the defaults, and fails on a name that isn't there. */
export function resolveCursor(value: CursorStyle | CursorOptions = {}) {
  const options = typeof value === 'string' ? { style: value } : value
  const style = options.style ?? 'arrow'
  const click = options.click ?? 'ring'
  if (!CURSOR_STYLES.includes(style))
    throw new Error(`unknown cursor "${style}": use ${CURSOR_STYLES.join(', ')}`)
  if (!CLICK_EFFECTS.includes(click))
    throw new Error(`unknown click effect "${click}": use ${CLICK_EFFECTS.join(', ')}`)
  const named = options.size ?? 'medium'
  const size =
    typeof named === 'string' && Object.hasOwn(SIZES, named) ? SIZES[named as keyof typeof SIZES] : Number(named)
  if (!(size >= SIZE_RANGE[0] && size <= SIZE_RANGE[1]))
    throw new Error(
      `cursor size "${named}": use ${CURSOR_SIZES.join(', ')} or a number from ${SIZE_RANGE.join(' to ')}`
    )
  return { ...options, style, click, size, color: options.color ?? DEFAULT_CURSOR_COLOR }
}

/** Draws the cursor and its presses above everything in the page. An init script for every filmed page. */
export function cursorScript(ease: string, value?: CursorStyle | CursorOptions) {
  const options = resolveCursor(value)
  const pointer = POINTERS[options.style]
  const setup = {
    html: pointer.html,
    hides: pointer.hides ?? false,
    click: options.click,
    size: options.size,
    color: options.color,
    name: options.name ?? '',
    avatar: options.avatar ? avatarUrl(options.avatar) : '',
  }
  const css = `
      #demo-cursor, .demo-press { --c: ${options.color}; --edge: #fff; --on: #fff; --halo: rgb(255 255 255 / .8); --k: ${options.size}; --ease: ${ease}; }
      #demo-cursor[data-pale], .demo-press[data-pale] { --edge: #18181b; --on: #18181b; --halo: rgb(0 0 0 / .25); }
      #demo-cursor { position: fixed; left: 0; top: 0; width: 26px; height: 26px; z-index: 2147483647;
        pointer-events: none; transform: translate(-200px, -200px); transition: opacity .2s; will-change: transform; }
      #demo-cursor[data-rest] { opacity: 0; }
      #demo-cursor > div { position: absolute; left: 0; top: 0; zoom: var(--k); }
      #demo-cursor > div > * { transform-origin: 0 0; transition: transform .12s ease-out, background-color .12s; }
      #demo-cursor svg { position: absolute; overflow: visible; filter: drop-shadow(0 1.5px 3px rgb(0 0 0 / .28)); }
      #demo-cursor[data-down] > div > * { transform: scale(.86); }
      .demo-cursor__dot { position: absolute; left: -10px; top: -10px; width: 20px; height: 20px; box-sizing: border-box;
        border-radius: 50%; background: var(--c); border: 2.5px solid var(--edge); box-shadow: 0 1.5px 5px rgb(0 0 0 / .3); }
      .demo-cursor__touch { position: absolute; left: -21px; top: -21px; width: 42px; height: 42px; box-sizing: border-box;
        border-radius: 50%; background: color-mix(in srgb, var(--c) 26%, transparent); border: 2px solid var(--halo);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 30%, transparent), 0 3px 10px rgb(0 0 0 / .18); }
      #demo-cursor > div > .demo-cursor__dot, #demo-cursor > div > .demo-cursor__touch { transform-origin: 50% 50%; }
      #demo-cursor[data-down] > div > .demo-cursor__touch { transform: scale(.8);
        background: color-mix(in srgb, var(--c) 52%, transparent); }
      .demo-cursor__tag { position: absolute; left: ${pointer.tag.x}px; top: ${pointer.tag.y}px; display: flex; align-items: center;
        gap: 5px; padding: 3px 7px; border-radius: 999px; background: var(--c); color: var(--on);
        font: 600 11px/1.1 -apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif;
        letter-spacing: .01em; white-space: nowrap; box-shadow: 0 1px 3px rgb(0 0 0 / .18); }
      .demo-cursor__tag img { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; display: block; }
      .demo-cursor__tag[data-avatar] { padding: 2px 8px 2px 2px; }
      .demo-cursor__tag[data-avatar='only'] { padding: 2px; }
      .demo-cursor__tag[data-avatar='only'] img { width: 26px; height: 26px; }
      .demo-press { position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box; ${EFFECTS[options.click]} }
      .demo-press > i { position: absolute; border-radius: 50%; background: var(--c); animation: demo-ink .45s var(--ease) both; }
      @keyframes demo-ring { from { transform: scale(.3); opacity: .95 } to { transform: scale(1.15); opacity: 0 } }
      @keyframes demo-ripple { from { transform: scale(.15); opacity: .45 } 40% { opacity: .3 } to { transform: scale(1); opacity: 0 } }
      @keyframes demo-ink { from { transform: scale(0) } to { transform: scale(1) } }
      @keyframes demo-ink-out { 0%, 45% { opacity: .28 } 100% { opacity: 0 } }
      * { cursor: none !important; caret-animation: manual; }
  `
  return `
(() => {
  if (window.__demoCursor) return
  window.__demoCursor = true
  const o = ${JSON.stringify(setup)}
  const install = () => {
    const style = document.createElement('style')
    style.textContent = ${JSON.stringify(css)}
    document.head.appendChild(style)
    // A pale colour gets a dark outline and dark letters.
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    probe.fillStyle = o.color
    probe.fillRect(0, 0, 1, 1)
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
    const pale = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.7
    const cursor = document.createElement('div')
    cursor.id = 'demo-cursor'
    // The body is scaled, not the cursor: its place on the page stays in page pixels.
    const body = document.createElement('div')
    body.innerHTML = o.html
    cursor.appendChild(body)
    window.__demoCursorSize = o.size
    cursor.toggleAttribute('data-pale', pale)
    if (o.name || o.avatar) {
      const tag = document.createElement('div')
      tag.className = 'demo-cursor__tag'
      if (o.avatar) {
        const image = document.createElement('img')
        image.src = o.avatar
        tag.appendChild(image)
        tag.dataset.avatar = o.name ? 'named' : 'only'
      }
      if (o.name) tag.append(o.name)
      body.appendChild(tag)
    }
    window.__demoLayer().appendChild(cursor)
    // A fingertip leaves the glass when it rests.
    let rest
    const stir = () => {
      if (!o.hides) return
      cursor.removeAttribute('data-rest')
      clearTimeout(rest)
      rest = setTimeout(() => cursor.hasAttribute('data-down') ? stir() : cursor.setAttribute('data-rest', ''), 350)
    }
    // On the stepped clock the director places the cursor itself, at sub-pixel positions (mouse events carry whole
    // pixels, so the end of a slow ease would hold still for frames at a time).
    let pinned = false
    let at = ''
    const moveTo = (x, y) => {
      const next = 'translate(' + x + 'px,' + y + 'px)'
      if (next === at) return
      at = next
      cursor.style.transform = next
      stir()
    }
    window.__demoCursorAt = (x, y) => { pinned = true; moveTo(x, y); window.__demoCarry?.at(x, y) }
    const place = (e) => { if (!pinned) moveTo(e.clientX, e.clientY) }
    window.addEventListener('mousemove', place, true)
    window.addEventListener('pointermove', place, true)
    // A native drag sends the page drag events instead of mouse events, and may end without a mouseup.
    window.addEventListener('dragover', place, true)
    for (const type of ['drop', 'dragend']) window.addEventListener(type, () => cursor.removeAttribute('data-down'), true)
    const press = (x, y, target) => {
      const mark = document.createElement('div')
      mark.className = 'demo-press'
      mark.toggleAttribute('data-pale', pale)
      if (o.click === 'ink') {
        const control = target?.closest?.('button, a, label, summary, input, select, [role], [tabindex]') ?? target
        // Nothing to fill: a press on the page itself, or on something as good as the page.
        const box = control?.getBoundingClientRect?.()
        if (!box || box.width * box.height > innerWidth * innerHeight * 0.25) return
        const radius = Math.hypot(Math.max(x - box.left, box.right - x), Math.max(y - box.top, box.bottom - y))
        Object.assign(mark.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px',
          height: box.height + 'px', borderRadius: getComputedStyle(control).borderRadius })
        const ink = document.createElement('i')
        Object.assign(ink.style, { left: x - box.left - radius + 'px', top: y - box.top - radius + 'px',
          width: radius * 2 + 'px', height: radius * 2 + 'px' })
        mark.appendChild(ink)
      } else Object.assign(mark.style, { left: x + 'px', top: y + 'px' })
      window.__demoLayer().appendChild(mark)
      setTimeout(() => mark.remove(), 750)
    }
    window.addEventListener('mousedown', (e) => {
      place(e)
      let x = e.clientX, y = e.clientY
      if (pinned) { const box = cursor.getBoundingClientRect(); x = box.left; y = box.top }
      cursor.setAttribute('data-down', '')
      stir()
      if (o.click !== 'none') press(x, y, e.target)
      // For the click sound: the director collects these, so a press sounds exactly when it shows.
      window.__demoPresses = [...(window.__demoPresses ?? []), performance.now()]
    }, true)
    window.addEventListener('mouseup', () => { cursor.removeAttribute('data-down'); stir() }, true)
  }
  if (document.body) install()
  else document.addEventListener('DOMContentLoaded', install)
})()
`
}
