import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { CDPSession, Frame, Locator, Page } from 'playwright'
import {
  ANNOTATION_SIZES,
  type AnnotationEdge,
  annotationAnchor,
  annotationLayout,
  annotationScale,
  annotationScript,
  type NoteSizes,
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
  sameShot,
  settle,
  type Shot,
  shotRect,
  WIDE,
} from './camera.ts'
import {
  addCaptions,
  bandHeight,
  CAPTION_THEMES,
  type CaptionOptions,
  captionWarnings,
  OVERLAY_TEXT_HEIGHT,
  readingSeconds,
  renderCaptionCards,
  writeSrt,
} from './captions.ts'
import { carryScript, FILE_SLIDE_MS } from './carry.ts'
import { clockScript, framesFor } from './clock.ts'
import { cursorScript, type CursorOptions, type CursorStyle } from './cursor.ts'
import { type Beat, type Pressed, stillStretches } from './draft.ts'
import { type Box, clamp, even, type Point, pointIn, type Size } from './draw.ts'
import { coverOf, ffmpegFilter, Graph, writeCover, writePictureList } from './ffmpeg.ts'
import { addFrame, type FrameOptions, type FrameStyle, barAddress, frameLayout, renderFrame, resolveFrame } from './frame.ts'
import { addKeyCaps, KEY_LINGER, type KeyPress, keyCaps, keyCues, parseKeys, renderKeyCaps, type KeyStyle } from './keys.ts'
import { layerScript } from './layer.ts'
import { addLookCaptions, lookLayout, renderLook, type ResolvedLook } from './look.ts'
import { type CameraMotion, DEFAULT_MOTION } from './motion.ts'
import { type Movement, resolveMovement, type ShotName, shotZoom } from './movement.ts'
import { listScript, NATIVE_LIST } from './native-select.ts'
import { revealDelta, revealTarget, scrollScript, wheelMoved, wheelSteps } from './reveal.ts'
import { checkSound, type ClickSound, type SoundCue, type SoundOptions, type Sounds, soundScript, soundTrack } from './sound.ts'
import { quickenVideos, videosReady } from './seekable.ts'
import { specScript } from './spec.ts'
import { transitionScript } from './transition.ts'
import { videoScript } from './video.ts'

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
  cursor?: Point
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
  /** The project's sounds by name, for `sound()` and the page's `evertake.sound()`, beside the built-in ones. */
  sounds?: Sounds
  /** Whether the browser can show view transitions: not without a frame rate limit (`launchOptions`). Default true. */
  viewTransitions?: boolean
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
  cursor?: Point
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

/** Everything a filmed page needs, in the order it goes in. Each one does nothing where it already is. */
const pageScripts = (motion: CameraMotion, pointer?: CursorStyle | CursorOptions, viewTransitions = true) => [
  videoScript,
  transitionScript(viewTransitions),
  timeScript,
  clockScript,
  layerScript,
  cursorScript(motion.ease.css, pointer),
  carryScript,
  scrollScript,
  soundScript,
]

/** A sound the page asked for, at a time on its clock. `page` tells one document's clock from the next one's. */
type PageSound = { name: string; options?: SoundOptions | null; at: number; page: number }

/** A caption card for one beat, on the screencast clock. */
type Caption = { start: number; end?: number; title: string; detail?: string }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** How many frames of a camera move one ffmpeg cuts. */
const CUT_FRAMES = 12

/** What Chromium is asked for a picture with. The whole viewport, without a clip. */
type Picture = {
  format: 'jpeg'
  quality: number
  optimizeForSpeed: boolean
  clip?: { x: number; y: number; width: number; height: number; scale: number }
}

/** How long `until()` waits for work outside the page's clock before it films, in real milliseconds. */
const REAL_WORK_MS = 1000

/** How long `reveal` waits, in real milliseconds, for a wheel's scroll to land before it films the frame. */
const SCROLL_SETTLE_MS = 300

/** How long after its last scroll the page counts as scrolling, and a press may take to start one, in seconds. */
const SCROLL_GAP = 0.05

/** How long a camera move waits for a page that keeps scrolling, in seconds. */
const SCROLL_WAIT = 1.5

