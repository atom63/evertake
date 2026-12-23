import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserContext } from 'playwright'
import { MONO, onPage, painted, SANS, type Size } from './draw.ts'
import type { Graph } from './ffmpeg.ts'

/**
 * Caption cards: one short line per beat, so a demo reads with the sound off.
 *
 * - `band` (default): a strip under the video in the stage colour. The UI is never covered; the video grows by
 *   the strip's height.
 * - `overlay`: a lower third drawn over the bottom of the video (the square spec cut uses it).
 */
export type CaptionPlace = 'band' | 'overlay'

export type CaptionTheme = 'light' | 'dark'

/** How captions look in a project or a style. */
export interface CaptionOptions {
  /** Default `band`; the built-in `spec` style uses `overlay`. */
  place?: CaptionPlace
  /** The band's colours. Default: the browser context's colour scheme (dark unless set). */
  theme?: CaptionTheme
}

/** One card on the video clock, in seconds. */
export interface CaptionCue {
  start: number
  end: number
  title: string
  detail?: string
}

export const CAPTION_THEMES = {
  light: { bg: '#f6f6f5', text: '#1c1c1e', muted: '#76767c' },
  dark: { bg: '#0f0f11', text: '#ececee', muted: '#8e8e95' },
} as const

/** The band's height in CSS pixels for a page or stage this tall: 12 % of it, 88 px at least. */
export function bandHeight(pageHeight: number) {
  return Math.round(Math.max(88, pageHeight * 0.12))
}

/** How far up from the bottom an overlay card's words can reach (two lines), in CSS pixels. */
export const OVERLAY_TEXT_HEIGHT = 136

// A rule of thumb, not a standard: about 15 characters a second in English, 6 in Chinese, 1.5 s at least.
const CJK = /[　-鿿가-힯＀-￯]/g

/** Seconds a viewer needs to read a card. */
export function readingSeconds(title: string, detail = '') {
  const text = `${title} ${detail}`.replace(/\s+/g, ' ').trim()
  const cjk = text.match(CJK)?.length ?? 0
  return Math.max(1.5, (text.length - cjk) / 15 + cjk / 6)
}

/** A warning for each card that is on screen for less time than it takes to read. */
export function captionWarnings(cues: CaptionCue[]) {
  return cues.flatMap(cue => {
    const shown = cue.end - cue.start
    const needed = readingSeconds(cue.title, cue.detail)
    return shown + 0.05 < needed
      ? [
          `caption "${cue.title}" shows ${shown.toFixed(1)} s, needs ${needed.toFixed(1)} s to read (hold ${(needed - shown).toFixed(1)} s longer)`,
        ]
      : []
  })
}

