import type { Look } from '../look.ts'

/** The brand colour edge to edge, a headline, and the window rising from the bottom of the picture. */
export const poster: Look = {
  about: 'your brand colour edge to edge, a huge headline, the window rising from the bottom',
  accent: '#0b7a55',
  grounded: true,
  formats: {
    wide: {
      window: { x: 96, y: 304, width: 1728, height: 776 },
      page: 1400,
      captions: { x: 92, y: 40, width: 1732, height: 220 },
      radius: 22,
    },
    square: {
      window: { x: 72, y: 400, width: 1296, height: 1040 },
      page: 1040,
      captions: { x: 68, y: 60, width: 1300, height: 310 },
      radius: 24,
    },
    tall: {
      window: { x: 64, y: 620, width: 952, height: 1300 },
      page: 430,
      captions: { x: 60, y: 150, width: 956, height: 430 },
      radius: 36,
    },
  },
  fonts: ['Bricolage Grotesque'],
  css: ({ format }) => `
    main { background: var(--accent); --on-mark: var(--accent); }
    .note { align-items: flex-start; }
    .headline { justify-content: flex-start; }
    .captions { --title: oklch(from var(--accent) .97 calc(min(c, .12) * .8) calc(h - 40));
      --detail: oklch(from var(--accent) .87 calc(min(c, .12) * .95) calc(h - 18));
      font: 800 calc(150px * var(--fit))/.96 'Bricolage Grotesque', system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      font-stretch: 78%; font-variation-settings: 'opsz' 96; letter-spacing: -.012em; color: var(--title); }
    [data-pale] .captions { --title: oklch(from var(--accent) .24 calc(min(c, .12) * .6) h);
      --detail: oklch(from var(--accent) .4 calc(min(c, .12) * .8) h); }
    .caption { display: flex; padding: 8px 4px; ${
      format === 'wide'
        ? 'align-items: flex-end; justify-content: space-between; gap: 60px;'
        : 'flex-direction: column; align-items: flex-start; justify-content: center; gap: 20px;'
    } animation: poster-in .6s cubic-bezier(.16, 1, .3, 1) both; }
    .caption b { text-wrap: balance; }
    .caption em { flex: none; max-width: ${format === 'wide' ? '34%' : '100%'}; font-size: ${format === 'wide' ? 0.31 : 0.34}em; font-weight: 600; font-stretch: 88%;
      line-height: 1.1; color: var(--detail); ${format === 'wide' ? 'padding-bottom: .4em; text-align: right;' : ''} }
    @keyframes poster-in { from { clip-path: inset(-10% -5% 100% -5%); transform: translateY(40px); }
      to { clip-path: inset(-10% -5% -10% -5%); transform: none; } }`,
}