/** How many wheel steps in a row may move nothing before `reveal` ends the gesture. */
const STILL_STEPS = 4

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
  /** Whether a view transition is changing the page: it draws nothing, and takes no mouse events either. */
  private frozen = false
  /** Whether the page has yet to hear where the cursor is, because of that. */
  private unheard = false
  /** Whether `moveTo` is placing the cursor. */
  private moving = false
  private x = 0
  private y = 0
  private moves: CameraMove[] = []
  /** Stretches of capture time with a fixed playback speed: `hold()` (1x) and `animate()` (retimed). */
  private segments: { start: number; end: number; scale: number }[] = []
  private camera = WIDE
  private captions: Caption[] = []
  /** Annotations, for the reading-time check and the SRT (they are drawn in the page, not at encode). */
  private notes: Caption[] = []
  private specCount = 0
  /** Mouse presses on the scene clock: on the stepped clock, the time of the first frame that shows each. */
  private presses: number[] = []
  /** Sounds on the scene clock, each at the first frame that shows what it goes with. */
  private sounded: SoundCue[] = []
  /** What the page asked for since the last frame. */
  private asked: PageSound[] = []
  private soundError?: unknown
  /** `key()` presses on the scene clock. */
  private keys: KeyPress[] = []
  /** Files on their way in from the desktop: while set, the cursor sends the page drag events, not mouse events. */
  private files?: { paths: string[]; entered: boolean }
  /** When each mouse press shows, in video seconds. Set by `encode()`. */
  clicks: number[] = []
  /** The sounds, in video seconds. Set by `encode()`. */
  cues: SoundCue[] = []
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
  /** When the page last got a press or a key, on the scene clock. */
  private actedAt = -Infinity
  /** How long the next camera move has waited for the page to stop scrolling. */
  private heldBack = 0
  /** When the last step began, in real milliseconds, and whether something scrolled in it, or could have begun to. */
  private steppedAt = 0
  private paced = false
  /** When the page scrolled under a moving camera: zoom and position are out of step there. */
  readonly slips: number[] = []
  readonly page: Page
  readonly viewport: Size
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
  private sounds?: Sounds
  private pointer?: CursorStyle | CursorOptions
  private viewTransitions: boolean

  constructor(page: Page, workDir: string, options: DirectorOptions = {}) {
    this.page = page
    this.fps = options.fps ?? 60
    this.stepped = (options.clock ?? 'frames') === 'frames'
    this.every = this.stepped ? (options.every ?? 1) : 1
    this.slowmo = this.stepped ? 1 : Math.max(1, options.slowmo ?? 4)
    this.pointer = options.pointer
    this.viewTransitions = options.viewTransitions ?? true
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
    this.sounds = options.sounds
    this.captureWidth = options.capture?.width ?? 1920
    this.maxScale = options.capture?.maxScale ?? 3
  }

  /**
   * Installs the cursor and the slow-motion clock in every document the page opens. Call before the scene's
   * `setup`, with the same `pointer` as the director. `copyVideos` makes the
   * page's videos quick to seek in, for the stepped clock in a browser without a GPU (`seekable.ts`). `viewTransitions`
   * is the director's option.
   */
  static async prepare(
    page: Page,
    motion: CameraMotion = DEFAULT_MOTION,
    pointer?: CursorStyle | CursorOptions,
    copyVideos = false,
    viewTransitions = true
  ) {
    if (copyVideos) await quickenVideos(page)
    for (const script of pageScripts(motion, pointer, viewTransitions)) await page.addInitScript(script)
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
    await this.put(this.inShot({ x: this.x, y: this.y }, rest))
  }

  /** Whether the page, or a large panel in it, is scrolling. */
  private scrolling() {
    return this.page.evaluate(gap => performance.now() - window.__demoScrolledAt < gap, SCROLL_GAP * 1000).catch(() => false)
  }

  /**
   * Waits, filming, for a scroll the page does by itself to end, such as a smooth one after a click on a link: a target
   * is measured where it stays, and the camera doesn't move on top of the scroll.
   */
  private async scrollEnded() {
    for (const begin = this.now(); this.now() - begin < SCROLL_WAIT; ) {
      if (this.now() >= this.actedAt + SCROLL_GAP && !(await this.scrolling())) return
      if (this.stepped) await this.step()
      else await this.wait(1000 / this.fps)
    }
  }

  /** For each frame filmed while something scrolls: camera moves that have not begun wait, and one under way is noted. */
  private holdCamera(frame: number) {
    const now = this.now()
    const next = this.moves.findIndex(move => move.start >= now - frame - 1e-6)
    const from = next < 0 ? undefined : this.moves[next].start
    if (from !== undefined && from <= now && this.heldBack < SCROLL_WAIT) {
      const late = now + 1e-6 - from
      this.heldBack += late
      for (const move of this.moves.slice(next)) move.start += late
      for (const beat of this.beats) if (beat.camera && beat.time >= from + this.motion.seconds - 1e-6) beat.time += late
      return
    }
    const { legs, now: at } = this.cameraNow()
    if (legs.some(leg => at > leg.start + 1e-6 && at < leg.start + leg.duration - 1e-6)) this.slips.push(now)
  }

  /** The stepped clock: moves the page on one frame, then films it. */
  private async step(ms = 1000 / this.fps) {
    const t0 = performance.now()
    // The browser scrolls smoothly in real time, whatever the page's clock says. A frame filmed sooner than that would
    // stretch the scroll, and a draft films many times faster.
    if (this.paced) await sleep(this.steppedAt + ms - t0)
    this.steppedAt = performance.now()
    if (ms > 0) await this.goAlong()
    await videosReady(this.page)
    const advance = () => this.page.evaluate(
      async ([ms, x, y, gap]) => {
        window.__demoCursorAt?.(x, y)
        const stuck = await window.__demoVideos.advance(ms)
        const offset = window.__demoClock.advance(ms)
        await window.__demoVideos.settled()
        const transition = await window.__demoTransitions.settled()
        const pressed = Boolean(window.__demoPresses?.length)
        window.__demoPresses = []
        const down = Boolean(window.__demoLayer.querySelector('#demo-cursor[data-down]'))
        const clock = { now: performance.now(), page: performance.timeOrigin }
        return { offset, pressed, down, clock, stuck, transition, scrolling: clock.now - window.__demoScrolledAt < gap }
      },
      [ms, this.x, this.y, SCROLL_GAP * 1000] as const
    )
    // A click that opens another page can take this one away mid-step: the frame is then the new page's.
    const { offset, pressed, down, clock, stuck, transition, scrolling } = await advance().catch(async (error: unknown) => {
      if (!/context was destroyed|navigation|Cannot find context/i.test(String(error))) throw error
      await this.page.waitForLoadState('domcontentloaded')
      return advance()
    })
    if (transition.skipped)
      throw new Error(
        'the page started a view transition (document.startViewTransition), which Chromium can only draw with ' +
          '`viewTransitions: true` in demo.config.ts'
      )
    this.down = down
    this.frozen = transition.frozen
    if (this.unheard && !this.frozen) await this.point()
    for (const src of stuck)
      console.warn(`! this video plays in real time, because it can't seek (its server has to answer range requests): ${src}`)
    if (ms > 0) {
      this.frameIndex += 1
      this.elapsed = Math.max(this.elapsed, (this.frameIndex * 1000) / this.fps)
      this.trail.push({ time: this.now(), x: this.x, y: this.y })
      // The frame about to be filmed is the first to show the press.
      if (pressed) this.presses.push(this.now())
      this.takeSounds(clock)
      if (scrolling) this.holdCamera(1 / this.fps)
      else this.heldBack = 0
    }
    // And a change that waits for the network takes as long as it does, not as many frames as fit in.
    this.paced = this.frozen || scrolling || this.now() < this.actedAt + SCROLL_GAP
    const t1 = performance.now()
    // While a view transition changes the page nothing can be drawn: the last picture stays.
    if (!this.frozen)
      await this.shoot({ ...offset, busy: offset.busy || transition.running }, this.frameIndex % this.every === 0)
    this.timing.advance += t1 - t0
    this.timing.shoot += performance.now() - t1
  }

  /**
   * One frame on the stepped clock. While the camera rests, only the shot is rendered, at the size it has in the video:
   * a screenshot takes as long as it has pixels. While it moves, the whole page is, as sharp as the closer of the two
   * shots needs, for `encode()` to cut. A frame that isn't filmed still sets the page to its scale: a layer that is made
   * there keeps the scale it was first drawn at.
   */
  private async shoot(offset: Point & { busy: boolean }, film: boolean) {
    const { legs, now } = this.cameraNow()
    const leg = legs.findLast(leg => leg.start < now - 1e-6)
    const moving = Boolean(leg && now < leg.start + leg.duration - 1e-6)
    const zoom = leg ? Math.max(moving ? leg.from.zoom : 0, leg.to.zoom) : 1
    const scale = Math.min(moving ? this.maxScale : Infinity, (this.captureWidth / this.viewport.width) * zoom)
    const options = this.shotOptions(offset, scale, moving || !leg ? WIDE : leg.to)
    const t = performance.now()
    // The page is kept at the clip's scale between screenshots: one that changes the scale and back draws from whatever
    // tiles are ready, which on a busy machine differ from run to run by a few pixels at an edge.
    const view = JSON.stringify(options.clip)
    const changed = view !== this.lastClip
    if (changed) await this.setMetrics(options.clip)
    this.lastClip = view
    if (offset.busy || changed) this.rested = 0
    if (!film) return
    // A page at rest looks as it did, so it is not asked again, but for a look now and then: something its clock doesn't
    // know of (a worker, a web component that heard from the network) may have changed it.
    this.rested += 1
    if (this.rested > 2 && this.rested % LOOK_AGAIN) return
    const capture = async () => (await this.screenshot(options)).data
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
    this.keep(data, this.now(), scale, moving)
  }

  /** A screenshot of `shot`, in a page scrolled to `offset`. */
  private shotOptions(offset: Point, scale: number, shot: Shot) {
    const { left, top, right, bottom } = shotRect(shot, this.viewport)
    const clip = { x: offset.x + left, y: offset.y + top, width: right - left, height: bottom - top, scale: scale / this.pixelRatio }
    return { format: 'jpeg', quality: 92, optimizeForSpeed: true, clip } as const
  }

  /** Keeps a frame, unless it is like the last one: that one is then held (its time is that of its first showing). */
  private keep(data: string, time: number, scale: number, moving = false) {
    if (data === this.lastShot) return
    this.lastShot = data
    const file = join(this.frameDir, `${String(this.frames.length).padStart(5, '0')}.jpg`)
    this.frames.push({ file, time, scale, moving })
    this.writes.push(writeFile(file, Buffer.from(data, 'base64')))
  }

  private setMetrics(viewport?: ReturnType<Director['shotOptions']>['clip']) {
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
  private async screenshot(options: Picture): Promise<{ data: string }> {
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
    for (const script of pageScripts(this.motion, this.pointer, this.viewTransitions)) await this.page.evaluate(script)
    await this.page.mouse.move(this.x, this.y)
    this.sideways = await this.page.evaluate(() => {
      const root = document.documentElement
      const cut = [root, document.body].some(el => /hidden|clip/.test(getComputedStyle(el).overflowX))
      return cut ? 0 : root.scrollWidth - root.clientWidth
    })
    this.presses = []
    await this.takePresses() // the clicks `setup` made
    // Nor do the view transitions it started count: nobody films them.
    await this.page.evaluate(() => window.__demoTransitions.settled())
    // From here on the page's sounds count. A call reaches the director even from a page that a click is taking away.
    await this.page.exposeFunction('__demoSound', (sound: PageSound) => {
      this.asked.push(sound)
      if (this.stepped || this.stopping) return
      // In real time it belongs to now. A wrong name can't be thrown to the page: `stop()` does.
      try {
        this.takeSounds()
      } catch (error) {
        this.soundError ??= error
      }
    })
    this.cdp = await this.page.context().newCDPSession(this.page)
    // A screenshot drops the pixel ratio that another session set (Playwright's), so a canvas drew at 1x from the first
    // frame on. Set by the session that takes the screenshots, it stays.
    this.pixelRatio = await this.page.evaluate(() => window.devicePixelRatio)
    await this.setMetrics()
    await this.cdp.send('Animation.enable')
    if (this.stepped) {
      // Freeze the document timeline; `advance()` moves each animation on itself.
      await this.cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
      const pause = (at?: number) => {
        if (window !== window.top) return
        window.__demoClock.pause(at)
        window.__demoVideos.start(0)
      }
      // And in every page the scene goes on to, from its first moment: 0, however long the page took to come.
      await this.page.addInitScript(pause, 0)
      // The page starts at rest, not wherever real time had got to: what the cursor's arrival changed has changed, and
      // what goes round for ever is at the start of its round.
      await this.page.evaluate(() => {
        const windows = window.__demoClock.windows() as unknown as (typeof globalThis)[]
        const animations = windows.flatMap(({ document, CSSTransition }) =>
          document.getAnimations().map(animation => ({ animation, CSSTransition }))
        )
        for (const animation of window.__demoLayer.getAnimations()) animations.push({ animation, CSSTransition })
        for (const { animation, CSSTransition } of animations) {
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
    await this.page.evaluate(k => {
      window.__demoTimeScale(k)
      window.__demoVideos.start(1 / k)
    }, this.slowmo)
    this.t0 = Date.now() / 1000
    this.stopping = false
    this.capturing = this.captureLoop(this.cdp)
  }

  /** Empties the page's list of mouse presses and returns how many seconds ago, on the page's clock, each was. */
  private takePresses() {
    return this.page.evaluate(() => {
      const ages = (window.__demoPresses ?? []).map(at => (performance.now() - at) / 1000)
      window.__demoPresses = []
      return ages
    })
  }

  /**
   * Puts the sounds the page asked for on the scene clock; the page's own reads `clock` in the frame about to be filmed.
   * One asked for by a page that has gone belongs to this frame.
   */
  private takeSounds(clock?: { now: number; page: number }) {
    for (const { name, options, at, page } of this.asked.splice(0))
      this.addSound(name, options ?? {}, this.now() - (clock?.page === page ? (clock.now - at) / 1000 : 0))
  }

  /** A sound for what happens at `time` on the scene clock, which the frame about to be filmed is the first to show. */
  private addSound(name: string, options: SoundOptions, time: number) {
    checkSound(name, options, this.sounds)
    const { delay = 0, volume, pitch } = options
    let at = time + delay
    if (this.stepped) at = Math.max(this.now(), Math.ceil(at * this.fps - 1e-3) / this.fps)
    this.sounded.push({ time: at, name, volume, pitch })
    this.beats.push({ time: at, what: `sound ${name}` })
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
    while (!this.stopping) {
      const scale = this.captureScale()
      const requested = this.now()
      this.trail.push({ time: requested, x: this.x, y: this.y })
      try {
        if (this.cameraLeft() > 0) {
          this.down = await this.page.evaluate(() => Boolean(window.__demoLayer.querySelector('#demo-cursor[data-down]')))
          if (await this.scrolling()) this.holdCamera(REAL_FRAME)
          else this.heldBack = 0
          await this.goAlong()
        }
        const { cssVisualViewport: v } = await cdp.send('Page.getLayoutMetrics')
        const shot = this.shotOptions({ x: v.pageX, y: v.pageY }, scale, WIDE)
        const { data } = await this.screenshot(shot)
        const done = this.now()
        // Keep frames quick: a slow one lowers the scale, quick ones let it climb back.
        if (done - requested > 0.09) this.budget = Math.max(1, scale * 0.8)
        else if (done - requested < 0.05) this.budget = Math.min(Infinity, this.budget * 1.1)
        this.keep(data, (requested + done) / 2, scale)
      } catch {
        if (this.stopping) break
        await sleep(16) // not `wait()`: the time a caption still has to stay up is the script's to wait for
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
    const segment = await this.timed(async () => (seconds = await run()))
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
    const last = legs.at(-1)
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

  /** Films until the camera lands, so nothing is pressed while the picture is still moving, or the page is changing. */
  private async landed() {
    while (this.frozen) await this.step()
    // Again if the move was held back meanwhile.
    for (let left = this.cameraLeft(), least = 1e-3; left > least; left = this.cameraLeft(), least = 1 / this.fps)
      // Part of a stretch that is kept at full length already, as in `read()`.
      if (this.segments.at(-1)?.end === Infinity) await this.wait(left * 1000)
      else await this.hold(left * 1000)
  }

  /** `point`, or the nearest place in the shot of the next frame (`keepCursorIn`). */
  private inShot(point: Point, target = point) {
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

  /**
   * Takes the cursor along a path of your own, for `seconds`: to hold something the page animates, on the same curve. `at`
   * is asked once a frame for where the cursor is in it, in CSS pixels of the viewport. `t` runs from 0 to 1, and is 1 in
   * the last frame; `time` is the seconds since the start. `down` presses the mouse or lets it go in that frame; without
   * it the button stays as it is. The camera doesn't follow.
   */
  async path(
    at: (t: number, time: number) => (Point & { down?: boolean }) | Promise<Point & { down?: boolean }>,
    seconds: number
  ) {
    if (!(seconds >= 0 && seconds < Infinity)) throw new Error(`path: ${seconds} is no length in seconds`)
    let held = await this.page.evaluate(() => Boolean(window.__demoLayer.querySelector('#demo-cursor[data-down]')))
    const place = async (t: number) => {
      const { x, y, down } = await at(t, t * seconds)
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`path: no place for the cursor at ${t.toFixed(3)} (${x}, ${y})`)
      await this.go({ x, y })
      if (down === undefined || down === held) return
      await (down ? this.page.mouse.down() : this.page.mouse.up())
      held = down
      this.actedAt = this.now()
    }
    await this.timed(async () => {
      this.moving = true
      try {
        if (!this.stepped) {
          for (const begin = this.now(); this.now() < begin + seconds; await sleep(16))
            await place(clamp((this.now() - begin) / seconds))
          return await place(1)
        }
        const target = this.elapsed + seconds * 1000
        const frames = Math.max(1, framesFor(this.frameIndex, this.elapsed, seconds * 1000, this.fps))
        for (let i = 1; i <= frames; i += 1) {
          await place(i / frames)
          await this.step()
        }
        this.elapsed = Math.max(this.elapsed, target)
      } finally {
        this.moving = false
      }
    })
  }

  private async travel(x: number, y: number, duration: number) {
    const fromX = this.x
    const fromY = this.y
    const distance = Math.hypot(x - fromX, y - fromY)
    const ms = Math.max(160, Math.min(duration, 260 + distance * 0.9))
    // One step per frame on the stepped clock; about one per 16 ms in real time.
    const steps = this.stepped ? Math.max(1, Math.round((ms / 1000) * this.fps)) : Math.max(4, Math.round(ms / 16))
    // A slight arc reads as a hand, not a robot.
    const bow = Math.min(40, distance * 0.08)
    const nx = -(y - fromY) / (distance || 1)
    const ny = (x - fromX) / (distance || 1)
    const begin = this.now()
    for (let i = 1; i <= steps; i += 1) {
      const t = this.motion.ease.at(i / steps)
      const arc = Math.sin(Math.PI * t) * bow
      const next = { x: fromX + (x - fromX) * t + nx * arc, y: fromY + (y - fromY) * t + ny * arc }
      await this.go(this.inShot(next, { x, y }))
      // Stepped: exactly one frame per step, so the cursor never moves twice in one frame and holds in the next.
      if (this.stepped) await this.step()
      else await this.wait(Math.max(0, begin + (ms * i) / steps / 1000 - this.now()) * 1000)
    }
    // Held back at the edge of the shot: go on with the camera until it lands.
    let late = 0
    const follow = async () => {
      while ((this.x !== x || this.y !== y) && this.cameraLeft() > 0) {
        await this.go(this.inShot({ x, y }))
        if (this.stepped) await this.step()
        else await this.wait(16)
        late += this.stepped ? 1000 / this.fps : 16
      }
    }
    // The picture can stand still while the cursor waits; that time is the camera's, not a stall to squeeze.
    if (this.segments.at(-1)?.end === Infinity) await follow()
    else await this.timed(follow)
    await this.put({ x, y })
    return ms + late
  }

  /** Puts the cursor at a point, if it isn't there. */
  private async put(point: Point) {
    if (point.x !== this.x || point.y !== this.y) await this.go(point)
  }

  private async go({ x, y }: Point) {
    this.x = x
    this.y = y
    await this.point()
  }

  /**
   * A page that began a view transition since the last frame, in a click say, answers only when it has changed, and that can
   * take the page's clock, which would stand still meanwhile. So a slow answer isn't waited for if that is why.
   */
  private async moveMouse() {
    const moved = this.page.mouse.move(this.x, this.y).then(() => true)
    if (!this.stepped) return void (await moved)
    while (!(await Promise.race([moved, sleep(50).then(() => false)]))) {
      if (!(await this.page.evaluate(() => window.__demoTransitions.changing()).catch(() => false))) continue
      moved.catch(() => undefined)
      this.frozen = this.unheard = true
      return
    }
  }

  /** Tells the page where the cursor is. */
  private async point() {
    this.unheard = this.frozen
    if (this.frozen) return
    if (!this.files) return this.moveMouse()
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
    return pointIn(await this.boxOf(target), ax, ay)
  }

  private async boxOf(target: Locator) {
    const box = await target.boundingBox()
    if (!box) throw new Error(`${target} has no box on the page`)
    return box
  }

  /**
   * Scrolls a target into view with the wheel under the cursor, the way a person would. The edge margin
   * follows the viewport's height, and it stops as soon as a wheel moves nothing (a page or panel that can't
   * scroll), so a control near the bottom of a short panel is clicked at once. A target already in the viewport is
   * left where it is when nothing around it scrolls: a wheel there would pan a canvas or a map. So is one that a
   * pushed-in camera already shows. `ay` is the height in
   * the target that matters when all of it can't be in view. A camera move under way lands first: a page that scrolls
   * while the camera moves looks like a pan and a zoom out of step.
   */
  async reveal(target: Locator, ay = 0.5) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const box = await target.boundingBox()
      if (!box) return
      const part = revealTarget(box, this.viewport.height, ay)
      const delta = revealDelta(part, this.viewport.height)
      if (delta === 0) return
      const inView = part.y >= 0 && part.y + part.height <= this.viewport.height
      if (inView && ((await this.shows(target, box, part)) || !(await this.scrolls(target, delta)))) return
      await this.read()
      await this.landed()
      const hoverX = clamp(box.x + box.width / 2, 8, this.viewport.width - 8)
      // Mid-page, or as near to it as the shot goes, so wheeling never swings a pushed-in camera there and back.
      const shot = shotRect(this.camera, this.viewport)
      const inset = (shot.bottom - shot.top) * 0.12
      const hoverY = clamp(this.viewport.height / 2, shot.top + inset, shot.bottom - inset)
      if (Math.hypot(this.x - hoverX, this.y - hoverY) > 30) await this.moveTo(hoverX, hoverY, 420)
      await this.landed() // that can have re-aimed the camera
      // A little each frame, eased in and out, so the page glides. On the stepped clock the frame is filmed only once
      // the wheel has scrolled: Chromium scrolls on its compositor after the event returns, and a frame filmed at the
      // offset read before that would show the page shifted, with a strip of the ground at the window's edge. A gesture
      // that moves nothing for a few steps ends there, rather than film a still page for the rest of it.
      // Still is judged by where the target is, not by scroll offsets: a page that moves its content with a transform,
      // or a target in a frame whose outer page scrolls, moves the target with no offset of its own changing.
      let last = box.y
      let still = 0
      for (const step of wheelSteps(delta, this.fps)) {
        await this.wheel(step)
        if (this.stepped) await this.scrolled(target)
        const now = (await target.boundingBox())?.y
        still = now === last ? still + 1 : 0
        last = now ?? last
        if (still >= STILL_STEPS) break
        await this.wait(1000 / this.fps)
      }
      await this.wait(120)
      const after = await target.boundingBox()
      if (!after || !wheelMoved(box, after)) return
    }
  }

  /**
   * The area a camera move is for, where it will be when the camera gets there: one out of view is scrolled in first.
   * Otherwise the camera would aim at the edge of the page, and the click after it would scroll the page mid-move.
   */
  private async bringIn(target: Locator) {
    const box = await this.boxOf(target)
    const part = revealTarget(box, this.viewport.height)
    if (part.y >= 0 && part.y + part.height <= this.viewport.height) return box
    // No scroll brings in what is fixed to the window, such as a toast still sliding in.
    if (await this.pinned(target)) return box
    await this.reveal(target)
    return this.boxOf(target)
  }

  /**
   * Waits, in real time, until the scroll a wheel started has landed: the page's and each panel's offset around the
   * target read the same three times running. Up to `SCROLL_SETTLE_MS`; a page that keeps scrolling by itself is left to it.
   */
  private async scrolled(target: Locator) {
    let last = await this.offsets(target)
    let same = 0
    for (const start = performance.now(); performance.now() - start < SCROLL_SETTLE_MS; ) {
      await sleep(8)
      const now = await this.offsets(target)
      same = now === last ? same + 1 : 0
      if (same >= 2) return
      last = now
    }
  }

  /** The scroll offsets of the page and of each panel around the target, as one string to compare. */
  private offsets(target: Locator) {
    return target
      .evaluate(element => {
        const at = [window.scrollX, window.scrollY]
        for (let el = element.parentElement; el; el = el.parentElement) at.push(el.scrollLeft, el.scrollTop)
        return at.join()
      })
      .catch(() => '')
  }

  /**
   * Turns the wheel at the cursor. Chromium picks what a wheel scrolls as if the page were not drawn at the clip `shoot`
   * leaves set, so in a scaled or pushed-in shot another place than the one under the cursor would scroll. The clip is
   * taken off first, and a picture is taken to be sure it is: it waits for the browser to draw the page without it. The
   * next frame sets the clip again.
   */
  private async wheel(delta: number) {
    if (this.lastClip) {
      await this.setMetrics()
      this.lastClip = ''
      await this.screenshot({ format: 'jpeg', quality: 1, optimizeForSpeed: true })
    }
    await this.page.mouse.wheel(0, delta)
  }

  /** Whether a pushed-in camera has a target in its shot, with nothing over it (a fixed header) and not cut off by its panel. */
  private async shows(target: Locator, box: Box, { y, height }: { y: number; height: number }) {
    const shot = shotRect(this.camera, this.viewport)
    if (this.camera.zoom <= 1.001 || y < shot.top || y + height > shot.bottom) return false
    return target.evaluate(
      (element, points) => points.every(([x, y]) => element.contains(document.elementFromPoint(x, y))),
      [y + 1, y + height / 2, y + height - 1].map(at => [box.x + box.width / 2, at])
    )
  }

  /** Whether the target is fixed to the window, such as a toast or a dialog, with no panel around it that scrolls. */
  private pinned(target: Locator) {
    return target.evaluate(element => {
      for (let el: Element | null = element; el; el = el.parentElement) {
        const { position, overflowY } = getComputedStyle(el)
        if (el !== element && /auto|scroll|overlay/.test(overflowY) && el.scrollHeight > el.clientHeight) return false
        if (position === 'fixed') return true
      }
      return false
    })
  }

  /** Whether the page, or a panel the target sits in, can still scroll that way. */
  private async scrolls(target: Locator, delta: number) {
    if (await this.pinned(target)) return false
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
  private keepInShot(point: Point, edge = this.movement.reaim) {
    const { zoom, cx, cy } = this.camera
    if (zoom <= 1.001) return
    const half = 0.5 / zoom
    const margin = edge / zoom
    const px = point.x / this.viewport.width
    const py = point.y / this.viewport.height
    // The arrow hangs right of and below its point, and has to be seen too.
    const outX = px < cx - half + margin || px > cx + half - Math.max(margin, ARROW / this.viewport.width)
    const outY = py < cy - half + margin || py > cy + half - Math.max(margin, ARROW / this.viewport.height)
    if (outX || outY) this.cameraTo({ zoom, cx: outX ? px : cx, cy: outY ? py : cy }, 0)
  }

  /** Moves the cursor onto a target (scrolling it into view and into shot first). */
  async hover(target: Locator, options: { ax?: number; ay?: number } = {}) {
    await this.moveInShot(await this.center(target, options.ax, options.ay))
    await this.catchUp(target, options)
  }

  /**
   * Goes after a target that has moved from under the cursor since it was measured, as a control in a dialog that is
   * still sliding in does. Returns whether it had to. One that is gone from the page is left alone, and so is one that
   * hovering made ambiguous: a tooltip can repeat its button's text.
   */
  private async catchUp(target: Locator, { ax, ay }: { ax?: number; ay?: number } = {}) {
    const box = await target.isVisible().then(seen => (seen ? target.boundingBox({ timeout: 1000 }) : null)).catch(() => null)
    if (!box) return false
    // The page counts the left and top edges as the target's, the right and bottom ones not.
    const on = this.x >= box.x && this.y >= box.y && this.x < box.x + box.width && this.y < box.y + box.height
    const aim = pointIn(box, ax, ay)
    // On the target, or where the scene asked to be (`ax` and `ay` can point beside it).
    if (on || Math.hypot(this.x - aim.x, this.y - aim.y) < 1) return false
    await this.moveInShot(await this.center(target, ax, ay))
    return true
  }

  /** Rests on a target before a press, until the camera has landed and the target stays under the cursor. */
  private async settle(target: Locator, dwell: number, options?: { ax?: number; ay?: number }) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await this.wait(dwell)
      await this.landed()
      if (!(await this.catchUp(target, options))) return
    }
  }

  private async moveInShot(point: Point, duration?: number) {
    this.keepInShot(point)
    return this.moveTo(point.x, point.y, duration)
  }

  /** Presses and releases the mouse where the cursor is. */
  async press() {
    await this.read()
    await this.landed()
    await this.page.mouse.down()
    await this.wait(90)
    await this.page.mouse.up()
    this.actedAt = this.now()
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
    await this.settle(target, options.dwell ?? 140, options)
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
      await this.reveal(target) // or the browser jumps to it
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
    this.actedAt = this.now()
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
    await this.landed()
    const start = this.now()
    this.beats.push({ time: start, what: `key ${combo}` })
    if (caps.length) {
      const last = this.keys.at(-1)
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
    this.actedAt = this.now()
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
    await this.settle(select, 140)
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
    const box = await this.boxOf(option)
    await this.moveInShot({ x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 })
    await this.settle(option, 140)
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
    const start = pointIn(await this.boxOf(thumb))
    this.keepInShot({ x: pointIn(await this.boxOf(track)).x, y: start.y })
    await this.moveTo(start.x, start.y)
    await this.settle(thumb, 160)
    const trackBox = await this.boxOf(track)
    const { y } = this
    await this.note('drag', track)
    // Every step of a drag re-renders; pace the drag as planned however long the renders take.
    await this.animate(async () => {
      let planned = 0
      await this.page.mouse.down()
      for (const stop of stops) {
        const { x } = pointIn(trackBox, clamp(stop))
        planned += await this.moveTo(x, y, options.msPerStop ?? 800)
        await this.wait(options.pause ?? 260)
        planned += options.pause ?? 260
      }
      await this.page.mouse.up()
      this.actedAt = this.now()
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
    target: Locator | Point,
    options: {
      grab?: { ax?: number; ay?: number }
      ax?: number
      ay?: number
      ms?: number
      pause?: number
    } = {}
  ) {
    const pause = options.pause ?? 260
    const place = async () => ('x' in target ? target : pointIn(await this.boxOf(target), options.ax, options.ay))
    const inView = (point: Point) =>
      point.x >= 0 && point.y >= 0 && point.x < this.viewport.width && point.y < this.viewport.height
    if (!('x' in target)) await this.visible(target)
    await this.hover(source, options.grab)
    await this.settle(source, 160, options.grab)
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
      planned += await this.moveInShot(point, options.ms ?? 900)
      await this.wait(pause)
      await this.page.mouse.up()
      this.actedAt = this.now()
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
    const y = clamp((this.y + point.y) / 2, shot.top + inset, shot.bottom - inset - 20)
    await this.moveTo(edge, y, 600)
    await this.page.evaluate(
      ([names, from]) => window.__demoCarry!.files(names, from),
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
    this.actedAt = this.now()
    this.beats.push({ time: this.now(), what: `drop files on ${target}` })
    this.files = undefined
    await this.putDown()
    await this.page.mouse.move(this.x, this.y)
  }

  /** Takes the dragged picture away, for a page that swallowed the events that end a drag. */
  private putDown() {
    return this.page.evaluate(() => window.__demoCarry?.drop())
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
    const start = this.endCard(this.captions.at(-1))
    if (!title) return
    this.captions.push({ start, title, detail })
    this.beats.push({ time: start, what: `caption "${title}"` })
  }

  /**
   * Plays a sound at this point of the script: a built-in one (SOP.md lists them) or one of the config's `sounds`. Its first peak lands on the next frame, `delay` seconds later. `click()` and the like move the
   * cursor first, so what they set off needs its sound in the page: `window.evertake?.sound(name, options)`.
   */
  async sound(name: string, options: SoundOptions = {}) {
    checkSound(name, options, this.sounds)
    await this.read()
    this.addSound(name, options, this.now() + (this.stepped ? 1 / this.fps : 0))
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
    options: { edge?: AnnotationEdge; at?: Point } = {}
  ) {
    if (this.captionOptions === false && text)
      throw new Error('annotate() is not available in a comparison: its sides play the same script')
    await this.page.evaluate(annotationScript(this.motion.ease.css))
    this.endCard(this.notes.at(-1))
    await this.read()
    if (!target || !text) return this.page.evaluate(() => window.__demoNote.clear())
    // Let the camera land, at full length, so the note is sized for the shot it appears in.
    await this.landed()
    const box = await target.boundingBox()
    if (!box) throw new Error(`annotate: "${text}" has no target on screen`)
    const k = annotationScale(this.viewport.width, this.camera.zoom)
    const sizes = Object.fromEntries(Object.entries(ANNOTATION_SIZES).map(([key, value]) => [key, value * k])) as NoteSizes
    const bubble = await this.page.evaluate(([text, sizes]) => window.__demoNote.measure(text, sizes), [text, sizes] as const)
    if (bubble.lines > 2) throw new Error(`annotate: "${text}" runs to ${bubble.lines} lines; keep it to two`)
    const { left, top, right, bottom } = shotRect(this.camera, this.viewport)
    const edge = options.edge ?? 'top'
    const layout = annotationLayout({
      ...sizes,
      anchor: annotationAnchor(box, edge, options.at),
      target: box,
      bubble,
      shot: { x: left, y: top, width: right - left, height: bottom - top },
      edge,
      corner: sizes.radius + 6 * k,
    })
    await this.page.evaluate(
      ([text, sizes, layout]) => window.__demoNote.show(text, sizes, layout),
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
    await this.read()
    await this.page.evaluate(specScript(this.motion.ease.css))
    await target.evaluate((el, value) => el.setAttribute('data-demo-spec', value), id)
    await this.page.evaluate(
      ([id, label, guides]) => window.__demoSpec!.add(id, label, guides),
      [id, label, options.guides ?? true] as const
    )
  }

  /** Fades out every spec mark. */
  async unmark() {
    await this.read()
    await this.page.evaluate(() => window.__demoSpec?.clear())
  }

  // ---------- Camera ----------

  /**
   * Moves the camera onto a target: a locator, a selector or a viewport point. `shot` says how close; the movement style has the zoom for
   * it, and a target too big for that gets a wider shot, so it is never cut off. A number is an exact zoom with no such
   * check, for a shot no name gives; `verifyMotion` flags it. A target out of view is scrolled in before the camera moves.
   */
  async focus(to: Locator | string | Point, shot: ShotName | number = 'close') {
    const target = typeof to === 'string' ? this.page.locator(to).first() : to
    if ('x' in target) return this.shootAt({ ...target, width: 0, height: 0 }, shot)
    await this.visible(target)
    await this.scrollEnded()
    this.shootAt(await this.bringIn(target), shot)
  }

  private shootAt(area: Box, shot: ShotName | number) {
    const zoom = typeof shot === 'number' ? shot : shotZoom(this.movement, shot, area, this.viewport)
    const { x, y } = pointIn(area)
    this.cameraTo({ zoom, cx: x / this.viewport.width, cy: y / this.viewport.height })
  }

  /** Back to the full frame. One standard move. */
  wide() {
    this.cameraTo(WIDE)
  }

  /**
   * Frames the union of some page regions, measured live so the shot follows the layout. A part counts on both
   * axes, or only on one (a full-height side panel widens the shot but must not stop the push-in). `shot` is the
   * closest it gets (default `medium`); regions too big for that get a wider one. With `pad` or `max` in its place, the
   * zoom is exactly what fits, up to `max` (default 2.4); `verifyMotion` flags that. When all of them are out of
   * view, the first is scrolled in before the camera moves.
   */
  async frame(parts: (string | FramePart)[], shot: ShotName | { pad?: number; max?: number } = 'medium') {
    const regions = parts.map(raw => {
      const part = typeof raw === 'string' ? { at: raw } : raw
      return { ...part, target: this.page.locator(part.at).first() }
    })
    // Right after a click the page the parts are on may not be there yet.
    const there = async () => (await Promise.all(regions.map(({ target }) => target.isVisible()))).some(Boolean)
    await this.until(there, `frame: none of ${regions.map(({ at }) => at).join(', ')} is on the page`)
    await this.scrollEnded()
    // All of it above or below the window: scroll its first part in. With a part in view the page stays: moving the cursor
    // to scroll could close a menu that is open only while hovered.
    const boxes = await Promise.all(regions.map(({ target }) => target.isVisible().then(seen => (seen ? target.boundingBox() : null))))
    const first = boxes.findIndex(Boolean)
    if (boxes.every(box => !box || box.y >= this.viewport.height || box.y + box.height <= 0) && first >= 0)
      await this.bringIn(regions[first].target)
    const xs: number[] = []
    const ys: number[] = []
    for (const { at, axis, target } of regions) {
      const box = (await target.isVisible()) ? await target.boundingBox() : null
      if (!box) {
        console.warn(`! frame: ${at} is not on the page, left out of the shot`)
        continue
      }
      if (axis !== 'y') xs.push(box.x, box.x + box.width)
      if (axis !== 'x') ys.push(box.y, box.y + box.height)
    }
    if (!xs.length || !ys.length) return this.wide()
    const { width, height } = this.viewport
    const named = typeof shot === 'string'
    const span = (at: number[], page: number) => {
      const pad = named ? 0 : (shot.pad ?? 28)
      const [from, to] = [Math.min(...at) - pad, Math.max(...at) + pad]
      return named ? [from, to] : [Math.max(0, from), Math.min(page, to)]
    }
    const [x0, x1] = span(xs, width)
    const [y0, y1] = span(ys, height)
    const area = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    if (named) return this.shootAt(area, shot)
    const zoom = Math.min(shot.max ?? 2.4, Math.max(1, Math.min(width / area.width, height / area.height)))
    if (zoom < 1.04) return this.wide()
    this.shootAt(area, zoom)
  }

  private shotName() {
    return this.camera.zoom > 1.001 ? `${this.camera.zoom.toFixed(2)}×` : 'full page'
  }

  /** Queues a move. The camera first stays `dwell` seconds on the shot it is on; a re-aim to follow the cursor doesn't wait. */
  private cameraTo(to: Shot, dwell = this.movement.dwell) {
    // Keep the crop inside the frame so the edges never show.
    const inside = settle(to)
    const shot = this.stepped ? onPixels(inside, this.captureWidth, this.viewport) : inside
    // Already there (the encoder drops such a move too), so nothing waits for it.
    if (sameShot(shot, this.camera)) {
      // Asked for by the script, and maybe not what it expected: no closer shot shows all of the target.
      if (dwell > 0) this.beats.push({ time: this.now(), what: `camera stays, ${this.shotName()}` })
      return
    }
    // Point to point: a new move waits for the previous one to land.
    const last = this.moves.at(-1)
    const start = Math.max(this.now(), this.readUntil, this.actedAt + SCROLL_GAP, last ? last.start + this.motion.seconds + dwell : 0)
    this.moves.push({ start, ...shot })
    this.camera = shot
    this.beats.push({ time: start + this.motion.seconds, what: `camera lands, ${this.shotName()}`, camera: true })
  }

  // ---------- Output ----------

  async stop() {
    await this.nudge()
    await this.wait(200)
    this.endCard(this.captions.at(-1))
    this.endCard(this.notes.at(-1))
    await this.read()
    if (this.stepped) await this.landed()
    if (this.slips.length)
      console.warn(
        `! the page scrolled while the camera was moving, at ${this.slips[0].toFixed(1)} s: put the scroll before the camera call, or a hold() between them`
      )
    if (!this.stepped) {
      const ages = await this.takePresses()
      this.presses.push(...ages.map(age => this.now() - age))
    }
    this.stopping = true
    await this.capturing
    if (this.soundError) throw this.soundError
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
    size: Size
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
        await ffmpegFilter(
          path('.filter'),
          ['-f', 'concat', '-safe', '0', '-i', path('.txt')],
          ['-map', '[v]', '-fps_mode', 'passthrough', '-qmin', '1', '-q:v', '1', path('-%04d.jpg')]
        )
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
    if (this.frames.length === 0) throw new Error('no frames captured')
    const { look, cover = true } = options
    const { viewport, frameDir: dir } = this
    const fps = this.fps / this.every
    const context = this.page.context()
    const { place = 'band', theme = 'dark' } = this.captionOptions || {}

    // When everything is, in the video.
    const frames = [...this.frames].sort((a, b) => a.time - b.time)
    const warp = this.timewarp(frames)
    const times = frames.map(frame => warp(frame.time))
    if (process.env.DEMO_DEBUG)
      for (const { start, end, scale } of this.segments)
        if (scale !== 1)
          console.log(
            `segment ${start.toFixed(2)}–${end.toFixed(2)} -> video ${warp(start).toFixed(2)}–${warp(end).toFixed(2)}`
          )
    const end = Math.max(warp(endTime), times[times.length - 1] + 0.5)
    // In slow motion a press falls between two captures: it shows on the next one.
    const shown = (press: number) =>
      warp(this.stepped ? press : (frames.find(frame => frame.time >= press)?.time ?? press))
    this.clicks = this.presses.map(shown)
    // A sound may go with nothing that is seen: the next picture is then no part of it.
    const seen = (time: number) => (frames.some(frame => frame.time >= time && frame.time < time + 0.1) ? shown(time) : warp(time))
    this.cues = this.sounded.map(cue => ({ ...cue, time: seen(cue.time) }))
    for (const { name, time } of this.cues)
      if (time >= end) console.warn(`  the sound "${name}" at ${time.toFixed(1)} s comes after the video's end`)
    const inVideo = (cards: Caption[]) =>
      cards.map(card => ({ ...card, start: warp(card.start), end: Math.min(warp(card.end ?? endTime), end) }))
    const captions = inVideo(this.captions)
    const keys = keyCues(
      this.keys.map(({ caps, start, down, up }) => ({ caps, start: warp(start), down: shown(down), up: shown(up) })),
      end
    )

    // Where everything is. A look sets the captions itself, outside the page; without one they are cards on the
    // page's picture, in a band under it or over its bottom. With a frame the output keeps that size and the page (and
    // its band) shrinks into the window.
    const withBand = !look && place === 'band' && captions.length > 0
    const bandAt = (width: number) => (withBand ? even((bandHeight(viewport.height) * width) / viewport.width) : 0)
    const heightAt = (width: number) => even((width * viewport.height) / viewport.width)
    const fullHeight = (width: number) => heightAt(width) + bandAt(width)
    const outWidth = even(options.width ?? 1920)
    const frame = look ? undefined : resolveFrame(options.frame)
    const set = look && lookLayout(look.look, viewport, outWidth, captions.length > 0, look.format)
    const framed = frame && frameLayout(frame.style, { width: outWidth, height: fullHeight(outWidth) }, fullHeight)
    const width = (set ?? framed)?.content.width ?? outWidth
    const size = { width, height: set?.content.height ?? heightAt(width) }

    const graph = new Graph(fps, end)
    const legs = cameraLegs(this.moves, warp, this.motion)
    const cutting = this.stepped && legs.length ? this.cutMoves(frames, legs, size) : undefined
    cutting?.catch(() => undefined) // it is awaited further down; failing before that must not end the whole run
    const lost = this.trail.filter(({ time, x, y }) => {
      const { left, top, right, bottom } = shotRect(cameraAt(legs, warp(time), this.motion), viewport)
      return !inRect({ x, y }, { left: left - 1, top: top - 1, right: right + 1, bottom: bottom + 1 })
    })
    if (lost.length)
      console.warn(`  the cursor is out of the shot in ${lost.length} frames, first at ${warp(lost[0].time).toFixed(1)} s`)
    this.still = stillStretches(
      [...times, ...captions.map(caption => caption.start)],
      legs.map(leg => ({ start: leg.start, end: leg.start + leg.duration })),
      end
    )
    this.pixelWidth = width / outWidth / viewport.width
    // Frames come at the scale each shot needed; bring them to one size, the sharpest captured, before the camera
    // cuts them. On the stepped clock they are the finished shots already.
    const top = Math.max(...frames.map(frame => frame.scale))
    const canvas = `scale=${even(viewport.width * top)}:${even(viewport.height * top)}:flags=lanczos,`
    const camera = legs.length ? `${cameraFilter(legs, fps, this.motion)},` : ''
    const list = join(dir, 'list.txt')
    graph.add(
      `[${graph.pictures(list)}:v]fps=${fps},${this.stepped ? '' : canvas + camera}` +
        `scale=${size.width}:${size.height}:flags=lanczos[base]`
    )

    let picture = '[base]'
    if (!look) {
      const files = await renderCaptionCards(context, captions, {
        dir,
        width: viewport.width,
        height: bandHeight(viewport.height),
        place,
        theme,
      })
      const cues = captions.map((caption, i) => ({ ...caption, file: files[i] }))
      picture = addCaptions(graph, picture, { size, cues, band: bandAt(width), bg: CAPTION_THEMES[theme].bg })
    }
    graph.add(`${picture}format=yuv420p[carded]`)
    picture = '[carded]'
    if (keys.length) {
      // Over the picture and its captions, but clear of the words in a lower third.
      const words = !look && !withBand && captions.length ? (OVERLAY_TEXT_HEIGHT * size.width) / viewport.width : 0
      const files = await renderKeyCaps(context, keys, { dir, size, style: options.keys ?? look?.look.keys })
      picture = addKeyCaps(graph, picture, { size, cues: keys, files, bottom: size.height * 0.03 + words })
    }
    if (frame && framed) {
      const url = frame.url ?? barAddress(this.page.url())
      picture = addFrame(graph, picture, framed.content, await renderFrame(context, { ...frame, url }, framed, dir))
    }
    if (look && set) {
      // The scene's last caption lasts as long as the video, which runs on a little after the script.
      const last = captions.at(-1)
      if (last && last.end >= warp(endTime) - 0.05) last.end = end
      const files = await renderLook(context, look, set, { dir, page: viewport, cues: captions, end, fps })
      picture = addFrame(graph, picture, set.content, files)
      if (files.captions && set.captions) picture = addLookCaptions(graph, picture, files.captions, set.captions)
    }
    graph.add(`${picture}format=yuv420p[v]`)

    const spoken = [...captions, ...inVideo(this.notes)].sort((a, b) => a.start - b.start)
    for (const warning of captionWarnings(spoken)) console.warn(`  ${warning}`)
    const { clickSound, clicks, sounds, cues } = this
    const audio = soundTrack({ clickSound, clicks, sounds, cues }, end, join(dir, 'sound.wav'), graph.count)
    const all = (await cutting) ?? frames.map(({ file }, i) => ({ file, time: times[i] }))
    // The list holds a picture for a millisecond at least, and in real time a small page is captured faster than that:
    // each one too many would push the rest of the video back. Of those too close, the last one stays.
    const pictures = all.reduceRight<typeof all>(
      (kept, picture) => (kept.length && kept[0].time - picture.time < 0.001 ? kept : [picture, ...kept]),
      []
    )
    writePictureList(
      list,
      pictures.map(({ file, time }, i) => ({ file, seconds: Math.max((pictures[i + 1]?.time ?? end) - time, 0.001) }))
    )
    graph.encode('[v]', outFile, dir, { preset: options.preset ?? 'slow', crf: options.crf ?? 18, audio })
    writeSrt(outFile, spoken)
    // The cover shows the last card and the frame too, so take it from the video.
    if (cover && (spoken.length || set || framed)) writeCover(outFile, '-sseof', '-0.1')
    else if (cover) copyFileSync(frames[frames.length - 1].file, coverOf(outFile))
    return end
  }
}