const timestamp = (seconds: number) => {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const pad = (n: number, width = 2) => String(n).padStart(width, '0')
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

/** The cards as an SRT subtitle file. */
export function toSrt(cues: CaptionCue[]) {
  return cues
    .map(
      (cue, i) =>
        `${i + 1}\n${timestamp(cue.start)} --> ${timestamp(cue.end)}\n${cue.title}${cue.detail ? `\n${cue.detail}` : ''}\n`
    )
    .join('\n')
}

/** Writes `<video>.srt` next to the video. Don't upload it with a video whose cards are already drawn in. */
export function writeSrt(videoFile: string, cues: CaptionCue[]) {
  if (cues.length) writeFileSync(videoFile.replace(/\.mp4$/, '.srt'), toSrt(cues))
}

/**
 * Draws each card to a transparent PNG in the browser (so CJK and the UI fonts just work), `width` CSS pixels
 * wide. A band card is `height` tall on the band colour; an overlay card is a 240 px lower third. A card longer
 * than two lines is an error: cut the words, don't shrink the type.
 */
export async function renderCaptionCards(
  context: BrowserContext,
  cards: { title: string; detail?: string }[],
  options: { dir: string; width: number; height: number; place: CaptionPlace; theme: CaptionTheme }
) {
  if (!cards.length) return []
  const theme = CAPTION_THEMES[options.theme]
  const band = options.place === 'band'
  // The band's type is sized for a 108 px band (a 900 px page) and grows with taller bands, so a card reads the
  // same in a big page; it never shrinks below that size.
  const k = Math.max(1, options.height / 108)
  const px = (n: number) => `${(n * k).toFixed(1)}px`
  const css = band
    ? `body { height: 100%; background: ${theme.bg}; }
       main { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center;
         align-items: center; padding: 0 ${px(48)}; text-align: center; }
       .title { color: ${theme.text}; font-size: ${px(26)}; line-height: ${px(34)}; }
       .detail { margin-top: ${px(4)}; color: ${theme.muted}; font: 500 ${px(16)}/${px(22)} ${MONO}; }`
    : `body::before { content: ''; position: absolute; inset: 0;
         background: linear-gradient(to top, rgb(0 0 0 / .88), rgb(0 0 0 / .7) 50%, transparent); }
       main { position: absolute; left: 48px; right: 48px; bottom: 44px; }
       .title { color: #fff; font-size: 30px; line-height: 38px; }
       .detail { margin-top: 8px; color: rgb(255 255 255 / .62); font: 500 18px/22px ${MONO}; }`
  return onPage(context, { width: options.width, height: band ? options.height : 240 }, async page => {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>html { height: 100%; } body { margin: 0; } ${css}
      main { font-family: ${SANS}; } .title { font-weight: 600; letter-spacing: -.01em; } .detail:empty { display: none; }
      </style><main><div class="title"></div><div class="detail"></div></main>`)
    const files: string[] = []
    for (const [index, { title, detail = '' }] of cards.entries()) {
      // No named functions inside evaluate: some TypeScript loaders (tsx, esbuild keepNames) wrap them in a helper
      // the page doesn't have.
      const lines = await page.evaluate(async words => {
        let sum = 0
        for (const [i, el] of document.querySelectorAll<HTMLElement>('main > div').entries()) {
          el.textContent = words[i]
          await document.fonts.ready
          if (words[i]) sum += Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))
        }
        return sum
      }, [title, detail])
      if (lines > 2)
        throw new Error(`caption "${title}" runs to ${lines} lines; a card holds two at most, so cut the words`)
      const file = join(options.dir, `caption-${index}.png`)
      await painted(page)
      await page.screenshot({ path: file, omitBackground: !band })
      files.push(file)
    }
    return files
  })
}

/**
 * Puts the cards on the video at `source`, `size` its pixel size, and returns the label of the result. With a band
 * (`band` output pixels, even) the video is padded at the bottom in `bg` and each card fades in over the band; without
 * one each card is laid over the bottom.
 */
export function addCaptions(
  graph: Graph,
  source: string,
  options: { size: Size; cues: (CaptionCue & { file: string })[]; band: number; bg: string }
) {
  const { cues, size, band } = options
  const FADE = 0.25
  let current = source
  if (band) {
    graph.add(`${current}pad=${size.width}:${size.height + band}:0:0:color=0x${options.bg.slice(1)}[cb]`)
    current = '[cb]'
  }
  cues.forEach((cue, i) => {
    const start = Math.max(0, cue.start)
    const stop = Math.min(cue.end, graph.end)
    const fadeOut = Math.max(start + FADE, stop - FADE)
    graph.add(
      `[${graph.still(cue.file)}:v]scale=${size.width}:${band || -2},format=rgba,` +
        `fade=t=in:st=${start.toFixed(3)}:d=${FADE}:alpha=1,fade=t=out:st=${fadeOut.toFixed(3)}:d=${FADE}:alpha=1[c${i}]`,
      `${current}[c${i}]overlay=0:H-h:enable='between(t,${start.toFixed(3)},${stop.toFixed(3)})'[o${i}]`
    )
    current = `[o${i}]`
  })
  return current
}
