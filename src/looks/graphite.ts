import type { Look } from '../look.ts'
import { DARK, darkCss, field, type Shader } from './scene.ts'

/** How wide the metal round the page is, in stage pixels. */
const EDGE = 10

/** One soft lamp from above on a neutral ground. */
const studio: Shader = (x, y, { ratio, smooth }) => {
  const dx = x - ratio / 2
  const lamp = 1 / (1 + (Math.hypot(dx * 0.62, (y + 0.12) * 1.05) / 0.55) ** 2.4)
  const floor = smooth(0.8, 1.05, y) * Math.exp(-dx * dx * 1.6) * 0.05
  return [0.155 + 0.215 * lamp + floor, 0.006, 265]
}

/** Grey from edge to edge, the page a screen in a metal edge: the accent is only in the caption. */
export const graphite: Look = {
  ...DARK,
  about: 'dark grey under a soft lamp, the page a screen with a metal edge: for a dark UI, in any colour',
  formats: {
    wide: { ...DARK.formats.wide, outset: EDGE },
    square: { ...DARK.formats.square, outset: EDGE },
    tall: { ...DARK.formats.tall, outset: EDGE },
  },
  css: ({ format }) => `${darkCss(format)}
    .window::before { content: ''; position: absolute; inset: -${EDGE}px; border-radius: calc(var(--r) + ${EDGE}px);
      background: linear-gradient(180deg, #3b3e42, #24262a 18%, #17191b 60%, #1d1f22);
      box-shadow: inset 0 1px 0 rgb(255 255 255 / .34), inset 0 0 0 1px rgb(255 255 255 / .07), inset 0 -1px 0 rgb(0 0 0 / .6),
        0 60px 90px -20px rgb(0 0 0 / .75), 0 16px 32px rgb(0 0 0 / .45); }
    .window::after { content: ''; position: absolute; inset: -2px; border-radius: calc(var(--r) + 2px); background: #050506; }`,
  ground: field(studio),
}
