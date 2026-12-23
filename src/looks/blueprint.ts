import type { Look } from '../look.ts'

const TYPE = { wide: 44, square: 50, tall: 54 }
const GRID = 24

/** Drafting paper: guides and corner marks round a square-cornered window, its real size, values in mono. */
export const blueprint: Look = {
  about: 'drafting paper, corner marks and the page size, values in mono',
  accent: '#0b7a55',
  formats: {
    wide: {
      window: { x: 120, y: 110, width: 1680, height: 800 },
      page: 1400,
      captions: { x: 120, y: 944, width: 1680, height: 100 },
      radius: 0,
    },
    square: {
      window: { x: 90, y: 120, width: 1260, height: 1040 },
      page: 1040,
      captions: { x: 90, y: 1204, width: 1260, height: 170 },
      radius: 0,
    },
    tall: {
      window: { x: 80, y: 260, width: 920, height: 1240 },
      page: 430,
      captions: { x: 80, y: 1556, width: 920, height: 230 },
      radius: 0,
    },
  },
  fonts: ['Geist', 'Geist Mono'],
  css: ({ format, window }) => `
    main { --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff; --mark-text: oklch(from var(--accent) min(l, .45) c h);
      --ink: #17201c; --paper: #eef0ee; background: var(--paper) radial-gradient(circle at 1px 1px, rgb(23 32 28 / .19) 1px, transparent 1.2px)
      ${window.x % GRID}px ${window.y % GRID}px / ${GRID}px ${GRID}px; }
    .note { align-items: flex-start; }
    .label, .label .icon, .code { border-radius: 0 !important; }
    .label[data-verdict], .code { background: var(--paper); }
    .code { box-shadow: inset 0 0 0 1px rgb(23 32 28 / .2); }
    .headline { justify-content: flex-start; padding-left: var(--inset); }
    .headline span { background: var(--paper); padding-right: .3em; }
    .guide { position: absolute; background: var(--ink); opacity: .2; }
    .corner { position: absolute; width: 25px; height: 25px; border: 0 solid var(--ink); }
    .window { box-shadow: 0 0 0 1px rgb(23 32 28 / .33); }
    .size { position: absolute; left: 50%; top: calc(var(--y) - ${format === 'tall' ? 60 : 52}px); transform: translate(-50%, -50%); white-space: nowrap; padding: 6px 10px;
      background: var(--paper); color: #4c5752; font: 500 ${format === 'wide' ? 20 : 25}px/1 'Geist Mono', monospace; }
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.15 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.025em; color: var(--ink); }
    .caption { display: flex; padding-top: ${format === 'wide' ? 12 : 16}px; ${
      format === 'tall'
        ? 'flex-direction: column; align-items: flex-start; gap: 14px;'
        : 'align-items: baseline; justify-content: space-between; gap: 40px;'
    } }
    .caption b, .caption em { background: var(--paper); }
    .caption b { animation: blueprint-in .15s linear both; }
    .caption em { font: 500 .64em/1.2 'Geist Mono', 'PingFang SC', 'Noto Sans CJK SC', monospace; letter-spacing: -.01em;
      color: oklch(from var(--accent) min(l, .52) c h); animation: blueprint-type .5s steps(16) .15s both; }
    @keyframes blueprint-in { from { opacity: 0; } }
    @keyframes blueprint-type { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }`,
  ground: ({ windows, page }) => {
    // Windows in a row share their horizontal guides, stacked ones their vertical guides.
    const ys = new Set(windows.flatMap(({ y, height }) => [y - 1, y + height]))
    const xs = new Set(windows.flatMap(({ x, width }) => [x - 1, x + width]))
    const foot = Math.max(...ys)
    const guides = [
      ...[...xs].map(x => `left:${x}px;top:0;width:1px;height:${foot}px`),
      ...[...ys].map(y => `left:0;top:${y}px;width:100%;height:1px`),
    ]
      .map(style => `<i class="guide" style="${style}"></i>`)
      .join('')
    const corners = windows
      .flatMap(({ x, y, width, height }) =>
        [x - 1, x + width].flatMap((left, right) =>
          [y - 1, y + height].map((top, low) => {
            const sides = `border-${right ? 'left' : 'right'}-width:1px;border-${low ? 'top' : 'bottom'}-width:1px`
            return `<i class="corner" style="left:${right ? left : left - 24}px;top:${low ? top : top - 24}px;${sides}"></i>`
          })
        )
      )
      .join('')
    const sizes = windows
      // A narrow window's label needs the whole line.
      .filter(({ width }) => width > 560)
      .map(
        // Over a window; in a comparison at the far end of its label.
        ({ x, y, width, height }) =>
          `<div class="size" style="${
            windows.length > 1
              ? `left:${x + width}px;top:${y + height + 44}px;transform:translate(-100%, -50%);padding-right:0`
              : `left:${x + width / 2}px`
          }">${page.width} × ${page.height}</div>`
      )
      .join('')
    return `${guides}${corners}${sizes}`
  },
}
