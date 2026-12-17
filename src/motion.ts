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

/** Ease in and out along half a cosine. The default camera curve. */
export const EASE_IN_OUT: CurveToken = {
  id: 'ease-in-out',
  at: t => (1 - Math.cos(Math.PI * clamp01(t))) / 2,
  expr: x => `(1-cos(PI*${x}))/2`,
  css: 'cubic-bezier(0.37, 0, 0.63, 1)',
}

/** Ease out along a cubic: starts at speed and settles. For marks that answer a press. */
export const EASE_OUT: CurveToken = {
  id: 'ease-out',
  at: t => 1 - (1 - clamp01(t)) ** 3,
  expr: x => `(1-pow(1-${x},3))`,
  css: 'cubic-bezier(0.33, 1, 0.68, 1)',
}

/** One camera move: point to point, ease-in-out, 0.8 s. */
export const DEFAULT_MOTION: CameraMotion = { ease: EASE_IN_OUT, seconds: 0.8 }
