import type { Look } from '../look.ts'
import { field, LIGHT, lightCss, type Shader } from './scene.ts'

/** Down the sky: where, how light, how much of the accent's chroma, and how far its hue leans to yellow. */
const sky: Shader = (x, y, { accent, ratio, mix, clamp }) => {
  const stops = [
    [0, 0.33, 0.62, -14],
    [0.34, 0.5, 0.92, -6],
    [0.62, 0.7, 0.95, 6],
    [0.84, 0.875, 0.62, 20],
    [1, 0.965, 0.26, 34],
  ]
  const u = x / ratio
  const t = clamp(y * 1.02 + 0.4 * (u - 0.5) ** 2 - 0.03 + 0.05 * Math.sin(u * 3 + 0.6))
  const i = Math.max(0, stops.findLastIndex(([at], n) => n < stops.length - 1 && t >= at))
  const [from, to] = [stops[i], stops[i + 1]]
  const linear = clamp((t - from[0]) / (to[0] - from[0]))
  const k = (linear * linear * (3 - 2 * linear) + linear) / 2
  const toYellow = (95 - accent.h + 360) % 360 < 180 ? 1 : -1
  return [
    mix(from[1], to[1], k),
    Math.min(accent.c, 0.15) * mix(from[2], to[2], k),
    accent.h + toYellow * mix(from[3], to[3], k),
  ]
}

/** The accent as an evening sky, deep overhead and bright at the horizon, where the caption is. */
export const dusk: Look = {
  ...LIGHT,
  about: 'an evening sky in your colour, deep at the top and bright at the horizon, the caption on the bright part',
  formats: {
    ...LIGHT.formats,
    wide: {
      window: { x: 180, y: 64, width: 1560, height: 880 },
      page: 1400,
      captions: { x: 180, y: 962, width: 1560, height: 96 },
      radius: 20,
    },
  },
  // A comparison's headline is over the windows, on the dark part, and its labels are anywhere between.
  css: ({ format }) => `${lightCss(format)}
    .headline { --mark-text: #fff; color: #fff; }
    .label[data-verdict] { padding: 0 .75em; border-radius: 99px; background: rgb(255 255 255 / .42); }`,
  ground: field(sky),
}
