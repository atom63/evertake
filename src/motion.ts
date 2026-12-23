/**
 * Motion tokens. Everything that moves at the same time in a demo (a camera's zoom and pan, the cursor
 * travelling with it) reads its curve and its length from one token, so they can never drift apart.
 *
 * A project passes its own token in `demo.config.ts` (`motion`), ideally the same object its app animates
 * with, so the videos and the product share one curve. Without one, `DEFAULT_MOTION` is used.
 *
 * A curve carries the same curve in each form its consumers need: a function for TypeScript, an ffmpeg
 * expression for the encoder and a CSS timing function for in-page marks. `verifyMotion` checks they agree.
 */

export interface CurveToken {
  /** Token name. */
  id: string
  /** The curve: progress 0..1 to eased progress 0..1, flat at both ends. */
  at: (t: number) => number
  /** The same curve as an ffmpeg expression of `x` (0..1). */
  expr: (x: string) => string
  /** The closest CSS timing function. */
  css: string
}

/** The one camera move: every zoom and pan has this curve and this length. */
export interface CameraMotion {
  ease: CurveToken
  seconds: number
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))

/** Ease in and out along half a cosine: the gentle one. */
export const EASE_IN_OUT: CurveToken = {
  id: 'ease-in-out',
  at: t => (1 - Math.cos(Math.PI * clamp01(t))) / 2,
  expr: x => `(1-cos(PI*${x}))/2`,
  css: 'cubic-bezier(0.37, 0, 0.63, 1)',
}

/** How much faster than even `EASE_IN_OUT_STRONG` goes at its middle. */
const STRENGTH = 2.4

/** A stronger ease in and out: as soft at both ends as `EASE_IN_OUT`, and quick through the middle. The default camera curve. */
export const EASE_IN_OUT_STRONG: CurveToken = {
  id: 'ease-in-out-strong',
  at: t => {
    const x = clamp01(t)
    return x ** STRENGTH / (x ** STRENGTH + (1 - x) ** STRENGTH)
  },
  expr: x => `(pow(${x},${STRENGTH})/(pow(${x},${STRENGTH})+pow(1-${x},${STRENGTH})))`,
  css: 'cubic-bezier(0.61, -0.03, 0.39, 1.02)',
}

/** `EASE_IN_OUT` with its fast part earlier: sets off sooner and takes longer to land. For a camera that keeps up. */
export const EASE_BRISK: CurveToken = {
  id: 'brisk',
  at: t => (1 - Math.cos(Math.PI * (1 - (1 - clamp01(t)) ** 1.25))) / 2,
  expr: x => `(1-cos(PI*(1-pow(1-${x},1.25))))/2`,
  css: 'cubic-bezier(0.35, 0.04, 0.48, 1.02)',
}

/** How stiff `EASE_SPRING` is, and what scales its end to exactly 1. */
const SPRING = 9
const SPRING_END = 1 - (1 + SPRING) * Math.exp(-SPRING)

/** A critically damped spring: gets going at once, then settles for most of its length, with no overshoot. */
export const EASE_SPRING: CurveToken = {
  id: 'spring',
  at: t => (1 - (1 + SPRING * clamp01(t)) * Math.exp(-SPRING * clamp01(t))) / SPRING_END,
  expr: x => `((1-(1+${SPRING}*${x})*exp(-${SPRING}*${x}))/${SPRING_END})`,
  css: 'cubic-bezier(0.29, 0.51, 0.1, 1.05)',
}

/** Ease out along a cubic: starts at speed and settles. For marks that answer a press. */
export const EASE_OUT: CurveToken = {
  id: 'ease-out',
  at: t => 1 - (1 - clamp01(t)) ** 3,
  expr: x => `(1-pow(1-${x},3))`,
  css: 'cubic-bezier(0.33, 1, 0.68, 1)',
}

/** The default camera move, `steady`'s: point to point, a strong ease-in-out, 0.8 s. */
export const DEFAULT_MOTION: CameraMotion = { ease: EASE_IN_OUT_STRONG, seconds: 0.8 }
