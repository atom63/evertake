import { place } from '../draw.ts'
import type { Look } from '../look.ts'
import { dialCss, digitsBackground, digitsCss, grown } from './dial.ts'

const TYPE = { wide: 52, square: 62, tall: 58 }
/** The number's own block, left of the words. */
const NUMBER = { wide: 214, square: 240, tall: 296 }
/** The graphite round the window, and the room between two blocks. */
const FRAME = 24
const GUTTER = 16

const FORMATS: Look['formats'] = {
  wide: {
    window: { x: 64, y: 64, width: 1792, height: 800 },
    page: 1500,
    captions: { x: 40, y: 904, width: 1840, height: 136 },
    radius: 18,
    outset: FRAME,
  },
  square: {
    window: { x: 56, y: 56, width: 1328, height: 1072 },
    page: 1100,
    captions: { x: 32, y: 1168, width: 1376, height: 240 },
    radius: 18,
    outset: FRAME,
  },
  tall: {
    window: { x: 52, y: 52, width: 976, height: 1504 },
    page: 430,
    captions: { x: 28, y: 1596, width: 1024, height: 296 },
    radius: 26,
    outset: FRAME,
  },
}

/** A small machine: the window in a graphite block, under it a block with the number and one with the words. */
export const block: Look = {
  about: 'a graphite block on light grey, numbered captions, a red mark that crosses a ruler',
  accent: '#d32a25',
  list: 'stack',
  formats: FORMATS,
  fonts: ['Archivo'],
  cursor: accent => ({ color: accent, size: 'large' }),
  css: ({ format }) => {
    const beside = format === 'wide'
    const { x, y, width, height } = FORMATS[format].captions
    const side = beside ? 44 : 40
    const left = NUMBER[format] + GUTTER + side
    return `
    main { background: #dcdcda; --mark: #303031; --on-mark: #f0f0ee; }
    .frame, .cell { position: absolute; background: linear-gradient(165deg, #464647, #303031);
      box-shadow: inset 0 2px 1px rgb(255 255 255 / .19), inset 0 -2px 2px rgb(0 0 0 / .4), 6px 12px 22px rgb(0 0 0 / .24); }
    .frame { border-radius: 40px; }
    .frame::after { content: ''; position: absolute; inset: ${FRAME - 6}px; border-radius: calc(var(--r) + 5px); background: #0a0a0a;
      box-shadow: 0 0 0 2px #1a1a1b, 0 0 0 3px rgb(255 255 255 / .08); }
    .cell { display: none; top: ${y}px; height: ${height}px; border-radius: 34px; }
    .number { left: ${x}px; width: ${NUMBER[format]}px; }
    .words { left: ${x + NUMBER[format] + GUTTER}px; width: ${width - NUMBER[format] - GUTTER}px; }
    main:has(.caption) .cell { display: block; }
    main:has([data-single]) .number { display: none; }
    main:has([data-single]) .words { left: ${x}px; width: ${width}px; }
    .note, .headline { --words: #0b0b0c; }
    ${dialCss({
      size: TYPE[format],
      beside,
      gap: beside ? 44 : 34,
      ruler: { color: '#8b8b88', height: 40 },
      mark: { width: 5, over: 18, under: 8 },
    })}
    .list { inset: 20px 44px 20px ${left}px; }
    [data-single] .list { left: 44px; }
    ${digitsCss}
    .caption::before { content: ''; position: absolute; left: ${-left}px; top: -20px; width: ${NUMBER[format]}px; height: ${height}px;
      background: ${digitsBackground(beside ? 108 : NUMBER[format] * 0.56)}; }
    [data-single] .caption::before { display: none; }`
  },
  ground: ({ windows }) =>
    `${windows.map(box => `<div class="frame" style="${place(grown(box, FRAME))}"></div>`).join('')}<div class="cell number"></div><div class="cell words"></div>`,
}
