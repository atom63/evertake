import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { CDPSession, Frame, Locator, Page } from 'playwright'
import {
  ANNOTATION_SIZES,
  type AnnotationEdge,
  annotationAnchor,
  annotationLayout,
  annotationScale,
  annotationScript,
} from './annotate.ts'
import {
  ARROW,
  type CameraLeg,
  type CameraMove,
  cameraAt,
  cameraFilter,
  cameraLegs,
  inRect,
  keepCursorIn,
  onPixels,
  settle,
  shotRect,
  WIDE,
} from './camera.ts'
import { type CarryControl, carryScript, FILE_SLIDE_MS } from './carry.ts'
import { cursorScript, type CursorOptions, type CursorStyle } from './cursor.ts'
import { lookCaptionFilter, lookLayout, renderLook, type ResolvedLook } from './look.ts'
import { type ClockControl, clockScript, framesFor } from './clock.ts'
import {
  bandHeight,
  CAPTION_THEMES,
  type CaptionOptions,
  captionFilter,
  captionWarnings,
  OVERLAY_TEXT_HEIGHT,
  readingSeconds,
  renderCaptionCards,
  writeSrt,
} from './captions.ts'
import { type Beat, type Pressed, stillStretches } from './draft.ts'
import { installedFilterFileOption } from './ffmpeg.ts'
import { layerScript } from './layer.ts'
import {
  type FrameOptions,
  type FrameStyle,
  barAddress,
  frameFilter,
  frameLayout,
  renderFrame,
  resolveFrame,
} from './frame.ts'
import {
  KEY_LINGER,
  type KeyPress,
  keyCaps,
  keyCues,
  keyFilter,
  parseKeys,
  renderKeyCaps,
  type KeyStyle,
} from './keys.ts'
import { type CameraMotion, DEFAULT_MOTION } from './motion.ts'
import { type Movement, resolveMovement, type ShotName, shotZoom } from './movement.ts'
import { listScript, NATIVE_LIST } from './native-select.ts'
import { revealDelta, revealTarget, wheelMoved } from './reveal.ts'
import { type ClickSound, clickTrack } from './sound.ts'

/**
 * Scripted UI demo recorder.
 *
 * - A fake cursor lives in the page and follows the real (Playwright) mouse events, so clicks, drags and
 *   wheel scrolls drive the actual UI and the cursor shows exactly what happened.
 * - Frames are CDP screenshots rendered at the scale the shot needs (the output width, times the camera's
 *   zoom), not the screencast or `recordVideo`, which only give CSS-pixel frames however high the device
 *   scale factor, so a push-in stayed soft.
 * - `clock: 'frames'` (the default) films frame by frame: the page's clock stands still while filming (timers,
 *   animation frames, `Date`, `performance.now()` through an init script, CSS and Web Animations through CDP) and
 *   the director moves it on 1 / fps at a time, taking one screenshot per step. Every frame of the video is its own
 *   moment, however slow the screenshot, and the same script films the same frames each run.
 * - `clock: 'slowmo'` films in (slowed) real time: the page plays `slowmo` times slower than real time and frames
 *   are captured back to back, then re-timed to a constant frame rate by ffmpeg.
 * - A camera track (zoom + focus point) is recorded as moves on the same clock and rendered by ffmpeg
 *   `zoompan`, so pushing in on a control never changes what the page sees.
 */

export interface DirectorOptions {
  /** Output frame rate. Default 60. */
  fps?: number
  /**
   * Films one frame in this many, for a draft: the page goes through every frame as in the final, on the stepped clock.
   * Default 1.
   */
  every?: number
  /**
   * How time passes while filming. `frames` (default): the page's clock stands still and the director steps it
   * 1 / fps per screenshot, so every frame is a new moment and a script films the same frames on every run.
   * `slowmo`: the page plays `slowmo` times slower than real time and frames are captured back to back.
   */
  clock?: 'frames' | 'slowmo'
  /**
   * How many times slower than real time the page plays while filming. The video plays at true speed; a higher
   * value catches more frames of each animation and takes longer to record. Default 4; 1 films in real time.
   */
  slowmo?: number
  /** Longest a stall outside `hold()` may last in the video, in seconds. Default 0.12. */
  maxStall?: number
  /** How the camera moves and how close its shots get. The cursor moves on the same curve. Default `steady`. */
  movement?: Movement
  /** A curve and length over the movement's. */
  motion?: CameraMotion
  /** How to find the parts of the project's controls. Default `DEFAULT_UI`. */
  ui?: Partial<UiAdapter>
  /** Where the cursor rests when filming starts, in CSS pixels. Default 62% across, 78% down the viewport. */
  cursor?: { x: number; y: number }
  /** The cursor's look: pointer, colour, name, avatar and what a press shows. Default a near-black arrow. */
  pointer?: CursorStyle | CursorOptions
  /**
   * How sharp the frames are. Each is rendered at `width / viewport width × the camera's zoom` device pixels
   * per CSS pixel, so the shot fills `width` (the output width) without upscaling, up to `maxScale`. A frame that
   * takes longer than about 90 ms lowers the next frame's scale, so motion keeps its frame rate. Default width
   * 1920, `maxScale` 3.
   */
  capture?: { width?: number; maxScale?: number }
  /**
   * Where `caption()` cards go and their colours: a band under the video (default) or a lower third over it.
   * `false` refuses `caption()` (a comparison's sides; its cards are the scene's `captions`).
   */
  captions?: CaptionOptions | false
  /** A sound on each mouse press: `true`, a sound file, or `ClickSoundOptions`. Default off, with no audio track. */
  clickSound?: ClickSound
  /** The page is in a context with Playwright's `isMobile`. */
  mobile?: boolean
}

/**
 * Where the recorder finds the parts of a project's controls. The defaults work for native controls and for
 * headless libraries that mark parts with `data-slot` (Base UI, shadcn); override in `demo.config.ts`.
 */
export interface UiAdapter {
  /** The listbox option for `value`, once a select is open. */
  option: (page: Page, value: string) => Locator
  /** The select trigger with this id. */
  selectTrigger: (page: Page, id: string) => Locator
  /** The draggable thumb of a slider (the locator `slider()` returns, usually `role=slider`). */
  sliderThumb: (slider: Locator) => Locator
  /** The slider's track: positions 0..1 in `drag()` run along it. */
  sliderTrack: (slider: Locator) => Locator
}

/** Picks the first locator that matches anything, else the slider itself (a native `<input type=range>`). */
async function firstPresent(candidates: Locator[], fallback: Locator) {
  for (const candidate of candidates) if ((await candidate.count()) > 0) return candidate
  return fallback
}

export const DEFAULT_UI: UiAdapter = {
  option: (page, value) =>
    page
      .locator(`[role='option'][data-value='${value}']`)
      .or(page.getByRole('option', { name: value, exact: true }))
      .first(),
  selectTrigger: (page, id) => page.locator(`#${id}`),
  sliderThumb: slider => slider.locator('xpath=ancestor-or-self::*[@data-slot="slider-thumb"][1]'),
  // The control (the full hit area) when there is one, else the track; the control contains the track, so it comes first.
  sliderTrack: slider =>
    slider
      .locator('xpath=ancestor::*[@data-slot="slider-control"][1]')
      .or(slider.locator('xpath=ancestor::*[@data-slot="slider-track"][1]'))
      .first(),
}

/** A region to frame with `Director.frame()`: a selector, counted on both axes or only on one. */
export interface FramePart {
  at: string
  axis?: 'x' | 'y' | 'xy'
}

/** Thrown from a scene's `setup` when the scene cannot run on this build (say, its tool is not there). */
export class SkipScene extends Error {
  name = 'SkipScene'
}

/**
 * A scripted demo. `setup` runs before recording starts (open the page, get to the screen); `run` is what is
 * filmed in the default style. `styles` holds scripts for other styles by name (`styles.spec` for `--style
 * spec`: square frame, one tweak per beat, captions and spec marks). See SOP.md.
 */
export interface Scene {
  id: string
  title: string
  setup: (page: Page, baseUrl: string) => Promise<void>
  run: (director: Director) => Promise<void>
  styles?: Record<string, (director: Director) => Promise<void>>
  /** This scene's camera movement style, over the config's: `still` for a dense page, say. */
  movement?: string
  /** Where the cursor rests when filming starts, in CSS pixels: put it near the first thing it clicks. */
  cursor?: { x: number; y: number }
}

export interface EncodeOptions {
  /** Output width in pixels; the height follows the viewport's aspect ratio. Default 1920. */
  width?: number
  /** x264 CRF. Default 18. */
  crf?: number
  /** x264 preset. Default 'slow'; use 'veryfast' for previews. */
  preset?: string
  /** Also write a JPEG cover (the last frame) next to the video. Default true. */
  cover?: boolean
  /**
   * Draw the page as a window on a background (`studio`, `browser`, `bare`). The video keeps its size; the page
   * is scaled into the window. Default none here; the CLI's default is `studio`.
   */
  frame?: FrameStyle | FrameOptions | false
  /**
   * Set the page in a look: its ground, window, captions and keycaps, in the format nearest the page's shape. Takes
   * the place of `frame` and of the caption band. `width` is then the whole picture's.
   */
  look?: ResolvedLook
  /** The keycaps' colours and type, when there is no look here to give them (a comparison's sides). */
  keys?: Partial<KeyStyle>
}

/** A page at rest is still filmed every this many frames. */
const LOOK_AGAIN = 6

/**
 * The page's clock, slowed while filming. `window.__demoTimeScale(k)` makes `Date.now()`, `performance.now()`,
 * timers and `requestAnimationFrame` timestamps run k times slower than real time, from that moment on (the CDP
 * Animation domain slows CSS and Web Animations to match).
 */
const timeScript = `
(() => {
  if (window.__demoTimeScale) return
  const realNow = performance.now.bind(performance)
  const realDate = Date.now
  const realTimeout = window.setTimeout.bind(window)
  const realInterval = window.setInterval.bind(window)
  const realFrame = window.requestAnimationFrame.bind(window)
  let k = 1, real0 = realNow(), virtual0 = real0
  const install0 = real0, date0 = realDate()
  const now = () => virtual0 + (realNow() - real0) / k
  window.__demoTimeScale = (next) => { virtual0 = now(); real0 = realNow(); k = next }
  performance.now = now
  Date.now = () => Math.round(date0 + now() - install0)
  window.setTimeout = (fn, ms, ...args) => realTimeout(fn, (Number(ms) || 0) * k, ...args)
  window.setInterval = (fn, ms, ...args) => realInterval(fn, (Number(ms) || 0) * k, ...args)
  window.requestAnimationFrame = (fn) => realFrame(() => fn(now()))
})()
`

