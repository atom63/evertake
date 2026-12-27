import type { Look } from '../look.ts'

const TYPE = { wide: 48, square: 42, tall: 50 }
/** Where the messages that leave at the top fade. */
const FADE = 24

/** The captions as a conversation: each arrives as a message and pushes the ones before it up. */
export const chat: Look = {
  about: 'the captions as messages that arrive beside the page, one after the other',
  accent: '#12924f',
  list: true,
  formats: {
    wide: {
      window: { x: 72, y: 72, width: 1224, height: 936 },
      page: 1200,
      captions: { x: 1340, y: 48, width: 510, height: 960 },
      radius: 18,
    },
    square: {
      window: { x: 72, y: 72, width: 1296, height: 880 },
      page: 1080,
      captions: { x: 72, y: 966, width: 1296, height: 424 },
      radius: 20,
    },
    tall: {
      window: { x: 64, y: 110, width: 952, height: 1120 },
      page: 430,
      captions: { x: 64, y: 1246, width: 952, height: 584 },
      radius: 32,
    },
  },
  fonts: ['Instrument Sans'],
  css: ({ format }) => `
    main { --ink: oklch(from var(--accent) .3 calc(min(c, .15) * .35) h); --mark: oklch(from var(--accent) min(l, .55) c h);
      --on-mark: #fff; --mark-text: var(--mark); background: oklch(from var(--accent) .95 calc(min(c, .15) * .13) h); }
    .window { box-shadow: 0 0 0 1px rgb(from var(--ink) r g b / .08), 0 2px 5px rgb(from var(--ink) r g b / .1),
      0 40px 80px -24px rgb(from var(--ink) r g b / .34); }
    .captions { font: 600 calc(${TYPE[format]}px * var(--fit))/1.18 'Instrument Sans', system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
      letter-spacing: -.02em; color: var(--ink);
      display: flex; flex-direction: column; justify-content: flex-end; mask-image: linear-gradient(transparent, #000 ${FADE}px); }
    /* As tall as its messages: more than the box holds run out at the top, so the newest is always in view. */
    .list { position: static; flex: none; min-height: 100%; padding-top: ${FADE}px; justify-content: ${format === 'wide' ? 'flex-end' : 'flex-start'}; align-items: flex-start; }
    /* A message takes no room until it is there. A browser without calc-size() keeps the room free instead. */
    .caption { --lit: var(--on, 1); --here: max(var(--lit), min(1, (var(--done, 1) - .5) * 1000)); flex: none; max-width: 100%; overflow: clip;
      min-height: 0; height: calc-size(auto, size * var(--here)); margin-top: calc(${format === 'wide' ? 18 : 14}px * var(--here));
      padding: calc(.5em * var(--here)) .8em calc(.56em * var(--here)); border-radius: .85em .85em .85em .2em; transform-origin: 0 100%;
      opacity: var(--here); transform: scale(calc(.86 + .14 * var(--here)));
      background: color-mix(in oklab, var(--mark) calc(var(--lit) * 100%), #fff);
      color: color-mix(in oklab, #fff calc(var(--lit) * 100%), var(--ink));
      box-shadow: 0 1px 2px rgb(from var(--ink) r g b / .1), 0 10px 24px -10px rgb(from var(--ink) r g b / .22); }
    .caption b { display: ${format === 'square' ? 'inline' : 'block'}; }
    .caption em { font-size: .74em; font-weight: 500; letter-spacing: -.005em; opacity: .9;
      ${format === 'square' ? 'margin-left: .5em;' : 'display: block; margin-top: .12em;'} }`,
}
