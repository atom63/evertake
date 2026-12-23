/**
 * Camera movement styles. A scene names a shot (`medium`, `close`, `detail`), the video names a style (`steady`,
 * `glide`, …), and every number behind them comes from the token tables here. To add a style: an entry in
 * `MOVEMENTS`, built from tokens; `pnpm test` checks it.
 */
import { type CameraMotion, type CurveToken, EASE_BRISK, EASE_IN_OUT_STRONG, EASE_SPRING } from './motion.ts'

/** Zooms: each step is 1.2 times the one before, so one step looks as big anywhere on the ladder. */
export const ZOOM = { x1: 1.2, x2: 1.44, x3: 1.73, x4: 2.07, x5: 2.49 } as const

/** How long a move lasts, in seconds. */
export const MOVE = { quick: 0.7, normal: 0.8, slow: 1 } as const

/** How long the camera stays on a shot, at least, before it leaves for the next, in seconds. */
export const DWELL = { short: 0.2, normal: 0.4, long: 0.8 } as const

/** Room around what a shot shows, as a share of the page's shorter side. */
export const PAD = { tight: 0.02, normal: 0.03, roomy: 0.06 } as const

/**
 * How near the edge of the shot the cursor's next target may be before the camera pans to it, as a share of the shot.
 * `edge` pans only to what is nearly out of view; `centre` keeps the action in the middle.
 */
export const REAIM = { edge: 0.1, centre: 0.35 } as const

/** How close a shot is: `medium` a control and its result, `close` one control or panel, `detail` something small. */
export type ShotName = 'medium' | 'close' | 'detail'

export interface Movement extends CameraMotion {
  /** One line, for `evertake movements`. */
  about: string
  ease: CurveToken
  seconds: number
  /** The closest each shot gets. A target too big for it gets the next zoom down that shows all of it. */
  shots: Record<ShotName, number>
  dwell: number
  pad: number
  reaim: number
}

/** The styles that ship. */
export const MOVEMENTS: Record<string, Movement> = {
  steady: {
    about: 'even and plain: medium push-ins, the camera stays put between them',
    ease: EASE_IN_OUT_STRONG,
    seconds: MOVE.normal,
    shots: { medium: ZOOM.x2, close: ZOOM.x3, detail: ZOOM.x4 },
    dwell: DWELL.normal,
    pad: PAD.normal,
    reaim: REAIM.edge,
  },
  glide: {
    about: 'slow and soft: small push-ins with room around them, long stays',
    ease: EASE_IN_OUT_STRONG,
    seconds: MOVE.slow,
    shots: { medium: ZOOM.x1, close: ZOOM.x2, detail: ZOOM.x3 },
    dwell: DWELL.long,
    pad: PAD.roomy,
    reaim: REAIM.edge,
  },
  snap: {
    about: 'fast and close: springs in tight and settles, short stays',
    ease: EASE_SPRING,
    seconds: MOVE.quick,
    shots: { medium: ZOOM.x3, close: ZOOM.x4, detail: ZOOM.x5 },
    dwell: DWELL.short,
    pad: PAD.tight,
    reaim: REAIM.edge,
  },
  follow: {
    about: 'pans along: once pushed in, the camera centres on each thing the cursor goes to',
    ease: EASE_BRISK,
    seconds: MOVE.quick,
    shots: { medium: ZOOM.x2, close: ZOOM.x3, detail: ZOOM.x4 },
    dwell: DWELL.short,
    pad: PAD.normal,
    reaim: REAIM.centre,
  },
  still: {
    about: 'no camera moves: the whole page all the way through',
    ease: EASE_IN_OUT_STRONG,
    seconds: MOVE.normal,
    shots: { medium: 1, close: 1, detail: 1 },
    dwell: DWELL.normal,
    pad: PAD.normal,
    reaim: REAIM.edge,
  },
}

export const DEFAULT_MOVEMENT = 'steady'

/** A style by name, from the built-in ones and the project's own, with the project's motion token over its curve and length. */
export function resolveMovement(
  name: string = DEFAULT_MOVEMENT,
  own: Record<string, Movement> = {},
  motion?: CameraMotion
): Movement {
  const all = { ...MOVEMENTS, ...own }
  if (!Object.hasOwn(all, name))
    throw new Error(`unknown movement ${name}; pick from ${Object.keys(all).join(', ')}`)
  return { ...all[name], ...(motion ? { ease: motion.ease, seconds: motion.seconds } : {}) }
}

/**
 * The zoom for a shot of an area `width` × `height` page pixels: the shot's own, or the largest step of the ladder
 * below it that shows the whole area with its padding. 1, the full frame, when no step does.
 */
export function shotZoom(
  movement: Movement,
  shot: ShotName,
  area: { width: number; height: number },
  viewport: { width: number; height: number }
) {
  const most = movement.shots[shot]
  if (most === undefined)
    throw new Error(`unknown shot ${shot}; pick from ${Object.keys(movement.shots).join(', ')}`)
  const pad = 2 * movement.pad * Math.min(viewport.width, viewport.height)
  const across = (size: number, page: number) => page / Math.min(page, Math.max(1, size + pad))
  const fits = Math.min(across(area.width, viewport.width), across(area.height, viewport.height))
  const steps = [most, ...Object.values(ZOOM).filter(zoom => zoom < most)]
  return Math.max(1, ...steps.filter(zoom => zoom <= fits))
}