/**
 * Spec marks for the spec style: a dashed box around the element being changed, hairline guides across the
 * frame at its edges and a mono label ("shift 0 → 1"). They follow the element while the page scrolls and are
 * drawn in the page, so camera push-ins magnify them with the control.
 */
const specScript = (ease: string) => `
(() => {
  if (window.__demoSpec) return
  window.__demoSpec = true
  const PINK = 'rgb(255 92 138)'
  const style = document.createElement('style')
  style.textContent = \`
    .demo-spec { position: fixed; inset: 0; z-index: 2147483645; pointer-events: none; animation: demo-spec-in .35s ${ease} both; }
    .demo-spec[data-out] { animation: demo-spec-out .25s ease-in both; }
    .demo-spec__box { position: absolute; border: 1px dashed \${PINK}; border-radius: 6px; }
    .demo-spec__guide { position: absolute; left: 0; right: 0; height: 0; border-top: 1px solid \${PINK}; opacity: .45; }
    .demo-spec__vguide { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px solid \${PINK}; opacity: .45; }
    .demo-spec__label { position: absolute; font: 500 12px/1 ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
      color: \${PINK}; white-space: nowrap; letter-spacing: .02em; padding: 4px 6px; border-radius: 4px;
      background: rgb(16 16 18 / .92); box-shadow: 0 0 0 1px rgb(255 92 138 / .35); transform: translateY(-50%); }
    @keyframes demo-spec-in { from { opacity: 0 } to { opacity: 1 } }
    @keyframes demo-spec-out { to { opacity: 0 } }
  \`
  document.head.appendChild(style)
  const marks = new Map()
  const place = () => {
    for (const [id, mark] of marks) {
      const target = document.querySelector('[data-demo-spec="' + id + '"]')
      if (!target) continue
      const r = target.getBoundingClientRect()
      const pad = 4
      const x = r.left - pad, y = r.top - pad, w = r.width + pad * 2, h = r.height + pad * 2
      Object.assign(mark.box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' })
      mark.top.style.top = y + 'px'
      mark.bottom.style.top = (y + h) + 'px'
      mark.left.style.left = x + 'px'
      mark.right.style.left = (x + w) + 'px'
      // The label sits on the box's centre line, outside it: to the right if it fits, else to the left.
      const width = mark.label.offsetWidth
      const right = x + w + 10 + width < window.innerWidth - 8
      Object.assign(mark.label.style, { left: (right ? x + w + 10 : Math.max(8, x - 10 - width)) + 'px', top: (y + h / 2) + 'px' })
    }
    requestAnimationFrame(place)
  }
  requestAnimationFrame(place)
  window.__demoSpecAdd = (id, text, guides) => {
    const root = document.createElement('div')
    root.className = 'demo-spec'
    const part = (cls) => { const el = document.createElement('div'); el.className = cls; root.appendChild(el); return el }
    const mark = { root, top: part('demo-spec__guide'), bottom: part('demo-spec__guide'), left: part('demo-spec__vguide'),
      right: part('demo-spec__vguide'), box: part('demo-spec__box'), label: part('demo-spec__label') }
    if (!guides) for (const el of [mark.top, mark.bottom, mark.left, mark.right]) el.style.display = 'none'
    mark.label.textContent = text
    window.__demoLayer().appendChild(root)
    marks.set(id, mark)
  }
  window.__demoSpecClear = () => {
    for (const [id, mark] of marks) {
      mark.root.setAttribute('data-out', '')
      setTimeout(() => mark.root.remove(), 300)
      marks.delete(id)
      document.querySelector('[data-demo-spec="' + id + '"]')?.removeAttribute('data-demo-spec')
    }
  }
})()
`

/** A caption card for one beat, on the screencast clock. */
type Caption = { start: number; end?: number; title: string; detail?: string; file?: string }

type ScreenshotOptions = { format: 'jpeg'; quality: number; optimizeForSpeed: boolean; clip: { x: number; y: number; width: number; height: number; scale: number } }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** How many frames of a camera move one ffmpeg cuts. */
const CUT_FRAMES = 12

/** How long `until()` waits for work outside the page's clock before it films, in real milliseconds. */
const REAL_WORK_MS = 1000

/** About how long a frame filmed in real time stays up, in seconds of video. */
const REAL_FRAME = 0.04

/**
 * Device pixels per CSS pixel for a frame: the output width over the viewport, times the camera's zoom, so the
 * shot fills the output without upscaling. Between 1 and `maxScale`, and no more than `budget` (lowered while
 * frames are slow to render).
 */
export function captureScale(input: {
  width: number
  viewport: number
  zoom: number
  maxScale: number
  budget?: number
}) {
  const wanted = (input.width / input.viewport) * input.zoom
  return Math.max(1, Math.min(input.maxScale, input.budget ?? Infinity, wanted))
}

export class Director {
  private cdp?: CDPSession
  /** `moving`: filmed while the camera moved, so it is the whole page, which `encode()` cuts. */
  private frames: { file: string; time: number; scale: number; moving?: boolean }[] = []
  private capturing?: Promise<void>
  private stopping = false
  private captureWidth: number
  private maxScale: number
  /** Lowered while frames are slow to render, raised back as they speed up. */
  private budget = Infinity
  private writes: Promise<void>[] = []
  private frameDir: string
  private t0 = 0
  /** Where the cursor was in each frame, on the stepped clock. */
  private trail: { time: number; x: number; y: number }[] = []
  /** Whether the mouse button was down in the last frame. */
  private down = false
  /** Whether `moveTo` is placing the cursor. */
  private moving = false
  private x = 0
  private y = 0
  private moves: CameraMove[] = []
  /** Stretches of capture time with a fixed playback speed: `hold()` (1x) and `animate()` (retimed). */
  private segments: { start: number; end: number; scale: number }[] = []
  private camera = { zoom: 1, cx: 0.5, cy: 0.5 }
  private captions: Caption[] = []
  /** Annotations, for the reading-time check and the SRT (they are drawn in the page, not at encode). */
  private notes: Caption[] = []
  private specCount = 0
  /** Mouse presses on the scene clock: on the stepped clock, the time of the first frame that shows each. */
  private presses: number[] = []
  /** `key()` presses on the scene clock. */
  private keys: KeyPress[] = []
  /** Files on their way in from the desktop: while set, the cursor sends the page drag events, not mouse events. */
  private files?: { paths: string[]; entered: boolean }
  /** When each mouse press shows, in video seconds. Set by `encode()`. */
  clicks: number[] = []
  /** What the script did and when: camera moves and captions, and each control it pressed. */
  readonly beats: Beat[] = []
  readonly pressed: Pressed[] = []
  /** Captions that stayed up longer than the script said, to be read. */
  readonly held: string[] = []
  /** Stretches of the video in which nothing changes, and how wide a page pixel is as a part of the video's width. Set by `encode()`. */
  still: { start: number; end: number }[] = []
  pixelWidth = 0
  /** How far the page scrolls sideways when filming starts, in CSS pixels. */
  sideways = 0
  /** Until when the last caption has to stay up. What comes after it waits. */
  private readUntil = 0
  readonly page: Page
  readonly viewport: { width: number; height: number }
  readonly motion: CameraMotion
  readonly movement: Movement
  readonly ui: UiAdapter
  private fps: number
  private every: number
  private stepped: boolean
  /** Frames filmed so far on the stepped clock: the scene time is `frameIndex / fps`. */
  private frameIndex = 0
  /** The page's own device pixel ratio, which a screenshot's scale multiplies. */
  private pixelRatio = 1
  private mobile: boolean
  /** The stepped scene clock in exact milliseconds; the frame count follows it. */
  private elapsed = 0
  /** The last screenshot on the stepped clock, to drop one like it. */
  private lastShot = ''
  /** Filmed frames since anything on the page could have changed. */
  private rested = 0
  private lastClip = ''
  private timing = { advance: 0, shoot: 0, png: 0 }
  private slowmo: number
  private maxStall: number
  private captionOptions: CaptionOptions | false
  private clickSound?: ClickSound
  private pointer?: CursorStyle | CursorOptions

  constructor(page: Page, workDir: string, options: DirectorOptions = {}) {
    this.page = page
    this.fps = options.fps ?? 60
    this.stepped = (options.clock ?? 'frames') === 'frames'
    this.every = this.stepped ? (options.every ?? 1) : 1
    this.slowmo = this.stepped ? 1 : Math.max(1, options.slowmo ?? 4)
    this.pointer = options.pointer
    this.maxStall = options.maxStall ?? 0.12
    this.mobile = options.mobile ?? false
    this.movement = options.movement ?? resolveMovement()
    this.motion = options.motion ?? this.movement
    this.ui = { ...DEFAULT_UI, ...options.ui }
    this.viewport = page.viewportSize() ?? { width: 1440, height: 900 }
    this.frameDir = join(workDir, 'frames')
    this.x = options.cursor?.x ?? this.viewport.width * 0.62
    this.y = options.cursor?.y ?? this.viewport.height * 0.78
    this.captionOptions = options.captions ?? {}
    this.clickSound = options.clickSound
    this.captureWidth = options.capture?.width ?? 1920
    this.maxScale = options.capture?.maxScale ?? 3
  }

  /**
   * Installs the cursor and the slow-motion clock in every document the page opens. Call before the scene's
   * `setup`, with the same `pointer` as the director.
   */
  static async prepare(
    page: Page,
    motion: CameraMotion = DEFAULT_MOTION,
    pointer?: CursorStyle | CursorOptions
  ) {
    await page.addInitScript(timeScript)
    await page.addInitScript(clockScript)
    await page.addInitScript(layerScript)
    await page.addInitScript(cursorScript(motion.ease.css, pointer))
    await page.addInitScript(carryScript)
  }

  /** Seconds since recording started, on the scene clock (frames filmed / fps, or real time slowed by `slowmo`). */
  now() {
    if (this.stepped) return this.frameIndex / this.fps
    return (Date.now() / 1000 - this.t0) / this.slowmo
  }

