/** How close to the viewport's top or bottom edge a target may sit before `reveal` scrolls it in. */
export function revealMargin(viewportHeight: number): number {
  // 150px suits a full-size page; a short panel (a 480px comparison side) gets a margin in proportion.
  return Math.min(150, Math.round(viewportHeight / 6))
}

/**
 * The scroll that brings a target box into the comfortable band of the viewport, or 0 when it is already there.
 * Positive scrolls down. One gesture goes the whole way, so a long scroll glides without a stop; `reveal` measures again
 * after it, in case the page moved meanwhile.
 */
export function revealDelta(box: { y: number; height: number }, viewportHeight: number): number {
  const margin = revealMargin(viewportHeight)
  const below = box.y + box.height - (viewportHeight - margin)
  const above = margin - box.y
  if (below <= 0 && above <= 0) return 0
  return below > 0 ? below : -above
}

/** The top speed of a wheel gesture, in px a second. */
export const WHEEL_SPEED = 1500
/** How fast a wheel gesture speeds up and slows down, in px a second per second. */
export const WHEEL_ACCEL = 6000

/**
 * The wheel delta for each frame of one gesture that scrolls `distance` px: it speeds up from rest to at most
 * `WHEEL_SPEED`, and slows to rest on the last pixel, so the page glides instead of jumping a step at a time. The
 * deltas are whole pixels and add up to `distance`.
 */
export function wheelSteps(distance: number, fps: number): number[] {
  const total = Math.round(Math.abs(distance))
  const sign = Math.sign(distance)
  const dt = 1 / fps
  const steps: number[] = []
  let speed = 0
  for (let done = 0; done < total; ) {
    const left = total - done
    speed = Math.min(speed + WHEEL_ACCEL * dt, WHEEL_SPEED, Math.sqrt(2 * WHEEL_ACCEL * left))
    const step = Math.min(left, Math.max(1, Math.round(speed * dt)))
    steps.push(step * sign)
    done += step
  }
  return steps
}

/**
 * The part of a target that has to be in view: all of it, or, when it is taller than the comfortable band (a canvas, a
 * whole column), only the point the cursor goes to.
 */
export function revealTarget(box: { y: number; height: number }, viewportHeight: number, ay = 0.5) {
  const band = viewportHeight - 2 * revealMargin(viewportHeight)
  return box.height <= band ? box : { y: box.y + box.height * ay, height: 0 }
}

/** Whether a wheel gesture moved the target at all; when it did not, nothing under the cursor can scroll it. */
export function wheelMoved(before: { y: number }, after: { y: number }): boolean {
  return Math.abs(after.y - before.y) >= 1
}

/**
 * Notes in the page, on its clock, when it or a panel in it last scrolled: one in a frame of the same site or in a shadow
 * root too, if it takes up a twentieth of the window or more. One that has scrolled for 1.5 s without a rest, such as a
 * ticker, is part of the picture, and nothing waits for it.
 */
export const scrollScript = `
(() => {
  if (window.__demoScrolledAt !== undefined) return
  window.__demoScrolledAt = -Infinity
  let top = window
  try { if (window.top.__demoScrolledAt !== undefined) top = window.top } catch {}
  const runs = new WeakMap()
  const onScroll = event => {
    const target = event.composedPath()[0]
    const box = target === document ? document.documentElement : target
    if (box.clientWidth * box.clientHeight < (top.innerWidth * top.innerHeight) / 20) return
    const now = top.performance.now()
    const last = runs.get(target)
    const from = last && now - last.at < 100 ? last.from : now
    runs.set(target, { from, at: now })
    if (target !== top.document && now - from > 1500) return
    top.__demoScrolledAt = now
  }
  document.addEventListener('scroll', onScroll, true)
  // A scroll in a shadow root doesn't reach the document.
  const attach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (options) {
    const root = attach.call(this, options)
    root.addEventListener('scroll', onScroll, true)
    return root
  }
})()
`
