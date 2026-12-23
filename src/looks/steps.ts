import type { Look } from '../look.ts'

const TYPE = { wide: 46, square: 44, tall: 52 }

/** Every caption as a list beside the window; a bar fills over each one's real time. */
export const steps: Look = {
  about: 'all the captions as a list of steps, the current one marked, bars that fill in real time',
  accent: '#141a24',
  list: true,
  formats: {
    wide: {
      window: { x: 620, y: 72, width: 1228, height: 936 },
      page: 1120,
      captions: { x: 80, y: 72, width: 500, height: 936 },
      radius: 18,
    },
    square: {
      window: { x: 72, y: 72, width: 1296, height: 900 },
      page: 1080,
      captions: { x: 80, y: 1024, width: 1280, height: 368 },
      radius: 20,
    },
    tall: {
      window: { x: 64, y: 150, width: 952, height: 1080 },
      page: 430,
      captions: { x: 72, y: 1320, width: 936, height: 480 },
      radius: 32,
    },
  },
  fonts: ['Instrument Sans'],
  css: ({ format }) => `
    main { --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff; --mark-text: oklch(from var(--accent) min(l, .45) c h);
      --ink: oklch(from var(--accent) .22 calc(min(c, .1) * .3) h);
      background: oklch(from var(--accent) .925 calc(min(c, .04) * .3) h); }
    .window { box-shadow: 0 0 0 1px rgb(20 26 36 / .08), 0 30px 60px -12px rgb(20 26 36 / .2), 0 6px 16px rgb(20 26 36 / .07); }
    .note { align-items: flex-start; }
    .headline { justify-content: flex-start; padding-left: var(--inset); }
    .code { background: rgb(255 255 255 / .55); }
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.15 'Instrument Sans', system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.025em; color: var(--ink); }
    .list { justify-content: center; gap: ${format === 'wide' ? 46 : 30}px; }
    .caption { position: relative; flex: none; padding-left: 34px; opacity: calc(.46 + .54 * var(--on)); }
    .caption b { display: block; }
    .caption em { display: block; margin-top: 8px; font-size: .62em; font-weight: 500; letter-spacing: -.005em; opacity: .78; }
    .caption u { display: block; position: absolute; left: 0; top: 4px; bottom: 4px; width: 6px; border-radius: 6px;
      background: oklch(from var(--accent) l c h / .14); overflow: hidden; }
    .caption u i { position: absolute; inset: 0; border-radius: 6px; background: var(--accent); transform-origin: top;
      transform: scaleY(var(--done)); }
    [data-pale] .caption u i { background: var(--ink); }`,
}
