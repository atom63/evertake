import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright'
import {
  addCaptions,
  bandHeight,
  type CaptionCue,
  type CaptionPlace,
  captionWarnings,
  renderCaptionCards,
  writeSrt,
} from './captions.ts'
import { Director, type DirectorOptions } from './director.ts'
import { type Box, even, MONO, onPage, SANS, scaled, type Size } from './draw.ts'
import { Graph, repeat, writeCover } from './ffmpeg.ts'
import { addLookCaptions, formatOf, renderLook, type ResolvedLook, STAGES } from './look.ts'
import { type CameraMotion, DEFAULT_MOTION } from './motion.ts'
import { dressPair, headlineHtml, noteHtml, pairCss, pairHtml, type PairLayout, pairLayout, type PairNote } from './pair.ts'
import { mergeClicks, mergeCues, type SoundCue, soundTrack } from './sound.ts'

/** One side of a comparison: the page it records and what is written under it. */
export interface ComparisonSide {
  /** Opens this side's version of the UI (a query flag, a route, a branch's preview URL). Not filmed. */
  setup: (page: Page, baseUrl: string) => Promise<void>
  /** Written under the panel. Default `Before` / `After`. */
  label?: string
  /**
   * `bad` puts a neutral ✕ before the label, `good` an accent ✓ (a verdict such as "Duplicates are caught").
   * Without one the label is a pill: neutral for before, accent for after.
   */
  verdict?: 'bad' | 'good'
  /** A code card under the label (the fix, say). Lines starting with `+ ` are drawn in the accent colour. */
  code?: string
}

/**
 * A before/after video: the same `run` script is recorded once on each side's page, and the two recordings play
 * in two panels, side by side (or stacked, where a look's format makes that larger), with a headline and a label
 * (and optional code card) for each. The panels sit in the project's look, or on a plain stage of their own.
 */
export interface ComparisonScene {
  id: string
  title: string
  /** One line: what the comparison is about. A look sets it as the caption when there are no `captions`. */
  headline?: string
  /**
   * `title` (default): a sans headline. `prompt`: a mono command line (`> /skill what is wrong`), its first word
   * in the accent colour when it starts with `/`.
   */
  headlineStyle?: 'title' | 'prompt'
  /**
   * `together` (default): both sides play the script at the same moment, so one input shows two outcomes.
   * `sequential`: before plays while after waits on its first frame, then after plays while before holds its last.
   */
  mode?: 'together' | 'sequential'
  /** Each side's page, in CSS pixels. Default 640 × 480. */
  panel?: Size
  /**
   * A plain stage in place of the look, in CSS pixels (the video keeps its aspect ratio). Default 1280 × 720.
   * `theme` default `light`.
   */
  stage?: { width?: number; height?: number; theme?: 'light' | 'dark' }
  before: ComparisonSide
  after: ComparisonSide
  /** The input, played on each side in turn. Director calls work as in any scene; `d.page` is that side's page. */
  run: (director: Director) => Promise<void>
  /** Where the cursor rests when each side starts filming, in the panel's CSS pixels. */
  cursor?: { x: number; y: number }
  /**
   * Captions by phase, in the look's type or in the stage colours. Each lasts until the next one given. `intro` opens the video
   * and `end` sits on the two outcomes; `before` and `after` follow the spotlight, so they need `mode:
   * 'sequential'`. `run` can't call `caption()`: it plays once on each side.
   */
  captions?: ComparisonCaptions
}

/** A comparison's cards: a title, or a title and a detail line. */
export interface ComparisonCaptions {
  intro?: CaptionText
  before?: CaptionText
  after?: CaptionText
  end?: CaptionText
}

export type CaptionText = string | { title: string; detail?: string }

/**
 * Places a comparison's cards on its timeline. Phases start at: intro 0, before when before starts playing,
 * after when before has finished, end when both outcomes have settled. Each card lasts until the next card
 * given, the last until the video ends.
 */