  /** Waits `ms` of scene time: on the stepped clock, films that many frames. Scene scripts pause with `hold()`. */
  private async wait(ms: number) {
    await this.read()
    if (!this.stepped) return sleep(ms * this.slowmo)
    const target = this.elapsed + Math.max(0, ms)
    for (let i = framesFor(this.frameIndex, this.elapsed, ms, this.fps); i > 0; i -= 1) await this.step()
    this.elapsed = target
  }

  /** Films until the caption before the current beat has been up for long enough to read. */
  private async read() {
    const left = this.readUntil - this.now()
    this.readUntil = 0
    if (left <= 0) return
    // Kept at full length in real time too, unless it is part of a stretch that is.
    if (this.segments.at(-1)?.end === Infinity) await this.wait(left * 1000)
    else await this.hold(left * 1000)
  }

  /** Ends a caption or an annotation, not before it can be read, and returns when. */
  private endCard(card: Caption | undefined) {
    const now = Math.max(this.now(), this.readUntil)
    if (!card || card.end !== undefined) return now
    card.end = Math.max(now, card.start + readingSeconds(card.title, card.detail))
    if (card.end - now <= 0.05) return (card.end = now)
    this.held.push(`"${card.title}" stays up ${(card.end - now).toFixed(1)} s longer than the script says, so it can be read`)
    this.readUntil = card.end
    return card.end
  }

  /**
   * Waits until `ready` holds, filming frames meanwhile, so a page that needs its (stopped) clock to get there
   * can. Up to `ms` of scene time; throws `message` past that. Work outside the page's clock (reading a dropped file,
   * a request) gets up to a second first, with nothing filmed: how long it takes depends on the machine, and each
   * frame filmed meanwhile would move the rest of the video.
   */
  async until(ready: () => Promise<boolean>, message: string, ms = 10_000) {
    if (this.stepped)
      for (const start = performance.now(); performance.now() - start < REAL_WORK_MS; await sleep(10))
        if (await ready()) return
    for (let waited = 0; ; waited += 1000 / this.fps) {
      if (await ready()) return
      if (waited > ms) throw new Error(message)
      if (this.stepped) await this.step()
      else await this.wait(1000 / this.fps)
    }
  }

  /** A resting cursor goes along with a camera that would leave it behind, but not with something in its hand. */
  private async goAlong() {
    if (this.moving || this.down || this.cameraLeft() <= 0) return
    // Where it ends up: as near as the shot goes, with room for the whole arrow.
    const shot = shotRect(this.camera, this.viewport)
    const rest = {
      x: Math.max(shot.left, Math.min(this.x, shot.right - ARROW)),
      y: Math.max(shot.top, Math.min(this.y, shot.bottom - ARROW)),
    }
    const { x, y } = this.inShot({ x: this.x, y: this.y }, rest)
    if (x === this.x && y === this.y) return
    this.x = x
    this.y = y
    await this.point()
  }

  /** The stepped clock: moves the page on one frame, then films it. */
  private async step(ms = 1000 / this.fps) {
    const t0 = performance.now()
    if (ms > 0) await this.goAlong()
    const advance = () => this.page.evaluate(
      ([ms, x, y]) => {
        const w = window as unknown as {
          __demoClock: ClockControl
          __demoCursorAt?: (x: number, y: number) => void
          __demoPresses?: number[]
        }
        w.__demoCursorAt?.(x, y)
        const offset = w.__demoClock.advance(ms)
        const pressed = Boolean(w.__demoPresses?.length)
        w.__demoPresses = []
        const down = Boolean(document.querySelector('#demo-cursor[data-down]'))
        return { offset, pressed, down }
      },
      [ms, this.x, this.y] as const
    )
    // A click that opens another page can take this one away mid-step: the frame is then the new page's.
    const { offset, pressed, down } = await advance().catch(async (error: unknown) => {
      if (!/context was destroyed|navigation|Cannot find context/i.test(String(error))) throw error
      await this.page.waitForLoadState('domcontentloaded')
      return advance()
    })
    this.down = down
    if (ms > 0) {
      this.frameIndex += 1
      this.elapsed = Math.max(this.elapsed, (this.frameIndex * 1000) / this.fps)
      this.trail.push({ time: this.now(), x: this.x, y: this.y })
      // The frame about to be filmed is the first to show the press.
      if (pressed) this.presses.push(this.now())
    }
    const t1 = performance.now()
    await this.shoot(offset, this.frameIndex % this.every === 0)
    this.timing.advance += t1 - t0
    this.timing.shoot += performance.now() - t1
  }

  /**
   * One frame on the stepped clock. While the camera rests, only the shot is rendered, at the size it has in the video:
   * a screenshot takes as long as it has pixels. While it moves, the whole page is, as sharp as the closer of the two
   * shots needs, for `encode()` to cut. A frame that isn't filmed still sets the page to its scale: a layer that is made
   * there keeps the scale it was first drawn at.
   */
  private async shoot(offset: { x: number; y: number; busy: boolean }, film: boolean) {
    const { legs, now } = this.cameraNow()
    const leg = legs.findLast(leg => leg.start < now - 1e-6)
    const moving = leg && now < leg.start + leg.duration - 1e-6
    const zoom = moving ? Math.max(leg.from.zoom, leg.to.zoom) : (leg?.to.zoom ?? 1)
    const scale = Math.min(moving ? this.maxScale : Infinity, (this.captureWidth / this.viewport.width) * zoom)
    const shot = shotRect(moving || !leg ? WIDE : leg.to, this.viewport)
    const clip = {
      x: offset.x + shot.left,
      y: offset.y + shot.top,
      width: shot.right - shot.left,
      height: shot.bottom - shot.top,
      scale: scale / this.pixelRatio,
    }
    const t = performance.now()
    // The page is kept at the clip's scale between screenshots: one that changes the scale and back draws from whatever
    // tiles are ready, which on a busy machine differ from run to run by a few pixels at an edge.
    const view = JSON.stringify(clip)
    const changed = view !== this.lastClip
    if (changed) await this.setMetrics(clip)
    this.lastClip = view
    if (offset.busy || changed) this.rested = 0
    if (!film) return
    // A page at rest looks as it did, so it is not asked again, but for a look now and then: something its clock doesn't
    // know of (a worker, a web component that heard from the network) may have changed it.
    this.rested += 1
    if (this.rested > 2 && this.rested % LOOK_AGAIN) return
    const capture = async () =>
      (
        await this.screenshot({
          format: 'jpeg',
          quality: 92,
          optimizeForSpeed: true,
          clip,
        })
      ).data
    let data = await capture()
    // At a new scale Chromium may still draw some layers from tiles rastered at the old one, and how many depends on
    // how busy the machine is, so the same frame came out a few slightly different ways. Shoot again until two
    // shots agree (the page's clock is stopped, so only the raster can change).
    if (changed)
      for (let tries = 0; tries < 8; tries += 1) {
        const again = await capture()
        if (again === data) break
        data = again
      }
    this.timing.png += performance.now() - t
    // A frame like the last one is dropped: the last one is held (its time is that of its first showing).
    if (data === this.lastShot) return
    this.lastShot = data
    const file = join(this.frameDir, `${String(this.frames.length).padStart(5, '0')}.jpg`)
    this.frames.push({ file, time: this.now(), scale, moving: Boolean(moving) })
    this.writes.push(writeFile(file, Buffer.from(data, 'base64')))
  }

  private setMetrics(viewport?: ScreenshotOptions['clip']) {
    return this.cdp!.send('Emulation.setDeviceMetricsOverride', {
      ...this.viewport,
      deviceScaleFactor: this.pixelRatio,
      mobile: this.mobile,
      viewport,
    })
  }

  /**
   * A screenshot asked for while the page changes to another may never be answered. Once a new page has come, one that
   * takes over two seconds more is asked for again.
   */
  private async screenshot(options: ScreenshotOptions): Promise<{ data: string }> {
    for (let tries = 0; ; tries += 1) {
      let timer: ReturnType<typeof setTimeout> | undefined
      let giveUp = () => {}
      const lost = new Promise<undefined>(done => (giveUp = () => done(undefined)))
      const onPage = (frame: Frame) => {
        if (frame === this.page.mainFrame() && !timer) timer = setTimeout(giveUp, 2000)
      }
      this.page.on('framenavigated', onPage)
      // One lost for another reason. A heavy page can take many seconds, so this one is patient.
      const late = setTimeout(giveUp, 60_000)
      try {
        const shot = this.cdp!.send('Page.captureScreenshot', options)
        shot.catch(() => undefined)
        const got = await Promise.race([shot, lost])
        if (got) return got
        if (tries >= 3) throw new Error('the page stopped answering screenshots')
      } finally {
        this.page.off('framenavigated', onPage)
        clearTimeout(timer)
        clearTimeout(late)
      }
    }
  }

