import type { Look } from '../look.ts'

const TYPE = { wide: 104, square: 104, tall: 108 }

/** The words first: large and centred on white, the page under them. */
export const keynote: Look = {
  about: 'a white stage, the words large and centred above the page',
  accent: '#2563eb',
  formats: {
    wide: {
      window: { x: 310, y: 300, width: 1300, height: 730 },
      page: 1400,
      captions: { x: 160, y: 44, width: 1600, height: 226 },
      radius: 18,
    },
    square: {
      window: { x: 110, y: 380, width: 1220, height: 960 },
      page: 1040,
      captions: { x: 90, y: 80, width: 1260, height: 250 },
      radius: 22,
    },
    tall: {
      window: { x: 90, y: 520, width: 900, height: 1260 },
      page: 430,
      captions: { x: 70, y: 130, width: 940, height: 340 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
  css: ({ format }) => `
    main { --deep: oklch(from var(--accent) min(l, .52) c h); --mark: var(--deep); --on-mark: #fff; --mark-text: var(--deep);
      background: linear-gradient(#fff, #f3f3f5); }
    .window { box-shadow: 0 0 0 1px rgb(20 20 30 / .07), 0 2px 6px rgb(20 20 30 / .06), 0 50px 100px -30px rgb(20 20 30 / .28); }
    .captions { font: 650 calc(${TYPE[format]}px * var(--fit))/1.02 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.045em; color: #141416; }
    .caption { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .2em; text-align: center;
      text-wrap: balance; animation: in .7s cubic-bezier(.16, 1, .3, 1) both; }
    .caption em { font-size: .42em; font-weight: 500; line-height: 1.2; letter-spacing: -.02em; color: var(--deep); }
    @keyframes in { from { opacity: 0; transform: translateY(24px); } }`,
}
