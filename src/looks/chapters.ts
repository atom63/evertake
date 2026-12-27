import type { Format, Look } from '../look.ts'

const TYPE = { wide: 34, square: 40, tall: 62 }
/** The bar, and from its top to the words. */
const BAR = { wide: 8, square: 8, tall: 10 }
const WORDS = { wide: 28, square: 34, tall: 46 }
const GAP = 14
/** How many chapters have room for their words side by side. With more, only the current one's show. */
const COLUMNS = { wide: 3, square: 3, tall: 0 }
/** The most captions that get a piece of the bar each. */
const MOST = 99

/** CSS has no count of an element's siblings in every Chromium evertake runs on, so a rule for each. */
const counted = Array.from(
  { length: MOST },
  (_, i) => `.list:has(> :nth-child(${i + 1}):last-child) { --n: ${i + 1}; } .caption:nth-child(${i + 1}) { --i: ${i}; }`
).join('\n')

/** Each caption's piece of the bar at its place, the words of the current one under the whole bar. */
const single = (format: Format) => `
  .caption { position: absolute; inset: 0; padding-top: ${WORDS[format]}px; opacity: 1; }
  .caption u { left: calc(var(--i) * (100% + ${GAP}px) / var(--n)); right: auto; width: calc((100% + ${GAP}px) / var(--n) - ${GAP}px); }
  .caption b, .caption em { opacity: var(--on); }`

/** A film with chapters: the captions name the pieces of a progress bar. */
export const chapters: Look = {
  about: 'a deep ground in your colour, the captions as chapters on a progress bar',
  accent: '#00a08a',
  list: 'stack',
  formats: {
    wide: {
      window: { x: 190, y: 60, width: 1540, height: 838 },
      page: 1400,
      captions: { x: 190, y: 932, width: 1540, height: 114 },
      radius: 16,
    },
    square: {
      window: { x: 90, y: 90, width: 1260, height: 1010 },
      page: 1040,
      captions: { x: 90, y: 1150, width: 1260, height: 220 },
      radius: 20,
    },
    tall: {
      window: { x: 90, y: 400, width: 900, height: 1400 },
      page: 430,
      captions: { x: 90, y: 100, width: 900, height: 260 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
  css: ({ format }) => `
    main { --mark: oklch(from var(--accent) .84 calc(min(c, .17) * .8) h); --on-mark: #0d0f10; --mark-text: var(--mark);
      background: oklch(from var(--accent) .27 calc(min(c, .15) * .85) h); }
    .window { box-shadow: 0 0 0 1px rgb(255 255 255 / .1), 0 50px 90px -20px rgb(0 0 0 / .5); }
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.15 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.025em; color: #fff; }
    ${counted}
    .list { flex-direction: row; gap: ${GAP}px; }
    .caption { position: relative; flex: 1 1 0; min-width: 0; height: 100%; padding-top: ${WORDS[format]}px; opacity: calc(.55 + .45 * var(--on)); }
    .caption u { display: block; position: absolute; left: 0; right: 0; top: 0; height: ${BAR[format]}px; border-radius: 9px;
      background: rgb(255 255 255 / .2); overflow: hidden; }
    .caption u i { position: absolute; inset: 0; border-radius: 9px; background: var(--mark); transform-origin: left; transform: scaleX(var(--done)); }
    .caption b { display: ${format === 'wide' ? 'inline' : 'block'}; }
    .caption em { font-weight: 450; ${
      format === 'wide' ? 'margin-left: .45em; color: #ffffffd0;' : 'display: block; margin-top: .3em; font-size: .78em; color: var(--mark);'
    } }
    ${COLUMNS[format] ? `@scope (.list:has(> :nth-child(${COLUMNS[format] + 1}))) { ${single(format)} }` : single(format)}`,
}
