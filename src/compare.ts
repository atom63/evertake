import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, BrowserContextOptions, Page } from 'playwright'
import {
  bandHeight,
  type CaptionCue,
  type CaptionPlace,
  captionFilter,
  captionWarnings,
  renderCaptionCards,
  writeSrt,
} from './captions.ts'
import { Director, type DirectorOptions } from './director.ts'
import { held, installedFilterFileOption, stillInput } from './ffmpeg.ts'
import { formatOf, lookCaptionFilter, renderLook, type ResolvedLook, STAGES } from './look.ts'
import { dressPair, pairCss, pairHtml, type PairLayout, pairLayout, type PairNote } from './pair.ts'
import { type CameraMotion, DEFAULT_MOTION } from './motion.ts'
import { clickTrack, mergeClicks } from './sound.ts'

/** One side of a comparison: the page it records and what is written under it. */
export interface ComparisonSide {
  /** Opens this side's version of the UI (a query flag, a route, a branch's preview URL). Not filmed. */
  setup: (page: Page, baseUrl: string) => Promise<void>
  /** Written under the panel. Default `Before` / `After`. */
  label?: string
  /**
   * `bad` puts a neutral ✕ before the label, `good` an accent ✓ (a verdict such as "The drag only drags").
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
  panel?: { width: number; height: number }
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
    { text: captions.intro, at: 0 },
    { text: captions.before, at: timing.beforeStart },
    { text: captions.after, at: timing.beforeEnd },
    { text: captions.end, at: timing.settled },
  ].filter((phase): phase is { text: CaptionText; at: number } => Boolean(phase.text))
  return phases.map((phase, i) => {
    const card = typeof phase.text === 'string' ? { title: phase.text } : phase.text
    return { start: phase.at, end: phases[i + 1]?.at ?? timing.total, ...card }
  })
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

const SANS = `Inter, Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', 'WenQuanYi Zen Hei', sans-serif`
const MONO = `'Geist Mono', ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace`

function stageHtml(theme: (typeof THEMES)['light'], ratio: number) {
  return `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; }
  body { box-sizing: border-box; padding: 48px 64px; background: ${theme.bg}; color: ${theme.text};
    font-family: ${SANS}; display: flex; flex-direction: column; justify-content: center; gap: 32px; }
  .headline { text-align: center; font-size: 22px; font-weight: 600; letter-spacing: -.01em; }
  .headline[data-style=prompt] { font: 400 15px/1.4 ${MONO}; letter-spacing: 0; }
  .headline .caret { color: ${theme.muted}; }
  .headline .command { color: ${theme.accent}; }
  .row { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 56px; }
  .col { min-height: 0; display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .slot { flex: none; border-radius: 16px;
    box-shadow: 0 0 0 1px ${theme.edge}, 0 10px 30px -8px ${theme.shadow}; aspect-ratio: ${ratio}; }
  .label { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500; }
  .label[data-pill] { font-size: 12px; padding: 4px 10px; border-radius: 999px; background: ${theme.pill}; color: ${theme.muted}; }
  .label[data-pill=accent] { background: ${theme.accentSoft}; color: ${theme.accent}; }
  .mark { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; background: ${theme.pill}; color: ${theme.muted}; }
  .mark[data-good] { background: ${theme.accent}; color: ${theme.card}; }
  pre { margin: 0; padding: 12px 16px; border-radius: 10px; background: ${theme.card}; box-shadow: 0 0 0 1px ${theme.edge};
    font: 400 12.5px/1.55 ${MONO}; color: ${theme.muted}; }
  pre .add { color: ${theme.accent}; }
  pre:empty { display: none; }
  html.mask body { background: #000; }
  html.mask * { visibility: hidden; }
  html.mask .slot { visibility: visible; background: #fff; box-shadow: none; }
</style>
<div class="headline"></div>
<div class="row"><div class="col"><div class="slot"></div></div><div class="col"><div class="slot"></div></div></div>`
}

/** Fills the stage, sizes both panels to the room left and returns their boxes in CSS pixels. */
function layOut(input: {
  headline: string
  headlineStyle: 'title' | 'prompt'
  ratio: number
  sides: { label: string; verdict: string; code: string; pill: string }[]
}) {
  const headline = document.querySelector<HTMLElement>('.headline')!
  if (!input.headline) headline.remove()
  else if (input.headlineStyle === 'prompt') {
    headline.dataset.style = 'prompt'
    const [first = '', ...rest] = input.headline.replace(/^>\s*/, '').split(' ')
    const caret = document.createElement('span')
    caret.className = 'caret'
    caret.textContent = '> '
    const command = document.createElement('span')
    if (first.startsWith('/')) command.className = 'command'
    command.textContent = first
    headline.append(caret, command, rest.length ? ` ${rest.join(' ')}` : '')
  } else headline.textContent = input.headline

  const cols = [...document.querySelectorAll<HTMLElement>('.col')]
  const icons = {
    bad: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    good: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.8 5.2l2.2 2.2 4.2-4.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  }
  input.sides.forEach((side, i) => {
    const label = document.createElement('div')
    label.className = 'label'
    if (side.verdict === 'bad' || side.verdict === 'good') {
      const mark = document.createElement('span')
      mark.className = 'mark'
      if (side.verdict === 'good') mark.dataset.good = ''
      mark.innerHTML = icons[side.verdict]
      label.append(mark)
    } else label.dataset.pill = side.pill
    label.append(side.label)
    const pre = document.createElement('pre')
    for (const [n, line] of side.code.split('\n').entries()) {
      if (n) pre.append('\n')
      if (line.startsWith('+ ')) {
        const add = document.createElement('span')
        add.className = 'add'
        add.textContent = `  ${line.slice(2)}`
        pre.append(add)
      } else pre.append(line)
    }
    cols[i].append(label, pre)
  })

  // The panels take the room the row has left after the labels and code cards, at the panel's aspect ratio.
  const row = document.querySelector<HTMLElement>('.row')!
  const slots = [...document.querySelectorAll<HTMLElement>('.slot')]
  const below = Math.max(
    ...cols.map(col =>
      [...col.children]
        .filter(el => !el.classList.contains('slot'))
        .reduce((sum, el) => sum + (el as HTMLElement).offsetHeight + 16, 0)
    )
  )
  const room = row.clientHeight - below
  const width = Math.floor(Math.min(cols[0].clientWidth, room * input.ratio))
  for (const slot of slots) slot.style.width = `${width}px`
  row.style.flex = 'none'
  return slots.map(slot => {
    const r = slot.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })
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

/** One side's finished video; `clicks` are its mouse presses in seconds, for the click sound. */
export interface Clip {
  file: string
  length: number
  clicks?: number[]
}

interface Staged {
  boxes: { x: number; y: number; width: number; height: number }[]
  stagePng: string
  maskPng: string
  out: { width: number; height: number }
  scale: number
  stage: { width: number; height: number }
  theme: (typeof THEMES)['light']
  /** Set in a look: where its things are. */
  look?: { resolved: ResolvedLook; layout: PairLayout; page: { width: number; height: number } }
}

/** Both sides' labels and code, with the defaults filled in. */
const notesOf = (scene: ComparisonLayout) =>
  [scene.before, scene.after].map((side, i) => ({
    label: side.label ?? (i ? 'After' : 'Before'),
    verdict: side.verdict,
    after: i === 1,
    code: side.code?.replace(/^\n+|\s+$/g, ''),
  })) as [PairNote, PairNote]

/** The stage in a look: only the places here, since the captions' times come with the clips. */
function lookStage(
  scene: ComparisonLayout,
  panel: { width: number; height: number },
  resolved: ResolvedLook,
  options: ComposeComparisonOptions
): Staged {
  const format = resolved.format ?? formatOf(STAGES.wide)
  const headline = Boolean(scene.headline)
  const hasCaptions = Object.values(scene.captions ?? {}).some(Boolean)
  // The headline is the caption when there are no others; a command line always has a line of its own.
  const ownLine = headline && (hasCaptions || scene.headlineStyle === 'prompt')
  const layout = pairLayout(resolved.look, {
    format,
    width: options.encode.width,
    ratio: panel.width / panel.height,
    captions: hasCaptions || (headline && !ownLine),
    headline: ownLine,
    codeLines: Math.max(0, ...notesOf(scene).map(note => note.code?.split('\n').length ?? 0)),
  })
  rmSync(options.workDir, { recursive: true, force: true })
  mkdirSync(options.workDir, { recursive: true })
  return {
    boxes: layout.windows,
    stagePng: join(options.workDir, 'look-stage.png'),
    maskPng: join(options.workDir, 'look-mask.png'),
    out: layout.size,
    scale: layout.scale,
    stage: STAGES[format],
    theme: THEMES.light,
    look: { resolved, layout, page: panel },
  }
}

const even = (n: number) => Math.round(n / 2) * 2

/** Step 1: the stage, drawn by the browser (fonts, CJK), and a mask of the two panels' rounded boxes. */
async function drawStage(
  browser: Browser,
  scene: ComparisonLayout,
  ratio: number,
  options: ComposeComparisonOptions
): Promise<Staged> {
  const stage = { width: scene.stage?.width ?? 1280, height: scene.stage?.height ?? 720 }
  const theme = THEMES[scene.stage?.theme ?? 'light']
  const scale = options.encode.width / stage.width
  const out = { width: even(options.encode.width), height: even(stage.height * scale) }
  rmSync(options.workDir, { recursive: true, force: true })
  mkdirSync(options.workDir, { recursive: true })
  const stageContext = await browser.newContext({
    viewport: stage,
    deviceScaleFactor: scale,
  })
  let boxes: Staged['boxes']
  const stagePng = join(options.workDir, 'stage.png')
  const maskPng = join(options.workDir, 'mask.png')
  try {
    const page = await stageContext.newPage()
    await page.setContent(stageHtml(theme, ratio))
    await page.evaluate(() => document.fonts.ready)
    const sides = notesOf(scene).map(({ label, verdict, code, after }) => ({
      label,
      verdict: verdict ?? '',
      code: code ?? '',
      pill: after ? 'accent' : 'neutral',
    }))
    const css = await page.evaluate(layOut, {
      headline: scene.headline ?? '',
      headlineStyle: scene.headlineStyle ?? 'title',
      ratio,
      sides,
    })
    boxes = css.map(box => ({
      x: Math.round(box.x * scale),
      y: Math.round(box.y * scale),
      width: even(box.width * scale),
      height: even(box.height * scale),
    }))
    await page.screenshot({ path: stagePng })
    await page.evaluate(() => document.documentElement.classList.add('mask'))
    await page.screenshot({ path: maskPng })
  } finally {
    await stageContext.close()
  }
  return { boxes, stagePng, maskPng, out, scale, stage, theme }
}

/** Records a comparison scene to `outFile` (and a JPEG cover). Returns the video length in seconds. */
export async function recordComparison(
  browser: Browser,
  scene: ComparisonScene,
  outFile: string,
  options: RecordComparisonOptions
) {
  const panel = scene.panel ?? { width: 640, height: 480 }
  const staged =
    options.look && !scene.stage
      ? lookStage(scene, panel, options.look, options)
      : await drawStage(browser, scene, panel.width / panel.height, options)
  const { boxes } = staged

  // 2. The same script on each side, one after the other so neither competes with the other for the CPU.
  const clips: Clip[] = []
  for (const [index, side] of [scene.before, scene.after].entries()) {
    const context = await browser.newContext({
      colorScheme: 'dark',
      locale: 'en-US',
      ...options.context,
      viewport: panel,
      deviceScaleFactor: options.deviceScaleFactor,
    })
    try {
      const page = await context.newPage()
      await Director.prepare(
        page,
        options.director?.motion,
        options.director?.pointer
      )
      await side.setup(page, options.baseUrl)
      const director = new Director(page, join(options.workDir, `side-${index}`), {
        ...options.director,
        cursor: scene.cursor,
        mobile: options.context?.isMobile,
        captions: false,
        clickSound: false, // the composite adds it, on its own timeline
        capture: { width: boxes[index].width },
      })
      await director.start()
      await scene.run(director)
      const end = await director.stop()
      const file = join(options.workDir, `side-${index}.mp4`)
      const length = await director.encode(file, end, {
        width: boxes[index].width,
        preset: options.encode.preset,
        crf: 12,
        cover: false,
        keys: staged.look?.resolved.look.keys,
      })
      clips.push({ file, length, clicks: director.clicks })
    } finally {
      await context.close()
    }
  }

  return composite(browser, scene, clips, outFile, options, staged)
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
  const staged = await drawStage(browser, scene, ratio, options)
  return composite(browser, scene, clips, outFile, options, staged)
}

/** Steps 3 to 5: timing, the composite and the caption cards. */
async function composite(
  browser: Browser,
  scene: ComparisonLayout,
  clips: Clip[],
  outFile: string,
  options: ComposeComparisonOptions,
  staged: Staged
) {
  const { boxes, stagePng, maskPng, out, scale, stage, theme, look } = staged
  const place = options.captionPlace ?? 'band'
  // 3. Timing: both panels start together, or after waits for before to finish. Then both outcomes side by
  // side, and a fade back to the stage, so chapters joined with `--reel` dip through it instead of cutting. A look
  // opens and ends on the full picture, as it does for any scene, so its first frame and cover are never empty.
  const motion = options.director?.motion ?? DEFAULT_MOTION
  const S = motion.seconds
  const [before, after] = clips
  const lead = S + STAGGER + READ
  const sequential = scene.mode === 'sequential'
  const starts = sequential ? [lead, lead + before.length + S / 2] : [lead, lead]
  const ends = [starts[0] + before.length, starts[1] + after.length]
  const settled = Math.max(...ends) + (sequential ? S : 0) // the spotlight has lifted
  const fadeOut = settled + HOLD
  const total = fadeOut + S
  const cover = look ? total - 0.1 : fadeOut - 0.05

  // Sequential: a spotlight. The side that is not playing sits faded toward the stage, and the fade moves
  // across as the turn passes; at the end both come back up to compare.
  const dims = sequential
    ? [
        eased(
          0,
          [
            { at: ends[0], to: DIM },
            { at: ends[1], to: 0 },
          ],
          motion
        ),
        eased(DIM, [{ at: starts[1] - S, to: 0 }], motion),
      ]
    : []

  // 4. Composite: each clip padded with its own first and last frame, cut to its rounded box, laid on the stage.
  const fps = (options.director?.fps ?? 60) / (options.director?.every ?? 1)
  const bg = `0x${theme.bg.slice(1)}`
  const len = total.toFixed(3)
  /** `[a]` fading into `[b]` by `amount`, an expression of `t`, out to `output`. Both are `size`. */
  const mix = (a: string, b: string, amount: string, size: { width: number; height: number }, output: string) => [
    `color=white:s=${size.width}x${size.height}:r=${fps}:d=${len},format=gray,` +
      `eq=contrast=0:brightness='(${amount})-0.5':eval=frame[level_${output}]`,
    `[${b}][level_${output}]alphamerge[over_${output}]`,
    `[${a}][over_${output}]overlay=format=yuv444[${output}]`,
  ]
  const chains: string[] = [
    '[3:v]split[mask0][mask1]',
    `${held(0, total, fps, `scale=${out.width}:${out.height},format=yuv444p`)}${look && sequential ? ',split=3[s0][back0][back1]' : '[s0]'}`,
  ]
  clips.forEach((_clip, i) => {
    const box = boxes[i]
    chains.push(
      `[${i + 1}:v]fps=${fps},scale=${box.width}:${box.height}:flags=lanczos,` +
        `tpad=start_duration=${starts[i].toFixed(3)}:start_mode=clone:stop_duration=${len}:stop_mode=clone,` +
        `trim=duration=${len},setpts=PTS-STARTPTS,format=yuva444p[r${i}]`,
      ...(sequential
        ? [
            look
              ? `[back${i}]crop=${box.width}:${box.height}:${box.x}:${box.y}[c${i}]`
              : `color=c=${bg}:s=${box.width}x${box.height}:r=${fps}:d=${len},format=yuv444p[c${i}]`,
            ...mix(`c${i}`, `r${i}`, `1-(${dims[i]})`, box, `p${i}`),
          ]
        : [`[r${i}]null[p${i}]`]),
      `[mask${i}]crop=${box.width}:${box.height}:${box.x}:${box.y},format=gray,loop=loop=${Math.ceil(total * fps)}:size=1,setpts=N/(${fps}*TB)[m${i}]`,
      `[p${i}]format=yuva444p[a${i}]`,
      `[a${i}][m${i}]alphamerge[q${i}]`
    )
  })
  // The panels rise into place as the frame fades in from the stage colour; before leads after by a beat.
  const rise = (i: number) =>
    look ? `${boxes[i].y}` : `${boxes[i].y}+${(RISE * scale).toFixed(1)}*(1-${motion.ease.expr(`clip((t-${(i * STAGGER).toFixed(3)})/${S},0,1)`)})`
  chains.push(
    `[s0][q0]overlay=x=${boxes[0].x}:y='${rise(0)}':eval=frame:format=yuv444[s1]`,
    `[s1][q1]overlay=x=${boxes[1].x}:y='${rise(1)}':eval=frame:format=yuv444${look ? '[staged]' : '[s2]'}`
  )
  if (!look)
    chains.push(
    `color=c=${bg}:s=${out.width}x${out.height}:r=${fps}:d=${len},format=yuva444p[bg]`,
    ...mix('s2', 'bg', eased(
      1,
      [
        { at: 0, to: 0 },
        { at: fadeOut, to: 1 },
      ],
      motion
    ), out, 'staged')
  )
  // 5. The captions: the look's own, or cards in a band under the stage (its colours) or over its bottom.
  const cueTexts = comparisonCues(scene.captions ?? {}, {
    sequential,
    beforeStart: starts[0],
    beforeEnd: ends[0],
    settled,
    total,
  })
  const cueContext = await browser.newContext({ deviceScaleFactor: look ? 1 : scale })
  let files: string[] = []
  let words: { inputs: string[]; chains: string[] } | undefined
  try {
    if (look) {
      const { resolved, layout, page } = look
      const headline = scene.headline ?? ''
      const prompt = scene.headlineStyle === 'prompt'
      const notes = notesOf(scene)
      const drawn = await renderLook(cueContext, resolved, layout, {
        dir: options.workDir,
        page,
        cues: layout.headline || !headline ? cueTexts : [{ title: headline, start: 0, end: total }],
        end: total,
        fps,
        words: {
          html: pairHtml(layout, notes, headline, prompt),
          css: pairCss(layout.format),
          fonts: prompt || notes.some(note => note.code) ? ['Geist Mono'] : [],
          dress: dressPair,
        },
      })
      if (drawn.captions && layout.captions)
        words = lookCaptionFilter({
          source: '[staged]',
          list: drawn.captions,
          box: layout.captions,
          input: 4,
          fps,
          output: '[v]',
        })
      else chains.push('[staged]format=yuv420p[v]')
    } else files = await renderCaptionCards(cueContext, cueTexts, {
      dir: options.workDir,
      width: stage.width,
      height: bandHeight(stage.height),
      place,
      theme: scene.stage?.theme ?? 'light',
    })
  } finally {
    await cueContext.close()
  }
  const cues = cueTexts.map((cue, i) => ({ ...cue, file: files[i] ?? '' }))
  const captioned = look ? (words ?? { inputs: [], chains: [] }) : captionFilter({
    source: '[staged]',
    size: out,
    cues,
    firstInput: 4,
    band: cues.length && place === 'band' ? even(bandHeight(stage.height) * scale) : 0,
    bg: theme.bg,
    end: total,
    fps,
  })
  chains.push(...captioned.chains)
  for (const warning of captionWarnings(cues)) console.warn(`  ${warning}`)
  // The click sound: each side's presses where that side plays.
  const [pressesBefore, pressesAfter] = clips.map((clip, i) =>
    (clip.clicks ?? []).map(time => starts[i] + time)
  )
  const audio = clickTrack(
    options.director?.clickSound,
    sequential ? [...pressesBefore, ...pressesAfter] : mergeClicks(pressesBefore, pressesAfter),
    total,
    join(options.workDir, 'clicks.wav'),
    4 + captioned.inputs.filter(arg => arg === '-i').length
  )
  const filterFile = join(options.workDir, 'filter.txt')
  writeFileSync(filterFile, chains.join(';\n'))
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      ...stillInput(stagePng, fps),
      '-i',
      before.file,
      '-i',
      after.file,
      ...stillInput(maskPng, fps),
      ...captioned.inputs,
      ...audio.inputs,
      installedFilterFileOption(),
      filterFile,
      '-map',
      '[v]',
      ...audio.output,
      '-t',
      total.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      options.encode.preset,
      '-crf',
      String(options.encode.crf),
      '-tune',
      'animation',
      '-movflags',
      '+faststart',
      outFile,
    ],
    { stdio: 'inherit' }
  )
  writeSrt(outFile, cues)
  // The cover is the last frame before the fade out: both outcomes side by side.
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-ss',
      cover.toFixed(3),
      '-i',
      outFile,
      '-frames:v',
      '1',
      '-q:v',
      '2',
      outFile.replace(/\.mp4$/, '.jpg'),
    ],
    { stdio: 'inherit' }
  )
  return total
}