export function comparisonCues(
  captions: ComparisonCaptions,
  timing: {
    sequential: boolean
    beforeStart: number
    beforeEnd: number
    settled: number
    total: number
  }
): CaptionCue[] {
  if (!timing.sequential && (captions.before || captions.after))
    throw new Error(
      "before and after captions follow the spotlight: give the scene mode: 'sequential'"
    )
  const phases = [
    { text: captions.intro, start: 0 },
    { text: captions.before, start: timing.beforeStart },
    { text: captions.after, start: timing.beforeEnd },
    { text: captions.end, start: timing.settled },
  ].flatMap(({ text, start }) => (text ? [{ start, ...(typeof text === 'string' ? { title: text } : text) }] : []))
  return phases.map((phase, i) => ({ ...phase, end: phases[i + 1]?.start ?? timing.total }))
}

/** Tells a comparison from a plain scene. */
export function isComparison(scene: object): scene is ComparisonScene {
  return 'before' in scene && 'after' in scene
}

export interface RecordComparisonOptions {
  baseUrl: string
  /** Scratch folder for this scene. */
  workDir: string
  /** Browser context for both sides (colour scheme, locale). Viewport and scale are set here. */
  context?: BrowserContextOptions
  director?: DirectorOptions
  /** Set the two panels in a look. Without one, or with the scene's own `stage`, they sit on a plain stage. */
  look?: ResolvedLook
  /** 2 for finals, 1 for previews. */
  deviceScaleFactor: number
  /** See `Director.prepare`. */
  copyVideos?: boolean
  /** Where the scene's `captions` go. Default `band`, under the stage in its colours. */
  captionPlace?: CaptionPlace
  encode: { width: number; preset: string; crf: number }
}

// Every transition here (the fade in, the panels rising, the spotlight moving between sides, the fade out) is
// one move of the motion token: its curve, its length.
const READ = 0.3 // after the fade in, both panels still, to read the stage
const HOLD = 1 // both outcomes side by side, undimmed, before the fade out
const RISE = 16 // CSS px the panels rise as they fade in
const STAGGER = 0.08 // seconds between the two panels' entries
const DIM = 0.45 // sequential: how far the side that is not playing fades toward the stage

/**
 * An ffmpeg expression of `T` for a value that starts at `from` and eases to each step's value, the step
 * starting at its time and lasting one motion. Values between steps hold.
 */
function eased(from: number, steps: { at: number; to: number }[], motion: CameraMotion) {
  let value = from
  let expr = from.toFixed(3)
  for (const step of steps) {
    if (step.to === value) continue
    const x = `clip((t-${step.at.toFixed(3)})/${motion.seconds},0,1)`
    expr += `+(${(step.to - value).toFixed(3)})*${motion.ease.expr(x)}`
    value = step.to
  }
  return expr
}

const THEMES = {
  light: {
    bg: '#f6f6f5',
    text: '#1c1c1e',
    muted: '#76767c',
    card: '#ffffff',
    edge: 'rgb(0 0 0 / .08)',
    shadow: 'rgb(0 0 0 / .07)',
    pill: '#e9e9e7',
    accent: '#2f6be4',
    accentSoft: '#e3ecfd',
  },
  dark: {
    bg: '#0f0f11',
    text: '#ececee',
    muted: '#8e8e95',
    card: '#1a1a1d',
    edge: 'rgb(255 255 255 / .09)',
    shadow: 'rgb(0 0 0 / .45)',
    pill: '#26262a',
    accent: '#6b9cff',
    accentSoft: 'rgb(107 156 255 / .16)',
  },
}

