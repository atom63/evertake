/**
 * The motion rule, as a check a project runs in CI: things that move together read one curve and one length.
 *
 * 1. Source: scene files name their shots (`focus(target, 'close')`, `frame(parts, 'medium')`, `wide()`): no zoom,
 *    padding, duration or curve on a camera call, and no easing curve of their own.
 * 2. Layout: every camera leg lasts `motion.seconds`, starts where the last one landed and never overlaps it,
 *    however time is warped.
 * 3. Zoom and pan in step: within a leg the frame scales about one fixed point.
 * 4. The curve's ffmpeg form and CSS-free function agree, and it starts and lands at rest without overshooting.
 * 5. The encoder's ffmpeg camera is the same camera as `cameraAt`, frame by frame.
 *
 *   import { verifyMotion } from 'evertake/verify'
 *   const failures = verifyMotion({ motion: MOTION.camera, sceneFiles: ['demo/scenes.ts'] })
 */
import { readFileSync } from 'node:fs'
import { type Shot, cameraAt, cameraFilter, cameraLegs, shotBetween } from './camera.ts'
import { type CameraMotion, DEFAULT_MOTION } from './motion.ts'

export interface VerifyMotionOptions {
  motion?: CameraMotion
  /** Scene and helper files to scan for zooms and camera timing by hand and for home-made curves. */
  sceneFiles?: string[]
  /**
   * The app's own camera interpolation, if it has one (a timeline camera track). Checked to land on the same
   * shots as the recorder's, so the product's camera and the videos' camera match.
   */
  appBetween?: (a: Shot, b: Shot, e: number) => Shot
}

