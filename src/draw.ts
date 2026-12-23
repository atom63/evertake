/** What everything drawn around the page shares: boxes, text faces, and a page of its own to draw on. */
import type { BrowserContext, Page } from 'playwright'

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Box extends Point, Size {}

/** The nearest even number: H.264 in yuv420p takes no odd sizes. */
export const even = (n: number) => Math.round(n / 2) * 2

export const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n))

/** A box in other units, on even pixels. */
export const scaled = (box: Box, k: number): Box => ({
  x: even(box.x * k),
  y: even(box.y * k),
  width: even(box.width * k),
  height: even(box.height * k),
})

/** The middle of a box, or the point at these shares of its width and height. */
export const pointIn = (box: Box, ax = 0.5, ay = 0.5): Point => ({
  x: box.x + box.width * ax,
  y: box.y + box.height * ay,
})

/** A box as inline CSS. */
export const place = (box: Box) => `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`

export const escape = (text: string) =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export const SANS = `Inter, Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', 'WenQuanYi Zen Hei', sans-serif`
export const MONO = `'Geist Mono', ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace`

/** Runs `draw` on a new page of this size, and closes it. */
export async function onPage<T>(context: BrowserContext, size: Size, draw: (page: Page) => Promise<T>) {
  const page = await context.newPage()
  try {
    await page.setViewportSize({ width: size.width, height: size.height })
    return await draw(page)
  } finally {
    await page.close()
  }
}

/**
 * Two frames, so what was just set is on screen at its own size: on a Mac the first caption card, shot straight after
 * the resize, once came out as the top-left part of a larger render, tiled 2 × 2.
 */
export const painted = (page: Page) =>
  page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))

/** How light a CSS colour is, 0 to 1. Runs in a page. */
export function lightness(color: string) {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}