function stageHtml(scene: ComparisonLayout, theme: (typeof THEMES)['light'], ratio: number) {
  const prompt = scene.headlineStyle === 'prompt'
  const sides = notesOf(scene).map(note => `<div class="col"><div class="slot"></div>${noteHtml(note)}</div>`)
  return `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; }
  body { box-sizing: border-box; padding: 48px 64px; background: ${theme.bg}; color: ${theme.text};
    font-family: ${SANS}; display: flex; flex-direction: column; justify-content: center; gap: 32px; }
  .headline { text-align: center; font-size: 22px; font-weight: 600; letter-spacing: -.01em; }
  .headline[data-prompt] { font: 400 15px/1.4 ${MONO}; letter-spacing: 0; }
  .headline i { font-style: normal; color: ${theme.muted}; }
  .headline b { font-weight: inherit; color: ${theme.accent}; }
  .row { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 56px; }
  .col { min-height: 0; display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .slot { flex: none; border-radius: 16px;
    box-shadow: 0 0 0 1px ${theme.edge}, 0 10px 30px -8px ${theme.shadow}; aspect-ratio: ${ratio}; }
  .label { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500; }
  .label[data-pill] { font-size: 12px; padding: 4px 10px; border-radius: 999px; background: ${theme.pill}; color: ${theme.muted}; }
  .label[data-pill=after] { background: ${theme.accentSoft}; color: ${theme.accent}; }
  .icon { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; background: ${theme.pill}; color: ${theme.muted}; }
  .icon svg { width: 10px; height: 10px; }
  .icon path { stroke-width: 1.6; }
  [data-verdict=good] .icon { background: ${theme.accent}; color: ${theme.card}; }
  .code { margin: 0; padding: 12px 16px; border-radius: 10px; background: ${theme.card}; box-shadow: 0 0 0 1px ${theme.edge};
    font: 400 12.5px/1.55 ${MONO}; color: ${theme.muted}; }
  .code .add { color: ${theme.accent}; }
  html.mask body { background: #000; }
  html.mask * { visibility: hidden; }
  html.mask .slot { visibility: visible; background: #fff; box-shadow: none; }
</style>
${scene.headline ? `<div class="headline"${prompt ? ' data-prompt' : ''}>${headlineHtml(scene.headline, prompt)}</div>` : ''}
<div class="row">${sides.join('')}</div>`
}

/**
 * Runs in the stage's page: gives the panels the room the row has left after the labels and code cards, at the panel's
 * aspect ratio, and returns their boxes in CSS pixels.
 */
function sizePanels(ratio: number) {
  const row = document.querySelector<HTMLElement>('.row')!
  const slots = [...document.querySelectorAll<HTMLElement>('.slot')]
  let below = 0
  for (const col of row.children) {
    let height = 0
    for (const el of col.querySelectorAll<HTMLElement>('.label, .code')) height += el.offsetHeight + 16
    below = Math.max(below, height)
  }
  const width = Math.floor(Math.min(row.children[0].clientWidth, (row.clientHeight - below) * ratio))
  for (const slot of slots) slot.style.width = `${width}px`
  row.style.flex = 'none'
  return slots.map(slot => slot.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number })
}

/** What a comparison shows around its two clips: headline, labels, code cards, captions and timing. */
export type ComparisonLayout = Pick<
  ComparisonScene,
  'id' | 'headline' | 'headlineStyle' | 'mode' | 'stage' | 'captions'
> & {
  before: Omit<ComparisonSide, 'setup'>
  after: Omit<ComparisonSide, 'setup'>
}

/** Options to lay two finished clips on a comparison stage. */
export type ComposeComparisonOptions = Omit<
  RecordComparisonOptions,
  'baseUrl' | 'context' | 'deviceScaleFactor' | 'look'
>

/** One side's finished video; `clicks` are its mouse presses in seconds, for the click sound, and `cues` its sounds. */
export interface Clip {
  file: string
  length: number
  clicks?: number[]
  cues?: SoundCue[]
}

/** The caption cards' times, in the finished video. */
interface Cards {
  cues: CaptionCue[]
  end: number
  fps: number
}

/** What the two clips are laid on: a plain stage, or a look. */
interface Stage {
  /** The two panels, in output pixels. */
  boxes: Box[]
  size: Size
  /** Output pixels per CSS pixel. */
  scale: number
  /** The plain stage's colour: the clips rise out of it and fade back to it. A look has none and opens on the full picture. */
  bg?: string
  /** Draws the stage and the mask of the panels' rounded boxes, and gets ready to lay the cards over the video. */
  draw: (
    context: BrowserContext,
    cards: Cards
  ) => Promise<{ stage: string; mask: string; addCards: (graph: Graph, source: string) => string }>
}

/** Both sides' labels and code, with the defaults filled in. */
const notesOf = (scene: ComparisonLayout): PairNote[] =>
  [scene.before, scene.after].map(({ label, verdict, code }, i) => ({
    label: label ?? (i ? 'After' : 'Before'),
    verdict,
    after: i === 1,
    code: code?.replace(/^\n+|\s+$/g, ''),
  }))