export function verifyMotion(options: VerifyMotionOptions = {}): string[] {
  const motion = options.motion ?? DEFAULT_MOTION
  const failures: string[] = []
  const fail = (message: string) => failures.push(message)

  // 1. Source.
  for (const file of options.sceneFiles ?? []) {
    const source = readFileSync(file, 'utf8')
    source.split('\n').forEach((line, index) => {
      const at = `${file}:${index + 1}`
      const focus = /\.focus\(([^()]|\([^()]*\))*\)/.exec(line)
      if (focus) {
        let depth = 0
        let commas = 0
        for (const char of focus[0].slice('.focus('.length, -1)) {
          if ('({['.includes(char)) depth += 1
          else if (')}]'.includes(char)) depth -= 1
          else if (char === ',' && depth === 0) commas += 1
        }
        if (commas > 1)
          fail(`${at}: focus() takes (target, shot) only; the move's length is the motion token's`)
      }
      if (/\.focus\(.*,\s*\d*\.?\d+\s*\)/.test(line) || (/\.frame\(/.test(line) && /\b(pad|max)\s*:/.test(line)))
        fail(`${at}: name the shot ('medium', 'close', 'detail'); its zoom and padding are the movement style's`)
      if (/\.wide\([^)]/.test(line)) fail(`${at}: wide() takes no arguments`)
      if (/\b(duration|seconds|easing|ease)\s*:/.test(line) && /\.(focus|wide|frame)\(/.test(line))
        fail(`${at}: camera calls take no duration or easing`)
    })
    if (/Math\.cos|\*\s*t\s*\*\s*t|cubic-bezier|pow\(\s*\$\{x\}/.test(source))
      fail(`${file} defines its own easing curve; use the motion token`)
  }

  // 2. Leg layout.
  const D = motion.seconds
  const moves = [
    { start: 0.2, zoom: 1.7, cx: 0.3, cy: 0.4 },
    { start: 0.25, zoom: 1.3, cx: 0.4, cy: 0.5 }, // requested while the first is still moving
    { start: 0.3, zoom: 1.3, cx: 0.4, cy: 0.5 }, // same shot again: dropped
    { start: 3, zoom: 1, cx: 0.5, cy: 0.5 },
    { start: 3.1, zoom: 2.2, cx: 0.2, cy: 0.3 },
  ]
  for (const warp of [
    (t: number) => t,
    (t: number) => t * 0.3,
    (t: number) => (t < 2 ? t : 2 + (t - 2) * 4),
  ]) {
    const legs = cameraLegs(moves, warp, motion)
    if (legs.length !== 4) fail(`expected 4 legs (one duplicate dropped), got ${legs.length}`)
    legs.forEach((leg, i) => {
      if (leg.duration !== D) fail(`leg ${i} lasts ${leg.duration} s, not ${D} s`)
      const previous = legs[i - 1]
      if (previous) {
        if (leg.start < previous.start + previous.duration - 1e-9)
          fail(`leg ${i} starts before leg ${i - 1} lands`)
        if (JSON.stringify(leg.from) !== JSON.stringify(previous.to))
          fail(`leg ${i} does not start where leg ${i - 1} landed`)
      }
    })
  }

  // 3. Zoom and pan in step.
  const screen = (p: number, c: number, zoom: number) => (p - c) * zoom + 0.5
  const pairs: [Shot, Shot][] = [
    [
      { zoom: 1, cx: 0.5, cy: 0.5 },
      { zoom: 1.7, cx: 0.3, cy: 0.62 },
    ],
    [
      { zoom: 1.7, cx: 0.3, cy: 0.62 },
      { zoom: 1.25, cx: 0.6, cy: 0.45 },
    ],
    [
      { zoom: 2.2, cx: 0.7, cy: 0.3 },
      { zoom: 1, cx: 0.5, cy: 0.5 },
    ],
  ]
  for (const [from, to] of pairs) {
    const end = shotBetween(from, to, 1)
    if (Math.abs(end.zoom - to.zoom) + Math.abs(end.cx - to.cx) + Math.abs(end.cy - to.cy) > 1e-9)
      fail(`a leg to ${JSON.stringify(to)} lands at ${JSON.stringify(end)}`)
    for (const p of [0.1, 0.4, 0.9]) {
      for (const e of [0.2, 0.5, 0.8]) {
        const shot = shotBetween(from, to, e)
        const zoomShare = (shot.zoom - from.zoom) / (to.zoom - from.zoom)
        const a = screen(p, from.cx, from.zoom)
        const b = screen(p, to.cx, to.zoom)
        const share =
          Math.abs(b - a) < 1e-9 ? zoomShare : (screen(p, shot.cx, shot.zoom) - a) / (b - a)
        if (Math.abs(share - zoomShare) > 1e-9)
          fail(
            `pan and zoom out of step: at e=${e} a point is ${share.toFixed(3)} of the way, the zoom ${zoomShare.toFixed(3)}`
          )
        if (options.appBetween) {
          const app = options.appBetween(from, to, e)
          if (
            Math.abs(app.zoom - shot.zoom) +
              Math.abs(app.cx - shot.cx) +
              Math.abs(app.cy - shot.cy) >
            1e-9
          )
            fail(`the app's camera and the recorder's disagree at e=${e}`)
        }
      }
    }
  }

  // 4. The curve.
  const token = motion.ease
  if (
    Math.abs(token.at(0)) > 1e-9 ||
    Math.abs(token.at(1) - 1) > 1e-9
  )
    fail(`${token.id} does not go from 0 to 1`)
  const slope = (from: number, to: number) => (token.at(to) - token.at(from)) / (to - from)
  if (slope(0, 1e-4) > 0.05 || slope(1 - 1e-4, 1) > 0.05)
    fail(`${token.id} does not start and land at rest`)
  for (let i = 0; i < 100; i += 1)
    if (slope(i / 100, (i + 1) / 100) < 0) {
      fail(`${token.id} turns back at ${i / 100}`)
      break
    }
  const viaExpr = (t: number) =>
    Function(
      'cos',
      'PI',
      'pow',
      'exp',
      `return ${token.expr(String(t))}`
    )(Math.cos, Math.PI, Math.pow, Math.exp) as number
  for (const t of [0.1, 0.3, 0.5, 0.7, 0.9])
    if (Math.abs(viaExpr(t) - token.at(t)) > 1e-9)
      fail(`${token.id}: the ffmpeg form disagrees with the function at ${t}`)

  // 5. The ffmpeg camera is the same camera.
  {
    const fps = 30
    const legs = cameraLegs(moves, t => t, motion)
    const filter = cameraFilter(legs, fps, motion)
    const corner = (name: string) => {
      const match = new RegExp(`${name}='([^']*)'`).exec(filter)
      if (!match) throw new Error(`no ${name} in the camera filter`)
      const body = match[1].replace(/\bif\(/g, 'IF(').replace(/\(in\//g, '(IN/')
      return Function(
        'IF',
        'lt',
        'clip',
        'exp',
        'cos',
        'PI',
        'pow',
        'IN',
        'W',
        'H',
        `return ${body}`
      ) as (...args: unknown[]) => number
    }
    const x0 = corner('x0')
    const y0 = corner('y0')
    const IF = (c: number, a: number, b: number) => (c ? a : b)
    const lt = (a: number, b: number) => (a < b ? 1 : 0)
    const clip = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
    for (let frame = 0; frame < 5 * fps; frame += 1) {
      const shot = cameraAt(legs, frame / fps, motion)
      const left = (shot.cx - 0.5 / shot.zoom) * 1000
      const top = (shot.cy - 0.5 / shot.zoom) * 1000
      const args = [IF, lt, clip, Math.exp, Math.cos, Math.PI, Math.pow, frame, 1000, 1000]
      const gotLeft = x0(...args)
      const gotTop = y0(...args)
      if (Math.abs(gotLeft - left) > 1e-3 || Math.abs(gotTop - top) > 1e-3) {
        fail(
          `frame ${frame}: the ffmpeg camera is at (${gotLeft.toFixed(3)}, ${gotTop.toFixed(3)}), cameraAt at (${left.toFixed(3)}, ${top.toFixed(3)})`
        )
        break
      }
    }
  }

  return failures
}
