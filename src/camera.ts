import type { CameraMotion } from './motion.ts'

/**
 * The virtual camera: which part of the recorded page the video shows. A shot is a zoom (1 = the full frame)
 * and a centre in fractions of the frame. The page itself never zooms, so hit-testing stays exact; ffmpeg cuts
 * every frame through the shot after recording.
 */
export interface Shot {
  zoom: number
  cx: number
  cy: number
}

/** A camera move requested at capture time `start`. */
export interface CameraMove extends Shot {
  start: number
}

/** A camera move laid out in video time. */
export interface CameraLeg {
  start: number
  duration: number
  from: Shot
  to: Shot
}

export const WIDE: Shot = { zoom: 1, cx: 0.5, cy: 0.5 }

/** Keeps a shot inside the frame so the edges never show. */
export function settle(shot: Shot): Shot {
  const zoom = Math.max(1, shot.zoom)
  const half = 0.5 / zoom
  const inside = (c: number) => Math.min(Math.max(c, half), 1 - half)
  return { zoom, cx: inside(shot.cx), cy: inside(shot.cy) }
}

/**
 * The shot at eased progress `e` between two shots. Zoom and pan are one motion: the view scales about the single
 * point the two shots share on screen (their homothety centre), with the zoom travelling geometrically, so every
 * point of the picture moves in step with the zoom. Equal zooms are a straight pan.
 */
export function shotBetween(a: Shot, b: Shot, e: number): Shot {
  if (e <= 0) return settle(a)
  if (e >= 1) return settle(b)
  const from = settle(a)
  const to = settle(b)
  const ratio = to.zoom / from.zoom
  if (Math.abs(Math.log(ratio)) < 1e-4) {
    return {
      zoom: from.zoom,
      cx: from.cx + (to.cx - from.cx) * e,
      cy: from.cy + (to.cy - from.cy) * e,
    }
  }
  const zoom = from.zoom * ratio ** e
  // View sizes are 1/zoom; the fixed point P solves (P - c0) * z0 = (P - c1) * z1.
  const pivot = (c0: number, c1: number) => (c1 * to.zoom - c0 * from.zoom) / (to.zoom - from.zoom)
  const px = pivot(from.cx, to.cx)
  const py = pivot(from.cy, to.cy)
  const k = from.zoom / zoom
  return { zoom, cx: px + (from.cx - px) * k, cy: py + (from.cy - py) * k }
}

/**
 * A shot whose top left corner is on a whole pixel of a video `width` wide (it moves less than one). A page rendered
 * for just that shot is then, pixel for pixel, a cut out of the whole page rendered at the same scale.
 */
export function onPixels(shot: Shot, width: number, viewport: { width: number; height: number }): Shot {
  const align = (c: number, pixels: number) => {
    const size = pixels * shot.zoom
    const start = Math.min(Math.round((c - 0.5 / shot.zoom) * size), Math.floor(size - pixels + 1e-6))
    return (Math.max(0, start) + pixels / 2) / size
  }
  return {
    zoom: shot.zoom,
    cx: align(shot.cx, width),
    cy: align(shot.cy, (width * viewport.height) / viewport.width),
  }
}

/** The camera at video time `t`. */
export function cameraAt(
  legs: CameraLeg[],
  t: number,
  motion: CameraMotion,
  between = shotBetween
): Shot {
  let shot: Shot = WIDE
  for (const leg of legs) {
    if (t < leg.start) break
    shot = between(leg.from, leg.to, motion.ease.at(Math.min(1, (t - leg.start) / leg.duration)))
  }
  return shot
}

/** The part of the page a shot shows, in page pixels. */
export function shotRect(shot: Shot, viewport: { width: number; height: number }) {
  const width = viewport.width / shot.zoom
  const height = viewport.height / shot.zoom
  return {
    left: shot.cx * viewport.width - width / 2,
    top: shot.cy * viewport.height - height / 2,
    right: shot.cx * viewport.width + width / 2,
    bottom: shot.cy * viewport.height + height / 2,
  }
}

type Rect = ReturnType<typeof shotRect>

/** Room for the cursor's arrow, which hangs right of and below its point, in page pixels. */
export const ARROW = 26

export const inRect = (point: { x: number; y: number }, rect: Rect) =>
  point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom

/**
 * Where the cursor goes on its way through a shot: `point`, or the nearest place in the shot. The whole arrow stays in
 * view, except as far as it already hung over an edge of the last frame's shot (`from`, with the cursor at `last`),
 * or will at the place it is going (`target`, in the shot the camera is moving to): so it never jumps.
 */
