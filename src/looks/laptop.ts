import type { Look } from '../look.ts'
import { field } from './scene.ts'

const TYPE = { wide: 50, square: 64, tall: 66 }
/** The black rim round the screen, and the metal under it. */
const RIM = 22
const BASE = 28
const PHONE_RIM = 20

/** A photo studio: one white sweep, with no line where the wall meets the floor. */
const studio = field((x, y, { ratio, mix, smooth }) => {
  const dx = (x - ratio / 2) / ratio
  const fall = Math.exp(-((dx / 0.55) ** 2) - ((y - 0.42) / 0.75) ** 2)
  return [mix(0.905, 0.985, fall) - 0.02 * smooth(0.8, 1, y), 0.003, 265]
})

const PHONE = `
    .window::before { content: ''; position: absolute; inset: -${PHONE_RIM}px; border-radius: calc(var(--r) + ${PHONE_RIM}px); background: #0b0b0d;
      box-shadow: inset 0 0 0 3px #5b5d63, inset 0 0 0 5px #232428, 0 60px 90px -20px rgb(28 30 36 / .55),
        0 12px 30px rgb(28 30 36 / .22); }`

/** `reach`: how far the base stands out at the sides. */
const laptopCss = (reach: string) => `
    .window::before { content: ''; position: absolute; inset: -${RIM}px -${RIM}px -${RIM + 6}px; border-radius: 30px 30px 6px 6px; background: #0c0c0e;
      box-shadow: inset 0 0 0 2px #6d7076, inset 0 0 0 3px #26272b; }
    .window::after { content: ''; position: absolute; left: -${reach}; right: -${reach}; top: calc(100% + ${RIM + 4}px); height: ${BASE}px;
      border-radius: 3px 3px 26px 26px / 3px 3px 20px 20px;
      background: radial-gradient(closest-side, #8d9198 88%, #b3b7be) center top / 15.5% 18px no-repeat,
        linear-gradient(180deg, #f1f2f4 0 2px, #c9ccd1 5px, #a6aab1 70%, #74787f);
      box-shadow: 0 34px 40px -14px rgb(28 30 36 / .55), 0 6px 10px rgb(28 30 36 / .28); }`

/** A product photo: the page on the device people would see it on. */
export const laptop: Look = {
  about: 'a white photo studio, the page on a laptop, or on a phone in 9:16',
  accent: '#2563eb',
  formats: {
    wide: {
      window: { x: 344, y: 60, width: 1232, height: 776 },
      page: 1330,
      captions: { x: 210, y: 936, width: 1500, height: 104 },
      radius: 10,
      outset: RIM + 4 + BASE,
    },
    square: {
      window: { x: 150, y: 150, width: 1140, height: 760 },
      page: 1040,
      captions: { x: 90, y: 1080, width: 1260, height: 230 },
      radius: 10,
      outset: RIM + 4 + BASE,
    },
    tall: {
      window: { x: 210, y: 130, width: 660, height: 1400 },
      page: 400,
      captions: { x: 80, y: 1610, width: 920, height: 230 },
      radius: 62,
      outset: PHONE_RIM,
    },
  },
  fonts: ['Geist'],
  ground: studio,
  css: ({ format, windows: [{ width, height }, other] }) => `
    main { --ink: oklch(from var(--accent) .24 calc(min(c, .15) * .45) h); --mark: oklch(from var(--accent) min(l, .52) c h); --on-mark: #fff;
      --mark-text: var(--mark); background: #ececef; }
    ${format === 'tall' || width < height ? PHONE : laptopCss(other ? '48px' : '8.5%')}
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.15 Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.03em; color: var(--ink); }
    .caption { display: flex; align-items: center; justify-content: center; text-align: center; text-wrap: balance;
      ${format === 'wide' ? 'gap: .5em;' : 'flex-direction: column; gap: 8px;'} animation: in .6s cubic-bezier(.16, 1, .3, 1) both; }
    .caption em { font-weight: 450; opacity: .76; }
    @keyframes in { from { opacity: 0; transform: translateY(16px); } }`,
}