/** The stage in a look. */
function lookStage(scene: ComparisonLayout, page: Size, resolved: ResolvedLook, options: ComposeComparisonOptions): Stage {
  const format = resolved.format ?? formatOf(STAGES.wide)
  const { headline = '' } = scene
  const prompt = scene.headlineStyle === 'prompt'
  const notes = notesOf(scene)
  const hasCaptions = Object.values(scene.captions ?? {}).some(Boolean)
  // The headline is the caption when there are no others; a command line always has a line of its own.
  const ownLine = Boolean(headline) && (hasCaptions || prompt)
  const layout: PairLayout = pairLayout(resolved.look, {
    format,
    width: options.encode.width,
    ratio: page.width / page.height,
    captions: hasCaptions || (Boolean(headline) && !ownLine),
    headline: ownLine,
    codeLines: Math.max(...notes.map(note => note.code?.split('\n').length ?? 0)),
  })
  return {
    boxes: layout.windows,
    size: layout.size,
    scale: layout.scale,
    async draw(context, { cues, end, fps }) {
      const { captions, ...drawn } = await renderLook(context, resolved, layout, {
        dir: options.workDir,
        page,
        cues: ownLine || !headline ? cues : [{ title: headline, start: 0, end }],
        end,
        fps,
        words: {
          html: pairHtml(layout, notes, headline, prompt),
          css: pairCss(format),
          fonts: prompt || notes.some(note => note.code) ? ['Geist Mono'] : [],
          dress: dressPair,
        },
      })
      const box = layout.captions
      return { ...drawn, addCards: (graph, at) => (captions && box ? addLookCaptions(graph, at, captions, box) : at) }
    },
  }
}

/** The plain stage, drawn by the browser (fonts, CJK). */
async function plainStage(
  browser: Browser,
  scene: ComparisonLayout,
  ratio: number,
  options: ComposeComparisonOptions
): Promise<Stage> {
  const { width = 1280, height = 720, theme: themeName = 'light' } = scene.stage ?? {}
  const theme = THEMES[themeName]
  const scale = options.encode.width / width
  const size = { width: even(options.encode.width), height: even(height * scale) }
  const stage = join(options.workDir, 'stage.png')
  const mask = join(options.workDir, 'mask.png')
  const context = await browser.newContext({ deviceScaleFactor: scale })
  const panels = await onPage(context, { width, height }, async page => {
    await page.setContent(stageHtml(scene, theme, ratio))
    await page.evaluate(() => document.fonts.ready)
    const boxes = await page.evaluate(sizePanels, ratio)
    await page.screenshot({ path: stage })
    await page.evaluate(() => document.documentElement.classList.add('mask'))
    await page.screenshot({ path: mask })
    return boxes
  }).finally(() => context.close())
  return {
    boxes: panels.map(box => ({ ...scaled(box, scale), x: Math.round(box.x * scale), y: Math.round(box.y * scale) })),
    size,
    scale,
    bg: theme.bg,
    // The captions: cards in a band under the stage (its colours) or over its bottom.
    async draw(context, { cues }) {
      const place = options.captionPlace ?? 'band'
      const band = bandHeight(height)
      const files = await renderCaptionCards(context, cues, { dir: options.workDir, width, height: band, place, theme: themeName })
      const cards = cues.map((cue, i) => ({ ...cue, file: files[i] }))
      const padding = cards.length && place === 'band' ? even(band * scale) : 0
      return { stage, mask, addCards: (graph, at) => addCaptions(graph, at, { size, cues: cards, band: padding, bg: theme.bg }) }
    },
  }
}

function emptyFolder(dir: string) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
}

