/**
 * `evertake --draft`: a quick look at a scene before it is recorded. The page runs exactly as in the final, but only one
 * frame in `DRAFT_EVERY` is filmed. The storyboard shows each beat, and the report says what can be measured.
 */

/** Films 10 frames a second of a 60 fps scene. */
export const DRAFT_EVERY = 6

/** A video in a feed on a phone is about this wide, in CSS pixels. The storyboard's tiles are too. */
export const PHONE_WIDTH = 400

/** Below this, text on a phone can't be read. */
const SMALLEST_TEXT = 6

/** One thing the script did, on the video's clock. */
export interface Beat {
  time: number
  what: string
  /** A camera move, whose time shifts with it when the page keeps it waiting. */
  camera?: boolean
}

/** A control the cursor pressed: whether the shot cut it off, and its smallest text, in pixels of the page as zoomed. */
export interface Pressed extends Beat {
  cut: boolean
  text?: number
}

/** The storyboard's grid: fewer tiles for a tall video, so that the sheet can still be read when it is scaled down. */
export function storyboardGrid(portrait: boolean, square: boolean) {
  return portrait ? { columns: 5, most: 10 } : { columns: 4, most: square ? 12 : 20 }
}

/**
 * The moments a storyboard shows: the first and last frame, each beat as it happens, the result just before the next
 * one, and the middle of long stretches. Moments close together share a tile, and closer ones do when there are too many.
 */
export function storyboardTimes(beats: number[], end: number, most: number) {
  const last = Math.max(0, end - 0.1)
  const wanted = beats.flatMap(time => [time - 0.1, time + 0.15]).filter(time => time > 0 && time < last)
  for (let near = 0.4; ; near *= 1.2) {
    const times = [0]
    for (const time of wanted.sort((a, b) => a - b))
      if (time - times[times.length - 1] >= near && last - time >= near) times.push(time)
    if (last > 0) times.push(last)
    const filled = times.flatMap((time, i) => {
      const gap = i ? time - times[i - 1] : 0
      const parts = Math.ceil(gap / Math.max(1.5, near * 2))
      return Array.from({ length: Math.max(1, parts) }, (_, k) => time - (gap * (parts - 1 - k)) / Math.max(1, parts))
    })
    if (filled.length <= most) return filled
  }
}

/** Stretches of `[start, end]` in which nothing in the picture changes. `changes` are the times of new frames, `moving` the camera's moves. */
export function stillStretches(changes: number[], moving: { start: number; end: number }[], end: number) {
  const busy = [...changes.map(time => ({ start: time, end: time })), ...moving, { start: end, end }].sort((a, b) => a.start - b.start)
  const still: { start: number; end: number }[] = []
  let from = 0
  for (const { start, end } of busy) {
    if (start > from) still.push({ start: from, end: start })
    from = Math.max(from, end)
  }
  return still
}

/** What to fix, from what was measured. `scale` is how many pixels wide a page pixel is on a phone, before the camera's zoom. */
export function draftProblems(draft: {
  end: number
  still: { start: number; end: number }[]
  pressed: Pressed[]
  scale: number
  /** Whether the video is for phones (square or vertical), so its text has to be read on one. */
  phone: boolean
  /** How far the page scrolls sideways, in CSS pixels: it is laid out for a wider one. */
  sideways: number
}) {
  const problems: string[] = []
  const { end, still, pressed, scale, phone, sideways } = draft
  if (sideways > 2) problems.push(`the page is ${sideways} px too narrow for its content and scrolls sideways: give it a wider page`)
  for (const stretch of still) {
    const length = stretch.end - stretch.start
    // The ending may rest on the result.
    if (stretch.end >= end - 0.05 ? length > 3 : length > (stretch.start < 0.05 ? 1.1 : 1.5))
      problems.push(`${stretch.start.toFixed(1)}–${stretch.end.toFixed(1)} s: nothing moves for ${length.toFixed(1)} s`)
  }
  for (const { time, what } of pressed.filter(press => press.cut))
    problems.push(`${time.toFixed(1)} s: ${what} is cut off by the shot: name a wider one, or focus() on it first`)
  const small = pressed
    .filter(press => press.text !== undefined && press.text * scale < SMALLEST_TEXT)
    .sort((a, b) => a.text! - b.text!)[0]
  if (phone && small)
    problems.push(
      `${small.time.toFixed(1)} s: the text of ${small.what} is ${(small.text! * scale).toFixed(1)} px high on a phone, too small to read: a closer shot, or a narrower page (--page)`
    )
  if (end > 20) problems.push(`${end.toFixed(0)} s long: cut a beat, 12 to 20 s is plenty`)
  return problems
}
