/** How close to the viewport's top or bottom edge a target may sit before `reveal` scrolls it in. */
export function revealMargin(viewportHeight: number): number {
  // 150px suits a full-size page; a short panel (a 480px comparison side) gets a margin in proportion.
  return Math.min(150, Math.round(viewportHeight / 6))
}

/**
 * The wheel delta that brings a target box into the comfortable band of the viewport, or 0 when it is
 * already there. Positive scrolls down. One wheel gesture moves at most 240px.
 */
export function revealDelta(box: { y: number; height: number }, viewportHeight: number): number {
  const margin = revealMargin(viewportHeight)
  const below = box.y + box.height - (viewportHeight - margin)
  const above = margin - box.y
  if (below <= 0 && above <= 0) return 0
  return below > 0 ? Math.min(below, 240) : -Math.min(above, 240)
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
