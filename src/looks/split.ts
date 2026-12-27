import type { Look, LookContext } from '../look.ts'

const TYPE = { wide: 104, square: 128, tall: 136 }
/** How far the words come in from: room at their left, so nothing cuts them off on the way. */
const SLIDE = 32

const FORMATS: Look['formats'] = {
  wide: {
    window: { x: 660, y: 110, width: 1180, height: 860 },
    page: 1240,
    captions: { x: 84 - SLIDE, y: 110, width: 510 + SLIDE, height: 860 },
    radius: 16,
  },
  square: {
    window: { x: 90, y: 520, width: 1260, height: 830 },
    page: 1040,
    captions: { x: 90 - SLIDE, y: 90, width: 1260 + SLIDE, height: 370 },
    radius: 20,
  },
  tall: {
    window: { x: 80, y: 660, width: 920, height: 1160 },
    page: 430,
    captions: { x: 80 - SLIDE, y: 130, width: 920 + SLIDE, height: 470 },
    radius: 32,
  },
}

/**
 * Where the colours meet. The line runs behind one window, so the page ties the halves together. Two windows stand on
 * the pale half beside the words; with no words, each has a half of its own.
 */
function line({ format, windows, words }: LookContext) {
  const { captions } = FORMATS[format]
  const [a, b] = windows
  const wide = format === 'wide'
  if (!b) return { across: wide, at: wide ? a.x + a.width * 0.3 : a.y + a.height * 0.45, halves: false }
  if (words) return { across: wide, at: (wide ? captions.x + captions.width : captions.y + captions.height) + 28, halves: false }
  const across = b.x > a.x
  return { across, at: across ? (a.x + a.width + b.x) / 2 : b.y - 28, halves: true }
}

/** Two halves: the words on your colour, the page over the line where it meets the pale half. */
export const split: Look = {
  about: 'two halves: large words on your colour, and the page across the line between them',
  accent: '#e8481c',
  formats: FORMATS,
  fonts: ['Archivo'],
  css: context => {
    const { across, at, halves } = line(context)
    const { format } = context
    const wide = format === 'wide'
    return `
    main { --over: #fff; --ink: oklch(from var(--accent) .22 calc(min(c, .15) * .5) h);
      --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff; --mark-text: var(--mark);
      background: linear-gradient(${across ? 90 : 180}deg, var(--accent) ${at}px, oklch(from var(--accent) .945 calc(min(c, .15) * .16) h) 0); }
    [data-pale] main { --over: var(--ink); }
    .window { box-shadow: 0 0 0 1px rgb(from var(--ink) r g b / .08), 0 2px 5px rgb(from var(--ink) r g b / .1),
      0 40px 80px -24px rgb(from var(--ink) r g b / .34); }
    .note, .headline { --words: var(--ink); color: var(--words); }
    ${
      halves
        ? `.note:not(.note + .note) { --words: var(--over); --mark-text: var(--over); }
    .headline > span { padding: .3em .8em; border-radius: 99px; background: #fff; }`
        : ''
    }
    .captions { font: 560 calc(${TYPE[format]}px * var(--fit))/.98 Archivo, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.045em; color: var(--over); }
    .caption { padding-left: ${SLIDE}px; display: flex; flex-direction: column; justify-content: ${wide ? 'space-between' : 'flex-end'}; gap: .3em;
      animation: in .7s cubic-bezier(.16, 1, .3, 1) both; }
    .caption em { font-size: .37em; font-weight: 500; line-height: 1.2; letter-spacing: -.02em; }
    @keyframes in { from { opacity: 0; transform: translateX(-${SLIDE}px); } }`
  },
}
