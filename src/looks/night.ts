import { grain, type Look } from '../look.ts'

const TYPE = { wide: 68, square: 78, tall: 78 }
const GAP = { wide: 48, square: 90, tall: 110 }

/** A dark room, light spilling from under the window onto a large caption that comes into focus. */
export const night: Look = {
  about: 'a dark room, light from under the window, large captions that come into focus',
  accent: '#2ee6a2',
  cursor: { color: '#f4f4f5' },
  keys: {
    text: '#f4f4f5',
    face: '#26282b',
    facePressed: '#1b1d1f',
    side: '#101112',
    outline: 'rgb(255 255 255 / .16)',
    shadow: 'rgb(0 0 0 / .6)',
  },
  formats: {
    wide: {
      window: { x: 260, y: 56, width: 1400, height: 816 },
      page: 1400,
      captions: { x: 160, y: 892, width: 1600, height: 160 },
      radius: 18,
    },
    square: {
      window: { x: 100, y: 90, width: 1240, height: 980 },
      page: 1040,
      captions: { x: 100, y: 1110, width: 1240, height: 260 },
      radius: 20,
    },
    tall: {
      window: { x: 90, y: 220, width: 900, height: 1200 },
      page: 430,
      captions: { x: 70, y: 1470, width: 940, height: 300 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
  css: ({ format, stage, window }) => `
    main { background: #050607; --mark: oklch(from var(--accent) max(l, .8) c h); --on-mark: #06120d; --mark-text: var(--mark); }
    .note, .headline { z-index: 1; }
    .glow { position: absolute; left: 50%; transform: translateX(-50%); border-radius: 50%; }
    .glow:nth-child(1) { width: ${window.width * 1.3}px; height: ${stage.height * 0.64}px;
      top: ${window.y + window.height - stage.height * 0.37}px; filter: blur(50px);
      background: radial-gradient(closest-side, oklch(from var(--accent) .72 calc(min(c, .17)) h / .72),
        oklch(from var(--accent) .5 calc(min(c, .17) * .6) h / .42) 45%, transparent); }
    .glow:nth-child(2) { width: ${window.width * 0.9}px; height: 120px; top: ${window.y + window.height - 70}px; filter: blur(16px);
      background: radial-gradient(closest-side, oklch(from var(--accent) .97 calc(min(c, .17) * .3) h),
        oklch(from var(--accent) .82 calc(min(c, .17)) h / 0)); }
    .window { background: #050607; box-shadow: 0 0 0 1px rgb(255 255 255 / .12), 0 -1px 0 1px rgb(255 255 255 / .08); }
    .captions { font: 550 calc(${TYPE[format]}px * var(--fit))/1.1 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.04em; color: #f6faf8; }
    .caption { display: flex; justify-content: center; text-align: center;
      padding-top: ${GAP[format] - (format === 'wide' ? 20 : 40)}px;
      ${format === 'wide' ? 'align-items: flex-start; gap: .35em;' : 'flex-direction: column; justify-content: flex-start; gap: 12px;'}
      animation: night-in .6s cubic-bezier(.16, 1, .3, 1) both; }
    .caption em { color: oklch(from var(--accent) .86 calc(min(c, .17) * .7) h); opacity: .8;
      ${format === 'wide' ? '' : 'font-size: .62em; letter-spacing: -.02em;'} }
    @keyframes night-in { from { opacity: 0; filter: blur(14px); transform: scale(.97); } }`,
  ground: () => `<div class="glow"></div><div class="glow"></div>${grain(0.035, 'screen')}`,
}