export function keepCursorIn(
  point: { x: number; y: number },
  shot: Rect,
  from: { shot: Rect; at: { x: number; y: number } },
  to: { shot: Rect; at: { x: number; y: number } }
) {
  const room = (edge: 'right' | 'bottom', axis: 'x' | 'y') =>
    Math.max(0, Math.min(ARROW, from.shot[edge] - from.at[axis], to.shot[edge] - to.at[axis]))
  return {
    x: Math.max(shot.left, Math.min(point.x, shot.right - room('right', 'x'))),
    y: Math.max(shot.top, Math.min(point.y, shot.bottom - room('bottom', 'y'))),
  }
}

/**
 * Lays camera moves out in video time: each leg starts where the camera is, lasts exactly `motion.seconds` and
 * begins no earlier than the previous leg lands (point to point, never blended). A move to where the camera
 * already is is dropped.
 */
export function cameraLegs(
  moves: CameraMove[],
  toVideo: (t: number) => number,
  motion: CameraMotion
): CameraLeg[] {
  const legs: CameraLeg[] = []
  let shot: Shot = WIDE
  for (const move of moves) {
    const to = settle(move)
    if (
      Math.abs(to.zoom - shot.zoom) < 1e-3 &&
      Math.abs(to.cx - shot.cx) < 1e-3 &&
      Math.abs(to.cy - shot.cy) < 1e-3
    )
      continue
    const last = legs[legs.length - 1]
    const start = Math.max(toVideo(move.start), last ? last.start + last.duration : 0)
    legs.push({ start, duration: motion.seconds, from: shot, to })
    shot = to
  }
  return legs
}

/**
 * The camera as an ffmpeg `perspective` filter: per frame (time = input frame / fps after the `fps` filter), the
 * shot's four corners in source pixels, from the same maths as `shotBetween`, so zoom and pan come from one
 * eased value and land on sub-pixel corners. (`zoompan` rounds the crop's position and size to whole pixels
 * separately, so zoom and pan step out of sync and shimmer.) `first` is the video frame its input starts at.
 */
export function cameraFilter(legs: CameraLeg[], fps: number, motion: CameraMotion, first = 0) {
  const T = first ? `((in+${first})/${fps})` : `(in/${fps})`
  const num = (n: number) => String(Number(n.toPrecision(15)))
  const shotExpr = (leg: CameraLeg) => {
    const x = `clip((${T}-${num(leg.start)})/${num(leg.duration)},0,1)`
    const e = `(${motion.ease.expr(x)})`
    const l0 = Math.log(leg.from.zoom)
    const l1 = Math.log(leg.to.zoom)
    const zoom = `exp(${num(l0)}+${num(l1 - l0)}*${e})`
    if (Math.abs(l1 - l0) < 1e-4) {
      return {
        zoom: num(leg.from.zoom),
        cx: `(${num(leg.from.cx)}+${num(leg.to.cx - leg.from.cx)}*${e})`,
        cy: `(${num(leg.from.cy)}+${num(leg.to.cy - leg.from.cy)}*${e})`,
      }
    }
    const px =
      (leg.to.cx * leg.to.zoom - leg.from.cx * leg.from.zoom) / (leg.to.zoom - leg.from.zoom)
    const py =
      (leg.to.cy * leg.to.zoom - leg.from.cy * leg.from.zoom) / (leg.to.zoom - leg.from.zoom)
    // c = P + (c0 - P) * (z0 / z).
    const ratio = `(${num(leg.from.zoom)}/${zoom})`
    return {
      zoom,
      cx: `(${num(px)}+${num(leg.from.cx - px)}*${ratio})`,
      cy: `(${num(py)}+${num(leg.from.cy - py)}*${ratio})`,
    }
  }
  const pick = (key: 'zoom' | 'cx' | 'cy', base: string) => {
    let expr = shotExpr(legs[legs.length - 1])[key]
    for (let i = legs.length - 2; i >= 0; i -= 1)
      expr = `if(lt(${T},${num(legs[i + 1].start)}),${shotExpr(legs[i])[key]},${expr})`
    return `if(lt(${T},${num(legs[0].start)}),${base},${expr})`
  }
  const zoom = pick('zoom', '1')
  const cx = pick('cx', '0.5')
  const cy = pick('cy', '0.5')
  const left = `(${cx}-0.5/(${zoom}))*W`
  const right = `(${cx}+0.5/(${zoom}))*W`
  const top = `(${cy}-0.5/(${zoom}))*H`
  const bottom = `(${cy}+0.5/(${zoom}))*H`
  return `perspective=x0='${left}':y0='${top}':x1='${right}':y1='${top}':x2='${left}':y2='${bottom}':x3='${right}':y3='${bottom}':interpolation=cubic:sense=source:eval=frame`
}