/** Records a comparison scene to `outFile` (and a JPEG cover). Returns the video length in seconds. */
export async function recordComparison(
  browser: Browser,
  scene: ComparisonScene,
  outFile: string,
  options: RecordComparisonOptions
) {
  const { encode, workDir } = options
  const panel = scene.panel ?? { width: 640, height: 480 }
  const look = scene.stage ? undefined : options.look
  emptyFolder(workDir)
  const stage = look
    ? lookStage(scene, panel, look, options)
    : await plainStage(browser, scene, panel.width / panel.height, options)

  // The same script on each side, one after the other so neither competes with the other for the CPU.
  const clips: Clip[] = []
  for (const [index, side] of [scene.before, scene.after].entries()) {
    const { width } = stage.boxes[index]
    const context = await browser.newContext({
      colorScheme: 'dark',
      locale: 'en-US',
      bypassCSP: true,
      ...options.context,
      viewport: panel,
      deviceScaleFactor: options.deviceScaleFactor,
    })
    try {
      const page = await context.newPage()
      await Director.prepare(page, options.director?.motion, options.director?.pointer, options.copyVideos, options.director?.viewTransitions)
      await side.setup(page, options.baseUrl)
      const director = new Director(page, join(workDir, `side-${index}`), {
        ...options.director,
        cursor: scene.cursor,
        mobile: options.context?.isMobile,
        captions: false,
        clickSound: false, // the composite adds it, on its own timeline
        capture: { width },
      })
      await director.start()
      await scene.run(director)
      const end = await director.stop()
      const file = join(workDir, `side-${index}.mp4`)
      const keys = look?.look.keys
      const length = await director.encode(file, end, { width, preset: encode.preset, crf: 12, cover: false, keys })
      clips.push({ file, length, clicks: director.clicks, cues: director.cues })
    } finally {
      await context.close()
    }
  }
  return composite(browser, scene, clips, outFile, options, stage)
}

/**
 * Lays two finished clips (before, after) on a comparison stage, the way a comparison scene does: for clips
 * recorded elsewhere, such as the same scene on a pull request's base and head. `ratio` is the clips' width over
 * height. Writes `outFile` and a JPEG cover; returns the video length in seconds.
 */
export async function composeComparison(
  browser: Browser,
  scene: ComparisonLayout,
  clips: [Clip, Clip],
  ratio: number,
  outFile: string,
  options: ComposeComparisonOptions
) {
  emptyFolder(options.workDir)
  return composite(browser, scene, clips, outFile, options, await plainStage(browser, scene, ratio, options))
}

