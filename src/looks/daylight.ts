import type { Look } from '../look.ts'
import { field, LIGHT, lightCss, type Shader } from './scene.ts'

/** Sun through a window's panes: sheared, and softer the further they fall. */
const wall: Shader = (x, y, { accent, ratio, mix, clamp, smooth }) => {
  const dx = x - ratio / 2
  const dy = y - 0.5
  const across = dx * 0.93 + dy * 0.52 + 0.05
  const down = dy * 0.98 - dx * 0.3 + 0.02
  const soft = 0.018 + 0.05 * clamp(0.5 + dx * 0.35 + dy * 0.5)
  const pane = (from: number, to: number, at: number) =>
    smooth(from - soft, from + soft, at) * (1 - smooth(to - soft, to + soft, at))
  let light = 0
  for (let i = 0; i < 4; i += 1) light = Math.max(light, pane(i * 0.47 - 1.02, i * 0.47 - 0.6, across))
  light *= pane(-0.62, -0.06, down) + pane(-0.01, 0.58, down)
  light = clamp(light) * (1 - 0.35 * clamp((x / ratio) * 0.6 + y * 0.5))
  // Sunlight is warm whatever the wall's colour, so the lit part leans to yellow, not only to white.
  const c = Math.min(accent.c, 0.15)
  const hue = (accent.h * Math.PI) / 180
  const sun = (95 * Math.PI) / 180
  const a = mix(c * 0.3 * Math.cos(hue + 0.1), c * 0.1 * Math.cos(hue) + 0.014 * Math.cos(sun), light)
  const b = mix(c * 0.3 * Math.sin(hue + 0.1), c * 0.1 * Math.sin(hue) + 0.014 * Math.sin(sun), light)
  return [mix(0.845 - 0.05 * y - (0.02 * x) / ratio, 0.972, light), Math.hypot(a, b), (Math.atan2(b, a) * 180) / Math.PI]
}

/** A pale wall in the accent with the sun on it, the caption centred under the window. */
export const daylight: Look = {
  ...LIGHT,
  about: 'sun through a window on a pale wall in your colour, a quiet caption under the page',
  css: ({ format }) => lightCss(format),
  ground: field(wall),
}
