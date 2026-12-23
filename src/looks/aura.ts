import { grain, type Look } from '../look.ts'

const TYPE = { wide: 42, square: 54, tall: 62 }

/** Soft light in the accent's neighbouring hues, a glass rim, the caption centred under the window. */
export const aura: Look = {
  about: 'soft coloured light, a glass rim, a quiet caption under the window',
  accent: '#0b7a55',
  formats: {
    wide: {
      window: { x: 210, y: 70, width: 1500, height: 846 },
      page: 1400,
      captions: { x: 210, y: 944, width: 1500, height: 100 },
      radius: 20,
    },
    square: {
      window: { x: 90, y: 130, width: 1260, height: 1000 },
      page: 1040,
      captions: { x: 90, y: 1164, width: 1260, height: 170 },
      radius: 22,
    },
    tall: {
      window: { x: 90, y: 300, width: 900, height: 1150 },
      page: 430,
      captions: { x: 90, y: 1490, width: 900, height: 250 },
      radius: 34,
    },
  },
  fonts: ['Geist'],
  css: ({ format, stage }) => `
    main { --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff; --mark-text: oklch(from var(--accent) min(l, .45) c h);
      background: oklch(from var(--accent) .82 calc(min(c, .13) * .45) h); }
    .light { position: absolute; border-radius: 50%; filter: blur(${Math.max(stage.width, stage.height) * 0.095}px); }
    .light:nth-child(1) { width: 70%; height: 90%; left: -18%; top: -38%;
      background: oklch(from var(--accent) .95 calc(min(c, .13) * .37) calc(h - 37)); }
    .light:nth-child(2) { width: 62%; height: 80%; right: -16%; top: -22%;
      /* Lighter where the hue lands on yellow (a red or orange accent): a dark yellow reads as mud. */
      background: oklch(from var(--accent) calc(.73 + .13 * max(0, cos((h - 42) * 1deg))) calc(min(c, .13) * .78) calc(h + 48)); }
    .light:nth-child(3) { width: 70%; height: 70%; left: -12%; bottom: -34%;
      background: oklch(from var(--accent) .84 calc(min(c, .13) * .66) h); }
    .light:nth-child(4) { width: 58%; height: 66%; right: -10%; bottom: -28%;
      background: oklch(from var(--accent) .92 calc(min(c, .13) * .55) calc(h - 76)); }
    .code, .label[data-pill=before], .label[data-verdict=bad] .icon { background: rgb(255 255 255 / .42); }
    .window::before { content: ''; position: absolute; inset: -12px; border-radius: calc(var(--r) + 12px);
      background: rgb(255 255 255 / .34); box-shadow: inset 0 0 0 1px rgb(255 255 255 / .5),
        0 50px 110px -10px oklch(from var(--accent) .28 calc(min(c, .13) * .5) h / .42),
        0 14px 34px oklch(from var(--accent) .28 calc(min(c, .13) * .5) h / .16); }
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.25 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.02em; color: oklch(from var(--accent) .24 calc(min(c, .13) * .35) h); }
    .caption { display: flex; justify-content: center; text-align: center; padding-top: ${format === 'wide' ? 2 : 14}px;
      ${format === 'tall' ? 'flex-direction: column; justify-content: flex-start; gap: 6px;' : 'align-items: flex-start; gap: .5em;'}
      animation: aura-in .6s cubic-bezier(.16, 1, .3, 1) both; }
    .caption em { font-weight: 450; opacity: .74; }
    @keyframes aura-in { from { opacity: 0; transform: translateY(16px); } }`,
  ground: () =>
    `${'<div class="light"></div>'.repeat(4)}${grain(0.1)}`,
}