/** The timing, the composite, the caption cards and the sound. */
async function composite(
  browser: Browser,
  scene: ComparisonLayout,
  clips: Clip[],
  outFile: string,
  options: ComposeComparisonOptions,
  { boxes, size, scale, bg, draw }: Stage
) {
  // Both panels start together, or after waits for before to finish. Then both outcomes side by side, and a fade back
  // to the stage, so chapters joined with `--reel` dip through it instead of cutting. A look opens and ends on the full
  // picture, as it does for any scene, so its first frame and cover are never empty.
  const { motion = DEFAULT_MOTION, every = 1, clickSound, sounds } = options.director ?? {}
  const fps = (options.director?.fps ?? 60) / every
  const S = motion.seconds
  const [before, after] = clips
  const lead = S + STAGGER + READ
  const sequential = scene.mode === 'sequential'
  const starts = [lead, sequential ? lead + before.length + S / 2 : lead]
  const ends = [starts[0] + before.length, starts[1] + after.length]
  const settled = Math.max(...ends) + (sequential ? S : 0) // the spotlight has lifted
  const fadeOut = settled + HOLD
  const total = fadeOut + S
  const len = total.toFixed(3)

  const cues = comparisonCues(scene.captions ?? {}, {
    sequential,
    beforeStart: starts[0],
    beforeEnd: ends[0],
    settled,
    total,
  })
  for (const warning of captionWarnings(cues)) console.warn(`  ${warning}`)
  const context = await browser.newContext({ deviceScaleFactor: bg ? scale : 1 })
  const { stage, mask, addCards } = await draw(context, { cues, end: total, fps }).finally(() => context.close())

  // Each clip padded with its own first and last frame, cut to its rounded box, laid on the stage.
  const graph = new Graph(fps, total)
  const flat = `color=c=0x${bg?.slice(1)}:r=${fps}:d=${len}`
  const isLit = !bg && sequential // the spotlight fades a side toward the look's own ground
  graph.add(
    `${graph.still(stage, `scale=${size.width}:${size.height},format=yuv444p`)}${isLit ? ',split=3[s0][back0][back1]' : '[s0]'}`,
    `[${graph.input('-framerate', String(fps), '-i', mask)}:v]split[mask0][mask1]`
  )
  /** `[a]` fading into `[b]` by `amount`, an expression of `t`, out to `output`. Both are `size`. */
  const mix = (a: string, b: string, amount: string, { width, height }: Size, output: string) =>
    graph.add(
      `color=white:s=${width}x${height}:r=${fps}:d=${len},format=gray,` +
        `eq=contrast=0:brightness='(${amount})-0.5':eval=frame[level_${output}]`,
      `[${b}][level_${output}]alphamerge[over_${output}]`,
      `[${a}][over_${output}]overlay=format=yuv444[${output}]`
    )
  // Sequential: a spotlight. The side that is not playing sits faded toward the stage, and the fade moves
  // across as the turn passes; at the end both come back up to compare.
  const dims = [
    eased(0, [{ at: ends[0], to: DIM }, { at: ends[1], to: 0 }], motion),
    eased(DIM, [{ at: starts[1] - S, to: 0 }], motion),
  ]
  clips.forEach((clip, i) => {
    const { x, y, width, height } = boxes[i]
    const crop = `crop=${width}:${height}:${x}:${y}`
    graph.add(
      `[${graph.input('-i', clip.file)}:v]fps=${fps},scale=${width}:${height}:flags=lanczos,` +
        `tpad=start_duration=${starts[i].toFixed(3)}:start_mode=clone:stop_duration=${len}:stop_mode=clone,` +
        `trim=duration=${len},setpts=PTS-STARTPTS,format=yuva444p[r${i}]`
    )
    if (sequential) {
      graph.add(bg ? `${flat}:s=${width}x${height},format=yuv444p[c${i}]` : `[back${i}]${crop}[c${i}]`)
      mix(`c${i}`, `r${i}`, `1-(${dims[i]})`, boxes[i], `p${i}`)
    }
    // On a plain stage the panels rise into place as the frame fades in; before leads after by a beat.
    const rise = `${(RISE * scale).toFixed(1)}*(1-${motion.ease.expr(`clip((t-${(i * STAGGER).toFixed(3)})/${S},0,1)`)})`
    graph.add(
      `[mask${i}]${crop},format=gray,${repeat(total, fps)}[m${i}]`,
      `[${sequential ? 'p' : 'r'}${i}]format=yuva444p[a${i}]`,
      `[a${i}][m${i}]alphamerge[q${i}]`,
      `[s${i}][q${i}]overlay=x=${x}:y='${bg ? `${y}+${rise}` : y}':eval=frame:format=yuv444[s${i + 1}]`
    )
  })
  if (bg) {
    const veil = eased(1, [{ at: 0, to: 0 }, { at: fadeOut, to: 1 }], motion)
    graph.add(`${flat}:s=${size.width}x${size.height},format=yuva444p[bg]`)
    mix('s2', 'bg', veil, size, 'staged')
  }
  graph.add(`${addCards(graph, bg ? '[staged]' : '[s2]')}format=yuv420p[v]`)

  // The clicks and sounds of each side, where that side plays.
  const heard = clips.map((clip, i) => ({
    clicks: (clip.clicks ?? []).map(time => starts[i] + time),
    cues: (clip.cues ?? []).map(cue => ({ ...cue, time: starts[i] + cue.time })),
  }))
  const [first, second] = heard
  const clicks = sequential ? heard.flatMap(side => side.clicks) : mergeClicks(first.clicks, second.clicks)
  const effects = sequential ? heard.flatMap(side => side.cues) : mergeCues(first.cues, second.cues)
  const audio = soundTrack({ clickSound, clicks, sounds, cues: effects }, total, join(options.workDir, 'sound.wav'), graph.count)
  graph.encode('[v]', outFile, options.workDir, { ...options.encode, audio })
  writeSrt(outFile, cues)
  // The last frame before the fade out: both outcomes side by side.
  writeCover(outFile, '-ss', (bg ? fadeOut - 0.05 : total - 0.1).toFixed(3))
  return total
}
