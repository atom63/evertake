import type { Look } from '../look.ts'
import { DARK, darkCss, field, LIGHT, lightCss, type Shader } from './scene.ts'

/** Curved sheets that overlap, each with a lit edge and a soft shadow on the one under it. */
const sheets: Shader = (x, y, { accent, ratio, pixel, dark, mix, clamp, smooth }) => {
  const count = 8
  const angle = -0.62
  const dx = x - ratio / 2
  const dy = y - 0.5
  const across = dx * Math.cos(angle) + dy * Math.sin(angle)
  const along = dy * Math.cos(angle) - dx * Math.sin(angle)
  /** How far a point is inside sheet `i`, from its edge. */
  const inside = (i: number) => {
    const at = (i * 2.55) / (count - 1) - 1.25 + 0.05 * Math.sin(i * 2.3)
    return (across - at * (1 + 0.3 * along) - 0.17 * Math.sin(1.55 * along + 0.34 * i + 0.5) - 0.03 * Math.sin(3.6 * along + i)) * 0.95
  }
  const c = Math.min(accent.c, dark ? 0.17 : 0.15)
  const toYellow = (95 - accent.h + 360) % 360 < 180 ? 1 : -1
  const colour = (i: number, depth: number, above: number) => {
    const body = Math.exp(-depth / (dark ? 0.2 : 0.3))
    const edge = Math.exp(-depth / (dark ? 0.006 : 0.012))
    const shadow = Math.exp(-above / (dark ? 0.1 : 0.085))
    const wave = Math.sin(2.2 * along + i)
    if (dark) {
      const dim = 1 - 0.5 * smooth(0.6, 1, y)
      const t = clamp(0.1 + 0.8 * body + 0.12 * wave - 0.55 * shadow) * dim
      return [0.125 + 0.19 * t + 0.2 * edge * dim * (1 - shadow), c * (0.06 + 0.34 * t + 0.16 * edge), accent.h + mix(16, 0, t)]
    }
    // Calmer where the caption is.
    const t = mix(clamp(0.18 + 0.72 * body + 0.1 * wave - 0.42 * shadow), 0.72, 0.45 * smooth(0.76, 0.92, y))
    return [
      mix(0.7, 0.945, t) + 0.035 * edge * (1 - shadow),
      c * mix(0.74, 0.24, t) * (1 - 0.35 * edge),
      accent.h + toYellow * mix(-12, 26, t),
    ]
  }
  // From the top sheet down, until the point is covered: only a pixel on an edge needs two.
  const out: [number, number, number] = [0, 0, 0]
  let left = 1
  let above = 9
  for (let i = count - 1; i >= -1 && left > 0.001; i -= 1) {
    const depth = i < 0 ? 9 : inside(i)
    const cover = left * clamp(depth / (pixel * 2) + 0.5)
    if (cover > 0) colour(i, Math.max(0, depth), Math.max(0, above)).forEach((n, part) => (out[part] += n * cover))
    left -= cover
    above = -depth
  }
  return out
}

/** Sheets of paper in the accent, the caption centred under the window. */
export const paper: Look = {
  ...LIGHT,
  about: 'curved sheets of paper in your colour, one over the other, a quiet caption under the page',
  css: ({ format }) => lightCss(format),
  ground: field(sheets),
}

/** The same sheets at night: near black, their edges catching the accent. */
export const paperDark: Look = {
  ...DARK,
  about: 'the sheets of `paper` in near black, their edges lit in your colour: for a dark UI',
  css: ({ format }) => `${darkCss(format)}
    .window { box-shadow: 0 0 0 1px rgb(255 255 255 / .16), 0 -1px 0 1px rgb(255 255 255 / .12),
      0 50px 90px -10px rgb(0 0 0 / .8), 0 14px 40px rgb(0 0 0 / .5); }`,
  ground: field(sheets, true),
}
