import type { Look } from '../look.ts'
import { DARK, darkCss, field, type Shader } from './scene.ts'

/** A lamp tube behind each window's top edge, brightest in the middle: a point gets the light of every part of it. */
const lamp: Shader = (x, y, { accent, windows, mix, smooth }) => {
  let light = 0
  for (const window of windows) {
    const dx = x - window.x - window.width / 2
    const dy = y - window.y
    // Behind the page, clear of its round corners: nobody sees it.
    if (Math.abs(dx) < window.width / 2 - 0.04 && dy > 0.04 && dy < window.height - 0.04) return [0.13, 0, 0]
    // Further off, fewer parts of the tube give the same light.
    const step = Math.abs(dy) > 0.4 ? 6 : Math.abs(dy) > 0.15 ? 3 : 1
    for (let i = -24; i <= 24; i += step) {
      const at = i / 48
      const away = Math.hypot(dx - at * window.width, 0.006 - dy) + 0.012
      light += (step * Math.exp(-7 * at * at - 2.2 * away) * (0.0005 / (away * away) + 0.0075 / away)) / 5.6
    }
  }
  const t = 1 - Math.exp(-light)
  const chroma = Math.min(accent.c, 0.17) * 1.05 * t ** 0.62 * (1 - 0.78 * smooth(0.55, 1, t))
  return [0.13 + 0.8 * t ** 0.95, chroma, accent.h + mix(16, -8, t)]
}

/** A dark room, the accent as light from behind the page's top edge. */
export const backlight: Look = {
  ...DARK,
  about: 'a dark room, light in your colour from behind the top of the page: for a dark UI, best in 9:16',
  formats: {
    ...DARK.formats,
    // Room for the light over the window.
    wide: {
      window: { x: 290, y: 146, width: 1340, height: 780 },
      page: 1400,
      captions: { x: 160, y: 942, width: 1600, height: 110 },
      radius: 18,
    },
  },
  css: ({ format }) => `${darkCss(format)}
    .window::before { content: ''; position: absolute; inset: -1.5px; border-radius: calc(var(--r) + 1.5px);
      background: radial-gradient(60% 90% at 50% 0%, oklch(from var(--accent) .97 calc(min(c, .15) * .35) h),
        oklch(from var(--accent) .72 min(c, .15) h / .75) 45%, rgb(255 255 255 / .1)); }
    .window::after { content: ''; position: absolute; inset: 0; border-radius: var(--r); background: #0a0b0c; }
    .caption em { color: #9ba0a6; }
    /* A comparison's headline is in the light. */
    .headline { text-shadow: 0 0 .5em rgb(0 0 0 / .7), 0 0 1.4em rgb(0 0 0 / .6); }`,
  ground: field(lamp),
}