  async start() {
    rmSync(this.frameDir, { recursive: true, force: true })
    mkdirSync(this.frameDir, { recursive: true })
    await this.page.evaluate(timeScript)
    await this.page.evaluate(layerScript)
    await this.page.evaluate(cursorScript(this.motion.ease.css, this.pointer))
    await this.page.evaluate(carryScript)
    await this.page.mouse.move(this.x, this.y)
    this.sideways = await this.page.evaluate(() => {
      const root = document.documentElement
      const cut = [root, document.body].some(el => /hidden|clip/.test(getComputedStyle(el).overflowX))
      return cut ? 0 : root.scrollWidth - root.clientWidth
    })
    this.presses = []
    await this.takePresses() // the clicks `setup` made
    this.cdp = await this.page.context().newCDPSession(this.page)
    // A screenshot drops the pixel ratio that another session set (Playwright's), so a canvas drew at 1x from the first
    // frame on. Set by the session that takes the screenshots, it stays.
    this.pixelRatio = await this.page.evaluate(() => window.devicePixelRatio)
    await this.setMetrics()
    await this.cdp.send('Animation.enable')
    if (this.stepped) {
      await this.page.evaluate(clockScript)
      // Freeze the document timeline; `advance()` moves each animation on itself.
      await this.cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
      const pause = (at?: number) => {
        if (window === window.top) (window as unknown as { __demoClock: ClockControl }).__demoClock.pause(at)
      }
      // And in every page the scene goes on to, from its first moment: 0, however long the page took to come.
      await this.page.addInitScript(pause, 0)
      // The page starts at rest, not wherever real time had got to: what the cursor's arrival changed has changed, and
      // what goes round for ever is at the start of its round.
      await this.page.evaluate(() => {
        for (const animation of document.getAnimations()) {
          if (animation instanceof CSSTransition) animation.finish()
          else if (animation.playState === 'running' && animation.effect?.getComputedTiming().endTime === Infinity)
            animation.currentTime = 0
        }
      })
      await this.page.evaluate(pause, undefined)
      this.frameIndex = 0
      this.elapsed = 0
      this.lastShot = ''
      this.lastClip = ''
      await this.step(0)
      return
    }
    await this.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / this.slowmo })
    await this.page.evaluate(
      k => (window as unknown as { __demoTimeScale: (k: number) => void }).__demoTimeScale(k),
      this.slowmo
    )
    this.t0 = Date.now() / 1000
    this.stopping = false
    this.capturing = this.captureLoop(this.cdp)
  }

  /** Empties the page's list of mouse presses and returns how many seconds ago, on the page's clock, each was. */
  private takePresses() {
    return this.page.evaluate(() => {
      const w = window as unknown as { __demoPresses?: number[] }
      const ages = (w.__demoPresses ?? []).map(at => (performance.now() - at) / 1000)
      w.__demoPresses = []
      return ages
    })
  }

  private captureScale() {
    return captureScale({
      width: this.captureWidth,
      viewport: this.viewport.width,
      zoom: this.camera.zoom,
      maxScale: this.maxScale,
      budget: this.budget,
    })
  }

  /**
   * Renders frames back to back until `stop()`. A frame identical to the one before is dropped, so a page that
   * doesn't change leaves a gap, as the screencast did, and the time warp can squeeze a frozen stretch.
   */
  private async captureLoop(cdp: CDPSession) {
    let last = ''
    while (!this.stopping) {
      const scale = this.captureScale()
      const requested = this.now()
      this.trail.push({ time: requested, x: this.x, y: this.y })
      try {
        if (this.cameraLeft() > 0) {
          this.down = await this.page.evaluate(() => Boolean(document.querySelector('#demo-cursor[data-down]')))
          await this.goAlong()
        }
        const { cssVisualViewport: v } = await cdp.send('Page.getLayoutMetrics')
        const { data } = await cdp.send('Page.captureScreenshot', {
          format: 'jpeg',
          quality: 92,
          optimizeForSpeed: true,
          clip: {
            x: v.pageX,
            y: v.pageY,
            width: this.viewport.width,
            height: this.viewport.height,
            scale: scale / this.pixelRatio,
          },
        })
        const done = this.now()
        // Keep frames quick: a slow one lowers the scale, quick ones let it climb back.
        if (done - requested > 0.09) this.budget = Math.max(1, scale * 0.8)
        else if (done - requested < 0.05) this.budget = Math.min(Infinity, this.budget * 1.1)
        const hash = createHash('md5').update(data).digest('hex')
        if (hash === last) continue
        last = hash
        const file = join(this.frameDir, `${String(this.frames.length).padStart(5, '0')}.jpg`)
        this.frames.push({ file, time: (requested + done) / 2, scale })
        this.writes.push(writeFile(file, Buffer.from(data, 'base64')))
      } catch {
        if (this.stopping) break
        await this.wait(16)
      }
    }
  }

  /** Moves the mouse a hair and back, so the page repaints. */
  private async nudge() {
    await this.page.mouse.move(this.x + 0.5, this.y)
    await this.page.mouse.move(this.x, this.y)
  }

  /**
   * Keeps a stretch at full length in the video. It counts from its start, so that the camera's place in the video is
   * known while it lasts.
   */
  private async timed(run: () => Promise<unknown>) {
    await this.read()
    const segment = { start: this.now(), end: Infinity, scale: 1 }
    this.segments.push(segment)
    await run()
    segment.end = this.now()
    return segment
  }

  /** An intentional pause: kept at full length in the video. Every other frozen stretch is squeezed. */
  async hold(ms: number) {
    await this.timed(() => this.wait(ms))
  }

  /**
   * Films the app playing an animation. `run` plays it and resolves with how long that stretch should last in
   * the video (for a timeline: frames advanced / timeline fps). The stretch is retimed uniformly to that
   * length, so a tool that renders slower than real time still plays at its true speed in the video.
   */
  async animate(run: () => Promise<number>) {
    let seconds = 0
    const segment = await this.timed(async () => {
      seconds = await run()
    })
    const { start, end } = segment
    // On the stepped clock the stretch already lasts as long as the page's own time did.
    if (!this.stepped && end > start && seconds > 0) segment.scale = seconds / (end - start)
    if (process.env.DEMO_DEBUG)
      console.log(`animate ${start.toFixed(2)}–${end.toFixed(2)} s -> ${seconds.toFixed(2)} s`)
  }

  // ---------- Cursor ----------

  /** The camera as the video will show it: its legs, and what time it is now, in video time. */
  private cameraNow() {
    const now = this.now()
    // In real time, a stretch where nothing changes is squeezed, and the camera then moves on later than the clock says.
    const warp = this.stepped ? (t: number) => t : this.timewarp([...this.frames, { time: now }])
    return { legs: cameraLegs(this.moves, warp, this.motion), now: warp(now) }
  }

  /** Seconds until the camera lands. */
  private cameraLeft({ legs, now } = this.cameraNow()) {
    const last = legs[legs.length - 1]
    return last ? last.start + last.duration - now : 0
  }

  /** The part of the page the next frame shows. In real time, what is in shot until the frame after it comes. */
  private nextShot(at: (t: number) => ReturnType<typeof shotRect>, now: number) {
    if (this.stepped) return at(now + 1 / this.fps)
    const [a, b] = [at(now), at(now + REAL_FRAME)]
    const shot = {
      left: Math.max(a.left, b.left),
      top: Math.max(a.top, b.top),
      right: Math.min(a.right, b.right),
      bottom: Math.min(a.bottom, b.bottom),
    }
    return shot.right - shot.left > ARROW && shot.bottom - shot.top > ARROW ? shot : b
  }

  /** Films until the camera lands, so nothing is pressed while the picture is still moving. */
  private async landed() {
    const left = this.cameraLeft()
    if (left > 1e-3) await this.hold(left * 1000)
  }

  /** `point`, or the nearest place in the shot of the next frame (`keepCursorIn`). */
  private inShot(point: { x: number; y: number }, target = point) {
    const camera = this.cameraNow()
    if (this.cameraLeft(camera) <= 0) {
      // The camera rests: only the arc of a move within the shot can stray. One that starts or ends off it is meant.
      const shot = shotRect(this.camera, this.viewport)
      const at = { x: this.x, y: this.y }
      if (!inRect(at, shot) || !inRect(target, shot)) return point
      return keepCursorIn(point, shot, { shot, at }, { shot, at: target })
    }
    const at = (t: number) => shotRect(cameraAt(camera.legs, t, this.motion), this.viewport)
    const { now } = camera
    return keepCursorIn(
      point,
      this.nextShot(at, now),
      { shot: at(now), at: { x: this.x, y: this.y } },
      { shot: shotRect(this.camera, this.viewport), at: target }
    )
  }

  /**
   * Moves the cursor to a point, in an arc. It stays in the shot all the way: the camera is re-aimed when the point
   * is out of it, and while the camera is moving the cursor waits at the edge for the point to come into view.
   */
  async moveTo(x: number, y: number, duration = 650) {
    await this.read()
    this.keepInShot({ x, y }, 0)
    this.moving = true
    try {
      return await this.travel(x, y, duration)
    } finally {
      this.moving = false
    }
  }

  private async travel(x: number, y: number, duration: number) {
    const fromX = this.x
    const fromY = this.y
    const distance = Math.hypot(x - fromX, y - fromY)
    const ms = Math.max(160, Math.min(duration, 260 + distance * 0.9))
    // One step per frame on the stepped clock; about one per 16 ms in real time.
    const steps = this.stepped
      ? Math.max(1, Math.round((ms / 1000) * this.fps))
      : Math.max(4, Math.round(ms / 16))
    // A slight arc reads as a hand, not a robot.
    const bow = Math.min(40, distance * 0.08)
    const nx = -(y - fromY) / (distance || 1)
    const ny = (x - fromX) / (distance || 1)
    const begin = this.now()
    for (let i = 1; i <= steps; i += 1) {
      const t = this.motion.ease.at(i / steps)
      const arc = Math.sin(Math.PI * t) * bow
      const next = this.inShot(
        { x: fromX + (x - fromX) * t + nx * arc, y: fromY + (y - fromY) * t + ny * arc },
        { x, y }
      )
      this.x = next.x
      this.y = next.y
      await this.point()
      // Stepped: exactly one frame per step, so the cursor never moves twice in one frame and holds in the next.
      if (this.stepped) {
        await this.step()
        continue
      }
      const due = begin + (ms * i) / steps / 1000
      const wait = (due - this.now()) * 1000
      if (wait > 0) await this.wait(wait)
    }
    // Held back at the edge of the shot: go on with the camera until it lands.
    let late = 0
    const follow = async () => {
      while ((this.x !== x || this.y !== y) && this.cameraLeft() > 0) {
        const next = this.inShot({ x, y })
        this.x = next.x
        this.y = next.y
        await this.point()
        if (this.stepped) await this.step()
        else await this.wait(16)
        late += this.stepped ? 1000 / this.fps : 16
      }
    }
    // The picture can stand still while the cursor waits; that time is the camera's, not a stall to squeeze.
    if (this.segments.at(-1)?.end === Infinity) await follow()
    else await this.timed(follow)
    if (this.x !== x || this.y !== y) {
      this.x = x
      this.y = y
      await this.point()
    }
    return ms + late
  }

  /** Tells the page where the cursor is. */
  private async point() {
    if (!this.files) return this.page.mouse.move(this.x, this.y)
    if (!this.files.entered) await this.dragFiles('dragEnter')
    this.files.entered = true
    await this.dragFiles('dragOver')
  }

  /** One step of a drag of real files from the desktop (Chromium's own, so the page gets real `File`s). */
  private async dragFiles(type: 'dragEnter' | 'dragOver' | 'drop') {
    await this.cdp!.send('Input.dispatchDragEvent', {
      type,
      x: this.x,
      y: this.y,
      data: { items: [], files: this.files!.paths, dragOperationsMask: 1 },
    })
  }

  private async center(target: Locator, ax = 0.5, ay = 0.5) {
    await this.visible(target)
    await this.reveal(target, ay)
    const box = await target.boundingBox()
    if (!box) throw new Error(`no box for ${target}`)
    return { x: box.x + box.width * ax, y: box.y + box.height * ay, box }
  }

  /**
   * Scrolls a target into view with the wheel under the cursor, the way a person would. The edge margin
   * follows the viewport's height, and it stops as soon as a wheel moves nothing (a page or panel that can't
   * scroll), so a control near the bottom of a short panel is clicked at once. A target already in the viewport is
   * left where it is when nothing around it scrolls: a wheel there would pan a canvas or a map. `ay` is the height in
   * the target that matters when all of it can't be in view.
   */
  async reveal(target: Locator, ay = 0.5) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const box = await target.boundingBox()
      if (!box) return
      const part = revealTarget(box, this.viewport.height, ay)
      const delta = revealDelta(part, this.viewport.height)
      if (delta === 0) return
      const inView = part.y >= 0 && part.y + part.height <= this.viewport.height
      if (inView && !(await this.scrolls(target, delta))) return
      const hoverX = Math.min(Math.max(box.x + box.width / 2, 8), this.viewport.width - 8)
      // Mid-page, or as near to it as the shot goes, so wheeling never swings a pushed-in camera there and back.
      const shot = shotRect(this.camera, this.viewport)
      const inset = (shot.bottom - shot.top) * 0.12
      const hoverY = Math.min(
        Math.max(this.viewport.height / 2, shot.top + inset),
        shot.bottom - inset
      )
      if (Math.hypot(this.x - hoverX, this.y - hoverY) > 30) await this.moveTo(hoverX, hoverY, 420)
      for (let i = 0; i < 6; i += 1) {
        await this.page.mouse.wheel(0, delta / 6)
        await this.wait(18)
      }
      await this.wait(120)
      const after = await target.boundingBox()
      if (!after || !wheelMoved(box, after)) return
    }
  }

  /** Whether the page, or a panel the target sits in, can still scroll that way. */
  private scrolls(target: Locator, delta: number) {
    return target.evaluate((element, delta) => {
      const room = (el: Element) => (delta > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop) > 1
      const root = document.scrollingElement
      for (let el = element.parentElement; el; el = el.parentElement) {
        if (el === root || el === document.body) continue
        if (/auto|scroll|overlay/.test(getComputedStyle(el).overflowY) && room(el)) return true
      }
      const locked = [document.documentElement, document.body].some(el =>
        /hidden|clip/.test(getComputedStyle(el).overflowY)
      )
      return Boolean(root) && !locked && room(root!)
    }, delta)
  }

  /** If the camera is pushed in and `point`, or the arrow at it, is outside the shot, re-aims the camera so it is in view. */
  private keepInShot(point: { x: number; y: number }, edge = this.movement.reaim) {
    const { zoom, cx, cy } = this.camera
    if (zoom <= 1.001) return
    const half = 0.5 / zoom
    const margin = edge / zoom
    const px = point.x / this.viewport.width
    const py = point.y / this.viewport.height
    // The arrow hangs right of and below its point, and has to be seen too.
    const outX = px < cx - half + margin || px > cx + half - Math.max(margin, ARROW / this.viewport.width)
    const outY = py < cy - half + margin || py > cy + half - Math.max(margin, ARROW / this.viewport.height)
    if (!outX && !outY) return
    const nextX = outX ? px : cx
    const nextY = outY ? py : cy
    this.cameraTo(zoom, nextX, nextY, 0)
  }

  /** Moves the cursor onto a target (scrolling it into view and into shot first). */
  async hover(target: Locator, options: { ax?: number; ay?: number } = {}) {
    const point = await this.center(target, options.ax, options.ay)
    this.keepInShot(point)
    await this.moveTo(point.x, point.y)
  }

  /** Presses and releases the mouse where the cursor is. */
  async press() {
    await this.read()
    await this.page.mouse.down()
    await this.wait(90)
    await this.page.mouse.up()
  }

  /** Notes a control about to be pressed, and how it looks in the shot. */
  private async note(what: string, target: Locator) {
    const seen = await target.evaluate(element => {
      const box = element.getBoundingClientRect()
      const sizes: number[] = []
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      while (walker.nextNode())
        if (walker.currentNode.textContent!.trim().length > 1 && walker.currentNode.parentElement?.checkVisibility())
          sizes.push(parseFloat(getComputedStyle(walker.currentNode.parentElement).fontSize))
      if (!sizes.length && element.matches('input, textarea, select')) sizes.push(parseFloat(getComputedStyle(element).fontSize))
      return { width: box.width, height: box.height, text: sizes.length ? Math.min(...sizes) : undefined }
    }, undefined, { timeout: 1000 }).catch(() => undefined)
    if (!seen) return // gone from the page: the press goes where it was
    const box = await target.boundingBox()
    const shot = shotRect(this.camera, this.viewport)
    const fits = seen.width < shot.right - shot.left && seen.height < shot.bottom - shot.top
    const cut =
      Boolean(box) &&
      fits &&
      (box!.x < shot.left - 1 || box!.y < shot.top - 1 || box!.x + box!.width > shot.right + 1 || box!.y + box!.height > shot.bottom + 1)
    const beat = { time: this.now(), what: `${what} ${target}` }
    this.beats.push(beat)
    this.pressed.push({ ...beat, cut, text: seen.text === undefined ? undefined : seen.text * this.camera.zoom })
  }

  async click(target: Locator, options: { ax?: number; ay?: number; dwell?: number } = {}) {
    await this.hover(target, options)
    await this.wait(options.dwell ?? 140)
    await this.landed()
    await this.note('click', target)
    await this.press()
  }

  /**
   * Clicks a field, selects its text and types like a person. `click: false` types without the cursor, for a
   * field a shortcut has just opened and focused.
   */
  async type(
    target: Locator,
    text: string,
    options: number | { delay?: number; click?: boolean } = {}
  ) {
    const { delay = 120, click = true } = typeof options === 'number' ? { delay: options } : options
    if (click) await this.click(target)
    else {
      await this.read()
      await this.visible(target)
      await target.focus()
    }
    await this.page.keyboard.press('ControlOrMeta+A')
    await this.wait(160)
    // Each keystroke re-renders; pace the typing at `delay` per character however long the renders take.
    await this.animate(async () => {
      for (const char of text) {
        await this.page.keyboard.insertText(char)
        await this.wait(delay)
      }
      return (text.length * delay) / 1000
    })
  }

  /**
   * Presses a key or a combination, `Enter` or `Meta+K`, and shows it as keycaps at the bottom of the video: they
   * appear, go down as the page gets the keys, and stay a second after. The next `key()` replaces them; the same
   * one presses them again. `show` puts other keys on the caps (`Meta+K` where a Linux machine records
   * `Control+K`), or none with `false`.
   */
  async key(combo: string, options: { show?: string | false } = {}) {
    const keys = parseKeys(combo)
    const caps = options.show === false ? [] : keyCaps(parseKeys(options.show ?? combo))
    await this.read()
    const start = this.now()
    this.beats.push({ time: start, what: `key ${combo}` })
    if (caps.length) {
      const last = this.keys[this.keys.length - 1]
      const showing = last && last.caps.join() === caps.join() && start < last.up + KEY_LINGER
      // Long enough to see the caps before they go down; caps that are up already need no wait.
      await this.hold(showing ? 80 : 320)
    }
    // On the stepped clock, the next frame is the first to show what happens now.
    const next = () => this.now() + (this.stepped ? 1 / this.fps : 0)
    const down = next()
    for (const key of keys) await this.page.keyboard.down(key)
    await this.wait(110)
    const up = next()
    for (const key of [...keys].reverse()) await this.page.keyboard.up(key)
    if (caps.length) this.keys.push({ caps, start, down, up })
  }

  /** Waits, filming, until `target` is visible (30 s of scene time at most). */
  private async visible(target: Locator) {
    await this.until(
      () => target.isVisible(),
      `${target} did not become visible within 30 s`,
      30_000
    )
  }

  /**
   * Opens a select and picks the option with `value`. `target` is a native `<select>`, or a custom one by its trigger
   * or its trigger's id (see `UiAdapter`). The browser draws a native select's list outside the page, where no frame
   * can show it, so evertake draws one in its place; the page gets the choice as usual.
   */
  async select(target: string | Locator, value: string) {
    const trigger = typeof target === 'string' ? this.ui.selectTrigger(this.page, target) : target
    await this.visible(trigger)
    if (await trigger.evaluate(el => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1))
      return this.selectNative(trigger, value)
    await this.click(trigger)
    const option = this.ui.option(this.page, value)
    await this.visible(option)
    await this.wait(220)
    await this.click(option)
    await this.until(async () => (await option.count()) === 0, '', 2000).catch(() => undefined)
  }

  private async selectNative(select: Locator, value: string) {
    if (!(await select.evaluate((el, value) => [...(el as HTMLSelectElement).options].some(o => o.value === value), value)))
      throw new Error(`${select} has no option with the value ${JSON.stringify(value)}`)
    await this.hover(select)
    await select.evaluate(listScript)
    await this.wait(140)
    await this.landed()
    await this.note('select', select)
    await this.press()
    const option = this.page.locator(`${NATIVE_LIST} [data-value=${JSON.stringify(value)}]`)
    // A long list shows the part with the option.
    await option.evaluate(row => {
      const list = row.parentElement!
      list.scrollTop = (row as HTMLElement).offsetTop - list.clientHeight / 2
    })
    await this.wait(260)
    // Not `click()`: the list is fixed to the viewport, so scrolling the page would not bring it nearer.
    const box = await option.boundingBox()
    if (!box) throw new Error(`the list of ${select} did not open`)
    const point = { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 }
    this.keepInShot(point)
    await this.moveTo(point.x, point.y)
    await this.wait(140)
    await this.landed()
    await this.press()
    // Close first, so the frame that shows the new value has no list over it.
    await this.page.evaluate(list => document.querySelector(list)?.remove(), NATIVE_LIST)
    await select.selectOption(value)
    await this.wait(200)
  }

  /**
   * Drags a slider thumb through a list of positions (0..1 along the track), with pauses so each
   * re-render shows.
   */
  async drag(
    slider: Locator,
    stops: number[],
    options: { msPerStop?: number; pause?: number } = {}
  ) {
    await this.until(async () => (await slider.count()) > 0, `${slider} is not on the page`, 30_000)
    const thumb = await firstPresent([this.ui.sliderThumb(slider)], slider)
    const track = await firstPresent([this.ui.sliderTrack(slider)], slider)
    await this.reveal(track)
    const thumbBox = await thumb.boundingBox()
    const trackBox = await track.boundingBox()
    if (!thumbBox || !trackBox) throw new Error('slider has no box')
    const y = thumbBox.y + thumbBox.height / 2
    this.keepInShot({ x: trackBox.x + trackBox.width / 2, y })
    await this.moveTo(thumbBox.x + thumbBox.width / 2, y)
    await this.wait(160)
    await this.landed()
    await this.note('drag', track)
    // Every step of a drag re-renders; pace the drag as planned however long the renders take.
    await this.animate(async () => {
      let planned = 0
      await this.page.mouse.down()
      for (const stop of stops) {
        const x = trackBox.x + trackBox.width * Math.min(Math.max(stop, 0), 1)
        planned += await this.moveTo(x, y, options.msPerStop ?? 800)
        await this.wait(options.pause ?? 260)
        planned += options.pause ?? 260
      }
      await this.page.mouse.up()
      return planned / 1000
    })
  }

  /**
   * Picks up `source` and drops it on `target` (an element, or a viewport point): a card to another column, a row
   * to a new place in its list, a node on a canvas. Works with native drag and drop and with pointer events.
   * `grab` is where on the source the cursor takes hold and `ax`, `ay` where on the target it lets go, both 0..1
   * (default the middle; `ay: 0.9` drops near the target's bottom). The target is measured before the drag, or
   * after scrolling to it with the source in hand when it is out of view.
   */
  async dragTo(
    source: Locator,
    target: Locator | { x: number; y: number },
    options: {
      grab?: { ax?: number; ay?: number }
      ax?: number
      ay?: number
      ms?: number
      pause?: number
    } = {}
  ) {
    const pause = options.pause ?? 260
    const place = async () => {
      if ('x' in target) return target
      const box = await target.boundingBox()
      if (!box) throw new Error(`dragTo: ${target} has no box`)
      return { x: box.x + box.width * (options.ax ?? 0.5), y: box.y + box.height * (options.ay ?? 0.5) }
    }
    const inView = (point: { x: number; y: number }) =>
      point.x >= 0 && point.y >= 0 && point.x < this.viewport.width && point.y < this.viewport.height
    if (!('x' in target)) await this.visible(target)
    await this.hover(source, options.grab)
    await this.wait(160)
    await this.landed()
    await this.note('drag', source)
    let point = await place()
    // The page re-renders all along a drag; pace it as planned however long that takes.
    await this.animate(async () => {
      const begin = this.now()
      await this.page.mouse.down()
      await this.wait(140)
      let planned = 140 + pause
      if (!inView(point) && !('x' in target)) {
        await this.reveal(target, options.ay)
        planned += (this.now() - begin) * 1000 - 140
        point = await place()
      }
      if (!inView(point))
        throw new Error(`dragTo: the drop point (${point.x.toFixed()}, ${point.y.toFixed()}) is out of view`)
      this.keepInShot(point)
      planned += await this.moveTo(point.x, point.y, options.ms ?? 900)
      await this.wait(pause)
      await this.page.mouse.up()
      return planned / 1000
    })
    await this.putDown()
  }

  /**
   * Drops files from the desktop on `target`: the cursor goes to the nearer side of the shot, the files slide in to it
   * from outside, shown as a chip with the first file's name, and it carries them to the target. `files` are paths, from the folder evertake runs in; the page
   * gets the real files.
   */
  async dropFiles(
    target: Locator,
    files: string | string[],
    options: { ax?: number; ay?: number; ms?: number; pause?: number } = {}
  ) {
    const paths = [files].flat().map(file => resolve(file))
    if (!paths.length) throw new Error('dropFiles: no files')
    for (const path of paths) if (!existsSync(path)) throw new Error(`dropFiles: no file at ${path}`)
    const point = await this.center(target, options.ax, options.ay)
    this.keepInShot(point)
    // The side of the shot the camera ends on, the whole arrow in view.
    const shot = shotRect(this.camera, this.viewport)
    const side = this.x < (shot.left + shot.right) / 2 ? 'left' : 'right'
    const inset = (shot.right - shot.left) * 0.04
    const edge = side === 'left' ? shot.left + inset : shot.right - inset - 20
    const y = Math.min(Math.max((this.y + point.y) / 2, shot.top + inset), shot.bottom - inset - 20)
    await this.moveTo(edge, y, 600)
    await this.page.evaluate(
      ([names, from]) =>
        (window as unknown as { __demoCarry: CarryControl }).__demoCarry.files(names, from),
      [paths.map(path => basename(path)), side] as const
    )
    await this.hold(FILE_SLIDE_MS + 60)
    this.files = { paths, entered: false }
    const pause = options.pause ?? 260
    await this.animate(async () => {
      const ms = await this.moveTo(point.x, point.y, options.ms ?? 1000)
      await this.wait(pause)
      return (ms + pause) / 1000
    })
    await this.dragFiles('drop')
    this.beats.push({ time: this.now(), what: `drop files on ${target}` })
    this.files = undefined
    await this.putDown()
    await this.page.mouse.move(this.x, this.y)
  }

  /** Takes the dragged picture away, for a page that swallowed the events that end a drag. */
  private putDown() {
    return this.page.evaluate(() =>
      (window as unknown as { __demoCarry?: CarryControl }).__demoCarry?.drop()
    )
  }

  /** The slider with that accessible name (its label). */
  slider(name: RegExp | string) {
    return this.page.getByRole('slider', { name })
  }

  /** The track of a slider: the element a spec mark around a slider goes on. */
  track(slider: Locator) {
    return this.ui.sliderTrack(slider)
  }

  // ---------- Captions and spec marks ----------

  /**
   * Starts a beat's caption card: a title and an optional detail line ("shift 0 → 1"), in a band under the
   * video or as a lower third over it (`captions.place`), in screen space (camera moves don't move it). It
   * lasts until the next `caption()`, or `caption()` with no title, or the end of the video, and fades in and
   * out. Two lines at most. A card stays up for as long as it takes to read: when the script goes on sooner, the next
   * beat waits.
   */
  caption(title?: string, detail?: string) {
    if (this.captionOptions === false && title)
      throw new Error(
        "caption() is not available here: a comparison's cards are the scene's `captions`"
      )
    const start = this.endCard(this.captions[this.captions.length - 1])
    if (!title) return
    this.captions.push({ start, title, detail })
    this.beats.push({ time: start, what: `caption "${title}"` })
  }

  /**
   * Points at a piece of UI: a dot on the target, a straight line out from it, and `text` in a bubble at the end
   * of the line. The dot sits on the middle of the target's `edge` (default `top`), or at `at` (page pixels from
   * the box's top left, for a text baseline). The bubble goes on that side, or the other when it doesn't fit,
   * slid inside the shot and never over the target. Waits for the camera to land first, and is sized for that
   * shot. Replaces the previous annotation; `annotate()` with no target clears it. Two lines at most. Measure
   * once: call it when the target has stopped moving.
   */
  async annotate(
    target?: Locator,
    text?: string,
    options: { edge?: AnnotationEdge; at?: { x: number; y: number } } = {}
  ) {
    if (this.captionOptions === false && text)
      throw new Error('annotate() is not available in a comparison: its sides play the same script')
    await this.page.evaluate(annotationScript(this.motion.ease.css))
    this.endCard(this.notes[this.notes.length - 1])
    await this.read()
    if (!target || !text) {
      await this.page.evaluate(() =>
        (window as unknown as { __demoNoteClear: () => void }).__demoNoteClear()
      )
      return
    }
    // Let the camera land, at full length, so the note is sized for the shot it appears in.
    await this.landed()
    const box = await target.boundingBox()
    if (!box) throw new Error(`annotate: "${text}" has no target on screen`)
    const k = annotationScale(this.viewport.width, this.camera.zoom)
    const sizes = Object.fromEntries(
      Object.entries(ANNOTATION_SIZES).map(([key, value]) => [key, value * k])
    ) as { [K in keyof typeof ANNOTATION_SIZES]: number }
    const measured = await this.page.evaluate(
      ([value, s]) =>
        (
          window as unknown as {
            __demoNoteMeasure: (
              a: string,
              b: unknown
            ) => { width: number; height: number; lines: number }
          }
        ).__demoNoteMeasure(value, s),
      [text, sizes] as const
    )
    if (measured.lines > 2)
      throw new Error(`annotate: "${text}" runs to ${measured.lines} lines; keep it to two`)
    const width = this.viewport.width / this.camera.zoom
    const height = this.viewport.height / this.camera.zoom
    const edge = options.edge ?? 'top'
    const layout = annotationLayout({
      anchor: annotationAnchor(box, edge, options.at),
      target: box,
      bubble: measured,
      shot: {
        x: this.camera.cx * this.viewport.width - width / 2,
        y: this.camera.cy * this.viewport.height - height / 2,
        width,
        height,
      },
      edge,
      line: sizes.line,
      gap: sizes.gap,
      inset: sizes.inset,
      corner: sizes.radius + 6 * k,
    })
    await this.page.evaluate(
      ([value, s, l]) =>
        (
          window as unknown as { __demoNoteShow: (a: string, b: unknown, c: unknown) => void }
        ).__demoNoteShow(value, s, l),
      [text, sizes, layout] as const
    )
    this.notes.push({ start: this.now(), title: text })
    this.beats.push({ time: this.now(), what: `annotate "${text}"` })
  }

  /**
   * Draws spec marks on a target: a dashed box, hairline guides across the frame at its edges (`guides`,
   * default true) and a mono `label` such as "shift 0 → 1". Marks stay until `unmark()`.
   */
  async mark(target: Locator, label: string, options: { guides?: boolean } = {}) {
    const id = `m${(this.specCount += 1)}`
    await this.visible(target)
    await this.page.evaluate(specScript(this.motion.ease.css))
    await target.evaluate((el, value) => el.setAttribute('data-demo-spec', value), id)
    await this.page.evaluate(
      ([value, text, guides]) =>
        (
          window as unknown as { __demoSpecAdd: (a: string, b: string, c: boolean) => void }
        ).__demoSpecAdd(value, text, guides),
      [id, label, options.guides ?? true] as const
    )
  }

  /** Fades out every spec mark. */
  async unmark() {
    await this.page.evaluate(() =>
      (window as unknown as { __demoSpecClear?: () => void }).__demoSpecClear?.()
    )
  }

  private get captionPlace() {
    return (this.captionOptions || {}).place ?? 'band'
  }

  private get captionTheme() {
    return (this.captionOptions || {}).theme ?? 'dark'
  }

  /** Draws each caption card to a PNG in the browser (so CJK and the UI fonts just work). */
  private async renderCaptions() {
    const files = await renderCaptionCards(this.page.context(), this.captions, {
      dir: this.frameDir,
      width: this.viewport.width,
      height: bandHeight(this.viewport.height),
      place: this.captionPlace,
      theme: this.captionTheme,
    })
    files.forEach((file, i) => (this.captions[i].file = file))
  }

  // ---------- Camera ----------

  /**
   * Moves the camera onto a target: a locator, a selector or a viewport point. `shot` says how close; the movement style has the zoom for
   * it, and a target too big for that gets a wider shot, so it is never cut off. A number is an exact zoom with no such
   * check, for a shot no name gives; `verifyMotion` flags it.
   */
  async focus(to: Locator | string | { x: number; y: number }, shot: ShotName | number = 'close') {
    const target = typeof to === 'string' ? this.page.locator(to).first() : to
    let point: { x: number; y: number }
    let area = { width: 0, height: 0 }
    if ('x' in target) point = target
    else {
      await this.visible(target)
      const box = await target.boundingBox()
      if (!box) throw new Error('camera target has no box')
      point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      area = box
    }
    const zoom = typeof shot === 'number' ? shot : shotZoom(this.movement, shot, area, this.viewport)
    this.cameraTo(zoom, point.x / this.viewport.width, point.y / this.viewport.height)
  }

  /** Back to the full frame. One standard move. */
  wide() {
    this.cameraTo(1, 0.5, 0.5)
  }

  /**
   * Frames the union of some page regions, measured live so the shot follows the layout. A part counts on both
   * axes, or only on one (a full-height side panel widens the shot but must not stop the push-in). `shot` is the
   * closest it gets (default `medium`); regions too big for that get a wider one. With `pad` or `max` in its place, the
   * zoom is exactly what fits, up to `max` (default 2.4); `verifyMotion` flags that.
   */
  async frame(parts: (string | FramePart)[], shot: ShotName | { pad?: number; max?: number } = 'medium') {
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity
    const regions = parts.map(raw => {
      const part = typeof raw === 'string' ? { at: raw } : raw
      return { ...part, target: this.page.locator(part.at).first() }
    })
    // Right after a click the page the parts are on may not be there yet.
    const there = async () => (await Promise.all(regions.map(({ target }) => target.isVisible()))).some(Boolean)
    await this.until(there, `frame: none of ${regions.map(({ at }) => at).join(', ')} is on the page`)
    for (const part of regions) {
      const box = (await part.target.isVisible()) ? await part.target.boundingBox() : null
      if (!box) {
        console.warn(`! frame: ${part.at} is not on the page, left out of the shot`)
        continue
      }
      if (part.axis !== 'y') {
        x0 = Math.min(x0, box.x)
        x1 = Math.max(x1, box.x + box.width)
      }
      if (part.axis !== 'x') {
        y0 = Math.min(y0, box.y)
        y1 = Math.max(y1, box.y + box.height)
      }
    }
    if (![x0, x1, y0, y1].every(Number.isFinite)) return this.wide()
    if (typeof shot === 'string') {
      const zoom = shotZoom(this.movement, shot, { width: x1 - x0, height: y1 - y0 }, this.viewport)
      return this.focus({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, zoom)
    }
    const pad = shot.pad ?? 28
    x0 = Math.max(0, x0 - pad)
    x1 = Math.min(this.viewport.width, x1 + pad)
    y0 = Math.max(0, y0 - pad)
    y1 = Math.min(this.viewport.height, y1 + pad)
    const zoom = Math.min(
      shot.max ?? 2.4,
      Math.max(1, Math.min(this.viewport.width / (x1 - x0), this.viewport.height / (y1 - y0)))
    )
    if (zoom < 1.04) return this.wide()
    return this.focus({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, zoom)
  }

  private shotName() {
    return this.camera.zoom > 1.001 ? `${this.camera.zoom.toFixed(2)}×` : 'full page'
  }

  /** Queues a move. The camera first stays `dwell` seconds on the shot it is on; a re-aim to follow the cursor doesn't wait. */
  private cameraTo(zoom: number, cx: number, cy: number, dwell = this.movement.dwell) {
    // Keep the crop inside the frame so the edges never show.
    const inside = settle({ zoom, cx, cy })
    const shot = this.stepped ? onPixels(inside, this.captureWidth, this.viewport) : inside
    // Already there (the encoder drops such a move too), so nothing waits for it.
    if (Math.abs(shot.zoom - this.camera.zoom) + Math.abs(shot.cx - this.camera.cx) + Math.abs(shot.cy - this.camera.cy) < 1e-3) {
      // Asked for by the script, and maybe not what it expected: no closer shot shows all of the target.
      if (dwell > 0) this.beats.push({ time: this.now(), what: `camera stays, ${this.shotName()}` })
      return
    }
    // Point to point: a new move waits for the previous one to land.
    const last = this.moves[this.moves.length - 1]
    const start = Math.max(this.now(), this.readUntil, last ? last.start + this.motion.seconds + dwell : 0)
    this.moves.push({ start, ...shot })
    this.camera = shot
    this.beats.push({
      time: start + this.motion.seconds,
      what: `camera lands, ${this.shotName()}`,
    })
  }

  // ---------- Output ----------

  async stop() {
    await this.nudge()
    await this.wait(200)
    this.endCard(this.captions[this.captions.length - 1])
    this.endCard(this.notes[this.notes.length - 1])
    await this.read()
    if (this.stepped) await this.landed()
    if (!this.stepped) {
      const ages = await this.takePresses()
      this.presses.push(...ages.map(age => this.now() - age))
    }
    this.stopping = true
    await this.capturing
    // The page's clock stays stopped: with no limit on its frame rate, an animation would run the cores the encoder needs.
    await Promise.all(this.writes)
    await this.cdp?.detach().catch(() => undefined)
    const end = this.now()
    if (process.env.DEMO_DEBUG)
      console.log(`stepped: ${this.frameIndex} frames, ${JSON.stringify(this.timing)}`)
    return end
  }

  /**
   * Maps capture time to video time. `hold()` and `animate()` stretches keep their set speed; any other gap
   * between frames is the page busy rendering (the cursor freezes too) and is squeezed to `maxStall`, so the
   * video shows the result, not the wait.
   */
  private timewarp(frames: { time: number }[]) {
    // The stepped clock has no stalls to squeeze: a frame's time is its time in the video.
    if (this.stepped) return (t: number) => t - frames[0].time
    const MAX_STALL = this.maxStall
    const capture = [frames[0].time]
    const output = [0]
    for (let i = 1; i < frames.length; i += 1) {
      const a = frames[i - 1].time
      const b = frames[i].time
      let covered = 0
      let timed = 0
      for (const segment of this.segments) {
        const overlap = Math.max(0, Math.min(b, segment.end) - Math.max(a, segment.start))
        covered += overlap
        timed += overlap * segment.scale
      }
      const gap = b - a
      capture.push(b)
      output.push(output[i - 1] + timed + Math.min(Math.max(gap - covered, 0), MAX_STALL))
    }
    return (t: number) => {
      if (t <= capture[0]) return output[0] + (t - capture[0])
      const last = capture.length - 1
      if (t >= capture[last]) return output[last] + (t - capture[last])
      let lo = 0
      let hi = last
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (capture[mid] <= t) lo = mid
        else hi = mid
      }
      const span = capture[hi] - capture[lo]
      return output[lo] + (span > 0 ? ((t - capture[lo]) / span) * (output[hi] - output[lo]) : 0)
    }
  }

  /**
   * Cuts the frames filmed while the camera moved to what it shows, one picture per video frame, so every picture the
   * encoder gets is the finished content. The filter works out each frame on one core, so several ffmpegs share the moves.
   */
  private async cutMoves(
    frames: { file: string; time: number; moving?: boolean }[],
    legs: CameraLeg[],
    size: { width: number; height: number }
  ) {
    const fps = this.fps / this.every
    const jobs = legs.flatMap((leg, i) => {
      const first = Math.floor((leg.start + 1e-6) * fps) + 1
      const last = Math.ceil((leg.start + leg.duration - 1e-6) * fps) - 1
      const parts = Math.ceil((last - first + 1) / CUT_FRAMES)
      return Array.from({ length: parts }, (_, part) => {
        const from = first + part * CUT_FRAMES
        return { leg, name: `move-${i}-${part}`, from, count: Math.min(CUT_FRAMES, last - from + 1) }
      })
    })
    const cuts: { file: string; time: number }[] = []
    const work = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { leg, name, from, count } = job
        const path = (suffix: string) => join(this.frameDir, `${name}${suffix}`)
        const filmed: string[] = []
        for (let n = 0; n < count; n += 1) {
          const time = (from + n) / fps
          filmed.push(`file '${frames.findLast(frame => frame.time <= time + 1e-6)!.file}'\noption framerate ${fps}`)
          cuts.push({ file: path(`-${String(n + 1).padStart(4, '0')}.jpg`), time })
        }
        writeFileSync(path('.txt'), filmed.join('\n'))
        writeFileSync(
          path('.filter'),
          `[0:v]${cameraFilter([leg], fps, this.motion, from)},scale=${size.width}:${size.height}:flags=lanczos[v]`
        )
        await promisify(execFile)('ffmpeg', [
          ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path('.txt')],
          ...[installedFilterFileOption(), path('.filter'), '-map', '[v]', '-fps_mode', 'passthrough'],
          ...['-qmin', '1', '-q:v', '1', path('-%04d.jpg')],
        ])
      }
    }
    await Promise.all(Array.from({ length: availableParallelism() }, work))
    return [...frames.filter(frame => !frame.moving), ...cuts].sort((a, b) => a.time - b.time)
  }

  /**
   * Writes an H.264 MP4 (and a JPEG cover). Returns the video length in seconds.
   *
   * The captures are resampled to a constant 1 / fps clock, then each frame is cut through the camera with the
   * ffmpeg `perspective` filter: the shot from `cameraAt` becomes four sub-pixel source corners, evaluated per
   * frame on that clock, and the result is downscaled with Lanczos. (`zoompan` snapped the crop's position and
   * size to whole source pixels separately, so zoom and pan stepped out of step and shimmered.)
   */
  async encode(outFile: string, endTime: number, options: EncodeOptions = {}) {
    const FPS = this.fps / this.every
    const even = (n: number) => Math.round(n / 2) * 2
    if (this.frames.length === 0) throw new Error('no frames captured')
    // A look sets the captions itself, outside the page; without one they are cards on the page's picture.
    const { look } = options
    if (!look) await this.renderCaptions()
    const hasBand = this.captionPlace === 'band' && this.captions.some(caption => caption.file)
    // The page's height and its caption band's at a width, each rounded to even pixels.
    const heightsAt = (width: number) => ({
      video: even((width * this.viewport.height) / this.viewport.width),
      band: hasBand ? even((bandHeight(this.viewport.height) * width) / this.viewport.width) : 0,
    })
    const outWidth = even(options.width ?? 1920)
    const frame = look ? undefined : resolveFrame(options.frame)
    const set = look
      ? lookLayout(look.look, this.viewport, outWidth, this.captions.length > 0, look.format)
      : undefined
    const stage = { width: outWidth, height: heightsAt(outWidth).video + heightsAt(outWidth).band }
    // With a frame the output keeps that size and the page (and its band) shrinks into the window.
    const layout = frame
      ? frameLayout(frame.style, stage, width => heightsAt(width).video + heightsAt(width).band)
      : undefined
    const contentWidth = set ? set.content.width : layout ? layout.content.width : outWidth
    const size = { width: contentWidth, height: set ? set.content.height : heightsAt(contentWidth).video }
    const frames = [...this.frames].sort((a, b) => a.time - b.time)
    const warp = this.timewarp(frames)
    const times = frames.map(frame => warp(frame.time))
    if (process.env.DEMO_DEBUG)
      for (const seg of this.segments)
        if (seg.scale !== 1)
          console.log(
            `segment ${seg.start.toFixed(2)}–${seg.end.toFixed(2)} -> video ${warp(seg.start).toFixed(2)}–${warp(seg.end).toFixed(2)}`
          )
    const end = Math.max(warp(endTime), times[times.length - 1] + 0.5)
    // In slow motion a press falls between two captures: it shows on the next one.
    const shown = (press: number) =>
      this.stepped ? press : (frames.find(frame => frame.time >= press)?.time ?? press)
    this.clicks = this.presses.map(press => warp(shown(press)))
    const legs = cameraLegs(this.moves, warp, this.motion)
    const cutting = this.stepped && legs.length ? this.cutMoves(frames, legs, size) : undefined
    const lost = this.trail.filter(({ time, x, y }) => {
      const shot = shotRect(cameraAt(legs, warp(time), this.motion), this.viewport)
      return x < shot.left - 1 || x > shot.right + 1 || y < shot.top - 1 || y > shot.bottom + 1
    })
    if (lost.length)
      console.warn(`  the cursor is out of the shot in ${lost.length} frames, first at ${warp(lost[0].time).toFixed(1)} s`)
    this.still = stillStretches(
      [...times, ...this.captions.map(caption => warp(caption.start))],
      legs.map(leg => ({ start: leg.start, end: leg.start + leg.duration })),
      end
    )
    this.pixelWidth = contentWidth / outWidth / this.viewport.width
    const camera = legs.length && !cutting ? `,${cameraFilter(legs, FPS, this.motion)}` : ''
    // Frames come at the scale each shot needed; bring them to one size, the sharpest captured, before the camera
    // cuts them (filters keep running across the size changes: `-reinit_filter 0`).
    const top = Math.max(...frames.map(frame => frame.scale))
    const canvas = `${even(this.viewport.width * top)}:${even(this.viewport.height * top)}`
    const base = `fps=${FPS},${this.stepped ? '' : `scale=${canvas}:flags=lanczos${camera},`}scale=${size.width}:${size.height}:flags=lanczos`
    // Captions: each card a looped still input, faded in and out on its own clock, in a band or over the bottom.
    const timed = this.captions.map(caption => ({
      start: warp(caption.start),
      end: Math.min(caption.end === undefined ? end : warp(caption.end), end),
      title: caption.title,
      detail: caption.detail,
      file: caption.file ?? '',
    }))
    // The scene's last caption lasts as long as the video, which runs on a little after the script.
    const last = timed[timed.length - 1]
    if (look && last && last.end >= warp(endTime) - 0.05) last.end = end
    const cues = look ? [] : timed.filter(cue => cue.file)
    const band = cues.length ? heightsAt(contentWidth).band : 0
    // Keycaps go over the picture and its captions, but clear of the words in a lower third.
    const keys = keyCues(
      this.keys.map(({ caps, start, down, up }) => ({
        caps,
        start: warp(start),
        down: warp(shown(down)),
        up: warp(shown(up)),
      })),
      end
    )
    const output = layout || set ? '[content]' : '[v]'
    const overlay = captionFilter({
      source: '[base]',
      size,
      cues,
      firstInput: 1,
      band,
      bg: CAPTION_THEMES[this.captionTheme].bg,
      end,
      fps: FPS,
      output: keys.length ? '[carded]' : output,
    })
    const chains = [`[0:v]${base}[base]`, ...overlay.chains]
    const inputs = overlay.inputs
    if (keys.length) {
      const lowerThird = cues.length > 0 && !band
      const caps = keyFilter({
        source: '[carded]',
        size,
        cues: keys,
        files: await renderKeyCaps(this.page.context(), keys, {
          dir: this.frameDir,
          size,
          style: options.keys ?? look?.look.keys,
        }),
        firstInput: 1 + cues.length,
        bottom:
          size.height * 0.03 +
          (lowerThird ? (OVERLAY_TEXT_HEIGHT * size.width) / this.viewport.width : 0),
        fps: FPS,
        output: '[keyed]',
      })
      chains.push(...caps.chains, `[keyed]format=yuv420p${output}`)
      inputs.push(...caps.inputs)
    }
    if (frame && layout) {
      const files = await renderFrame(
        this.page.context(),
        { ...frame, url: frame.url ?? barAddress(this.page.url()) },
        layout,
        this.frameDir
      )
      const framed = frameFilter({
        source: '[content]',
        content: layout.content,
        files,
        firstInput: 1 + inputs.filter(arg => arg === '-i').length,
        end,
        fps: FPS,
        output: '[v]',
      })
      chains.push(...framed.chains)
      inputs.push(...framed.inputs)
    }
    if (look && set) {
      const files = await renderLook(this.page.context(), look, set, {
        dir: this.frameDir,
        page: this.viewport,
        cues: timed,
        end,
        fps: FPS,
      })
      const nextInput = () => 1 + inputs.filter(arg => arg === '-i').length
      const framed = frameFilter({
        source: '[content]',
        content: set.content,
        files,
        firstInput: nextInput(),
        end,
        fps: FPS,
        output: files.captions ? '[set]' : '[v]',
      })
      chains.push(...framed.chains)
      inputs.push(...framed.inputs)
      if (files.captions && set.captions) {
        const words = lookCaptionFilter({
          source: '[set]',
          list: files.captions,
          box: set.captions,
          input: nextInput(),
          fps: FPS,
          output: '[v]',
        })
        chains.push(...words.chains)
        inputs.push(...words.inputs)
      }
    }
    const noteCues = this.notes.map(note => ({
      start: warp(note.start),
      end: Math.min(note.end === undefined ? end : warp(note.end), end),
      title: note.title,
    }))
    const spoken = [...timed, ...noteCues].sort((a, b) => a.start - b.start)
    for (const warning of captionWarnings(spoken)) console.warn(`  ${warning}`)
    const audio = clickTrack(
      this.clickSound,
      this.clicks,
      end,
      join(this.frameDir, 'clicks.wav'),
      1 + inputs.filter(arg => arg === '-i').length
    )
    const cut = await cutting
    const pictures = cut ?? frames.map(({ file }, i) => ({ file, time: times[i] }))
    const lines: string[] = []
    for (let i = 0; i < pictures.length; i += 1) {
      const next = i + 1 < pictures.length ? pictures[i + 1].time : end
      lines.push(
        `file '${pictures[i].file}'`,
        // A still image's timestamps are on its demuxer's clock, 1/25 s unless told otherwise: that rounded
        // every frame to 40 ms steps and the fps filter then dropped most of them. 1/6000 s holds a 60 fps grid exactly.
        'option framerate 6000',
        `duration ${Math.max(next - pictures[i].time, 0.001).toFixed(6)}`
      )
    }
    lines.push(`file '${pictures[pictures.length - 1].file}'`, 'option framerate 6000')
    const list = join(this.frameDir, 'list.txt')
    writeFileSync(list, lines.join('\n'))
    const filterFile = join(this.frameDir, 'filter.txt')
    writeFileSync(filterFile, chains.join(';\n'))
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-reinit_filter',
        '0',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        list,
        ...inputs,
        ...audio.inputs,
        installedFilterFileOption(),
        filterFile,
        '-map',
        '[v]',
        ...audio.output,
        '-c:v',
        'libx264',
        '-preset',
        options.preset ?? 'slow',
        '-crf',
        String(options.crf ?? 18),
        '-tune',
        'animation',
        '-movflags',
        '+faststart',
        // The concat list repeats the last frame; ffmpeg 9 holds that repeat for its full duration too.
        '-t',
        end.toFixed(3),
        outFile,
      ],
      { stdio: 'inherit' }
    )
    writeSrt(outFile, spoken)
    const cover = outFile.replace(/\.mp4$/, '.jpg')
    if ((options.cover ?? true) && (spoken.length || layout || set))
      // The cover shows the last card and the frame too, so take it from the video.
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-sseof',
          '-0.1',
          '-i',
          outFile,
          '-frames:v',
          '1',
          '-q:v',
          '2',
          cover,
        ],
        {
          stdio: 'inherit',
        }
      )
    else if (options.cover ?? true) copyFileSync(frames[frames.length - 1].file, cover)
    return end
  }
}
