import type { LookFormat } from '../look.ts'

/** What `block` and `glass` share: light lower-case type, a ruler with a mark that crosses it, dot-matrix numbers. */

export const DIAL_TYPE = `Archivo, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif`

/** Between two ruler marks, in stage pixels. Every eighth is a long one. */
const STEP = 12

/**
 * One line of captions with the ruler, for a look with `list: 'stack'`. The ruler is drawn once, in the room the
 * longest caption leaves, so it holds still while captions change and the mark crosses it at one pace.
 */
export const dialCss = (options: {
  size: number
  /** The ruler beside the words, or under them. */
  beside: boolean
  /** Between the words and the ruler. */
  gap: number
  ruler: { color: string; height: number }
  /** `over` and `under`: how far the mark reaches past the ruler. */
  mark: { width: number; over: number; under: number }
}) => {
  const { size, beside, gap, ruler, mark } = options
  const ticks = (every: number) => `repeating-linear-gradient(90deg, ${ruler.color} 0 2px, transparent 2px ${every}px)`
  const cell = beside ? '1 / 2' : '2 / 1'
  return `
    .captions { font: 300 calc(${size}px * var(--fit))/1.1 ${DIAL_TYPE}; letter-spacing: -.01em; color: #f0f0ee; }
    .list { display: grid; gap: ${gap}px; ${
      beside
        ? 'grid-template: minmax(0, 1fr) / minmax(0, auto) minmax(200px, 1fr);'
        : `grid-template: minmax(0, auto) ${ruler.height}px / minmax(0, 1fr); align-content: center;`
    } }
    .caption { display: flex; ${
      beside ? 'align-items: center; gap: 44px;' : 'flex-direction: column; justify-content: center; gap: 12px;'
    } }
    .caption b { flex: none; }
    .caption em { font-size: .6em; color: #a3a39f; }
    .list::before, .list::after { content: ''; grid-area: ${cell}; align-self: center; height: ${ruler.height}px; }
    .list::before { background: ${ticks(STEP * 8)}, ${ticks(STEP)} 0 100% / 100% 45% no-repeat; }
    .list::after { position: relative; left: calc(var(--time) * (100% - ${mark.width}px)); width: ${mark.width}px;
      height: ${ruler.height + mark.over + mark.under}px; margin: ${-mark.over}px 0 ${-mark.under}px;
      border-radius: ${mark.width}px; background: var(--accent); }`
}

/** 0 to 9 in 5 × 7 dots, a row after a row. */
const DIGITS = [
  '01110 10001 10001 10001 10001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00110 01000 10000 11111',
  '11110 00001 00001 01110 00001 00001 11110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 11110 00001 00001 10001 01110',
  '01110 10000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 00100 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00001 01110',
]

/** Sets `--tens` and `--units` on each caption: the two digits of its number as pictures. */
export const digitsCss = DIGITS.map((rows, digit) => {
  const dots = rows
    .split(' ')
    .flatMap((row, y) =>
      [...row].map(
        (on, x) => `<circle cx='${x * 10 + 5}' cy='${y * 10 + 5}' r='4.2' opacity='${on === '1' ? 1 : 0.13}'/>`
      )
    )
    .join('')
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 50 70' fill='#fff'>${dots}</svg>`
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  return `.caption[data-n^='${digit}'] { --tens: ${url}; } .caption[data-n$='${digit}'] { --units: ${url}; }`
}).join('\n')

/** A number `width` pixels wide in the middle of its box, as a background. */
export const digitsBackground = (width: number) => {
  // Two digits of five dots and a gap of one.
  const digit = (width * 5) / 11
  const from = (width - digit) / 2
  return `var(--tens) calc(50% - ${from}px) 50% / ${digit}px no-repeat, var(--units) calc(50% + ${from}px) 50% / ${digit}px no-repeat`
}

/** A box `by` pixels larger on every side. */
export const grown = ({ x, y, width, height }: LookFormat['window'], by: number) => ({
  x: x - by,
  y: y - by,
  width: width + by * 2,
  height: height + by * 2,
})
