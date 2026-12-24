import type { Look } from '../look.ts'
import { dialCss } from './dial.ts'

const TYPE = { wide: 60, square: 60, tall: 56 }

/** A screen: the page to the edges on black and one line under it, for a video that sits in a dark frame already. */
export const glass: Look = {
  about: 'black glass, the page edge to edge, one quiet line under it: for a dark page or a device',
  accent: '#ff3d2f',
  list: 'stack',
  formats: {
    wide: {
      window: { x: 0, y: 0, width: 1920, height: 952 },
      page: 1500,
      captions: { x: 12, y: 972, width: 1896, height: 96 },
      radius: 22,
    },
    square: {
      window: { x: 0, y: 0, width: 1440, height: 1300 },
      page: 1100,
      captions: { x: 12, y: 1322, width: 1416, height: 96 },
      radius: 22,
    },
    tall: {
      window: { x: 0, y: 0, width: 1080, height: 1690 },
      page: 430,
      captions: { x: 16, y: 1722, width: 1048, height: 170 },
      radius: 30,
    },
  },
  fonts: ['Archivo'],
  cursor: accent => ({ color: accent, size: 'large' }),
  css: ({ format }) => `
    main { background: #0a0a0a; }
    ${dialCss({
      size: TYPE[format],
      beside: format !== 'tall',
      gap: format === 'tall' ? 30 : 48,
      ruler: { color: '#5d5d5a', height: 34 },
      mark: { width: 6, over: 14, under: 6 },
    })}
    ${format === 'tall' ? '.list { bottom: 6px; align-content: space-between; }' : ''}`,
}
